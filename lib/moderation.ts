import { and, eq, sql } from "drizzle-orm";

import { getDb } from "../db";
import { challenges, moderationActions, reports, submissions } from "../db/schema";

/**
 * Shared moderation vocabulary and state transitions.
 *
 * Moderation status is separate from prize status: hiding a dare must not
 * change who is owed a payout, and paying a winner must not un-hide content.
 */

export const MODERATION_STATUS = {
  /** Normal, publicly visible. */
  active: "active",
  /** Visible, but the automated rules flagged it for a moderator to look at. */
  flagged: "flagged",
  /** Hidden by the report threshold, awaiting review. Reversible. */
  hidden: "hidden",
  /** Removed by a moderator. Terminal. */
  removed: "removed",
  /** Media awaiting first review; never served publicly. */
  pending: "pending",
} as const;

export type ModerationStatus = (typeof MODERATION_STATUS)[keyof typeof MODERATION_STATUS];

/** Statuses that appear in the public feed. */
export const PUBLIC_MODERATION_STATUSES = [
  MODERATION_STATUS.active,
  MODERATION_STATUS.flagged,
] as const;

/**
 * Distinct reporters required before content is hidden automatically.
 *
 * Three rather than one: a single-report trigger turns the report button into
 * a censorship tool, which is the standard failure mode of naive auto-hide.
 * Reports are de-duplicated per reporter by a unique index, so this really is
 * three different people.
 */
export const AUTO_HIDE_THRESHOLD = 3;

export const REPORT_CATEGORIES = [
  "dangerous",
  "sexual",
  "harassment",
  "hate",
  "spam",
  "scam",
  "impersonation",
  "illegal",
  "other",
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export function isReportCategory(value: string): value is ReportCategory {
  return (REPORT_CATEGORIES as readonly string[]).includes(value);
}

export const REPORT_TARGETS = ["challenge", "submission"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

/**
 * The status to show a viewer. `open` dares past their deadline read as
 * "expired" without needing a scheduled job to rewrite them.
 */
export function effectiveStatus(status: string, deadlineAt: Date): string {
  if (status !== "open") return status;
  return deadlineAt.getTime() <= Date.now() ? "expired" : "open";
}

/** Write an entry to the moderator audit trail. */
export async function logModerationAction(entry: {
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  reason?: string | null;
}): Promise<void> {
  await getDb().insert(moderationActions).values({
    id: crypto.randomUUID(),
    actor: entry.actor,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    reason: entry.reason ?? null,
    createdAt: new Date(),
  });
}

export type ReportOutcome = {
  /** False when this reporter had already reported this target. */
  recorded: boolean;
  reportCount: number;
  /** True when this report pushed the target over the auto-hide threshold. */
  hidden: boolean;
};

/**
 * Record a report and hide the target if enough distinct people have now
 * reported it.
 *
 * The insert relies on the unique (target, reporter) index to swallow repeat
 * reports, so the count below is always a count of distinct reporters.
 */
export async function recordReport(input: {
  targetType: ReportTarget;
  targetId: string;
  reporterKey: string;
  reporterAddressHash: string | null;
  category: ReportCategory;
  details: string | null;
}): Promise<ReportOutcome> {
  const db = getDb();
  const now = new Date();

  const inserted = await db
    .insert(reports)
    .values({
      id: crypto.randomUUID(),
      targetType: input.targetType,
      targetId: input.targetId,
      reporterKey: input.reporterKey,
      reporterAddressHash: input.reporterAddressHash,
      category: input.category,
      details: input.details,
      status: "open",
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: reports.id });

  const recorded = inserted.length > 0;

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)` })
    .from(reports)
    .where(
      and(eq(reports.targetType, input.targetType), eq(reports.targetId, input.targetId)),
    );

  const reportCount = Number(total);
  let hidden = false;

  if (recorded && reportCount >= AUTO_HIDE_THRESHOLD) {
    hidden = await autoHide(input.targetType, input.targetId, reportCount);
  } else if (recorded) {
    await syncReportCount(input.targetType, input.targetId, reportCount);
  }

  return { recorded, reportCount, hidden };
}

async function syncReportCount(
  targetType: ReportTarget,
  targetId: string,
  reportCount: number,
): Promise<void> {
  const db = getDb();

  if (targetType === "challenge") {
    await db
      .update(challenges)
      .set({ reportCount })
      .where(eq(challenges.id, targetId));
    return;
  }

  await db.update(submissions).set({ reportCount }).where(eq(submissions.id, targetId));
}

/**
 * Hide a target that crossed the threshold.
 *
 * Content a moderator already `removed` is left alone, and content they
 * explicitly restored is not re-hidden by the same pile of reports — otherwise
 * a review decision would be undone the moment it was made.
 */
async function autoHide(
  targetType: ReportTarget,
  targetId: string,
  reportCount: number,
): Promise<boolean> {
  const db = getDb();
  const now = new Date();

  if (targetType === "challenge") {
    const updated = await db
      .update(challenges)
      .set({
        moderationStatus: MODERATION_STATUS.hidden,
        hiddenAt: now,
        reportCount,
      })
      .where(
        and(
          eq(challenges.id, targetId),
          // Only auto-hide content that is currently public and untouched by
          // a moderator.
          sql`${challenges.moderationStatus} IN ('active', 'flagged')`,
        ),
      )
      .returning({ id: challenges.id });

    if (updated.length > 0) {
      await logModerationAction({
        actor: "system",
        action: "auto_hide",
        targetType,
        targetId,
        reason: `${reportCount} distinct reports`,
      });
      return true;
    }

    await syncReportCount(targetType, targetId, reportCount);
    return false;
  }

  const updated = await db
    .update(submissions)
    .set({
      moderationStatus: MODERATION_STATUS.hidden,
      reportCount,
    })
    .where(
      and(
        eq(submissions.id, targetId),
        sql`${submissions.moderationStatus} IN ('active', 'flagged', 'pending')`,
      ),
    )
    .returning({ id: submissions.id });

  if (updated.length > 0) {
    await logModerationAction({
      actor: "system",
      action: "auto_hide",
      targetType,
      targetId,
      reason: `${reportCount} distinct reports`,
    });
    return true;
  }

  await syncReportCount(targetType, targetId, reportCount);
  return false;
}

export type CancellationCheck = { allowed: true } | { allowed: false; reason: string };

/**
 * Whether a creator may cancel this dare.
 *
 * A prize is a pledge, not an escrowed balance, so cancelling costs no one
 * their stake — but a dare that has already paid out is settled history and
 * must not be rewritten.
 */
export function canCancelChallenge(challenge: {
  status: string;
  cancelledAt: Date | null;
}): CancellationCheck {
  if (challenge.status === "paid") {
    return { allowed: false, reason: "This dare has already paid its winner." };
  }
  if (challenge.status === "cancelled" || challenge.cancelledAt) {
    return { allowed: false, reason: "This dare is already cancelled." };
  }
  return { allowed: true };
}
