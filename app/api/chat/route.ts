import { detectPromptInjection, slidingWindow } from "@arcjet/next";
import { z } from "zod";
import { generationErrors, type GenerationErrorCode } from "@/features/arena/arena-errors";
import { streamBattleResponse } from "@/features/arena/generate-model-response";
import { ownsBattle } from "@/lib/arena-access";
import { claimResponse, finishResponse } from "@/lib/arena-battles";
import { getArenaViewer } from "@/lib/arena-viewer";
import { aj } from "@/lib/arcjet";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 75;

const chatRequest = z.object({ responseId: z.string().min(1).max(64) }).strict();
const routeProtection = aj.withRule(slidingWindow({
  mode: "LIVE",
  interval: "60s",
  max: 10,
})).withRule(detectPromptInjection({ mode: "LIVE" }));

export async function POST(request: Request) {
  const parsed = chatRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Select a valid answer." }, { status: 400 });
  const { responseId } = parsed.data;

  const viewer = await getArenaViewer();
  const response = await prisma.modelResponse.findUnique({
    where: { id: responseId },
    include: { turn: { include: { thread: { include: { guestTrial: true } } } } },
  });
  if (!response || !ownsBattle(viewer, response.turn.thread)) {
    return Response.json({ error: "This answer is unavailable." }, { status: 404 });
  }

  const attemptId = await claimResponse(response.id);
  if (!attemptId) return Response.json({ error: "This answer has already started." }, { status: 409 });

  const reject = async (code: GenerationErrorCode, status: number) => {
    await finishResponse(responseId, attemptId, { status: "failed", failureCode: code });
    return Response.json({ code, error: generationErrors[code] }, { status });
  };

  try {
    const decision = await routeProtection.protect(request, {
      detectPromptInjectionMessage: response.turn.prompt,
    });
    if (decision.isDenied()) {
      return decision.reason.isRateLimit() ? reject("rate_limit", 429) : reject("blocked", 403);
    }
    return streamBattleResponse(response, attemptId, request.signal);
  } catch {
    console.error("[arena] generation protection failed", { responseId: response.id });
    return reject("unavailable", 503);
  }
}
