/**
 * Talk to Ringo in the terminal: `npm run chat`.
 * Shows every tool call, which is handy when tuning the prompt.
 */
import { createInterface } from "node:readline/promises";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import { openAIClient, runTurn } from "../src/lib/agent";

const rl = createInterface({ input: process.stdin, output: process.stdout });
const client = openAIClient();
let items: ResponseInputItem[] = [];

console.log("Ringo: Hi, this is Ringo at Lumen Beauty Studio. How can I help? (Ctrl+C to quit)");
for (;;) {
  const text = (await rl.question("You: ")).trim();
  if (!text) continue;
  const turn = await runTurn(items, text, { client });
  items = turn.items;
  for (const t of turn.tools) console.log(`  [${t.name}] ${JSON.stringify(t.args)} -> ${JSON.stringify(t.result)}`);
  console.log(`Ringo: ${turn.reply}  (${turn.usage.ms} ms, ${turn.usage.modelCalls} model calls)`);
}
