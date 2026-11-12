// Date math for planned events: which days an event falls on, and which reminders
// are due on a given day.
//
// Shared by the app (re-exported from src/lib/planned.ts, unit-tested there) and by
// the send-reminders edge function. Keep it dependency-free: no imports, and dates
// are plain yyyy-mm-dd strings so nothing here depends on a timezone.

export interface Repeat { every: number; unit: 'week' | 'month' | 'year' }

export interface OccurrenceSource {
  date: string;                     // first occurrence
  repeat?: Repeat | null;
  until?: string | null;            // last day an occurrence may fall on (inclusive)
}

export interface ReminderSource extends OccurrenceSource {
  remindDays?: number[] | null;                 // days before an occurrence to remind
  done?: Record<string, string> | null;         // occurrence date → transaction id | 'skipped'
}

export interface ReminderDue { occurrence: string; daysBefore: number }

const MAX_OCCURRENCES = 5000;
const pad = (n: number) => String(n).padStart(2, '0');
const key = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (s: string) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12

export function addDays(date: string, n: number): string {
  const { y, m, d } = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return key(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
  const pa = parts(a), pb = parts(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

function addMonths(date: string, n: number): string {
  const { y, m, d } = parts(date);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12), nm = (idx % 12) + 1;
  return key(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** The k-th occurrence (k = 0 is the event's own date). Always counted from the first
 *  date, so an event on the 31st returns to the 31st after a shorter month. */
export function occurrenceAt(src: OccurrenceSource, k: number): string {
  const r = src.repeat;
  if (!r || k === 0) return src.date;
  const step = Math.max(1, Math.floor(r.every || 1)) * k;
  if (r.unit === 'week') return addDays(src.date, 7 * step);
  return addMonths(src.date, r.unit === 'year' ? 12 * step : step);
}

/** Occurrence dates within [from, to] (both inclusive), oldest first. */
export function occurrencesBetween(src: OccurrenceSource, from: string, to: string): string[] {
  const last = src.until && src.until < to ? src.until : to;
  if (!src.repeat) return src.date >= from && src.date <= last ? [src.date] : [];
  const out: string[] = [];
  for (let k = 0; k < MAX_OCCURRENCES; k++) {
    const d = occurrenceAt(src, k);
    if (d > last) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/** Reminders that fall on `today`: one for each occurrence exactly N days away, for
 *  every N in `remindDays`. Occurrences already logged or skipped are left out. */
export function remindersDue(src: ReminderSource, today: string): ReminderDue[] {
  const out: ReminderDue[] = [];
  for (const n of new Set(src.remindDays ?? [])) {
    if (!(n >= 0)) continue;
    const target = addDays(today, n);
    if (src.done?.[target]) continue;
    if (occurrencesBetween(src, target, target).length) out.push({ occurrence: target, daysBefore: n });
  }
  return out.sort((a, b) => a.daysBefore - b.daysBefore);
}
