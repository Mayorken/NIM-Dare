import { env } from "cloudflare:workers";

/**
 * Moderator authentication.
 *
 * There are no user accounts, so the review queue is gated by a shared secret
 * supplied as `MODERATION_ADMIN_TOKEN`. When that variable is not set the
 * queue is disabled entirely rather than left open — an unset secret must
 * never mean "no check required".
 */

function timingSafeEqual(a: string, b: string): boolean {
  // Compare over a fixed length so the loop count does not reveal the secret's
  // length, and never short-circuit on the first mismatch.
  const length = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;

  for (let i = 0; i < length; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }

  return difference === 0;
}

export type AdminCheck =
  | { ok: true; actor: string }
  | { ok: false; status: number; error: string };

/** Authenticate a moderator request via `Authorization: Bearer <token>`. */
export function requireAdmin(request: Request): AdminCheck {
  const configured = (env as unknown as { MODERATION_ADMIN_TOKEN?: string })
    .MODERATION_ADMIN_TOKEN;

  if (!configured) {
    return {
      ok: false,
      status: 503,
      error:
        "Moderation review is not configured. Set MODERATION_ADMIN_TOKEN to enable it.",
    };
  }

  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

  if (!token || !timingSafeEqual(token, configured)) {
    return { ok: false, status: 401, error: "Moderator authentication required." };
  }

  return { ok: true, actor: "moderator" };
}
