-- =============================================================
-- UNITED BATTLE — Supabase Schema (Auth + Profiles + Cards + Squads)
-- Скопируй и выполни этот SQL в Supabase Dashboard -> SQL Editor
-- =============================================================

-- 1. Профили игроков (баланс Нот, победы, поражения, ежедневный бонус)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null default 'Игрок',
  notes integer not null default 1500,
  wins integer not null default 0,
  losses integer not null default 0,
  daily_claim_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 2. Коллекция карточек пользователя
create table if not exists public.user_cards (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id text not null,
  quantity integer not null default 1 check (quantity >= 0),
  obtained_at timestamptz not null default now(),
  primary key (user_id, card_id)
);

-- 3. Активный состав из 5 карточек (слоты 0..4)
create table if not exists public.user_squads (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot_index smallint not null check (slot_index >= 0 and slot_index <= 4),
  card_id text not null,
  primary key (user_id, slot_index)
);

-- Включаем Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.user_cards enable row level security;
alter table public.user_squads enable row level security;

-- Политики доступа: пользователь видит и изменяет только свои данные
drop policy if exists "profiles_self_all" on public.profiles;
create policy "profiles_self_all"
  on public.profiles
  for all
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "user_cards_self_all" on public.user_cards;
create policy "user_cards_self_all"
  on public.user_cards
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_squads_self_all" on public.user_squads;
create policy "user_squads_self_all"
  on public.user_squads
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Автоматическое создание профиля при регистрации нового аккаунта
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, username, notes)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1), 'Игрок'),
    1500
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
