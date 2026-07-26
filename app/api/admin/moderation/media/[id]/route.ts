import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";

import { ensureDatabase, getDb } from "../../../../../../db";
import { submissions } from "../../../../../../db/schema";
import { requireAdmin } from "../../../../../../lib/admin.ts";
import { mediaResponseHeaders } from "../../../../../../lib/media.ts";

/**
 * Serve media to a moderator regardless of its status.
 *
 * This is the one path that can read unapproved uploads, which is the whole
 * point of a review queue — a moderator cannot judge what they cannot see.
 * Responses are marked no-store so a decision is never served from a cache.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireAdmin(request);
  if (!auth.ok) {
    return Response.json({ error: auth.error }, { status: auth.status });
  }

  try {
    await ensureDatabase();
    const { id } = await params;

    const [row] = await getDb()
      .select({ mediaKey: submissions.mediaKey, mediaType: submissions.mediaType })
      .from(submissions)
      .where(eq(submissions.id, id))
      .limit(1);

    if (!row?.mediaKey || !env.MEDIA) {
      return new Response("Not found", { status: 404 });
    }

    const object = await env.MEDIA.get(row.mediaKey);
    if (!object) return new Response("Not found", { status: 404 });

    return new Response(object.body, {
      headers: mediaResponseHeaders(row.mediaType ?? "application/octet-stream", false),
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
