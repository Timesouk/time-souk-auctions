-- The Instagram registration form: a link (no account, no email, no password) that puts a bidder straight into
-- Buyers with their name, Instagram handle, WhatsApp number, country, city and address.
-- Run after 0016 (Supabase › SQL Editor › New query › paste › Run). Safe to run again; no data is changed.
--
--  · A new handle becomes a new buyer, marked "handle not checked" until staff confirm it's really them on Instagram.
--  · A handle you already have is never taken over: with the same WhatsApp number (or a buyer with no details yet)
--    the details are filled in; otherwise the entry waits for staff under Buyers › Instagram form entries to check.

-- when the buyer registered through the form (and accepted the bidding terms), and whether staff have checked the handle
alter table public.customers add column if not exists ig_form_at timestamptz;
alter table public.customers add column if not exists ig_unchecked boolean not null default false;

-- entries whose handle already belongs to a buyer with other contact details: staff decide
create table if not exists public.ig_form_entries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  instagram text not null,
  full_name text not null default '',
  phone text not null default '',
  country text not null default '',
  city text not null default '',
  address text not null default '',
  lang text not null default '',
  customer_id uuid references public.customers(id) on delete cascade,
  status text not null default 'open',
  handled_at timestamptz,
  handled_by uuid
);
alter table public.ig_form_entries drop constraint if exists ig_form_entries_status_check;
alter table public.ig_form_entries add constraint ig_form_entries_status_check check (status in ('open', 'linked', 'dismissed'));
create index if not exists ig_form_entries_open_idx on public.ig_form_entries (status, created_at);
-- the website's server reads and writes these; nobody else
alter table public.ig_form_entries enable row level security;
revoke all on public.ig_form_entries from anon, authenticated;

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
  -- the back office keeps the UAE as a blank country
  if v_country in ('United Arab Emirates', 'AE') then v_country := ''; end if;
  -- a flood of sign-ups (a script, not people): stop for a while
  if (select count(*) from public.customers where ig_form_at > now() - interval '10 minutes') +
     (select count(*) from public.ig_form_entries where created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'too_many';
  end if;

  select * into c from public.customers
  where lower(instagram) = v_ig and not coalesce(demo, false)
  order by created_at limit 1;

  if found then
    -- the same number, however staff typed it (+971 50…, 00971 50…, 050…)
    v_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
    v_had := regexp_replace(c.phone, '[^0-9]', '', 'g');
    if v_had <> '' and (v_had = v_digits or (length(v_had) >= 9 and right(v_had, 9) = right(v_digits, 9))) then
      -- the same buyer updating their details
      update public.customers set
        full_name = v_name, address = v_address, area = v_city, country = v_country,
        lang = case when lang = '' and v_lang = 'ar' then 'ar' else lang end,
        ig_form_at = now(), updated_at = now()
      where id = c.id;
      return jsonb_build_object('status', 'updated', 'code', c.code, 'id', c.id);
    end if;
    if c.phone = '' and c.address = '' and c.profile_id is null then
      -- a buyer staff added from an Instagram win, with no details yet: fill them in, handle still to check
      update public.customers set
        full_name = case when full_name = '' then v_name else full_name end,
        phone = v_phone, address = v_address, area = v_city, country = v_country,
        lang = case when lang = '' and v_lang = 'ar' then 'ar' else lang end,
        ig_form_at = now(), ig_unchecked = true, updated_at = now()
      where id = c.id;
      return jsonb_build_object('status', 'filled', 'code', c.code, 'id', c.id);
    end if;
    -- someone else's details on this handle: staff check with them on Instagram
    insert into public.ig_form_entries (instagram, full_name, phone, country, city, address, lang, customer_id)
    values (v_ig, v_name, v_phone, v_country, v_city, v_address, v_lang, c.id);
    return jsonb_build_object('status', 'review');
  end if;

  -- a new buyer, with the next code (B0001, B0002, … B10000)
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
