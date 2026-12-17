import OpenAI from "openai";
import type {
  Response,
  ResponseCreateParamsNonStreaming,
  ResponseInputItem,
} from "openai/resources/responses/responses";
import { business as defaultBusiness, Business } from "./business";
import { systemPrompt } from "./prompt";
import { store as defaultStore, BookingStore } from "./store";
import { nowIn, toMinutes } from "./time";
import { runTool, toolDefinitions } from "./tools";

/** The only thing the agent needs from OpenAI. Lets tests and evals swap in a fake model. */
export type ModelClient = {
  create(params: ResponseCreateParamsNonStreaming): Promise<Pick<Response, "output" | "output_text" | "usage">>;
};

export function openAIClient(apiKey = process.env.OPENAI_API_KEY): ModelClient {
  const client = new OpenAI({ apiKey });
  return { create: (params) => client.responses.create(params) };
}

export type ToolTrace = {
  name: string;
  args: unknown;
  result: unknown;
  ms: number;
};

export type TurnResult = {
  reply: string;
  /** Full conversation, to send back on the next turn. */
  items: ResponseInputItem[];
  tools: ToolTrace[];
  usage: { inputTokens: number; outputTokens: number; modelCalls: number; ms: number };
};

export type AgentOptions = {
  client: ModelClient;
  model?: string;
  business?: Business;
  store?: BookingStore;
  now?: Date;
  /** Safety valve against tool-call loops. */
  maxSteps?: number;
};

/**
 * One caller turn: append the user's message, then loop model -> tools ->
 * model until the model answers in plain text.
 */
export async function runTurn(
  history: ResponseInputItem[],
  userMessage: string,
  opts: AgentOptions,
): Promise<TurnResult> {
  const biz = opts.business ?? defaultBusiness;
  const store = opts.store ?? defaultStore;
  const model = opts.model ?? process.env.OPENAI_MODEL ?? "gpt-5-mini";
  const maxSteps = opts.maxSteps ?? 6;

  const now = nowIn(biz.timezone, opts.now);
  const clock = { date: now.date, minutes: toMinutes(now.time) };

  const items: ResponseInputItem[] = [...history, { role: "user", content: userMessage }];
  const tools: ToolTrace[] = [];
  const usage = { inputTokens: 0, outputTokens: 0, modelCalls: 0, ms: 0 };
  const started = Date.now();

  for (let step = 0; step < maxSteps; step++) {
    const res = await opts.client.create({
      model,
      instructions: systemPrompt(biz, now),
      input: items,
      tools: toolDefinitions,
      parallel_tool_calls: false,
    });
    usage.modelCalls++;
    usage.inputTokens += res.usage?.input_tokens ?? 0;
    usage.outputTokens += res.usage?.output_tokens ?? 0;

    // Feed everything the model produced (reasoning, messages, calls) back in.
    items.push(...(res.output as ResponseInputItem[]));

    const calls = res.output.filter((o) => o.type === "function_call");
    if (calls.length === 0) {
      usage.ms = Date.now() - started;
      return { reply: res.output_text.trim(), items, tools, usage };
    }

    for (const call of calls) {
      const t0 = Date.now();
      const result = runTool(call.name, call.arguments, { business: biz, store, clock });
      tools.push({ name: call.name, args: safeJson(call.arguments), result, ms: Date.now() - t0 });
      items.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result) });
    }
  }

  usage.ms = Date.now() - started;
  const reply = "Sorry, I'm having trouble with that. A manager will call you back shortly.";
  items.push({ role: "assistant", content: reply });
  return { reply, items, tools, usage };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
