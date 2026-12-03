import type { ModelMessage } from "ai";

type SavedTurn = {
  prompt: string;
  responses: { modelId: string; status: string; text: string | null }[];
};

export function buildModelMessages(turns: SavedTurn[], modelId: string, prompt: string): ModelMessage[] {
  const messages: ModelMessage[] = [];
  for (const turn of turns) {
    const response = turn.responses.find((item) => item.modelId === modelId);
    if (response?.status === "complete" && response.text) {
      messages.push({ role: "user", content: turn.prompt }, { role: "assistant", content: response.text });
    }
  }
  messages.push({ role: "user", content: prompt });
  return messages;
}
