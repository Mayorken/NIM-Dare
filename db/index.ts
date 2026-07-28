import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function getDb() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  return drizzle(env.DB, { schema });
}

/**
 * Columns added to existing tables after their initial release. SQLite can only
 * add one column per ALTER, and `IF NOT EXISTS` is not supported there, so each
 * is applied only when PRAGMA says it is missing.
 *
 * Defaults matter: existing rows predate moderation and must land in the
 * visible, unreported state rather than NULL.
 */
const CHALLENGE_COLUMNS = [
  ["winner_address", "ALTER TABLE challenges ADD COLUMN winner_address TEXT"],
  ["winner_name", "ALTER TABLE challenges ADD COLUMN winner_name TEXT"],
  ["payout_tx_hash", "ALTER TABLE challenges ADD COLUMN payout_tx_hash TEXT"],
  ["paid_at", "ALTER TABLE challenges ADD COLUMN paid_at INTEGER"],
  [
    "moderation_status",
    "ALTER TABLE challenges ADD COLUMN moderation_status TEXT DEFAULT 'active' NOT NULL",
  ],
  [
    "report_count",
    "ALTER TABLE challenges ADD COLUMN report_count INTEGER DEFAULT 0 NOT NULL",
  ],
  ["hidden_at", "ALTER TABLE challenges ADD COLUMN hidden_at INTEGER"],
  ["moderation_note", "ALTER TABLE challenges ADD COLUMN moderation_note TEXT"],
  ["cancelled_at", "ALTER TABLE challenges ADD COLUMN cancelled_at INTEGER"],
  ["cancel_reason", "ALTER TABLE challenges ADD COLUMN cancel_reason TEXT"],
] as const;

let initialization: Promise<void> | null = null;

export function ensureDatabase() {
  if (!env.DB) {
    throw new Error("Cloudflare D1 binding `DB` is unavailable.");
  }

  initialization ??= (async () => {
    await env.DB.batch([
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS challenges (
          id TEXT PRIMARY KEY NOT NULL,
          emoji TEXT DEFAULT '🔥' NOT NULL,
          title TEXT NOT NULL,
          reward_luna INTEGER NOT NULL,
          accent TEXT DEFAULT 'yellow' NOT NULL,
          creator_address TEXT,
          status TEXT DEFAULT 'open' NOT NULL,
          winner_address TEXT,
          winner_name TEXT,
          payout_tx_hash TEXT,
          paid_at INTEGER,
          deadline_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          moderation_status TEXT DEFAULT 'active' NOT NULL,
          report_count INTEGER DEFAULT 0 NOT NULL,
          hidden_at INTEGER,
          moderation_note TEXT,
          cancelled_at INTEGER,
          cancel_reason TEXT
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS participants (
          id TEXT PRIMARY KEY NOT NULL,
          challenge_id TEXT NOT NULL,
          participant_id TEXT NOT NULL,
          referrer_code TEXT,
          joined_at INTEGER NOT NULL,
          FOREIGN KEY (challenge_id) REFERENCES challenges(id) ON DELETE CASCADE
        )
      `),
      env.DB.prepare(`
        CREATE UNIQUE INDEX IF NOT EXISTS participants_challenge_device_unique
        ON participants (challenge_id, participant_id)
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS submissions (
          id TEXT PRIMARY KEY NOT NULL,
          challenge_id TEXT NOT NULL,
          participant_id TEXT NOT NULL,
          author_address TEXT,
          caption TEXT,
          media_key TEXT,
          media_type TEXT,
          media_bytes INTEGER,
          moderation_status TEXT DEFAULT 'pending' NOT NULL,
          report_count INTEGER DEFAULT 0 NOT NULL,
          moderation_note TEXT,
          reviewed_at INTEGER,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (challenge_id) REFERENCES challenges(id) ON DELETE CASCADE
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS reports (
          id TEXT PRIMARY KEY NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          reporter_key TEXT NOT NULL,
          reporter_address_hash TEXT,
          category TEXT NOT NULL,
          details TEXT,
          status TEXT DEFAULT 'open' NOT NULL,
          created_at INTEGER NOT NULL,
          resolved_at INTEGER
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS moderation_actions (
          id TEXT PRIMARY KEY NOT NULL,
          actor TEXT NOT NULL,
          action TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          reason TEXT,
          created_at INTEGER NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS rate_limits (
          key TEXT PRIMARY KEY NOT NULL,
          window_start INTEGER NOT NULL,
          count INTEGER DEFAULT 0 NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS auth_nonces (
          nonce TEXT PRIMARY KEY NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          used_at INTEGER
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS wallet_sessions (
          token_hash TEXT PRIMARY KEY NOT NULL,
          address TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `),
      // One report per reporter per target; the auto-hide threshold counts
      // rows, so without this a single reporter could hide anything.
      env.DB.prepare(`
        CREATE UNIQUE INDEX IF NOT EXISTS reports_target_reporter_unique
        ON reports (target_type, target_id, reporter_key)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS reports_status_idx ON reports (status)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS reports_target_idx ON reports (target_type, target_id)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS submissions_challenge_idx ON submissions (challenge_id)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS submissions_moderation_idx ON submissions (moderation_status)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS moderation_actions_target_idx
        ON moderation_actions (target_type, target_id)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS auth_nonces_expiry_idx ON auth_nonces (expires_at)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS wallet_sessions_address_idx ON wallet_sessions (address)
      `),
    ]);

    const info = await env.DB.prepare("PRAGMA table_info(challenges)").all<{ name: string }>();
    const columns = new Set(info.results.map((column) => column.name));
    const missing = CHALLENGE_COLUMNS
      .filter(([name]) => !columns.has(name))
      .map(([, sql]) => env.DB.prepare(sql));

    if (missing.length) await env.DB.batch(missing);

    const participantInfo = await env.DB.prepare("PRAGMA table_info(participants)").all<{ name: string }>();
    if (!participantInfo.results.some((column) => column.name === "referrer_code")) {
      await env.DB.prepare("ALTER TABLE participants ADD COLUMN referrer_code TEXT").run();
    }

    // These indexes reference columns introduced by the compatibility
    // migration above. Creating them in the initial batch would make an older
    // database fail before the missing columns could be added.
    await env.DB.batch([
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS challenges_moderation_idx ON challenges (moderation_status)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS challenges_status_idx ON challenges (status)
      `),
    ]);

    // Starter dares were useful during development but must never appear in
    // the submitted product. Clean up their dependent rows before removing the
    // exact, reserved seed IDs from existing databases.
    const starterIds = "('seed-laugh', 'seed-song', 'seed-pushups')";
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM submissions WHERE challenge_id IN ${starterIds}`),
      env.DB.prepare(`DELETE FROM participants WHERE challenge_id IN ${starterIds}`),
      env.DB.prepare(`DELETE FROM challenges WHERE id IN ${starterIds}`),
    ]);
  })();

  return initialization;
}
