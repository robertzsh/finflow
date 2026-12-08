import type { CurrencyCode, FxRates, Investment, Trade } from '@/types';

// ---------------------------------------------------------------------------
// Portfolio: holdings whose units and cost come from their trades (ADR 0004).
// A holding without trades (a pension, a deposit, one typed in by hand) keeps the
// units / invested / value entered for it.
// ---------------------------------------------------------------------------

const EPS = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r8 = (n: number) => Math.round(n * 1e8) / 1e8;

/** Trades in the order they happened: by date, then time; ties keep their stored order. */
export function sortTrades(trades: Trade[]): Trade[] {
  return [...trades].sort((a, b) => (a.date === b.date ? (a.time ?? '').localeCompare(b.time ?? '') : a.date < b.date ? -1 : 1));
}

export interface Position {
  units: number;            // shares held after the last trade
  costBasis: number;        // what those shares cost (average-cost method), in the account currency
  realized: number;         // gain or loss on shares sold, in the account currency
  dividends: number;        // dividends received, after tax withheld abroad
  interest: number;
  lastUnitPrice?: number;   // price per share of the latest buy or sell, in the account currency
  lastPriceDate?: string;
  unmatchedUnits: number;   // shares sold that no imported buy explains (the history starts too late)
}

/** Walk a holding's trades (up to and including `upTo`, yyyy-mm-dd) with the average-cost method. */
export function positionFromTrades(trades: Trade[], upTo?: string): Position {
  let units = 0, cost = 0, realized = 0, dividends = 0, interest = 0, unmatched = 0;
  let lastUnitPrice: number | undefined, lastPriceDate: string | undefined;
  for (const t of sortTrades(trades)) {
    if (upTo && t.date > upTo) break;
    const u = t.units ?? 0;
    if (t.kind === 'buy') {
      units += u; cost += t.total;
      if (u > 0) { lastUnitPrice = t.total / u; lastPriceDate = t.date; }
    } else if (t.kind === 'sell') {
      const sold = Math.min(u, units);
      if (u - units > EPS) unmatched += u - units;
      const avg = units > EPS ? cost / units : 0;
      realized += t.total - avg * sold;
      cost -= avg * sold; units -= sold;
      if (units < EPS) { units = 0; cost = 0; }
      if (u > 0) { lastUnitPrice = t.total / u; lastPriceDate = t.date; }
    } else if (t.kind === 'split') {
      // A split arrives as a "close" (old shares out) and an "open" (new shares in): the cost stays.
      units = Math.max(0, units + u);
    } else if (t.kind === 'dividend') {
      dividends += t.total;
    } else if (t.kind === 'interest') {
      interest += t.total;
    }
  }
  if (units < EPS) { units = 0; cost = 0; }
  return {
    units: r8(units), costBasis: r2(cost), realized: r2(realized), dividends: r2(dividends), interest: r2(interest),
    lastUnitPrice, lastPriceDate, unmatchedUnits: r8(unmatched),
  };
}

/** True for a holding whose trades have sold every share. It is kept for the tax summary. */
export function isClosed(inv: Investment): boolean {
  return !!inv.trades?.length && inv.kind !== 'Cash' && inv.units <= 0;
}

/** The holding with units and cost recalculated from its trades. Its value keeps the last
 *  known price per share; a holding with no price yet is valued at its latest trade. */
export function withPositionFromTrades(inv: Investment): Investment {
  if (!inv.trades?.length || inv.kind === 'Cash') return inv;
  const p = positionFromTrades(inv.trades);
  const unitValue = inv.units > EPS && inv.currentValue > 0 ? inv.currentValue / inv.units : (p.lastUnitPrice ?? 0);
  return { ...inv, units: p.units, costBasis: p.costBasis, currentValue: r2(p.units * unitValue) };
}

/** A holding's value at the end of day `cutoff` (yyyy-mm-dd), in its own currency.
 *  Without trades: its latest history point on/before that day, else its current value.
 *  With trades: the shares held that day × the latest price known by then. */
export function holdingValueAsOf(inv: Investment, cutoff: string): number {
  const points = (inv.history ?? []).filter((p) => p.date <= cutoff).sort((a, b) => (a.date < b.date ? -1 : 1));
  const lastPoint = points[points.length - 1];
  if (!inv.trades?.length || inv.kind === 'Cash') return lastPoint ? lastPoint.value : inv.currentValue;

  const held = positionFromTrades(inv.trades, cutoff);
  if (held.units <= 0) return 0;
  let unitPrice = held.lastUnitPrice ?? 0;
  if (lastPoint && (!held.lastPriceDate || lastPoint.date >= held.lastPriceDate)) {
    const unitsThen = positionFromTrades(inv.trades, lastPoint.date).units;
    if (unitsThen > 0) unitPrice = lastPoint.value / unitsThen;
  }
  return r2(held.units * unitPrice);
}

// ---------------------------------------------------------------------------
// Currencies a price can be quoted in
// ---------------------------------------------------------------------------

/** Lei per one unit of `ccy` at the given rates. GBX is pence sterling.
 *  Undefined for a currency the app has no rate for. */
export function leiPerUnit(ccy: string | undefined, rates: FxRates): number | undefined {
  const c = (ccy ?? 'RON').toUpperCase();
  if (c === 'RON') return 1;
  if (c === 'GBX') return rates.GBP ? rates.GBP / 100 : undefined;
  const r = rates[c as CurrencyCode];
  return typeof r === 'number' && r > 0 ? r : undefined;
}

/** Convert between two currencies through lei; undefined when either rate is unknown. */
export function convertAmount(amount: number, from: string | undefined, to: string | undefined, rates: FxRates): number | undefined {
  const a = leiPerUnit(from, rates), b = leiPerUnit(to, rates);
  return a && b ? (amount * a) / b : undefined;
}

// ---------------------------------------------------------------------------
// Broker imports
// ---------------------------------------------------------------------------

export interface ImportedInstrument {
  key: string;               // ISIN, else ticker
  isin?: string;
  ticker?: string;
  name: string;
  kind: 'Stock' | 'ETF';
  priceCurrency?: string;
}
export interface ImportedTrade {
  trade: Trade;
  instrument?: string;       // ImportedInstrument.key; undefined for account-level rows (interest on cash)
}
export interface BrokerImport {
  broker: string;
  accountCurrency?: CurrencyCode;
  instruments: ImportedInstrument[];
  trades: ImportedTrade[];
  skipped: Record<string, number>; // broker action → rows not imported
}
export interface ImportOutcome {
  holdings: Investment[];    // new or changed holdings, ready to save
  added: number;             // trades added
  duplicates: number;        // trades that were already there (an earlier import)
  newHoldings: number;
}

/** Fold a broker import into one member's holdings. A trade is matched by id, so the
 *  same file imported twice adds nothing. An instrument is matched to a holding of that
 *  member, or to a holding not assigned to anyone yet (which then becomes theirs). */
export function mergeBrokerImport(existing: Investment[], imp: BrokerImport, owner: string | undefined, newId: () => string): ImportOutcome {
  const accountCurrency = imp.accountCurrency ?? imp.trades[0]?.trade.currency ?? 'EUR';
  const work = new Map<string, Investment>(); // holding id → working copy
  const created = new Set<string>();
  const changed = new Set<string>();
  const get = (inv: Investment) => {
    if (!work.has(inv.id)) work.set(inv.id, { ...inv, trades: [...(inv.trades ?? [])] });
    return work.get(inv.id)!;
  };
  const mineOrFree = (i: Investment) => i.owner === owner || i.owner === undefined;

  const byInstrument = new Map<string, Investment>();
  const holdingFor = (ins: ImportedInstrument): Investment => {
    const hit = byInstrument.get(ins.key);
    if (hit) return hit;
    const matches = existing.filter((i) => (i.kind === 'Stock' || i.kind === 'ETF') && mineOrFree(i) && (
      (ins.isin && i.isin === ins.isin) || (ins.ticker && i.ticker?.toUpperCase() === ins.ticker.toUpperCase())));
    const found = matches.find((i) => i.owner === owner) ?? matches[0];
    let h: Investment;
    if (found) {
      h = get(found);
      if (!found.trades?.length) {
        // A holding typed in by hand becomes trade-based: its numbers now come from the broker.
        if (h.currency !== accountCurrency) h.currentValue = 0;
        h.currency = accountCurrency;
        h.isin = h.isin ?? ins.isin;
        h.quoteCurrency = h.quoteCurrency ?? ins.priceCurrency;
        h.broker = h.broker ?? imp.broker;
      }
    } else {
      h = {
        id: newId(), name: ins.name, ticker: ins.ticker, isin: ins.isin, kind: ins.kind, currency: accountCurrency,
        quoteCurrency: ins.priceCurrency, broker: imp.broker, owner, units: 0, costBasis: 0, currentValue: 0, history: [], trades: [],
      };
      work.set(h.id, h); created.add(h.id);
    }
    byInstrument.set(ins.key, h);
    return h;
  };

  let cash: Investment | undefined;
  const cashHolding = (): Investment => {
    if (cash) return cash;
    const found = existing.find((i) => i.kind === 'Cash' && i.broker === imp.broker && i.owner === owner);
    if (found) cash = get(found);
    else {
      cash = {
        id: newId(), name: `${imp.broker} cash`, kind: 'Cash', currency: accountCurrency, broker: imp.broker, owner,
        units: 0, costBasis: 0, currentValue: 0, history: [], trades: [],
      };
      work.set(cash.id, cash); created.add(cash.id);
    }
    return cash;
  };

  const instruments = new Map(imp.instruments.map((i) => [i.key, i] as const));
  let added = 0, duplicates = 0;
  for (const { trade, instrument } of imp.trades) {
    const ins = instrument ? instruments.get(instrument) : undefined;
    if (instrument && !ins) continue;
    const h = ins ? holdingFor(ins) : cashHolding();
    if (h.trades!.some((t) => t.id === trade.id)) { duplicates++; continue; }
    h.trades!.push(trade);
    added++; changed.add(h.id);
  }

  const out: Investment[] = [];
  for (const h of work.values()) {
    const claimed = h.owner === undefined && owner !== undefined;
    if (claimed) h.owner = owner;
    if (!changed.has(h.id) && !claimed) continue;
    h.trades = sortTrades(h.trades ?? []);
    out.push(withPositionFromTrades(h));
  }
  return { holdings: out, added, duplicates, newHoldings: [...created].filter((id) => changed.has(id)).length };
}

/** One line for the person who imported: what was added and what was left out. */
export function describeImport(o: ImportOutcome, skipped: Record<string, number>): string {
  const parts: string[] = [];
  if (o.added) {
    const holdings = o.holdings.length;
    parts.push(`Added ${o.added} trade${o.added === 1 ? '' : 's'} across ${holdings} holding${holdings === 1 ? '' : 's'}${o.newHoldings ? ` (${o.newHoldings} new)` : ''}.`);
  } else parts.push('Nothing new to add.');
  if (o.duplicates) parts.push(`${o.duplicates} ${o.duplicates === 1 ? 'was' : 'were'} already imported.`);
  const left = Object.entries(skipped).sort((a, b) => b[1] - a[1]);
  if (left.length) parts.push(`Not imported: ${left.map(([a, n]) => `${n} × ${a}`).join(', ')}.`);
  return parts.join(' ');
}
