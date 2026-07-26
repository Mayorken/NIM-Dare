/**
 * Verifying that a Nimiq account signed a given message.
 *
 * `provider.sign()` hands back `{ publicKey, signature }` and nothing else, so
 * "address X signed this" is proved in two steps:
 *
 *   1. Ed25519-verify the signature against the public key (WebCrypto).
 *   2. Derive the address from that public key and compare it to the claimed
 *      one (see `nimiq-address.ts`).
 *
 * Step 2 is what stops a caller from pairing someone else's address with their
 * own keypair. Skipping it would leave the address entirely self-asserted —
 * which is the hole this module exists to close.
 */

import { addressFromPublicKey, addressesMatch } from "./nimiq-address.ts";

/**
 * Nimiq prefixes signed messages so a signature can never be replayed as a
 * transaction, then signs the SHA-256 of that framing:
 *
 *   sign( sha256( "\x16Nimiq Signed Message:\n" + byteLength + message ) )
 */
const SIGNED_MESSAGE_PREFIX = "\x16Nimiq Signed Message:\n";

function fromHex(value: string): Uint8Array | null {
  const clean = value.trim().replace(/^0x/i, "");
  if (clean.length === 0 || clean.length % 2 !== 0) return null;
  if (!/^[0-9a-f]+$/i.test(clean)) return null;

  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function fromBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value.trim().replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Wallets differ on hex vs base64; accept either and let length decide. */
function decodeBytes(value: string, expectedLength: number): Uint8Array | null {
  const hex = fromHex(value);
  if (hex?.length === expectedLength) return hex;

  const base64 = fromBase64(value);
  if (base64?.length === expectedLength) return base64;

  return null;
}

/**
 * The byte strings a wallet might plausibly have signed for `message`.
 *
 * The prefixed form is what Nimiq documents. The bare form is included because
 * the Mini App SDK's `sign()` is a thin pass-through to the wallet and its
 * exact framing is not documented; accepting either costs nothing, because
 * both are still bound to the same public key and the same single-use nonce.
 * If a wallet used some third framing, verification fails closed.
 */
async function candidateDigests(message: string): Promise<Uint8Array[]> {
  const encoder = new TextEncoder();
  const raw = encoder.encode(message);
  const framed = encoder.encode(`${SIGNED_MESSAGE_PREFIX}${raw.length}${message}`);

  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", framed));

  return [digest, raw];
}

async function verifyEd25519(
  publicKey: Uint8Array,
  signature: Uint8Array,
  data: Uint8Array,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      publicKey as BufferSource,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      signature as BufferSource,
      data as BufferSource,
    );
  } catch {
    // A malformed key throws rather than returning false.
    return false;
  }
}

export type SignatureCheck =
  | { ok: true; address: string }
  | { ok: false; reason: string };

/**
 * Confirm that `claimedAddress` signed `message`.
 *
 * `message` must be a value the server issued and has not accepted before —
 * otherwise a captured signature can be replayed forever.
 */
export async function verifyAddressSignature(input: {
  claimedAddress: string;
  message: string;
  publicKey: string;
  signature: string;
}): Promise<SignatureCheck> {
  const publicKey = decodeBytes(input.publicKey, 32);
  if (!publicKey) return { ok: false, reason: "Public key is not 32 bytes." };

  const signature = decodeBytes(input.signature, 64);
  if (!signature) return { ok: false, reason: "Signature is not 64 bytes." };

  let derived: string;
  try {
    derived = addressFromPublicKey(publicKey);
  } catch {
    return { ok: false, reason: "Public key could not be converted to an address." };
  }

  // Bind the key to the identity before spending time on the signature.
  if (!addressesMatch(derived, input.claimedAddress)) {
    return { ok: false, reason: "Signature belongs to a different account." };
  }

  for (const data of await candidateDigests(input.message)) {
    if (await verifyEd25519(publicKey, signature, data)) {
      return { ok: true, address: derived };
    }
  }

  return { ok: false, reason: "Signature did not match the requested message." };
}
