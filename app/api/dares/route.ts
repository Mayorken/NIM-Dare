import { count, desc, eq, sql } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../db";
import { challenges, participants } from "../../../db/schema";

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

function participantIdFromRequest(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  return cookie.match(/(?:^|;\s*)nim_dare_id=([a-zA-Z0-9-]+)/)?.[1] ?? null;
}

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
  players: number;
  referrals: number;
}, joined: boolean) {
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
    creatorAddress: row.creatorAddress,
    status: row.status,
    winnerAddress: row.winnerAddress,
    winnerName: row.winnerName,
    payoutTxHash: row.payoutTxHash,
    paidAt: row.paidAt?.toISOString() ?? null,
    joined,
  };
}

export async function GET(request: Request) {
  try {
    await ensureDatabase();
    await seedIfEmpty();

    const db = getDb();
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
        players: count(participants.id),
        referrals: sql<number>`count(${participants.referrerCode})`,
      })
      .from(challenges)
      .leftJoin(participants, eq(participants.challengeId, challenges.id))
      .groupBy(challenges.id)
      .orderBy(desc(challenges.createdAt))
      .limit(50);

    const participantId = participantIdFromRequest(request);
    const joinedIds = new Set<string>();

    if (participantId) {
      const joinedRows = await db
        .select({ challengeId: participants.challengeId })
        .from(participants)
        .where(eq(participants.participantId, participantId));
      joinedRows.forEach((row) => joinedIds.add(row.challengeId));
    }

    return Response.json({
      dares: rows.map((row) => serializeDare(row, joinedIds.has(row.id))),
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
    await ensureDatabase();
    const payload = (await request.json()) as {
      title?: string;
      reward?: number;
      creatorAddress?: string;
    };

    const title = payload.title?.trim() ?? "";
    const reward = Number(payload.reward);

    if (!title || title.length > 90) {
      return Response.json({ error: "Challenge must be between 1 and 90 characters." }, { status: 400 });
    }

    if (!Number.isFinite(reward) || reward < 1 || reward > 100_000) {
      return Response.json({ error: "Reward must be between 1 and 100,000 NIM." }, { status: 400 });
    }

    const now = new Date();
    const id = crypto.randomUUID();
    const [row] = await getDb()
      .insert(challenges)
      .values({
        id,
        emoji: "🔥",
        title,
        rewardLuna: Math.round(reward * 100_000),
        accent: "orange",
        creatorAddress: payload.creatorAddress?.trim() || null,
        status: "open",
        deadlineAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        createdAt: now,
      })
      .returning();

    return Response.json({
      dare: serializeDare({ ...row, players: 0, referrals: 0 }, false),
    }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to create dare." },
      { status: 500 },
    );
  }
}
