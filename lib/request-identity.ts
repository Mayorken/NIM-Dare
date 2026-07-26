import { env } from "cloudflare:workers";

import { getDb } from "../db";
import { appSettings } from "../db/schema";
import { eq } from "drizzle-orm";

/**
 * Who is making this request, for rate limiting and report de-duplication.
 *
 * There are no user accounts, so identity is a long-lived cookie plus the
 * client IP. Both are weak on their own — a cookie can be cleared and an IP
 * can be shared by a whole household — so limits are applied to each
 * independently rather than pretending the pair is a stable user id.
 */

const PARTICIPANT_COOKIE = "nim_dare_id";

export type RequestIdentity = {
  /** Cookie-based id, stable per browser. Null until the cookie is set. */
  participantId: string | null;
  /** Salted hash of the client IP. The raw address is never stored. */
  ipHash: string | null;
};

export function readCookie(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(
    new RegExp(`(?:^|;\\s*)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]+)`),
  );
  return match?.[1] ?? null;
}

export function readParticipantId(request: Request): string | null {
  const value = readCookie(request, PARTICIPANT_COOKIE);
  return value && /^[a-zA-Z0-9-]{8,64}$/.test(value) ? value : null;
}

export function participantCookie(id: string): string {
  return `${PARTICIPANT_COOKIE}=${id}; Path=/; Max-Age=31536000; SameSite=Lax; Secure; HttpOnly`;
}

/** Cloudflare sets CF-Connecting-IP; the others are fallbacks for local dev. */
function clientIp(request: Request): string | null {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null
  );
}

/**
 * A per-deployment random salt, persisted on first use.
 *
 * Without a secret salt an IP hash is trivially reversible — the whole IPv4
 * space can be enumerated in seconds — so the hashes would be personal data in
 * all but name. An operator-supplied `MODERATION_SALT` takes precedence; the
 * generated fallback exists so the protection is not silently absent.
 */
let cachedSalt: Promise<string> | null = null;

function loadSalt(): Promise<string> {
  const configured = (env as unknown as { MODERATION_SALT?: string }).MODERATION_SALT;
  if (configured) return Promise.resolve(configured);

  cachedSalt ??= (async () => {
    const db = getDb();
    const [existing] = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, "ip_hash_salt"))
      .limit(1);

    if (existing?.value) return existing.value;

    const generated = crypto.randomUUID().replace(/-/g, "");
    await db
      .insert(appSettings)
      .values({ key: "ip_hash_salt", value: generated })
      .onConflictDoNothing();

    // Re-read: a concurrent request may have won the insert.
    const [stored] = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, "ip_hash_salt"))
      .limit(1);

    return stored?.value ?? generated;
  })();

  return cachedSalt;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Salted hash, truncated — enough to correlate abuse, not to reverse. */
export async function hashWithSalt(value: string): Promise<string> {
  const salt = await loadSalt();
  return (await sha256Hex(`${salt}:${value}`)).slice(0, 32);
}

export async function identify(request: Request): Promise<RequestIdentity> {
  const ip = clientIp(request);
  return {
    participantId: readParticipantId(request),
    ipHash: ip ? await hashWithSalt(ip) : null,
  };
}

/**
 * The key a report is de-duplicated on. Prefers the wallet address (hardest to
 * cycle), then the cookie, then the IP.
 *
 * `fallbackParticipantId` is the id the caller is about to set as a cookie for
 * a first-time anonymous reporter. Without it this returns null whenever there
 * is no cookie *and* no IP header — which is every request behind a proxy that
 * strips them, and would silently make anonymous reporting impossible.
 */
export async function reporterKey(
  request: Request,
  address: string | null,
  fallbackParticipantId?: string,
): Promise<string | null> {
  if (address) return `addr:${await hashWithSalt(address)}`;

  const participantId = readParticipantId(request) ?? fallbackParticipantId;
  if (participantId) return `pid:${await hashWithSalt(participantId)}`;

  const ip = clientIp(request);
  return ip ? `ip:${await hashWithSalt(ip)}` : null;
}
