import { describe, it, expect } from 'vitest';
import type { PlannedEvent } from '@/types';
import {
  occurrencesBetween, occurrenceAt, remindersDue, plannedOccurrences, dueToLog, occurrenceToTransaction,
  nextOccurrence, remainingOccurrences, repeatLabel, draftFromEvent, draftToEvent, horizonEnd, plannedTxId, SKIPPED,
} from '@/lib/planned';

const ev = (p: Partial<PlannedEvent>): PlannedEvent => ({ id: 'e1', title: 'Event', date: '2026-11-10', createdAt: '2026-11-01', ...p });

describe('occurrencesBetween', () => {
  it('returns a one-off event only inside the window', () => {
    expect(occurrencesBetween({ date: '2026-12-04' }, '2026-12-01', '2026-12-31')).toEqual(['2026-12-04']);
    expect(occurrencesBetween({ date: '2026-12-04' }, '2026-12-05', '2026-12-31')).toEqual([]);
  });

  it('repeats every 4 weeks', () => {
    expect(occurrencesBetween({ date: '2026-11-03', repeat: { every: 4, unit: 'week' } }, '2026-11-01', '2026-12-31'))
      .toEqual(['2026-11-03', '2026-12-01', '2026-12-29']);
  });

  it('returns to the 31st after a shorter month instead of drifting', () => {
    const src = { date: '2027-01-31', repeat: { every: 1, unit: 'month' as const } };
    expect(occurrencesBetween(src, '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('includes the last installment on the until date and stops after it', () => {
    const loan = { date: '2026-10-15', repeat: { every: 1, unit: 'month' as const }, until: '2027-01-15' };
    expect(occurrencesBetween(loan, '2026-11-01', '2028-01-01')).toEqual(['2026-11-15', '2026-12-15', '2027-01-15']);
  });

  it('handles a yearly event across a leap day', () => {
    expect(occurrenceAt({ date: '2028-02-29', repeat: { every: 1, unit: 'year' } }, 1)).toBe('2029-02-28');
    expect(occurrenceAt({ date: '2028-02-29', repeat: { every: 2, unit: 'year' } }, 2)).toBe('2032-02-29');
  });
});

describe('remindersDue', () => {
  const dentist = { date: '2026-12-04', remindDays: [0, 1, 7] };

  it('fires exactly N days before the occurrence', () => {
    expect(remindersDue(dentist, '2026-11-27')).toEqual([{ occurrence: '2026-12-04', daysBefore: 7 }]);
    expect(remindersDue(dentist, '2026-12-03')).toEqual([{ occurrence: '2026-12-04', daysBefore: 1 }]);
    expect(remindersDue(dentist, '2026-12-04')).toEqual([{ occurrence: '2026-12-04', daysBefore: 0 }]);
    expect(remindersDue(dentist, '2026-12-02')).toEqual([]);
  });

  it('follows each occurrence of a repeating event', () => {
    const loan = { date: '2026-01-10', repeat: { every: 1, unit: 'month' as const }, remindDays: [3] };
    expect(remindersDue(loan, '2026-12-07')).toEqual([{ occurrence: '2026-12-10', daysBefore: 3 }]);
  });

  it('stays quiet for a skipped or already logged occurrence, and with no reminders set', () => {
    expect(remindersDue({ ...dentist, done: { '2026-12-04': SKIPPED } }, '2026-12-03')).toEqual([]);
    expect(remindersDue({ date: '2026-12-04' }, '2026-12-04')).toEqual([]);
  });
});

describe('plannedOccurrences', () => {
  it('converts a foreign cost to lei and marks due / logged / skipped', () => {
    const loan = ev({ date: '2026-10-10', amount: 100, currency: 'EUR', repeat: { every: 1, unit: 'month' }, done: { '2026-10-10': 'pe-e1-2026-10-10', '2026-12-10': SKIPPED } });
    const got = plannedOccurrences([loan], '2026-10-01', '2027-01-31', '2026-11-12', { RON: 1, EUR: 5, USD: 4.6, GBP: 5.9 });
    expect(got.map((o) => [o.date, o.status, o.amount])).toEqual([
      ['2026-10-10', 'logged', 500],
      ['2026-11-10', 'due', 500],
      ['2027-01-10', 'upcoming', 500],
    ]);
  });

  it('never marks an event without a cost as due', () => {
    const got = plannedOccurrences([ev({ date: '2026-11-01' })], '2026-11-01', '2026-11-30', '2026-11-12');
    expect(got[0].status).toBe('upcoming');
    expect(got[0].amount).toBe(0);
  });
});

describe('dueToLog', () => {
  it('does not reach back before the day the event was created', () => {
    const loan = ev({ date: '2024-03-10', amount: 1850, repeat: { every: 1, unit: 'month' }, autoLog: true, createdAt: '2026-11-01' });
    expect(dueToLog([loan], '2026-12-12').map((d) => d.date)).toEqual(['2026-11-10', '2026-12-10']);
  });

  it('leaves out logged and skipped occurrences and events without a cost', () => {
    const loan = ev({ amount: 500, repeat: { every: 1, unit: 'month' }, autoLog: true, done: { '2026-11-10': 'pe-e1-2026-11-10' } });
    expect(dueToLog([loan, ev({ id: 'e2' })], '2026-11-12')).toEqual([]);
  });

  it('flags whether the event logs by itself', () => {
    const got = dueToLog([ev({ amount: 350 }), ev({ id: 'e2', amount: 500, autoLog: true })], '2026-11-12');
    expect(got.map((d) => [d.event.id, d.auto])).toEqual([['e1', false], ['e2', true]]);
  });
});

describe('occurrenceToTransaction', () => {
  it('builds an idempotent, non-recurring expense for the payer', () => {
    const tx = occurrenceToTransaction(ev({ amount: 1850, autoLog: true, payer: 'all', categoryId: 'mortgage' }), '2026-12-10', { rate: 1, base: 'RON', now: 'now' });
    expect(tx).toMatchObject({ id: plannedTxId('e1', '2026-12-10'), type: 'expense', amount: 1850, categoryId: 'mortgage', merchant: 'Event', date: '2026-12-10', recurring: false, auto: true, createdBy: 'all' });
    expect(tx.origCurrency).toBeUndefined();
  });

  it('keeps the original currency and converts at the given rate', () => {
    const tx = occurrenceToTransaction(ev({ amount: 100, currency: 'EUR' }), '2026-12-10', { rate: 5.1, base: 'RON', fallbackPayer: 'u1', now: 'now' });
    expect(tx).toMatchObject({ amount: 510, origCurrency: 'EUR', origAmount: 100, createdBy: 'u1', categoryId: 'misc' });
  });

  it('uses a confirmed amount over the expected cost', () => {
    expect(occurrenceToTransaction(ev({ amount: 350 }), '2026-12-04', { amount: 420, rate: 1, base: 'RON', now: 'now' }).amount).toBe(420);
  });
});

describe('summaries', () => {
  it('finds the next occurrence, skipping a skipped one', () => {
    const mani = ev({ date: '2026-11-03', repeat: { every: 4, unit: 'week' }, done: { '2026-12-01': SKIPPED } });
    expect(nextOccurrence(mani, '2026-11-12')).toBe('2026-12-29');
    expect(nextOccurrence(ev({ date: '2026-11-01' }), '2026-11-12')).toBeNull();
  });

  it('counts the installments left', () => {
    const loan = ev({ date: '2026-01-10', repeat: { every: 1, unit: 'month' }, until: '2027-03-10' });
    expect(remainingOccurrences(loan, '2026-11-12')).toBe(4);
    expect(remainingOccurrences(ev({ repeat: { every: 1, unit: 'year' } }), '2026-11-12')).toBeNull();
  });

  it('labels the repeat', () => {
    expect(repeatLabel()).toBe('Once');
    expect(repeatLabel({ every: 1, unit: 'month' })).toBe('Monthly');
    expect(repeatLabel({ every: 4, unit: 'week' })).toBe('Every 4 weeks');
  });

  it('ends the window on the last day of the month N months ahead', () => {
    expect(horizonEnd('2026-11-12', 1)).toBe('2026-12-31');
    expect(horizonEnd('2026-11-12', 3)).toBe('2027-02-28');
  });
});

describe('event form draft', () => {
  const blank = () => draftFromEvent(undefined, { date: '2026-11-12', currency: 'RON' });

  it('turns "after N times" into the date of the last installment', () => {
    const r = draftToEvent({ ...blank(), title: ' Loan ', amount: '1.850,50', repeats: true, every: '1', unit: 'month', ends: 'after', count: '24', autoLog: true }, 'RON');
    expect(r.ok && r.event).toMatchObject({ title: 'Loan', amount: 1850.5, repeat: { every: 1, unit: 'month' }, until: '2028-10-12', autoLog: true, currency: undefined });
  });

  it('drops auto-logging when there is no cost', () => {
    const r = draftToEvent({ ...blank(), title: 'ITP', autoLog: true }, 'RON');
    expect(r.ok && r.event.autoLog).toBeUndefined();
    expect(r.ok && r.event.amount).toBeUndefined();
  });

  it('rejects a missing name and an end date before the start', () => {
    expect(draftToEvent(blank(), 'RON')).toMatchObject({ ok: false });
    expect(draftToEvent({ ...blank(), title: 'x', repeats: true, ends: 'on', until: '2026-01-01' }, 'RON')).toMatchObject({ ok: false });
  });

  it('round-trips an existing event', () => {
    const e = ev({ title: 'Dentist', time: '14:30', amount: 350, currency: 'EUR', payer: 'u2', remindDays: [0, 1], notes: 'bring x-ray' });
    const r = draftToEvent(draftFromEvent(e, { date: '2026-11-12', currency: 'RON' }), 'RON');
    expect(r.ok && r.event).toMatchObject({ title: 'Dentist', date: '2026-11-10', time: '14:30', amount: 350, currency: 'EUR', payer: 'u2', remindDays: [0, 1], notes: 'bring x-ray' });
  });
});
