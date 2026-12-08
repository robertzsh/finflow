import type { CurrencyCode, Trade, TradeKind } from '@/types';
import { localDateKey } from '@/lib/format';
import type { BrokerImport, ImportedInstrument, ImportedTrade } from '@/lib/portfolio';

// ---------------------------------------------------------------------------
// Trading 212 history export (History → Export → CSV).
// Columns are found by name, so both the current export ("Time (UTC)", "Total" +
// "Currency (Total)") and older ones ("Time", "Total (EUR)") work, whichever optional
// columns were ticked. A multi-currency account mixes currencies row by row (US shares
// bought in USD, their dividends paid out in RON), so each row keeps its own currency.
// Buys, sells, dividends, splits and interest on cash are imported; deposits,
// withdrawals, currency conversions and card spending are counted as not imported.
// ---------------------------------------------------------------------------

export const T212 = 'Trading 212';
const ACCOUNT_CURRENCIES = new Set<string>(['RON', 'EUR', 'USD', 'GBP']);
const ETF_NAME = /\b(etf|ucits|index|s&p|ftse|msci|stoxx|vanguard|ishares|xtrackers|spdr|amundi|invesco|lyxor|wisdomtree|vaneck)\b/i;

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
    } else if (ch === ',' && !quoted) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const num = (s?: string) => {
  const n = parseFloat((s ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// FNV-1a: a stable id for rows the export gives no ID (some dividends, interest).
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The trade's local date and time. A UTC timestamp ("2026-01-02 21:30:00+00:00", or any
 *  time under a "Time (UTC)" header) is moved to this device's time zone, so a trade late
 *  on 31 December counts in the year it happened in Romania. */
function splitTime(raw: string, utc: boolean): { date: string; time?: string } {
  const t = raw.trim();
  const iso = t.match(/^(\d{4}-\d{2}-\d{2})[ T]?(\d{2}:\d{2}(:\d{2})?)?(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (iso && iso[2] && (utc || iso[5])) {
    const at = new Date(`${iso[1]}T${iso[2].length === 5 ? `${iso[2]}:00` : iso[2]}${iso[5] ? iso[5].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2') : 'Z'}`);
    if (!Number.isNaN(at.getTime())) return { date: localDateKey(at), time: `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}` };
  }
  if (iso) return { date: iso[1], time: iso[2] };
  const dmy = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*(\d{2}:\d{2}(:\d{2})?)?/);
  if (dmy) return { date: `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`, time: dmy[4] };
  return { date: t.slice(0, 10) };
}

function classify(action: string): { kind: TradeKind; out?: boolean } | null {
  const a = action.toLowerCase();
  if (a.includes('split')) return { kind: 'split', out: a.includes('close') };
  if (a.includes('return of capital')) return null;
  if (a.startsWith('dividend')) return { kind: 'dividend' };
  if (a.includes('interest')) return { kind: 'interest' };
  if (/\bbuy\b/.test(a)) return { kind: 'buy' };
  if (/\bsell\b/.test(a)) return { kind: 'sell' };
  return null;
}

function headerOf(text: string): string[] {
  const first = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '';
  return splitCsvLine(first).map((h) => h.toLowerCase());
}

const isTimeCol = (h: string) => h === 'time' || /^time \(/.test(h);
const isTotalCol = (h: string) => h === 'total' || /^total \([a-z]{3}\)$/.test(h);

/** True when the text looks like a Trading 212 history export. */
export function isTrading212CSV(text: string): boolean {
  const h = headerOf(text);
  return h.includes('action') && h.some(isTimeCol) && h.some(isTotalCol);
}

export function parseTrading212CSV(text: string): BrokerImport {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const header = headerOf(text);
  const col = (name: string) => header.indexOf(name);
  const iAction = col('action'), iTime = header.findIndex(isTimeCol), iIsin = col('isin'), iTicker = col('ticker'), iName = col('name'), iId = col('id');
  const utc = /utc/.test(header[iTime] ?? '');
  const iShares = col('no. of shares'), iPrice = col('price / share'), iPriceCcy = col('currency (price / share)');
  const iTotal = header.findIndex(isTotalCol);
  const iTotalCcy = col('currency (total)');
  const iWht = col('withholding tax'), iWhtCcy = col('currency (withholding tax)');
  const totalCcyInHeader = header[iTotal]?.match(/\(([a-z]{3})\)/)?.[1]?.toUpperCase();

  const instruments = new Map<string, ImportedInstrument>();
  const trades: ImportedTrade[] = [];
  const skipped: Record<string, number> = {};
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  const seenIds = new Map<string, number>();

  for (let r = 1; r < lines.length; r++) {
    const c = splitCsvLine(lines[r]);
    const cell = (i: number) => (i >= 0 ? c[i] ?? '' : '');
    const action = cell(iAction);
    const cls = classify(action);
    if (!cls) { skip(action || 'Unknown'); continue; }

    const currency = (cell(iTotalCcy) || totalCcyInHeader || '').toUpperCase();
    if (!ACCOUNT_CURRENCIES.has(currency)) { skip(`${action} in ${currency || 'unknown currency'}`); continue; }

    const isin = cell(iIsin) || undefined;
    const ticker = cell(iTicker) || undefined;
    const key = isin ?? ticker;
    if (cls.kind !== 'interest' && !key) { skip(action); continue; }

    const { date, time } = splitTime(cell(iTime), utc);
    const shares = Math.abs(num(cell(iShares)));
    const total = Math.abs(num(cell(iTotal)));

    const rawId = cell(iId);
    const baseId = `t212-${rawId || hash([action, cell(iTime), key ?? '', shares, total].join('|'))}`;
    const n = seenIds.get(baseId) ?? 0;
    seenIds.set(baseId, n + 1);
    const id = n ? `${baseId}-${n}` : baseId;

    const trade: Trade = { id, date, time, kind: cls.kind, total, currency: currency as CurrencyCode };
    if (cls.kind === 'buy' || cls.kind === 'sell') trade.units = shares;
    if (cls.kind === 'split') { trade.units = cls.out ? -shares : shares; trade.total = 0; }
    const price = num(cell(iPrice));
    const priceCurrency = cell(iPriceCcy).toUpperCase() || undefined;
    if (price && cls.kind !== 'interest') { trade.price = price; trade.priceCurrency = priceCurrency; }
    if (cls.kind === 'dividend') {
      const withheld = Math.abs(num(cell(iWht)));
      if (withheld) { trade.withheld = withheld; trade.withheldCurrency = (cell(iWhtCcy) || priceCurrency || currency).toUpperCase(); }
    }

    if (key && cls.kind !== 'interest') {
      const name = cell(iName) || ticker || key;
      const known = instruments.get(key);
      const traded = cls.kind === 'buy' || cls.kind === 'sell';
      if (!known) {
        instruments.set(key, {
          key, isin, ticker, name, kind: ETF_NAME.test(name) ? 'ETF' : 'Stock',
          priceCurrency, currency: traded ? (currency as CurrencyCode) : undefined,
        });
      } else if (traded) {
        // A trade's price currency is the listing's; a dividend's per-share currency only stands in for it.
        if (!known.currency) known.priceCurrency = priceCurrency ?? known.priceCurrency;
        known.currency = known.currency ?? (currency as CurrencyCode);
      } else known.priceCurrency = known.priceCurrency ?? priceCurrency;
      trades.push({ trade, instrument: key });
    } else trades.push({ trade });
  }

  return { broker: T212, instruments: [...instruments.values()], trades, skipped };
}
