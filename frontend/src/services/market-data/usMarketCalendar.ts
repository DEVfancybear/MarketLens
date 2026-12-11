/**
 * NYSE / Nasdaq regular trading days, computed from the exchanges' holiday
 * rules (checked against the NYSE 2026-2028 holiday and early-closing
 * calendar). Times are New York local minutes after midnight.
 *
 * Full-day holidays: New Year's Day, Martin Luther King Jr. Day, Washington's
 * Birthday, Good Friday, Memorial Day, Juneteenth, Independence Day, Labor
 * Day, Thanksgiving, Christmas. A Saturday holiday is observed the Friday
 * before and a Sunday one the Monday after, except New Year's Day on a
 * Saturday, which is not observed (NYSE Rule 7.2).
 * Early close at 13:00: the day after Thanksgiving, and July 3 / December 24
 * when they fall Monday to Thursday.
 * Unscheduled closures (national days of mourning, weather) cannot be derived
 * from rules and are not included.
 */

export interface UsTradingDay {
  openMinutes: number;
  closeMinutes: number;
}

const REGULAR_OPEN = 9 * 60 + 30;
const REGULAR_CLOSE = 16 * 60;
const EARLY_CLOSE = 13 * 60;

/** Day of week (0 = Sunday) of a calendar date. */
function weekday(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Day of month of the `n`th `dow` weekday in a month (n = -1: the last one). */
function nthWeekday(year: number, month: number, dow: number, n: number): number {
  if (n > 0) {
    const first = weekday(year, month, 1);
    return 1 + ((dow - first + 7) % 7) + (n - 1) * 7;
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const last = weekday(year, month, lastDay);
  return lastDay - ((last - dow + 7) % 7);
}

/** Easter Sunday (Gregorian, anonymous algorithm) as [month, day]. */
function easter(year: number): [number, number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

const key = (year: number, month: number, day: number) => `${year}-${month}-${day}`;

/** Shift a date by `days`, as [year, month, day]. */
function addDays(year: number, month: number, day: number, days: number): [number, number, number] {
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
}

/** Observed date of a fixed-date holiday (Saturday -> Friday, Sunday -> Monday). */
function observed(year: number, month: number, day: number): [number, number, number] {
  const dow = weekday(year, month, day);
  if (dow === 6) return addDays(year, month, day, -1);
  if (dow === 0) return addDays(year, month, day, 1);
  return [year, month, day];
}

const holidayCache = new Map<number, ReadonlySet<string>>();

/** Full-day market holidays observed in `year`. */
function holidays(year: number): ReadonlySet<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;
  const days = new Set<string>();
  const add = (date: [number, number, number]) => {
    if (date[0] === year) days.add(key(...date));
  };
  // New Year's Day: a Saturday one is not moved to the Friday before.
  if (weekday(year, 1, 1) !== 6) add(observed(year, 1, 1));
  add([year, 1, nthWeekday(year, 1, 1, 3)]); // Martin Luther King Jr. Day
  add([year, 2, nthWeekday(year, 2, 1, 3)]); // Washington's Birthday
  const [easterMonth, easterDay] = easter(year);
  add(addDays(year, easterMonth, easterDay, -2)); // Good Friday
  add([year, 5, nthWeekday(year, 5, 1, -1)]); // Memorial Day
  if (year >= 2022) add(observed(year, 6, 19)); // Juneteenth
  add(observed(year, 7, 4)); // Independence Day
  add([year, 9, nthWeekday(year, 9, 1, 1)]); // Labor Day
  add([year, 11, nthWeekday(year, 11, 4, 4)]); // Thanksgiving
  add(observed(year, 12, 25)); // Christmas
  holidayCache.set(year, days);
  return days;
}

/** Regular session of a New York calendar date, or null when the market is closed. */
export function usTradingDay(year: number, month: number, day: number): UsTradingDay | null {
  const dow = weekday(year, month, day);
  if (dow === 0 || dow === 6) return null;
  if (holidays(year).has(key(year, month, day))) return null;
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  const earlyClose =
    (month === 11 && day === thanksgiving + 1) ||
    (month === 7 && day === 3 && dow <= 4) ||
    (month === 12 && day === 24 && dow <= 4);
  return { openMinutes: REGULAR_OPEN, closeMinutes: earlyClose ? EARLY_CLOSE : REGULAR_CLOSE };
}
