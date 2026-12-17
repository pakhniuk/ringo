import type { FunctionTool } from "openai/resources/responses/responses";
import { z } from "zod";
import { Business } from "./business";
import { bookSlot, cancelBooking, checkAvailability, Clock, findBookings } from "./scheduling";
import { BookingStore } from "./store";
import { fromMinutes } from "./time";

/**
 * Tool layer: JSON schemas the model sees (strict mode, so arguments always
 * parse), plus zod validation as a second line of defence, plus handlers that
 * call the pure scheduling module.
 *
 * Strict mode needs every property listed in `required`, so optional fields
 * are typed as nullable instead.
 */

const nullableString = (description: string) => ({ type: ["string", "null"], description });

export const toolDefinitions: FunctionTool[] = [
  {
    type: "function",
    name: "check_availability",
    description:
      "List free appointment slots for a service on a date. Always call this before offering times to the caller.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["service", "date", "staff_id", "after"],
      properties: {
        service: { type: "string", description: "Service id, e.g. haircut, manicure." },
        date: { type: "string", description: "Date in YYYY-MM-DD, business local time." },
        staff_id: nullableString("Preferred staff id, or null for anyone."),
        after: nullableString("Only slots starting at or after this HH:MM, or null."),
      },
    },
  },
  {
    type: "function",
    name: "book_slot",
    description:
      "Book an appointment. Only call after the caller confirmed service, date, time, their name and phone number.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["service", "date", "time", "staff_id", "customer_name", "customer_phone", "notes"],
      properties: {
        service: { type: "string", description: "Service id." },
        date: { type: "string", description: "YYYY-MM-DD." },
        time: { type: "string", description: "Start time HH:MM, 24h." },
        staff_id: nullableString("Staff id from check_availability, or null for anyone free."),
        customer_name: { type: "string", description: "Caller's name as they gave it." },
        customer_phone: { type: "string", description: "Caller's phone number." },
        notes: nullableString("Anything the staff should know, or null."),
      },
    },
  },
  {
    type: "function",
    name: "find_bookings",
    description: "Look up the caller's upcoming bookings by phone number, e.g. before cancelling.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["customer_phone"],
      properties: { customer_phone: { type: "string" } },
    },
  },
  {
    type: "function",
    name: "cancel_booking",
    description: "Cancel a booking. Requires the booking reference and the phone number it was made with.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["booking_id", "customer_phone"],
      properties: {
        booking_id: { type: "string", description: "Reference like R-1A2B3C." },
        customer_phone: { type: "string" },
      },
    },
  },
];

const schemas = {
  check_availability: z.object({
    service: z.string(),
    date: z.string(),
    staff_id: z.string().nullable(),
    after: z.string().nullable(),
  }),
  book_slot: z.object({
    service: z.string(),
    date: z.string(),
    time: z.string(),
    staff_id: z.string().nullable(),
    customer_name: z.string(),
    customer_phone: z.string(),
    notes: z.string().nullable(),
  }),
  find_bookings: z.object({ customer_phone: z.string() }),
  cancel_booking: z.object({ booking_id: z.string(), customer_phone: z.string() }),
};

export type ToolName = keyof typeof schemas;

export type ToolContext = { business: Business; store: BookingStore; clock: Clock };

/** Booking as the model sees it: human-readable times, no internal fields. */
function present(b: { id: string; serviceId: string; staffId: string; date: string; start: number; end: number; customerName: string; status: string }, biz: Business) {
  return {
    reference: b.id,
    service: biz.services.find((s) => s.id === b.serviceId)?.name ?? b.serviceId,
    staff: biz.staff.find((s) => s.id === b.staffId)?.name ?? b.staffId,
    date: b.date,
    start: fromMinutes(b.start),
    end: fromMinutes(b.end),
    customer_name: b.customerName,
    status: b.status,
  };
}

export function runTool(name: string, rawArgs: string, ctx: ToolContext): unknown {
  if (!(name in schemas)) return { ok: false, error: "unknown_tool", message: `No tool named ${name}.` };

  let json: unknown;
  try {
    json = JSON.parse(rawArgs);
  } catch {
    return { ok: false, error: "invalid_input", message: "Arguments were not valid JSON." };
  }
  const parsed = schemas[name as ToolName].safeParse(json);
  if (!parsed.success) {
    return { ok: false, error: "invalid_input", message: z.prettifyError(parsed.error) };
  }

  const { business: biz, store, clock } = ctx;
  switch (name as ToolName) {
    case "check_availability": {
      const a = parsed.data as z.infer<typeof schemas.check_availability>;
      return checkAvailability(biz, store, clock, {
        service: a.service,
        date: a.date,
        staffId: a.staff_id ?? undefined,
        after: a.after ?? undefined,
      });
    }
    case "book_slot": {
      const a = parsed.data as z.infer<typeof schemas.book_slot>;
      const r = bookSlot(biz, store, clock, {
        service: a.service,
        date: a.date,
        time: a.time,
        staffId: a.staff_id ?? undefined,
        customerName: a.customer_name,
        customerPhone: a.customer_phone,
        notes: a.notes ?? undefined,
      });
      return r.ok ? { ok: true, booking: present(r.booking, biz) } : r;
    }
    case "find_bookings": {
      const a = parsed.data as z.infer<typeof schemas.find_bookings>;
      const r = findBookings(store, { customerPhone: a.customer_phone });
      return r.ok
        ? { ok: true, bookings: r.bookings.filter((b) => b.date >= clock.date).map((b) => present(b, biz)) }
        : r;
    }
    case "cancel_booking": {
      const a = parsed.data as z.infer<typeof schemas.cancel_booking>;
      const r = cancelBooking(store, { bookingId: a.booking_id, customerPhone: a.customer_phone });
      return r.ok ? { ok: true, booking: present(r.booking, biz) } : r;
    }
  }
}
