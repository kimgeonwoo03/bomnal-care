import { dateKey } from "./format.ts";
export function calendarCells(day: string) {
  const date = new Date(`${day}T00:00:00`);
  const year = date.getFullYear();
  const month = date.getMonth();
  const start = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: Math.ceil((start + count) / 7) * 7 }, (_, i) =>
    dateKey(new Date(year, month, 1 - start + i)),
  );
}
export function calendarWindow(month: string) {
  const [year, num] = month.split("-").map(Number);
  return {
    from: new Date(year, num - 1, -6).toISOString(),
    until: new Date(year, num, 8).toISOString(),
  };
}
export function shiftMonth(day: string, delta: number) {
  const date = new Date(`${day}T00:00:00`);
  const first = new Date(date.getFullYear(), date.getMonth() + delta, 1);
  return dateKey(
    new Date(
      first.getFullYear(),
      first.getMonth(),
      Math.min(
        date.getDate(),
        new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(),
      ),
    ),
  );
}
