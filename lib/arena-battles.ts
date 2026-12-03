import { randomUUID } from "node:crypto";
import {
  ATTEMPT_EXPIRY_MS,
  FOLLOW_UP_SIGN_IN,
  type ActionResult,
} from "@/features/arena/arena-errors";
import { canReadBattle, ownsBattle, type BattleViewer } from "@/lib/arena-access";
import { GUEST_VOTE_LIFETIME_MS, guestSecretHash, newGuestSecret } from "@/lib/arena-guest";
import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

type BattleModel = { id: string; name: string };

function pendingTurn(prompt: string, models: BattleModel[]) {
  return {
    prompt,
    responses: {
      create: models.map((model) => ({
        modelId: model.id,
        modelNameSnapshot: model.name,
        status: "pending" as const,
      })),
    },
  };
}

async function lockTurn(tx: Prisma.TransactionClient, turnId: string) {
  await tx.$queryRaw`SELECT id FROM "Turn" WHERE id = ${turnId} FOR UPDATE`;
}

export function guestTrial(browserHash: string | null) {
  return browserHash
    ? prisma.guestTrial.findUnique({
        where: { browserHash },
        select: { threadId: true, thread: { select: { userId: true } } },
      })
    : null;
}

export async function createBattle(
  prompt: string,
  models: BattleModel[],
  owner: { userId: string } | { browserHash: string },
): Promise<ActionResult<{ threadId: string; turnId: string; voteToken?: string }>> {
  const browserHash = "browserHash" in owner ? owner.browserHash : null;
  const voteToken = browserHash ? newGuestSecret() : undefined;
  try {
    const thread = await prisma.thread.create({
      data: {
        userId: "userId" in owner ? owner.userId : undefined,
        title: prompt.slice(0, 50),
        turns: { create: pendingTurn(prompt, models) },
        guestTrial: browserHash ? {
          create: {
            browserHash,
            voteTokenHash: guestSecretHash(voteToken),
            voteExpiresAt: new Date(Date.now() + GUEST_VOTE_LIFETIME_MS),
          },
        } : undefined,
      },
      select: { id: true, turns: { select: { id: true } } },
    });
    return { ok: true, data: { threadId: thread.id, turnId: thread.turns[0].id, voteToken } };
  } catch (error) {
    if (browserHash && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const trial = await guestTrial(browserHash);
      return { ok: false, error: FOLLOW_UP_SIGN_IN, threadId: trial?.threadId ?? undefined };
    }
    throw error;
  }
}

export async function claimGuestBattle(threadId: string, browserHash: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const firstTurn = await tx.turn.findFirst({
      where: { threadId, thread: { guestTrial: { browserHash } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (!firstTurn) return false;
    await lockTurn(tx, firstTurn.id);

    const claimed = await tx.thread.updateMany({
      where: { id: threadId, userId: null, guestTrial: { browserHash } },
      data: { userId },
    });
    if (!claimed.count) {
      const thread = await tx.thread.findUnique({ where: { id: threadId }, select: { userId: true } });
      return thread?.userId === userId;
    }
    await tx.vote.updateMany({ where: { turnId: firstTurn.id, userId: null }, data: { userId } });
    await tx.guestTrial.update({
      where: { browserHash },
      data: { voteTokenHash: null, voteExpiresAt: null },
    });
    return true;
  });
}

export function expireStaleResponses(threadId: string) {
  return prisma.modelResponse.updateMany({
    where: {
      turn: { threadId },
      status: "streaming",
      startedAt: { lt: new Date(Date.now() - ATTEMPT_EXPIRY_MS) },
    },
    data: { status: "failed", attemptId: null, failureCode: "interrupted" },
  });
}

export async function addBattleTurn(
  threadId: string,
  prompt: string,
  models: BattleModel[],
  userId: string,
): Promise<ActionResult<{ threadId: string; turnId: string }>> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Thread" WHERE id = ${threadId} FOR UPDATE`;
    const thread = await tx.thread.findUnique({ where: { id: threadId } });
    if (!thread || (!thread.isPublic && thread.userId !== userId)) {
      return { ok: false, error: "This battle is unavailable." };
    }

    if (thread.userId !== userId) {
      const previousTurns = await tx.turn.findMany({
        where: { threadId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: { responses: true },
      });
      const fork = await tx.thread.create({
        data: {
          userId,
          title: thread.title,
          turns: {
            create: previousTurns.map((turn) => ({
              prompt: turn.prompt,
              createdAt: turn.createdAt,
              isImported: true,
              responses: {
                create: turn.responses.map((response) => ({
                  modelId: response.modelId,
                  modelNameSnapshot: response.modelNameSnapshot,
                  status: response.status === "complete" ? "complete" : "failed",
                  failureCode: response.status === "complete" ? null : "interrupted",
                  text: response.text,
                  timeToFirstToken: response.timeToFirstToken,
                  tokensPerSecond: response.tokensPerSecond,
                  inputTokens: response.inputTokens,
                  outputTokens: response.outputTokens,
                  totalTokens: response.totalTokens,
                  costUsd: response.costUsd,
                  createdAt: response.createdAt,
                })),
              },
            })),
          },
        },
        select: { id: true },
      });
      const turn = await tx.turn.create({
        data: { threadId: fork.id, ...pendingTurn(prompt, models) },
        select: { id: true },
      });
      return { ok: true, data: { threadId: fork.id, turnId: turn.id } };
    }

    const pending = await tx.modelResponse.count({
      where: { turn: { threadId }, status: { in: ["pending", "streaming"] } },
    });
    if (pending) return { ok: false, error: "Wait for this battle to finish before sending another message." };

    const turn = await tx.turn.create({
      data: { threadId, ...pendingTurn(prompt, models) },
      select: { id: true },
    });
    await tx.thread.update({ where: { id: threadId }, data: { updatedAt: new Date() } });
    return { ok: true, data: { threadId, turnId: turn.id } };
  });
}

export async function claimResponse(responseId: string) {
  const attemptId = randomUUID();
  const result = await prisma.modelResponse.updateMany({
    where: { id: responseId, status: "pending", turn: { isImported: false, vote: null } },
    data: { status: "streaming", attemptId, startedAt: new Date(), failureCode: null },
  });
  return result.count === 1 ? attemptId : null;
}

export function finishResponse(
  responseId: string,
  attemptId: string,
  data: Prisma.ModelResponseUpdateManyMutationInput,
) {
  return prisma.modelResponse.updateMany({
    where: { id: responseId, status: "streaming", attemptId },
    data: { ...data, attemptId: null, startedAt: null },
  });
}

export async function retryBattleResponse(
  responseId: string,
  userId: string,
): Promise<ActionResult<{ threadId: string }>> {
  return prisma.$transaction(async (tx) => {
    const response = await tx.modelResponse.findUnique({
      where: { id: responseId },
      select: { turnId: true, turn: { select: { threadId: true } } },
    });
    if (!response) return { ok: false, error: "This answer is unavailable." };
    await lockTurn(tx, response.turnId);
    const update = await tx.modelResponse.updateMany({
      where: {
        id: responseId,
        status: "failed",
        turn: { isImported: false, vote: null, thread: { userId } },
      },
      data: {
        status: "pending",
        attemptId: null,
        startedAt: null,
        failureCode: null,
        text: null,
        timeToFirstToken: null,
        tokensPerSecond: null,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        costUsd: null,
      },
    });
    return update.count === 1
      ? { ok: true, data: { threadId: response.turn.threadId } }
      : { ok: false, error: "This answer can no longer be retried." };
  });
}

export async function recordBattleVote(
  turnId: string,
  responseId: string,
  viewer: BattleViewer,
  voteToken?: string,
): Promise<ActionResult<{ threadId: string; winnerModelId: string }>> {
  return prisma.$transaction(async (tx) => {
    await lockTurn(tx, turnId);
    const turn = await tx.turn.findUnique({
      where: { id: turnId },
      include: { thread: { include: { guestTrial: true } }, vote: true, responses: true },
    });
    if (!turn || !canReadBattle(viewer, turn.thread)) {
      return { ok: false, error: "This battle is unavailable." };
    }
    if (turn.isImported || turn.vote) {
      return { ok: false, error: "Voting has closed for this battle." };
    }
    if (turn.responses.some((response) => response.status === "pending" || response.status === "streaming")) {
      return { ok: false, error: "Wait for every model to finish before voting." };
    }
    const completed = turn.responses.filter((response) => response.status === "complete");
    const winner = completed.find((response) => response.id === responseId);
    if (completed.length < 2 || !winner) {
      return { ok: false, error: "Pick one of at least two completed answers." };
    }

    if (!viewer.userId) {
      const trial = turn.thread.guestTrial;
      const tokenHash = guestSecretHash(voteToken);
      if (!ownsBattle(viewer, turn.thread) || !trial || !tokenHash ||
          tokenHash !== trial.voteTokenHash || !trial.voteExpiresAt || trial.voteExpiresAt <= new Date()) {
        return { ok: false, error: "Sign in to vote" };
      }
      await tx.guestTrial.update({
        where: { browserHash: trial.browserHash },
        data: { voteTokenHash: null, voteExpiresAt: null },
      });
    }

    await tx.vote.create({
      data: {
        turnId,
        userId: viewer.userId,
        winnerModelId: winner.modelId,
        participantModelIds: completed.map((response) => response.modelId).sort(),
      },
    });
    return { ok: true, data: { threadId: turn.threadId, winnerModelId: winner.modelId } };
  });
}
