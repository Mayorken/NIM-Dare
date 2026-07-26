import { env } from "cloudflare:workers";

/**
 * Fixed-window rate limiting, backed by D1.
 *
 * The counter is incremented with a single atomic upsert rather than a
 * read-then-write, because two concurrent requests doing read-then-write both
 * observe the pre-increment count and both get through — which is exactly the
 * burst a spam limit is supposed to stop.
 */

export type RateLimitRule = {
  /** Requests permitted per window. */
  limit: number;
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  /** Milliseconds until the current window resets. */
  retryAfterMs: number;
};

export const RATE_LIMITS = {
  /** Creating dares is the most expensive action to clean up after. */
  createChallenge: { limit: 5, windowMs: 60 * 60 * 1000 },
  joinChallenge: { limit: 30, windowMs: 60 * 60 * 1000 },
  /** Generous: under-reporting is worse than a few duplicate reports. */
  report: { limit: 20, windowMs: 60 * 60 * 1000 },
  submitProof: { limit: 10, windowMs: 60 * 60 * 1000 },
  uploadMedia: { limit: 10, windowMs: 60 * 60 * 1000 },
  /** Tight, because each attempt costs a signature verification. */
  authAttempt: { limit: 20, windowMs: 15 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;

/**
 * Count one request against `name` for `identity`.
 *
 * Returns `allowed: false` once the limit is exceeded. Callers should treat a
 * null identity as un-limitable and decide for themselves whether to proceed.
 */
export async function consumeRateLimit(
  name: RateLimitName,
  identity: string,
): Promise<RateLimitResult> {
  const rule = RATE_LIMITS[name];
  const now = Date.now();
  const windowFloor = now - rule.windowMs;
  const key = `${name}:${identity}`;

  // If the stored window has expired, reset it to now and start counting from
  // 1; otherwise increment in place. Both branches happen inside one statement.
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count)
     VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start <= ?3 THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= ?3 THEN ?2 ELSE rate_limits.window_start END
     RETURNING count, window_start`,
  )
    .bind(key, now, windowFloor)
    .first<{ count: number; window_start: number }>();

  const count = row?.count ?? 1;
  const windowStart = row?.window_start ?? now;

  return {
    allowed: count <= rule.limit,
    remaining: Math.max(0, rule.limit - count),
    retryAfterMs: Math.max(0, windowStart + rule.windowMs - now),
  };
}

/**
 * Apply a limit to every identity we have for the request. A user who clears
 * cookies is still caught by the IP limit, and vice versa.
 *
 * Returns null when the request is within every limit, or a ready-to-return
 * 429 when it is not.
 */
export async function enforceRateLimit(
  name: RateLimitName,
  identities: Array<string | null>,
): Promise<Response | null> {
  const present = identities.filter((value): value is string => Boolean(value));
  if (present.length === 0) return null;

  const results = await Promise.all(
    present.map((identity) => consumeRateLimit(name, identity)),
  );

  const blocked = results.find((result) => !result.allowed);
  if (!blocked) return null;

  const retryAfterSeconds = Math.ceil(blocked.retryAfterMs / 1000);

  return Response.json(
    {
      error: "You're doing that too often. Try again a little later.",
      retryAfterSeconds,
    },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}

/** Remove expired counters. Called opportunistically, not on a schedule. */
export async function pruneRateLimits(): Promise<void> {
  const longestWindow = Math.max(...Object.values(RATE_LIMITS).map((r) => r.windowMs));
  await env.DB.prepare("DELETE FROM rate_limits WHERE window_start <= ?1")
    .bind(Date.now() - longestWindow)
    .run();
}
