import type { VisibleEvent } from "./activity";

const dayMillis = 86_400_000;

export function isCalendarDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function keyOf(date: Date): string {
  return date.toISOString().split("T")[0];
}

export function offsetCalendarDay(day: string, offset: number): string {
  const date = new Date(Date.parse(day + "T00:00:00Z") + offset * dayMillis);
  return keyOf(date);
}

export function shiftCalendarMonth(day: string, offset: number): string {
  const date = new Date(day + "T00:00:00Z");
  const desiredDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return day;
  const last = new Date(date);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(desiredDay, last.getUTCDate()));
  return keyOf(date);
}

export function calendarMonthDays(day: string): string[] {
  const first = day.slice(0, 7) + "-01";
  const firstDate = new Date(first + "T00:00:00Z");
  const last = new Date(firstDate);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const offset = firstDate.getUTCDay();
  const length = Math.ceil((offset + last.getUTCDate()) / 7) * 7;
  return Array.from({length}, (_, i) => offsetCalendarDay(first, i - offset));
}

export function calendarDayEvents(events: readonly VisibleEvent[], day: string): VisibleEvent[] {
  const start = Date.parse(day + "T00:00:00+09:00");
  const end = start + dayMillis;
  return events.filter(event => {
    const from = Date.parse(event.startAt);
    const to = Date.parse(event.endAt);
    // 종료 시각이 다음 날 00시이면 그 날에는 일정이 없다.
    return from < to && from < end && to > start;
  }).sort((a,b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));
}
