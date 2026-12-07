-- Back office, part 7: a standard delivery fee for international orders. Run after 0012
-- (Supabase › SQL Editor › New query › paste › Run). Safe to run again: nothing is dropped and no data is changed.
--
-- office_settings.intl_fee       added to invoices for buyers outside the UAE (AED 150); empty = type it on each invoice
-- office_settings.intl_fee_from  only auctions on or after this date get it, so invoices from earlier auctions keep
--                                exactly what they had. It starts as the day this file is run; change it in
--                                Back office settings to apply it to earlier auctions too.
-- A delivery fee typed on an invoice's page still wins over the standard one.

alter table public.office_settings add column if not exists intl_fee numeric(10,2) default 150;
alter table public.office_settings add column if not exists intl_fee_from date default current_date;
alter table public.office_settings drop constraint if exists office_settings_intl_fee_check;
alter table public.office_settings add constraint office_settings_intl_fee_check check (intl_fee is null or intl_fee >= 0);

notify pgrst, 'reload schema';
