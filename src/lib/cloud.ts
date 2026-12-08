import { supabase } from './supabase';
import type {
  Transaction, Budget, Goal, Investment, Category, InvestmentPoint, SavingsPot, PlannedEvent, Trade,
} from '@/types';

// ---------------------------------------------------------------------------
// Mappers: app objects (camelCase) <-> database rows (snake_case)
// ---------------------------------------------------------------------------
const rowToTx = (r: any): Transaction => ({
  id: r.id, type: r.type, amount: Number(r.amount), categoryId: r.category_id,
  merchant: r.merchant, method: r.method, date: r.date, notes: r.notes ?? '',
  recurring: !!r.recurring, frequency: r.frequency ?? undefined, receipt: r.receipt ?? undefined,
  variableAmount: r.variable_amount ?? undefined, auto: r.auto ?? undefined, recurrenceKey: r.recurrence_key ?? undefined,
  origCurrency: r.orig_currency ?? undefined, origAmount: r.orig_amount != null ? Number(r.orig_amount) : undefined,
  createdAt: r.created_at ?? '', createdBy: r.created_by ?? undefined,
});
// Columns added by later migrations. Sending them to a project whose DB hasn't run
// migration_recurring.sql fails the whole upsert, so we only include a column when it
// actually carries a value — a plain transaction then persists even on the old schema.
const TX_OPTIONAL_COLS = ['variable_amount', 'auto', 'recurrence_key', 'orig_currency', 'orig_amount'];
const txToRow = (t: Transaction, householdId: string, uid: string) => {
  const row: Record<string, any> = {
    id: t.id, household_id: householdId, created_by: t.createdBy ?? uid, type: t.type,
    amount: t.amount, category_id: t.categoryId, merchant: t.merchant, method: t.method,
    date: t.date, notes: t.notes ?? '', recurring: t.recurring,
    frequency: t.frequency ?? null, receipt: t.receipt ?? null,
  };
  if (t.variableAmount != null) row.variable_amount = t.variableAmount;
  if (t.auto != null) row.auto = t.auto;
  if (t.recurrenceKey != null) row.recurrence_key = t.recurrenceKey;
  if (t.origCurrency != null) row.orig_currency = t.origCurrency;
  if (t.origAmount != null) row.orig_amount = t.origAmount;
  return row;
};

const rowToBudget = (r: any): Budget => ({ id: r.id, categoryId: r.category_id, amount: Number(r.amount), month: r.month ?? 'all' });
const budgetToRow = (b: Budget, h: string) => ({ id: b.id, household_id: h, category_id: b.categoryId, amount: b.amount, month: b.month });

const rowToGoal = (r: any): Goal => ({ id: r.id, name: r.name, target: Number(r.target), saved: Number(r.saved), monthlyContribution: Number(r.monthly_contribution), color: r.color, icon: r.icon, currency: r.currency ?? undefined, owner: r.owner ?? undefined, contributions: (r.contributions ?? []) as any, createdAt: r.created_at ?? '' });
const goalToRow = (g: Goal, h: string) => ({ id: g.id, household_id: h, name: g.name, target: g.target, saved: g.saved, monthly_contribution: g.monthlyContribution, color: g.color, icon: g.icon, currency: g.currency ?? null, owner: g.owner ?? null, contributions: g.contributions ?? [], created_at: g.createdAt || null });

const rowToInv = (r: any): Investment => ({
  id: r.id, name: r.name, ticker: r.ticker ?? undefined, kind: r.kind, currency: r.currency ?? undefined,
  units: Number(r.units), costBasis: Number(r.cost_basis), currentValue: Number(r.current_value), history: (r.history ?? []) as InvestmentPoint[],
  owner: r.owner ?? undefined, isin: r.isin ?? undefined, quoteCurrency: r.quote_currency ?? undefined, broker: r.broker ?? undefined,
  trades: r.trades?.length ? (r.trades as Trade[]) : undefined,
});
// owner/isin/quote_currency/broker/trades come from migration_portfolio.sql. They're always
// sent (so clearing an owner reaches the DB); an older DB gets them stripped via OPTIONAL_COLS.
const invToRow = (i: Investment, h: string) => ({
  id: i.id, household_id: h, name: i.name, ticker: i.ticker ?? null, kind: i.kind, currency: i.currency ?? null,
  units: i.units, cost_basis: i.costBasis, current_value: i.currentValue, history: i.history,
  owner: i.owner ?? null, isin: i.isin ?? null, quote_currency: i.quoteCurrency ?? null, broker: i.broker ?? null, trades: i.trades ?? [],
});

const rowToCat = (r: any): Category => ({ id: r.id, name: r.name, kind: r.kind, icon: r.icon, color: r.color, emoji: r.emoji ?? undefined, parent: r.parent ?? undefined, custom: r.custom ?? false, recurring: r.recurring ?? undefined });
const catToRow = (c: Category, h: string) => {
  const row: Record<string, any> = { id: c.id, household_id: h, name: c.name, kind: c.kind, icon: c.icon, color: c.color, emoji: c.emoji ?? null, parent: c.parent ?? null, custom: c.custom ?? false };
  if (c.recurring != null) row.recurring = c.recurring;
  return row;
};

const rowToPot = (r: any): SavingsPot => ({
  id: r.id, name: r.name, icon: r.icon, color: r.color, currency: r.currency ?? undefined, owner: r.owner ?? undefined,
  startBalance: Number(r.start_balance ?? 0), movements: (r.movements ?? []) as any, autoSave: r.auto_save ?? undefined,
  createdAt: r.created_at ?? '', createdBy: r.created_by ?? undefined,
});
const potToRow = (p: SavingsPot, h: string, uid: string) => {
  const row: Record<string, any> = {
    id: p.id, household_id: h, name: p.name, icon: p.icon, color: p.color, currency: p.currency ?? null, owner: p.owner ?? null,
    start_balance: p.startBalance, movements: p.movements, created_at: p.createdAt || null, created_by: p.createdBy ?? uid,
  };
  if (p.autoSave != null) row.auto_save = p.autoSave;
  return row;
};

const rowToEvent = (r: any): PlannedEvent => ({
  id: r.id, title: r.title, date: r.date, time: r.time ?? undefined, categoryId: r.category_id ?? undefined,
  amount: r.amount != null ? Number(r.amount) : undefined, currency: r.currency ?? undefined, payer: r.payer ?? undefined,
  repeat: r.repeat ?? undefined, until: r.until ?? undefined, autoLog: r.auto_log || undefined,
  remindDays: (r.remind_days ?? []) as number[], done: (r.done ?? {}) as Record<string, string>,
  notes: r.notes ?? undefined, createdAt: r.created_at ?? '', createdBy: r.created_by ?? undefined,
});
const eventToRow = (e: PlannedEvent, h: string, uid: string) => ({
  id: e.id, household_id: h, title: e.title, date: e.date, time: e.time ?? null, category_id: e.categoryId ?? null,
  amount: e.amount ?? null, currency: e.currency ?? null, payer: e.payer ?? null,
  repeat: e.repeat ?? null, until: e.until ?? null, auto_log: !!e.autoLog,
  remind_days: e.remindDays ?? [], done: e.done ?? {},
  notes: e.notes ?? null, created_at: e.createdAt || null, created_by: e.createdBy ?? uid,
});

export type Table = 'transactions' | 'budgets' | 'goals' | 'investments' | 'categories' | 'savings_pots' | 'planned_events';
const TO_ROW: Record<Table, (o: any, h: string, uid: string) => any> = {
  transactions: (o, h, uid) => txToRow(o, h, uid),
  budgets: (o, h) => budgetToRow(o, h),
  goals: (o, h) => goalToRow(o, h),
  investments: (o, h) => invToRow(o, h),
  categories: (o, h) => catToRow(o, h),
  savings_pots: (o, h, uid) => potToRow(o, h, uid),
  planned_events: (o, h, uid) => eventToRow(o, h, uid),
};

const MAPPERS: Record<Table, (r: any) => any> = {
  transactions: rowToTx, budgets: rowToBudget, goals: rowToGoal, investments: rowToInv, categories: rowToCat, savings_pots: rowToPot, planned_events: rowToEvent,
};

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export async function signUp(email: string, password: string, name: string) {
  if (!supabase) throw new Error('Cloud disabled');
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name } } });
  if (error) throw error;
  return data;
}
export async function signIn(email: string, password: string) {
  if (!supabase) throw new Error('Cloud disabled');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}
export async function signOut() { await supabase?.auth.signOut(); }

export async function getUserId(): Promise<string | null> {
  const { data } = await supabase!.auth.getSession();
  return data.session?.user.id ?? null;
}
export function onAuthChange(cb: (userId: string | null) => void) {
  return supabase!.auth.onAuthStateChange((_e, session) => cb(session?.user.id ?? null));
}

// ---------------------------------------------------------------------------
// Push notification subscriptions (daily reminders)
// ---------------------------------------------------------------------------
export interface PushPref {
  hours: number[]; tz: string; enabled: boolean;
  eventsEnabled: boolean;   // reminders about planned events (on unless switched off)
  eventHour: number;        // local hour those are sent at
}
export async function savePushSubscription(s: { endpoint: string; p256dh: string; auth: string; hours: number[]; tz: string }) {
  const uid = await getUserId();
  if (!uid) return;
  let householdId: string | null = null;
  try { householdId = (await getProfile(uid)).householdId; } catch { /* ignore */ }
  const { error } = await supabase!.from('push_subscriptions').upsert(
    { user_id: uid, household_id: householdId, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, hours: s.hours, tz: s.tz, enabled: true },
    { onConflict: 'endpoint' },
  );
  if (error) throw error;
}
export async function updatePushPref(endpoint: string, patch: Partial<Pick<PushPref, 'hours' | 'tz' | 'enabled'>>) {
  await supabase!.from('push_subscriptions').update(patch).eq('endpoint', endpoint);
}
export async function removePushSubscription(endpoint: string) {
  await supabase!.from('push_subscriptions').delete().eq('endpoint', endpoint);
}
export async function getPushPref(endpoint: string): Promise<PushPref | null> {
  const q = (cols: string) => supabase!.from('push_subscriptions').select(cols).eq('endpoint', endpoint).maybeSingle();
  let { data, error }: { data: any; error: any } = await q('hours, tz, enabled, events_enabled, event_hour');
  // events_enabled / event_hour come from migration_planned_events.sql — fall back if it hasn't run
  if (error) ({ data } = await q('hours, tz, enabled'));
  return data ? {
    hours: data.hours ?? [], tz: data.tz, enabled: data.enabled,
    eventsEnabled: data.events_enabled ?? true, eventHour: data.event_hour ?? 9,
  } : null;
}
/** Per-device settings for planned-event reminders. False when the DB hasn't been migrated yet. */
export async function updateEventPushPref(endpoint: string, patch: { eventsEnabled?: boolean; eventHour?: number }): Promise<boolean> {
  const row: Record<string, any> = {};
  if (patch.eventsEnabled !== undefined) row.events_enabled = patch.eventsEnabled;
  if (patch.eventHour !== undefined) row.event_hour = patch.eventHour;
  if (!Object.keys(row).length) return true;
  const { error } = await supabase!.from('push_subscriptions').update(row).eq('endpoint', endpoint);
  return !error;
}

// ---------------------------------------------------------------------------
// Profile / household
// ---------------------------------------------------------------------------
export interface Member { id: string; name: string; openingBalance: number; salary: number; vouchers: number; savingsTarget: number }
export async function getProfile(uid: string) {
  const { data, error } = await supabase!.from('profiles').select('name, household_id').eq('id', uid).single();
  if (error) throw error;
  return { name: data.name as string, householdId: data.household_id as string };
}
export async function setOpeningBalance(uid: string, amount: number): Promise<boolean> {
  try {
    const { error } = await supabase!.from('profiles').update({ opening_balance: amount }).eq('id', uid);
    return !error;
  } catch { return false; }
}
export async function setIncome(uid: string, patch: { salary?: number; vouchers?: number; savingsTarget?: number }): Promise<boolean> {
  const row: any = {};
  if (patch.salary !== undefined) row.salary = patch.salary;
  if (patch.vouchers !== undefined) row.vouchers = patch.vouchers;
  if (patch.savingsTarget !== undefined) row.savings_target = patch.savingsTarget;
  if (!Object.keys(row).length) return true;
  try {
    const { error } = await supabase!.from('profiles').update(row).eq('id', uid);
    return !error;
  } catch { return false; }
}
export async function getHousehold(householdId: string) {
  const { data, error } = await supabase!.from('households').select('name, invite_code, currency, fx_rates').eq('id', householdId).single();
  if (error) throw error;
  return {
    name: data.name as string,
    inviteCode: data.invite_code as string,
    currency: (data.currency ?? 'RON') as string,
    fxRates: (data.fx_rates ?? null) as Record<string, number> | null,
  };
}
export async function setHouseholdSettings(householdId: string, patch: { currency?: string; fxRates?: Record<string, number> }): Promise<boolean> {
  const row: any = {};
  if (patch.currency) row.currency = patch.currency;
  if (patch.fxRates) row.fx_rates = patch.fxRates;
  if (!Object.keys(row).length) return true;
  try {
    const { error } = await supabase!.from('households').update(row).eq('id', householdId);
    return !error;
  } catch { return false; }
}
export async function getMembers(householdId: string): Promise<Member[]> {
  const cols = 'id, name, opening_balance, salary, vouchers';
  let { data, error }: { data: any[] | null; error: any } = await supabase!.from('profiles').select(`${cols}, savings_target`).eq('household_id', householdId);
  // savings_target comes from a later migration — fall back if the DB doesn't have it yet
  if (error && isMissingColumn(error.message)) ({ data, error } = await supabase!.from('profiles').select(cols).eq('household_id', householdId));
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ id: r.id, name: r.name ?? 'Member', openingBalance: Number(r.opening_balance ?? 0), salary: Number(r.salary ?? 0), vouchers: Number(r.vouchers ?? 0), savingsTarget: Number(r.savings_target ?? 0) }));
}
export async function joinHousehold(code: string) {
  const { data, error } = await supabase!.rpc('join_household', { code: code.trim() });
  if (error) throw error;
  return data as string;
}
export async function setProfileName(uid: string, name: string): Promise<boolean> {
  try {
    const { error } = await supabase!.from('profiles').update({ name }).eq('id', uid);
    return !error;
  } catch { return false; }
}

// ---------------------------------------------------------------------------
// Data: bulk fetch + single-row upsert/delete
// ---------------------------------------------------------------------------
export async function fetchAll(householdId: string) {
  const [tx, bg, gl, iv, ct, sp, pe] = await Promise.all([
    supabase!.from('transactions').select('*').eq('household_id', householdId).order('date', { ascending: false }),
    supabase!.from('budgets').select('*').eq('household_id', householdId),
    supabase!.from('goals').select('*').eq('household_id', householdId),
    supabase!.from('investments').select('*').eq('household_id', householdId),
    supabase!.from('categories').select('*').eq('household_id', householdId),
    supabase!.from('savings_pots').select('*').eq('household_id', householdId), // empty if the migration hasn't run
    supabase!.from('planned_events').select('*').eq('household_id', householdId), // same: empty until migration_planned_events.sql runs
  ]);
  return {
    transactions: (tx.data ?? []).map(rowToTx),
    budgets: (bg.data ?? []).map(rowToBudget),
    goals: (gl.data ?? []).map(rowToGoal),
    investments: (iv.data ?? []).map(rowToInv),
    categories: (ct.data ?? []).map(rowToCat),
    savingsPots: (sp.data ?? []).map(rowToPot),
    plannedEvents: (pe.data ?? []).map(rowToEvent),
  };
}

export async function fetchTable(table: Table, householdId: string) {
  const { data } = await supabase!.from(table).select('*').eq('household_id', householdId);
  const map = MAPPERS[table];
  return (data ?? []).map(map as any);
}

// If a project's DB hasn't run a later migration, PostgREST rejects the whole write
// with a "column not found" schema error (PGRST204). Rather than lose the row, strip
// the newer optional columns for that table and retry so the core data still saves.
// Columns here were all added by migrations after the initial schema.
const OPTIONAL_COLS: Partial<Record<Table, string[]>> = {
  transactions: TX_OPTIONAL_COLS,
  goals: ['currency', 'owner', 'contributions'],
  investments: ['currency', 'owner', 'isin', 'quote_currency', 'broker', 'trades'],
  categories: ['custom', 'emoji', 'parent', 'recurring'],
  savings_pots: ['auto_save', 'created_by'],
};
function isMissingColumn(msg?: string) {
  return !!msg && (/column/i.test(msg) && /(schema cache|does not exist|not found)/i.test(msg));
}
function stripOptional(row: Record<string, any>, table: Table) {
  const copy = { ...row };
  for (const c of OPTIONAL_COLS[table] ?? []) delete copy[c];
  return copy;
}

// These return true on success / false on failure so the store's offline outbox
// can retry failed or offline writes instead of silently dropping them.
export async function upsert(table: Table, obj: any, householdId: string, uid: string): Promise<boolean> {
  try {
    const row = TO_ROW[table](obj, householdId, uid);
    let { error } = await supabase!.from(table).upsert(row);
    if (error && isMissingColumn(error.message)) {
      ({ error } = await supabase!.from(table).upsert(stripOptional(row, table)));
    }
    if (error) { console.warn(`upsert ${table}`, error.message); return false; }
    return true;
  } catch { return false; }
}
export async function upsertMany(table: Table, objs: any[], householdId: string, uid: string): Promise<boolean> {
  if (!objs.length) return true;
  try {
    const rows = objs.map((o) => TO_ROW[table](o, householdId, uid));
    let { error } = await supabase!.from(table).upsert(rows);
    if (error && isMissingColumn(error.message)) {
      ({ error } = await supabase!.from(table).upsert(rows.map((r) => stripOptional(r, table))));
    }
    if (error) { console.warn(`upsertMany ${table}`, error.message); return false; }
    return true;
  } catch { return false; }
}
export async function remove(table: Table, ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  try {
    const { error } = await supabase!.from(table).delete().in('id', ids);
    if (error) { console.warn(`delete ${table}`, error.message); return false; }
    return true;
  } catch { return false; }
}

// Seed a brand-new household with the default categories so budgets/labels work.
export async function seedIfEmpty(householdId: string, uid: string, categories: Category[]) {
  const { count } = await supabase!.from('categories').select('*', { count: 'exact', head: true }).eq('household_id', householdId);
  if ((count ?? 0) === 0) await upsertMany('categories', categories, householdId, uid);
}

// ---------------------------------------------------------------------------
// Realtime: notify when any household table changes
// ---------------------------------------------------------------------------
export type ChangeEvent = { table: Table; type: 'INSERT' | 'UPDATE' | 'DELETE'; obj: any };

// Apply changes incrementally (never a full-table replace), so a locally-added row
// can't be wiped by an in-flight refresh. Each partner's change is merged by id.
export function subscribe(householdId: string, onEvent: (e: ChangeEvent) => void) {
  const tables: Table[] = ['transactions', 'budgets', 'goals', 'investments', 'categories', 'savings_pots', 'planned_events'];
  const channel = supabase!.channel(`hh-${householdId}`);
  for (const t of tables) {
    channel.on('postgres_changes',
      { event: '*', schema: 'public', table: t, filter: `household_id=eq.${householdId}` },
      (payload: any) => {
        const type = payload.eventType as ChangeEvent['type'];
        if (type === 'DELETE') onEvent({ table: t, type, obj: { id: payload.old?.id } });
        else onEvent({ table: t, type, obj: MAPPERS[t](payload.new) });
      });
  }
  channel.subscribe();
  return () => { supabase!.removeChannel(channel); };
}
