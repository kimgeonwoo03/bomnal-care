import type { Booking } from "../domain/models.ts";
import { dateKey, dayLabel, timeLabel } from "./format.ts";

export function bookingsByDay(rows: Booking[], from: string, until: string) {
  const result = new Map<string, Booking[]>();
  const lower = new Date(from).getTime();
  const upper = new Date(until).getTime();
  for (const row of [...rows].sort(
    (a, b) =>
      a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id),
  )) {
    const start = new Date(row.starts_at).getTime();
    const end = new Date(row.ends_at).getTime();
    if (start >= upper || end <= lower) continue;
    const cursor = new Date(Math.max(start, lower));
    cursor.setHours(0, 0, 0, 0);
    while (cursor.getTime() < Math.min(end, upper)) {
      const key = dateKey(cursor);
      const next = new Date(cursor);
      next.setDate(next.getDate() + 1);
      if (start < next.getTime() && end > cursor.getTime())
        result.set(key, [...(result.get(key) ?? []), row]);
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  return result;
}

export function remainingBookingAmount(row: Booking) {
  if (row.booking_state !== "BOOKED" || row.status === "PAID") return 0;
  return row.status === "UNPAID" ? row.outstanding : row.total_amount;
}
export function remainingBookingTotal(rows: Booking[]) {
  return [...new Map(rows.map((row) => [row.id, row])).values()].reduce(
    (n, row) => n + remainingBookingAmount(row),
    0,
  );
}
export function bookingTimeRange(row: Pick<Booking, "starts_at" | "ends_at">) {
  const sameDay =
    dateKey(new Date(row.starts_at)) === dateKey(new Date(row.ends_at));
  return sameDay
    ? `${timeLabel(row.starts_at)} – ${timeLabel(row.ends_at)}`
    : `${dayLabel(row.starts_at)} ${timeLabel(row.starts_at)} – ${dayLabel(row.ends_at)} ${timeLabel(row.ends_at)}`;
}
export function dayScheduleRange(rows: Booking[], day: string) {
  const active = rows.filter((row) => row.booking_state === "BOOKED");
  if (!active.length) return "";
  const start = new Date(`${day}T00:00:00`);
  const next = new Date(start);
  next.setDate(next.getDate() + 1);
  const first = Math.max(
    start.getTime(),
    Math.min(...active.map((row) => Date.parse(row.starts_at))),
  );
  const last = Math.min(
    next.getTime(),
    Math.max(...active.map((row) => Date.parse(row.ends_at))),
  );
  return `${timeLabel(new Date(first).toISOString())}부터 ${last === next.getTime() ? "24:00" : timeLabel(new Date(last).toISOString())}까지`;
}
