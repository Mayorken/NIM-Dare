import { env } from "cloudflare:workers";

import { getDb } from "../db";
import { walletSessions } from "../db/schema";
import { and, eq, gt } from "drizzle-orm";
import { normalizeAddress } from "./nimiq-address.ts";
import { readCookie } from "./request-identity.ts";

/**
 * Wallet sessions.
 *
 * Before this existed, "who owns this dare" was whatever `creatorAddress` the
 * client put in the request body — so anyone could record a payout against
 * someone else's dare, since every address is public in the feed. A session is
 * issued only after a signature proves control of the account's private key.
 */

const SESSION_COOKIE = "nim_dare_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NONCE_TTL_MS = 5 * 60 * 1000;

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The exact string the wallet is asked to sign. */
export function loginMessage(nonce: string): string {
  return [
    "NIM Dare sign-in",
    "",
    "Signing this proves you control this account.",
    "It does not move any NIM.",
    "",
    `Nonce: ${nonce}`,
  ].join("\n");
}

/** Issue a single-use login challenge. */
export async function issueNonce(): Promise<{ nonce: string; message: string; expiresAt: number }> {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const now = Date.now();
  const expiresAt = now + NONCE_TTL_MS;

  await env.DB.prepare(
    "INSERT INTO auth_nonces (nonce, created_at, expires_at, used_at) VALUES (?1, ?2, ?3, NULL)",
  )
    .bind(nonce, now, expiresAt)
    .run();

  return { nonce, message: loginMessage(nonce), expiresAt };
}

/**
 * Mark a nonce used, returning false if it was already spent or has expired.
 *
 * The check and the write are one statement: with a separate SELECT then
 * UPDATE, two requests replaying the same captured signature could both pass
 * the check before either wrote.
 */
export async function consumeNonce(nonce: string): Promise<boolean> {
  if (!/^[a-f0-9]{32}$/.test(nonce)) return false;

  const now = Date.now();
  const row = await env.DB.prepare(
    `UPDATE auth_nonces SET used_at = ?1
     WHERE nonce = ?2 AND used_at IS NULL AND expires_at > ?1
     RETURNING nonce`,
  )
    .bind(now, nonce)
    .first<{ nonce: string }>();

  return Boolean(row);
}

/** Create a session for a proven address. Returns the cookie to set. */
export async function createSession(address: string): Promise<string> {
  const normalized = normalizeAddress(address);
  if (!normalized) throw new Error("Refusing to create a session for an invalid address.");

  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
  const now = Date.now();

  await getDb()
    .insert(walletSessions)
    .values({
      tokenHash: await sha256Hex(token),
      address: normalized,
      createdAt: new Date(now),
      expiresAt: new Date(now + SESSION_TTL_MS),
    });

  // Strict: every use is a same-origin fetch from the app itself, so there is
  // no reason to send this cookie on cross-site requests.
  return [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    "SameSite=Strict",
    "Secure",
    "HttpOnly",
  ].join("; ");
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Strict; Secure; HttpOnly`;
}

/** The address proven by this request's session, or null. */
export async function readSession(request: Request): Promise<string | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{40,80}$/.test(token)) return null;

  const [row] = await getDb()
    .select({ address: walletSessions.address })
    .from(walletSessions)
    .where(
      and(
        eq(walletSessions.tokenHash, await sha256Hex(token)),
        gt(walletSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return row?.address ?? null;
}

export async function destroySession(request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;

  await getDb()
    .delete(walletSessions)
    .where(eq(walletSessions.tokenHash, await sha256Hex(token)));
}

/**
 * Reject cross-origin state-changing requests.
 *
 * SameSite=Strict already covers current browsers; this is the belt-and-braces
 * check for anything that sends the cookie anyway.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Non-browser or same-origin navigation.

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

/** Remove expired sessions and nonces. */
export async function pruneAuth(): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM wallet_sessions WHERE expires_at <= ?1").bind(now),
    env.DB.prepare("DELETE FROM auth_nonces WHERE expires_at <= ?1").bind(now),
  ]);
}
