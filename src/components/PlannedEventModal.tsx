import { useState } from 'react';
import { Trash2, Bell, Repeat } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label, Select, Textarea } from '@/components/ui/Field';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { cx, localDateKey } from '@/lib/format';
import { draftFromEvent, draftToEvent, EVENT_PRESETS, REMIND_OPTIONS, shortDate, type EventDraft } from '@/lib/planned';
import type { CurrencyCode, PlannedEvent, PlannedRepeatUnit } from '@/types';

const CURRENCIES: CurrencyCode[] = ['RON', 'EUR', 'USD', 'GBP'];
const chip = (on: boolean) => cx('rounded-lg border px-2.5 py-1.5 text-xs transition', on ? 'border-brand bg-brand/20 text-white' : 'border-white/10 bg-white/5 text-white/60');

/** Add or edit a planned event. `occurrence` is the date of the row it was opened
 *  from, which adds a "skip only this one" action. */
export function PlannedEventModal({ open, onClose, existing, occurrence }: { open: boolean; onClose: () => void; existing?: PlannedEvent | null; occurrence?: string }) {
  return (
    <Modal open={open} onClose={onClose} title={existing ? 'Edit planned event' : 'Plan an event'}>
      {open && <PlannedEventForm key={existing?.id ?? 'new'} existing={existing ?? undefined} occurrence={occurrence} onDone={onClose} />}
    </Modal>
  );
}

function PlannedEventForm({ existing, occurrence, onDone }: { existing?: PlannedEvent; occurrence?: string; onDone: () => void }) {
  const { settings, categories, members, cloud, authed, addPlannedEvent, updatePlannedEvent, deletePlannedEvent, skipPlannedOccurrence } = useStore();
  const household = cloud && authed && members.length > 1;
  const [d, setD] = useState<EventDraft>(() => {
    const draft = draftFromEvent(existing, { date: localDateKey(), currency: settings.currency });
    return household && !draft.payer ? { ...draft, payer: 'all' } : draft;
  });
  const [preset, setPreset] = useState('');
  const [error, setError] = useState('');
  const set = (patch: Partial<EventDraft>) => { setD((prev) => ({ ...prev, ...patch })); setError(''); };
  const hasCost = !!d.amount.trim();
  const titleHint = EVENT_PRESETS.find((p) => p.id === preset)?.titleHint ?? 'e.g. Dentist';
  const categoryOptions = [{ value: '', label: 'No category' }, ...categories.filter((c) => c.kind === 'expense').map((c) => ({ value: c.id, label: c.name, emoji: c.emoji }))];

  function save() {
    const r = draftToEvent(d, settings.currency);
    if (!r.ok) { setError(r.error); return; }
    if (existing) updatePlannedEvent(existing.id, r.event);
    else addPlannedEvent(r.event);
    onDone();
  }

  return (
    <div className="space-y-4">
      {!existing && (
        <div>
          <Label>Quick start</Label>
          <div className="flex flex-wrap gap-2">
            {EVENT_PRESETS.map((p) => (
              <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => { setPreset(p.id); set(p.patch); }} className={chip(preset === p.id)}>
                {p.emoji} {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div><Label htmlFor="pe-title">What is it?</Label><Input id="pe-title" value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder={titleHint} /></div>

      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="pe-date">{d.repeats ? 'First date' : 'Date'}</Label><Input id="pe-date" type="date" value={d.date} onChange={(e) => set({ date: e.target.value })} /></div>
        <div><Label htmlFor="pe-time">Time (optional)</Label><Input id="pe-time" type="time" value={d.time} onChange={(e) => set({ time: e.target.value })} /></div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2"><Label htmlFor="pe-amount">Expected cost (optional)</Label><Input id="pe-amount" type="text" inputMode="decimal" value={d.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="0,00" /></div>
        <div><Label htmlFor="pe-cur">Currency</Label><Select id="pe-cur" value={d.currency} onChange={(e) => set({ currency: e.target.value as CurrencyCode })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></div>
      </div>

      <div><Label>Category</Label>
        <SearchableSelect ariaLabel="Category" value={d.categoryId} options={categoryOptions} onChange={(v) => set({ categoryId: v })} placeholder="No category" />
      </div>

      {household && (
        <div>
          <Label>Who is it for?</Label>
          <div className="flex flex-wrap gap-2">
            {[{ id: 'all', name: 'Both' }, ...members].map((m) => (
              <button key={m.id} type="button" aria-pressed={d.payer === m.id} onClick={() => set({ payer: m.id })} className={chip(d.payer === m.id)}>{m.name}</button>
            ))}
          </div>
          <p className="text-[11px] text-white/40 mt-1">Decides who gets the reminder and who the expense belongs to. “Both” is split in half.</p>
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
        <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
          <span className="flex items-center gap-2 font-medium"><Repeat size={15} /> Repeats</span>
          <input type="checkbox" checked={d.repeats} onChange={(e) => set({ repeats: e.target.checked })} className="w-4 h-4 accent-[#e0b15a]" />
        </label>
        {d.repeats && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="pe-every">Every</Label><Input id="pe-every" type="number" min={1} inputMode="numeric" value={d.every} onChange={(e) => set({ every: e.target.value })} /></div>
              <div><Label htmlFor="pe-unit">Period</Label>
                <Select id="pe-unit" value={d.unit} onChange={(e) => set({ unit: e.target.value as PlannedRepeatUnit })}>
                  <option value="week">week(s)</option><option value="month">month(s)</option><option value="year">year(s)</option>
                </Select>
              </div>
            </div>
            <div>
              <Label>Ends</Label>
              <div className="flex flex-wrap gap-2">
                {([['never', 'Never'], ['on', 'On a date'], ['after', 'After a number of times']] as const).map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={d.ends === v} onClick={() => set({ ends: v })} className={chip(d.ends === v)}>{label}</button>
                ))}
              </div>
            </div>
            {d.ends === 'on' && <div><Label htmlFor="pe-until">Last date</Label><Input id="pe-until" type="date" value={d.until} min={d.date} onChange={(e) => set({ until: e.target.value })} /></div>}
            {d.ends === 'after' && (
              <div><Label htmlFor="pe-count">How many times in total (e.g. installments left)</Label>
                <Input id="pe-count" type="number" min={1} inputMode="numeric" value={d.count} onChange={(e) => set({ count: e.target.value })} /></div>
            )}
          </>
        )}
      </div>

      {hasCost && (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
            <span className="font-medium">Log the expense automatically</span>
            <input type="checkbox" checked={d.autoLog} onChange={(e) => set({ autoLog: e.target.checked })} className="w-4 h-4 accent-[#e0b15a]" />
          </label>
          <p className="text-[11px] text-white/40 mt-1.5">
            {d.autoLog
              ? 'On the day, FinFlow adds the expense by itself at this amount. Good for a fixed loan installment.'
              : 'On the day, the schedule asks you to confirm the amount before it is added.'}
          </p>
        </div>
      )}

      <div>
        <Label><span className="inline-flex items-center gap-1.5"><Bell size={13} /> Remind me</span></Label>
        <div className="flex flex-wrap gap-2">
          {REMIND_OPTIONS.map((o) => {
            const on = d.remindDays.includes(o.days);
            return (
              <button key={o.days} type="button" aria-pressed={on} className={chip(on)}
                onClick={() => set({ remindDays: on ? d.remindDays.filter((x) => x !== o.days) : [...d.remindDays, o.days] })}>{o.label}</button>
            );
          })}
        </div>
        <p className="text-[11px] text-white/40 mt-1">Sent as a phone notification to devices with reminders switched on in Settings.</p>
      </div>

      <div><Label htmlFor="pe-notes">Notes</Label><Textarea id="pe-notes" rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="optional" /></div>

      {error && <p role="alert" className="text-xs text-expense">{error}</p>}

      <div className="flex gap-2">
        <Button className="flex-1" onClick={save}>{existing ? 'Save changes' : 'Add to schedule'}</Button>
        {existing && <Button variant="danger" aria-label="Delete planned event" onClick={() => { deletePlannedEvent(existing.id); onDone(); }}><Trash2 size={16} /></Button>}
      </div>
      {existing && occurrence && existing.repeat && !existing.done?.[occurrence] && (
        <Button variant="ghost" className="w-full" onClick={() => { skipPlannedOccurrence(existing.id, occurrence); onDone(); }}>
          Skip only {shortDate(occurrence)}
        </Button>
      )}
    </div>
  );
}
