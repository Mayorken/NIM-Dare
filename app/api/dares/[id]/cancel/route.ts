import { and, eq } from "drizzle-orm";

import { ensureDatabase, getDb } from "../../../../../db";
import { challenges } from "../../../../../db/schema";
import { screenText } from "../../../../../lib/content-rules.ts";
import { canCancelChallenge, logModerationAction } from "../../../../../lib/moderation.ts";
import { isSameOrigin, readSession } from "../../../../../lib/session.ts";

/**
 * Cancel a dare.
 *
 * A reward is a pledge the creator approves at payout time, not an escrowed
 * balance, so cancelling takes nothing from anyone who joined — but it does
 * end the dare, and a dare that already paid out cannot be rewritten.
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

    const sessionAddress = await readSession(request);
    if (!sessionAddress) {
      return Response.json(
        { error: "Connect your Nimiq wallet to cancel a dare." },
        { status: 401 },
      );
    }

    const { id } = await params;
    const payload = (await request.json().catch(() => ({}))) as { reason?: string };
    const reason = payload.reason?.trim() ?? "";

    if (reason) {
      const screened = screenText(reason, { minLength: 0, maxLength: 200 });
      if (screened.verdict === "block") {
        return Response.json({ error: screened.message }, { status: 422 });
      }
    }

    const db = getDb();
    const [existing] = await db
      .select({
        id: challenges.id,
        creatorAddress: challenges.creatorAddress,
        status: challenges.status,
        cancelledAt: challenges.cancelledAt,
      })
      .from(challenges)
      .where(eq(challenges.id, id))
      .limit(1);

    if (!existing) {
      return Response.json({ error: "Dare not found." }, { status: 404 });
    }
    if (existing.creatorAddress !== sessionAddress) {
      return Response.json(
        { error: "Only the dare creator can cancel it." },
        { status: 403 },
      );
    }

    const check = canCancelChallenge(existing);
    if (!check.allowed) {
      return Response.json({ error: check.reason }, { status: 409 });
    }

    const now = new Date();
    const [updated] = await db
      .update(challenges)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelReason: reason || null,
      })
      // Guard against a payout landing between the read and the write.
      .where(
        and(
          eq(challenges.id, id),
          eq(challenges.creatorAddress, sessionAddress),
          eq(challenges.status, "open"),
        ),
      )
      .returning();

    if (!updated) {
      return Response.json(
        { error: "This dare was settled before it could be cancelled." },
        { status: 409 },
      );
    }

    await logModerationAction({
      actor: `creator:${sessionAddress}`,
      action: "cancel_challenge",
      targetType: "challenge",
      targetId: id,
      reason: reason || null,
    });

    return Response.json({
      dare: {
        id: updated.id,
        status: updated.status,
        cancelledAt: updated.cancelledAt?.toISOString() ?? null,
        cancelReason: updated.cancelReason,
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to cancel dare." },
      { status: 500 },
    );
  }
}
