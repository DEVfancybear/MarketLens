

/** UTC month key, e.g. "2026-06". */
export function monthKey(timeSec: number): string {
  return new Date(timeSec * 1000).toISOString().slice(0, 7);
}

/** Human date+time, "Jun 24, 13:45", in `timeZone` (UTC by default). */
export function fmtDateTime(timeSec: number, timeZone = 'UTC'): string {
  const d = new Date(timeSec * 1000);
  const options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  };
  try {
    return d.toLocaleString('en-US', { ...options, timeZone });
  } catch {
    return d.toLocaleString('en-US', { ...options, timeZone: 'UTC' });
  }
}

const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

/** Wall-clock time of `ms` in `timeZone`, written as if it were UTC (ms). */
function wallClockMs(ms: number, timeZone: string): number | null {
  let formatter = wallClockFormatters.get(timeZone);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return null;
    }
    wallClockFormatters.set(timeZone, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/** "YYYY-MM-DD HH:mm" of `timeSec` in `timeZone` (UTC by default). */
export function formatDateInput(timeSec: number, timeZone = 'UTC'): string {
  const wall = wallClockMs(timeSec * 1000, timeZone) ?? timeSec * 1000;
  return new Date(wall).toISOString().slice(0, 16).replace('T', ' ');
}

/**
 * Convert "YYYY-MM-DD" (+ optional "HH:mm") to UTC seconds. The text is a wall
 * clock in `timeZone` (UTC by default), the zone the chart's time axis shows.
 */
export function parseDateInput(value: string, timeZone = 'UTC'): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes("T")
    ? trimmed
    : trimmed.includes(" ")
      ? trimmed.replace(" ", "T")
      : `${trimmed}T00:00:00`;
  const explicitZone = /(Z|[+-]\d{2}:?\d{2})$/.test(normalized);
  const ms = Date.parse(explicitZone ? normalized : `${normalized}Z`);
  if (Number.isNaN(ms)) return null;
  if (explicitZone || timeZone === 'UTC') return Math.floor(ms / 1000);
  // `ms` is the wall clock as if it were UTC; subtract the zone's offset at
  // that instant (twice, so a wall time next to a DST change settles).
  let utc = ms;
  for (let pass = 0; pass < 2; pass += 1) {
    const wall = wallClockMs(utc, timeZone);
    if (wall == null) return Math.floor(ms / 1000);
    utc = ms - (wall - utc);
  }
  return Math.floor(utc / 1000);
}
