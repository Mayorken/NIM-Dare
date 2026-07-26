/**
 * Nimiq address derivation and formatting.
 *
 * `provider.sign()` returns only `{ publicKey, signature }` — it does not tell
 * us which address signed. To bind a signature to an identity we derive the
 * address ourselves and compare it to the one the client claims:
 *
 *   address bytes = Blake2b-256(publicKey)[0..20]
 *   user-friendly = "NQ" + IBAN check digits + base32(address bytes)
 *
 * Verified against known addresses in `tests/nimiq-crypto.test.mjs`.
 */

import { blake2b } from "./blake2b.ts";

// Nimiq's base32 alphabet omits I, O, W and Z to avoid transcription errors.
const BASE32_ALPHABET = "0123456789ABCDEFGHJKLMNPQRSTUVXY";

const ADDRESS_BYTES = 20;
const ADDRESS_BASE32_LENGTH = 32; // 20 bytes * 8 / 5

/** Encode bytes with Nimiq's base32 alphabet. 20 bytes map to 32 chars exactly. */
function toBase32(buf: Uint8Array): string {
  let shift = 3;
  let carry = 0;
  let result = "";

  for (let i = 0; i < buf.length; i++) {
    const byte = buf[i];
    let symbol = carry | (byte >> shift);
    result += BASE32_ALPHABET[symbol & 0x1f];

    if (shift > 5) {
      shift -= 5;
      symbol = byte >> shift;
      result += BASE32_ALPHABET[symbol & 0x1f];
    }

    shift = 5 - shift;
    carry = byte << shift;
    shift = 8 - shift;
  }

  if (shift !== 3) result += BASE32_ALPHABET[carry & 0x1f];

  return result;
}

/**
 * IBAN mod-97-10 over the address body. Letters map to 10..35; the number is
 * reduced in 6-digit chunks so it never exceeds a safe integer.
 */
function ibanCheck(input: string): number {
  const digits = input
    .split("")
    .map((character) => {
      const code = character.toUpperCase().charCodeAt(0);
      return code >= 48 && code <= 57 ? character : String(code - 55);
    })
    .join("");

  let remainder = "";
  for (let i = 0; i < Math.ceil(digits.length / 6); i++) {
    remainder = String(Number(remainder + digits.slice(i * 6, i * 6 + 6)) % 97);
  }

  return Number(remainder);
}

/** Format 20 address bytes as a spaced user-friendly address (`NQ07 0000 …`). */
export function toUserFriendlyAddress(addressBytes: Uint8Array): string {
  if (addressBytes.length !== ADDRESS_BYTES) {
    throw new Error(`A Nimiq address is ${ADDRESS_BYTES} bytes.`);
  }

  const base32 = toBase32(addressBytes);
  const check = `0${98 - ibanCheck(`${base32}NQ00`)}`.slice(-2);

  return `NQ${check}${base32}`.replace(/.{4}/g, "$& ").trim();
}

/** Derive the user-friendly address that owns `publicKey` (32 raw bytes). */
export function addressFromPublicKey(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) {
    throw new Error("An Ed25519 public key is 32 bytes.");
  }

  return toUserFriendlyAddress(blake2b(publicKey, 32).subarray(0, ADDRESS_BYTES));
}

/**
 * Strip formatting so two spellings of one address compare equal.
 * Returns null when the input is not a structurally valid Nimiq address —
 * including when the check digits do not match, which catches typos and
 * fabricated addresses before they reach the database.
 */
export function normalizeAddress(address: string): string | null {
  const compact = address.replace(/\s+/g, "").toUpperCase();

  if (!/^NQ\d{2}[0-9A-Z]{32}$/.test(compact)) return null;

  const body = compact.slice(4);
  // Reject characters outside the alphabet (e.g. I, O, W, Z).
  if ([...body].some((character) => !BASE32_ALPHABET.includes(character))) {
    return null;
  }
  if (body.length !== ADDRESS_BASE32_LENGTH) return null;

  // Re-derive the check digits; a mismatch means the address is not genuine.
  const expected = `0${98 - ibanCheck(`${body}NQ00`)}`.slice(-2);
  if (expected !== compact.slice(2, 4)) return null;

  return compact;
}

/** True when both inputs are valid addresses referring to the same account. */
export function addressesMatch(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const left = normalizeAddress(a);
  const right = normalizeAddress(b);
  return left !== null && left === right;
}
