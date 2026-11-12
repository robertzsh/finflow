import { useState } from 'react';
import { Plus, Check, Pencil, Bell } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { useStore } from '@/store/useStore';
import { Page } from '@/components/PageTransition';
import { PageHeader, SectionCardHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { PlannedEventModal } from '@/components/PlannedEventModal';
import { useSchedule, usePayerName, type ScheduleFilter } from '@/hooks/useSchedule';
import { cx, formatMoney, parseAmount } from '@/lib/format';
import { eventSummary, nextOccurrence, plannedAmountBase, shortDate } from '@/lib/planned';
import type { ScheduleItem } from '@/lib/schedule';
import type { PlannedEvent } from '@/types';

const FILTERS: { value: ScheduleFilter; label: string }[] = [
  { value: 'all', label: 'Everything' }, { value: 'planned', label: 'Planned events' },
  { value: 'bills', label: 'Bills' }, { value: 'income', label: 'Income' },
];
const HORIZONS = [{ months: 3, label: 'Next 3 months' }, { months: 6, label: 'Next 6 months' }, { months: 12, label: 'Next 12 months' }, { months: 24, label: 'Next 2 years' }];
const KIND_LABEL: Record<ScheduleItem['kind'], string> = { planned: 'Planned', bill: 'Recurring bill', income: 'Standing income', transaction: 'Entered' };

export default function Schedule() {
  const { categories, plannedEvents, settings, logPlannedOccurrence, skipPlannedOccurrence } = useStore();
  const cur = settings.currency;
  const [horizon, setHorizon] = useState(6);
  const [filter, setFilter] = useState<ScheduleFilter>('all');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ event: PlannedEvent; occurrence?: string } | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const { months, attention, today } = useSchedule(horizon, filter);
  const payerName = usePayerName();
  // "Everything" keeps empty months (an empty next month is worth seeing); a filter shows only months with a match.
  const shownMonths = filter === 'all' ? months : months.filter((m) => m.items.length > 0);
  const nextMonthKey = months[1]?.key;
  const catOf = (id?: string) => categories.find((c) => c.id === id);
  // Re-read the event from the store so the modal shows edits made while it is open.
  const editingEvent = editing ? plannedEvents.find((e) => e.id === editing.event.id) ?? null : null;

  return (
    <Page>
      <PageHeader title="Schedule" subtitle="Everything that is coming up: planned events, recurring bills and standing income"
        action={<Button onClick={() => setAdding(true)}><Plus size={16} /> Plan event</Button>} />

      {attention.length > 0 && (
        <Card className="p-5 mb-4 border-amber-400/30">
          <SectionCardHeader title="Ready to log" hint="These planned events have come due. Confirm what you paid, or skip." />
          <div className="space-y-2">
            {attention.map(({ event, date }) => {
              const k = `${event.id}|${date}`;
              const c = catOf(event.categoryId);
              const val = amounts[k] ?? String(event.amount ?? '');
              const parsed = parseAmount(val);
              return (
                <div key={k} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] border border-white/10 px-3 py-2.5">
                  <span className="flex-1 min-w-[8rem] truncate text-sm">
                    {c?.emoji ? `${c.emoji} ` : ''}{event.title}
                    <span className="block text-[11px] text-white/40">{shortDate(date)}{event.currency ? ` · in ${event.currency}` : ''}</span>
                  </span>
                  <div className="w-28">
                    <Input aria-label={`Amount for ${event.title}`} type="text" inputMode="decimal" value={val} placeholder="0,00"
                      onChange={(e) => setAmounts((a) => ({ ...a, [k]: e.target.value }))} />
                  </div>
                  <Button className="!py-2" disabled={!(parsed > 0)} onClick={() => logPlannedOccurrence(event.id, date, parsed)}>Log it</Button>
                  <Button variant="ghost" className="!py-2" onClick={() => skipPlannedOccurrence(event.id, date)}>Skip</Button>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
              className={cx('rounded-lg border px-3 py-1.5 text-xs transition', filter === f.value ? 'border-brand bg-brand/20 text-white' : 'border-white/10 bg-white/5 text-white/60')}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="w-44">
          <Select aria-label="How far ahead" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
            {HORIZONS.map((h) => <option key={h.months} value={h.months}>{h.label}</option>)}
          </Select>
        </div>
      </div>

      <div className="space-y-4">
        {shownMonths.length === 0 && <p className="text-sm text-white/40">Nothing of this kind in the {HORIZONS.find((h) => h.months === horizon)?.label.toLowerCase()}.</p>}
        {shownMonths.map((m, mi) => (
          <Card key={m.key} className="p-4 sm:p-5" delay={Math.min(mi * 0.04, 0.3)}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
              <h3 className="section-title flex items-center gap-2">
                {format(parseISO(`${m.key}-01`), 'MMMM yyyy')}
                {m.key === nextMonthKey && <span className="rounded-full border border-brand bg-brand/20 px-2 py-0.5 text-[10px] font-sans font-semibold uppercase tracking-wider text-brand">Next month</span>}
              </h3>
              <div className="flex items-baseline gap-4 text-xs text-white/50">
                <span>{m.items.length} {m.items.length === 1 ? 'item' : 'items'}</span>
                {m.out > 0 && <span>Out <b className="text-expense font-semibold">{formatMoney(m.out, cur)}</b></span>}
                {m.in > 0 && <span>In <b className="text-income font-semibold">{formatMoney(m.in, cur)}</b></span>}
              </div>
            </div>
            {m.items.length === 0 ? (
              <p className="text-sm text-white/40">{m.key === months[0]?.key ? 'Nothing else scheduled this month.' : 'Nothing scheduled.'}</p>
            ) : (
              <div className="space-y-1.5">
                {m.items.map((it) => {
                  const c = catOf(it.categoryId);
                  const open = it.event ? () => setEditing({ event: it.event!, occurrence: it.date }) : undefined;
                  const who = payerName(it.payer);
                  return (
                    <div key={it.key} onClick={open} role={open ? 'button' : undefined} tabIndex={open ? 0 : undefined}
                      onKeyDown={(e) => { if (open && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } }}
                      className={cx('flex items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5', open && 'cursor-pointer hover:bg-white/[0.06] transition')}>
                      <div className="w-10 shrink-0 text-center leading-tight">
                        <div className="text-[10px] uppercase tracking-wider text-white/40">{format(parseISO(it.date), 'EEE')}</div>
                        <div className={cx('text-base font-bold', it.date === today && 'text-brand')}>{format(parseISO(it.date), 'd')}</div>
                      </div>
                      <CategoryIcon icon={c?.icon ?? (it.kind === 'planned' ? 'CalendarClock' : 'Circle')} color={c?.color ?? '#e0b15a'} size={16} emoji={c?.emoji} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate flex items-center gap-1.5">
                          <span className="truncate">{it.title || c?.name}</span>
                          {it.status === 'logged' && <span className="inline-flex items-center gap-0.5 text-[10px] text-income"><Check size={11} /> logged</span>}
                          {it.status === 'due' && <span className="text-[10px] text-amber-300">due</span>}
                          {it.event?.remindDays?.length ? <Bell size={11} className="shrink-0 text-white/30" aria-label="Reminder set" /> : null}
                        </div>
                        <div className="text-xs text-white/40 truncate">
                          {[KIND_LABEL[it.kind], it.time, who, it.event?.autoLog ? 'logs itself' : ''].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      {it.direction !== 'none' && (
                        <div className={cx('text-sm font-semibold whitespace-nowrap', it.direction === 'in' && 'text-income')}>
                          {it.direction === 'in' ? '+' : '−'}{formatMoney(it.amount, cur)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        ))}
      </div>

      <Card className="p-5 mt-4">
        <SectionCardHeader title="Planned events" hint="Everything you have planned, including what lies beyond the months shown above"
          action={<Button variant="ghost" onClick={() => setAdding(true)}><Plus size={15} /> Add</Button>} />
        {plannedEvents.length === 0 ? (
          <p className="text-sm text-white/40">Nothing planned yet. Add a loan installment, a dentist appointment, the car's ITP or a manicure and it shows up in the months above.</p>
        ) : (
          <div className="space-y-1.5">
            {plannedEvents.map((e) => {
              const c = catOf(e.categoryId);
              const next = nextOccurrence(e, today);
              const cost = plannedAmountBase(e, settings.fxRates);
              return (
                <button key={e.id} type="button" onClick={() => setEditing({ event: e })}
                  className="w-full flex items-center gap-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] px-3 py-2.5 text-left transition">
                  <CategoryIcon icon={c?.icon ?? 'CalendarClock'} color={c?.color ?? '#e0b15a'} size={16} emoji={c?.emoji} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{e.title}</div>
                    <div className="text-xs text-white/40 truncate">
                      {[eventSummary(e, today), next ? `next ${shortDate(next)}` : '', payerName(e.payer)].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {cost > 0 && <div className="text-sm font-semibold whitespace-nowrap">{formatMoney(cost, cur)}</div>}
                  <Pencil size={14} className="shrink-0 text-white/30" />
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <PlannedEventModal open={adding} onClose={() => setAdding(false)} />
      <PlannedEventModal open={!!editingEvent} onClose={() => setEditing(null)} existing={editingEvent} occurrence={editing?.occurrence} />
    </Page>
  );
}
