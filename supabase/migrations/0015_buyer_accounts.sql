-- The Time Souk · 0015: buyer accounts.
-- Run once in the Supabase SQL Editor, after 0014. Safe to run again.
--
--  · Sign-up: email code, then name, Instagram, mobile, country, city and address, all required.
--    No text-message code any more: the mobile number is taken as typed.
--  · Every website account is also a buyer in the back office (Buyers, B0001…), so the same person is
--    recognised by their Instagram handle on the Instagram auctions.
--  · A sign-up whose Instagram handle already belongs to a buyer is linked to that buyer only when the
--    (verified) email matches, or a mobile number staff verified; otherwise staff confirm it
--    (Buyers › Website sign-ups to match), so nobody sees someone else's invoices by typing a handle and a number.
--  · A handle typed at sign-up is "not checked" until staff confirm it (profiles.instagram_confirmed):
--    the back office says so before an Instagram win is invoiced to that account.
--  · Passwords: profiles.password_set_at records that the buyer chose one (Supabase gives code sign-ups a
--    random one, so the auth table can't tell).

alter table public.profiles add column if not exists password_set_at timestamptz;

-- ───────────────────────────── link a website account to a back-office buyer ─────────────────────────────

-- Returns the buyer code, or null when it waits for staff (the handle is someone else's buyer).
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
    where lower(instagram) = p.instagram and not coalesce(demo, false)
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
      -- a new handle, unless another buyer has it
      instagram = case
        when p.instagram is null then instagram
        when exists (select 1 from public.customers x where lower(x.instagram) = p.instagram and x.id <> c.id) then instagram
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

-- ───────────────────────────── account status ─────────────────────────────

create or replace function public.profile_complete(p public.profiles)
returns boolean language sql immutable as $$
  select length(trim(coalesce(p.full_name, ''))) >= 2
     and coalesce(p.instagram, '') <> ''
     and coalesce(p.phone, '') <> ''
     and coalesce(p.country, '') <> ''
     and coalesce(p.city, '') <> ''
     and length(trim(coalesce(p.address, ''))) >= 5
$$;

create or replace function public.my_status()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object(
      'paddle', p.paddle,
      'full_name', p.full_name,
      'email', p.email,
      'email_verified', u.email_confirmed_at is not null,
      'phone', p.phone,
      'phone_verified', p.phone_verified_at is not null,
      'terms_accepted', p.terms_accepted_at is not null,
      'country', p.country,
      'address', p.address,
      'city', p.city,
      'instagram', p.instagram,
      'lang', p.lang,
      'role', p.role,
      'suspended', p.suspended,
      'details_complete', public.profile_complete(p),
      'has_password', p.password_set_at is not null,
      'buyer_code', (select c.code from public.customers c where c.profile_id = p.id),
      'verified', u.email_confirmed_at is not null and p.terms_accepted_at is not null and public.profile_complete(p) and not p.suspended
    )
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = auth.uid()
  ) end
$$;

-- ───────────────────────────── sign-up details (all required) ─────────────────────────────

drop function if exists public.complete_profile(text, text, text, text, boolean, text, text);

create or replace function public.complete_profile(
  p_full_name text, p_country text, p_instagram text, p_lang text, p_accept_terms boolean,
  p_address text default null, p_city text default null, p_phone text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ig text := public.norm_ig(p_instagram);
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_old public.profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into v_old from public.profiles where id = auth.uid();
  if v_old.suspended then raise exception 'account_suspended'; end if;
  if length(trim(coalesce(p_full_name, ''))) < 2 then raise exception 'name_required'; end if;
  if v_ig is null then raise exception 'instagram_required'; end if;
  v_phone := coalesce(v_phone, v_old.phone);
  if v_phone is null then raise exception 'phone_required'; end if;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'bad_phone'; end if;
  if trim(coalesce(p_country, '')) = '' then raise exception 'country_required'; end if;
  if trim(coalesce(p_city, v_old.city, '')) = '' then raise exception 'city_required'; end if;
  if length(trim(coalesce(p_address, v_old.address, ''))) < 5 then raise exception 'address_required'; end if;
  if not coalesce(p_accept_terms, false) then raise exception 'terms_required'; end if;
  if exists (select 1 from public.profiles where instagram = v_ig and instagram_confirmed and id <> auth.uid()) then
    raise exception 'instagram_taken';
  end if;
  -- the handle of another website account's buyer, once staff have checked it's theirs
  -- (unchecked, the sign-up waits for staff instead, so nobody can block a handle by registering it first)
  if exists (select 1 from public.customers c join public.profiles o on o.id = c.profile_id
             where lower(c.instagram) = v_ig and c.profile_id <> auth.uid() and o.instagram_confirmed) then
    raise exception 'instagram_taken';
  end if;
  update public.profiles set
    full_name = left(trim(p_full_name), 120),
    country = left(trim(p_country), 60),
    address = case when p_address is null then address else left(trim(p_address), 500) end,
    city = case when p_city is null then city else left(trim(p_city), 80) end,
    phone = v_phone,
    -- a changed number is no longer the one staff checked
    phone_verified_at = case when phone is not distinct from v_phone then phone_verified_at else null end,
    instagram = case when instagram_confirmed and instagram is not distinct from v_ig then instagram else v_ig end,
    instagram_confirmed = instagram_confirmed and instagram is not distinct from v_ig,
    lang = case when p_lang = 'ar' then 'ar' else 'en' end,
    terms_accepted_at = coalesce(terms_accepted_at, now())
  where id = auth.uid();
  perform public.sync_customer(auth.uid());
  return public.my_status();
end $$;

revoke all on function public.complete_profile(text, text, text, text, boolean, text, text, text) from public, anon;
grant execute on function public.complete_profile(text, text, text, text, boolean, text, text, text) to authenticated;

-- Called by the site right after the buyer sets a password (or signs in with one).
create or replace function public.mark_password_set()
returns void
language sql security definer set search_path = public as $$
  update public.profiles set password_set_at = coalesce(password_set_at, now()) where id = auth.uid();
$$;
revoke all on function public.mark_password_set() from public, anon;
grant execute on function public.mark_password_set() to authenticated;

-- ───────────────────────────── bidding: email-verified and details complete ─────────────────────────────

create or replace function public.place_bid(p_lot_id uuid, p_amount int, p_kind text default 'bid')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_email_ok boolean;
  v_lot public.lots%rowtype;
  v_auc public.auctions%rowtype;
begin
  if v_uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('bid', 'max') then raise exception 'invalid_kind'; end if;
  select * into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'sign_in_required'; end if;
  if v_prof.suspended then raise exception 'account_suspended'; end if;
  select email_confirmed_at is not null into v_email_ok from auth.users where id = v_uid;
  if not coalesce(v_email_ok, false) or v_prof.terms_accepted_at is null or not public.profile_complete(v_prof) then
    raise exception 'verification_required';
  end if;

  select * into v_lot from public.lots where id = p_lot_id for update;
  if not found then raise exception 'lot_not_found'; end if;
  select * into v_auc from public.auctions where id = v_lot.auction_id;
  if v_auc.status <> 'published' or now() < v_auc.prebid_opens_at then raise exception 'bidding_not_open'; end if;
  if public.lot_is_closed(v_lot.ends_at) then raise exception 'lot_closed'; end if;

  return public._apply_bid(p_lot_id, v_uid, null, v_prof.paddle, p_amount, p_kind, case when p_kind = 'max' then 'max' else 'web' end, null);
end $$;

grant execute on function public.place_bid(uuid, int, text) to authenticated;

-- ───────────────────────────── bank transfer deposits the buyer says they sent ─────────────────────────────

create table if not exists public.deposit_notices (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  reference text not null default '',
  status text not null default 'open' check (status in ('open', 'recorded', 'dismissed')),
  ledger_id uuid references public.ledger(id) on delete set null,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index if not exists deposit_notices_open_idx on public.deposit_notices (status, created_at);
alter table public.deposit_notices enable row level security;
drop policy if exists deposit_notices_staff on public.deposit_notices;
create policy deposit_notices_staff on public.deposit_notices for select using (public.is_staff());
revoke all on public.deposit_notices from anon, authenticated;
grant select on public.deposit_notices to authenticated;
grant all on public.deposit_notices to service_role;

-- ───────────────────────────── everyone already registered ─────────────────────────────

do $$
declare r record;
begin
  -- only accounts not yet linked, so running this again never overwrites what staff changed in Buyers
  for r in select p.id from public.profiles p
           where p.role = 'bidder' and p.terms_accepted_at is not null and p.full_name <> ''
             and not exists (select 1 from public.customers c where c.profile_id = p.id) loop
    perform public.sync_customer(r.id);
  end loop;
end $$;

notify pgrst, 'reload schema';
