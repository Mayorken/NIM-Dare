import { env } from "cloudflare:workers";
import { and, desc, eq, inArray } from "drizzle-orm";

import { ensureDatabase, getDb } from "../../../../db";
import { challenges, reports, submissions } from "../../../../db/schema";
import { requireAdmin } from "../../../../lib/admin.ts";
import {
  MODERATION_STATUS,
  logModerationAction,
  type ReportTarget,
} from "../../../../lib/moderation.ts";

/** Statuses a moderator still needs to look at. */
const QUEUE_STATUSES = [
  MODERATION_STATUS.pending,
  MODERATION_STATUS.flagged,
  MODERATION_STATUS.hidden,
] as const;

/** The review queue: everything hidden, flagged or awaiting first review. */
export async function GET(request: Request) {
  const auth = requireAdmin(request);
  if (!auth.ok) {
    return Response.json({ error: auth.error }, { status: auth.status });
  }

  try {
    await ensureDatabase();
    const db = getDb();

    const [queuedChallenges, queuedSubmissions, openReports] = await Promise.all([
      db
        .select({
          id: challenges.id,
          title: challenges.title,
          moderationStatus: challenges.moderationStatus,
          moderationNote: challenges.moderationNote,
          reportCount: challenges.reportCount,
          hiddenAt: challenges.hiddenAt,
          createdAt: challenges.createdAt,
        })
        .from(challenges)
        .where(inArray(challenges.moderationStatus, [...QUEUE_STATUSES]))
        .orderBy(desc(challenges.reportCount), desc(challenges.createdAt))
        .limit(100),
      db
        .select({
          id: submissions.id,
          challengeId: submissions.challengeId,
          caption: submissions.caption,
          mediaType: submissions.mediaType,
          mediaBytes: submissions.mediaBytes,
          moderationStatus: submissions.moderationStatus,
          reportCount: submissions.reportCount,
          createdAt: submissions.createdAt,
        })
        .from(submissions)
        .where(inArray(submissions.moderationStatus, [...QUEUE_STATUSES]))
        .orderBy(desc(submissions.reportCount), desc(submissions.createdAt))
        .limit(100),
      db
        .select({
          targetType: reports.targetType,
          targetId: reports.targetId,
          category: reports.category,
          details: reports.details,
          createdAt: reports.createdAt,
        })
        .from(reports)
        .where(eq(reports.status, "open"))
        .orderBy(desc(reports.createdAt))
        .limit(200),
    ]);

    return Response.json({
      challenges: queuedChallenges.map((row) => ({
        ...row,
        hiddenAt: row.hiddenAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      submissions: queuedSubmissions.map((row) => ({
        ...row,
        // Moderators need to see media that is not publicly served yet.
        reviewUrl: `/api/admin/moderation/media/${encodeURIComponent(row.id)}`,
        createdAt: row.createdAt.toISOString(),
      })),
      reports: openReports.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to load the queue." },
      { status: 500 },
    );
  }
}

type Decision = "approve" | "restore" | "remove";

const DECISIONS: Decision[] = ["approve", "restore", "remove"];

/**
 * Act on a queued item.
 *
 * approve  — first-review pass for pending media; makes it publicly servable
 * restore  — overturn an auto-hide; the item goes back to active
 * remove   — terminal takedown; media bytes are deleted from storage
 */
export async function POST(request: Request) {
  const auth = requireAdmin(request);
  if (!auth.ok) {
    return Response.json({ error: auth.error }, { status: auth.status });
  }

  try {
    await ensureDatabase();

    const payload = (await request.json().catch(() => ({}))) as {
      action?: string;
      targetType?: string;
      targetId?: string;
      reason?: string;
    };

    const action = payload.action as Decision;
    const targetType: ReportTarget =
      payload.targetType === "submission" ? "submission" : "challenge";
    const targetId = payload.targetId?.trim() ?? "";
    const reason = payload.reason?.trim() || null;

    if (!DECISIONS.includes(action)) {
      return Response.json({ error: "Unknown moderation action." }, { status: 400 });
    }
    if (!targetId) {
      return Response.json({ error: "A target is required." }, { status: 400 });
    }

    const db = getDb();
    const nextStatus =
      action === "remove" ? MODERATION_STATUS.removed : MODERATION_STATUS.active;

    if (targetType === "challenge") {
      const [updated] = await db
        .update(challenges)
        .set({
          moderationStatus: nextStatus,
          moderationNote: reason,
          hiddenAt: action === "remove" ? new Date() : null,
        })
        .where(eq(challenges.id, targetId))
        .returning({ id: challenges.id });

      if (!updated) {
        return Response.json({ error: "Dare not found." }, { status: 404 });
      }
    } else {
      const [existing] = await db
        .select({ mediaKey: submissions.mediaKey })
        .from(submissions)
        .where(eq(submissions.id, targetId))
        .limit(1);

      if (!existing) {
        return Response.json({ error: "Submission not found." }, { status: 404 });
      }

      const [updated] = await db
        .update(submissions)
        .set({
          moderationStatus: nextStatus,
          moderationNote: reason,
          reviewedAt: new Date(),
        })
        .where(eq(submissions.id, targetId))
        .returning({ id: submissions.id });

      if (!updated) {
        return Response.json({ error: "Submission not found." }, { status: 404 });
      }

      // A takedown should not leave the bytes sitting in the bucket.
      if (action === "remove" && existing.mediaKey && env.MEDIA) {
        await env.MEDIA.delete(existing.mediaKey).catch(() => {});
      }
    }

    // Close the reports that prompted this decision.
    await db
      .update(reports)
      .set({
        status: action === "remove" ? "upheld" : "dismissed",
        resolvedAt: new Date(),
      })
      .where(
        and(
          eq(reports.targetType, targetType),
          eq(reports.targetId, targetId),
          eq(reports.status, "open"),
        ),
      );

    // Reset the counter so a restored item is not immediately re-hidden by the
    // same reports a moderator just dismissed.
    if (action !== "remove") {
      if (targetType === "challenge") {
        await db.update(challenges).set({ reportCount: 0 }).where(eq(challenges.id, targetId));
      } else {
        await db.update(submissions).set({ reportCount: 0 }).where(eq(submissions.id, targetId));
      }
    }

    await logModerationAction({
      actor: auth.actor,
      action,
      targetType,
      targetId,
      reason,
    });

    return Response.json({ ok: true, status: nextStatus });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to apply decision." },
      { status: 500 },
    );
  }
}
