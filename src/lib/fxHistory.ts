// ---------------------------------------------------------------------------
// Daily exchange rates for past dates, for the tax summary: ECB reference rates via
// Frankfurter (free, no key, callable from the browser). BNR's official rate, which the
// declaration asks for, differs from the ECB's by a fraction of a percent; BNR's own
// files can't be fetched from the browser.
// Each year is cached in localStorage; a finished year is fetched once.
// ---------------------------------------------------------------------------

/** One day's ECB rates: units of each currency per 1 EUR. */
export type EcbDay = Record<string, number>;
/** yyyy-mm-dd → that day's rates (business days only). */
export type EcbSeries = Record<string, EcbDay>;

const SYMBOLS = 'RON,USD,GBP,CHF,CAD,DKK,SEK,NOK,PLN,HUF,CZK,JPY';
const cacheKey = (year: number) => `ff_fx_ecb_${year}`;
const FRESH_MS = 12 * 60 * 60 * 1000;

interface Cached { fetchedAt: string; rates: EcbSeries }

function readCache(year: number): Cached | null {
  try { return JSON.parse(localStorage.getItem(cacheKey(year)) || 'null'); } catch { return null; }
}

/** Lei per one unit of `ccy` on one ECB day. GBX is pence sterling. */
function leiOnDay(day: EcbDay, ccy: string): number | undefined {
  const c = ccy.toUpperCase();
  const ron = day.RON;
  if (!ron) return undefined;
  if (c === 'EUR') return ron;
  if (c === 'GBX') return day.GBP ? ron / day.GBP / 100 : undefined;
  return day[c] ? ron / day[c] : undefined;
}

/** A lookup of lei per unit on a date: the last published rate on or before it
 *  (weekends and holidays use the previous business day). Undefined when unknown. */
export function makeEcbLookup(series: EcbSeries): (date: string, ccy: string) => number | undefined {
  const days = Object.keys(series).sort();
  return (date, ccy) => {
    if (ccy.toUpperCase() === 'RON') return 1;
    let lo = 0, hi = days.length - 1, at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (days[mid] <= date) { at = mid; lo = mid + 1; } else hi = mid - 1;
    }
    // Only trust a nearby day: a gap of more than a week means that year wasn't loaded.
    if (at < 0 || (Date.parse(date) - Date.parse(days[at])) > 8 * 86400000) return undefined;
    return leiOnDay(series[days[at]], ccy);
  };
}

async function fetchYear(year: number, now: Date): Promise<EcbSeries | null> {
  const end = year >= now.getFullYear() ? '' : `${year}-12-31`;
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/${year}-01-01..${end}?base=EUR&symbols=${SYMBOLS}`);
    if (!res.ok) return null;
    const data = await res.json() as { rates?: EcbSeries };
    return data.rates && Object.keys(data.rates).length ? data.rates : null;
  } catch { return null; }
}

/** Rates for every day of the given years. Falls back to an older cached copy when
 *  offline; `missing` lists the years with no rates at all. */
export async function loadEcbYears(years: number[], now = new Date()): Promise<{ series: EcbSeries; missing: number[] }> {
  const series: EcbSeries = {};
  const missing: number[] = [];
  for (const year of [...new Set(years)].sort()) {
    const cached = readCache(year);
    const finished = cached && cached.fetchedAt >= `${year + 1}-01-02`; // the year's last rate was out
    const recent = cached && now.getTime() - Date.parse(cached.fetchedAt) < FRESH_MS;
    let rates = cached && (finished || recent) ? cached.rates : null;
    if (!rates) {
      rates = await fetchYear(year, now);
      if (rates) {
        try { localStorage.setItem(cacheKey(year), JSON.stringify({ fetchedAt: now.toISOString(), rates } satisfies Cached)); } catch { /* full */ }
      } else rates = cached?.rates ?? null;
    }
    if (rates) Object.assign(series, rates); else missing.push(year);
  }
  return { series, missing };
}
