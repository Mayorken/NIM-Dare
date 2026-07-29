import { count, eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../../../db";
import { challenges, participants } from "../../../../../db/schema";
import { MODERATION_STATUS, effectiveStatus } from "../../../../../lib/moderation.ts";
import {
  identify,
  participantCookie,
  readParticipantId,
} from "../../../../../lib/request-identity.ts";
import { enforceRateLimit } from "../../../../../lib/rate-limit.ts";
import { isSameOrigin, readSession } from "../../../../../lib/session.ts";

function getParticipant(request: Request) {
  const existing = readParticipantId(request);
  return { id: existing ?? crypto.randomUUID(), isNew: !existing };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (!isSameOrigin(request)) {
      return Response.json({ error: "Cross-origin request refused." }, { status: 403 });
    }

    await ensureDatabase();
    if (!(await readSession(request))) {
      return Response.json(
        { error: "Connect Nimiq Pay before joining a dare." },
        { status: 401 },
      );
    }

    const { id: challengeId } = await params;
    const payload = await request.json().catch(() => ({})) as { referrerCode?: string };
    const referrerCode = payload.referrerCode?.trim().slice(0, 64) || null;
    const participant = getParticipant(request);
    const { ipHash } = await identify(request);
    const limited = await enforceRateLimit("joinChallenge", [participant.id, ipHash]);
    if (limited) return limited;

    const db = getDb();
    const [challenge] = await db
      .select({
        id: challenges.id,
        status: challenges.status,
        deadlineAt: challenges.deadlineAt,
        moderationStatus: challenges.moderationStatus,
      })
      .from(challenges)
      .where(eq(challenges.id, challengeId))
      .limit(1);

    if (!challenge) {
      return Response.json({ error: "Dare not found." }, { status: 404 });
    }
    if (
      challenge.moderationStatus === MODERATION_STATUS.hidden ||
      challenge.moderationStatus === MODERATION_STATUS.removed
    ) {
      return Response.json({ error: "Dare not found." }, { status: 404 });
    }
    if (effectiveStatus(challenge.status, challenge.deadlineAt) !== "open") {
      return Response.json({ error: "This dare is no longer open." }, { status: 409 });
    }

    await db
      .insert(participants)
      .values({
        id: crypto.randomUUID(),
        challengeId,
        participantId: participant.id,
        referrerCode,
        joinedAt: new Date(),
      })
      .onConflictDoNothing();

    const [result] = await db
      .select({ players: count() })
      .from(participants)
      .where(eq(participants.challengeId, challengeId));

    const headers = new Headers();
    if (participant.isNew) {
      headers.set("Set-Cookie", participantCookie(participant.id));
    }

    return Response.json({ joined: true, players: result.players }, { headers });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to join dare." },
      { status: 500 },
    );
  }
}
