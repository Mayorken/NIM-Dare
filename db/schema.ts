import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const challenges = sqliteTable("challenges", {
  id: text("id").primaryKey(),
  emoji: text("emoji").notNull().default("🔥"),
  title: text("title").notNull(),
  rewardLuna: integer("reward_luna").notNull(),
  accent: text("accent").notNull().default("yellow"),
  creatorAddress: text("creator_address"),
  status: text("status").notNull().default("open"),
  winnerAddress: text("winner_address"),
  winnerName: text("winner_name"),
  payoutTxHash: text("payout_tx_hash"),
  paidAt: integer("paid_at", { mode: "timestamp_ms" }),
  deadlineAt: integer("deadline_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const participants = sqliteTable(
  "participants",
  {
    id: text("id").primaryKey(),
    challengeId: text("challenge_id")
      .notNull()
      .references(() => challenges.id, { onDelete: "cascade" }),
    participantId: text("participant_id").notNull(),
    referrerCode: text("referrer_code"),
    joinedAt: integer("joined_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("participants_challenge_device_unique").on(
      table.challengeId,
      table.participantId,
    ),
  ],
);
