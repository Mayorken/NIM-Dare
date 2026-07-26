/**
 * BLAKE2b-256, pure TypeScript.
 *
 * Nimiq derives an account address from an Ed25519 public key with
 * `Blake2b-256(publicKey)[0..20]`. WebCrypto has no Blake2b, and the Workers
 * runtime has no Node `crypto.createHash("blake2b512")`, so the digest is
 * implemented here over 32-bit lanes (JS bitwise ops are 32-bit).
 *
 * Verified against the RFC 7693 / official BLAKE2 test vectors in
 * `tests/nimiq-crypto.test.mjs`.
 */

// IV, split into little-endian (lo, hi) 32-bit pairs.
const BLAKE2B_IV32 = new Uint32Array([
  0xf3bcc908, 0x6a09e667, 0x84caa73b, 0xbb67ae85, 0xfe94f82b, 0x3c6ef372,
  0x5f1d36f1, 0xa54ff53a, 0xade682d1, 0x510e527f, 0x2b3e6c1f, 0x9b05688c,
  0xfb41bd6b, 0x1f83d9ab, 0x137e2179, 0x5be0cd19,
]);

const SIGMA8 = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3,
  11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4,
  7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8,
  9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13,
  2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9,
  12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11,
  13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10,
  6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5,
  10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0,
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3,
];

// Each SIGMA index addresses a (lo, hi) pair, so pre-double it.
const SIGMA82 = new Uint8Array(SIGMA8.map((x) => x * 2));

// Scratch space, reused across calls. Single-threaded runtime, and `compress`
// never yields, so sharing these is safe and avoids per-block allocation.
const v = new Uint32Array(32);
const m = new Uint32Array(32);

type Blake2bState = {
  b: Uint8Array; // 128-byte input buffer
  h: Uint32Array; // 8 chained 64-bit words as (lo, hi)
  t: number; // bytes compressed so far
  c: number; // bytes currently in `b`
  outlen: number;
};

/** v[a..a+1] += v[b..b+1] as a 64-bit add. */
function add64AA(dst: Uint32Array, a: number, b: number) {
  const o0 = dst[a] + dst[b];
  let o1 = dst[a + 1] + dst[b + 1];
  if (o0 >= 0x100000000) o1++;
  dst[a] = o0;
  dst[a + 1] = o1;
}

/** v[a..a+1] += (b1 << 32) | b0, where b0/b1 may arrive sign-extended. */
function add64AC(dst: Uint32Array, a: number, b0: number, b1: number) {
  let o0 = dst[a] + b0;
  if (b0 < 0) o0 += 0x100000000;
  let o1 = dst[a + 1] + b1;
  if (o0 >= 0x100000000) o1++;
  dst[a] = o0;
  dst[a + 1] = o1;
}

function get32(arr: Uint8Array, i: number) {
  return (arr[i] ^ (arr[i + 1] << 8) ^ (arr[i + 2] << 16) ^ (arr[i + 3] << 24)) >>> 0;
}

/** The G mixing function, operating on the shared `v` and `m` scratch arrays. */
function g(a: number, b: number, c: number, d: number, ix: number, iy: number) {
  const x0 = m[ix];
  const x1 = m[ix + 1];
  const y0 = m[iy];
  const y1 = m[iy + 1];

  add64AA(v, a, b);
  add64AC(v, a, x0, x1);

  // v[d] ^= v[a], then rotate right 32 — a lane swap.
  let xor0 = v[d] ^ v[a];
  let xor1 = v[d + 1] ^ v[a + 1];
  v[d] = xor1;
  v[d + 1] = xor0;

  add64AA(v, c, d);

  // v[b] ^= v[c], rotate right 24.
  xor0 = v[b] ^ v[c];
  xor1 = v[b + 1] ^ v[c + 1];
  v[b] = (xor0 >>> 24) ^ (xor1 << 8);
  v[b + 1] = (xor1 >>> 24) ^ (xor0 << 8);

  add64AA(v, a, b);
  add64AC(v, a, y0, y1);

  // v[d] ^= v[a], rotate right 16.
  xor0 = v[d] ^ v[a];
  xor1 = v[d + 1] ^ v[a + 1];
  v[d] = (xor0 >>> 16) ^ (xor1 << 16);
  v[d + 1] = (xor1 >>> 16) ^ (xor0 << 16);

  add64AA(v, c, d);

  // v[b] ^= v[c], rotate right 63.
  xor0 = v[b] ^ v[c];
  xor1 = v[b + 1] ^ v[c + 1];
  v[b] = (xor1 >>> 31) ^ (xor0 << 1);
  v[b + 1] = (xor0 >>> 31) ^ (xor1 << 1);
}

function compress(ctx: Blake2bState, last: boolean) {
  for (let i = 0; i < 16; i++) {
    v[i] = ctx.h[i];
    v[i + 16] = BLAKE2B_IV32[i];
  }

  // Mix the 128-bit counter into v[12..15]. `t` stays well below 2^53 here,
  // so the high half is derived by division rather than a 64-bit shift.
  v[24] = (v[24] ^ ctx.t) >>> 0;
  v[25] = (v[25] ^ (ctx.t / 0x100000000)) >>> 0;

  if (last) {
    v[28] = ~v[28];
    v[29] = ~v[29];
  }

  for (let i = 0; i < 32; i++) m[i] = get32(ctx.b, 4 * i);

  for (let i = 0; i < 12; i++) {
    const s = i * 16;
    g(0, 8, 16, 24, SIGMA82[s + 0], SIGMA82[s + 1]);
    g(2, 10, 18, 26, SIGMA82[s + 2], SIGMA82[s + 3]);
    g(4, 12, 20, 28, SIGMA82[s + 4], SIGMA82[s + 5]);
    g(6, 14, 22, 30, SIGMA82[s + 6], SIGMA82[s + 7]);
    g(0, 10, 20, 30, SIGMA82[s + 8], SIGMA82[s + 9]);
    g(2, 12, 22, 24, SIGMA82[s + 10], SIGMA82[s + 11]);
    g(4, 14, 16, 26, SIGMA82[s + 12], SIGMA82[s + 13]);
    g(6, 8, 18, 28, SIGMA82[s + 14], SIGMA82[s + 15]);
  }

  for (let i = 0; i < 16; i++) ctx.h[i] = ctx.h[i] ^ v[i] ^ v[i + 16];
}

function init(outlen: number): Blake2bState {
  if (outlen <= 0 || outlen > 64) {
    throw new Error("BLAKE2b digest length must be between 1 and 64 bytes.");
  }

  const ctx: Blake2bState = {
    b: new Uint8Array(128),
    h: new Uint32Array(16),
    t: 0,
    c: 0,
    outlen,
  };

  for (let i = 0; i < 16; i++) ctx.h[i] = BLAKE2B_IV32[i];
  // Parameter block: no key, fanout 1, depth 1.
  ctx.h[0] ^= 0x01010000 ^ outlen;

  return ctx;
}

function update(ctx: Blake2bState, input: Uint8Array) {
  for (let i = 0; i < input.length; i++) {
    if (ctx.c === 128) {
      ctx.t += ctx.c;
      compress(ctx, false);
      ctx.c = 0;
    }
    ctx.b[ctx.c++] = input[i];
  }
}

function final(ctx: Blake2bState): Uint8Array {
  ctx.t += ctx.c;
  while (ctx.c < 128) ctx.b[ctx.c++] = 0;
  compress(ctx, true);

  const out = new Uint8Array(ctx.outlen);
  for (let i = 0; i < ctx.outlen; i++) {
    out[i] = ctx.h[i >> 2] >> (8 * (i & 3));
  }
  return out;
}

/** Unkeyed BLAKE2b over `input`, producing `outlen` bytes (default 32). */
export function blake2b(input: Uint8Array, outlen = 32): Uint8Array {
  const ctx = init(outlen);
  update(ctx, input);
  return final(ctx);
}
