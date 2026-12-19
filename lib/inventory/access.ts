// Who may open the Inventory page: only its owner (set in Supabase), and only after typing the inventory password in
// this browser. An unlocked browser stays open for 30 minutes after the last use, and 12 hours at most.
import { cookies } from "next/headers";
import { adminClient } from "@/lib/supabase/admin";
import { getStaff, type Staff } from "@/lib/staff";
import { IS_PREVIEW } from "@/lib/env";
import { tokenHash } from "./password";
import type { CashLine, InvData, InvItem, InvMoney, InvPerson } from "./types";

export const COOKIE = "ts_inventory";
export const IDLE_MINUTES = 30;
export const MAX_HOURS = 12;
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;

export type Gate =
  | { state: "setup"; message: string }
  | { state: "no-owner" }
  | { state: "not-owner" }
  | { state: "no-password"; staff: Staff }
  | { state: "locked"; staff: Staff; lockedUntil: string | null }
  | { state: "open"; staff: Staff };

type Settings = { owner_id: string | null; password_hash: string | null; failed: number; locked_until: string | null };

export async function readSettings(): Promise<Settings> {
  const { data, error } = await adminClient().from("inv_settings").select("owner_id, password_hash, failed, locked_until").eq("id", 1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("inv_settings is empty");
  return { ...data, failed: Number(data.failed) || 0 } as Settings;
}

/** Is this staff member the inventory's owner? (For the sidebar; false whenever anything is missing.) */
export async function isInventoryOwner(staffId: string | null | undefined): Promise<boolean> {
  if (IS_PREVIEW) return true;
  if (!staffId) return false;
  try {
    const { data } = await adminClient().from("inv_settings").select("owner_id").eq("id", 1).maybeSingle();
    return !!data?.owner_id && data.owner_id === staffId;
  } catch {
    return false;
  }
}

/** Where this visitor stands. touch: keep an unlocked browser open for another 30 minutes. */
export async function inventoryGate(touch = true): Promise<Gate> {
  const staff = await getStaff();
  if (!staff) return { state: "not-owner" };
  let s: Settings;
  try {
    s = await readSettings();
  } catch (e) {
    const msg = (e as Error).message || "";
    return staff.role === "admin" && /inv_settings|does not exist|schema cache|could not find|empty/i.test(msg)
      ? { state: "setup", message: "The inventory needs one database update: run supabase/migrations/0016_private_inventory.sql in the Supabase SQL Editor." }
      : { state: "not-owner" };
  }
  if (!s.owner_id) return staff.role === "admin" ? { state: "no-owner" } : { state: "not-owner" };
  if (s.owner_id !== staff.id) return { state: "not-owner" };
  if (!s.password_hash) return { state: "no-password", staff };
  const lockedUntil = s.locked_until && Date.parse(s.locked_until) > Date.now() ? s.locked_until : null;
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return { state: "locked", staff, lockedUntil };
  const sb = adminClient();
  const { data: sess } = await sb.from("inv_sessions").select("token_hash, owner_id, expires_at, created_at").eq("token_hash", tokenHash(token)).maybeSingle();
  const now = Date.now();
  if (!sess || sess.owner_id !== staff.id || Date.parse(sess.expires_at) <= now || Date.parse(sess.created_at) + MAX_HOURS * 3600e3 <= now) {
    if (sess) await sb.from("inv_sessions").delete().eq("token_hash", sess.token_hash);
    return { state: "locked", staff, lockedUntil };
  }
  if (touch && Date.parse(sess.expires_at) - now < (IDLE_MINUTES - 1) * 60e3) {
    await sb.from("inv_sessions").update({ expires_at: new Date(now + IDLE_MINUTES * 60e3).toISOString() }).eq("token_hash", sess.token_hash);
  }
  return { state: "open", staff };
}

const n = (v: unknown) => (v == null || v === "" ? null : Number(v));

/** Everything in the inventory. Server only, after inventoryGate() said "open". */
export async function loadInventory(): Promise<InvData> {
  const sb = adminClient();
  const [p, i, m, s] = await Promise.all([
    sb.from("inv_people").select("*").order("name"),
    sb.from("inv_items").select("*").order("code"),
    sb.from("inv_money").select("*").order("on_date").order("created_at"),
    sb.from("inv_settings").select("cash, cash_on").eq("id", 1).maybeSingle()
  ]);
  const err = p.error || i.error || m.error || s.error;
  if (err) throw new Error(err.message);
  const people: InvPerson[] = (p.data || []).map(r => ({ id: r.id, name: r.name, kind: r.kind, phone: r.phone || "", share_pct: n(r.share_pct), notes: r.notes || "" }));
  const items: InvItem[] = (i.data || []).map(r => ({
    id: r.id,
    code: r.code,
    watch: r.watch,
    details: r.details || "",
    bought_on: r.bought_on,
    bought_from: r.bought_from || "",
    cost: Number(r.cost) || 0,
    asking: n(r.asking),
    investor_id: r.investor_id,
    investor_amount: n(r.investor_amount),
    investor_pct: n(r.investor_pct),
    investor_new: r.investor_new !== false,
    sold_on: r.sold_on,
    sold_price: n(r.sold_price),
    sold_to_id: r.sold_to_id,
    paid_now: n(r.paid_now),
    notes: r.notes || ""
  }));
  const money: InvMoney[] = (m.data || []).map(r => ({ id: r.id, on_date: r.on_date, kind: r.kind, person_id: r.person_id, item_id: r.item_id, amount: Number(r.amount) || 0, note: r.note || "" }));
  const cash: CashLine[] = Array.isArray(s.data?.cash) ? (s.data!.cash as CashLine[]).map(c => ({ name: String(c.name || ""), amount: Number(c.amount) || 0 })) : [];
  return { people, items, money, cash, cash_on: s.data?.cash_on || null };
}

/** Today in Dubai. */
export const dubaiToday = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
