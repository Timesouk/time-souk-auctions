"use server";
// Website buyer accounts in the back office: deposits buyers say they sent by bank transfer,
// and sign-ups whose Instagram handle staff need to confirm.
import { revalidatePath } from "next/cache";
import { adminClient } from "@/lib/supabase/admin";
import { requireStaff, type Staff } from "@/lib/staff";
import { IS_PREVIEW } from "@/lib/env";
import { booksClosedUpTo, closedMessage } from "@/lib/office/lock";
import type { Result } from "../actions";

const ok = (message: string, id?: string): Result => ({ ok: true, message, id });
const bad = (message: string): Result => ({ ok: false, message });

async function guard(fn: (staff: Staff) => Promise<Result>): Promise<Result> {
  try {
    if (IS_PREVIEW) return bad("Preview mode: connect Supabase to save.");
    return await fn(await requireStaff());
  } catch (e) {
    return bad((e as Error).message || "Something went wrong");
  }
}
const refresh = () => revalidatePath("/admin/office", "layout");

/** The transfer arrived: it goes on Payments as the buyer's deposit. */
export async function recordDepositNotice(id: string, amountTyped?: string) {
  return guard(async staff => {
    const db = adminClient();
    const { data: n } = await db.from("deposit_notices").select("*").eq("id", id).maybeSingle();
    if (!n || n.status !== "open") return bad("This one has already been dealt with.");
    if (!n.customer_id) return bad("This buyer isn't in Buyers any more.");
    const amount = amountTyped ? Math.round(Number(String(amountTyped).replace(/[^\d.]/g, "")) * 100) / 100 : Number(n.amount);
    if (!(amount > 0)) return bad("Type the amount that arrived.");
    const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
    const lock = await booksClosedUpTo();
    if (lock && today <= lock) return bad(closedMessage(lock));
    // claim it first, so two staff pressing Record at once can't record it twice
    const { data: claimed } = await db.from("deposit_notices").update({ status: "recorded", handled_at: new Date().toISOString() }).eq("id", id).eq("status", "open").select("id");
    if (!claimed?.length) return bad("This one has already been dealt with.");
    const { data: entry, error } = await db
      .from("ledger")
      .insert({
        kind: "Deposit", customer_id: n.customer_id, invoice_no: "", method: "Bank transfer", amount,
        reference: n.reference || "", received_by: staff.name, notes: "Sent from the website (bank transfer)", created_by: staff.id
      })
      .select("id")
      .single();
    if (error) {
      await db.from("deposit_notices").update({ status: "open", handled_at: null }).eq("id", id);
      return bad(error.message);
    }
    await db.from("deposit_notices").update({ ledger_id: entry.id }).eq("id", id);
    refresh();
    return ok(`Deposit of AED ${amount.toLocaleString("en-US")} recorded. It comes off the buyer's invoices automatically.`);
  });
}

/** Didn't arrive, or it was a mistake: take it off the list. */
export async function dismissDepositNotice(id: string) {
  return guard(async () => {
    const { error } = await adminClient().from("deposit_notices").update({ status: "dismissed", handled_at: new Date().toISOString() }).eq("id", id).eq("status", "open");
    if (error) return bad(error.message);
    refresh();
    return ok("Taken off the list.");
  });
}

/** Staff checked it's the same person: the website account joins that buyer. */
export async function linkSignUp(profileId: string, customerId: string) {
  return guard(async () => {
    const db = adminClient();
    const { data: c } = await db.from("customers").select("id, code, profile_id").eq("id", customerId).maybeSingle();
    if (!c) return bad("That buyer isn't in Buyers any more.");
    if (c.profile_id && c.profile_id !== profileId) return bad(`${c.code} already has a website account.`);
    const { data: other } = await db.from("customers").select("code").eq("profile_id", profileId).maybeSingle();
    if (other && other.code !== c.code) return bad(`That account is already buyer ${other.code}.`);
    const { error } = await db.from("customers").update({ profile_id: profileId }).eq("id", c.id);
    if (error) return bad(error.message);
    await db.rpc("sync_customer", { p_profile: profileId });
    refresh();
    return ok(`Linked: the website account is now buyer ${c.code}. Their details came across from the website.`);
  });
}
