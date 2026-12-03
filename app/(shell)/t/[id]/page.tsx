import { request, slidingWindow } from "@arcjet/next";
import { forbidden, notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArenaComposer } from "@/features/arena/components/arena-composer";
import { TurnView, type TurnData } from "@/features/arena/components/turn-view";
import { ThreadSharing } from "@/features/arena/components/thread-sharing";
import { generationErrorCode } from "@/features/arena/arena-errors";
import { canReadBattle, ownsBattle } from "@/lib/arena-access";
import { expireStaleResponses } from "@/lib/arena-battles";
import { getArenaViewer } from "@/lib/arena-viewer";
import { aj } from "@/lib/arcjet";
import { prisma } from "@/lib/db";
import { getFreeModels } from "@/lib/infrastructure/model-catalog";

export const metadata: Metadata = { title: "Battle", robots: { index: false, follow: false } };

const threadProtection = aj.withRule(slidingWindow({ mode: "LIVE", interval: "60s", max: 60 }));

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id: threadId }, viewer, decision] = await Promise.all([
    params,
    getArenaViewer(),
    request().then((incoming) => threadProtection.protect(incoming)),
  ]);
  if (decision.isDenied()) forbidden();

  const thread = await prisma.thread.findUnique({
    where: { id: threadId },
    select: { id: true, userId: true, isPublic: true, guestTrial: { select: { browserHash: true } } },
  });
  if (!thread || !canReadBattle(viewer, thread)) notFound();

  const owner = ownsBattle(viewer, thread);
  if (owner) await expireStaleResponses(thread.id);

  const [storedTurns, catalog] = await Promise.all([
    prisma.turn.findMany({
      where: { threadId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        responses: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        vote: { select: { winnerModelId: true } },
      },
    }),
    viewer.clerkId ? getFreeModels() : [],
  ]);
  const freeModelIds = new Set(catalog.map((model) => model.id));
  const turns: TurnData[] = storedTurns.map((turn) => ({
    id: turn.id,
    prompt: turn.prompt,
    isImported: turn.isImported,
    vote: turn.vote,
    responses: turn.responses.map((response) => ({
      id: response.id,
      modelId: response.modelId,
      modelNameSnapshot: response.modelNameSnapshot,
      status: response.status,
      text: response.text,
      timeToFirstToken: response.timeToFirstToken,
      tokensPerSecond: response.tokensPerSecond,
      totalTokens: response.totalTokens,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      costUsd: response.costUsd,
      failureCode: response.failureCode ? generationErrorCode(response.failureCode) : undefined,
      isFree: response.costUsd === 0 || freeModelIds.has(response.modelId),
    })),
  }));
  const canManageSharing = viewer.userId !== null && thread.userId === viewer.userId;

  return (
    <div className="relative flex min-h-full flex-col">
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 sm:px-6">
        {(canManageSharing || thread.isPublic) && (
          <ThreadSharing threadId={thread.id} isPublic={thread.isPublic} isOwner={canManageSharing} />
        )}
        {turns.map((turn) => (
          <TurnView key={turn.id} turn={turn} canGenerate={owner}
            canRetry={canManageSharing} isSignedIn={!!viewer.clerkId} />
        ))}
      </div>
      <div className="sticky bottom-0 z-10 mx-auto w-full max-w-5xl bg-background/95 px-4 pb-4 pt-2 backdrop-blur-md sm:px-6">
        <ArenaComposer
          catalog={catalog}
          threadId={thread.id}
          defaultSelection={turns.at(-1)?.responses.map((response) => response.modelId)}
          requiresSignIn={!viewer.clerkId}
          fork={!owner}
        />
      </div>
    </div>
  );
}
