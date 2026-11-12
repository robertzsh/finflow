import type { CurrencyCode, FxRates, PlannedEvent, PlannedRepeat, PlannedRepeatUnit, Transaction } from '@/types';
import { toBase } from './finance';
import { parseAmount } from './format';
import { addDays, occurrenceAt, occurrencesBetween } from '../../supabase/functions/_shared/plannedOccurrences';

// The date math is shared with the send-reminders edge function, so both always
// agree on which day an event falls on.
export { addDays, daysBetween, occurrenceAt, occurrencesBetween, remindersDue } from '../../supabase/functions/_shared/plannedOccurrences';

export const SKIPPED = 'skipped';

/** Deterministic id for the transaction logged from one occurrence, so both members'
 *  devices converge on a single row (same idea as the standing-income `si-` ids). */
export const plannedTxId = (eventId: string, date: string) => `pe-${eventId}-${date}`;
export const isPlannedTxId = (id: string) => id.startsWith('pe-');

/** The event's expected cost in lei at the given rates (0 when it has no cost). */
export function plannedAmountBase(e: Pick<PlannedEvent, 'amount' | 'currency'>, rates?: FxRates): number {
  if (!e.amount || !(e.amount > 0)) return 0;
  return Math.round(toBase(e.amount, e.currency, rates) * 100) / 100;
}

export type OccurrenceStatus = 'upcoming' | 'due' | 'logged';
export interface PlannedOccurrence {
  event: PlannedEvent;
  date: string;
  amount: number;            // lei; 0 when the event has no cost
  status: OccurrenceStatus;  // 'due' = has a cost, its day has come, not logged yet
  txId?: string;
}

/** Every occurrence of every event within [from, to]. Skipped ones are left out. */
export function plannedOccurrences(events: PlannedEvent[], from: string, to: string, today: string, rates?: FxRates): PlannedOccurrence[] {
  const out: PlannedOccurrence[] = [];
  for (const event of events) {
    const amount = plannedAmountBase(event, rates);
    for (const date of occurrencesBetween(event, from, to)) {
      const mark = event.done?.[date];
      if (mark === SKIPPED) continue;
      const status: OccurrenceStatus = mark ? 'logged' : (amount > 0 && date <= today ? 'due' : 'upcoming');
      out.push({ event, date, amount, status, txId: mark || undefined });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export interface DueToLog { event: PlannedEvent; date: string; auto: boolean }

/** Occurrences with a cost whose day has come and that are neither logged nor skipped.
 *  Never reaches back before the day the event was created, so adding a loan that
 *  started years ago doesn't post its whole history. */
export function dueToLog(events: PlannedEvent[], today: string): DueToLog[] {
  const out: DueToLog[] = [];
  for (const event of events) {
    if (!(event.amount && event.amount > 0)) continue;
    const from = event.createdAt && event.createdAt > event.date ? event.createdAt.slice(0, 10) : event.date;
    for (const date of occurrencesBetween(event, from, today)) {
      if (!event.done?.[date]) out.push({ event, date, auto: !!event.autoLog });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The expense for one occurrence. `amount` (in the event's own currency) overrides
 *  the expected cost; `rate` is lei per unit of that currency on the occurrence date. */
export function occurrenceToTransaction(event: PlannedEvent, date: string, opts: {
  amount?: number; rate: number; base: CurrencyCode; fallbackPayer?: string; now: string;
}): Transaction {
  const typed = opts.amount ?? event.amount ?? 0;
  const foreign = !!event.currency && event.currency !== opts.base;
  return {
    id: plannedTxId(event.id, date),
    type: 'expense',
    amount: foreign ? Math.round(typed * opts.rate * 100) / 100 : typed,
    categoryId: event.categoryId ?? 'misc',
    merchant: event.title,
    method: event.autoLog ? 'Direct Debit' : 'Card',
    date,
    notes: '',
    recurring: false, // planned events project themselves; the recurring engine must not pick this up
    auto: true,
    ...(foreign ? { origCurrency: event.currency, origAmount: typed } : {}),
    createdAt: opts.now,
    createdBy: event.payer ?? opts.fallbackPayer,
  };
}

/** First occurrence on/after `today` that hasn't been skipped, if any. */
export function nextOccurrence(event: PlannedEvent, today: string): string | null {
  for (let k = 0; k < 5000; k++) {
    const d = occurrenceAt(event, k);
    if (event.until && d > event.until) return null;
    if (d >= today && event.done?.[d] !== SKIPPED) return d;
    if (!event.repeat) return null;
  }
  return null;
}

/** How many occurrences are still to come from `today` on; null when it never ends. */
export function remainingOccurrences(event: PlannedEvent, today: string): number | null {
  if (!event.repeat) return event.date >= today ? 1 : 0;
  if (!event.until) return null;
  return occurrencesBetween(event, today, event.until).length;
}

const UNIT_ADVERB: Record<PlannedRepeatUnit, string> = { week: 'Weekly', month: 'Monthly', year: 'Yearly' };
export function repeatLabel(repeat?: PlannedRepeat): string {
  if (!repeat) return 'Once';
  return repeat.every <= 1 ? UNIT_ADVERB[repeat.unit] : `Every ${repeat.every} ${repeat.unit}s`;
}

export const REMIND_OPTIONS: { days: number; label: string }[] = [
  { days: 0, label: 'On the day' },
  { days: 1, label: '1 day before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '1 week before' },
  { days: 30, label: '1 month before' },
];

// ---------------------------------------------------------------------------
// Form draft: the editable shape behind the "Plan an event" form in both skins.
// ---------------------------------------------------------------------------
export type EndsMode = 'never' | 'on' | 'after';
export interface EventDraft {
  title: string;
  date: string;
  time: string;
  categoryId: string;
  amount: string;
  currency: CurrencyCode;
  payer: string;            // '' = the whole household
  repeats: boolean;
  every: string;
  unit: PlannedRepeatUnit;
  ends: EndsMode;
  until: string;
  count: string;            // "after N times", counted from the first date
  autoLog: boolean;
  remindDays: number[];
  notes: string;
}

export function draftFromEvent(e: PlannedEvent | undefined, defaults: { date: string; currency: CurrencyCode }): EventDraft {
  return {
    title: e?.title ?? '',
    date: e?.date ?? defaults.date,
    time: e?.time ?? '',
    categoryId: e?.categoryId ?? '',
    amount: e?.amount ? String(e.amount) : '',
    currency: e?.currency ?? defaults.currency,
    payer: e?.payer ?? '',
    repeats: !!e?.repeat,
    every: String(e?.repeat?.every ?? 1),
    unit: e?.repeat?.unit ?? 'month',
    ends: e?.until ? 'on' : 'never',
    until: e?.until ?? '',
    count: '12',
    autoLog: !!e?.autoLog,
    remindDays: e ? (e.remindDays ?? []) : [1],
    notes: e?.notes ?? '',
  };
}

export interface EventPreset { id: string; emoji: string; label: string; titleHint: string; patch: Partial<EventDraft> }
/** One-tap starting points for the kinds of event the household plans most. */
export const EVENT_PRESETS: EventPreset[] = [
  { id: 'loan', emoji: '🏦', label: 'Loan installment', titleHint: 'Loan installment',
    patch: { repeats: true, every: '1', unit: 'month', ends: 'after', autoLog: true, remindDays: [3], time: '' } },
  { id: 'appointment', emoji: '🦷', label: 'Appointment', titleHint: 'Dentist',
    patch: { repeats: false, autoLog: false, remindDays: [1, 0], categoryId: 'healthcare' } },
  { id: 'car', emoji: '🚗', label: 'Car', titleHint: 'ITP / RCA / service',
    patch: { repeats: true, every: '1', unit: 'year', ends: 'never', autoLog: false, remindDays: [30, 7], time: '' } },
  { id: 'beauty', emoji: '💅', label: 'Manicure', titleHint: 'Manicure',
    patch: { repeats: true, every: '4', unit: 'week', ends: 'never', autoLog: false, remindDays: [1], categoryId: 'manipedi' } },
];

export type PlannedEventInput = Omit<PlannedEvent, 'id' | 'createdAt' | 'createdBy' | 'done'>;

/** Validate a draft and turn it into the fields of a planned event. */
export function draftToEvent(d: EventDraft, base: CurrencyCode): { ok: true; event: PlannedEventInput } | { ok: false; error: string } {
  const title = d.title.trim();
  if (!title) return { ok: false, error: 'Give the event a name.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return { ok: false, error: 'Pick a date.' };
  const amount = d.amount.trim() ? parseAmount(d.amount) : 0;
  if (d.amount.trim() && !(amount > 0)) return { ok: false, error: 'The cost must be a number above zero.' };

  let repeat: PlannedRepeat | undefined;
  let until: string | undefined;
  if (d.repeats) {
    const every = Math.floor(Number(d.every));
    if (!(every >= 1)) return { ok: false, error: 'Repeat every 1 or more.' };
    repeat = { every, unit: d.unit };
    if (d.ends === 'on') {
      if (!d.until || d.until < d.date) return { ok: false, error: 'The end date must be on or after the first date.' };
      until = d.until;
    } else if (d.ends === 'after') {
      const count = Math.floor(Number(d.count));
      if (!(count >= 1)) return { ok: false, error: 'Enter how many times it happens.' };
      until = occurrenceAt({ date: d.date, repeat }, count - 1);
    }
  }
  return {
    ok: true,
    event: {
      title,
      date: d.date,
      time: d.time || undefined,
      categoryId: d.categoryId || undefined,
      amount: amount > 0 ? amount : undefined,
      currency: amount > 0 && d.currency !== base ? d.currency : undefined,
      payer: d.payer || undefined,
      repeat,
      until,
      autoLog: amount > 0 && d.autoLog ? true : undefined,
      remindDays: [...new Set(d.remindDays)].sort((a, b) => a - b),
      notes: d.notes.trim() || undefined,
    },
  };
}

/** Last day of the schedule window: the end of the month `months` months after `today`'s. */
export function horizonEnd(today: string, months: number): string {
  const firstOfNext = occurrenceAt({ date: `${today.slice(0, 7)}-01`, repeat: { every: 1, unit: 'month' } }, months + 1);
  return addDays(firstOfNext, -1);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "10 May 2028" from a yyyy-mm-dd key, without going through a timezone. */
export function shortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** One line describing an event's rhythm: "Monthly · 14 left · ends 10 May 2028". */
export function eventSummary(event: PlannedEvent, today: string): string {
  const parts = [repeatLabel(event.repeat)];
  const left = remainingOccurrences(event, today);
  if (event.repeat && left !== null) parts.push(left > 0 ? `${left} left` : 'finished');
  if (event.repeat && event.until && left) parts.push(`ends ${shortDate(event.until)}`);
  if (!event.repeat && left === 0) parts.push('past');
  return parts.join(' · ');
}
