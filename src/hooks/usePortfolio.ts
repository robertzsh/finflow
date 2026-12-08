import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import { useToday } from '@/hooks/useToday';
import { investmentAllocation, investmentHistory } from '@/lib/finance';
import { isClosed, describeImport } from '@/lib/portfolio';
import { isTrading212CSV, parseTrading212CSV } from '@/lib/t212';
import { parseInvestmentsCSV } from '@/lib/export';
import type { InvestmentKind } from '@/types';

export const LIVE_KINDS = new Set<InvestmentKind>(['Stock', 'ETF', 'Crypto']);
const PRICES_TS = 'ff-prices-ts';

export interface PersonOption { id: string; label: string }
export interface ImportResult { ok: boolean; message: string }

/** What the Investments page shows, for both skins: whose portfolio is in view (the
 *  household's or one member's), its holdings, allocation and history, live prices and
 *  the broker import. */
export function usePortfolio() {
  const { investments, settings, members, userId, cloud, authed, refreshPrices, importBrokerTrades, importInvestments } = useStore();
  const today = useToday();
  const fx = settings.fxRates;

  // Whose portfolio: 'household' or a member id. Only offered when there are two members.
  const showPeople = members.length > 1;
  const [person, setPerson] = useState<string>('household');
  const nameOf = (id?: string) => (!id ? 'Unassigned' : id === userId ? 'You' : members.find((m) => m.id === id)?.name ?? 'Member');
  const people: PersonOption[] = [{ id: 'household', label: 'Household' }, ...members.map((m) => ({ id: m.id, label: nameOf(m.id) }))];
  const owners: PersonOption[] = members.map((m) => ({ id: m.id, label: nameOf(m.id) }));
  const personLabel = person === 'household' ? (showPeople ? 'Household' : settings.name || 'You') : nameOf(person);

  const inView = useMemo(() => (person === 'household' ? investments : investments.filter((i) => i.owner === person)),
    [investments, person]);
  const open = useMemo(() => inView.filter((i) => !isClosed(i)), [inView]);
  const closedCount = inView.length - open.length;
  const [showClosed, setShowClosed] = useState(false);
  const listed = showClosed ? inView : open;

  const alloc = useMemo(() => investmentAllocation(open, fx), [open, fx]);
  const history = useMemo(() => investmentHistory(inView, fx, today), [inView, fx, today]);
  const allocTotal = alloc.reduce((a, b) => a + b.value, 0);
  const unassigned = showPeople ? investments.filter((i) => !i.owner).length : 0;

  const hasLive = investments.some((i) => LIVE_KINDS.has(i.kind) && i.ticker);
  const needsKey = investments.some((i) => (i.kind === 'Stock' || i.kind === 'ETF') && i.ticker) && !settings.finnhubKey;
  const refresh = () => { try { localStorage.setItem(PRICES_TS, String(Date.now())); } catch { /* ignore */ } void refreshPrices(); };

  // Refresh live prices on open, at most once an hour, so the free APIs aren't hammered.
  useEffect(() => {
    if (!hasLive) return;
    try { if (Date.now() - Number(localStorage.getItem(PRICES_TS) || 0) > 60 * 60 * 1000) refresh(); } catch { /* ignore */ }
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A broker import belongs to one member: the one in view, else whoever is signed in.
  const importOwner = person !== 'household' ? person : (userId ?? undefined);
  async function importFile(file: File, owner = importOwner): Promise<ImportResult> {
    const text = await file.text();
    if (isTrading212CSV(text)) {
      const imp = parseTrading212CSV(text);
      if (!imp.trades.length) return { ok: false, message: 'No trades found in that file. Export your Trading 212 history with the full period selected.' };
      const outcome = importBrokerTrades(imp, cloud && authed ? owner : undefined);
      return { ok: true, message: describeImport(outcome, imp.skipped) + (outcome.added ? ' Tap Refresh for live prices.' : '') };
    }
    const holdings = parseInvestmentsCSV(text);
    if (!holdings.length) return { ok: false, message: 'No holdings found in that CSV. In Trading 212, go to History → Export and import that file.' };
    return { ok: true, message: `Imported ${importInvestments(holdings, cloud && authed ? owner : undefined)} holdings. Tap Refresh to pull live prices.` };
  }

  return {
    person, setPerson, people, owners, showPeople, nameOf, personLabel,
    inView, listed, closedCount, showClosed, setShowClosed, unassigned,
    alloc, allocTotal, history, hasLive, needsKey, refresh, importOwner, importFile,
  };
}
