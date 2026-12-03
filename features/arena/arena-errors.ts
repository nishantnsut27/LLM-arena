export const generationErrors = {
  unavailable: "This model is unavailable right now.",
  credentials: "The Arena could not connect to OpenRouter. Please try again later.",
  rate_limit: "The Arena is at capacity. Please try again later.",
  blocked: "This prompt could not be sent to the model.",
  interrupted: "This answer was interrupted.",
  timeout: "This model took too long to answer.",
  empty: "This model finished without an answer.",
  save: "The Arena could not save this answer.",
} as const;

export type GenerationErrorCode = keyof typeof generationErrors;

export function generationErrorCode(value: unknown): GenerationErrorCode {
  return typeof value === "string" && Object.hasOwn(generationErrors, value)
    ? (value as GenerationErrorCode)
    : "unavailable";
}

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; threadId?: string };

export const FOLLOW_UP_SIGN_IN = "Sign in to send another message";

export const MAX_PROMPT_LENGTH = 8_000;
export const GENERATION_TIMEOUT_MS = 60_000;
export const ATTEMPT_EXPIRY_MS = 75_000;
