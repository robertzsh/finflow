-- FinFlow — lock down household membership.
-- Safe to run anytime (every statement is idempotent): Supabase → SQL Editor → paste → Run.
--
-- Membership is profiles.household_id, and every household rule (RLS) trusts it. It must change
-- only through join_household(code). Before this migration a signed-in user could get around that:
--   • delete their own profile row and insert it again pointing at any household
--     (the "own profile" policy was FOR ALL and INSERT/DELETE were still granted);
--   • on projects created before the profiles UPDATE revoke, PATCH household_id directly;
-- and join_household() answered anonymous callers, returned the household id without joining,
-- and let any number of people into a household that is meant to have exactly two members.

-- ---------------------------------------------------------------------------
-- 1. Profiles: no direct insert or delete, and update only the editable columns.
--    Sign-up still creates the profile (handle_new_user() runs as the function owner).
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.profiles from public, anon, authenticated;

do $$
declare cols text;
begin
  -- Re-grant only the columns this project has (some arrive with later migrations).
  select string_agg(quote_ident(column_name), ', ' order by column_name) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles'
    and column_name in ('name', 'opening_balance', 'salary', 'vouchers', 'savings_target');
  execute format('grant update (%s) on public.profiles to authenticated', cols);
end $$;

-- The old FOR ALL policy also allowed DELETE and INSERT of your own row; split it into read + update.
drop policy if exists "own profile"        on public.profiles;
drop policy if exists "own profile read"   on public.profiles;
drop policy if exists "own profile update" on public.profiles;
create policy "own profile read"   on public.profiles for select using (id = auth.uid());
create policy "own profile update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Defence in depth: even if a grant drifts again, a signed-in (or anonymous) caller can never
-- create a profile or move one to another household. join_household() and handle_new_user() are
-- security definer, so inside them current_user is the function owner and they pass.
create or replace function public.guard_profile_household() returns trigger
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

drop trigger if exists guard_profile_household on public.profiles;
create trigger guard_profile_household
  before insert or update of household_id on public.profiles
  for each row execute function public.guard_profile_household();

-- ---------------------------------------------------------------------------
-- 2. join_household(): signed-in callers only, and at most two members per household.
-- ---------------------------------------------------------------------------
create or replace function public.join_household(code text) returns uuid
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

revoke execute on function public.join_household(text) from public, anon;
grant execute on function public.join_household(text) to authenticated;
