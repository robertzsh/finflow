import { useMemo } from 'react';
import { useStore } from '@/store/useStore';
import { useToday } from '@/hooks/useToday';
import { localDateKey } from '@/lib/format';
import { buildSchedule, groupByMonth, type ScheduleKind, type StandingIncome } from '@/lib/schedule';
import { dueToLog, horizonEnd } from '@/lib/planned';

export type ScheduleFilter = 'all' | 'planned' | 'bills' | 'income';
const KINDS: Record<ScheduleFilter, ScheduleKind[] | null> = {
  all: null, planned: ['planned'], bills: ['bill', 'transaction'], income: ['income'],
};

/** The schedule for the next `months` months, shared by both skins' Schedule pages. */
export function useSchedule(months: number, filter: ScheduleFilter = 'all') {
  const plannedEvents = useStore((s) => s.plannedEvents);
  const transactions = useStore((s) => s.transactions);
  const categories = useStore((s) => s.categories);
  const members = useStore((s) => s.members);
  const settings = useStore((s) => s.settings);
  const cloudOn = useStore((s) => s.cloud && s.authed);
  const today = localDateKey(useToday());

  const incomes: StandingIncome[] = useMemo(
    () => (cloudOn
      ? members.map((m) => ({ owner: m.id, salary: m.salary, vouchers: m.vouchers }))
      : [{ salary: settings.salary, vouchers: settings.vouchers }]),
    [cloudOn, members, settings.salary, settings.vouchers],
  );

  return useMemo(() => {
    const to = horizonEnd(today, months);
    const all = buildSchedule({ plannedEvents, transactions, categories, incomes, from: today, to, rates: settings.fxRates });
    const kinds = KINDS[filter];
    const shown = kinds ? all.filter((i) => kinds.includes(i.kind)) : all;
    return {
      today,
      to,
      months: groupByMonth(shown, today, to),
      /** Costed occurrences whose day has come and that still need a "Log it" or "Skip". */
      attention: dueToLog(plannedEvents, today).filter((d) => !d.auto),
    };
  }, [plannedEvents, transactions, categories, incomes, settings.fxRates, today, months, filter]);
}

/** Display name for a payer id: a member's name, "Both" for Split, '' outside a household. */
export function usePayerName(): (id?: string) => string {
  const members = useStore((s) => s.members);
  const household = useStore((s) => s.cloud && s.authed && s.members.length > 1);
  return (id) => {
    if (!household || !id) return '';
    return id === 'all' ? 'Both' : (members.find((m) => m.id === id)?.name ?? '');
  };
}
