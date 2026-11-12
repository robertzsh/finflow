import { parseISO } from 'date-fns';
import type { Category, FxRates, PlannedEvent, Transaction } from '@/types';
import { liveAmount } from './finance';
import { upcomingOccurrences } from './recurring';
import { daysBetween, occurrenceAt, plannedOccurrences, type OccurrenceStatus } from './planned';

export type ScheduleKind = 'planned' | 'bill' | 'income' | 'transaction';

/** One dated line of the schedule, whatever it came from. */
export interface ScheduleItem {
  key: string;
  date: string;
  kind: ScheduleKind;
  title: string;
  categoryId?: string;
  direction: 'out' | 'in' | 'none';   // 'none' = a planned event with no cost
  amount: number;                      // lei, always positive
  payer?: string;
  time?: string;
  event?: PlannedEvent;                // set for kind 'planned'
  status?: OccurrenceStatus;           // set for kind 'planned'
  transaction?: Transaction;           // set for kind 'transaction'
}

export interface StandingIncome { owner?: string; salary: number; vouchers: number }

export interface ScheduleInput {
  plannedEvents: PlannedEvent[];
  transactions: Transaction[];
  categories: Category[];
  incomes: StandingIncome[];
  from: string;        // usually today
  to: string;
  rates?: FxRates;
}

/** Everything dated within [from, to]: planned events, projected recurring bills,
 *  future standing income and transactions already entered with a future date. */
export function buildSchedule({ plannedEvents, transactions, categories, incomes, from, to, rates }: ScheduleInput): ScheduleItem[] {
  const items: ScheduleItem[] = [];

  for (const o of plannedOccurrences(plannedEvents, from, to, from, rates)) {
    items.push({
      key: `pe|${o.event.id}|${o.date}`, date: o.date, kind: 'planned', title: o.event.title,
      categoryId: o.event.categoryId, direction: o.amount > 0 ? 'out' : 'none', amount: o.amount,
      payer: o.event.payer, time: o.event.time, event: o.event, status: o.status,
    });
  }

  // Transactions the household already entered for a day after `from`.
  const entered = new Set<string>();
  for (const t of transactions) {
    if (t.date <= from || t.date > to) continue;
    entered.add(`${t.date}|${t.merchant}|${t.categoryId}`);
    items.push({
      key: `tx|${t.id}`, date: t.date, kind: 'transaction', title: t.merchant, categoryId: t.categoryId,
      direction: t.type === 'income' ? 'in' : 'out', amount: liveAmount(t, rates), payer: t.createdBy, transaction: t,
    });
  }

  const horizonDays = Math.max(0, daysBetween(from, to));
  for (const u of upcomingOccurrences(transactions, horizonDays, parseISO(from), categories)) {
    if (u.date > to || entered.has(`${u.date}|${u.base.merchant}|${u.base.categoryId}`)) continue;
    items.push({
      key: `bill|${u.base.id}|${u.date}`, date: u.date, kind: 'bill', title: u.base.merchant, categoryId: u.base.categoryId,
      direction: 'out', amount: liveAmount(u.base, rates), payer: u.base.createdBy,
    });
  }

  // Standing income lands on the 1st of each month; this month's is already a transaction.
  const firstOfMonth = `${from.slice(0, 7)}-01`;
  for (let k = 1; k < 600; k++) {
    const date = occurrenceAt({ date: firstOfMonth, repeat: { every: 1, unit: 'month' } }, k);
    if (date > to) break;
    for (const inc of incomes) {
      const owner = inc.owner ?? 'local';
      if (inc.salary > 0) items.push({ key: `si|salary|${owner}|${date}`, date, kind: 'income', title: 'Salary', categoryId: 'salary', direction: 'in', amount: inc.salary, payer: inc.owner });
      if (inc.vouchers > 0) items.push({ key: `si|vouchers|${owner}|${date}`, date, kind: 'income', title: 'Bonuri', categoryId: 'vouchers', direction: 'in', amount: inc.vouchers, payer: inc.owner });
    }
  }

  return items.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1)
    : (a.time ?? '99') !== (b.time ?? '99') ? ((a.time ?? '99') < (b.time ?? '99') ? -1 : 1)
    : a.title.localeCompare(b.title));
}

export interface ScheduleMonth {
  key: string;            // yyyy-MM
  items: ScheduleItem[];
  out: number;
  in: number;
}

/** Group items by month, keeping every month of the window (an empty month still shows). */
export function groupByMonth(items: ScheduleItem[], from: string, to: string): ScheduleMonth[] {
  const months: ScheduleMonth[] = [];
  const byKey = new Map<string, ScheduleMonth>();
  const first = `${from.slice(0, 7)}-01`;
  for (let k = 0; k < 600; k++) {
    const key = occurrenceAt({ date: first, repeat: { every: 1, unit: 'month' } }, k).slice(0, 7);
    if (key > to.slice(0, 7)) break;
    const m: ScheduleMonth = { key, items: [], out: 0, in: 0 };
    months.push(m); byKey.set(key, m);
  }
  for (const it of items) {
    const m = byKey.get(it.date.slice(0, 7));
    if (!m) continue;
    m.items.push(it);
    if (it.direction === 'out') m.out += it.amount;
    else if (it.direction === 'in') m.in += it.amount;
  }
  for (const m of months) { m.out = Math.round(m.out * 100) / 100; m.in = Math.round(m.in * 100) / 100; }
  return months;
}
