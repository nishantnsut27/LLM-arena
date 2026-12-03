import { parseJsonEventStream, uiMessageChunkSchema } from "ai";
import { generationErrorCode, type GenerationErrorCode } from "./arena-errors";

export type ModelMetrics = {
  inputTokens?: number | null;
  outputTokens?: number | null;
  timeToFirstToken?: number | null;
  tokensPerSecond?: number | null;
  totalTokens?: number | null;
  estimatedCost?: number | null;
};

type StreamOutcome =
  | { status: "complete"; metrics: ModelMetrics }
  | { status: "already_started" }
  | { status: "failed"; code: GenerationErrorCode };

export async function streamModelAnswer(
  responseId: string,
  onTextUpdate: (text: string) => void,
  signal?: AbortSignal,
): Promise<StreamOutcome> {
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ responseId }),
      signal,
    });
    if (response.status === 409) return { status: "already_started" };
    if (!response.ok || !response.body) {
      const error = await response.json().catch(() => null);
      return { status: "failed", code: generationErrorCode(error?.code) };
    }

    let text = "";
    const chunks = parseJsonEventStream({ stream: response.body, schema: uiMessageChunkSchema });
    const reader = chunks.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done || !value.success) return { status: "failed", code: "interrupted" };
        const chunk = value.value;
        if (chunk.type === "text-delta") {
          text += chunk.delta;
          onTextUpdate(text);
        }
        if (chunk.type === "error") return { status: "failed", code: generationErrorCode(chunk.errorText) };
        if (chunk.type === "finish") {
          const metadata = chunk.messageMetadata as (ModelMetrics & { saved?: boolean }) | undefined;
          if (metadata?.saved) return { status: "complete", metrics: metadata };
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  } catch {
    return { status: "failed", code: "interrupted" };
  }
}
