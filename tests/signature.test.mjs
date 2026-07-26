import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign as nodeSign } from "node:crypto";
import test from "node:test";

import { addressFromPublicKey } from "../lib/nimiq-address.ts";
import { verifyAddressSignature } from "../lib/signature.ts";

const SIGNED_MESSAGE_PREFIX = "\x16Nimiq Signed Message:\n";

/** Generate an Ed25519 keypair and expose the raw 32-byte public key. */
function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  // SPKI for Ed25519 is a 12-byte header followed by the raw key.
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  return { privateKey, rawPublicKey: new Uint8Array(raw) };
}

const hex = (bytes) => Buffer.from(bytes).toString("hex");

/** The digest a Nimiq wallet signs for a plain-text message. */
function framedDigest(message) {
  const byteLength = Buffer.byteLength(message, "utf8");
  return createHash("sha256")
    .update(`${SIGNED_MESSAGE_PREFIX}${byteLength}${message}`, "utf8")
    .digest();
}

test("accepts a signature over the Nimiq-framed digest", async () => {
  const { privateKey, rawPublicKey } = keypair();
  const message = "nim-dare-login:8f14e45fceea167a";

  const signature = nodeSign(null, framedDigest(message), privateKey);

  const result = await verifyAddressSignature({
    claimedAddress: addressFromPublicKey(rawPublicKey),
    message,
    publicKey: hex(rawPublicKey),
    signature: hex(signature),
  });

  assert.equal(result.ok, true);
});

test("accepts a signature over the bare message", async () => {
  const { privateKey, rawPublicKey } = keypair();
  const message = "nim-dare-login:0cc175b9c0f1b6a8";

  const signature = nodeSign(null, Buffer.from(message, "utf8"), privateKey);

  const result = await verifyAddressSignature({
    claimedAddress: addressFromPublicKey(rawPublicKey),
    message,
    publicKey: hex(rawPublicKey),
    signature: hex(signature),
  });

  assert.equal(result.ok, true);
});

test("accepts base64 encodings as well as hex", async () => {
  const { privateKey, rawPublicKey } = keypair();
  const message = "nim-dare-login:base64";
  const signature = nodeSign(null, framedDigest(message), privateKey);

  const result = await verifyAddressSignature({
    claimedAddress: addressFromPublicKey(rawPublicKey),
    message,
    publicKey: Buffer.from(rawPublicKey).toString("base64"),
    signature: signature.toString("base64"),
  });

  assert.equal(result.ok, true);
});

test("rejects a signature paired with someone else's address", async () => {
  const signer = keypair();
  const victim = keypair();
  const message = "nim-dare-login:impersonation";

  // Valid signature, but claiming to be a different account. This is exactly
  // the forgery the unverified creatorAddress field allowed.
  const signature = nodeSign(null, framedDigest(message), signer.privateKey);

  const result = await verifyAddressSignature({
    claimedAddress: addressFromPublicKey(victim.rawPublicKey),
    message,
    publicKey: hex(signer.rawPublicKey),
    signature: hex(signature),
  });

  assert.equal(result.ok, false);
  assert.match(result.reason, /different account/);
});

test("rejects a signature over a different message", async () => {
  const { privateKey, rawPublicKey } = keypair();

  const signature = nodeSign(null, framedDigest("nim-dare-login:aaa"), privateKey);

  const result = await verifyAddressSignature({
    claimedAddress: addressFromPublicKey(rawPublicKey),
    message: "nim-dare-login:bbb",
    publicKey: hex(rawPublicKey),
    signature: hex(signature),
  });

  assert.equal(result.ok, false);
  assert.match(result.reason, /did not match/);
});

test("rejects tampered signatures and malformed inputs", async () => {
  const { privateKey, rawPublicKey } = keypair();
  const message = "nim-dare-login:tamper";
  const signature = nodeSign(null, framedDigest(message), privateKey);

  const flipped = Buffer.from(signature);
  flipped[0] ^= 0x01;

  const address = addressFromPublicKey(rawPublicKey);

  const tampered = await verifyAddressSignature({
    claimedAddress: address,
    message,
    publicKey: hex(rawPublicKey),
    signature: hex(flipped),
  });
  assert.equal(tampered.ok, false);

  const shortKey = await verifyAddressSignature({
    claimedAddress: address,
    message,
    publicKey: "abcd",
    signature: hex(signature),
  });
  assert.equal(shortKey.ok, false);
  assert.match(shortKey.reason, /32 bytes/);

  const shortSignature = await verifyAddressSignature({
    claimedAddress: address,
    message,
    publicKey: hex(rawPublicKey),
    signature: "abcd",
  });
  assert.equal(shortSignature.ok, false);
  assert.match(shortSignature.reason, /64 bytes/);

  const garbageAddress = await verifyAddressSignature({
    claimedAddress: "definitely not an address",
    message,
    publicKey: hex(rawPublicKey),
    signature: hex(signature),
  });
  assert.equal(garbageAddress.ok, false);
});
