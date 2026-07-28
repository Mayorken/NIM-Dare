/**
 * Truncate text to Nimiq's transaction-data byte limit without splitting a
 * multi-byte Unicode code point.
 */
export function truncateUtf8(input: string, maxBytes: number): string {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxBytes must be a non-negative safe integer.");
  }

  const encoder = new TextEncoder();
  let output = "";
  let byteLength = 0;

  for (const character of input) {
    const characterBytes = encoder.encode(character).byteLength;
    if (byteLength + characterBytes > maxBytes) break;
    output += character;
    byteLength += characterBytes;
  }

  return output;
}
