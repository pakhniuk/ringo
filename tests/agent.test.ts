import { describe, expect, it } from "vitest";
import type { ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";
import { ModelClient, runTurn } from "@/lib/agent";
import { InMemoryBookingStore } from "@/lib/store";

/** A scripted model: returns canned outputs in order and records what it was sent. */
function fakeModel(outputs: unknown[][]): ModelClient & { calls: ResponseCreateParamsNonStreaming[] } {
  const calls: ResponseCreateParamsNonStreaming[] = [];
  return {
    calls,
    async create(params) {
      calls.push(structuredClone(params));
      const output = outputs.shift() ?? [];
      const text = output
        .filter((o: any) => o.type === "message")
        .flatMap((o: any) => o.content.map((c: any) => c.text))
        .join("");
      return { output: output as any, output_text: text, usage: { input_tokens: 10, output_tokens: 5 } as any };
    },
  };
}

const say = (text: string) => ({
  type: "message",
  role: "assistant",
  id: "msg",
  status: "completed",
  content: [{ type: "output_text", text, annotations: [] }],
});
const call = (name: string, args: object, id = "c1") => ({
  type: "function_call",
  call_id: id,
  name,
  arguments: JSON.stringify(args),
});

const now = new Date("2026-12-17T10:00:00Z"); // 12:00 in Kyiv

describe("runTurn", () => {
  it("runs tools, feeds results back and returns the final text", async () => {
    const store = new InMemoryBookingStore();
    const model = fakeModel([
      [call("check_availability", { service: "haircut", date: "2026-12-18", staff_id: null, after: "15:00" })],
      [say("I have 15:00 or 15:30 tomorrow. Which works?")],
    ]);

    const turn = await runTurn([], "Haircut tomorrow after 3?", { client: model, store, now });

    expect(turn.reply).toBe("I have 15:00 or 15:30 tomorrow. Which works?");
    expect(turn.tools).toHaveLength(1);
    expect(turn.tools[0].result).toMatchObject({ ok: true });
    expect(turn.usage.modelCalls).toBe(2);

    // Second model call saw the tool output.
    const second = model.calls[1].input as any[];
    const out = second.find((i) => i.type === "function_call_output");
    expect(out.call_id).toBe("c1");
    expect(JSON.parse(out.output).slots[0].time).toBe("15:00");

    // System prompt carries the business-local date.
    expect(model.calls[0].instructions).toContain("2026-12-17");
  });

  it("books end to end and keeps history across turns", async () => {
    const store = new InMemoryBookingStore();
    const model = fakeModel([
      [say("Can I have your name and phone?")],
      [
        call("book_slot", {
          service: "haircut",
          date: "2026-12-18",
          time: "15:00",
          staff_id: null,
          customer_name: "Alona",
          customer_phone: "0671234567",
          notes: null,
        }),
      ],
      [say("Booked, your reference is ...")],
    ]);

    const t1 = await runTurn([], "Book 15:00 tomorrow", { client: model, store, now });
    const t2 = await runTurn(t1.items, "Alona, 0671234567", { client: model, store, now });

    expect(store.list()).toHaveLength(1);
    expect(t2.tools[0].result).toMatchObject({ ok: true, booking: { start: "15:00", customer_name: "Alona" } });
    expect((model.calls[1].input as any[]).filter((i) => i.role === "user")).toHaveLength(2);
  });

  it("returns tool errors to the model instead of throwing", async () => {
    const model = fakeModel([[call("book_slot", { service: "haircut" })], [say("Sorry, what time?")]]);
    const turn = await runTurn([], "book", { client: model, store: new InMemoryBookingStore(), now });
    expect(turn.tools[0].result).toMatchObject({ ok: false, error: "invalid_input" });
    expect(turn.reply).toBe("Sorry, what time?");
  });

  it("stops a tool-call loop and hands off politely", async () => {
    const loop = Array.from({ length: 10 }, (_, i) => [
      call("check_availability", { service: "haircut", date: "2026-12-18", staff_id: null, after: null }, `c${i}`),
    ]);
    const turn = await runTurn([], "hi", { client: fakeModel(loop), store: new InMemoryBookingStore(), now, maxSteps: 3 });
    expect(turn.tools).toHaveLength(3);
    expect(turn.reply).toMatch(/manager will call/);
  });
});
