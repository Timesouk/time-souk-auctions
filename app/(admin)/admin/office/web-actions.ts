"use server";
// Website buyers in the back office: sign-ups and Instagram form entries whose handle staff need to confirm.
import { revalidatePath } from "next/cache";
import { adminClient } from "@/lib/supabase/admin";
import { requireStaff, type Staff } from "@/lib/staff";
import { IS_PREVIEW } from "@/lib/env";
import { nextCustomerCode } from "@/lib/office/engine";
import { fetchAll } from "@/lib/office/load";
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

/**
 * Staff checked it's the same person: the website account joins that buyer, and its Instagram handle counts as checked.
 * `takeOver`: the buyer belongs to another website account whose handle nobody checked (someone registered the handle
 * first). Only the handle moves: that buyer keeps its own history without the handle, and this account becomes a
 * buyer with it.
 */
export async function linkSignUp(profileId: string, customerId: string, takeOver = false) {
  return guard(async () => {
    const db = adminClient();
    const { data: c } = await db.from("customers").select("id, code, instagram, profile_id").eq("id", customerId).maybeSingle();
    if (!c) return bad("That buyer isn't in Buyers any more.");
    const { data: other } = await db.from("customers").select("code").eq("profile_id", profileId).maybeSingle();
    if (other && other.code !== c.code) return bad(`That account is already buyer ${other.code}.`);
    const confirm = async () => {
      const { error } = await db.from("profiles").update({ instagram_confirmed: true }).eq("id", profileId);
      return error ? ` (The handle couldn't be marked checked: ${/duplicate|unique/i.test(error.message) ? "another website account has it checked" : error.message}.)` : "";
    };

    if (c.profile_id && c.profile_id !== profileId) {
      if (!takeOver) return bad(`${c.code} already has a website account.`);
      const { data: holder } = await db.from("profiles").select("instagram_confirmed, full_name, email").eq("id", c.profile_id).maybeSingle();
      if (holder?.instagram_confirmed) return bad(`${c.code}'s handle was checked as ${holder.full_name || holder.email}'s. Uncheck it in Website bidders first.`);
      const { error: e1 } = await db.from("customers")
        .update({ instagram: null, notes: `@${c.instagram} moved to another website account after staff checked it.`, updated_at: new Date().toISOString() })
        .eq("id", c.id);
      if (e1) return bad(e1.message);
      const warn = await confirm();
      const { data: code } = await db.rpc("sync_customer", { p_profile: profileId });
      refresh();
      return ok(
        `@${c.instagram} now belongs to this account${code ? `, buyer ${code}` : ""}. ${c.code} keeps its own history without the handle` +
        ` (suspend that account in Website bidders if it wasn't genuine). Instagram wins already on ${c.code}: change their winner on Lots & results.${warn}`
      );
    }

    const { error } = await db.from("customers").update({ profile_id: profileId }).eq("id", c.id);
    if (error) return bad(error.message);
    // staff checked it: a handle from the Instagram form (0017) counts as checked too
    await db.from("customers").update({ ig_unchecked: false }).eq("id", c.id);
    const warn = await confirm();
    await db.rpc("sync_customer", { p_profile: profileId });
    refresh();
    return ok(`Linked: the website account is now buyer ${c.code}, with its Instagram handle checked.${warn}`);
  });
}

/** Not the same person: they get a buyer of their own, without the handle (it stays with the existing buyer). */
export async function separateSignUp(profileId: string) {
  return guard(async () => {
    const db = adminClient();
    const { data: had } = await db.from("customers").select("code").eq("profile_id", profileId).maybeSingle();
    if (had) return bad(`That account is already buyer ${had.code}.`);
    const { data: p } = await db.from("profiles").select("full_name, email, phone, country, city, address, lang").eq("id", profileId).maybeSingle();
    if (!p) return bad("That website account isn't there any more.");
    for (let i = 0; i < 4; i++) {
      const code = nextCustomerCode(await fetchAll<{ code: string }>(db, "customers", "code", "code"));
      const { error } = await db.from("customers").insert({
        code, instagram: null, full_name: p.full_name || "", phone: p.phone || "", email: p.email || "", address: p.address || "", area: p.city || "",
        country: p.country === "United Arab Emirates" ? "" : p.country || "", lang: p.lang === "ar" ? "ar" : "", profile_id: profileId,
        notes: "Website sign-up whose Instagram handle belongs to another buyer: kept separate, without the handle."
      });
      if (!error) {
        refresh();
        return ok(`They're buyer ${code} now, without the Instagram handle. Their Instagram wins stay with the existing buyer.`);
      }
      if (error.code !== "23505") return bad(error.message);
    }
    return bad("Couldn't give them a buyer code. Try again.");
  });
}

/** Staff checked the handle belongs to this buyer (typed at website sign-up, or on the Instagram form). */
export async function confirmBuyerInstagram(customerId: string) {
  return guard(async () => {
    const db = adminClient();
    const { data: c } = await db.from("customers").select("code, instagram, profile_id").eq("id", customerId).maybeSingle();
    if (!c) return bad("That buyer isn't in Buyers any more.");
    // the Instagram form (0017): the flag is on the buyer
    const { error: e0 } = await db.from("customers").update({ ig_unchecked: false }).eq("id", customerId);
    if (e0 && !/ig_unchecked/.test(e0.message)) return bad(e0.message);
    if (c.profile_id) {
      const { error } = await db.from("profiles").update({ instagram_confirmed: true }).eq("id", c.profile_id);
      if (error) return bad(/duplicate|unique/i.test(error.message) ? `Another website account already has @${c.instagram} checked.` : error.message);
    }
    refresh();
    revalidatePath("/admin/bidders");
    return ok(`@${c.instagram} checked: it's ${c.code}'s.`);
  });
}

/**
 * Instagram form entry whose handle is an existing buyer's, with other contact details: staff messaged the handle and
 * it's the same person. The buyer gets the details from the form, and the handle counts as checked.
 */
export async function linkFormEntry(entryId: string) {
  return guard(async staff => {
    const db = adminClient();
    const { data: e } = await db.from("ig_form_entries").select("*").eq("id", entryId).maybeSingle();
    if (!e || e.status !== "open") return bad("That entry has already been dealt with.");
    const { data: c } = await db.from("customers").select("id, code, instagram").eq("id", e.customer_id).maybeSingle();
    if (!c) return bad("That buyer isn't in Buyers any more.");
    const { error } = await db.from("customers").update({
      full_name: e.full_name, phone: e.phone, address: e.address, area: e.city, country: e.country,
      ig_form_at: e.created_at, ig_unchecked: false, updated_at: new Date().toISOString()
    }).eq("id", c.id);
    if (error) return bad(error.message);
    await db.from("ig_form_entries").update({ status: "linked", handled_at: new Date().toISOString(), handled_by: staff.id }).eq("id", entryId);
    refresh();
    return ok(`${c.code} (@${c.instagram}) now has the details from the form: ${e.full_name}, ${e.phone}.`);
  });
}

/** Not the same person (someone typed another person's handle): the entry is dropped and the buyer stays as it was. */
export async function dismissFormEntry(entryId: string) {
  return guard(async staff => {
    const db = adminClient();
    const { error } = await db.from("ig_form_entries").update({ status: "dismissed", handled_at: new Date().toISOString(), handled_by: staff.id }).eq("id", entryId).eq("status", "open");
    if (error) return bad(error.message);
    refresh();
    return ok("Dropped. The buyer keeps their own details.");
  });
}
