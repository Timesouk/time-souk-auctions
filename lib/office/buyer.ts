// A website buyer's own back-office records: their buyer, deposits, purchases (server only).
import { adminClient } from "../supabase/admin";
import { cardIntl, cardRate, r2 } from "./engine";
import type { OfficeSettings } from "./types";

export const MIN_DEPOSIT = 100;

export type BuyerRow = { id: string; code: string; full_name: string; country: string; demo: boolean | null };

/** The back-office buyer linked to this website account, or null (not linked yet, or the back office isn't set up). */
export async function buyerForProfile(profileId: string): Promise<BuyerRow | null> {
  const { data, error } = await adminClient().from("customers").select("id, code, full_name, country, demo").eq("profile_id", profileId).maybeSingle();
  if (error) return null;
  return (data as BuyerRow) || null;
}

export type DepositInfo = {
  bank: { name: string; account: string; iban: string; swift: string; holder: string } | null;
  cardPct: number;
  cardIntlPct: number;
};

/** Bank details and card fees from the back office's Settings. */
export async function depositInfo(): Promise<DepositInfo> {
  const { data } = await adminClient().from("office_settings").select("*").eq("id", 1).maybeSingle();
  const s = (data || {}) as Partial<OfficeSettings>;
  const bank = s.bank_iban || s.bank_account
    ? { name: s.bank_name || "", account: s.bank_account || "", iban: s.bank_iban || "", swift: s.bank_swift || "", holder: s.legal_name || s.trading_name || "The Time Souk" }
    : null;
  return { bank, cardPct: Number(s.card_fee_pct ?? 3), cardIntlPct: Number(s.card_fee_intl_pct ?? 5) };
}

/** What a card deposit costs: the deposit plus the card fee (international outside the UAE). */
export function cardDeposit(amount: number, country: string, info: DepositInfo) {
  const intl = cardIntl("", country);
  const rate = cardRate({ card_fee_pct: info.cardPct, card_fee_intl_pct: info.cardIntlPct } as OfficeSettings, intl);
  const card = r2(amount * (1 + rate));
  return { intl, pct: r2(rate * 100), fee: r2(card - amount), card };
}
