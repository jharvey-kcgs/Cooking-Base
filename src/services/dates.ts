// Small, timezone-safe date helpers for the meal plan.
// Dates are plain "YYYY-MM-DD" strings in the phone's local time.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const p2 = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

export function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseISODate(value);
  return toISODate(d) === value;
}

// Noon local time, so daylight saving changes never push a date to the next day.
export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function todayISO(now: Date = new Date()): string {
  return toISODate(now);
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parseISODate(toIso).getTime() - parseISODate(fromIso).getTime()) / 86_400_000);
}

export function weekdayIndex(iso: string): number {
  return parseISODate(iso).getDay(); // 0 = Sunday
}

// The given date if it is a Sunday, otherwise the next Sunday.
export function nextSunday(iso: string): string {
  const day = weekdayIndex(iso);
  return day === 0 ? iso : addDays(iso, 7 - day);
}

export function weekdayShort(iso: string): string {
  return DAYS[weekdayIndex(iso)];
}

export function formatShort(iso: string): string {
  const d = parseISODate(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// "Sun Nov 29"
export function formatDay(iso: string): string {
  return `${weekdayShort(iso)} ${formatShort(iso)}`;
}

// "Nov 29 – Dec 12", with years only when the range crosses into another year.
export function formatRange(startIso: string, endIso: string): string {
  const s = parseISODate(startIso);
  const e = parseISODate(endIso);
  if (s.getFullYear() === e.getFullYear()) return `${formatShort(startIso)} – ${formatShort(endIso)}`;
  return `${formatShort(startIso)}, ${s.getFullYear()} – ${formatShort(endIso)}, ${e.getFullYear()}`;
}

// "Nov 20", or "Nov 20, 2025" if it was a different year than `now`.
export function formatMadeDate(iso: string, now: Date = new Date()): string {
  const d = parseISODate(iso);
  return d.getFullYear() === now.getFullYear() ? formatShort(iso) : `${formatShort(iso)}, ${d.getFullYear()}`;
}

export function windowDates(startIso: string, length = 14): string[] {
  return Array.from({ length }, (_, i) => addDays(startIso, i));
}
