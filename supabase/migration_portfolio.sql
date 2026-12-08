-- FinFlow — portfolio: each holding belongs to a member, and broker trades (Trading 212
-- buys, sells, dividends, splits, interest) are stored on their holding. See ADR 0004.
-- Run once in Supabase → SQL Editor. Idempotent.

alter table investments add column if not exists owner text;           -- member (profile) id; null = not assigned yet
alter table investments add column if not exists isin text;
alter table investments add column if not exists quote_currency text;  -- currency the live price is quoted in (USD, EUR, GBX…)
alter table investments add column if not exists broker text;          -- e.g. 'Trading 212'
alter table investments add column if not exists trades jsonb not null default '[]'::jsonb;
