import { and, eq } from "drizzle-orm";

import { ensureDatabase, getDb } from "../../../../db";
import { challenges } from "../../../../db/schema";
import { screenDisplayName } from "../../../../lib/content-rules.ts";
import { normalizeAddress } from "../../../../lib/nimiq-address.ts";
import { isSameOrigin, readSession } from "../../../../lib/session.ts";

/**
 * Record that the creator paid a winner.
 *
 * Ownership is taken from the signed-in session. Previously it was read from
 * the request body and compared against a `creatorAddress` that the public
 * feed also exposed — so anyone who could read the feed could mark another
 * person's dare as paid, with a transaction hash of their choosing.
 */
export async function PATCH(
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
        { error: "Connect your Nimiq wallet to record a payout." },
        { status: 401 },
      );
    }

    const { id } = await params;
    const payload = (await request.json().catch(() => ({}))) as {
      winnerAddress?: string;
      winnerName?: string;
      payoutTxHash?: string;
    };

    const winnerAddress = normalizeAddress(payload.winnerAddress ?? "");
    const winnerName = payload.winnerName?.trim() ?? "";
    const payoutTxHash = payload.payoutTxHash?.trim() ?? "";

    if (!winnerAddress) {
      return Response.json(
        { error: "Enter a valid Nimiq address for the winner." },
        { status: 400 },
      );
    }
    // A Nimiq transaction hash is 32 bytes of hex.
    if (!/^[a-f0-9]{64}$/i.test(payoutTxHash)) {
      return Response.json(
        { error: "A valid transaction hash is required." },
        { status: 400 },
      );
    }

    if (winnerName) {
      const screened = screenDisplayName(winnerName);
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
      })
      .from(challenges)
      .where(eq(challenges.id, id))
      .limit(1);

    if (!existing) {
      return Response.json({ error: "Dare not found." }, { status: 404 });
    }
    if (existing.creatorAddress !== sessionAddress) {
      return Response.json(
        { error: "Only the dare creator can record its payout." },
        { status: 403 },
      );
    }
    if (existing.status !== "open") {
      return Response.json({ error: "This dare has already been settled." }, { status: 409 });
    }

    const [updated] = await db
      .update(challenges)
      .set({
        status: "paid",
        winnerAddress,
        winnerName: winnerName || null,
        payoutTxHash,
        paidAt: new Date(),
      })
      // Re-assert every condition so a concurrent settle cannot be overwritten.
      .where(
        and(
          eq(challenges.id, id),
          eq(challenges.creatorAddress, sessionAddress),
          eq(challenges.status, "open"),
        ),
      )
      .returning();

    if (!updated) {
      return Response.json({ error: "This dare has already been settled." }, { status: 409 });
    }

    return Response.json({
      dare: {
        id: updated.id,
        status: updated.status,
        winnerAddress: updated.winnerAddress,
        winnerName: updated.winnerName,
        payoutTxHash: updated.payoutTxHash,
        paidAt: updated.paidAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to record payout." },
      { status: 500 },
    );
  }
}
