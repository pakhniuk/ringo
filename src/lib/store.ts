import { randomUUID } from "node:crypto";

export type Booking = {
  id: string;
  serviceId: string;
  staffId: string;
  date: string; // YYYY-MM-DD, business local
  start: number; // minutes from midnight
  end: number;
  customerName: string;
  customerPhone: string;
  notes?: string;
  status: "confirmed" | "cancelled";
  createdAt: string;
};

export type NewBooking = Omit<Booking, "id" | "status" | "createdAt">;

/**
 * Storage boundary. Stage 1 ships an in-memory implementation; stage 3 swaps in
 * Postgres/SQLite behind the same interface.
 */
export interface BookingStore {
  list(filter?: { date?: string; staffId?: string; includeCancelled?: boolean }): Booking[];
  get(id: string): Booking | undefined;
  create(b: NewBooking): Booking;
  cancel(id: string): Booking | undefined;
}

export class InMemoryBookingStore implements BookingStore {
  private bookings = new Map<string, Booking>();

  list(filter: { date?: string; staffId?: string; includeCancelled?: boolean } = {}): Booking[] {
    return [...this.bookings.values()]
      .filter((b) => filter.includeCancelled || b.status === "confirmed")
      .filter((b) => !filter.date || b.date === filter.date)
      .filter((b) => !filter.staffId || b.staffId === filter.staffId)
      .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  }

  get(id: string): Booking | undefined {
    return this.bookings.get(id);
  }

  create(b: NewBooking): Booking {
    // Short, phone-friendly reference: easy to read out loud.
    const id = `R-${randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    const booking: Booking = { ...b, id, status: "confirmed", createdAt: new Date().toISOString() };
    this.bookings.set(id, booking);
    return booking;
  }

  cancel(id: string): Booking | undefined {
    const b = this.bookings.get(id);
    if (!b) return undefined;
    b.status = "cancelled";
    return b;
  }
}

// Survive Next.js dev hot reloads.
const g = globalThis as unknown as { __ringoStore?: BookingStore };
export const store: BookingStore = g.__ringoStore ?? (g.__ringoStore = new InMemoryBookingStore());
