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
          created_at INTEGER NOT NULL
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
    ]);

    const info = await env.DB.prepare("PRAGMA table_info(challenges)").all<{ name: string }>();
    const columns = new Set(info.results.map((column) => column.name));
    const additions = [
      ["winner_address", "ALTER TABLE challenges ADD COLUMN winner_address TEXT"],
      ["winner_name", "ALTER TABLE challenges ADD COLUMN winner_name TEXT"],
      ["payout_tx_hash", "ALTER TABLE challenges ADD COLUMN payout_tx_hash TEXT"],
      ["paid_at", "ALTER TABLE challenges ADD COLUMN paid_at INTEGER"],
    ] as const;
    const missing = additions
      .filter(([name]) => !columns.has(name))
      .map(([, sql]) => env.DB.prepare(sql));

    if (missing.length) await env.DB.batch(missing);

    const participantInfo = await env.DB.prepare("PRAGMA table_info(participants)").all<{ name: string }>();
    if (!participantInfo.results.some((column) => column.name === "referrer_code")) {
      await env.DB.prepare("ALTER TABLE participants ADD COLUMN referrer_code TEXT").run();
    }
  })();

  return initialization;
}
