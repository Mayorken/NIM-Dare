import { count, eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../../../db";
import { challenges, participants } from "../../../../../db/schema";

function getParticipant(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const existing = cookie.match(/(?:^|;\s*)nim_dare_id=([a-zA-Z0-9-]+)/)?.[1];
  return { id: existing ?? crypto.randomUUID(), isNew: !existing };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await ensureDatabase();
    const { id: challengeId } = await params;
    const payload = await request.json().catch(() => ({})) as { referrerCode?: string };
    const referrerCode = payload.referrerCode?.trim().slice(0, 64) || null;
    const db = getDb();
    const [challenge] = await db
      .select({ id: challenges.id, status: challenges.status })
      .from(challenges)
      .where(eq(challenges.id, challengeId))
      .limit(1);

    if (!challenge) {
      return Response.json({ error: "Dare not found." }, { status: 404 });
    }
    if (challenge.status !== "open") {
      return Response.json({ error: "This dare is no longer open." }, { status: 409 });
    }

    const participant = getParticipant(request);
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
      headers.set(
        "Set-Cookie",
        `nim_dare_id=${participant.id}; Path=/; Max-Age=31536000; SameSite=Lax; Secure; HttpOnly`,
      );
    }

    return Response.json({ joined: true, players: result.players }, { headers });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to join dare." },
      { status: 500 },
    );
  }
}
