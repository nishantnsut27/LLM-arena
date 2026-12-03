"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/features/arena/arena-errors";
import { recordBattleVote } from "@/lib/arena-battles";
import { arenaUserId, getArenaViewer } from "@/lib/arena-viewer";

const voteInput = z.object({
  turnId: z.string().min(1).max(64),
  responseId: z.string().min(1).max(64),
  voteToken: z.string().length(43).optional(),
});

export async function castVoteAction(
  turnId: string,
  responseId: string,
  voteToken?: string,
): Promise<ActionResult<{ winnerModelId: string }>> {
  const input = voteInput.safeParse({ turnId, responseId, voteToken });
  if (!input.success) return { ok: false, error: "This vote could not be read." };

  const viewer = await getArenaViewer();
  if (viewer.clerkId && !viewer.userId) viewer.userId = await arenaUserId(viewer.clerkId);
  if (!viewer.userId && !voteToken) return { ok: false, error: "Sign in to vote" };

  const result = await recordBattleVote(turnId, responseId, viewer, voteToken);
  if (!result.ok) return result;

  revalidatePath(`/t/${result.data.threadId}`);
  revalidatePath("/leaderboard");
  revalidatePath("/compare");
  return { ok: true, data: { winnerModelId: result.data.winnerModelId } };
}
