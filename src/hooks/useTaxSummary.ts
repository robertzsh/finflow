import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import { useToday } from '@/hooks/useToday';
import { taxSummary, taxYears } from '@/lib/tax';
import { leiPerUnit } from '@/lib/portfolio';
import { loadEcbYears, makeEcbLookup, type EcbSeries } from '@/lib/fxHistory';
import type { Investment } from '@/types';

/** The tax year to open on: last year until its declaration is due (25 May), then this year. */
function defaultYear(years: number[], today: Date): number {
  const y = today.getFullYear();
  const beforeDeadline = today.getMonth() < 4 || (today.getMonth() === 4 && today.getDate() <= 25);
  return beforeDeadline && years.includes(y - 1) ? y - 1 : y;
}

/** The tax summary for one member's holdings, with each amount converted at the ECB rate
 *  of its own day (loaded and cached per year). Until those load, or when offline, it
 *  falls back to today's rates and says so (`approximate`). */
export function useTaxSummary(holdings: Investment[]) {
  const fx = useStore((s) => s.settings.fxRates);
  const today = useToday();
  const hasTrades = holdings.some((h) => h.trades?.length);

  const years = useMemo(() => {
    const ys = new Set(taxYears(holdings));
    ys.add(today.getFullYear());
    return [...ys].sort((a, b) => b - a);
  }, [holdings, today]);
  const [picked, setYear] = useState(() => defaultYear(years, today));
  // Switching to the other member can leave the picked year with nothing in it: fall back.
  const year = years.includes(picked) ? picked : defaultYear(years, today);

  // Every year from the first trade on is needed: a sale's cost comes from earlier buys.
  const firstYear = useMemo(() => {
    let min = year;
    for (const h of holdings) for (const t of h.trades ?? []) min = Math.min(min, Number(t.date.slice(0, 4)) || min);
    return min;
  }, [holdings, year]);
  const span = `${firstYear}-${year}`;
  const [fxState, setFxState] = useState<{ span: string; series: EcbSeries; missing: number[] } | null>(null);
  useEffect(() => {
    if (!hasTrades) return;
    let live = true;
    const ys: number[] = [];
    for (let y = firstYear; y <= year; y++) ys.push(y);
    void loadEcbYears(ys).then((r) => { if (live) setFxState({ span, ...r }); });
    return () => { live = false; };
  }, [span, hasTrades, firstYear, year]);
  const loadingRates = hasTrades && fxState?.span !== span;

  const { summary, approximate } = useMemo(() => {
    const look = fxState ? makeEcbLookup(fxState.series) : null;
    let fallback = false;
    const lei = (date: string, ccy: string) => {
      const v = look?.(date, ccy);
      if (v !== undefined) return v;
      fallback = true;
      return leiPerUnit(ccy, fx) ?? 0;
    };
    const s = taxSummary(holdings, year, lei);
    return { summary: s, approximate: fallback };
  }, [holdings, year, fxState, fx]);

  return { summary, year, setYear, years, hasTrades, loadingRates, approximate: approximate && !loadingRates };
}
