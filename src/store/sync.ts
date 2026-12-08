import type { Table } from '@/lib/cloud';

// Cloud write queue ("outbox"). Every write is queued, flushed to Supabase in order,
// and retried on reconnect, so a change made offline is never lost.
export type OutboxOp = {
  id: string;
  kind: 'upsert' | 'upsertMany' | 'remove' | 'opening' | 'income' | 'profileName' | 'household';
  table?: Table;
  obj?: any;
  objs?: any[];
  ids?: string[];
  uid?: string;
  amount?: number;
  salary?: number;
  vouchers?: number;
  savingsTarget?: number;
  name?: string;
  householdId?: string;
  patch?: { currency?: string; fxRates?: Record<string, number> };
};
export type SyncState = 'idle' | 'pending' | 'error';

/** What a queued write changes. Writes to the same target are sent in the order they were
 *  made; a write that fails holds back the later ones to its target, but not the others,
 *  so one table the database can't take (say, a migration not run yet) doesn't stop the
 *  rest of the app from syncing. */
export function outboxTarget(op: OutboxOp): string {
  if (op.table) return op.table;
  return op.kind === 'household' ? 'households' : 'profiles';
}

/** True while this device still has an unsent write for the row `table`/`id`.
 *  A realtime event for such a row is older than what's on screen (the echo of an
 *  earlier write, or a partner's edit that our queued write will supersede), so
 *  applying it would briefly revert the user's own change. */
export function hasPendingWrite(outbox: OutboxOp[], table: Table, id: string): boolean {
  return outbox.some((op) => op.table === table && (
    (op.kind === 'upsert' && op.obj?.id === id) ||
    (op.kind === 'upsertMany' && (op.objs ?? []).some((o) => o?.id === id)) ||
    (op.kind === 'remove' && (op.ids ?? []).includes(id))
  ));
}

/** Rows fetched from the cloud with this device's unsent writes to `table` laid over them,
 *  in order, so a change still waiting in the outbox doesn't vanish when the app reloads. */
export function withPendingWrites<T extends { id: string }>(rows: T[], outbox: OutboxOp[], table: Table): T[] {
  let out = rows;
  for (const op of outbox) {
    if (op.table !== table) continue;
    if (op.kind === 'remove') {
      const gone = new Set(op.ids ?? []);
      out = out.filter((r) => !gone.has(r.id));
    } else if (op.kind === 'upsert' || op.kind === 'upsertMany') {
      const objs: T[] = (op.kind === 'upsert' ? [op.obj] : op.objs ?? []).filter((o: T | undefined) => o?.id);
      const byId = new Map(objs.map((o) => [o.id, o] as const));
      const known = new Set(out.map((r) => r.id));
      out = [...out.map((r) => byId.get(r.id) ?? r), ...objs.filter((o) => !known.has(o.id))];
    }
  }
  return out;
}
