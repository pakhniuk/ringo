# Ringo

An AI receptionist that books appointments for a small business. Callers talk to it in plain language; it checks real availability, books, looks up and cancels visits, and never makes up a free slot.

Stage 1 is a text agent. Voice (OpenAI Realtime API), a real calendar, a call dashboard, evals and metrics come next; see the [roadmap](#roadmap).

## Run it

```bash
cp .env.example .env.local   # add your OPENAI_API_KEY
npm install
npm run dev                  # http://localhost:3000
npm run chat                 # or talk to it in the terminal, with every tool call printed
npm test
```

## How it works

```
Browser chat ──► POST /api/chat ──► runTurn()  ◄──────────────┐
                                     │                         │
                                     ▼                         │ function_call_output
                          OpenAI Responses API                 │
                          (instructions + tools)               │
                                     │ function_call           │
                                     ▼                         │
                          runTool(): zod validation ───► scheduling.ts ──► BookingStore
```

| File | Role |
| --- | --- |
| `src/lib/agent.ts` | The agent loop: model → tools → model, until a text reply. Step limit, token and latency accounting. |
| `src/lib/tools.ts` | Tool schemas (strict mode) and handlers. Arguments are validated again with zod. |
| `src/lib/scheduling.ts` | Pure booking logic: free slots, overlaps, opening hours, cancellation. No LLM here. |
| `src/lib/prompt.ts` | System prompt, built from the business config and the current local time. |
| `src/lib/store.ts` | `BookingStore` interface with an in-memory implementation. |
| `src/lib/conversations.ts` | Per-conversation model memory and a readable transcript (for the future dashboard). |

### Design decisions

- **The model talks; code decides.** Whether a slot is free, whether a time is within hours, whether two bookings overlap: all of that is deterministic code with unit tests. The model's job is to understand the caller and pick the right tool.
- **Errors are data.** Tools return `{ ok: false, error, message, suggestions }` instead of throwing. When a slot was taken between "check" and "book", the agent gets three alternatives and can offer them right away.
- **Strict function calling plus validation.** Strict JSON schemas mean arguments always parse; zod still checks them, because the tool layer should not trust its caller.
- **Wall-clock time.** Bookings are stored as a local date plus minutes from midnight in the business timezone, and "today" is injected into the prompt. Relative dates like "next Friday" resolve against the business's clock, not the server's.
- **Light identity check.** Cancelling needs both the booking reference and the phone number it was made with.
- **Testable without an API key.** `ModelClient` is a one-method interface, so tests drive the agent loop with a scripted fake model. The same seam will power evals.
- **Short, spoken replies.** The prompt already asks for one or two sentences and no markdown, so the same agent can move to voice in stage 2.

### Tools

| Tool | What it does |
| --- | --- |
| `check_availability` | Free slots for a service on a date, optionally for one staff member or after a time. |
| `book_slot` | Books after the caller confirms. Re-checks availability atomically. |
| `find_bookings` | Upcoming bookings for a phone number. |
| `cancel_booking` | Cancels by reference + phone. |

## Roadmap

1. ✅ **Text agent** with function calling.
2. **Voice:** OpenAI Realtime API over WebRTC in the browser, with barge-in and silence handling.
3. **Real calendar:** Postgres or Google Calendar behind `BookingStore`, email confirmations.
4. **Dashboard:** calls, transcripts, a summary and outcome for each call.
5. **Evals:** scripted caller personas (rude caller, slot taken, changes their mind, wrong phone) with an LLM-simulated caller and automatic checks on the final bookings.
6. **Metrics:** latency per turn, cost per call, booking success rate.
7. **Bonus:** a real phone number via Twilio; Ukrainian and English.

## Limits of stage 1

Bookings and conversations live in memory, so they reset on restart and are not shared across serverless instances. Stage 3 replaces this.
