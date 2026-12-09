-- FinFlow — Supabase schema for shared "household" finances
-- Run this once in your Supabase project: SQL Editor → New query → paste → Run.
-- It creates the tables, security rules, and the auto-profile trigger.

-- ---------------------------------------------------------------------------
-- 1. Households & profiles
-- ---------------------------------------------------------------------------
create table if not exists households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default 'Our household',
  invite_code text not null unique default substr(md5(random()::text), 1, 8),
  currency    text not null default 'RON',
  fx_rates    jsonb not null default '{"RON":1,"EUR":5.0,"USD":4.6,"GBP":5.9}',
  created_at  timestamptz not null default now()
);

create table if not exists profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  name            text,
  household_id    uuid references households(id) on delete set null,
  opening_balance numeric not null default 0,
  salary          numeric not null default 0,
  vouchers        numeric not null default 0,
  savings_target  numeric not null default 0,
  created_at      timestamptz not null default now()
);

-- Helper: the household of the currently-authenticated user.
create or replace function current_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from profiles where id = auth.uid();
$$;

-- On signup, create a profile + a personal household so the user is never orphaned.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  insert into households (name) values ('Household') returning id into hid;
  insert into profiles (id, name, household_id)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), hid);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ---------------------------------------------------------------------------
-- 2. Data tables (all scoped to a household)
-- ---------------------------------------------------------------------------
create table if not exists categories (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  name text not null, kind text not null, icon text, color text, emoji text, parent text, custom boolean default true
);

create table if not exists transactions (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  created_by text,   -- member id, or 'all' for a shared/split expense
  type text not null, amount numeric not null, category_id text,
  merchant text, method text, date date not null, notes text,
  recurring boolean default false, frequency text, receipt text,
  created_at timestamptz not null default now()
);

create table if not exists budgets (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  category_id text not null, amount numeric not null, month text default 'all'
);

create table if not exists goals (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  name text not null, target numeric, saved numeric, monthly_contribution numeric,
  color text, icon text, currency text, owner text, contributions jsonb not null default '[]', created_at date
);

create table if not exists investments (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  name text not null, ticker text, kind text, currency text,
  units numeric, cost_basis numeric, current_value numeric, history jsonb default '[]',
  owner text, isin text, quote_currency text, broker text, trades jsonb not null default '[]'
);

create table if not exists savings_pots (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  name text not null, icon text, color text, currency text, owner text,
  start_balance numeric not null default 0, movements jsonb not null default '[]',
  auto_save jsonb, created_at date, created_by text
);

create table if not exists planned_events (
  id text primary key default gen_random_uuid()::text,
  household_id uuid not null references households(id) on delete cascade,
  title text not null, date date not null, time text, category_id text,
  amount numeric, currency text, payer text, repeat jsonb, until date,
  auto_log boolean not null default false, remind_days int[] not null default '{}',
  done jsonb not null default '{}'::jsonb, notes text, created_at date, created_by text
);

-- ---------------------------------------------------------------------------
-- 3. Row-Level Security — a user only ever sees their household's rows
-- ---------------------------------------------------------------------------
alter table households   enable row level security;
alter table profiles     enable row level security;
alter table categories   enable row level security;
alter table transactions enable row level security;
alter table budgets      enable row level security;
alter table goals        enable row level security;
alter table investments  enable row level security;
alter table savings_pots enable row level security;
alter table planned_events enable row level security;

-- profiles: you can read/update your own; read others in your household.
-- No insert/delete policy: profiles are created at sign-up (handle_new_user) and never deleted by
-- the app, so nobody can delete their row and re-insert it pointing at another household.
create policy "own profile read"   on profiles for select using (id = auth.uid());
create policy "own profile update" on profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy "household mates"    on profiles for select using (household_id = current_household());

-- households: members can see & rename their household
create policy "member household" on households for select using (id = current_household());
create policy "update household" on households for update using (id = current_household());

-- generic household-scoped policy for the data tables
do $$
declare t text;
begin
  foreach t in array array['categories','transactions','budgets','goals','investments','savings_pots','planned_events'] loop
    execute format('create policy "hh read %1$s"   on %1$s for select using (household_id = current_household());', t);
    execute format('create policy "hh write %1$s"  on %1$s for insert with check (household_id = current_household());', t);
    execute format('create policy "hh update %1$s" on %1$s for update using (household_id = current_household());', t);
    execute format('create policy "hh delete %1$s" on %1$s for delete using (household_id = current_household());', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Realtime (so both partners see changes live)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table transactions, budgets, goals, investments, categories, savings_pots, planned_events;

-- ---------------------------------------------------------------------------
-- 5. Join a household by invite code (used by the "join" screen)
-- ---------------------------------------------------------------------------
create or replace function join_household(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me  uuid := auth.uid();
  hid uuid;
begin
  if me is null then raise exception 'Sign in to join a household' using errcode = '42501'; end if;
  -- Lock the household row so two people can't take the last place at the same time.
  select id into hid from households where invite_code = code for update;
  if hid is null then raise exception 'Invalid invite code'; end if;
  if (select count(*) from profiles where household_id = hid and id <> me) >= 2 then
    raise exception 'This household already has two members';
  end if;
  update profiles set household_id = hid where id = me;
  return hid;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants — RLS decides WHICH rows; these grant table access to logged-in users.
--    Without these you get "permission denied for table ...".
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to anon, authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- Hardening: users may only edit their own name and money fields, never create, delete or
-- re-point a profile (joining goes through the secure join_household() function).
revoke insert, update, delete on profiles from public, anon, authenticated;
grant update (name, opening_balance, salary, vouchers, savings_target) on profiles to authenticated;
revoke execute on function join_household(text) from public, anon;

-- Defence in depth: a signed-in (or anonymous) caller can never create a profile or move one to
-- another household, even if a grant drifts. join_household() and handle_new_user() are security
-- definer, so inside them current_user is the function owner and they pass.
create or replace function guard_profile_household() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      raise exception 'Profiles are created at sign-up' using errcode = '42501';
    elsif new.household_id is distinct from old.household_id then
      raise exception 'Use an invite code to join a household' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_household on profiles;
create trigger guard_profile_household
  before insert or update of household_id on profiles
  for each row execute function guard_profile_household();
