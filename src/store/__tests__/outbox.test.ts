import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Drive the real store in cloud mode with Supabase (`@/lib/cloud`) and IndexedDB mocked,
// to check the write queue: writes are sent in order, kept on failure/offline, and retried.
const cloud = vi.hoisted(() => ({
  upsert: vi.fn(async (..._args: unknown[]) => true),
  upsertMany: vi.fn(async (..._args: unknown[]) => true),
  remove: vi.fn(async (..._args: unknown[]) => true),
  // what loadFromCloud reads on start-up
  getProfile: vi.fn(async () => ({ name: 'Robert', householdId: 'h1' })),
  getHousehold: vi.fn(async () => ({ name: 'Home', inviteCode: 'X', currency: 'RON', fxRates: null })),
  seedIfEmpty: vi.fn(async () => {}),
  fetchAll: vi.fn(async () => ({ transactions: [], budgets: [], goals: [], investments: [] as unknown[], categories: [], savingsPots: [], plannedEvents: [] })),
  getMembers: vi.fn(async () => [{ id: 'u1', name: 'Robert', salary: 0, vouchers: 0 }]),
  subscribe: vi.fn(() => () => {}),
}));
vi.mock('@/lib/cloud', () => cloud);
vi.mock('@/lib/db', () => ({ loadData: vi.fn(async () => null), saveData: vi.fn(async () => {}), clearData: vi.fn(async () => {}) }));

let ls: Record<string, string>;
let net: { onLine: boolean };

async function cloudStore() {
  const { useStore } = await import('@/store/useStore');
  useStore.setState({ cloud: true, authed: true, householdId: 'h1', userId: 'u1', outbox: [], syncState: 'idle', transactions: [] });
  return useStore;
}

const expense = { type: 'expense' as const, amount: 300, categoryId: 'groceries', merchant: 'Kaufland', method: 'Card' as const, date: '2026-10-03', recurring: false };

beforeEach(() => {
  vi.resetModules(); // fresh store + module-level "flushing" flag per test
  ls = {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k in ls ? ls[k] : null),
    setItem: (k: string, v: string) => { ls[k] = v; },
    removeItem: (k: string) => { delete ls[k]; },
  });
  net = { onLine: true };
  vi.stubGlobal('navigator', net);
  for (const fn of [cloud.upsert, cloud.upsertMany, cloud.remove]) { fn.mockReset(); fn.mockResolvedValue(true); }
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('cloud write outbox', () => {
  it('sends a new transaction to Supabase and drains the queue', async () => {
    const store = await cloudStore();
    store.getState().addTransaction(expense);
    const tx = store.getState().transactions[0];

    await vi.waitFor(() => expect(store.getState().syncState).toBe('idle'));
    expect(cloud.upsert).toHaveBeenCalledWith('transactions', tx, 'h1', 'u1');
    expect(store.getState().outbox).toEqual([]);
    expect(JSON.parse(ls.ff_outbox)).toEqual([]);
  });

  it('keeps a failed write queued (and persisted), then sends it on retry', async () => {
    cloud.upsert.mockResolvedValueOnce(false);
    const store = await cloudStore();
    store.getState().addTransaction(expense);

    await vi.waitFor(() => expect(store.getState().syncState).toBe('error'));
    expect(store.getState().outbox).toHaveLength(1);
    expect(JSON.parse(ls.ff_outbox)).toHaveLength(1); // survives an app restart

    store.getState().retrySync();
    await vi.waitFor(() => expect(store.getState().syncState).toBe('idle'));
    expect(cloud.upsert).toHaveBeenCalledTimes(2);
    expect(store.getState().outbox).toEqual([]);
  });

  it('treats a thrown network error like a failure', async () => {
    cloud.upsert.mockRejectedValueOnce(new Error('fetch failed'));
    const store = await cloudStore();
    store.getState().addTransaction(expense);
    await vi.waitFor(() => expect(store.getState().syncState).toBe('error'));
    expect(store.getState().outbox).toHaveLength(1);
  });

  it('replays queued writes in the order they were made', async () => {
    cloud.upsert.mockResolvedValueOnce(false); // first attempt fails → add stays queued
    const store = await cloudStore();
    store.getState().addTransaction(expense);
    const id = store.getState().transactions[0].id;
    await vi.waitFor(() => expect(store.getState().syncState).toBe('error'));

    store.getState().deleteTransaction(id); // queued behind the add; triggers a flush
    await vi.waitFor(() => expect(store.getState().syncState).toBe('idle'));

    expect(cloud.remove).toHaveBeenCalledWith('transactions', [id]);
    const lastUpsert = Math.max(...cloud.upsert.mock.invocationCallOrder);
    expect(lastUpsert).toBeLessThan(cloud.remove.mock.invocationCallOrder[0]); // add before delete
  });

  it('holds writes while offline and sends them once back online', async () => {
    net.onLine = false;
    const store = await cloudStore();
    store.getState().addTransaction(expense);

    expect(cloud.upsert).not.toHaveBeenCalled();
    expect(store.getState().syncState).toBe('pending');
    expect(store.getState().outbox).toHaveLength(1);

    net.onLine = true;
    store.getState().retrySync(); // what the 'online' listener does
    await vi.waitFor(() => expect(store.getState().syncState).toBe('idle'));
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
  });

  it('holds back only the table whose write keeps failing; the other tables still sync', async () => {
    // A database that hasn't run a migration: every planned_events write fails, forever.
    cloud.upsert.mockImplementation(async (table) => table !== 'planned_events');
    const store = await cloudStore();
    const stuck = { id: 'ob-stuck', kind: 'upsert' as const, table: 'planned_events' as const, obj: { id: 'pe1', title: 'Service', date: '2026-12-01' } };
    store.setState({ outbox: [stuck], investments: [] });

    store.getState().importInvestments([{ name: 'NVIDIA', ticker: 'NVDA', kind: 'Stock', units: 2, costBasis: 220, currency: 'USD' }], 'u1');
    store.getState().addTransaction(expense);

    await vi.waitFor(() => expect(store.getState().outbox.map((o) => o.id)).toEqual(['ob-stuck']));
    expect(cloud.upsertMany).toHaveBeenCalledWith('investments', store.getState().investments, 'h1', 'u1');
    expect(cloud.upsert).toHaveBeenCalledWith('transactions', store.getState().transactions[0], 'h1', 'u1');
    expect(store.getState().syncState).toBe('error'); // the stuck write is still reported
  });

  it('keeps a table’s writes in order behind its own failed write', async () => {
    cloud.upsert.mockResolvedValue(false);
    const store = await cloudStore();
    store.getState().addTransaction(expense);
    const id = store.getState().transactions[0].id;
    await vi.waitFor(() => expect(store.getState().syncState).toBe('error'));

    store.getState().deleteTransaction(id); // same table: must not overtake the add
    await vi.waitFor(() => expect(cloud.upsert).toHaveBeenCalledTimes(2));
    expect(cloud.remove).not.toHaveBeenCalled();
    expect(store.getState().outbox.map((o) => o.kind)).toEqual(['upsert', 'remove']);
  });

  it('keeps an unsent import on screen when the app reloads from the cloud', async () => {
    cloud.upsertMany.mockResolvedValue(false); // the investments write can't get through yet
    const store = await cloudStore();
    store.setState({ investments: [] });
    store.getState().importInvestments([{ name: 'NVIDIA', ticker: 'NVDA', kind: 'Stock', units: 2, costBasis: 220, currency: 'USD' }], 'u1');
    await vi.waitFor(() => expect(store.getState().syncState).toBe('error'));

    vi.stubGlobal('document', { documentElement: { classList: { toggle: () => {} } }, querySelector: () => null }); // theme on load
    await store.getState().loadFromCloud('u1'); // the cloud has no investments yet
    expect(store.getState().investments.map((i) => [i.ticker, i.owner])).toEqual([['NVDA', 'u1']]);
    expect(store.getState().outbox).toHaveLength(1); // still waiting to be sent
  });

  it('queues nothing when not signed in to the cloud', async () => {
    const store = await cloudStore();
    store.setState({ cloud: false, authed: false });
    store.getState().addTransaction(expense);
    expect(store.getState().outbox).toEqual([]);
    expect(cloud.upsert).not.toHaveBeenCalled();
  });
});
