import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * `status` tracks the prize lifecycle: open -> paid | cancelled | expired.
 * `moderationStatus` is deliberately separate, because a dare can be hidden by
 * moderation while its prize state is untouched, and restoring it must not
 * resurrect a settled prize.
 */
export const challenges = sqliteTable(
  "challenges",
  {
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

    // Moderation state.
    moderationStatus: text("moderation_status").notNull().default("active"),
    reportCount: integer("report_count").notNull().default(0),
    hiddenAt: integer("hidden_at", { mode: "timestamp_ms" }),
    // Kept for appeals: why a moderator removed or restored the dare.
    moderationNote: text("moderation_note"),

    // Cancellation state.
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
    cancelReason: text("cancel_reason"),
  },
  (table) => [
    index("challenges_moderation_idx").on(table.moderationStatus),
    index("challenges_status_idx").on(table.status),
  ],
);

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

/**
 * Proof-of-completion entries. Media lives in R2; only its key is stored here.
 *
 * `moderationStatus` starts at "pending" for anything carrying media, so an
 * uploaded file is never publicly served before it has been reviewed.
 */
export const submissions = sqliteTable(
  "submissions",
  {
    id: text("id").primaryKey(),
    challengeId: text("challenge_id")
      .notNull()
      .references(() => challenges.id, { onDelete: "cascade" }),
    participantId: text("participant_id").notNull(),
    authorAddress: text("author_address"),

    caption: text("caption"),
    mediaKey: text("media_key"),
    mediaType: text("media_type"),
    mediaBytes: integer("media_bytes"),

    moderationStatus: text("moderation_status").notNull().default("pending"),
    reportCount: integer("report_count").notNull().default(0),
    moderationNote: text("moderation_note"),
    reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("submissions_challenge_idx").on(table.challengeId),
    index("submissions_moderation_idx").on(table.moderationStatus),
  ],
);

/**
 * One row per reporter per target. The unique index is what makes the
 * auto-hide threshold meaningful — without it one person could hide anything
 * by clicking report repeatedly.
 */
export const reports = sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    targetType: text("target_type").notNull(), // "challenge" | "submission"
    targetId: text("target_id").notNull(),
    reporterKey: text("reporter_key").notNull(),
    // Salted hash, never the raw address, so the report log is not a
    // deanonymisation tool if it leaks.
    reporterAddressHash: text("reporter_address_hash"),
    category: text("category").notNull(),
    details: text("details"),
    status: text("status").notNull().default("open"), // open | upheld | dismissed
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("reports_target_reporter_unique").on(
      table.targetType,
      table.targetId,
      table.reporterKey,
    ),
    index("reports_status_idx").on(table.status),
    index("reports_target_idx").on(table.targetType, table.targetId),
  ],
);

/** Append-only audit trail of every moderator decision. */
export const moderationActions = sqliteTable(
  "moderation_actions",
  {
    id: text("id").primaryKey(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("moderation_actions_target_idx").on(table.targetType, table.targetId)],
);

/**
 * Small internal key/value store. Currently holds the generated IP-hash salt
 * so it survives restarts; never expose this table over the API.
 */
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/** Fixed-window counters backing the abuse and spam limits. */
export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: integer("window_start", { mode: "timestamp_ms" }).notNull(),
  count: integer("count").notNull().default(0),
});

/**
 * Single-use login challenges. A nonce that is never consumed would let a
 * captured signature be replayed indefinitely, so `usedAt` is set on
 * redemption and checked before a session is issued.
 */
export const authNonces = sqliteTable(
  "auth_nonces",
  {
    nonce: text("nonce").primaryKey(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("auth_nonces_expiry_idx").on(table.expiresAt)],
);

/**
 * Wallet sessions. Only the SHA-256 of the token is stored, so a database leak
 * does not hand an attacker usable session cookies.
 */
export const walletSessions = sqliteTable(
  "wallet_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    address: text("address").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("wallet_sessions_address_idx").on(table.address)],
);
