import { APICallError } from "ai";
import type { GenerationErrorCode } from "@/features/arena/arena-errors";

export const OPENROUTER_KEY_NAMES = [
  "OPENROUTER_API_KEY_1",
  "OPENROUTER_API_KEY_2",
  "OPENROUTER_API_KEY_3",
  "OPENROUTER_API_KEY_4",
  "OPENROUTER_API_KEY_5",
] as const;

export type OpenRouterKey = { slot: number; secret: string };

export function openRouterKeys(env: Record<string, string | undefined>): OpenRouterKey[] {
  const used = new Set<string>();
  return OPENROUTER_KEY_NAMES.flatMap((name, index) => {
    const secret = env[name]?.trim();
    if (!secret || used.has(secret)) return [];
    used.add(secret);
    return [{ slot: index + 1, secret }];
  });
}

export class GenerationFailure extends Error {
  constructor(
    readonly code: GenerationErrorCode,
    readonly retryAt?: Date,
    readonly scope?: "account" | "model",
  ) {
    super(code);
  }
}

function retryDeadline(headers: Record<string, string> | undefined, now: number) {
  const retryAfter = headers?.["retry-after"];
  const explicit = retryAfter == null ? NaN : Number(retryAfter);
  const retryAt = Number.isFinite(explicit) ? now + explicit * 1000 : Date.parse(retryAfter ?? "");
  return Number.isFinite(retryAt) && retryAt > now ? new Date(retryAt) : undefined;
}

export function classifyGenerationFailure(error: unknown, signal: AbortSignal) {
  if (signal.aborted) {
    return new GenerationFailure(signal.reason?.name === "TimeoutError" ? "timeout" : "interrupted");
  }
  if (error instanceof GenerationFailure) return error;
  if (!APICallError.isInstance(error)) return new GenerationFailure("unavailable");

  const status = error.statusCode;
  if (status === 401) return new GenerationFailure("credentials");
  if (status === 400 || status === 403) return new GenerationFailure("blocked");

  const now = Date.now();
  const retryAt = retryDeadline(error.responseHeaders, now);
  if (status === 429) {
    const metadata = (error.data as { error?: { metadata?: { provider_code?: unknown } } } | undefined)
      ?.error?.metadata;
    const scope = metadata?.provider_code == null ? "account" : "model";
    const reset = Number(error.responseHeaders?.["x-ratelimit-reset"]);
    const fallback = Number.isFinite(reset) && reset > now ? reset : now + 60_000;
    return new GenerationFailure("rate_limit", retryAt ?? new Date(fallback), scope);
  }
  if ((status === 402 || status === 503) && retryAt) {
    return new GenerationFailure("rate_limit", retryAt, status === 402 ? "account" : "model");
  }
  if (status === 402) return new GenerationFailure("rate_limit");

  return new GenerationFailure("unavailable");
}

export async function withOpenRouterKeys<T>({
  keys,
  signal,
  hasOutput,
  attempt,
  onOutcome,
}: {
  keys: readonly OpenRouterKey[];
  signal: AbortSignal;
  hasOutput: () => boolean;
  attempt: (key: OpenRouterKey) => Promise<T>;
  onOutcome?: (slot: number, outcome: GenerationErrorCode | "complete") => void;
}): Promise<T> {
  for (const key of keys) {
    try {
      signal.throwIfAborted();
      const result = await attempt(key);
      onOutcome?.(key.slot, "complete");
      return result;
    } catch (error) {
      const failure = classifyGenerationFailure(error, signal);
      onOutcome?.(key.slot, failure.code);
      if (failure.code !== "credentials" || hasOutput()) throw failure;
    }
  }
  if (signal.aborted) throw classifyGenerationFailure(signal.reason, signal);
  throw new GenerationFailure("credentials");
}
