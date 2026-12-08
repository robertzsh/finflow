import { describe, it, expect } from 'vitest';
import { taxSummary, roTaxRates, taxYears } from '@/lib/tax';
import { mergeBrokerImport } from '@/lib/portfolio';
import { parseTrading212CSV } from '@/lib/t212';
import { makeEcbLookup } from '@/lib/fxHistory';
import type { Investment, Trade } from '@/types';
import { T212_SAMPLE } from './fixtures/t212';

const FIXED: Record<string, number> = { RON: 1, EUR: 5, USD: 4.6 };
const lei = (_d: string, c: string) => FIXED[c];
let n = 0;
const holdings = mergeBrokerImport([], parseTrading212CSV(T212_SAMPLE), 'm1', () => `iv${++n}`).holdings;

describe('taxSummary (Romania, foreign broker)', () => {
  const s = taxSummary(holdings, 2025, lei);

  it('taxes the net gain on sales at the weighted-average cost in lei', () => {
    // 3 Apple shares cost 390 + 210 EUR = 3,000 lei → 1,000 lei each; one sold for 227 EUR = 1,135 lei
    expect(s.sales).toEqual([expect.objectContaining({ ticker: 'AAPL', units: 1, proceeds: 1135, cost: 1000, gain: 135, unmatched: false })]);
    expect(s).toMatchObject({ gains: 135, losses: 0, netGain: 135, gainsTax: 13.5 });
  });

  it('credits tax withheld abroad against the dividend tax, per country', () => {
    // net 0.62 EUR (3.10 lei) + withheld 0.11 USD (0.506 lei) = 3.606 lei gross; 10% in 2025 = 0.36 < 0.51 withheld
    expect(s.dividends).toEqual([{ country: 'US', count: 1, gross: 3.61, withheld: 0.51, tax: 0.36, credit: 0.36, due: 0 }]);
  });

  it('taxes interest on cash and adds everything up', () => {
    expect(s).toMatchObject({ interest: 6, interestTax: 0.6, totalTax: 14.1, cassIncome: 144.61 });
  });

  it('nets losses against gains in the same year', () => {
    const t = (x: Partial<Trade> & Pick<Trade, 'kind' | 'date'>): Trade => ({ id: Math.random().toString(), total: 0, currency: 'RON', ...x });
    const inv: Investment[] = [
      { id: 'a', name: 'A', kind: 'Stock', units: 0, costBasis: 0, currentValue: 0, history: [], trades: [t({ kind: 'buy', date: '2026-01-05', units: 1, total: 1000 }), t({ kind: 'sell', date: '2026-03-01', units: 1, total: 1500 })] },
      { id: 'b', name: 'B', kind: 'Stock', units: 0, costBasis: 0, currentValue: 0, history: [], trades: [t({ kind: 'buy', date: '2026-01-05', units: 1, total: 1000 }), t({ kind: 'sell', date: '2026-04-01', units: 1, total: 800 })] },
    ];
    expect(taxSummary(inv, 2026, lei)).toMatchObject({ gains: 500, losses: 200, netGain: 300, gainsTax: 48 }); // 16% from 2026
  });

  it('owes the difference when the withholding abroad is below the Romanian rate', () => {
    const inv: Investment[] = [{ id: 'd', name: 'Div', isin: 'US0000000001', kind: 'Stock', units: 0, costBasis: 0, currentValue: 0, history: [],
      trades: [{ id: 'x', kind: 'dividend', date: '2026-02-01', total: 90, currency: 'RON', withheld: 10, withheldCurrency: 'RON' }] }];
    // gross 100 lei; 16% = 16; 10 credited; 6 due
    expect(taxSummary(inv, 2026, lei).dividends[0]).toMatchObject({ gross: 100, tax: 16, credit: 10, due: 6 });
  });

  it('flags sales the imported history can’t explain', () => {
    const inv: Investment[] = [{ id: 'z', name: 'Orphan', kind: 'Stock', units: 0, costBasis: 0, currentValue: 0, history: [],
      trades: [{ id: 'y', kind: 'sell', date: '2025-05-01', units: 2, total: 300, currency: 'RON' }] }];
    expect(taxSummary(inv, 2025, lei).incomplete).toEqual(['Orphan']);
  });
});

describe('roTaxRates / taxYears', () => {
  it('uses the rates in force for each income year', () => {
    expect(roTaxRates(2024)).toEqual({ gains: 0.10, dividends: 0.08, interest: 0.10 });
    expect(roTaxRates(2025).dividends).toBe(0.10);
    expect(roTaxRates(2026)).toEqual({ gains: 0.16, dividends: 0.16, interest: 0.10 });
    expect(roTaxRates(2030).gains).toBe(0.16);
  });
  it('lists the years that had a sale, dividend or interest', () => expect(taxYears(holdings)).toEqual([2025]));
});

describe('makeEcbLookup', () => {
  const look = makeEcbLookup({
    '2025-01-03': { RON: 4.97, USD: 1.03, GBP: 0.83 },
    '2025-01-06': { RON: 4.98, USD: 1.04, GBP: 0.83 },
  });
  it('converts through the EUR base', () => {
    expect(look('2025-01-03', 'EUR')).toBe(4.97);
    expect(look('2025-01-03', 'USD')).toBeCloseTo(4.97 / 1.03);
    expect(look('2025-01-03', 'GBX')).toBeCloseTo(4.97 / 0.83 / 100);
    expect(look('2025-01-03', 'RON')).toBe(1);
  });
  it('uses the previous business day on a weekend', () => expect(look('2025-01-05', 'EUR')).toBe(4.97));
  it('knows nothing before the series or far past it', () => {
    expect(look('2025-01-01', 'EUR')).toBeUndefined();
    expect(look('2025-03-01', 'EUR')).toBeUndefined();
  });
});
