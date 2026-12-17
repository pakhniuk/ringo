"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

type ToolTrace = { name: string; args: unknown; result: unknown; ms: number };
type Msg = { role: "user" | "assistant"; text: string; tools?: ToolTrace[]; ms?: number };
type Booking = {
  id: string;
  service: string;
  staff: string;
  date: string;
  start: string;
  end: string;
  customerName: string;
  status: "confirmed" | "cancelled";
};

const GREETING = "Hi, this is Ringo at Lumen Beauty Studio. How can I help?";

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([{ role: "assistant", text: GREETING }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string>();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const bottom = useRef<HTMLDivElement>(null);

  const loadBookings = useCallback(async () => {
    const res = await fetch("/api/bookings");
    if (res.ok) setBookings((await res.json()).bookings);
  }, []);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setError(null);
    setMessages((m) => [...m, { role: "user", text }]);
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, message: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? res.statusText);
      setConversationId(data.conversationId);
      setMessages((m) => [...m, { role: "assistant", text: data.reply, tools: data.tools, ms: data.usage?.ms }]);
      if (data.tools?.length) loadBookings();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setMessages([{ role: "assistant", text: GREETING }]);
    setConversationId(undefined);
    setError(null);
  }

  return (
    <main className="layout">
      <section className="chat">
        <header>
          <div>
            <h1>Ringo</h1>
            <p className="muted">AI receptionist · Lumen Beauty Studio</p>
          </div>
          <button className="ghost" onClick={reset}>New call</button>
        </header>

        <div className="messages">
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              {m.tools?.map((t, j) => (
                <details key={j} className="tool">
                  <summary>
                    <code>{t.name}</code>
                    <span className={(t.result as { ok?: boolean })?.ok ? "ok" : "fail"}>
                      {(t.result as { ok?: boolean })?.ok ? "ok" : "error"}
                    </span>
                  </summary>
                  <pre>{JSON.stringify({ args: t.args, result: t.result }, null, 2)}</pre>
                </details>
              ))}
              <div className="bubble">{m.text}</div>
              {m.ms !== undefined && <div className="meta">{(m.ms / 1000).toFixed(1)} s</div>}
            </div>
          ))}
          {busy && <div className="msg assistant"><div className="bubble typing">…</div></div>}
          <div ref={bottom} />
        </div>

        {error && <p className="error">{error}</p>}

        <form onSubmit={send}>
          <input
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Try: I'd like a haircut tomorrow after 3pm"
          />
          <button disabled={busy || !input.trim()}>Send</button>
        </form>
      </section>

      <aside className="bookings">
        <h2>Bookings</h2>
        {bookings.length === 0 && <p className="muted">None yet. Book something in the chat.</p>}
        <ul>
          {bookings.map((b) => (
            <li key={b.id} className={b.status}>
              <div className="row">
                <strong>{b.date} {b.start}–{b.end}</strong>
                <code>{b.id}</code>
              </div>
              <div>{b.service} with {b.staff}</div>
              <div className="muted">{b.customerName} · {b.status}</div>
            </li>
          ))}
        </ul>
      </aside>
    </main>
  );
}
