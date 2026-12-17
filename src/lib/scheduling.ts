import { Business, findService } from "./business";
import { Booking, BookingStore } from "./store";
import { fromMinutes, isValidDate, toMinutes, weekday } from "./time";

/**
 * Pure booking logic. The LLM never decides whether a slot is free: it asks,
 * and this module answers. Every failure is a typed result the agent can
 * explain to the caller, never an exception the model has to guess about.
 */

export type Slot = { date: string; time: string; staffId: string; staffName: string };

export type Clock = { date: string; minutes: number };

export type Result<T> =
  | ({ ok: true } & T)
  | { ok: false; error: ErrorCode; message: string; suggestions?: Slot[] };

export type ErrorCode =
  | "invalid_input"
  | "unknown_service"
  | "unknown_staff"
  | "closed"
  | "in_the_past"
  | "slot_taken"
  | "outside_hours"
  | "not_found"
  | "already_cancelled"
  | "phone_mismatch";

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function staffFor(b: Business, serviceId: string, staffId?: string) {
  return b.staff.filter((s) => s.serviceIds.includes(serviceId) && (!staffId || s.id === staffId));
}

function isFree(store: BookingStore, staffId: string, date: string, start: number, end: number): boolean {
  return !store.list({ date, staffId }).some((bk) => overlaps(start, end, bk.start, bk.end));
}

export function checkAvailability(
  b: Business,
  store: BookingStore,
  clock: Clock,
  args: { service: string; date: string; staffId?: string; after?: string; limit?: number },
): Result<{ date: string; service: string; durationMin: number; slots: Slot[] }> {
  const service = findService(b, args.service);
  if (!service) {
    return {
      ok: false,
      error: "unknown_service",
      message: `Unknown service "${args.service}". Offered: ${b.services.map((s) => s.id).join(", ")}.`,
    };
  }
  if (!isValidDate(args.date)) {
    return { ok: false, error: "invalid_input", message: `Invalid date "${args.date}", expected YYYY-MM-DD.` };
  }
  if (args.date < clock.date) {
    return { ok: false, error: "in_the_past", message: `${args.date} is in the past. Today is ${clock.date}.` };
  }
  const staff = staffFor(b, service.id, args.staffId);
  if (staff.length === 0) {
    return {
      ok: false,
      error: "unknown_staff",
      message: args.staffId
        ? `Staff "${args.staffId}" does not do ${service.name}.`
        : `Nobody currently offers ${service.name}.`,
    };
  }
  const hours = b.hours[weekday(args.date)];
  if (!hours) {
    return { ok: false, error: "closed", message: `${b.name} is closed on ${args.date}.` };
  }

  const open = toMinutes(hours.open);
  const close = toMinutes(hours.close);
  let earliest = open;
  if (args.date === clock.date) earliest = Math.max(earliest, clock.minutes + 1);
  if (args.after) earliest = Math.max(earliest, toMinutes(args.after));
  // Align to the slot grid.
  earliest = Math.ceil((earliest - open) / b.slotStepMin) * b.slotStepMin + open;

  const limit = args.limit ?? 6;
  const slots: Slot[] = [];
  for (let t = earliest; t + service.durationMin <= close && slots.length < limit; t += b.slotStepMin) {
    for (const s of staff) {
      if (isFree(store, s.id, args.date, t, t + service.durationMin)) {
        slots.push({ date: args.date, time: fromMinutes(t), staffId: s.id, staffName: s.name });
        break; // one staff member per time keeps the list short enough to read aloud
      }
    }
  }
  return { ok: true, date: args.date, service: service.id, durationMin: service.durationMin, slots };
}

export function bookSlot(
  b: Business,
  store: BookingStore,
  clock: Clock,
  args: {
    service: string;
    date: string;
    time: string;
    staffId?: string;
    customerName: string;
    customerPhone: string;
    notes?: string;
  },
): Result<{ booking: Booking }> {
  const service = findService(b, args.service);
  if (!service) return { ok: false, error: "unknown_service", message: `Unknown service "${args.service}".` };
  if (!isValidDate(args.date)) return { ok: false, error: "invalid_input", message: `Invalid date "${args.date}".` };

  let start: number;
  try {
    start = toMinutes(args.time);
  } catch (e) {
    return { ok: false, error: "invalid_input", message: (e as Error).message };
  }
  const end = start + service.durationMin;

  if (args.date < clock.date || (args.date === clock.date && start <= clock.minutes)) {
    return { ok: false, error: "in_the_past", message: `${args.date} ${args.time} is in the past.` };
  }
  const hours = b.hours[weekday(args.date)];
  if (!hours) return { ok: false, error: "closed", message: `${b.name} is closed on ${args.date}.` };
  if (start < toMinutes(hours.open) || end > toMinutes(hours.close)) {
    return {
      ok: false,
      error: "outside_hours",
      message: `${service.name} takes ${service.durationMin} min; open ${hours.open}-${hours.close} that day.`,
    };
  }

  const name = args.customerName.trim();
  const phone = normalizePhone(args.customerPhone);
  if (!name) return { ok: false, error: "invalid_input", message: "Customer name is required." };
  if (!phone) return { ok: false, error: "invalid_input", message: `"${args.customerPhone}" is not a valid phone number.` };

  const candidates = staffFor(b, service.id, args.staffId);
  if (candidates.length === 0) return { ok: false, error: "unknown_staff", message: `No staff for ${service.name}.` };

  const staff = candidates.find((s) => isFree(store, s.id, args.date, start, end));
  if (!staff) {
    const alt = checkAvailability(b, store, clock, {
      service: service.id,
      date: args.date,
      staffId: args.staffId,
      limit: 3,
    });
    return {
      ok: false,
      error: "slot_taken",
      message: `${args.time} on ${args.date} is no longer free.`,
      suggestions: alt.ok ? alt.slots : [],
    };
  }

  const booking = store.create({
    serviceId: service.id,
    staffId: staff.id,
    date: args.date,
    start,
    end,
    customerName: name,
    customerPhone: phone,
    notes: args.notes?.trim() || undefined,
  });
  return { ok: true, booking };
}

export function cancelBooking(
  store: BookingStore,
  args: { bookingId: string; customerPhone: string },
): Result<{ booking: Booking }> {
  const id = args.bookingId.trim().toUpperCase();
  const booking = store.get(id);
  if (!booking) return { ok: false, error: "not_found", message: `No booking with reference ${id}.` };
  // Light identity check so a caller cannot cancel someone else's visit by guessing an id.
  if (normalizePhone(args.customerPhone) !== booking.customerPhone) {
    return { ok: false, error: "phone_mismatch", message: "Phone number does not match this booking." };
  }
  if (booking.status === "cancelled") {
    return { ok: false, error: "already_cancelled", message: `Booking ${id} is already cancelled.` };
  }
  return { ok: true, booking: store.cancel(id)! };
}

export function findBookings(store: BookingStore, args: { customerPhone: string }): Result<{ bookings: Booking[] }> {
  const phone = normalizePhone(args.customerPhone);
  if (!phone) return { ok: false, error: "invalid_input", message: "Invalid phone number." };
  return { ok: true, bookings: store.list().filter((b) => b.customerPhone === phone) };
}

/** Keep digits (and a leading +). Returns null if it can't be a phone number. */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  if (trimmed.startsWith("+")) return `+${digits}`;
  // Local Ukrainian format 0XXXXXXXXX -> +380XXXXXXXXX
  if (digits.length === 10 && digits.startsWith("0")) return `+38${digits}`;
  return `+${digits}`;
}
