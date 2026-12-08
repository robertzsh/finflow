import { describe, it, expect } from 'vitest';
import { positionFromTrades, mergeBrokerImport, holdingValueAsOf, withPositionFromTrades, convertAmount, describeImport, isClosed, missingEarlierTrades } from '@/lib/portfolio';
import { parseTrading212CSV, isTrading212CSV } from '@/lib/t212';
import { investmentHistory, investmentTotals } from '@/lib/finance';
import type { Investment, Trade } from '@/types';
import { T212_SAMPLE, T212_MULTI_CURRENCY } from './fixtures/t212';
import { localDateKey } from '@/lib/format';

let n = 0;
const newId = () => `iv_${++n}`;
const trade = (t: Partial<Trade> & Pick<Trade, 'kind' | 'date'>): Trade => ({ id: `${t.kind}-${t.date}-${Math.random()}`, total: 0, currency: 'EUR', ...t });

describe('parseTrading212CSV', () => {
  const imp = parseTrading212CSV(T212_SAMPLE);

  it('recognises a Trading 212 export', () => {
    expect(isTrading212CSV(T212_SAMPLE)).toBe(true);
    expect(isTrading212CSV('Date,Description,Amount\n05/07/2026,Kaufland,-120.50')).toBe(false);
  });

  it('reads buys, sells, dividends and interest; counts what it leaves out', () => {
    expect(imp.trades.map((t) => t.trade.kind)).toEqual(['buy', 'buy', 'buy', 'dividend', 'sell', 'interest']);
    expect(imp.skipped).toEqual({ Deposit: 1, 'Currency conversion': 1 });
    const div = imp.trades.find((t) => t.trade.kind === 'dividend')!.trade;
    expect(div).toMatchObject({ total: 0.62, withheld: 0.11, withheldCurrency: 'USD', date: '2025-05-15' });
    expect(imp.trades.find((t) => t.trade.kind === 'interest')!.instrument).toBeUndefined();
  });

  it('describes each instrument, quote currency and ETF-ness included', () => {
    const byTicker = Object.fromEntries(imp.instruments.map((i) => [i.ticker, i]));
    expect(byTicker.AAPL).toMatchObject({ isin: 'US0378331005', kind: 'Stock', priceCurrency: 'USD' });
    expect(byTicker.VWCE).toMatchObject({ kind: 'ETF', priceCurrency: 'EUR', name: 'Vanguard FTSE All-World UCITS ETF (Acc)' });
  });

  it('gives rows without a broker ID the same id every time', () => {
    const again = parseTrading212CSV(T212_SAMPLE);
    expect(again.trades.map((t) => t.trade.id)).toEqual(imp.trades.map((t) => t.trade.id));
  });

  it('reads the older export with the currency in the Total header', () => {
    const old = ['Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total (EUR)',
      'Market buy,2024-02-01 10:00:00,US0378331005,AAPL,Apple Inc,1.5,180,USD,1.08,250.00'].join('\n');
    const p = parseTrading212CSV(old);
    expect(p.trades[0].trade).toMatchObject({ kind: 'buy', units: 1.5, total: 250, currency: 'EUR', time: '10:00:00' });
  });
});

describe('positionFromTrades (average cost)', () => {
  it('sells at the average cost and keeps the rest', () => {
    const p = positionFromTrades([
      trade({ kind: 'buy', date: '2025-01-01', units: 2, total: 390 }),
      trade({ kind: 'buy', date: '2025-03-01', units: 1, total: 210 }),
      trade({ kind: 'sell', date: '2025-06-01', units: 1, total: 227 }),
      trade({ kind: 'dividend', date: '2025-05-01', total: 0.62 }),
    ]);
    expect(p).toMatchObject({ units: 2, costBasis: 400, realized: 27, lastUnitPrice: 227, unmatchedUnits: 0 });
  });

  it('applies a split without changing the cost', () => {
    const p = positionFromTrades([
      trade({ kind: 'buy', date: '2024-01-01', units: 1, total: 100 }),
      trade({ kind: 'split', date: '2024-06-10', units: -1 }),
      trade({ kind: 'split', date: '2024-06-10', units: 4 }),
    ]);
    expect(p).toMatchObject({ units: 4, costBasis: 100 });
  });

  it('flags shares sold that no buy explains', () => {
    const p = positionFromTrades([trade({ kind: 'sell', date: '2025-01-01', units: 2, total: 300 })]);
    expect(p.unmatchedUnits).toBe(2);
    expect(p.units).toBe(0);
  });
});

describe('mergeBrokerImport', () => {
  const imp = parseTrading212CSV(T212_SAMPLE);

  it('creates the member’s holdings from the trades', () => {
    const o = mergeBrokerImport([], imp, 'm1', newId);
    expect(o).toMatchObject({ added: 6, duplicates: 0, newHoldings: 3 });
    const aapl = o.holdings.find((h) => h.ticker === 'AAPL')!;
    expect(aapl).toMatchObject({ owner: 'm1', currency: 'EUR', quoteCurrency: 'USD', units: 2, costBasis: 400, currentValue: 454, broker: 'Trading 212' });
    expect(o.holdings.find((h) => h.kind === 'Cash')).toMatchObject({ name: 'Trading 212 cash (EUR)', currency: 'EUR', owner: 'm1' });
  });

  it('adds nothing when the same file is imported again', () => {
    const first = mergeBrokerImport([], imp, 'm1', newId);
    const again = mergeBrokerImport(first.holdings, imp, 'm1', newId);
    expect(again).toMatchObject({ added: 0, duplicates: 6, holdings: [] });
  });

  it('turns an unassigned holding typed in by hand into the member’s trade-based one', () => {
    const manual: Investment = { id: 'old', name: 'Apple', ticker: 'aapl', kind: 'Stock', currency: 'EUR', units: 5, costBasis: 1000, currentValue: 1100,
      history: [{ date: '2025-12-01', value: 1100 }] };
    const o = mergeBrokerImport([manual], imp, 'm1', newId);
    const h = o.holdings.find((x) => x.id === 'old')!;
    // its typed-in value and history don't describe the imported shares: start from the latest trade
    expect(h).toMatchObject({ owner: 'm1', currency: 'EUR', isin: 'US0378331005', units: 2, costBasis: 400, currentValue: 454, history: [] });
  });

  it('leaves the other member’s holding alone', () => {
    const theirs: Investment = { id: 'theirs', name: 'Apple', ticker: 'AAPL', kind: 'Stock', owner: 'm2', units: 1, costBasis: 1, currentValue: 1, history: [] };
    const o = mergeBrokerImport([theirs], imp, 'm1', newId);
    expect(o.holdings.some((h) => h.id === 'theirs')).toBe(false);
    expect(o.holdings.find((h) => h.ticker === 'AAPL')!.owner).toBe('m1');
  });

  it('says what happened in one line', () => {
    const o = mergeBrokerImport([], imp, 'm1', newId);
    expect(describeImport(o, imp.skipped)).toBe('Added 6 trades across 3 holdings (3 new). Not imported: 1 × Deposit, 1 × Currency conversion.');
  });
});

describe('withPositionFromTrades / isClosed', () => {
  it('keeps the last known price per share when units change', () => {
    const inv: Investment = { id: 'a', name: 'X', kind: 'ETF', currency: 'EUR', units: 2, costBasis: 200, currentValue: 300, history: [],
      trades: [trade({ kind: 'buy', date: '2025-01-01', units: 2, total: 200 }), trade({ kind: 'buy', date: '2025-02-01', units: 1, total: 120 })] };
    expect(withPositionFromTrades(inv)).toMatchObject({ units: 3, costBasis: 320, currentValue: 450 });
  });
  it('calls a fully sold holding closed', () => {
    const inv = withPositionFromTrades({ id: 'a', name: 'X', kind: 'Stock', currency: 'EUR', units: 0, costBasis: 0, currentValue: 0, history: [],
      trades: [trade({ kind: 'buy', date: '2025-01-01', units: 1, total: 100 }), trade({ kind: 'sell', date: '2025-02-01', units: 1, total: 120 })] });
    expect(isClosed(inv)).toBe(true);
  });
});

describe('holdingValueAsOf', () => {
  const inv: Investment = {
    id: 'a', name: 'Apple', kind: 'Stock', currency: 'EUR', units: 3, costBasis: 600, currentValue: 750,
    history: [{ date: '2025-04-01', value: 700 }],
    trades: [trade({ kind: 'buy', date: '2025-01-03', units: 2, total: 390 }), trade({ kind: 'buy', date: '2025-03-03', units: 1, total: 210 })],
  };
  it('is zero before the first buy', () => expect(holdingValueAsOf(inv, '2024-12-31')).toBe(0));
  it('values the shares held at the latest trade price', () => {
    expect(holdingValueAsOf(inv, '2025-01-31')).toBe(390);
    expect(holdingValueAsOf(inv, '2025-03-31')).toBe(630);
  });
  it('prefers a later refreshed price', () => expect(holdingValueAsOf(inv, '2025-04-30')).toBe(700));
  it('keeps the old behaviour for holdings without trades', () => {
    const plain: Investment = { id: 'p', name: 'Pensie', kind: 'Pension', units: 1, costBasis: 1, currentValue: 9500, history: [{ date: '2025-06-01', value: 9000 }] };
    expect(holdingValueAsOf(plain, '2025-06-30')).toBe(9000);
    expect(holdingValueAsOf(plain, '2025-01-31')).toBe(9500);
  });
});

describe('investmentHistory', () => {
  // The bug: on a refresh day only holdings with a ticker got a point, so the chart's last
  // value dropped to 1,100 while the portfolio was worth 10,600, and "Dec" appeared twice.
  const fx = { RON: 1, EUR: 5, USD: 4.6, GBP: 5.8 };
  const inv: Investment[] = [
    { id: 'a', name: 'VWCE', ticker: 'VWCE', kind: 'ETF', currency: 'RON', units: 1, costBasis: 1000, currentValue: 1100,
      history: [{ date: '2026-11-01', value: 1000 }, { date: '2026-12-01', value: 1050 }, { date: '2026-12-08', value: 1100 }] },
    { id: 'b', name: 'Pensie', kind: 'Pension', currency: 'RON', units: 1, costBasis: 9000, currentValue: 9500,
      history: [{ date: '2026-11-01', value: 9000 }, { date: '2026-12-01', value: 9500 }] },
  ];
  const h = investmentHistory(inv, fx, new Date(2026, 11, 8));
  it('ends at the portfolio’s value today', () => expect(h[h.length - 1].value).toBe(investmentTotals(inv, fx).value));
  it('has one point per month', () => {
    expect(h).toHaveLength(12);
    expect(new Set(h.map((p) => p.month)).size).toBe(12);
    expect(h[h.length - 2]).toEqual({ month: 'Nov', value: 10000 });
  });
});

describe('convertAmount', () => {
  const fx = { RON: 1, EUR: 5, USD: 4.6, GBP: 5.8 };
  it('converts a USD price into EUR through lei', () => expect(convertAmount(100, 'USD', 'EUR', fx)).toBeCloseTo(92));
  it('reads GBX as pence', () => expect(convertAmount(250, 'GBX', 'RON', fx)).toBeCloseTo(14.5));
  it('is undefined for a currency without a rate', () => expect(convertAmount(1, 'CHF', 'RON', fx)).toBeUndefined());
});

describe('the current export from a multi-currency account', () => {
  const imp = parseTrading212CSV(T212_MULTI_CURRENCY);
  const o = mergeBrokerImport([], imp, 'm1', newId);
  const by = (t: string) => o.holdings.find((h) => h.ticker === t)!;

  it('is recognised by its "Time (UTC)" column', () => expect(isTrading212CSV(T212_MULTI_CURRENCY)).toBe(true));

  it('moves UTC times to local time, so a late-December trade lands on the right day', () => {
    const sell = imp.trades.find((t) => t.trade.id === 't212-EOF11')!.trade;
    expect(sell.date).toBe(localDateKey(new Date('2026-12-31T22:30:00Z')));
  });

  it('keeps each holding in the currency its shares were bought in, not the file’s first row', () => {
    expect(by('NVDA')).toMatchObject({ currency: 'USD', quoteCurrency: 'USD', units: 1, costBasis: 110.17 });
  });

  it('keeps cash interest per currency', () => {
    const cash = o.holdings.filter((h) => h.kind === 'Cash').map((h) => [h.name, h.currency, h.trades!.length]);
    expect(cash).toEqual(expect.arrayContaining([['Trading 212 cash (RON)', 'RON', 1], ['Trading 212 cash (USD)', 'USD', 1]]));
  });

  it('flags a holding whose buys are older than the file instead of calling it sold', () => {
    expect(missingEarlierTrades(by('MSFT'))).toBe(true);
    expect(by('MSFT').currency).toBe('USD'); // its dividends came in RON; the share is in USD
    expect(isClosed(by('MSFT'))).toBe(false);
    expect(missingEarlierTrades(by('NVDA'))).toBe(false);
    expect(describeImport(o, imp.skipped)).toContain('1 holding has sales or dividends from shares bought before this file');
  });

  it('leaves deposits, conversions and the unattributed dividend adjustment out', () => {
    expect(imp.skipped).toEqual({ Deposit: 1, 'Currency conversion': 1, 'Dividend adjustment': 1 });
  });

  it('converts a buy paid in another currency into the holding’s currency', () => {
    const inv: Investment = { id: 'x', name: 'X', kind: 'Stock', currency: 'USD', units: 0, costBasis: 0, currentValue: 0, history: [],
      trades: [trade({ kind: 'buy', date: '2026-01-01', units: 1, total: 100, currency: 'USD' }), trade({ kind: 'buy', date: '2026-02-01', units: 1, total: 460, currency: 'RON' })] };
    expect(withPositionFromTrades(inv, { RON: 1, EUR: 5, USD: 4.6, GBP: 5.8 })).toMatchObject({ units: 2, costBasis: 200 });
  });
});
