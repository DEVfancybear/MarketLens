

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

/** Convert "YYYY-MM-DD" (+ optional "HH:mm") to UTC seconds. */
export function parseDateInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes("T")
    ? trimmed
    : trimmed.includes(" ")
      ? trimmed.replace(" ", "T")
      : `${trimmed}T00:00:00`;
  const ms = Date.parse(
    normalized.endsWith("Z") ? normalized : `${normalized}Z`,
  );
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}
