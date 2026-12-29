export const scheduleZone = "America/Toronto";
export function scheduleDay(value = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: scheduleZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}
export function moveDay(day: string, offset: number): string {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}
// Start at day 1 before changing months so January 31 cannot skip February.
export function monthStart(day: string, offset = 0): string {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + offset);
  return value.toISOString().slice(0, 10);
}
export function monday(day = scheduleDay()): string {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return moveDay(day, -((weekday + 6) % 7));
}
export function localInput(instant: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: scheduleZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}
export function shiftTouchesDay(shift: { startsAt: string; endsAt: string }, day: string): boolean {
  // Compare the last covered millisecond so a midnight end does not cover tomorrow.
  return scheduleDay(new Date(shift.startsAt)) <= day && scheduleDay(new Date(Date.parse(shift.endsAt) - 1)) >= day;
}
export function shiftOverlapsRequest(shift: { driverId: string; startsAt: string; endsAt: string }, request: { driverId: string; startDate: string; endDate: string }): boolean {
  return shift.driverId === request.driverId && scheduleDay(new Date(shift.startsAt)) <= request.endDate && scheduleDay(new Date(Date.parse(shift.endsAt) - 1)) >= request.startDate;
}

// Regular Speedy Sweeties closing hours, confirmed against saved business hours
// on 2026-12-28. This is an editable draft default, not a holiday-hours rule.
export function defaultShiftEnd(day: string): string {
  const sunday = new Date(`${day}T12:00:00Z`).getUTCDay() === 0;
  return `${day}T${sunday ? "18:00" : "21:00"}`;
}
