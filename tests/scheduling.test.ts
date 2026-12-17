import { beforeEach, describe, expect, it } from "vitest";
import { business } from "@/lib/business";
import { bookSlot, cancelBooking, checkAvailability, normalizePhone } from "@/lib/scheduling";
import { InMemoryBookingStore } from "@/lib/store";

// Thursday 2026-12-17, 12:00 local.
const clock = { date: "2026-12-17", minutes: 12 * 60 };
const FRIDAY = "2026-12-18";
const SUNDAY = "2026-12-20";

let store: InMemoryBookingStore;
beforeEach(() => {
  store = new InMemoryBookingStore();
});

const book = (over: Partial<Parameters<typeof bookSlot>[3]> = {}) =>
  bookSlot(business, store, clock, {
    service: "haircut",
    date: FRIDAY,
    time: "10:00",
    customerName: "Alona",
    customerPhone: "067 123 45 67",
    ...over,
  });

describe("checkAvailability", () => {
  it("lists slots from opening time on a future day", () => {
    const r = checkAvailability(business, store, clock, { service: "haircut", date: FRIDAY });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.slots[0].time).toBe("10:00");
    expect(r.slots.length).toBeLessThanOrEqual(6);
  });

  it("only offers future times today, aligned to the grid", () => {
    const r = checkAvailability(business, store, { date: "2026-12-17", minutes: 12 * 60 + 5 }, {
      service: "haircut",
      date: "2026-12-17",
    });
    expect(r.ok && r.slots[0].time).toBe("12:30");
  });

  it("does not offer slots that would run past closing", () => {
    const r = checkAvailability(business, store, clock, { service: "coloring", date: FRIDAY, after: "16:00", limit: 20 });
    expect(r.ok && r.slots.map((s) => s.time)).toEqual(["16:00", "16:30", "17:00"]);
  });

  it("reports closed days", () => {
    const r = checkAvailability(business, store, clock, { service: "haircut", date: SUNDAY });
    expect(r).toMatchObject({ ok: false, error: "closed" });
  });

  it("rejects past dates and unknown services", () => {
    expect(checkAvailability(business, store, clock, { service: "haircut", date: "2026-12-01" })).toMatchObject({
      error: "in_the_past",
    });
    expect(checkAvailability(business, store, clock, { service: "tattoo", date: FRIDAY })).toMatchObject({
      error: "unknown_service",
    });
  });

  it("falls back to another staff member when one is busy", () => {
    book({ staffId: "olena" });
    const r = checkAvailability(business, store, clock, { service: "haircut", date: FRIDAY });
    expect(r.ok && r.slots[0]).toMatchObject({ time: "10:00", staffId: "maks" });
  });

  it("respects a requested staff member", () => {
    book({ staffId: "olena" });
    const r = checkAvailability(business, store, clock, { service: "haircut", date: FRIDAY, staffId: "olena" });
    expect(r.ok && r.slots[0].time).toBe("11:00");
  });
});

describe("bookSlot", () => {
  it("books and normalizes the phone", () => {
    const r = book();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.booking.id).toMatch(/^R-[0-9A-F]{6}$/);
    expect(r.booking.customerPhone).toBe("+380671234567");
    expect(r.booking.end - r.booking.start).toBe(60);
  });

  it("prevents double booking and suggests alternatives", () => {
    book();
    book();
    const r = book(); // both haircut stylists are now busy at 10:00
    expect(r).toMatchObject({ ok: false, error: "slot_taken" });
    if (r.ok) return;
    expect(r.suggestions?.[0].time).toBe("11:00");
  });

  it("catches partial overlaps", () => {
    book({ service: "manicure", time: "10:00" });
    expect(book({ service: "manicure", time: "10:30" })).toMatchObject({ error: "slot_taken" });
    expect(book({ service: "manicure", time: "11:00" }).ok).toBe(true);
  });

  it("rejects bookings outside hours, in the past or with bad data", () => {
    expect(book({ service: "coloring", time: "18:00" })).toMatchObject({ error: "outside_hours" });
    expect(book({ date: "2026-12-17", time: "11:00" })).toMatchObject({ error: "in_the_past" });
    expect(book({ date: SUNDAY })).toMatchObject({ error: "closed" });
    expect(book({ time: "25:00" })).toMatchObject({ error: "invalid_input" });
    expect(book({ customerPhone: "12" })).toMatchObject({ error: "invalid_input" });
    expect(book({ customerName: "  " })).toMatchObject({ error: "invalid_input" });
  });
});

describe("cancelBooking", () => {
  it("cancels with the right phone and frees the slot", () => {
    const b = book({ staffId: "olena" });
    if (!b.ok) throw new Error("setup");
    expect(cancelBooking(store, { bookingId: b.booking.id.toLowerCase(), customerPhone: "+380671234567" }).ok).toBe(true);
    const r = checkAvailability(business, store, clock, { service: "haircut", date: FRIDAY, staffId: "olena" });
    expect(r.ok && r.slots[0].time).toBe("10:00");
  });

  it("refuses wrong phone, unknown id and double cancel", () => {
    const b = book();
    if (!b.ok) throw new Error("setup");
    expect(cancelBooking(store, { bookingId: b.booking.id, customerPhone: "0990000000" })).toMatchObject({
      error: "phone_mismatch",
    });
    expect(cancelBooking(store, { bookingId: "R-000000", customerPhone: "0671234567" })).toMatchObject({
      error: "not_found",
    });
    cancelBooking(store, { bookingId: b.booking.id, customerPhone: "0671234567" });
    expect(cancelBooking(store, { bookingId: b.booking.id, customerPhone: "0671234567" })).toMatchObject({
      error: "already_cancelled",
    });
  });
});

describe("normalizePhone", () => {
  it.each([
    ["067 123 45 67", "+380671234567"],
    ["+38 (067) 123-45-67", "+380671234567"],
    ["+1 415 555 0100", "+14155550100"],
    ["123", null],
  ])("%s -> %s", (input, out) => expect(normalizePhone(input)).toBe(out));
});
