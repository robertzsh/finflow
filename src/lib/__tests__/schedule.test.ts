import { describe, it, expect } from 'vitest';
import type { PlannedEvent, Transaction } from '@/types';
import { buildSchedule, groupByMonth } from '@/lib/schedule';
import { dueOccurrences, upcomingOccurrences } from '@/lib/recurring';
import { plannedTxId } from '@/lib/planned';

const tx = (p: Partial<Transaction>): Transaction => ({
  id: 't1', type: 'expense', amount: 100, categoryId: 'rent', merchant: 'Rent', method: 'Card',
  date: '2026-11-05', recurring: false, createdAt: '', ...p,
});
const loan: PlannedEvent = { id: 'loan', title: 'Loan', date: '2026-01-10', amount: 1850, repeat: { every: 1, unit: 'month' }, until: '2027-01-10', autoLog: true, createdAt: '2026-11-01' };
const dentist: PlannedEvent = { id: 'dent', title: 'Dentist', date: '2026-12-04', time: '14:30', createdAt: '2026-11-01' };

describe('buildSchedule', () => {
  const input = {
    plannedEvents: [loan, dentist],
    transactions: [tx({ id: 'rent-nov', recurring: true, frequency: 'monthly' }), tx({ id: 'future', merchant: 'Concert', categoryId: 'entertainment', date: '2026-12-20', amount: 300 })],
    categories: [],
    incomes: [{ owner: 'u1', salary: 9000, vouchers: 600 }],
    from: '2026-11-12', to: '2026-12-31',
  };
  const items = buildSchedule(input);

  it('merges planned events, recurring bills, standing income and future transactions in date order', () => {
    expect(items.map((i) => [i.date, i.kind, i.title])).toEqual([
      ['2026-12-01', 'income', 'Bonuri'],
      ['2026-12-01', 'income', 'Salary'],
      ['2026-12-04', 'planned', 'Dentist'],
      ['2026-12-05', 'bill', 'Rent'],
      ['2026-12-10', 'planned', 'Loan'],
      ['2026-12-20', 'transaction', 'Concert'],
    ]);
  });

  it('gives an event without a cost no direction', () => {
    expect(items.find((i) => i.title === 'Dentist')).toMatchObject({ direction: 'none', amount: 0, time: '14:30' });
  });

  it('totals each month and keeps empty months in the window', () => {
    const months = groupByMonth(items, '2026-11-12', '2026-12-31');
    expect(months.map((m) => [m.key, m.items.length, m.out, m.in])).toEqual([
      ['2026-11', 0, 0, 0],
      ['2026-12', 6, 100 + 1850 + 300, 9600],
    ]);
  });

  it('stops a loan after its last installment', () => {
    const far = buildSchedule({ ...input, to: '2027-06-30' }).filter((i) => i.title === 'Loan').map((i) => i.date);
    expect(far).toEqual(['2026-12-10', '2027-01-10']);
  });
});

describe('recurring engine vs planned events', () => {
  // A category flagged "recurring" makes every transaction in it a bill template…
  const categories = [{ id: 'mortgage', name: 'Mortgage', kind: 'expense' as const, icon: 'Home', color: '#000', recurring: true }];
  const logged = tx({ id: plannedTxId('loan', '2026-11-10'), merchant: 'Loan', categoryId: 'mortgage', date: '2026-11-10', amount: 1850, auto: true });

  it('…except one logged from a planned event, which projects itself', () => {
    expect(upcomingOccurrences([logged], 90, new Date(2026, 10, 12), categories)).toEqual([]);
    expect(dueOccurrences([logged], new Date(2027, 0, 15), [], categories)).toEqual([]);
  });
});
