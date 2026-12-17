import { NextResponse } from "next/server";
import { business } from "@/lib/business";
import { store } from "@/lib/store";
import { fromMinutes } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const bookings = store.list({ includeCancelled: true }).map((b) => ({
    id: b.id,
    service: business.services.find((s) => s.id === b.serviceId)?.name ?? b.serviceId,
    staff: business.staff.find((s) => s.id === b.staffId)?.name ?? b.staffId,
    date: b.date,
    start: fromMinutes(b.start),
    end: fromMinutes(b.end),
    customerName: b.customerName,
    customerPhone: b.customerPhone,
    status: b.status,
  }));
  return NextResponse.json({ bookings });
}
