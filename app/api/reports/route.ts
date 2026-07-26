import { eq } from "drizzle-orm";

import { ensureDatabase, getDb } from "../../../db";
import { challenges, submissions } from "../../../db/schema";
import { screenReportDetails } from "../../../lib/content-rules.ts";
import {
  isReportCategory,
  recordReport,
  REPORT_CATEGORIES,
  type ReportTarget,
} from "../../../lib/moderation.ts";
import {
  hashWithSalt,
  identify,
  participantCookie,
  readParticipantId,
  reporterKey,
} from "../../../lib/request-identity.ts";
import { enforceRateLimit } from "../../../lib/rate-limit.ts";
import { isSameOrigin, readSession } from "../../../lib/session.ts";

/** The categories the client should offer. */
export async function GET() {
  return Response.json({ categories: REPORT_CATEGORIES });
}

async function targetExists(targetType: ReportTarget, targetId: string): Promise<boolean> {
  const db = getDb();

  if (targetType === "challenge") {
    const [row] = await db
      .select({ id: challenges.id })
      .from(challenges)
      .where(eq(challenges.id, targetId))
      .limit(1);
    return Boolean(row);
  }

  const [row] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, targetId))
    .limit(1);
  return Boolean(row);
}

/**
 * Report a dare or a proof submission.
 *
 * Reporting deliberately does not require a wallet — requiring sign-in to
 * report harmful content suppresses exactly the reports that matter most.
 * A cookie or IP is enough to de-duplicate.
 */
export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return Response.json({ error: "Cross-origin request refused." }, { status: 403 });
    }

    await ensureDatabase();

    const { participantId, ipHash } = await identify(request);
    const limited = await enforceRateLimit("report", [participantId, ipHash]);
    if (limited) return limited;

    const payload = (await request.json().catch(() => ({}))) as {
      targetType?: string;
      targetId?: string;
      category?: string;
      details?: string;
    };

    const targetType = payload.targetType === "submission" ? "submission" : "challenge";
    const targetId = payload.targetId?.trim() ?? "";
    const category = payload.category?.trim() ?? "";
    const details = payload.details?.trim() ?? "";

    if (!targetId) {
      return Response.json({ error: "Nothing was selected to report." }, { status: 400 });
    }
    if (!isReportCategory(category)) {
      return Response.json({ error: "Choose a reason for the report." }, { status: 400 });
    }

    const screened = screenReportDetails(details);
    if (screened.verdict === "block") {
      return Response.json({ error: screened.message }, { status: 422 });
    }

    if (!(await targetExists(targetType, targetId))) {
      return Response.json({ error: "That content no longer exists." }, { status: 404 });
    }

    const viewerAddress = await readSession(request);
    // Mint the id first so a first-time anonymous reporter has a stable key to
    // de-duplicate on, rather than being turned away.
    const existingParticipant = readParticipantId(request);
    const participantForReport = existingParticipant ?? crypto.randomUUID();
    const key = await reporterKey(request, viewerAddress, participantForReport);

    if (!key) {
      return Response.json(
        { error: "We could not identify this request well enough to accept a report." },
        { status: 400 },
      );
    }

    const outcome = await recordReport({
      targetType,
      targetId,
      reporterKey: key,
      reporterAddressHash: viewerAddress ? await hashWithSalt(viewerAddress) : null,
      category,
      details: details || null,
    });

    const headers = new Headers();
    // Persist the id so this reporter's repeat reports de-duplicate.
    if (!existingParticipant) {
      headers.set("Set-Cookie", participantCookie(participantForReport));
    }

    return Response.json(
      {
        // Never reveal the running total — that turns the endpoint into a
        // probe for how close something is to being hidden.
        received: true,
        alreadyReported: !outcome.recorded,
      },
      { status: 201, headers },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to submit report." },
      { status: 500 },
    );
  }
}
