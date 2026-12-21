// A website buyer's own back-office records (server only).
import { adminClient } from "../supabase/admin";
import { settleCardLink, type CardLinkRow } from "./cards";

/** Deposits: from AED 1,000, in steps of AED 1,000, with no fees. */
export const MIN_DEPOSIT = 1000;
export const DEPOSIT_STEP = 1000;
export const MAX_DEPOSIT = 1_000_000;

export type BuyerRow = { id: string; code: string; full_name: string; country: string; demo: boolean | null };

/** The back-office buyer linked to this website account, or null (not linked yet, or the back office isn't set up). */
export async function buyerForProfile(profileId: string): Promise<BuyerRow | null> {
  const { data, error } = await adminClient().from("customers").select("id, code, full_name, country, demo").eq("profile_id", profileId).maybeSingle();
  if (error) return null;
  return (data as BuyerRow) || null;
}

/** Instagram-form buyers have no account: their deposit page is a signed link carrying their buyer code. */
export async function buyerByCode(code: string): Promise<(BuyerRow & { flag: string }) | null> {
  const { data, error } = await adminClient().from("customers").select("id, code, full_name, country, demo, flag").eq("code", code).maybeSingle();
  if (error) return null;
  return (data as BuyerRow & { flag: string }) || null;
}

/** Back from Ziina: records any of this buyer's recent deposit links that are now paid. Returns the newest one's amount if it's paid. */
export async function settleRecentDeposits(customerId: string): Promise<number> {
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const { data } = await adminClient()
    .from("card_links").select("*")
    .eq("customer_id", customerId).eq("kind", "Deposit").gte("created_at", since)
    .order("created_at", { ascending: false }).limit(5);
  // the newest link is the one they just paid; older ones are checked too, in case one was missed
  let latest = 0;
  for (const [i, l] of (data || []).entries()) {
    const row = { ...l, amount: Number(l.amount), fee: Number(l.fee), card_amount: Number(l.card_amount) } as CardLinkRow;
    try {
      const st = await settleCardLink(row);
      if (i === 0 && st === "paid") latest = row.amount;
    } catch {
      /* the every-minute job tries again */
    }
  }
  return latest;
}
