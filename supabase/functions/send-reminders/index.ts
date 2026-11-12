// FinFlow — reminder sender (Supabase Edge Function, Deno).
// Triggered hourly by pg_cron. For each enabled push subscription it sends:
//   1. the daily "log your spending" nudge, at the local hours the device chose;
//   2. reminders about planned events (dentist, loan installment, ITP…), N days before
//      each occurrence as set on the event, plus a "next month ahead" summary from the 25th.
// Each is sent once (sent_log / event_log on the subscription). Costs nothing: Web Push
// is free and this runs ~720x/mo.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { addDays, occurrencesBetween, remindersDue } from '../_shared/plannedOccurrences.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY')!;
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY')!;
const CRON_SECRET = Deno.env.get('CRON_SECRET')!;

webpush.setVapidDetails('mailto:cirtina.robert99@gmail.com', VAPID_PUBLIC, VAPID_PRIVATE);

function localParts(tz: string, now: Date) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', hour: '2-digit',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value])) as Record<string, string>;
  return { hour: parseInt(p.hour, 10), date: `${p.year}-${p.month}-${p.day}` };
}

const MORNING = [
  'Good morning ☕ Log yesterday’s spending before the day runs away.',
  'Morning check-in 💸 Add any transactions you haven’t recorded yet.',
  'Rise & track 🌅 A quick minute to log what you spent recently.',
  'Coffee + finances ☕ Did every purchase make it into FinFlow?',
];
const EVENING = [
  'Evening wrap-up 🌙 Did you record everything you spent today?',
  'Before bed ✅ Add today’s transactions so nothing slips through.',
  'End of day 💤 Log today’s spending while it’s still fresh.',
  'Quick review 🌆 Any purchases today that aren’t in FinFlow yet?',
];
const MIDDAY = [
  'Midday nudge 💸 Log any spending from this morning.',
  'Quick check ⏱️ Add the transactions you’ve made so far today.',
];

function dayOfYear(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = Date.UTC(y, 0, 0);
  return Math.floor((Date.UTC(y, m - 1, d) - start) / 86400000);
}
function messageFor(hour: number, date: string): string {
  const pool = hour < 12 ? MORNING : hour >= 18 ? EVENING : MIDDAY;
  return pool[dayOfYear(date) % pool.length];
}

// ---------------------------------------------------------------------------
// Planned-event reminders
// ---------------------------------------------------------------------------
type Payload = { title: string; body: string; url: string; tag?: string };
type Notice = { key: string; payload: Payload };
type EventContext = {
  householdOf: Map<string, string>;                 // user id → household id
  events: Map<string, any[]>;                       // household id → planned_events rows
  rates: Map<string, Record<string, number>>;       // household id → lei per unit of each currency
};

const SCHEDULE_URL = './#/schedule';
const utcDate = (d: string) => new Date(`${d}T00:00:00Z`);
const dayLabel = (d: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(utcDate(d));
const monthName = (d: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(utcDate(d));
const money = (n: number, currency?: string | null) =>
  `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)} ${!currency || currency === 'RON' ? 'lei' : currency}`;
const whenLabel = (daysBefore: number) =>
  daysBefore === 0 ? 'today' : daysBefore === 1 ? 'tomorrow' : daysBefore === 7 ? 'in a week' : `in ${daysBefore} days`;

/** Events and exchange rates of every household that has a subscribed device.
 *  Comes back empty if migration_planned_events.sql hasn't run yet. */
async function loadEventContext(supabase: any, subs: any[]): Promise<EventContext> {
  const ctx: EventContext = { householdOf: new Map(), events: new Map(), rates: new Map() };
  const userIds = [...new Set(subs.map((s) => s.user_id).filter(Boolean))];
  if (!userIds.length) return ctx;
  const { data: profiles } = await supabase.from('profiles').select('id, household_id').in('id', userIds);
  for (const p of profiles ?? []) if (p.household_id) ctx.householdOf.set(p.id, p.household_id);
  const households = [...new Set(ctx.householdOf.values())];
  if (!households.length) return ctx;
  const [ev, hh] = await Promise.all([
    supabase.from('planned_events').select('*').in('household_id', households),
    supabase.from('households').select('id, fx_rates').in('id', households),
  ]);
  for (const e of ev.data ?? []) ctx.events.set(e.household_id, [...(ctx.events.get(e.household_id) ?? []), e]);
  for (const h of hh.data ?? []) ctx.rates.set(h.id, h.fx_rates ?? {});
  return ctx;
}

/** What `userId` should hear about on `today` (their local date). */
function eventNotices(ctx: EventContext, userId: string, today: string): Notice[] {
  const household = ctx.householdOf.get(userId);
  if (!household) return [];
  // An event for one member reminds only that member; a Split or household event reminds both.
  const mine = (ctx.events.get(household) ?? []).filter((e) => !e.payer || e.payer === 'all' || e.payer === userId);
  const out: Notice[] = [];

  for (const e of mine) {
    const src = { date: e.date, repeat: e.repeat, until: e.until, remindDays: e.remind_days, done: e.done };
    for (const due of remindersDue(src, today)) {
      const cost = Number(e.amount) > 0;
      const body = [
        `${dayLabel(due.occurrence)}${e.time ? ` at ${e.time}` : ''}`,
        cost ? money(Number(e.amount), e.currency) : '',
        cost && e.auto_log ? 'will be logged automatically' : '',
      ].filter(Boolean).join(' · ');
      out.push({
        key: `${e.id}|${due.occurrence}|${due.daysBefore}`,
        payload: { title: `${e.title} · ${whenLabel(due.daysBefore)}`, body, url: SCHEDULE_URL, tag: `ev-${e.id}-${due.occurrence}` },
      });
    }
  }

  // From the 25th: one summary of what next month holds.
  if (Number(today.slice(8, 10)) >= 25) {
    const [y, m] = today.split('-').map(Number);
    const first = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const last = addDays(addDays(first, 31).slice(0, 8) + '01', -1);
    const rates = ctx.rates.get(household) ?? {};
    let count = 0, total = 0;
    for (const e of mine) {
      const n = occurrencesBetween(e, first, last).filter((d) => e.done?.[d] !== 'skipped').length;
      count += n;
      if (Number(e.amount) > 0) total += n * Number(e.amount) * (e.currency && e.currency !== 'RON' ? Number(rates[e.currency] ?? 1) : 1);
    }
    if (count) {
      out.push({
        key: `digest|${first.slice(0, 7)}`,
        payload: {
          title: `${monthName(first)} ahead`,
          body: `${count} planned event${count === 1 ? '' : 's'}${total > 0 ? ` · about ${money(Math.round(total))}` : ''}. Tap to see the schedule.`,
          url: SCHEDULE_URL, tag: `digest-${first.slice(0, 7)}`,
        },
      });
    }
  }
  return out;
}

Deno.serve(async (req) => {
  // Only pg_cron (which knows the secret) may trigger this.
  if (req.headers.get('x-cron-secret') !== CRON_SECRET) {
    return new Response('unauthorized', { status: 401 });
  }
  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data: subs, error } = await supabase.from('push_subscriptions').select('*').eq('enabled', true);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });

  const now = new Date();
  const ctx = await loadEventContext(supabase, subs ?? []);
  let sent = 0, events = 0, cleaned = 0;

  for (const s of subs ?? []) {
    let where;
    try { where = localParts(s.tz || 'UTC', now); } catch { continue; }

    let gone = false; // 404/410 → the browser dropped this subscription
    const send = async (payload: Payload): Promise<boolean> => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload));
        return true;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) gone = true;
        return false;
      }
    };
    const patch: Record<string, unknown> = {};

    // 1. Daily nudge. A device can have several times (e.g. 10 and 22): fire the one
    //    whose hour matches now and that hasn't already been sent today.
    const hours: number[] = Array.isArray(s.hours) && s.hours.length ? s.hours : (s.hour != null ? [s.hour] : []);
    const log: Record<string, string> = s.sent_log && typeof s.sent_log === 'object' ? s.sent_log : {};
    if (hours.includes(where.hour) && log[String(where.hour)] !== where.date) {
      if (await send({ title: 'FinFlow', body: messageFor(where.hour, where.date), url: './' })) {
        log[String(where.hour)] = where.date;
        patch.sent_log = log;
        sent++;
      }
    }

    // 2. Planned events, from the device's chosen hour on. ">=" rather than "==" so a
    //    missed cron run is caught up later the same day; event_log stops repeats.
    if (!gone && s.events_enabled !== false && where.hour >= (s.event_hour ?? 9)) {
      const eventLog: Record<string, string> = s.event_log && typeof s.event_log === 'object' ? { ...s.event_log } : {};
      let changed = false;
      for (const notice of eventNotices(ctx, s.user_id, where.date)) {
        if (gone) break;
        if (eventLog[notice.key]) continue;
        if (await send(notice.payload)) { eventLog[notice.key] = where.date; changed = true; events++; }
      }
      const cutoff = addDays(where.date, -62); // forget what was sent over two months ago
      for (const k of Object.keys(eventLog)) if (eventLog[k] < cutoff) { delete eventLog[k]; changed = true; }
      if (changed) patch.event_log = eventLog;
    }

    if (gone) {
      await supabase.from('push_subscriptions').delete().eq('id', s.id);
      cleaned++;
    } else if (Object.keys(patch).length) {
      await supabase.from('push_subscriptions').update(patch).eq('id', s.id);
    }
  }
  return new Response(JSON.stringify({ sent, events, cleaned }), { headers: { 'content-type': 'application/json' } });
});
