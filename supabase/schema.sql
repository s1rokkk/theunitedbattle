-- ============================================================
-- UNITED BATTLE — SUPABASE SCHEMA
-- Run this script in your Supabase Dashboard -> SQL Editor
-- ============================================================

create table if not exists public.profiles (
  id uuid references auth.users on delete cascade not null primary key,
  username text unique not null,
  coins integer not null default 1200,
  collection jsonb not null default '[]'::jsonb,
  squad jsonb not null default '[null, null, null, null, null]'::jsonb,
  wins integer not null default 0,
  losses integer not null default 0,
  last_daily timestamptz,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

alter table public.profiles enable row level security;

create policy "Users can view their own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- Optional: Public leaderboard view (safe, exposes only username, wins, coins)
create or replace view public.leaderboard as
  select username, wins, losses, coins
  from public.profiles
  order by wins desc, coins desc
  limit 50;
