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
  lastUnitPrice?: number;   // price per share of the latest buy or sell, in the account currency
  lastPriceDate?: string;
  unmatchedUnits: number;   // shares sold that no imported buy explains (the history starts too late)
}

/** Walk a holding's trades (up to and including `upTo`, yyyy-mm-dd) with the average-cost
 *  method. `amount` gives a buy's or sell's cash in the holding's currency (default: as stored). */
export function positionFromTrades(trades: Trade[], upTo?: string, amount: (t: Trade) => number = (t) => t.total): Position {
  let units = 0, cost = 0, realized = 0, unmatched = 0;
  let lastUnitPrice: number | undefined, lastPriceDate: string | undefined;
  for (const t of sortTrades(trades)) {
    if (upTo && t.date > upTo) break;
    const u = t.units ?? 0;
    if (t.kind === 'buy') {
      const paid = amount(t);
      units += u; cost += paid;
      if (u > 0) { lastUnitPrice = paid / u; lastPriceDate = t.date; }
    } else if (t.kind === 'sell') {
      const got = amount(t);
      const sold = Math.min(u, units);
      if (u - units > EPS) unmatched += u - units;
      const avg = units > EPS ? cost / units : 0;
      realized += got - avg * sold;
      cost -= avg * sold; units -= sold;
      if (units < EPS) { units = 0; cost = 0; }
      if (u > 0) { lastUnitPrice = got / u; lastPriceDate = t.date; }
    } else if (t.kind === 'split') {
      // A split arrives as a "close" (old shares out) and an "open" (new shares in): the cost stays.
      units = Math.max(0, units + u);
    }
  }
  if (units < EPS) { units = 0; cost = 0; }
  return { units: r8(units), costBasis: r2(cost), realized: r2(realized), lastUnitPrice, lastPriceDate, unmatchedUnits: r8(unmatched) };
}

/** True for a holding whose trades have sold every share. It is kept for the tax summary. */
export function isClosed(inv: Investment): boolean {
  return inv.kind !== 'Cash' && inv.units <= 0 && !!inv.trades?.some((t) => t.kind === 'sell') && !missingEarlierTrades(inv);
}

/** True when a holding's imported history starts too late: it has sales or dividends but
 *  not the buys behind them (shares bought before the oldest file imported). */
export function missingEarlierTrades(inv: Investment): boolean {
  if (inv.kind === 'Cash' || !inv.trades?.length) return false;
  if (!inv.trades.some((t) => t.kind === 'buy')) return true;
  return positionFromTrades(inv.trades).unmatchedUnits > 0;
}

/** The holding with units and cost recalculated from its trades. Its value keeps the last
 *  known price per share; a holding with no price yet is valued at its latest trade.
 *  A trade paid in another currency is converted at `rates` (today's), when given. */
export function withPositionFromTrades(inv: Investment, rates?: FxRates): Investment {
  if (!inv.trades?.length || inv.kind === 'Cash') return inv;
  const ccy = inv.currency;
  const p = positionFromTrades(inv.trades, undefined, (t) =>
    (!rates || !ccy || t.currency === ccy ? t.total : convertAmount(t.total, t.currency, ccy, rates) ?? t.total));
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
  currency?: CurrencyCode;   // the account currency its buys and sells were paid in
}
export interface ImportedTrade {
  trade: Trade;
  instrument?: string;       // ImportedInstrument.key; undefined for account-level rows (interest on cash)
}
export interface BrokerImport {
  broker: string;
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
 *  member, or to a holding not assigned to anyone yet (which then becomes theirs).
 *  A holding is kept in the currency its shares were paid in; cash gets one holding per currency. */
export function mergeBrokerImport(existing: Investment[], imp: BrokerImport, owner: string | undefined, newId: () => string, rates?: FxRates): ImportOutcome {
  const firstCurrency = new Map<string, CurrencyCode>();
  for (const { trade, instrument } of imp.trades) if (instrument && !firstCurrency.has(instrument)) firstCurrency.set(instrument, trade.currency);
  // The currency its shares were paid in; for one with only dividends in this file (bought
  // earlier), the share's own currency, so the buys imported later fit in.
  const ownCurrency = (c?: string) => (c === 'RON' || c === 'EUR' || c === 'USD' || c === 'GBP' ? c : undefined);
  const currencyOf = (ins: ImportedInstrument): CurrencyCode => ins.currency ?? ownCurrency(ins.priceCurrency) ?? firstCurrency.get(ins.key) ?? 'EUR';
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
        // A holding typed in by hand becomes trade-based: its numbers now come from the broker,
        // and it's valued at its latest trade until the next price refresh.
        h.currency = currencyOf(ins);
        h.currentValue = 0;
        h.history = [];
        h.isin = h.isin ?? ins.isin;
        h.quoteCurrency = h.quoteCurrency ?? ins.priceCurrency;
        h.broker = h.broker ?? imp.broker;
      } else if (ins.currency && !found.trades.some((t) => t.kind === 'buy' || t.kind === 'sell')) {
        h.currency = ins.currency; // its first buys arrive: keep it in the currency they were paid in
      }
    } else {
      h = {
        id: newId(), name: ins.name, ticker: ins.ticker, isin: ins.isin, kind: ins.kind, currency: currencyOf(ins),
        quoteCurrency: ins.priceCurrency, broker: imp.broker, owner, units: 0, costBasis: 0, currentValue: 0, history: [], trades: [],
      };
      work.set(h.id, h); created.add(h.id);
    }
    byInstrument.set(ins.key, h);
    return h;
  };

  const cash = new Map<CurrencyCode, Investment>();
  const cashHolding = (ccy: CurrencyCode): Investment => {
    const hit = cash.get(ccy);
    if (hit) return hit;
    const found = existing.find((i) => i.kind === 'Cash' && i.broker === imp.broker && i.owner === owner && (i.currency ?? 'RON') === ccy);
    let h: Investment;
    if (found) h = get(found);
    else {
      h = {
        id: newId(), name: `${imp.broker} cash (${ccy})`, kind: 'Cash', currency: ccy, broker: imp.broker, owner,
        units: 0, costBasis: 0, currentValue: 0, history: [], trades: [],
      };
      work.set(h.id, h); created.add(h.id);
    }
    cash.set(ccy, h);
    return h;
  };

  const instruments = new Map(imp.instruments.map((i) => [i.key, i] as const));
  let added = 0, duplicates = 0;
  for (const { trade, instrument } of imp.trades) {
    const ins = instrument ? instruments.get(instrument) : undefined;
    if (instrument && !ins) continue;
    const h = ins ? holdingFor(ins) : cashHolding(trade.currency);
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
    out.push(withPositionFromTrades(h, rates));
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
  const early = o.holdings.filter(missingEarlierTrades).length;
  if (early) parts.push(`${early} holding${early === 1 ? ' has' : 's have'} sales or dividends from shares bought before this file: import your earlier years too, so their shares and cost are complete.`);
  const left = Object.entries(skipped).sort((a, b) => b[1] - a[1]);
  if (left.length) parts.push(`Not imported: ${left.map(([a, n]) => `${n} × ${a}`).join(', ')}.`);
  return parts.join(' ');
}
