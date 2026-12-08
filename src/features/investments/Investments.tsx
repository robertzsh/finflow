import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, Trash2, Upload, RefreshCw, Pencil, KeyRound } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { Page } from '@/components/PageTransition';
import { PageHeader, SectionCardHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Label, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { MarketWatch } from '@/components/MarketWatch';
import { PortfolioCard } from '@/components/PortfolioCard';
import { TaxSummaryCard } from '@/components/portfolio/TaxSummaryCard';
import { ImportTradesModal } from '@/components/portfolio/ImportTradesModal';
import { DonutChart, InvestHistory, LegendList } from '@/components/charts/ChartKit';
import { usePortfolio, LIVE_KINDS, type PersonOption } from '@/hooks/usePortfolio';
import { toBase } from '@/lib/finance';
import { isClosed, missingEarlierTrades } from '@/lib/portfolio';
import { formatMoney, cx, localDateKey } from '@/lib/format';
import type { Investment, InvestmentKind, CurrencyCode, Trade } from '@/types';

const KINDS: InvestmentKind[] = ['Stock', 'ETF', 'Crypto', 'Savings', 'Pension', 'Cash'];

/** Tiny inline sparkline from a holding's value history. */
function Sparkline({ points, up }: { points: number[]; up: boolean }) {
  if (points.length < 2) return <div className="w-16 h-6" />;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const w = 64, h = 24;
  const d = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - ((p - min) / span) * h}`).join(' ');
  return (
    <svg width={w} height={h} className="shrink-0" aria-hidden>
      <polyline points={d} fill="none" stroke={up ? 'var(--income, #10b981)' : 'var(--expense, #f43f5e)'} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
    </svg>
  );
}

function PersonPicker({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: PersonOption[]; label: string }) {
  return (
    <div className="flex rounded-xl bg-white/5 border border-white/10 p-0.5 w-fit" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} onClick={() => onChange(o.id)} aria-pressed={value === o.id}
          className={cx('rounded-lg px-3 py-1.5 text-sm transition', value === o.id ? 'bg-white/10 text-white font-medium' : 'text-white/55 hover:text-white')}>{o.label}</button>
      ))}
    </div>
  );
}

export default function Investments() {
  const { settings, addInvestment, updateInvestment, deleteInvestment, quotes, pricesState, updateSettings, userId } = useStore();
  const p = usePortfolio();
  const cur = settings.currency;
  const fx = settings.fxRates;
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editInv, setEditInv] = useState<Investment | null>(null);
  const [keyInput, setKeyInput] = useState(settings.finnhubKey ?? '');
  const [showKey, setShowKey] = useState(false);

  // Tax is per person: the member in view, else one picked on the card (defaults to you).
  const [taxPerson, setTaxPerson] = useState<string>(userId ?? p.owners[0]?.id ?? '');
  const taxOwner = p.person !== 'household' ? p.person : taxPerson;
  const taxHoldings = useMemo(() => (p.showPeople && p.person === 'household' ? p.inView.filter((i) => i.owner === taxPerson) : p.inView),
    [p.showPeople, p.person, p.inView, taxPerson]);

  return (
    <Page>
      <PageHeader title="Investments" subtitle="Portfolio value, allocation and live performance"
        action={<div className="flex gap-2">
          {p.hasLive && <Button variant="ghost" onClick={p.refresh} disabled={pricesState === 'loading'}>
            <RefreshCw size={16} className={pricesState === 'loading' ? 'animate-spin' : ''} /> <span className="hidden sm:inline">Refresh</span>
          </Button>}
          <Button variant="ghost" aria-label="Import" onClick={() => setImporting(true)}><Upload size={16} /><span className="hidden sm:inline">Import</span></Button>
          <Button aria-label="Add holding" onClick={() => setOpen(true)}><Plus size={16} /> Add</Button>
        </div>} />

      {p.showPeople && (
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <PersonPicker label="Whose portfolio" value={p.person} onChange={p.setPerson} options={p.people} />
          {p.unassigned > 0 && p.person === 'household' && (
            <span className="text-xs text-white/45">{p.unassigned} holding{p.unassigned === 1 ? '' : 's'} not assigned to anyone yet — edit one to choose whose it is.</span>
          )}
        </div>
      )}

      {/* Hero portfolio card (terminal/mono style) */}
      <PortfolioCard investments={p.inView} label={p.personLabel} />

      {p.needsKey && (
        <Card className="p-4 mb-4">
          <div className="flex items-center gap-2 mb-2"><KeyRound size={16} className="text-invest" /><span className="text-sm font-medium">Live stock & ETF prices</span></div>
          <p className="text-xs text-white/50 mb-3">Add a free <a href="https://finnhub.io/register" target="_blank" rel="noreferrer" className="text-brand hover:underline">Finnhub</a> API key to pull live quotes for US stocks and ETFs. Crypto is already live (free, no key).</p>
          <div className="flex gap-2">
            <Input type={showKey ? 'text' : 'password'} value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder="Finnhub API key" className="flex-1" />
            <Button variant="ghost" onClick={() => setShowKey((v) => !v)}>{showKey ? 'Hide' : 'Show'}</Button>
            <Button disabled={!keyInput.trim()} onClick={() => { updateSettings({ finnhubKey: keyInput.trim() }); p.refresh(); }}>Save & refresh</Button>
          </div>
        </Card>
      )}

      <MarketWatch />

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <Card className="p-5">
          <SectionCardHeader title="Allocation" hint="By asset type" />
          <DonutChart data={p.alloc} height={200} />
          <div className="mt-3"><LegendList data={p.alloc} total={p.allocTotal} currency={cur} /></div>
        </Card>
        <Card className="p-5 lg:col-span-2 flex flex-col">
          <SectionCardHeader title="Portfolio value" hint="Last 12 months" />
          <div className="flex-1 min-h-[200px]"><InvestHistory data={p.history} /></div>
        </Card>
      </div>

      {p.inView.length === 0 ? (
        <Card><EmptyState icon="LineChart" title="No holdings yet" subtitle="Import your Trading 212 history, or add stocks, ETFs, crypto, savings or pensions by hand."
          action={<Button onClick={() => setOpen(true)}><Plus size={16} /> Add holding</Button>} /></Card>
      ) : (
        <Card className="p-5 overflow-hidden">
          <SectionCardHeader title="Holdings" hint={p.hasLive ? 'Prices update on Refresh · crypto free, US stocks via Finnhub' : undefined} />
          <div className="divide-y divide-white/5 -mx-5 -mb-5">
            {p.listed.map((inv, i) => {
              const gain = inv.currentValue - inv.costBasis;
              const gp = inv.costBasis > 0 ? (gain / inv.costBasis) * 100 : 0;
              const ic = inv.currency ?? cur;
              const price = inv.units > 0 ? inv.currentValue / inv.units : inv.currentValue;
              const q = quotes[inv.id];
              const share = p.allocTotal > 0 ? (toBase(inv.currentValue, inv.currency, fx) / p.allocTotal) * 100 : 0;
              const spark = (inv.history ?? []).map((pt) => pt.value);
              const closed = isClosed(inv);
              const partial = missingEarlierTrades(inv);
              return (
                <motion.div key={inv.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.03 }}
                  className={cx('flex items-center gap-3 px-5 py-3.5 hover:bg-white/[0.03] group', closed && 'opacity-60')}>
                  <div className="w-9 h-9 rounded-xl bg-invest/15 border border-invest/20 flex items-center justify-center text-invest font-bold text-[11px] shrink-0">
                    {(inv.ticker ?? inv.name.slice(0, 3)).toUpperCase().slice(0, 4)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium truncate">{inv.name}</span><Badge color="#eab308">{inv.kind}</Badge>
                      {p.showPeople && p.person === 'household' && <Badge color={inv.owner ? '#94a3b8' : '#f59e0b'}>{p.nameOf(inv.owner)}</Badge>}
                    </div>
                    <div className="text-xs text-white/40 tabular-nums">
                      {partial ? <span className="text-amber-300/90">Older trades missing · import your earlier years</span>
                        : closed ? `Sold · ${inv.trades!.length} trades` : inv.kind === 'Cash' ? 'Cash at the broker · edit to set the balance'
                        : <>{inv.units} @ {formatMoney(price, ic)}{q ? <span className={cx('ml-1.5', q.changePct >= 0 ? 'text-income' : 'text-expense')}>{q.changePct >= 0 ? '▲' : '▼'} {Math.abs(q.changePct).toFixed(2)}%</span> : null}</>}
                    </div>
                  </div>
                  <Sparkline points={spark} up={gain >= 0} />
                  <div className="text-right shrink-0 w-28">
                    <div className="metric-value font-semibold">{formatMoney(inv.currentValue, ic)}</div>
                    {!closed && !partial && inv.kind !== 'Cash' && <div className={cx('text-xs metric-value', gain >= 0 ? 'text-income' : 'text-expense')}>{gain >= 0 ? '+' : ''}{gp.toFixed(1)}% · {share.toFixed(0)}%</div>}
                  </div>
                  <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <button onClick={() => setEditInv(inv)} className="text-white/25 hover:text-white p-1" aria-label="Edit holding"><Pencil size={15} /></button>
                    <button onClick={() => deleteInvestment(inv.id)} className="text-white/25 hover:text-expense p-1" aria-label="Delete holding"><Trash2 size={15} /></button>
                  </div>
                </motion.div>
              );
            })}
            {p.closedCount > 0 && (
              <button onClick={() => p.setShowClosed(!p.showClosed)} className="w-full px-5 py-3 text-left text-xs text-white/45 hover:text-white">
                {p.showClosed ? 'Hide sold positions' : `Show ${p.closedCount} sold position${p.closedCount === 1 ? '' : 's'} (kept for the tax summary)`}
              </button>
            )}
          </div>
        </Card>
      )}

      <TaxSummaryCard holdings={taxHoldings} who={p.showPeople ? p.nameOf(taxOwner) : p.personLabel}
        picker={p.showPeople && p.person === 'household'
          ? <Select aria-label="Tax summary for" value={taxPerson} onChange={(e) => setTaxPerson(e.target.value)} className="!w-auto !py-1.5 !pr-9">
              {p.owners.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </Select>
          : undefined} />

      <ImportTradesModal open={importing} onClose={() => setImporting(false)} owners={p.showPeople ? p.owners : []}
        defaultOwner={p.importOwner} onImport={p.importFile} />

      <InvestmentModal open={open || !!editInv} existing={editInv ?? undefined} owners={p.showPeople ? p.owners : []}
        defaultOwner={p.person !== 'household' ? p.person : undefined}
        onClose={() => { setOpen(false); setEditInv(null); }}
        onSave={(inv) => { if (editInv) updateInvestment(editInv.id, inv); else addInvestment(inv); setOpen(false); setEditInv(null); }} />
    </Page>
  );
}

const TRADE_LABEL: Record<Trade['kind'], string> = { buy: 'Buy', sell: 'Sell', dividend: 'Dividend', interest: 'Interest', split: 'Split' };

const CURRENCIES: CurrencyCode[] = ['RON', 'EUR', 'USD', 'GBP'];
function InvestmentModal({ open, onClose, onSave, existing, owners, defaultOwner }: {
  open: boolean; onClose: () => void; onSave: (i: Omit<Investment, 'id'>) => void; existing?: Investment;
  owners: PersonOption[]; defaultOwner?: string;
}) {
  const base = useStore((s) => s.settings.currency);
  const [name, setName] = useState('');
  const [ticker, setTicker] = useState('');
  const [kind, setKind] = useState<InvestmentKind>('Stock');
  const [currency, setCurrency] = useState<CurrencyCode>(base);
  const [units, setUnits] = useState('');
  const [cost, setCost] = useState('');
  const [value, setValue] = useState('');
  const [owner, setOwner] = useState('');
  useEffect(() => {
    if (existing) {
      setName(existing.name); setTicker(existing.ticker ?? ''); setKind(existing.kind);
      setCurrency((existing.currency ?? base) as CurrencyCode); setUnits(String(existing.units));
      setCost(String(existing.costBasis)); setValue(String(existing.currentValue)); setOwner(existing.owner ?? '');
    } else { setName(''); setTicker(''); setKind('Stock'); setCurrency(base); setUnits(''); setCost(''); setValue(''); setOwner(defaultOwner ?? ''); }
  }, [existing, open, base, defaultOwner]);
  const live = LIVE_KINDS.has(kind);
  const trades = existing?.trades ?? [];
  const fromTrades = trades.length > 0 && kind !== 'Cash';
  return (
    <Modal open={open} onClose={onClose} title={existing ? 'Edit holding' : 'Add holding'}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Apple Inc." /></div>
          <div><Label>Ticker {live ? '(for live price)' : '(optional)'}</Label><Input value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder={kind === 'Crypto' ? 'BTC' : 'AAPL'} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Type</Label><Select value={kind} onChange={(e) => setKind(e.target.value as InvestmentKind)}>{KINDS.map((k) => <option key={k}>{k}</option>)}</Select></div>
          <div><Label>Currency</Label><Select value={currency} disabled={fromTrades} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></div>
        </div>
        {owners.length > 1 && (
          <div><Label>Whose is it?</Label>
            <Select aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Not assigned</option>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </Select>
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          <div><Label>Units</Label><Input type="number" value={units} disabled={fromTrades} onChange={(e) => setUnits(e.target.value)} placeholder="0" /></div>
          <div><Label>Invested</Label><Input type="number" value={cost} disabled={fromTrades} onChange={(e) => setCost(e.target.value)} placeholder="0.00" /></div>
          <div><Label>Current value</Label><Input type="number" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" /></div>
        </div>
        {fromTrades && <p className="text-[11px] text-white/40">Units and invested come from {trades.length} imported trade{trades.length === 1 ? '' : 's'}.</p>}
        {live && !fromTrades && <p className="text-[11px] text-white/40">With a ticker set, tap Refresh on the Investments page to update the value from the live price × units.</p>}
        {trades.length > 0 && (
          <div>
            <Label>Trades</Label>
            <div className="max-h-40 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/5 text-xs tabular-nums">
              {[...trades].reverse().map((t) => (
                <div key={t.id} className="flex items-center gap-3 px-3 py-1.5">
                  <span className="text-white/45 w-20 shrink-0">{t.date}</span>
                  <span className="w-16 shrink-0">{TRADE_LABEL[t.kind]}</span>
                  <span className="flex-1 text-white/55">{t.units ? `${t.units > 0 && t.kind === 'split' ? '+' : ''}${t.units} sh` : ''}</span>
                  <span>{t.kind === 'split' ? '' : formatMoney(t.total, t.currency)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <Button className="w-full" disabled={!name || (!value && kind !== 'Cash')} onClick={() => onSave({
          name, ticker: ticker || undefined, kind, currency, owner: owner || undefined,
          units: fromTrades ? existing!.units : Number(units) || (kind === 'Cash' ? 0 : 1),
          costBasis: fromTrades ? existing!.costBasis : Number(cost) || 0, currentValue: Number(value) || 0,
          history: existing?.history ?? [{ date: localDateKey(), value: Number(value) || 0 }],
        })}>{existing ? 'Save changes' : 'Add holding'}</Button>
      </div>
    </Modal>
  );
}
