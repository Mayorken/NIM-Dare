import assert from "node:assert/strict";
import test from "node:test";

import { truncateUtf8 } from "../lib/nimiq-data.ts";

test("transaction data stays within the requested UTF-8 byte limit", () => {
  const result = truncateUtf8("NIM Dare prize: " + "🔥".repeat(30), 64);

  assert.ok(new TextEncoder().encode(result).byteLength <= 64);
  assert.ok(!result.endsWith("\uFFFD"));
});

test("ASCII transaction data is preserved when it fits", () => {
  assert.equal(truncateUtf8("NIM Dare prize", 64), "NIM Dare prize");
});

test("invalid byte limits are rejected", () => {
  assert.throws(() => truncateUtf8("test", -1), RangeError);
});
