/**
 * Date helpers. Rarebird uses UTC days so that every player in the world gets
 * the same puzzle at the same moment. A new puzzle starts at 00:00 UTC.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Returns the UTC date key, e.g. "2026-12-22". */
export function utcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Adds (or subtracts) whole days to a "YYYY-MM-DD" key. */
export function addDays(dateKey: string, delta: number): string {
  const base = Date.parse(`${dateKey}T00:00:00Z`);
  return utcDateKey(new Date(base + delta * DAY_MS));
}

/** "Tuesday, 22 December 2026" in UTC. */
export function formatLongDate(dateKey: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${dateKey}T00:00:00Z`));
}

/** "22 Dec 2026" in UTC. */
export function formatShortDate(dateKey: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${dateKey}T00:00:00Z`));
}

/** "22 Dec" in UTC, for compact chips. */
export function formatDayMonth(dateKey: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${dateKey}T00:00:00Z`));
}

/** Weekday initial in UTC, e.g. "T". */
export function weekdayInitial(dateKey: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' })
    .format(new Date(`${dateKey}T00:00:00Z`))
    .slice(0, 1);
}

/** Milliseconds until the next UTC midnight. */
export function msUntilNextUtcMidnight(now: Date = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(0, next - now.getTime());
}

/** "07:12:44" */
export function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}
