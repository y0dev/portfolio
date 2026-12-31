/*
 * Date rules for the Bible reading plan.
 *
 * Week 1 is the week containing January 4 (ISO 8601), starting on Monday. The
 * published schedules follow it: 2026 starts December 29, 2025 and 2027 starts
 * January 4. The plan is always 52 weeks, so a 53-week year ends with a week that
 * has no readings.
 *
 * Everything here uses the visitor's local calendar day. Going through UTC
 * (toISOString, or new Date("2027-01-04")) can land on the neighbouring day.
 */

export const PLAN_WEEKS = 52;

/** Monday of week 1 of a plan year. */
export function getPlanStart(year: number): Date {
  const jan4 = new Date(year, 0, 4);
  const daysSinceMonday = (jan4.getDay() + 6) % 7;
  return new Date(year, 0, 4 - daysSinceMonday);
}

/** The plan year a date falls in, which can differ from its calendar year around January 1. */
export function getPlanYear(date: Date): number {
  const year = date.getFullYear();
  if (date >= getPlanStart(year + 1)) return year + 1;
  if (date < getPlanStart(year)) return year - 1;
  return year;
}

/** Local calendar day as YYYY-MM-DD. */
export function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Local midnight of a YYYY-MM-DD day. */
export function parseDateKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Whole calendar days from one date to another, unaffected by clock changes. */
export function daysBetween(from: Date, to: Date): number {
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return (end - start) / 86400000;
}
