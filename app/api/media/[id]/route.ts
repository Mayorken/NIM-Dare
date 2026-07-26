import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";

import { ensureDatabase, getDb } from "../../../../db";
import { submissions } from "../../../../db/schema";
import { mediaResponseHeaders } from "../../../../lib/media.ts";
import { MODERATION_STATUS } from "../../../../lib/moderation.ts";

/**
 * Serve an uploaded file.
 *
 * Media is addressed by submission id rather than by its storage key, so the
 * moderation status is always consulted on the way out. A key-addressed
 * endpoint would keep serving content after it was hidden, for as long as
 * anyone still had the URL.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await ensureDatabase();
    const { id } = await params;

    const [row] = await getDb()
      .select({
        mediaKey: submissions.mediaKey,
        mediaType: submissions.mediaType,
        moderationStatus: submissions.moderationStatus,
      })
      .from(submissions)
      .where(eq(submissions.id, id))
      .limit(1);

    // Anything not approved is a 404 — including pending and hidden items, so
    // the response cannot be used to probe what is awaiting review.
    if (!row?.mediaKey || row.moderationStatus !== MODERATION_STATUS.active) {
      return new Response("Not found", { status: 404 });
    }

    if (!env.MEDIA) {
      return new Response("Media storage is not configured.", { status: 503 });
    }

    const object = await env.MEDIA.get(row.mediaKey);
    if (!object) {
      return new Response("Not found", { status: 404 });
    }

    return new Response(object.body, {
      headers: mediaResponseHeaders(row.mediaType ?? "application/octet-stream", true),
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
