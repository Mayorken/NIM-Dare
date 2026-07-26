/**
 * Validation for proof-of-completion uploads.
 *
 * The declared Content-Type is attacker-controlled and is never trusted: every
 * upload is sniffed against its magic bytes, and the sniffed type is what gets
 * stored and later served. SVG is refused outright — it is an executable
 * document, and serving one from our own origin is a stored-XSS vector.
 */

export const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

export const ALLOWED_MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
] as const;

export type AllowedMediaType = (typeof ALLOWED_MEDIA_TYPES)[number];

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/** The real type of `bytes`, or null when it is not an allowed format. */
export function sniffMediaType(bytes: Uint8Array): AllowedMediaType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (asciiAt(bytes, 0, "GIF87a") || asciiAt(bytes, 0, "GIF89a")) return "image/gif";
  if (asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) return "image/webp";
  // ISO base media: a 4-byte size, then "ftyp".
  if (asciiAt(bytes, 4, "ftyp")) return "video/mp4";

  return null;
}

export type MediaCheck =
  | { ok: true; type: AllowedMediaType; bytes: Uint8Array }
  | { ok: false; reason: string };

/**
 * Validate an uploaded file.
 *
 * `declaredType` is accepted only when it agrees with the sniffed type, so a
 * .png renamed from .html cannot be served back as HTML.
 */
export function validateMedia(input: {
  bytes: Uint8Array;
  declaredType: string | null;
}): MediaCheck {
  const { bytes, declaredType } = input;

  if (bytes.length === 0) return { ok: false, reason: "The file is empty." };
  if (bytes.length > MAX_MEDIA_BYTES) {
    return {
      ok: false,
      reason: `Files must be ${Math.floor(MAX_MEDIA_BYTES / (1024 * 1024))} MB or smaller.`,
    };
  }

  const sniffed = sniffMediaType(bytes);
  if (!sniffed) {
    return {
      ok: false,
      reason: "Only JPEG, PNG, GIF, WebP and MP4 files can be uploaded.",
    };
  }

  const normalizedDeclared = declaredType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalizedDeclared && normalizedDeclared !== sniffed) {
    return { ok: false, reason: "That file's contents don't match its type." };
  }

  return { ok: true, type: sniffed, bytes };
}

/** Storage key for an upload. Random, so keys cannot be guessed or enumerated. */
export function mediaKey(challengeId: string, type: AllowedMediaType): string {
  const extension = type === "video/mp4" ? "mp4" : type.split("/")[1];
  return `submissions/${challengeId}/${crypto.randomUUID()}.${extension}`;
}

/**
 * Headers for serving stored media.
 *
 * `nosniff` stops a browser second-guessing the type, and the sandbox CSP
 * neutralises anything that does slip through by denying it script execution
 * and a same-origin context.
 */
export function mediaResponseHeaders(type: string, immutable: boolean): Headers {
  const headers = new Headers();
  headers.set("Content-Type", type);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set(
    "Cache-Control",
    // Approved media is immutable; anything else must not be cached, so a
    // later takedown takes effect immediately.
    immutable ? "public, max-age=31536000, immutable" : "no-store",
  );
  return headers;
}
