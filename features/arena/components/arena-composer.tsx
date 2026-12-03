"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { SignInButton } from "@clerk/nextjs";
import { ArrowUp, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createThreadAction, createTurnAction } from "@/lib/actions/thread";
import { getDefaultTrio, type ModelCatalogItem } from "@/lib/infrastructure/model-catalog";
import { FOLLOW_UP_SIGN_IN, MAX_PROMPT_LENGTH, type ActionResult } from "../arena-errors";
import { useGuestVote } from "./guest-session";
import { ModelPicker } from "./model-picker";

export function ArenaComposer({
  catalog,
  threadId,
  defaultSelection = [],
  requiresSignIn = false,
  resumeThreadId,
  fork = false,
}: {
  catalog: ModelCatalogItem[];
  threadId?: string;
  defaultSelection?: string[];
  requiresSignIn?: boolean;
  resumeThreadId?: string;
  fork?: boolean;
}) {
  const { rememberVote } = useGuestVote();
  const router = useRouter();
  const [selection, setSelection] = useState<string[]>();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [existingThread, setExistingThread] = useState<string>();

  const savedModels = defaultSelection.flatMap((id) => {
    const model = catalog.find((item) => item.id === id);
    return model ? [model] : [];
  });
  const defaults = savedModels.length ? savedModels : getDefaultTrio(catalog);
  const selectedModels = selection
    ? catalog.filter((model) => selection.includes(model.id))
    : defaults;
  const disabled = !prompt.trim() || !selectedModels.length || isSubmitting;

  function toggleModel(model: ModelCatalogItem) {
    const ids = selectedModels.map((item) => item.id);
    if (ids.includes(model.id)) {
      if (ids.length > 1) setSelection(ids.filter((id) => id !== model.id));
    } else if (ids.length < 3) {
      setSelection([...ids, model.id]);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setIsSubmitting(true);
    setError("");
    const modelIds = selectedModels.map((model) => model.id);
    try {
      const result: ActionResult<{ threadId: string; turnId: string; voteToken?: string }> = await (threadId
        ? createTurnAction(threadId, prompt, modelIds)
        : createThreadAction(prompt, modelIds));
      if (!result.ok) {
        setError(result.error);
        setExistingThread(result.threadId);
        return;
      }

      if (result.data.voteToken) {
        rememberVote({ turnId: result.data.turnId, token: result.data.voteToken });
      }
      setPrompt("");
      if (result.data.threadId === threadId) router.refresh();
      else router.push(`/t/${result.data.threadId}`);
    } catch {
      setError("The battle could not start. Your prompt is still here. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function enterToSend(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!disabled) event.currentTarget.form?.requestSubmit();
    }
  }

  if (requiresSignIn || error === FOLLOW_UP_SIGN_IN) {
    const previousThread = existingThread ?? resumeThreadId;
    return (
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-card px-4 py-4 text-sm">
        <SignInButton mode="modal">
          <button type="button" className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground">
            {FOLLOW_UP_SIGN_IN}
          </button>
        </SignInButton>
        {previousThread && (
          <Link href={`/t/${previousThread}`} className="text-primary underline underline-offset-4">
            Open your guest battle
          </Link>
        )}
      </div>
    );
  }

  if (!catalog.length) {
    return (
      <p role="status" className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
        The free model catalog is unavailable. Refresh to try again.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-2xl overflow-hidden border border-border bg-card shadow-sm focus-within:ring-1 focus-within:ring-primary/50">
      <label htmlFor="arena-prompt" className="sr-only">Prompt</label>
      <textarea
        id="arena-prompt"
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={enterToSend}
        disabled={isSubmitting}
        maxLength={MAX_PROMPT_LENGTH}
        rows={2}
        placeholder={fork ? "Continue in a new copy…" : "Ask a question…"}
        className="w-full resize-y min-h-14 max-h-40 px-4 py-3 placeholder:text-muted-foreground outline-none text-sm"
      />
      <div className="px-3 sm:px-4 py-2.5 border-t border-border/50 flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {selectedModels.map((model) => (
            <div key={model.id} className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs">
              <span className="truncate max-w-[120px]" title={model.name}>{model.name}</span>
              {selectedModels.length > 1 && (
                <button type="button" aria-label={`Remove ${model.name}`} onClick={() => toggleModel(model)}
                  disabled={isSubmitting} className="rounded-full p-1 text-muted-foreground hover:bg-muted">
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          <ModelPicker catalog={catalog} selectedModels={selectedModels} onToggleModel={toggleModel}
            open={open} onOpenChange={setOpen} />
        </div>
        <button type="submit" aria-label="Send prompt" disabled={disabled}
          className="size-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0 disabled:opacity-50">
          <ArrowUp size={18} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>
      {isSubmitting && <p role="status" className="px-4 pb-3 text-sm text-muted-foreground">Starting battle…</p>}
      {error && <p role="alert" className="px-4 pb-3 text-sm text-destructive">{error}</p>}
    </form>
  );
}
