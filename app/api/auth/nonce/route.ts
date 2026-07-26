import { ensureDatabase } from "../../../../db";
import { identify } from "../../../../lib/request-identity.ts";
import { enforceRateLimit } from "../../../../lib/rate-limit.ts";
import { issueNonce, isSameOrigin, pruneAuth } from "../../../../lib/session.ts";

/**
 * Step one of wallet sign-in: hand out a single-use challenge for the wallet
 * to sign. Rate limited because each subsequent verification costs a signature
 * check, and because unbounded issuance would grow the nonce table freely.
 */
export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return Response.json({ error: "Cross-origin request refused." }, { status: 403 });
    }

    await ensureDatabase();

    const { participantId, ipHash } = await identify(request);
    const limited = await enforceRateLimit("authAttempt", [participantId, ipHash]);
    if (limited) return limited;

    const { nonce, message, expiresAt } = await issueNonce();

    // Opportunistic cleanup; failure here must not break sign-in.
    void pruneAuth().catch(() => {});

    return Response.json({ nonce, message, expiresAt });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to start sign-in." },
      { status: 500 },
    );
  }
}
