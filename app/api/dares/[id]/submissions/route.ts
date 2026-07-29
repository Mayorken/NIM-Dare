import { env } from "cloudflare:workers";
import { and, desc, eq } from "drizzle-orm";

import { ensureDatabase, getDb } from "../../../../../db";
import { challenges, participants, submissions } from "../../../../../db/schema";
import { screenCaption } from "../../../../../lib/content-rules.ts";
import { mediaKey, validateMedia, MAX_MEDIA_BYTES } from "../../../../../lib/media.ts";
import { MODERATION_STATUS, effectiveStatus } from "../../../../../lib/moderation.ts";
import {
  identify,
} from "../../../../../lib/request-identity.ts";
import { enforceRateLimit } from "../../../../../lib/rate-limit.ts";
import { isSameOrigin, readSession } from "../../../../../lib/session.ts";

/** Proof submissions that have cleared review. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await ensureDatabase();
    const { id } = await params;
    const sessionAddress = await readSession(request);

    if (!sessionAddress) {
      return Response.json(
        { error: "Connect the creator wallet to review submissions." },
        { status: 401 },
      );
    }

    const [challenge] = await getDb()
      .select({ creatorAddress: challenges.creatorAddress })
      .from(challenges)
      .where(eq(challenges.id, id))
      .limit(1);

    if (!challenge) {
      return Response.json({ error: "Dare not found." }, { status: 404 });
    }
    if (challenge.creatorAddress !== sessionAddress) {
      return Response.json(
        { error: "Only the dare creator can review submissions." },
        { status: 403 },
      );
    }

    const rows = await getDb()
      .select({
        id: submissions.id,
        caption: submissions.caption,
        mediaKey: submissions.mediaKey,
        mediaType: submissions.mediaType,
        authorAddress: submissions.authorAddress,
        createdAt: submissions.createdAt,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.challengeId, id),
          // Pending and hidden media is never listed publicly.
          eq(submissions.moderationStatus, MODERATION_STATUS.active),
        ),
      )
      .orderBy(desc(submissions.createdAt))
      .limit(50);

    return Response.json({
      submissions: rows.map((row) => ({
        id: row.id,
        caption: row.caption,
        mediaUrl: row.mediaKey ? `/api/media/${encodeURIComponent(row.id)}` : null,
        mediaType: row.mediaType,
        authorAddress: row.authorAddress,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to load submissions." },
      { status: 500 },
    );
  }
}

/**
 * Submit proof for a dare.
 *
 * Anything carrying media lands in `pending` and is not served to anyone until
 * a moderator approves it. Publishing user media on upload and removing it
 * after reports would mean the worst content is visible for exactly as long as
 * it takes someone to notice.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (!isSameOrigin(request)) {
      return Response.json({ error: "Cross-origin request refused." }, { status: 403 });
    }

    await ensureDatabase();
    const { id } = await params;
    const sessionAddress = await readSession(request);

    if (!sessionAddress) {
      return Response.json(
        { error: "Connect Nimiq Pay before submitting proof." },
        { status: 401 },
      );
    }

    const { participantId, ipHash } = await identify(request);
    const limited = await enforceRateLimit("submitProof", [participantId, ipHash]);
    if (limited) return limited;

    const [challenge] = await getDb()
      .select({
        id: challenges.id,
        status: challenges.status,
        deadlineAt: challenges.deadlineAt,
        moderationStatus: challenges.moderationStatus,
      })
      .from(challenges)
      .where(eq(challenges.id, id))
      .limit(1);

    if (!challenge) {
      return Response.json({ error: "Dare not found." }, { status: 404 });
    }
    if (
      challenge.moderationStatus === MODERATION_STATUS.hidden ||
      challenge.moderationStatus === MODERATION_STATUS.removed
    ) {
      return Response.json({ error: "This dare is unavailable." }, { status: 404 });
    }
    if (effectiveStatus(challenge.status, challenge.deadlineAt) !== "open") {
      return Response.json(
        { error: "This dare is closed to new entries." },
        { status: 409 },
      );
    }

    if (!participantId) {
      return Response.json(
        { error: "Join this dare before submitting proof." },
        { status: 403 },
      );
    }

    const [joined] = await getDb()
      .select({ id: participants.id })
      .from(participants)
      .where(
        and(
          eq(participants.challengeId, id),
          eq(participants.participantId, participantId),
        ),
      )
      .limit(1);
    if (!joined) {
      return Response.json(
        { error: "Join this dare before submitting proof." },
        { status: 403 },
      );
    }

    const form = await request.formData().catch(() => null);
    if (!form) {
      return Response.json({ error: "Expected a multipart upload." }, { status: 400 });
    }

    const caption = String(form.get("caption") ?? "").trim();
    const screened = screenCaption(caption);
    if (screened.verdict === "block") {
      return Response.json(
        { error: screened.message, reasons: screened.reasons },
        { status: 422 },
      );
    }

    const file = form.get("media");
    const hasMedia = file instanceof File && file.size > 0;

    if (!hasMedia && !caption) {
      return Response.json(
        { error: "Add a photo, a video or a caption." },
        { status: 400 },
      );
    }

    let storedKey: string | null = null;
    let storedType: string | null = null;
    let storedBytes: number | null = null;

    if (hasMedia) {
      if (file.size > MAX_MEDIA_BYTES) {
        return Response.json(
          {
            error: `Files must be ${Math.floor(MAX_MEDIA_BYTES / (1024 * 1024))} MB or smaller.`,
          },
          { status: 413 },
        );
      }

      const mediaLimited = await enforceRateLimit("uploadMedia", [participantId, ipHash]);
      if (mediaLimited) return mediaLimited;

      const bytes = new Uint8Array(await file.arrayBuffer());
      const check = validateMedia({ bytes, declaredType: file.type || null });
      if (!check.ok) {
        return Response.json({ error: check.reason }, { status: 415 });
      }

      if (!env.MEDIA) {
        return Response.json(
          { error: "Media uploads are not configured on this deployment." },
          { status: 503 },
        );
      }

      storedKey = mediaKey(id, check.type);
      storedType = check.type;
      storedBytes = bytes.byteLength;

      await env.MEDIA.put(storedKey, bytes, {
        // Store the sniffed type, not the one the client claimed.
        httpMetadata: { contentType: check.type },
      });
    }

    const now = new Date();

    const [row] = await getDb()
      .insert(submissions)
      .values({
        id: crypto.randomUUID(),
        challengeId: id,
        participantId,
        authorAddress: sessionAddress,
        caption: caption || null,
        mediaKey: storedKey,
        mediaType: storedType,
        mediaBytes: storedBytes,
        // Text-only entries that passed screening go live; media waits for review.
        moderationStatus: hasMedia
          ? MODERATION_STATUS.pending
          : screened.verdict === "review"
            ? MODERATION_STATUS.flagged
            : MODERATION_STATUS.active,
        moderationNote: screened.reasons.join(",") || null,
        createdAt: now,
      })
      .returning();

    return Response.json(
      {
        submission: {
          id: row.id,
          caption: row.caption,
          createdAt: row.createdAt.toISOString(),
          status: row.moderationStatus,
        },
        pendingReview: row.moderationStatus === MODERATION_STATUS.pending,
      },
      { status: 201 },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to submit proof." },
      { status: 500 },
    );
  }
}
