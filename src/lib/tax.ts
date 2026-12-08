import type { Investment } from '@/types';
import { sortTrades } from '@/lib/portfolio';

// ---------------------------------------------------------------------------
// Romanian tax on income earned through a foreign broker (Trading 212 withholds no
// Romanian tax), declared in Declarația Unică by 25 May of the following year.
//  • Capital gains: each sale's proceeds minus the weighted-average cost of the
//    shares sold, everything in lei at the rate of its own day. Gains and losses of
//    the year are netted; tax is due on a positive net gain.
//  • Dividends: tax on the gross dividend, less a credit for tax withheld abroad,
//    capped per source country (taken from the ISIN's country code).
//  • Interest on cash: taxed on the amount received.
// This is an estimate to prepare the declaration, not tax advice. The rates change
// often, so keep RO_RATES current.
// ---------------------------------------------------------------------------

export interface TaxRates { gains: number; dividends: number; interest: number }

/** Rates by income year (each entry applies from that year on). 2026: Legea 141/2025 and
 *  239/2025 raised dividends and foreign-broker gains to 16%. */
const RO_RATES: { from: number; rates: TaxRates }[] = [
  { from: 2024, rates: { gains: 0.10, dividends: 0.08, interest: 0.10 } },
  { from: 2025, rates: { gains: 0.10, dividends: 0.10, interest: 0.10 } },
  { from: 2026, rates: { gains: 0.16, dividends: 0.16, interest: 0.10 } },
];

export function roTaxRates(year: number): TaxRates {
  let r = RO_RATES[0].rates;
  for (const e of RO_RATES) if (year >= e.from) r = e.rates;
  return r;
}

/** Lei per one unit of `currency` on `date` (yyyy-mm-dd). */
export type LeiOn = (date: string, currency: string) => number;

export interface SaleLine {
  date: string; holding: string; ticker?: string; units: number;
  proceeds: number; cost: number; gain: number;
  unmatched: boolean;  // more shares sold than the imported buys explain: the cost is understated
}
export interface DividendCountry {
  country: string;     // ISO code from the ISIN (US, IE…), '—' when unknown
  count: number; gross: number; withheld: number; tax: number; credit: number; due: number;
}
export interface TaxSummary {
  year: number;
  rates: TaxRates;
  sales: SaleLine[];
  gains: number;         // sum of winning sales
  losses: number;        // sum of losing sales (positive number)
  netGain: number;
  gainsTax: number;
  dividends: DividendCountry[];
  dividendsGross: number;
  dividendsWithheld: number;
  dividendsDue: number;
  interest: number;
  interestTax: number;
  totalTax: number;
  cassIncome: number;    // investment income that counts toward the CASS (health contribution) threshold
  incomplete: string[];  // holdings with sales the imported history can't explain
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function taxSummary(holdings: Investment[], year: number, lei: LeiOn): TaxSummary {
  const rates = roTaxRates(year);
  const yearEnd = `${year}-12-31`;
  const inYear = (d: string) => d.slice(0, 4) === String(year);

  const sales: SaleLine[] = [];
  const byCountry = new Map<string, { count: number; gross: number; withheld: number }>();
  let interest = 0;
  const incomplete = new Set<string>();

  for (const h of holdings) {
    if (!h.trades?.length) continue;
    let units = 0, cost = 0; // cost in lei of the shares held
    for (const t of sortTrades(h.trades)) {
      if (t.date > yearEnd) break;
      const u = t.units ?? 0;
      if (t.kind === 'buy') {
        units += u; cost += t.total * lei(t.date, t.currency);
      } else if (t.kind === 'sell') {
        const sold = Math.min(u, units);
        const unmatched = u - units > 1e-9;
        const avg = units > 1e-9 ? cost / units : 0;
        const soldCost = avg * sold;
        cost -= soldCost; units -= sold;
        if (units < 1e-9) { units = 0; cost = 0; }
        if (inYear(t.date)) {
          const proceeds = t.total * lei(t.date, t.currency);
          sales.push({ date: t.date, holding: h.name, ticker: h.ticker, units: u, proceeds: r2(proceeds), cost: r2(soldCost), gain: r2(proceeds - soldCost), unmatched });
          if (unmatched) incomplete.add(h.name);
        }
      } else if (t.kind === 'split') {
        units = Math.max(0, units + u);
      } else if (t.kind === 'dividend' && inYear(t.date)) {
        const net = t.total * lei(t.date, t.currency);
        const withheld = t.withheld ? t.withheld * lei(t.date, t.withheldCurrency ?? t.currency) : 0;
        const country = /^[A-Z]{2}/.test(h.isin ?? '') ? h.isin!.slice(0, 2) : '—';
        const c = byCountry.get(country) ?? { count: 0, gross: 0, withheld: 0 };
        c.count++; c.gross += net + withheld; c.withheld += withheld;
        byCountry.set(country, c);
      } else if (t.kind === 'interest' && inYear(t.date)) {
        interest += t.total * lei(t.date, t.currency);
      }
    }
  }

  const gains = sales.reduce((a, s) => a + Math.max(0, s.gain), 0);
  const losses = sales.reduce((a, s) => a + Math.max(0, -s.gain), 0);
  const netGain = gains - losses;
  const gainsTax = Math.max(0, netGain) * rates.gains;

  const dividends: DividendCountry[] = [...byCountry.entries()].map(([country, c]) => {
    const tax = c.gross * rates.dividends;
    const credit = Math.min(c.withheld, tax);
    return { country, count: c.count, gross: r2(c.gross), withheld: r2(c.withheld), tax: r2(tax), credit: r2(credit), due: r2(tax - credit) };
  }).sort((a, b) => b.gross - a.gross);
  const dividendsGross = dividends.reduce((a, d) => a + d.gross, 0);
  const dividendsWithheld = dividends.reduce((a, d) => a + d.withheld, 0);
  const dividendsDue = dividends.reduce((a, d) => a + d.due, 0);
  const interestTax = interest * rates.interest;

  return {
    year, rates,
    sales: sales.sort((a, b) => (a.date < b.date ? -1 : 1)),
    gains: r2(gains), losses: r2(losses), netGain: r2(netGain), gainsTax: r2(gainsTax),
    dividends, dividendsGross: r2(dividendsGross), dividendsWithheld: r2(dividendsWithheld), dividendsDue: r2(dividendsDue),
    interest: r2(interest), interestTax: r2(interestTax),
    totalTax: r2(gainsTax + dividendsDue + interestTax),
    cassIncome: r2(Math.max(0, netGain) + dividendsGross + interest),
    incomplete: [...incomplete],
  };
}

/** Years in which these holdings had something taxable (a sale, a dividend, interest). */
export function taxYears(holdings: Investment[]): number[] {
  const ys = new Set<number>();
  for (const h of holdings) for (const t of h.trades ?? []) {
    if (t.kind === 'sell' || t.kind === 'dividend' || t.kind === 'interest') ys.add(Number(t.date.slice(0, 4)));
  }
  return [...ys].filter((y) => Number.isFinite(y)).sort((a, b) => b - a);
}
