import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";

import { blake2b } from "../lib/blake2b.ts";
import {
  addressFromPublicKey,
  addressesMatch,
  normalizeAddress,
  toUserFriendlyAddress,
} from "../lib/nimiq-address.ts";

const hex = (bytes) => Buffer.from(bytes).toString("hex");

test("blake2b matches the official RFC 7693 vectors", () => {
  assert.equal(
    hex(blake2b(new Uint8Array(0), 32)),
    "0e5751c026e543b2e8ab2eb06099daa1d1e5df47778f7787faab45cdf12fe3a8",
  );
  assert.equal(
    hex(blake2b(Buffer.from("abc"), 32)),
    "bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319",
  );
  assert.equal(
    hex(blake2b(Buffer.from("abc"), 64)),
    "ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d1" +
      "7d87c5392aab792dc252d5de4533cc9518d38aa8dbf1925ab92386edd4009923",
  );
});

test("blake2b agrees with OpenSSL across block boundaries", () => {
  // 127/128/129 straddle the 128-byte block; the larger sizes force several
  // compressions, which is where a broken counter or carry would show up.
  const lengths = [0, 1, 55, 64, 127, 128, 129, 255, 256, 1000, 4096];

  for (const length of lengths) {
    const input = randomBytes(length);
    const expected = createHash("blake2b512").update(input).digest("hex");
    assert.equal(hex(blake2b(input, 64)), expected, `length ${length}`);
  }
});

test("the all-zero address encodes as the known burn address", () => {
  // NQ07 0000… is the canonical Nimiq burn address, so it pins both the
  // base32 alphabet and the IBAN check-digit calculation.
  assert.equal(
    toUserFriendlyAddress(new Uint8Array(20)),
    "NQ07 0000 0000 0000 0000 0000 0000 0000 0000",
  );
});

test("addresses derived from public keys round-trip through validation", () => {
  for (let i = 0; i < 25; i++) {
    const address = addressFromPublicKey(randomBytes(32));

    assert.match(address, /^NQ\d{2}( [0-9A-Z]{4}){8}$/);
    assert.notEqual(normalizeAddress(address), null, `${address} should validate`);
    assert.ok(addressesMatch(address, address.replace(/\s+/g, "").toLowerCase()));
  }
});

test("normalizeAddress rejects malformed and mis-checksummed addresses", () => {
  const valid = "NQ07 0000 0000 0000 0000 0000 0000 0000 0000";

  assert.notEqual(normalizeAddress(valid), null);
  // Wrong check digits — the single most likely forgery or typo.
  assert.equal(normalizeAddress("NQ08 0000 0000 0000 0000 0000 0000 0000 0000"), null);
  // Characters excluded from Nimiq's alphabet.
  assert.equal(normalizeAddress("NQ07 IOWZ 0000 0000 0000 0000 0000 0000 0000"), null);
  assert.equal(normalizeAddress("not an address"), null);
  assert.equal(normalizeAddress(""), null);
  // Too short / too long.
  assert.equal(normalizeAddress("NQ07 0000"), null);
  assert.equal(normalizeAddress(`${valid} 0000`), null);
});

test("addressesMatch is false for different accounts and missing values", () => {
  const a = addressFromPublicKey(randomBytes(32));
  const b = addressFromPublicKey(randomBytes(32));

  assert.ok(!addressesMatch(a, b));
  assert.ok(!addressesMatch(a, null));
  assert.ok(!addressesMatch(null, null));
  // An invalid address must never match, not even itself.
  assert.ok(!addressesMatch("garbage", "garbage"));
});

test("public keys of the wrong size are rejected", () => {
  assert.throws(() => addressFromPublicKey(new Uint8Array(31)));
  assert.throws(() => addressFromPublicKey(new Uint8Array(33)));
  assert.throws(() => toUserFriendlyAddress(new Uint8Array(19)));
});
