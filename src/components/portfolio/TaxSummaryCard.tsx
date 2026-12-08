import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { SectionCardHeader } from '@/components/layout/PageHeader';
import { Select } from '@/components/ui/Field';
import { useTaxSummary } from '@/hooks/useTaxSummary';
import { formatMoney, cx } from '@/lib/format';
import type { Investment } from '@/types';

const lei = (n: number) => formatMoney(n, 'RON');
const pct = (r: number) => `${Math.round(r * 100)}%`;

function Row({ label, value, strong, tone }: { label: ReactNode; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className={strong ? 'text-white/85 font-medium' : 'text-white/55'}>{label}</span>
      <span className={cx('tabular-nums metric-value', strong && 'font-semibold', tone)}>{value}</span>
    </div>
  );
}

/** Declarația Unică estimate for one member: capital gains, dividends and interest of a year. */
export function TaxSummaryCard({ holdings, who, picker }: { holdings: Investment[]; who: string; picker?: ReactNode }) {
  const { summary: s, year, setYear, years, hasTrades, loadingRates, approximate } = useTaxSummary(holdings);

  return (
    <Card className="p-5 mt-4">
      <SectionCardHeader title="Tax summary" hint={`Declarația Unică · ${who}`}
        action={<div className="flex items-center gap-2">
          {picker}
          <Select aria-label="Tax year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="!w-auto !py-1.5 !pr-9">
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
        </div>} />

      {!hasTrades ? (
        <p className="text-sm text-white/50">Import your Trading 212 history to see the tax on the year’s sales, dividends and interest.</p>
      ) : (
        <>
          <div className="grid md:grid-cols-3 gap-x-6 gap-y-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-white/40 mb-1">Capital gains · {s.sales.length} sale{s.sales.length === 1 ? '' : 's'}</div>
              <Row label="Gains" value={lei(s.gains)} />
              <Row label="Losses" value={s.losses ? `−${lei(s.losses)}` : lei(0)} />
              <Row label="Net" value={lei(s.netGain)} tone={s.netGain < 0 ? 'text-expense' : undefined} />
              <Row label={`Tax ${pct(s.rates.gains)}`} value={lei(s.gainsTax)} strong />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-white/40 mb-1">Dividends</div>
              <Row label="Gross" value={lei(s.dividendsGross)} />
              <Row label="Withheld abroad" value={lei(s.dividendsWithheld)} />
              <Row label={`Due in Romania (${pct(s.rates.dividends)} less credit)`} value={lei(s.dividendsDue)} strong />
              {s.dividends.length > 0 && (
                <div className="text-[11px] text-white/40 mt-1">{s.dividends.map((d) => `${d.country} ${lei(d.gross)}`).join(' · ')}</div>
              )}
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-white/40 mb-1">Interest on cash</div>
              <Row label="Received" value={lei(s.interest)} />
              <Row label={`Tax ${pct(s.rates.interest)}`} value={lei(s.interestTax)} strong />
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-white/10 flex items-baseline justify-between gap-3">
            <span className="text-sm text-white/70">Estimated tax to pay for {year}</span>
            <span className="text-2xl font-semibold tabular-nums metric-value" data-testid="tax-total">{lei(s.totalTax)}</span>
          </div>

          {(s.incomplete.length > 0 || approximate) && (
            <div className="mt-3 space-y-1.5">
              {s.incomplete.length > 0 && (
                <p className="flex gap-2 text-xs text-amber-300/90"><AlertTriangle size={14} className="shrink-0 mt-px" />
                  {s.incomplete.join(', ')}: sold more shares than the imported buys explain, so the gain is overstated. Import your full history.</p>
              )}
              {approximate && (
                <p className="flex gap-2 text-xs text-amber-300/90"><AlertTriangle size={14} className="shrink-0 mt-px" />
                  Some exchange rates couldn’t be loaded, so today’s rates were used for those amounts.</p>
              )}
            </div>
          )}

          {s.sales.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-white/55 hover:text-white">Show the {s.sales.length} sale{s.sales.length === 1 ? '' : 's'}</summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead className="text-white/40 text-left"><tr><th className="py-1 pr-3 font-normal">Date</th><th className="pr-3 font-normal">Holding</th><th className="pr-3 font-normal text-right">Units</th><th className="pr-3 font-normal text-right">Proceeds</th><th className="pr-3 font-normal text-right">Cost</th><th className="font-normal text-right">Gain</th></tr></thead>
                  <tbody className="divide-y divide-white/5">
                    {s.sales.map((x, i) => (
                      <tr key={i}>
                        <td className="py-1 pr-3 text-white/60">{x.date}</td>
                        <td className="pr-3 truncate max-w-[12rem]">{x.ticker ?? x.holding}</td>
                        <td className="pr-3 text-right">{x.units}</td>
                        <td className="pr-3 text-right">{lei(x.proceeds)}</td>
                        <td className="pr-3 text-right">{lei(x.cost)}</td>
                        <td className={cx('text-right', x.gain >= 0 ? 'text-income' : 'text-expense')}>{lei(x.gain)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          <p className="mt-4 text-[11px] leading-relaxed text-white/40">
            {loadingRates ? 'Loading exchange rates… ' : ''}
            Rates for {year} income: gains {pct(s.rates.gains)}, dividends {pct(s.rates.dividends)}, interest {pct(s.rates.interest)}.
            Amounts are in lei at the ECB rate of each trade’s day; BNR’s official rate differs slightly.
            Investment income for the CASS check: {lei(s.cassIncome)} (10% CASS is due once non-salary income reaches 6 gross minimum wages).
            {s.netGain < 0 ? ' A net loss means no tax on gains this year.' : ''}
            {' '}File by 25 May {year + 1}. This is an estimate to prepare the declaration, not tax advice.
          </p>
        </>
      )}
    </Card>
  );
}
