import { ensureDatabase } from "../../../../db";
import { normalizeAddress } from "../../../../lib/nimiq-address.ts";
import { identify } from "../../../../lib/request-identity.ts";
import { enforceRateLimit } from "../../../../lib/rate-limit.ts";
import { verifyAddressSignature } from "../../../../lib/signature.ts";
import {
  clearSessionCookie,
  consumeNonce,
  createSession,
  destroySession,
  isSameOrigin,
  loginMessage,
  readSession,
} from "../../../../lib/session.ts";

/** Who the current session belongs to, if anyone. */
export async function GET(request: Request) {
  try {
    await ensureDatabase();
    return Response.json({ address: await readSession(request) });
  } catch {
    // A missing session is not an error worth surfacing.
    return Response.json({ address: null });
  }
}

/**
 * Step two of wallet sign-in: exchange a signed nonce for a session.
 *
 * The nonce is consumed *before* the signature is checked, so a failed attempt
 * still burns it. That costs a user one extra round-trip on a genuine error
 * and removes any window in which the same nonce could be tried repeatedly.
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

    const payload = (await request.json().catch(() => ({}))) as {
      address?: string;
      publicKey?: string;
      signature?: string;
      nonce?: string;
    };

    const address = normalizeAddress(payload.address ?? "");
    const publicKey = payload.publicKey?.trim() ?? "";
    const signature = payload.signature?.trim() ?? "";
    const nonce = payload.nonce?.trim() ?? "";

    if (!address || !publicKey || !signature || !nonce) {
      return Response.json(
        { error: "Address, public key, signature and nonce are all required." },
        { status: 400 },
      );
    }

    if (!(await consumeNonce(nonce))) {
      return Response.json(
        { error: "That sign-in request expired. Please try again." },
        { status: 400 },
      );
    }

    const verified = await verifyAddressSignature({
      claimedAddress: address,
      message: loginMessage(nonce),
      publicKey,
      signature,
    });

    if (!verified.ok) {
      return Response.json({ error: verified.reason }, { status: 401 });
    }

    return Response.json(
      { address: verified.address },
      { headers: { "Set-Cookie": await createSession(verified.address) } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to complete sign-in." },
      { status: 500 },
    );
  }
}

/** Sign out. */
export async function DELETE(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return Response.json({ error: "Cross-origin request refused." }, { status: 403 });
    }

    await ensureDatabase();
    await destroySession(request);

    return Response.json(
      { address: null },
      { headers: { "Set-Cookie": clearSessionCookie() } },
    );
  } catch {
    // Always clear the cookie, even if the row could not be deleted.
    return Response.json(
      { address: null },
      { headers: { "Set-Cookie": clearSessionCookie() } },
    );
  }
}
