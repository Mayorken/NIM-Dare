import { count, desc, eq, inArray, sql } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../db";
import { challenges, participants } from "../../../db/schema";
import { screenChallengeTitle } from "../../../lib/content-rules.ts";
import {
  PUBLIC_MODERATION_STATUSES,
  effectiveStatus,
} from "../../../lib/moderation.ts";
import { identify, readParticipantId } from "../../../lib/request-identity.ts";
import { enforceRateLimit } from "../../../lib/rate-limit.ts";
import { isSameOrigin, readSession } from "../../../lib/session.ts";

const seedChallenges = [
  {
    id: "seed-laugh",
    emoji: "⚡",
    title: "Make me laugh in one sentence",
    rewardLuna: 500_000,
    accent: "yellow",
    creatorAddress: null,
    status: "open",
    deadlineAt: new Date("2030-01-01T00:00:00.000Z"),
    createdAt: new Date("2026-07-24T08:00:00.000Z"),
  },
  {
    id: "seed-song",
    emoji: "🎵",
    title: "Name this song from three clues",
    rewardLuna: 300_000,
    accent: "lilac",
    creatorAddress: null,
    status: "open",
    deadlineAt: new Date("2030-01-02T00:00:00.000Z"),
    createdAt: new Date("2026-07-24T07:00:00.000Z"),
  },
  {
    id: "seed-pushups",
    emoji: "🏃",
    title: "20 push-ups in 30 seconds",
    rewardLuna: 1_000_000,
    accent: "mint",
    creatorAddress: null,
    status: "open",
    deadlineAt: new Date("2030-01-03T00:00:00.000Z"),
    createdAt: new Date("2026-07-24T06:00:00.000Z"),
  },
];

async function seedIfEmpty() {
  const db = getDb();
  const [result] = await db.select({ total: count() }).from(challenges);
  if (result.total > 0) return;

  await db.insert(challenges).values(seedChallenges).onConflictDoNothing();
}

function serializeDare(row: {
  id: string;
  emoji: string;
  title: string;
  rewardLuna: number;
  accent: string;
  creatorAddress: string | null;
  status: string;
  winnerAddress: string | null;
  winnerName: string | null;
  payoutTxHash: string | null;
  paidAt: Date | null;
  deadlineAt: Date;
  createdAt: Date;
  cancelledAt: Date | null;
  cancelReason: string | null;
  players: number;
  referrals: number;
}, joined: boolean, viewerAddress: string | null) {
  const isCreator = Boolean(
    row.creatorAddress && viewerAddress && row.creatorAddress === viewerAddress,
  );

  return {
    id: row.id,
    emoji: row.emoji,
    title: row.title,
    reward: row.rewardLuna / 100_000,
    players: row.players,
    referrals: row.referrals,
    deadlineAt: row.deadlineAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    accent: row.accent,
    // Only the owner needs the raw address; publishing every creator address
    // let anyone impersonate a creator back when ownership was self-asserted.
    creatorAddress: isCreator ? row.creatorAddress : null,
    isCreator,
    status: effectiveStatus(row.status, row.deadlineAt),
    winnerName: row.winnerName,
    winnerAddress: row.winnerAddress,
    payoutTxHash: row.payoutTxHash,
    paidAt: row.paidAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    joined,
  };
}

export async function GET(request: Request) {
  try {
    await ensureDatabase();
    await seedIfEmpty();

    const db = getDb();
    const viewerAddress = await readSession(request);

    const rows = await db
      .select({
        id: challenges.id,
        emoji: challenges.emoji,
        title: challenges.title,
        rewardLuna: challenges.rewardLuna,
        accent: challenges.accent,
        creatorAddress: challenges.creatorAddress,
        status: challenges.status,
        winnerAddress: challenges.winnerAddress,
        winnerName: challenges.winnerName,
        payoutTxHash: challenges.payoutTxHash,
        paidAt: challenges.paidAt,
        deadlineAt: challenges.deadlineAt,
        createdAt: challenges.createdAt,
        cancelledAt: challenges.cancelledAt,
        cancelReason: challenges.cancelReason,
        players: count(participants.id),
        referrals: sql<number>`count(${participants.referrerCode})`,
      })
      .from(challenges)
      // Hidden and removed dares never reach the public feed.
      .where(inArray(challenges.moderationStatus, [...PUBLIC_MODERATION_STATUSES]))
      .leftJoin(participants, eq(participants.challengeId, challenges.id))
      .groupBy(challenges.id)
      .orderBy(desc(challenges.createdAt))
      .limit(50);

    const participantId = readParticipantId(request);
    const joinedIds = new Set<string>();

    if (participantId) {
      const joinedRows = await db
        .select({ challengeId: participants.challengeId })
        .from(participants)
        .where(eq(participants.participantId, participantId));
      joinedRows.forEach((row) => joinedIds.add(row.challengeId));
    }

    return Response.json({
      dares: rows.map((row) => serializeDare(row, joinedIds.has(row.id), viewerAddress)),
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to load dares." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return Response.json({ error: "Cross-origin request refused." }, { status: 403 });
    }

    await ensureDatabase();

    // Ownership comes from the signed-in session, never from the request body.
    const creatorAddress = await readSession(request);
    if (!creatorAddress) {
      return Response.json(
        { error: "Connect your Nimiq wallet before creating a dare." },
        { status: 401 },
      );
    }

    const { participantId, ipHash } = await identify(request);
    const limited = await enforceRateLimit("createChallenge", [
      `addr:${creatorAddress}`,
      participantId,
      ipHash,
    ]);
    if (limited) return limited;

    const payload = (await request.json().catch(() => ({}))) as {
      title?: string;
      reward?: number;
    };

    const title = payload.title?.trim() ?? "";
    const reward = Number(payload.reward);

    const screened = screenChallengeTitle(title);
    if (screened.verdict === "block") {
      return Response.json(
        { error: screened.message, reasons: screened.reasons },
        { status: 422 },
      );
    }

    if (!Number.isFinite(reward) || reward < 1 || reward > 100_000) {
      return Response.json(
        { error: "Reward must be between 1 and 100,000 NIM." },
        { status: 400 },
      );
    }

    const now = new Date();
    const [row] = await getDb()
      .insert(challenges)
      .values({
        id: crypto.randomUUID(),
        emoji: "🔥",
        title,
        rewardLuna: Math.round(reward * 100_000),
        accent: "orange",
        creatorAddress,
        status: "open",
        // "review" stays visible but lands in the moderation queue; hiding it
        // outright would punish the false positives this tier exists to catch.
        moderationStatus: screened.verdict === "review" ? "flagged" : "active",
        moderationNote: screened.reasons.join(",") || null,
        deadlineAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        createdAt: now,
      })
      .returning();

    return Response.json(
      {
        dare: serializeDare(
          { ...row, players: 0, referrals: 0 },
          false,
          creatorAddress,
        ),
      },
      { status: 201 },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to create dare." },
      { status: 500 },
    );
  }
}
