import { randomUUID } from "node:crypto";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import type { ToolTrace } from "./agent";

export type TranscriptEntry =
  | { role: "user" | "assistant"; text: string; at: string }
  | { role: "tool"; tool: ToolTrace; at: string };

export type Conversation = {
  id: string;
  startedAt: string;
  /** Raw Responses API items: the model's working memory. Never sent to the browser. */
  items: ResponseInputItem[];
  /** Human-readable log, the base for the stage 4 dashboard. */
  transcript: TranscriptEntry[];
  usage: { inputTokens: number; outputTokens: number; modelCalls: number };
};

const g = globalThis as unknown as { __ringoConversations?: Map<string, Conversation> };
const conversations = g.__ringoConversations ?? (g.__ringoConversations = new Map());

export function getOrCreateConversation(id?: string): Conversation {
  if (id && conversations.has(id)) return conversations.get(id)!;
  const c: Conversation = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    items: [],
    transcript: [],
    usage: { inputTokens: 0, outputTokens: 0, modelCalls: 0 },
  };
  conversations.set(c.id, c);
  return c;
}

export function listConversations(): Conversation[] {
  return [...conversations.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
