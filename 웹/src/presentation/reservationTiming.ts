import { dateKey, parseLocalDateTime, timeLabel } from "./format.ts";
export function reservationTiming(
  day: string,
  start: string,
  minutes: number,
  endOverride: string | null,
  nextDayOverride: boolean | null,
) {
  let startAt = "";
  let defaultEnd: Date | undefined;
  try {
    startAt = parseLocalDateTime(day, start);
    defaultEnd = new Date(new Date(startAt).getTime() + minutes * 60000);
  } catch {
    /* Input may be incomplete while typing. */
  }
  const end =
    endOverride ?? (defaultEnd ? timeLabel(defaultEnd.toISOString()) : "");
  const nextDay =
    nextDayOverride ?? (defaultEnd ? dateKey(defaultEnd) !== day : false);
  let endAt = "";
  try {
    const endDate = new Date(`${day}T00:00:00`);
    if (nextDay) endDate.setDate(endDate.getDate() + 1);
    endAt = parseLocalDateTime(dateKey(endDate), end);
  } catch {
    /* Validate again on save. */
  }
  const duration =
    startAt && endAt
      ? (new Date(endAt).getTime() - new Date(startAt).getTime()) / 60000
      : 0;
  return { startAt, endAt, end, nextDay, duration };
}
