-- FinFlow — planned events (appointments, loan installments, car deadlines…) and the
-- per-device settings for their reminders. Run once in Supabase → SQL Editor. Idempotent.

create table if not exists planned_events (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  title text not null,
  date date not null,                          -- first occurrence
  time text,                                   -- HH:mm, for appointments
  category_id text,
  amount numeric, currency text,               -- expected cost, in its own currency
  payer text,                                  -- member id, 'all' for Split, null = the whole household
  repeat jsonb,                                -- {"every": 1, "unit": "week" | "month" | "year"}, null = once
  until date,                                  -- last day an occurrence may fall on
  auto_log boolean not null default false,     -- post the expense by itself on the day
  remind_days int[] not null default '{}',     -- days before each occurrence to send a reminder
  done jsonb not null default '{}'::jsonb,     -- occurrence date → logged transaction id | 'skipped'
  notes text, created_at date, created_by text
);

alter table planned_events enable row level security;
drop policy if exists "hh read planned_events"   on planned_events;
drop policy if exists "hh write planned_events"  on planned_events;
drop policy if exists "hh update planned_events" on planned_events;
drop policy if exists "hh delete planned_events" on planned_events;
create policy "hh read planned_events"   on planned_events for select using (household_id = current_household());
create policy "hh write planned_events"  on planned_events for insert with check (household_id = current_household());
create policy "hh update planned_events" on planned_events for update using (household_id = current_household());
create policy "hh delete planned_events" on planned_events for delete using (household_id = current_household());
grant select, insert, update, delete on planned_events to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'planned_events') then
    alter publication supabase_realtime add table planned_events;
  end if;
end $$;

-- Event reminders reuse each device's push subscription (see migration_push.sql).
do $$
begin
  if to_regclass('public.push_subscriptions') is not null then
    alter table push_subscriptions add column if not exists events_enabled boolean not null default true;
    alter table push_subscriptions add column if not exists event_hour int not null default 9;     -- local hour (0-23)
    -- "<event id>|<occurrence>|<days before>" → local date it was sent, so each reminder goes out once
    alter table push_subscriptions add column if not exists event_log jsonb not null default '{}'::jsonb;
  end if;
end $$;
