// A website buyer's own back-office records (server only).
import { adminClient } from "../supabase/admin";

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
