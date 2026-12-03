"use server";

import { request as arcjetRequest, slidingWindow } from "@arcjet/next";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { FOLLOW_UP_SIGN_IN, MAX_PROMPT_LENGTH, type ActionResult } from "@/features/arena/arena-errors";
import { aj } from "@/lib/arcjet";
import {
  addBattleTurn,
  claimGuestBattle,
  createBattle,
  expireStaleResponses,
  guestTrial,
  retryBattleResponse,
} from "@/lib/arena-battles";
import { arenaUserId, getArenaViewer } from "@/lib/arena-viewer";
import { prisma } from "@/lib/db";
import { getFreeModels } from "@/lib/infrastructure/model-catalog";

const guestSubmissionLimit = aj.withRule(slidingWindow({
  mode: "LIVE",
  interval: "1h",
  max: 5,
}));

const battleInput = z.object({
  prompt: z.string().trim().min(1).max(MAX_PROMPT_LENGTH),
  modelIds: z.array(z.string().min(1).max(240)).min(1).max(3),
});

async function selectModels(prompt: string, modelIds: string[]) {
  const input = battleInput.safeParse({ prompt, modelIds });
  if (!input.success || new Set(modelIds).size !== modelIds.length) {
    return { ok: false, error: "Enter a prompt up to 8,000 characters and select one to three different models." } as const;
  }
  const catalog = await getFreeModels();
  const models = input.data.modelIds.flatMap((id) => {
    const item = catalog.find((model) => model.id === id);
    return item ? [item] : [];
  });
  if (models.length !== input.data.modelIds.length) {
    return { ok: false, error: "One of your models is unavailable. Refresh the catalog and choose again." } as const;
  }
  return { ok: true, data: { prompt: input.data.prompt, models } } as const;
}

const battleId = z.string().min(1).max(64);

export async function createThreadAction(
  prompt: string,
  modelIds: string[],
): Promise<ActionResult<{ threadId: string; turnId: string; voteToken?: string }>> {
  const viewer = await getArenaViewer();
  if (!viewer.clerkId) {
    if (!viewer.browserHash) return { ok: false, error: "Enable cookies or sign in to start a battle." };
    const trial = await guestTrial(viewer.browserHash);
    if (trial) return { ok: false, error: FOLLOW_UP_SIGN_IN, threadId: trial.threadId ?? undefined };

    const decision = await guestSubmissionLimit.protect(await arcjetRequest());
    if (decision.isDenied()) {
      return {
        ok: false,
        error: decision.reason.isRateLimit()
          ? "Guest battles are at capacity for this connection. Please try again later."
          : "This connection could not start a guest battle.",
      };
    }
  }
  const selection = await selectModels(prompt, modelIds);
  if (!selection.ok) return selection;

  const owner = viewer.clerkId
    ? { userId: viewer.userId ?? await arenaUserId(viewer.clerkId) }
    : viewer.browserHash && { browserHash: viewer.browserHash };
  if (!owner) return { ok: false, error: "Enable cookies or sign in to start a battle." };

  const result = await createBattle(selection.data.prompt, selection.data.models, owner);
  if (result.ok && viewer.clerkId) revalidatePath("/", "layout");
  return result;
}

export async function createTurnAction(
  threadId: string,
  prompt: string,
  modelIds: string[],
): Promise<ActionResult<{ threadId: string; turnId: string }>> {
  const viewer = await getArenaViewer();
  if (!viewer.clerkId) return { ok: false, error: FOLLOW_UP_SIGN_IN };
  if (!battleId.safeParse(threadId).success) return { ok: false, error: "This battle is unavailable." };

  const selection = await selectModels(prompt, modelIds);
  if (!selection.ok) return selection;

  const userId = viewer.userId ?? await arenaUserId(viewer.clerkId);
  if (viewer.browserHash) await claimGuestBattle(threadId, viewer.browserHash, userId);
  const owned = await prisma.thread.findFirst({ where: { id: threadId, userId }, select: { id: true } });
  if (owned) await expireStaleResponses(threadId);

  const result = await addBattleTurn(threadId, selection.data.prompt, selection.data.models, userId);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function retryModelResponseAction(responseId: string): Promise<ActionResult<{ threadId: string }>> {
  const viewer = await getArenaViewer();
  if (!viewer.userId) return { ok: false, error: "Sign in to retry this answer." };
  if (!battleId.safeParse(responseId).success) return { ok: false, error: "This answer is unavailable." };

  const result = await retryBattleResponse(responseId, viewer.userId);
  if (result.ok) revalidatePath(`/t/${result.data.threadId}`);
  return result;
}

export async function claimGuestThreadAction(threadId: string): Promise<ActionResult<null>> {
  const viewer = await getArenaViewer();
  if (!viewer.clerkId || !viewer.browserHash || !battleId.safeParse(threadId).success) {
    return { ok: false, error: "This guest battle could not be saved to your account." };
  }
  const userId = viewer.userId ?? await arenaUserId(viewer.clerkId);
  const claimed = await claimGuestBattle(threadId, viewer.browserHash, userId);
  if (!claimed) return { ok: false, error: "This guest battle could not be saved to your account." };
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}

export async function setThreadSharingAction(threadId: string, isPublic: boolean): Promise<ActionResult<null>> {
  const viewer = await getArenaViewer();
  if (!viewer.userId || !battleId.safeParse(threadId).success || typeof isPublic !== "boolean") {
    return { ok: false, error: "Only the signed-in owner can change sharing." };
  }

  const result = await prisma.thread.updateMany({
    where: { id: threadId, userId: viewer.userId },
    data: { isPublic },
  });
  if (result.count !== 1) return { ok: false, error: "Only the signed-in owner can change sharing." };
  revalidatePath(`/t/${threadId}`);
  return { ok: true, data: null };
}
