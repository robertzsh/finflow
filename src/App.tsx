import { useEffect, useState, lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { useStore } from '@/store/useStore';
import { Sidebar, MobileNav } from '@/components/layout/Sidebar';
import { Topbar } from '@/components/layout/Topbar';
import { CommandPalette } from '@/components/CommandPalette';
import { TransactionModal } from '@/components/TransactionModal';
import { LockScreen } from '@/components/LockScreen';
import { Onboarding } from '@/components/Onboarding';
import { Auth } from '@/components/Auth';
import { InstallPrompt } from '@/components/InstallPrompt';
import { UpdateToast } from '@/components/UpdateToast';
import { useHotkey } from '@/hooks/useHotkeys';
import { useIdleLock } from '@/hooks/useIdleLock';
import { setInsightCurrency } from '@/lib/insights';
import { currencySymbol, localDateKey } from '@/lib/format';
import { useToday } from '@/hooks/useToday';
import { useAura } from '@/aura/useAura';
import type { AuraGate } from '@/aura/AuraApp';

// Route pages are lazy-loaded so each one is its own chunk — the initial load only
// pulls the dashboard, not every screen (and their charts) up front.
const Dashboard = lazy(() => import('@/features/dashboard/Dashboard'));
const Transactions = lazy(() => import('@/features/transactions/Transactions'));
const Goals = lazy(() => import('@/features/goals/Goals'));
const Savings = lazy(() => import('@/features/savings/Savings'));
const Budgets = lazy(() => import('@/features/budgets/Budgets'));
const Investments = lazy(() => import('@/features/investments/Investments'));
const Calendar = lazy(() => import('@/features/calendar/Calendar'));
const Schedule = lazy(() => import('@/features/schedule/Schedule'));
const Reports = lazy(() => import('@/features/reports/Reports'));
const SettingsPage = lazy(() => import('@/features/settings/Settings'));
// The Pink Aura skin is its own UI (src/aura), loaded only when that theme is on.
const AuraApp = lazy(() => import('@/aura/AuraApp'));

function PageLoader() {
  return <div className="flex items-center justify-center py-24 text-white/40 text-sm">Loading…</div>;
}

export default function App() {
  const { ready, init, locked, settings, cloud, authed, authReady } = useStore();
  const privacy = useStore((s) => s.privacy);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);

  useEffect(() => { init(); }, [init]);
  useEffect(() => { setInsightCurrency(currencySymbol(settings.currency)); }, [settings.currency]);

  // Refresh exchange rates at most once every 12h.
  const refreshRates = useStore((s) => s.refreshRates);
  useEffect(() => {
    if (!ready) return;
    try {
      const last = Number(localStorage.getItem('finflow-rates-ts') || 0);
      if (Date.now() - last > 12 * 60 * 60 * 1000) {
        refreshRates().then((ok) => { if (ok) localStorage.setItem('finflow-rates-ts', String(Date.now())); });
      }
    } catch { /* ignore */ }
  }, [ready, refreshRates]);

  // Once data is loaded, auto-post any recurring bills whose date has passed
  // (and queue variable-amount ones for confirmation). Re-runs when the tx set changes.
  const runRecurringPosting = useStore((s) => s.runRecurringPosting);
  const txCount = useStore((s) => s.transactions.length);
  useEffect(() => {
    if (ready && (!cloud || authed)) {
      try { runRecurringPosting(); } catch (e) { console.warn('recurring posting skipped', e); }
    }
  }, [ready, cloud, authed, txCount, runRecurringPosting]);

  // Same for savings auto-save rules (idempotent per pot + month).
  const runAutoSave = useStore((s) => s.runAutoSave);
  const potCount = useStore((s) => s.savingsPots.length);
  useEffect(() => {
    if (ready && (!cloud || authed)) {
      try { runAutoSave(); } catch (e) { console.warn('auto-save skipped', e); }
    }
  }, [ready, cloud, authed, potCount, runAutoSave]);

  // And for planned events set to log themselves (idempotent: deterministic transaction ids).
  // Re-runs when an event changes and when the day rolls over in a long-open PWA.
  const runPlannedPosting = useStore((s) => s.runPlannedPosting);
  const plannedEvents = useStore((s) => s.plannedEvents);
  const todayKey = localDateKey(useToday());
  useEffect(() => {
    if (ready && (!cloud || authed)) {
      try { runPlannedPosting(); } catch (e) { console.warn('planned posting skipped', e); }
    }
  }, [ready, cloud, authed, plannedEvents, todayKey, runPlannedPosting]);

  useHotkey('mod+k', (e) => { e.preventDefault(); setPaletteOpen((v) => !v); }, []);
  useHotkey('mod+n', (e) => { e.preventDefault(); setQuickAdd(true); }, []);
  useIdleLock();
  const aura = useAura();

  // Pink Aura: same data and gates, drawn by the aura skin. Dark and Light use the UI below.
  if (aura) {
    const gate: AuraGate = cloud && !authReady ? 'loading'
      : cloud && !authed ? 'auth'
      : !ready ? 'loading'
      : !cloud && !settings.onboarded ? 'onboarding'
      : locked && settings.pinEnabled ? 'locked'
      : 'app';
    return (
      <Suspense fallback={<div className="app-bg min-h-[100dvh]" />}>
        <AuraApp gate={gate} paletteOpen={paletteOpen} setPaletteOpen={setPaletteOpen} quickAdd={quickAdd} setQuickAdd={setQuickAdd} />
      </Suspense>
    );
  }

  // Cloud mode: show a login screen until signed in.
  if (cloud) {
    if (!authReady) {
      return <div className="app-bg min-h-[100dvh] flex items-center justify-center"><div className="animate-pulse text-white/40">Loading FinFlow…</div></div>;
    }
    if (!authed) return <div className="app-bg min-h-[100dvh]"><Auth /></div>;
  }

  if (!ready) {
    return (
      <div className="app-bg min-h-[100dvh] flex items-center justify-center">
        <div className="animate-pulse text-white/40">Loading FinFlow…</div>
      </div>
    );
  }

  // Onboarding only applies to local mode; PIN lock applies in both modes.
  if (!cloud && !settings.onboarded) return <div className="app-bg min-h-[100dvh]"><Onboarding /></div>;
  if (locked && settings.pinEnabled) return <div className="app-bg min-h-[100dvh]"><LockScreen /></div>;

  return (
    <div className="app-bg min-h-[100dvh] flex">
      <Sidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-6 pb-24 lg:pb-8">
        <Topbar onQuickAdd={() => setQuickAdd(true)} onSearch={() => setPaletteOpen(true)} />
        <AnimatePresence mode="wait">
          <Suspense fallback={<PageLoader />}>
          <Routes key={privacy ? 'priv' : 'norm'}>
            <Route path="/" element={<Dashboard onQuickAdd={() => setQuickAdd(true)} />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/goals" element={<Goals />} />
            <Route path="/savings" element={<Savings />} />
            <Route path="/budgets" element={<Budgets />} />
            <Route path="/investments" element={<Investments />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/schedule" element={<Schedule />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </AnimatePresence>
      </main>
      <MobileNav />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onQuickAdd={() => { setPaletteOpen(false); setQuickAdd(true); }} />
      <TransactionModal open={quickAdd} onClose={() => setQuickAdd(false)} />
      <InstallPrompt />
      <UpdateToast />
    </div>
  );
}
