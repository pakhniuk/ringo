import { NextResponse } from "next/server";
import { z } from "zod";
import { openAIClient, runTurn } from "@/lib/agent";
import { getOrCreateConversation } from "@/lib/conversations";

export const runtime = "nodejs";

const Body = z.object({
  conversationId: z.string().optional(),
  message: z.string().trim().min(1).max(2000),
});

export async function POST(req: Request) {
  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({ error: "OPENAI_API_KEY is not set. Copy .env.example to .env.local." }, { status: 500 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });

  const convo = getOrCreateConversation(parsed.data.conversationId);
  const now = () => new Date().toISOString();
  convo.transcript.push({ role: "user", text: parsed.data.message, at: now() });

  try {
    const turn = await runTurn(convo.items, parsed.data.message, { client: openAIClient() });
    convo.items = turn.items;
    for (const t of turn.tools) convo.transcript.push({ role: "tool", tool: t, at: now() });
    convo.transcript.push({ role: "assistant", text: turn.reply, at: now() });
    convo.usage.inputTokens += turn.usage.inputTokens;
    convo.usage.outputTokens += turn.usage.outputTokens;
    convo.usage.modelCalls += turn.usage.modelCalls;

    return NextResponse.json({
      conversationId: convo.id,
      reply: turn.reply,
      tools: turn.tools,
      usage: turn.usage,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }
}
