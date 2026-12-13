-- Back office, part 8: private sales. Watches sold outside the auctions (our own stock or consigned), with their own
-- invoices (PS-0001…), payments, seller payouts and statements. They never appear on auction invoices, auction
-- statements, sellers' auction balances or the auction summary. In the accounts they have their own lines.
-- Run after 0013 (Supabase › SQL Editor › New query › paste › Run). Safe to run again: nothing is dropped and no data is changed.

-- ───────────────────────────── the sale (one invoice) ─────────────────────────────
create table if not exists public.private_sales (
  id uuid primary key default gen_random_uuid(),
  no text not null unique,
  sale_date date not null default ((now() at time zone 'Asia/Dubai')::date),
  customer_id uuid references public.customers(id) on delete restrict,
  delivery text not null default '',
  pays_by text not null default '',
  delivery_fee numeric(12,2),
  discount numeric(12,2),
  extra numeric(12,2),
  extra_label text not null default '',
  card_scope text not null default '',
  due_on date,
  note text not null default '',
  status text not null default 'open',
  delivery_status text not null default '',
  delivered_on date,
  courier text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.private_sales drop constraint if exists private_sales_delivery_check;
alter table public.private_sales add constraint private_sales_delivery_check check (delivery in ('', 'Courier', 'Pickup'));
alter table public.private_sales drop constraint if exists private_sales_card_scope_check;
alter table public.private_sales add constraint private_sales_card_scope_check check (card_scope in ('', 'local', 'intl'));
alter table public.private_sales drop constraint if exists private_sales_status_check;
alter table public.private_sales add constraint private_sales_status_check check (status in ('open', 'cancelled'));
alter table public.private_sales drop constraint if exists private_sales_delivery_status_check;
alter table public.private_sales add constraint private_sales_delivery_status_check check (delivery_status in ('', 'Packed', 'With courier', 'Delivered', 'Collected'));
create index if not exists private_sales_customer_idx on public.private_sales (customer_id);

-- ───────────────────────────── the watches on it ─────────────────────────────
-- seller_id: a consignor (their watch), or an own-stock seller / empty (our watch). intake_item_id: a consigned
-- watch from Intake, so it leaves stock and can't also go into an auction.
create table if not exists public.private_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.private_sales(id) on delete cascade,
  position int not null default 0,
  seller_id uuid references public.sellers(id) on delete restrict,
  intake_item_id uuid references public.intake_items(id) on delete set null,
  brand text not null default '',
  model text not null default '',
  reference text not null default '',
  serial text not null default '',
  year text not null default '',
  box_papers text not null default '',
  description text not null default '',
  price numeric(12,2) not null default 0,
  cost numeric(12,2),
  seller_net numeric(12,2),
  fee_pct numeric(6,3),
  seller_paid_on date,
  payout_amount numeric(12,2),
  payout_account text not null default '',
  payout_ref text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.private_items drop constraint if exists private_items_price_check;
alter table public.private_items add constraint private_items_price_check check (price >= 0);
alter table public.private_items drop constraint if exists private_items_net_check;
alter table public.private_items add constraint private_items_net_check check (seller_net is null or (seller_net >= 0 and seller_net <= price));
alter table public.private_items drop constraint if exists private_items_fee_check;
alter table public.private_items add constraint private_items_fee_check check (fee_pct is null or (fee_pct >= 0 and fee_pct <= 100));
create index if not exists private_items_sale_idx on public.private_items (sale_id, position);
create index if not exists private_items_seller_idx on public.private_items (seller_id);
create unique index if not exists private_items_intake_uq on public.private_items (intake_item_id) where intake_item_id is not null;

-- ───────────────────────────── money in and out ─────────────────────────────
create table if not exists public.private_payments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  sale_id uuid not null references public.private_sales(id) on delete restrict,
  entry_date date not null default ((now() at time zone 'Asia/Dubai')::date),
  kind text not null default 'Payment',
  method text not null default '',
  amount numeric(12,2) not null,
  reference text not null default '',
  received_by text not null default '',
  notes text not null default '',
  card_link_id uuid references public.card_links(id) on delete set null,
  import_ref text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.private_payments drop constraint if exists private_payments_kind_check;
alter table public.private_payments add constraint private_payments_kind_check check (kind in ('Payment', 'Refund'));
alter table public.private_payments drop constraint if exists private_payments_amount_check;
alter table public.private_payments add constraint private_payments_amount_check check (amount > 0);
create index if not exists private_payments_sale_idx on public.private_payments (sale_id);
create unique index if not exists private_payments_import_ref_uq on public.private_payments (import_ref);

-- ───────────────────────────── the accounts: private sales on their own lines ─────────────────────────────
insert into public.acct_accounts (code, name, type, subtype, system) values
  ('1110', 'Private-sale buyers owe us', 'asset', 'receivable', true),
  ('2110', 'Owed to consignors: private sales', 'liability', 'consignor', true),
  ('4020', 'Private sales: own-stock watches', 'income', 'sales', true),
  ('4120', 'Private sales: commission on consigned watches', 'income', 'commission', true),
  ('4220', 'Private sales: delivery charges', 'income', '', true),
  ('4320', 'Private sales: cash on delivery charges', 'income', '', true),
  ('4420', 'Private sales: card payment fees charged', 'income', '', true),
  ('4520', 'Private sales: other charges', 'income', '', true),
  ('4620', 'Private sales: discounts given', 'income', 'contra', true),
  ('5020', 'Private sales: cost of own-stock watches sold', 'expense', 'cogs', true)
on conflict (code) do nothing;

-- ───────────────────────────── security: staff read, the server writes ─────────────────────────────
alter table public.private_sales enable row level security;
alter table public.private_items enable row level security;
alter table public.private_payments enable row level security;

do $$
declare t text;
begin
  foreach t in array array['private_sales', 'private_items', 'private_payments']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_staff', t);
    execute format('create policy %I on public.%I for select using (public.is_staff())', t || '_staff', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to service_role;

notify pgrst, 'reload schema';
