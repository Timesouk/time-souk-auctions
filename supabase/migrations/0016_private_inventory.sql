-- The owner's private inventory: his watches (bought, in stock, sold), money from investors (pooled or per watch),
-- dividends, partners' money in and out, and anyone who owes him money. Only one person can open it (the owner, set
-- below), behind a second password of his own. Nobody else's account can read these tables: the website reads them
-- on the server only, after checking it's the owner and that he has unlocked the page.
-- Run after 0015 (Supabase › SQL Editor › New query › paste › Run). Safe to run again: nothing is dropped and no data is changed.
--
-- Then, once, make yourself the owner (your own sign-in email):
--   select public.inventory_owner('you@yourdomain.com');
-- Forgot the inventory password? This clears it (your records stay) and the page asks you to choose a new one:
--   select public.inventory_reset_password();

-- ───────────────────────────── settings: owner, password, lockout, cash ─────────────────────────────
create table if not exists public.inv_settings (
  id int primary key default 1,
  owner_id uuid references public.profiles(id) on delete set null,
  password_hash text,
  failed int not null default 0,
  locked_until timestamptz,
  cash jsonb not null default '[]'::jsonb,
  cash_on date,
  updated_at timestamptz not null default now()
);
alter table public.inv_settings drop constraint if exists inv_settings_one_row;
alter table public.inv_settings add constraint inv_settings_one_row check (id = 1);
insert into public.inv_settings (id) values (1) on conflict (id) do nothing;

-- Unlocked browsers: only a hash of the token is kept; the token itself sits in the owner's browser.
create table if not exists public.inv_sessions (
  token_hash text primary key,
  owner_id uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- ───────────────────────────── people: partners, investors, anyone else ─────────────────────────────
create table if not exists public.inv_people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'other',
  phone text not null default '',
  share_pct numeric(5,2),
  notes text not null default '',
  created_at timestamptz not null default now()
);
alter table public.inv_people drop constraint if exists inv_people_kind_check;
alter table public.inv_people add constraint inv_people_kind_check check (kind in ('partner', 'investor', 'other'));
alter table public.inv_people drop constraint if exists inv_people_share_check;
alter table public.inv_people add constraint inv_people_share_check check (share_pct is null or (share_pct >= 0 and share_pct <= 100));
create unique index if not exists inv_people_name_idx on public.inv_people (kind, lower(name));

-- ───────────────────────────── watches ─────────────────────────────
-- investor_id empty: bought with the business's own money. Otherwise investor_amount of it is that investor's money
-- and they get investor_pct % of the profit when it sells. investor_new: they handed over new money for this watch
-- (false: it's their money already with us, rolled over from an earlier watch). sold_to_id owes sold_price - paid_now.
create table if not exists public.inv_items (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  watch text not null,
  details text not null default '',
  bought_on date,
  bought_from text not null default '',
  cost numeric(12,2) not null default 0,
  asking numeric(12,2),
  investor_id uuid references public.inv_people(id) on delete restrict,
  investor_amount numeric(12,2),
  investor_pct numeric(5,2),
  investor_new boolean not null default true,
  sold_on date,
  sold_price numeric(12,2),
  sold_to_id uuid references public.inv_people(id) on delete restrict,
  paid_now numeric(12,2),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.inv_items add column if not exists investor_new boolean not null default true;
alter table public.inv_items drop constraint if exists inv_items_pct_check;
alter table public.inv_items add constraint inv_items_pct_check check (investor_pct is null or (investor_pct >= 0 and investor_pct <= 100));
alter table public.inv_items drop constraint if exists inv_items_amounts_check;
alter table public.inv_items add constraint inv_items_amounts_check check (cost >= 0 and coalesce(sold_price, 0) >= 0 and coalesce(paid_now, 0) >= 0 and coalesce(investor_amount, 0) >= 0);

-- ───────────────────────────── money in and out ─────────────────────────────
create table if not exists public.inv_money (
  id uuid primary key default gen_random_uuid(),
  on_date date not null default ((now() at time zone 'Asia/Dubai')::date),
  kind text not null,
  person_id uuid not null references public.inv_people(id) on delete restrict,
  item_id uuid references public.inv_items(id) on delete set null,
  amount numeric(12,2) not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table public.inv_money drop constraint if exists inv_money_kind_check;
alter table public.inv_money add constraint inv_money_kind_check
  check (kind in ('investor_in', 'investor_back', 'dividend', 'partner_in', 'partner_out', 'lent', 'repaid'));
alter table public.inv_money drop constraint if exists inv_money_amount_check;
alter table public.inv_money add constraint inv_money_amount_check check (amount > 0);
create index if not exists inv_money_person_idx on public.inv_money (person_id);
create index if not exists inv_money_item_idx on public.inv_money (item_id);

-- ───────────────────────────── nobody reads these from a browser ─────────────────────────────
-- Row-level security with no rules: website visitors, bidders and staff accounts get nothing. Only the website's
-- server key reaches them, and the website checks it's the owner with the page unlocked first.
do $$
declare t text;
begin
  foreach t in array array['inv_settings', 'inv_sessions', 'inv_people', 'inv_items', 'inv_money'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ───────────────────────────── run from the SQL editor only ─────────────────────────────
create or replace function public.inventory_owner(p_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_name text;
  v_old uuid;
begin
  select id, coalesce(nullif(full_name, ''), email) into v_id, v_name
  from public.profiles where lower(email) = lower(trim(p_email));
  if v_id is null then
    return 'No account with the email ' || coalesce(p_email, '') || '. Sign in to the website with it once, then run this again.';
  end if;
  select owner_id into v_old from public.inv_settings where id = 1;
  update public.inv_settings
     set owner_id = v_id,
         -- a new owner chooses their own password
         password_hash = case when v_old is distinct from v_id then null else password_hash end,
         failed = 0, locked_until = null, updated_at = now()
   where id = 1;
  delete from public.inv_sessions where owner_id is distinct from v_id;
  return 'Inventory owner: ' || v_name || '. Open Inventory in the back office to choose its password.';
end $$;

create or replace function public.inventory_reset_password()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.inv_settings set password_hash = null, failed = 0, locked_until = null, updated_at = now() where id = 1;
  delete from public.inv_sessions;
  return 'Inventory password cleared. Your records are untouched: open Inventory and choose a new password.';
end $$;

revoke all on function public.inventory_owner(text) from public, anon, authenticated, service_role;
revoke all on function public.inventory_reset_password() from public, anon, authenticated, service_role;
