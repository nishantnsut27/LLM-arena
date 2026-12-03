"use client";

import { useEffect, useRef, useState } from "react";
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
  const started = useRef(false);
  const [text, setText] = useState("");
  const [metrics, setMetrics] = useState<ModelMetrics>();
  const [error, setError] = useState<GenerationErrorCode>();

  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    void streamModelAnswer(responseId, setText).then((outcome) => {
      if (outcome.status === "complete") setMetrics(outcome.metrics);
      if (outcome.status === "failed") setError(outcome.code);
      router.refresh();
    });
  }, [start, responseId, router]);

  return (
    <ModelResponseCard
      modelName={modelName}
      status={error ? "failed" : metrics ? "complete" : "streaming"}
      text={text}
      errorCode={error}
      isFree={isFree}
      {...metrics}
    />
  );
}
