"use client";

import { Check } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { formatEstimatedCost } from "@/lib/arena-cost";
import { generationErrors, type GenerationErrorCode } from "../arena-errors";
import type { ModelMetrics } from "../stream-model-answer";

type ModelResponseCardProps = ModelMetrics & {
  modelName: string;
  status: "streaming" | "complete" | "failed";
  text?: string | null;
  isFree?: boolean;
  errorCode?: GenerationErrorCode;
  canVote?: boolean;
  voteDisabled?: boolean;
  isWinner?: boolean;
  onVote?: () => void;
  onRetry?: () => void;
  retryDisabled?: boolean;
};

export function ModelResponseCard({
  modelName,
  status,
  text,
  timeToFirstToken,
  tokensPerSecond,
  totalTokens,
  inputTokens,
  outputTokens,
  estimatedCost,
  isFree,
  isWinner,
  canVote,
  voteDisabled,
  onVote,
  errorCode,
  onRetry,
  retryDisabled,
}: ModelResponseCardProps) {
  const metrics = [
    ["First token", timeToFirstToken == null ? "—" : `${timeToFirstToken} ms`],
    ["Speed", tokensPerSecond == null ? "—" : `${tokensPerSecond.toFixed(1)} tok/s`],
    ["Tokens", totalTokens?.toLocaleString() ?? "—"],
    ["Input", inputTokens?.toLocaleString() ?? "—"],
    ["Output", outputTokens?.toLocaleString() ?? "—"],
    ["Cost", formatEstimatedCost(estimatedCost, isFree)],
  ];

  return (
    <article className={`min-w-0 flex flex-col border rounded-xl overflow-hidden bg-background ${isWinner ? "border-primary shadow-md ring-1 ring-primary" : "border-border"}`}>
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border/50 text-sm">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="shrink-0 size-6 rounded-full bg-secondary flex items-center justify-center text-xs text-secondary-foreground font-medium">
            {modelName.charAt(0).toUpperCase()}
          </span>
          <h2 title={modelName} className="font-medium truncate text-foreground">{modelName}</h2>
        </div>
        {isWinner && <span className="flex items-center gap-1 text-primary text-xs font-medium shrink-0"><Check size={14} aria-hidden="true" /> Winner</span>}
        {canVote && status === "complete" && !isWinner && (
          <button type="button" onClick={onVote} disabled={voteDisabled}
            aria-label={`Pick ${modelName}`}
            className="text-xs px-3 py-1.5 rounded-full border bg-background hover:bg-muted font-medium disabled:opacity-50 shrink-0">
            Pick this
          </button>
        )}
      </div>
      <div className="p-4 flex-1 min-h-20 text-[15px] leading-relaxed">
        {status === "failed" && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-destructive">
            <p role="status">{generationErrors[errorCode ?? "unavailable"]}</p>
            {onRetry && (
              <button type="button" onClick={onRetry} disabled={retryDisabled}
                aria-label={`Retry ${modelName}`}
                className="rounded-full border border-destructive/40 px-3 py-1.5 text-xs hover:bg-destructive/10 disabled:opacity-50">
                Retry
              </button>
            )}
          </div>
        )}
        {text ? (
          <div className={`prose prose-sm dark:prose-invert prose-li:marker:text-muted-foreground prose-pre:bg-muted prose-pre:text-muted-foreground max-w-none wrap-break-word ${status === "failed" ? "mt-3" : ""}`}>
            <ReactMarkdown disallowedElements={["img"]}>{text}</ReactMarkdown>
          </div>
        ) : status === "streaming" ? (
          <p role="status" className="text-muted-foreground animate-pulse">Thinking…</p>
        ) : null}
      </div>
      {status !== "failed" && (
        <dl className="border-t border-border/40 px-4 py-3 font-mono text-[11px] text-muted-foreground grid grid-cols-2 gap-y-1.5 gap-x-4">
          {metrics.map(([label, value]) => (
            <div key={label} className="flex flex-wrap items-center gap-x-2">
              <dt>{label}</dt>
              <dd className={value === "—" ? "opacity-50" : "font-medium text-foreground"}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}
