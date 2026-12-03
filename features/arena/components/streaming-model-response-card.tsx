"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ModelResponseCard } from "./model-response-card";
import { streamModelAnswer, type ModelMetrics } from "../stream-model-answer";
import { type GenerationErrorCode } from "../arena-errors";

export function StreamingModelResponseCard({
  responseId,
  modelName,
  start,
  isFree,
}: {
  responseId: string;
  modelName: string;
  start: boolean;
  isFree?: boolean;
}) {
  const router = useRouter();
  const request = useRef<"idle" | "sent" | "failed">("idle");
  const [text, setText] = useState("");
  const [metrics, setMetrics] = useState<ModelMetrics>();
  const [error, setError] = useState<GenerationErrorCode>();

  const requestAnswer = useCallback((retry = false) => {
    if (!start || request.current !== (retry ? "failed" : "idle")) return;
    request.current = "sent";
    void streamModelAnswer(responseId, setText).then((outcome) => {
      if (outcome.status === "complete") setMetrics(outcome.metrics);
      if (outcome.status === "failed") {
        request.current = "failed";
        setError(outcome.code);
      }
      router.refresh();
    });
  }, [start, responseId, router]);

  useEffect(() => {
    requestAnswer();
  }, [requestAnswer]);

  const retryPendingAnswer = () => {
    setError(undefined);
    setText("");
    requestAnswer(true);
  };

  return (
    <ModelResponseCard
      modelName={modelName}
      status={error ? "failed" : metrics ? "complete" : "streaming"}
      text={text}
      errorCode={error}
      onRetry={start && error ? retryPendingAnswer : undefined}
      isFree={isFree}
      {...metrics}
    />
  );
}
