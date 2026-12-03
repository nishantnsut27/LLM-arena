import "server-only";

import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  type LanguageModelUsage,
  type ModelMessage,
} from "ai";
import { GENERATION_TIMEOUT_MS } from "@/features/arena/arena-errors";
import { buildModelMessages } from "@/features/arena/model-messages";
import { finishResponse } from "@/lib/arena-battles";
import { calculateEstimatedCost } from "@/lib/arena-cost";
import { prisma } from "@/lib/db";
import { getFreeModels } from "@/lib/infrastructure/model-catalog";
import {
  classifyGenerationFailure,
  GenerationFailure,
  openRouterKeys,
  withOpenRouterKeys,
  type OpenRouterKey,
} from "@/lib/infrastructure/openrouter-failover";

type ResponseToGenerate = {
  id: string;
  modelId: string;
  turn: { id: string; threadId: string; prompt: string; createdAt: Date };
};

const accountScope = "openrouter";

async function streamOpenRouterText(
  key: OpenRouterKey,
  modelId: string,
  messages: ModelMessage[],
  signal: AbortSignal,
  onText: (delta: string) => void,
) {
  const openrouter = createOpenRouter({ apiKey: key.secret, appName: "LLM Arena" });
  const result = streamText({
    model: openrouter.chat(modelId),
    messages,
    abortSignal: signal,
    maxRetries: 0,
    maxOutputTokens: 2_048,
  });

  let usage: LanguageModelUsage | undefined;
  for await (const part of result.stream) {
    if (part.type === "error") throw part.error;
    if (part.type === "abort") throw new GenerationFailure("interrupted");
    if (part.type === "text-delta" && part.text) onText(part.text);
    if (part.type === "finish") {
      if (part.finishReason === "content-filter") throw new GenerationFailure("blocked");
      if (part.finishReason === "error") throw new GenerationFailure("unavailable");
      usage = part.totalUsage;
    }
  }
  signal.throwIfAborted();
  if (!usage) throw new GenerationFailure("interrupted");
  return usage;
}

export function streamBattleResponse(response: ResponseToGenerate, attemptId: string, requestSignal: AbortSignal) {
  const timeout = AbortSignal.timeout(GENERATION_TIMEOUT_MS);
  const signal = AbortSignal.any([requestSignal, timeout]);
  const modelScope = `${accountScope}:${response.modelId}`;

  const stream = createUIMessageStream({
    async execute({ writer }) {
      writer.write({ type: "start" });
      let text = "";
      let firstTokenAt: number | null = null;
      let lastTokenAt: number | null = null;

      try {
        const [catalog, pastTurns, cooldown] = await Promise.all([
          getFreeModels(),
          prisma.turn.findMany({
            where: {
              threadId: response.turn.threadId,
              OR: [
                { createdAt: { lt: response.turn.createdAt } },
                { createdAt: response.turn.createdAt, id: { lt: response.turn.id } },
              ],
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              prompt: true,
              responses: {
                where: { modelId: response.modelId, status: "complete" },
                select: { modelId: true, status: true, text: true },
              },
            },
          }),
          prisma.providerCooldown.findFirst({
            where: { scope: { in: [accountScope, modelScope] }, retryAt: { gt: new Date() } },
          }),
        ]);
        if (cooldown) throw new GenerationFailure("rate_limit");
        const model = catalog.find((item) => item.id === response.modelId);
        if (!model) throw new GenerationFailure("unavailable");
        const messages = buildModelMessages(pastTurns, model.id, response.turn.prompt);
        const startedAt = performance.now();

        const usage = await withOpenRouterKeys({
          keys: openRouterKeys(process.env),
          signal,
          hasOutput: () => text.length > 0,
          onOutcome: (keySlot, outcome) => {
            console.info("[arena] OpenRouter attempt", { responseId: response.id, keySlot, outcome });
          },
          attempt: (key) => streamOpenRouterText(key, model.id, messages, signal, (delta) => {
            lastTokenAt = performance.now();
            if (firstTokenAt === null) {
              firstTokenAt = lastTokenAt;
              writer.write({ type: "text-start", id: response.id });
            }
            text += delta;
            writer.write({ type: "text-delta", id: response.id, delta });
          }),
        });
        if (!text.trim()) throw new GenerationFailure("empty");

        const inputTokens = usage.inputTokens ?? null;
        const outputTokens = usage.outputTokens ?? null;
        const totalTokens = usage.totalTokens ?? (
          inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null
        );
        const generationMs = firstTokenAt !== null && lastTokenAt !== null ? lastTokenAt - firstTokenAt : 0;
        const estimatedCost = calculateEstimatedCost({ inputTokens, outputTokens, pricing: model.pricing });
        const metrics = {
          timeToFirstToken: firstTokenAt === null ? null : Math.round(firstTokenAt - startedAt),
          tokensPerSecond: generationMs > 0 && outputTokens !== null
            ? Number((outputTokens * 1000 / generationMs).toFixed(1))
            : null,
          inputTokens,
          outputTokens,
          totalTokens,
        };

        const saved = await finishResponse(response.id, attemptId, {
          status: "complete",
          text,
          ...metrics,
          costUsd: estimatedCost,
        }).catch(() => { throw new GenerationFailure("save"); });
        if (saved.count !== 1) throw new GenerationFailure("save");

        writer.write({ type: "text-end", id: response.id });
        writer.write({ type: "finish", messageMetadata: { ...metrics, estimatedCost, saved: true } });
      } catch (error) {
        const failure = classifyGenerationFailure(error, signal);
        if (failure.retryAt && failure.scope) {
          const scope = failure.scope === "account" ? accountScope : modelScope;
          await prisma.$executeRaw`
            INSERT INTO "ProviderCooldown" ("scope", "retryAt")
            VALUES (${scope}, ${failure.retryAt})
            ON CONFLICT ("scope") DO UPDATE
            SET "retryAt" = GREATEST("ProviderCooldown"."retryAt", EXCLUDED."retryAt")
          `.catch(() => console.error("[arena] could not save OpenRouter cooldown", { scope }));
        }
        await finishResponse(response.id, attemptId, {
          status: "failed",
          text: text || null,
          failureCode: failure.code,
        }).catch(() => console.error("[arena] could not save failed attempt", { responseId: response.id }));
        if (text) writer.write({ type: "text-end", id: response.id });
        writer.write({ type: "error", errorText: failure.code });
      }
    },
    onError: () => "unavailable",
  });

  return createUIMessageStreamResponse({ stream });
}
