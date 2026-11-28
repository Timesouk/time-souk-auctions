-- Back office, part 6: a different card fee for international cards. Run after 0011
-- (Supabase › SQL Editor › New query › paste › Run). Safe to run again: nothing is dropped and no data is changed.
--
-- office_settings.card_fee_intl_pct   the fee on card links for international buyers (UAE cards keep card_fee_pct)
-- invoice_adjustments.card_scope      '' = decide from the buyer's country (outside the UAE = international),
--                                     'local' = always the UAE card fee, 'intl' = always the international fee
-- card_links.intl                     the link was made with the international fee; its payment is recorded as
--                                     "Card link (Ziina, international)" so the fee inside it is worked out at that rate

alter table public.office_settings add column if not exists card_fee_intl_pct numeric(5,2) not null default 5;

alter table public.invoice_adjustments add column if not exists card_scope text not null default '';
alter table public.invoice_adjustments drop constraint if exists invoice_adjustments_card_scope_check;
alter table public.invoice_adjustments add constraint invoice_adjustments_card_scope_check check (card_scope in ('', 'local', 'intl'));

alter table public.card_links add column if not exists intl boolean not null default false;

notify pgrst, 'reload schema';
