-- Other Instagram handles for a buyer: some buyers bid from more than one account. A win typed (or bid) under any
-- of their handles goes on the same buyer, so on the same invoice.
-- Run after 0017 (Supabase › SQL Editor › New query › paste › Run). Safe to run again; no data is changed.

create table if not exists public.customer_aliases (
  -- lowercase, without the @ (like customers.instagram)
  handle text primary key,
  customer_id uuid not null references public.customers(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists customer_aliases_customer_idx on public.customer_aliases (customer_id);

alter table public.customer_aliases enable row level security;
drop policy if exists customer_aliases_staff on public.customer_aliases;
create policy customer_aliases_staff on public.customer_aliases for select using (public.is_staff());
revoke insert, update, delete on public.customer_aliases from anon, authenticated;
grant select on public.customer_aliases to authenticated;
revoke all on public.customer_aliases from anon;
grant all on public.customer_aliases to service_role;

-- a handle is never both one buyer's own handle and another buyer's other handle
create or replace function public.customer_alias_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.handle := public.norm_ig(new.handle);
  if new.handle is null then raise exception 'alias_empty'; end if;
  if exists (select 1 from public.customers where lower(instagram) = new.handle and id <> new.customer_id) then
    raise exception 'alias_is_a_buyer';
  end if;
  return new;
end $$;
drop trigger if exists customer_alias_check on public.customer_aliases;
create trigger customer_alias_check before insert or update on public.customer_aliases
  for each row execute function public.customer_alias_check();

/** The buyer who has this handle: as their own handle first, else as one of their other handles. */
create or replace function public.buyer_for_handle(p_ig text)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select id from public.customers where lower(instagram) = p_ig and not coalesce(demo, false) order by created_at limit 1),
    (select a.customer_id from public.customer_aliases a join public.customers c on c.id = a.customer_id
      where a.handle = p_ig and not coalesce(c.demo, false))
  )
$$;
revoke all on function public.buyer_for_handle(text) from public, anon, authenticated;
grant execute on function public.buyer_for_handle(text) to service_role;

-- ───────────────────────────── website sign-ups (0015), now also by other handles ─────────────────────────────
create or replace function public.sync_customer(p_profile uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles%rowtype;
  c public.customers%rowtype;
  v_country text;
  v_code text;
  v_n int;
  v_try int := 0;
begin
  select * into p from public.profiles where id = p_profile;
  if not found or p.role <> 'bidder' then return null; end if;
  -- the back office keeps the UAE as a blank country
  v_country := case when p.country in ('United Arab Emirates', 'AE') then '' else coalesce(p.country, '') end;

  select * into c from public.customers where profile_id = p.id;
  if not found and p.instagram is not null then
    select * into c from public.customers
    where (lower(instagram) = p.instagram
           or id in (select customer_id from public.customer_aliases where handle = p.instagram))
      and not coalesce(demo, false)
    order by (profile_id is null) desc, created_at limit 1;
    if found then
      -- another website account's buyer: staff sort it out
      if c.profile_id is not null then return null; end if;
      -- the same person only if the verified email matches what staff have for that buyer,
      -- or the mobile matches and was verified (a typed number alone proves nothing)
      if not ((c.email <> '' and lower(c.email) = lower(p.email))
              or (c.phone <> '' and coalesce(p.phone, '') <> '' and c.phone = p.phone and p.phone_verified_at is not null)) then
        return null;
      end if;
      update public.customers set profile_id = p.id where id = c.id;
    end if;
  end if;

  if c.id is not null then
    update public.customers set
      full_name = case when p.full_name <> '' then p.full_name else full_name end,
      email = case when p.email <> '' then p.email else email end,
      phone = case when coalesce(p.phone, '') <> '' then p.phone else phone end,
      address = case when coalesce(p.address, '') <> '' then p.address else address end,
      area = case when coalesce(p.city, '') <> '' then p.city else area end,
      country = case when coalesce(p.country, '') <> '' then v_country else country end,
      -- a new handle, unless another buyer has it (as their own or another handle), or it's already one of this buyer's
      instagram = case
        when p.instagram is null then instagram
        when exists (select 1 from public.customers x where lower(x.instagram) = p.instagram and x.id <> c.id) then instagram
        when exists (select 1 from public.customer_aliases a where a.handle = p.instagram) then instagram
        else p.instagram end,
      lang = case when lang = '' and p.lang = 'ar' then 'ar' else lang end,
      updated_at = now()
    where id = c.id;
    return c.code;
  end if;

  -- a new buyer, with the next code (B0001, B0002, … B10000)
  loop
    v_try := v_try + 1;
    select coalesce(max(substring(code from '^[Bb]([0-9]+)$')::int), 0) + 1
      into v_n from public.customers where code ~* '^B[0-9]+$';
    v_code := 'B' || lpad(v_n::text, greatest(4, length(v_n::text)), '0');
    begin
      insert into public.customers (code, instagram, full_name, phone, email, address, area, country, lang, profile_id)
      values (v_code, p.instagram, p.full_name, coalesce(p.phone, ''), p.email, coalesce(p.address, ''), coalesce(p.city, ''),
              v_country, case when p.lang = 'ar' then 'ar' else '' end, p.id);
      return v_code;
    exception when unique_violation then
      -- the same account saved twice at once: the other save made the buyer
      select code into v_code from public.customers where profile_id = p.id;
      if found then return v_code; end if;
      if v_try >= 5 then raise; end if;
    end;
  end loop;
end $$;

revoke all on function public.sync_customer(uuid) from public, anon, authenticated;
grant execute on function public.sync_customer(uuid) to service_role;

-- ───────────────────────────── the Instagram form (0017), now also by other handles ─────────────────────────────
create or replace function public.ig_register(
  p_full_name text, p_instagram text, p_phone text, p_country text, p_city text, p_address text, p_lang text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ig text := public.norm_ig(p_instagram);
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_name text := left(trim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g')), 120);
  v_city text := left(trim(coalesce(p_city, '')), 80);
  v_address text := left(trim(coalesce(p_address, '')), 500);
  v_country text := left(trim(coalesce(p_country, '')), 60);
  v_lang text := case when p_lang = 'ar' then 'ar' else '' end;
  c public.customers%rowtype;
  v_digits text;
  v_had text;
  v_code text;
  v_n int;
  v_try int := 0;
begin
  if length(v_name) < 2 then raise exception 'name_required'; end if;
  if v_ig is null or length(v_ig) > 30 then raise exception 'instagram_required'; end if;
  if v_phone is null then raise exception 'phone_required'; end if;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'bad_phone'; end if;
  if v_country = '' then raise exception 'country_required'; end if;
  if v_city = '' then raise exception 'city_required'; end if;
  if length(v_address) < 5 then raise exception 'address_required'; end if;
  if v_country in ('United Arab Emirates', 'AE') then v_country := ''; end if;
  if (select count(*) from public.customers where ig_form_at > now() - interval '10 minutes') +
     (select count(*) from public.ig_form_entries where created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'too_many';
  end if;

  -- the buyer with this handle, as their own or one of their other handles
  select * into c from public.customers where id = public.buyer_for_handle(v_ig);

  if found then
    v_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
    v_had := regexp_replace(c.phone, '[^0-9]', '', 'g');
    if v_had <> '' and (v_had = v_digits or (length(v_had) >= 9 and right(v_had, 9) = right(v_digits, 9))) then
      update public.customers set
        full_name = v_name, address = v_address, area = v_city, country = v_country,
        lang = case when lang = '' and v_lang = 'ar' then 'ar' else lang end,
        ig_form_at = now(), updated_at = now()
      where id = c.id;
      return jsonb_build_object('status', 'updated', 'code', c.code, 'id', c.id);
    end if;
    if c.phone = '' and c.address = '' and c.profile_id is null then
      update public.customers set
        full_name = case when full_name = '' then v_name else full_name end,
        phone = v_phone, address = v_address, area = v_city, country = v_country,
        lang = case when lang = '' and v_lang = 'ar' then 'ar' else lang end,
        ig_form_at = now(), ig_unchecked = true, updated_at = now()
      where id = c.id;
      return jsonb_build_object('status', 'filled', 'code', c.code, 'id', c.id);
    end if;
    insert into public.ig_form_entries (instagram, full_name, phone, country, city, address, lang, customer_id)
    values (v_ig, v_name, v_phone, v_country, v_city, v_address, v_lang, c.id);
    return jsonb_build_object('status', 'review');
  end if;

  loop
    v_try := v_try + 1;
    select coalesce(max(substring(code from '^[Bb]([0-9]+)$')::int), 0) + 1
      into v_n from public.customers where code ~* '^B[0-9]+$';
    v_code := 'B' || lpad(v_n::text, greatest(4, length(v_n::text)), '0');
    begin
      insert into public.customers (code, instagram, full_name, phone, address, area, country, lang, ig_form_at, ig_unchecked)
      values (v_code, v_ig, v_name, v_phone, v_address, v_city, v_country, v_lang, now(), true)
      returning * into c;
      return jsonb_build_object('status', 'new', 'code', c.code, 'id', c.id);
    exception when unique_violation then
      if v_try >= 5 then raise; end if;
    end;
  end loop;
end $$;

revoke all on function public.ig_register(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ig_register(text, text, text, text, text, text, text) to service_role;

-- ───────────────────────────── the same person as two buyers: merge them ─────────────────────────────
-- p_dup's wins move to p_keep (so they land on p_keep's invoices), its handles become p_keep's other handles, its
-- details fill p_keep's empty ones, and p_dup is deleted. Refused while p_dup has a website account, money recorded,
-- card links or private sales: those stay with a buyer, so merge by hand.
create or replace function public.merge_buyers(p_keep uuid, p_dup uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k public.customers%rowtype;
  d public.customers%rowtype;
  v_moved int;
  v_auctions int[];
  v_n int;
  v_from text;
  v_to text;
  v_dropped text[] := '{}';
begin
  if p_keep = p_dup then raise exception 'same_buyer'; end if;
  select * into k from public.customers where id = p_keep for update;
  select * into d from public.customers where id = p_dup for update;
  if k.id is null or d.id is null then raise exception 'buyer_not_found'; end if;
  if coalesce(k.demo, false) <> coalesce(d.demo, false) then raise exception 'demo_mismatch'; end if;
  if d.profile_id is not null then raise exception 'dup_has_account'; end if;
  if exists (select 1 from public.ledger where customer_id = d.id) then raise exception 'dup_has_money'; end if;
  if exists (select 1 from public.card_links where customer_id = d.id) then raise exception 'dup_has_card_links'; end if;
  if exists (select 1 from public.private_sales where customer_id = d.id) then raise exception 'dup_has_private_sales'; end if;

  select coalesce(array_agg(distinct a.number order by a.number), '{}') into v_auctions
  from public.lot_private p join public.lots l on l.id = p.lot_id join public.auctions a on a.id = l.auction_id
  where p.winner_customer_id = d.id;

  -- invoice changes (delivery fee, discount, note…) follow the lots, unless the kept buyer's invoice already has its own
  foreach v_n in array v_auctions loop
    v_from := 'TS' || lpad(v_n::text, 3, '0') || '-' || d.code;
    v_to := 'TS' || lpad(v_n::text, 3, '0') || '-' || k.code;
    if exists (select 1 from public.invoice_adjustments where invoice_no = v_from) then
      if exists (select 1 from public.invoice_adjustments where invoice_no = v_to) then
        delete from public.invoice_adjustments where invoice_no = v_from;
        v_dropped := v_dropped || v_from;
      else
        update public.invoice_adjustments set invoice_no = v_to, updated_at = now() where invoice_no = v_from;
      end if;
    end if;
  end loop;
  delete from public.invoice_adjustments where invoice_no like '%-' || d.code;

  update public.lot_private set winner_customer_id = k.id, updated_at = now() where winner_customer_id = d.id;
  get diagnostics v_moved = row_count;
  update public.ig_form_entries set customer_id = k.id where customer_id = d.id;
  update public.customer_aliases set customer_id = k.id where customer_id = d.id;

  update public.customers set
    full_name = case when full_name = '' then d.full_name else full_name end,
    phone = case when phone = '' then d.phone else phone end,
    email = case when email = '' then d.email else email end,
    address = case when address = '' then d.address else address end,
    area = case when area = '' and address = '' then d.area else area end,
    country = case when address = '' and d.address <> '' then d.country else country end,
    instagram = coalesce(instagram, d.instagram),
    notes = trim(both from notes || E'\n' || 'Merged ' || d.code || coalesce(' (@' || d.instagram || ')', '') || ' into this buyer on '
                 || to_char((now() at time zone 'Asia/Dubai')::date, 'YYYY-MM-DD') || '.'),
    updated_at = now()
  where id = k.id;

  -- the duplicate's own handle becomes one of the kept buyer's other handles
  delete from public.customers where id = d.id;
  if d.instagram is not null and d.instagram is distinct from (select instagram from public.customers where id = k.id) then
    insert into public.customer_aliases (handle, customer_id) values (d.instagram, k.id) on conflict (handle) do update set customer_id = excluded.customer_id;
  end if;

  return jsonb_build_object('moved', v_moved, 'auctions', to_jsonb(v_auctions), 'dropped', to_jsonb(v_dropped));
end $$;

revoke all on function public.merge_buyers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_buyers(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
