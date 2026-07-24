import { and, eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../../db";
import { challenges } from "../../../../db/schema";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await ensureDatabase();
    const { id } = await params;
    const payload = (await request.json()) as {
      creatorAddress?: string;
      winnerAddress?: string;
      winnerName?: string;
      payoutTxHash?: string;
    };

    const creatorAddress = payload.creatorAddress?.trim() ?? "";
    const winnerAddress = payload.winnerAddress?.trim() ?? "";
    const winnerName = payload.winnerName?.trim() ?? "";
    const payoutTxHash = payload.payoutTxHash?.trim() ?? "";

    if (!creatorAddress || !winnerAddress || !payoutTxHash) {
      return Response.json(
        { error: "Creator, winner, and transaction details are required." },
        { status: 400 },
      );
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
    if (existing.creatorAddress !== creatorAddress) {
      return Response.json({ error: "Only the dare creator can record its payout." }, { status: 403 });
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
      .where(and(eq(challenges.id, id), eq(challenges.creatorAddress, creatorAddress)))
      .returning();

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
