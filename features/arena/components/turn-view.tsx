"use client";

import { useEffect, useState } from "react";
import { SignInButton } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { castVoteAction } from "@/lib/actions/vote";
import { retryModelResponseAction } from "@/lib/actions/thread";
import { ModelResponseCard } from "./model-response-card";
import { StreamingModelResponseCard } from "./streaming-model-response-card";
import { useGuestVote } from "./guest-session";
import type { GenerationErrorCode } from "../arena-errors";

export interface TurnResponse {
  id: string;
  modelId: string;
  modelNameSnapshot: string;
  status: "pending" | "streaming" | "complete" | "failed";
  text: string | null;
  timeToFirstToken: number | null;
  tokensPerSecond: number | null;
  totalTokens: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  failureCode?: GenerationErrorCode;
  isFree?: boolean;
}

export interface TurnData {
  id: string;
  prompt: string;
  responses: TurnResponse[];
  vote: { winnerModelId: string } | null;
  isImported: boolean;
}

export function TurnView({
  turn,
  canGenerate,
  canRetry,
  isSignedIn,
}: {
  turn: TurnData;
  canGenerate: boolean;
  canRetry: boolean;
  isSignedIn: boolean;
}) {
  const router = useRouter();
  const { vote, rememberVote } = useGuestVote();
  const voteToken = vote?.turnId === turn.id ? vote.token : undefined;
  const [pendingVote, setPendingVote] = useState(false);
  const [recordedWinner, setRecordedWinner] = useState<string>();
  const [error, setError] = useState("");
  const [retryingId, setRetryingId] = useState<string>();

  const winnerId = turn.vote?.winnerModelId ?? recordedWinner;
  const isStreaming = turn.responses.some((response) => response.status === "streaming");
  const isSettled = turn.responses.every((response) => response.status === "complete" || response.status === "failed");
  const canVote = !turn.isImported && !winnerId && isSettled &&
    turn.responses.filter((response) => response.status === "complete").length >= 2;
  const canPick = canVote && (isSignedIn || !!voteToken);

  useEffect(() => {
    if (!isStreaming || !canGenerate) return;
    const interval = window.setInterval(() => router.refresh(), 2500);
    return () => window.clearInterval(interval);
  }, [isStreaming, canGenerate, router]);

  const handleVote = async (responseId: string) => {
    if (!canPick || pendingVote) return;
    setPendingVote(true);
    setError("");
    try {
      const result = await castVoteAction(turn.id, responseId, voteToken);
      if (result.ok) {
        setRecordedWinner(result.data.winnerModelId);
        if (voteToken) rememberVote(null);
      } else {
        setError(result.error);
        if (result.error === "Sign in to vote") rememberVote(null);
      }
      router.refresh();
    } catch {
      setError("Your vote could not be recorded. Please try again.");
    } finally {
      setPendingVote(false);
    }
  };

  const handleRetry = async (responseId: string) => {
    if (retryingId) return;
    setRetryingId(responseId);
    setError("");
    try {
      const result = await retryModelResponseAction(responseId);
      if (result.ok) router.refresh();
      else setError(result.error);
    } catch {
      setError("This answer could not be retried. Please try again.");
    } finally {
      setRetryingId(undefined);
    }
  };

  return (
    <div className="flex flex-col gap-5 w-full mb-12">
      <div className="self-end max-w-full sm:max-w-2xl bg-secondary/60 text-foreground px-5 py-4 rounded-3xl rounded-tr-md shadow-sm border border-border/40 text-[15px] leading-relaxed whitespace-pre-wrap wrap-break-word">
        {turn.prompt}
      </div>
      <div className={`grid grid-cols-1 gap-4 ${turn.responses.length > 1 ? "md:grid-cols-2" : ""} ${turn.responses.length > 2 ? "lg:grid-cols-3" : ""}`}>
        {turn.responses.map((response) => {
          const active = response.status === "pending" || response.status === "streaming";
          if (canGenerate && active) {
            return (
              <StreamingModelResponseCard
                key={response.id}
                responseId={response.id}
                modelName={response.modelNameSnapshot}
                start={response.status === "pending"}
                isFree={response.isFree}
              />
            );
          }
          return (
            <ModelResponseCard
              key={response.id}
              modelName={response.modelNameSnapshot}
              status={response.status === "pending" ? "streaming" : response.status}
              text={response.text}
              errorCode={response.failureCode}
              timeToFirstToken={response.timeToFirstToken}
              tokensPerSecond={response.tokensPerSecond}
              totalTokens={response.totalTokens}
              inputTokens={response.inputTokens}
              outputTokens={response.outputTokens}
              estimatedCost={response.costUsd}
              isFree={response.isFree}
              canVote={canPick}
              voteDisabled={pendingVote}
              isWinner={winnerId === response.modelId}
              onVote={() => handleVote(response.id)}
              retryDisabled={!!retryingId}
              onRetry={canRetry && !turn.isImported && !winnerId && response.status === "failed"
                ? () => handleRetry(response.id) : undefined}
            />
          );
        })}
      </div>
      {canVote && (
        <div className="text-center text-sm text-muted-foreground">
          {canPick ? "Pick the best answer." : (
            <SignInButton mode="modal">
              <button type="button" className="font-medium text-primary underline underline-offset-4">
                Sign in to vote
              </button>
            </SignInButton>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-center text-sm text-destructive">{error}</p>}
      {winnerId && (
        <p role="status" className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-center text-sm font-medium text-primary">
          Voted winner · {turn.responses.find((response) => response.modelId === winnerId)?.modelNameSnapshot ?? winnerId}
        </p>
      )}
    </div>
  );
}
