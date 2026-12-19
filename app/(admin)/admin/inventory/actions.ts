"use server";
// The owner's private inventory: unlocking it, and every change made on its page. Each action checks again that it's
// the owner, with this browser unlocked, before touching anything.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { adminClient } from "@/lib/supabase/admin";
import { getStaff } from "@/lib/staff";
import { IS_PREVIEW } from "@/lib/env";
import { COOKIE, IDLE_MINUTES, LOCK_MINUTES, MAX_HOURS, MAX_TRIES, dubaiToday, inventoryGate, loadInventory, readSettings } from "@/lib/inventory/access";
import { checkPassword, hashPassword, newToken, passwordProblem, tokenHash } from "@/lib/inventory/password";
import { nextCode, r2 } from "@/lib/inventory/calc";
import { MONEY_KINDS, type CashLine, type InvPerson, type MoneyKind, type PersonKind } from "@/lib/inventory/types";
import type { Result } from "../actions";

const ok = (message: string, id?: string): Result => ({ ok: true, message, id });
const bad = (message: string): Result => ({ ok: false, message });
const NEEDS = "Run supabase/migrations/0016_private_inventory.sql in the Supabase SQL Editor first.";
const LOCKED = "The inventory locked itself. Type your inventory password again.";

const str = (v: unknown, n = 300) => String(v ?? "").trim().slice(0, n);
const ymd = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : null);
const amount = (v: unknown): number | null => {
  const t = String(v ?? "").replace(/[^\d.-]/g, "");
  if (!t || t === "-" || t === ".") return null;
  const x = r2(Number(t));
  return Number.isFinite(x) ? x : null;
};
const pct = (v: unknown): number | null => {
  const x = amount(v);
  return x == null ? null : Math.min(100, Math.max(0, x));
};
const refresh = () => revalidatePath("/admin/inventory");
const friendly = (e: unknown) => {
  const m = (e as Error)?.message || "Something went wrong";
  if (/inv_(settings|items|money|people|sessions)/.test(m) && /does not exist|schema cache|could not find/i.test(m)) return NEEDS;
  if (/inv_people_name_idx|duplicate key/i.test(m)) return "There's already someone with that name and type.";
  if (/violates foreign key/i.test(m)) return "It's still used by a watch or a money entry. Change or delete those first.";
  return m;
};

/** Run fn only for the owner with this browser unlocked. */
async function open(fn: () => Promise<Result>): Promise<Result> {
  if (IS_PREVIEW) return bad("Preview mode: connect Supabase to save.");
  try {
    const g = await inventoryGate();
    if (g.state !== "open") return bad(g.state === "locked" || g.state === "no-password" ? LOCKED : "Only the inventory's owner can do this.");
    const r = await fn();
    if (r.ok) refresh();
    return r;
  } catch (e) {
    return bad(friendly(e));
  }
}

async function startSession(ownerId: string) {
  const sb = adminClient();
  const token = newToken();
  await sb.from("inv_sessions").delete().lt("expires_at", new Date().toISOString());
  const { error } = await sb.from("inv_sessions").insert({ token_hash: tokenHash(token), owner_id: ownerId, expires_at: new Date(Date.now() + IDLE_MINUTES * 60e3).toISOString() });
  if (error) throw new Error(error.message);
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/admin", maxAge: MAX_HOURS * 3600 });
}

/** The owner, signed in (whatever the lock says), or a reason. */
async function owner(): Promise<{ id: string } | string> {
  const staff = await getStaff();
  if (!staff) return "Sign in first.";
  const s = await readSettings();
  if (!s.owner_id || s.owner_id !== staff.id) return "Only the inventory's owner can do this.";
  return { id: staff.id };
}

// ───────────────────────────── password ─────────────────────────────

export async function setInventoryPassword(pw: string, again: string): Promise<Result> {
  if (IS_PREVIEW) return bad("Preview mode: connect Supabase to save.");
  try {
    const me = await owner();
    if (typeof me === "string") return bad(me);
    const s = await readSettings();
    if (s.password_hash) return bad("The inventory already has a password. Type it to open the page.");
    const p = String(pw || "");
    const problem = passwordProblem(p);
    if (problem) return bad(problem);
    if (p !== String(again || "")) return bad("The two passwords aren't the same.");
    const { data: done, error } = await adminClient()
      .from("inv_settings")
      .update({ password_hash: hashPassword(p), failed: 0, locked_until: null, updated_at: new Date().toISOString() })
      .eq("id", 1)
      .is("password_hash", null)
      .select("id");
    if (error) throw new Error(error.message);
    if (!done?.length) return bad("The inventory already has a password. Type it to open the page.");
    await startSession(me.id);
    refresh();
    return ok("Password saved. The inventory is open.");
  } catch (e) {
    return bad(friendly(e));
  }
}

export async function unlockInventory(pw: string): Promise<Result> {
  if (IS_PREVIEW) return bad("Preview mode: connect Supabase to save.");
  try {
    const me = await owner();
    if (typeof me === "string") return bad(me);
    const s = await readSettings();
    if (!s.password_hash) return bad("Choose a password first.");
    if (s.locked_until && Date.parse(s.locked_until) > Date.now()) {
      const mins = Math.ceil((Date.parse(s.locked_until) - Date.now()) / 60e3);
      return bad(`Too many wrong tries. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
    }
    const sb = adminClient();
    if (!checkPassword(String(pw || ""), s.password_hash)) {
      const failed = s.failed + 1;
      const lock = failed >= MAX_TRIES;
      await sb.from("inv_settings").update({ failed: lock ? 0 : failed, locked_until: lock ? new Date(Date.now() + LOCK_MINUTES * 60e3).toISOString() : null }).eq("id", 1);
      return bad(lock ? `Wrong password. Locked for ${LOCK_MINUTES} minutes after ${MAX_TRIES} wrong tries.` : `Wrong password. ${MAX_TRIES - failed} more tr${MAX_TRIES - failed === 1 ? "y" : "ies"} before it locks for ${LOCK_MINUTES} minutes.`);
    }
    await sb.from("inv_settings").update({ failed: 0, locked_until: null }).eq("id", 1);
    await startSession(me.id);
    refresh();
    return ok("Open.");
  } catch (e) {
    return bad(friendly(e));
  }
}

export async function lockInventory(): Promise<Result> {
  if (IS_PREVIEW) return ok("Preview mode.");
  try {
    const jar = await cookies();
    const token = jar.get(COOKIE)?.value;
    if (token) await adminClient().from("inv_sessions").delete().eq("token_hash", tokenHash(token));
    jar.delete({ name: COOKIE, path: "/admin" });
    refresh();
    return ok("Locked.");
  } catch (e) {
    return bad(friendly(e));
  }
}

export async function changeInventoryPassword(current: string, pw: string, again: string): Promise<Result> {
  return open(async () => {
    const s = await readSettings();
    if (!checkPassword(String(current || ""), s.password_hash)) return bad("Your current inventory password isn't right.");
    const p = String(pw || "");
    const problem = passwordProblem(p);
    if (problem) return bad(problem);
    if (p !== String(again || "")) return bad("The two new passwords aren't the same.");
    const sb = adminClient();
    const { error } = await sb.from("inv_settings").update({ password_hash: hashPassword(p), updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) throw new Error(error.message);
    // every other unlocked browser locks
    const token = (await cookies()).get(COOKIE)?.value;
    await sb.from("inv_sessions").delete().neq("token_hash", token ? tokenHash(token) : "");
    return ok("Password changed. Any other browser where the inventory was open is locked now.");
  });
}

// ───────────────────────────── people ─────────────────────────────

async function people(): Promise<InvPerson[]> {
  const { data, error } = await adminClient().from("inv_people").select("id, name, kind, phone, share_pct, notes");
  if (error) throw new Error(error.message);
  return (data || []) as InvPerson[];
}

/**
 * The person with this name: for partners and investors, of that kind (made if new); for anyone else (buyers,
 * people who owe you), whoever has the name, else a new "other".
 */
async function personId(nameRaw: unknown, kind: PersonKind | "any", list?: InvPerson[]): Promise<string | Result> {
  const name = str(nameRaw, 80).replace(/\s+/g, " ");
  if (name.length < 2) return bad(kind === "investor" ? "Type the investor's name." : kind === "partner" ? "Type the partner's name." : "Type the person's name.");
  const all = list || (await people());
  const same = all.filter(p => p.name.toLowerCase() === name.toLowerCase());
  const hit = kind === "any" ? same.find(p => p.kind === "other") || same[0] : same.find(p => p.kind === kind);
  if (hit) return hit.id;
  const { data, error } = await adminClient().from("inv_people").insert({ name, kind: kind === "any" ? "other" : kind }).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export type PersonInput = { id: string; name: string; kind: PersonKind; phone: string; share_pct: string; notes: string };

export async function savePerson(input: PersonInput): Promise<Result> {
  return open(async () => {
    const name = str(input.name, 80).replace(/\s+/g, " ");
    if (name.length < 2) return bad("Type a name.");
    const kind: PersonKind = (["partner", "investor", "other"] as const).includes(input.kind) ? input.kind : "other";
    const row = { name, kind, phone: str(input.phone, 40), share_pct: kind === "investor" ? pct(input.share_pct) : null, notes: str(input.notes, 500) };
    const sb = adminClient();
    if (kind !== "investor" && input.id) {
      const { count } = await sb.from("inv_items").select("id", { count: "exact", head: true }).eq("investor_id", input.id);
      if (count) return bad("They're the investor on a watch, so they stay an investor.");
    }
    const { error } = input.id ? await sb.from("inv_people").update(row).eq("id", input.id) : await sb.from("inv_people").insert(row);
    if (error) throw new Error(error.message);
    return ok(`${name} saved.`);
  });
}

export async function deletePerson(id: string): Promise<Result> {
  return open(async () => {
    const { error } = await adminClient().from("inv_people").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return ok("Deleted.");
  });
}

// ───────────────────────────── watches ─────────────────────────────

export type WatchInput = {
  id: string;
  watch: string;
  details: string;
  bought_on: string;
  bought_from: string;
  cost: string;
  asking: string;
  whose: "ours" | "investor";
  investor: string;
  investor_amount: string;
  investor_pct: string;
  investor_new: boolean;
  notes: string;
};

export async function saveWatch(input: WatchInput): Promise<Result> {
  return open(async () => {
    const watch = str(input.watch, 200);
    if (watch.length < 2) return bad("Type the watch (brand, model, reference).");
    const cost = amount(input.cost);
    if (cost == null || cost < 0) return bad("Type what it cost.");
    const asking = amount(input.asking);
    let investor_id: string | null = null;
    let investor_amount: number | null = null;
    let investor_pct: number | null = null;
    if (input.whose === "investor") {
      const list = await people();
      const pid = await personId(input.investor, "investor", list);
      if (typeof pid !== "string") return pid;
      investor_id = pid;
      investor_amount = amount(input.investor_amount) ?? cost;
      if (investor_amount <= 0) return bad("Type how much of it is the investor's money.");
      if (investor_amount > cost) return bad("The investor's money can't be more than the watch cost.");
      investor_pct = pct(input.investor_pct) ?? list.find(p => p.id === pid)?.share_pct ?? null;
      if (investor_pct == null) return bad("Type the investor's share of the profit (%).");
    }
    const row = {
      watch,
      details: str(input.details, 500),
      bought_on: ymd(input.bought_on),
      bought_from: str(input.bought_from, 120),
      cost,
      asking: asking && asking > 0 ? asking : null,
      investor_id,
      investor_amount,
      investor_pct,
      investor_new: input.whose === "investor" ? input.investor_new !== false : true,
      notes: str(input.notes, 1000),
      updated_at: new Date().toISOString()
    };
    const sb = adminClient();
    if (input.id) {
      const { error } = await sb.from("inv_items").update(row).eq("id", input.id);
      if (error) throw new Error(error.message);
      return ok(`${watch} saved.`);
    }
    // a code that's free even if two saves land together
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: codes } = await sb.from("inv_items").select("code");
      const code = nextCode((codes || []).map(c => c.code as string));
      const { error } = await sb.from("inv_items").insert({ ...row, code });
      if (!error) return ok(`${code} · ${watch} added to stock.`);
      if (!/duplicate key/i.test(error.message)) throw new Error(error.message);
    }
    return bad("Couldn't number the watch. Try again.");
  });
}

export async function deleteWatch(id: string): Promise<Result> {
  return open(async () => {
    const sb = adminClient();
    const { count } = await sb.from("inv_money").select("id", { count: "exact", head: true }).eq("item_id", id);
    if (count) return bad("Money entries are linked to this watch (payments to its investor). Delete those first.");
    const { error } = await sb.from("inv_items").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return ok("Watch deleted.");
  });
}

export type SaleInput = { id: string; sold_on: string; sold_price: string; paid_now: string; buyer: string };

export async function sellWatch(input: SaleInput): Promise<Result> {
  return open(async () => {
    const price = amount(input.sold_price);
    if (price == null || price <= 0) return bad("Type what it sold for.");
    const paidRaw = amount(input.paid_now);
    const paid = paidRaw == null ? price : paidRaw;
    if (paid < 0) return bad("What you received can't be below zero.");
    if (paid > price) return bad("What you received can't be more than the price. Extra money they gave you: add it under Money in / out.");
    let sold_to_id: string | null = null;
    if (str(input.buyer)) {
      const pid = await personId(input.buyer, "any");
      if (typeof pid !== "string") return pid;
      sold_to_id = pid;
    } else if (paid < price) return bad("They still owe you part of it: type who bought it.");
    const sb = adminClient();
    const { data: it, error: e1 } = await sb.from("inv_items").select("id, code").eq("id", input.id).maybeSingle();
    if (e1) throw new Error(e1.message);
    if (!it) return bad("Choose the watch that sold.");
    const { error } = await sb
      .from("inv_items")
      .update({ sold_on: ymd(input.sold_on) || dubaiToday(), sold_price: price, paid_now: paid === price ? null : paid, sold_to_id, updated_at: new Date().toISOString() })
      .eq("id", input.id);
    if (error) throw new Error(error.message);
    return ok(`${it.code} marked sold for AED ${price.toLocaleString("en-US")}${paid < price ? `; AED ${r2(price - paid).toLocaleString("en-US")} still to come` : ""}.`);
  });
}

export async function unsellWatch(id: string): Promise<Result> {
  return open(async () => {
    const sb = adminClient();
    const { count } = await sb.from("inv_money").select("id", { count: "exact", head: true }).eq("item_id", id);
    if (count) return bad("Payments to its investor are linked to this sale. Delete them first (Money history).");
    const { error } = await sb.from("inv_items").update({ sold_on: null, sold_price: null, paid_now: null, sold_to_id: null, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error(error.message);
    return ok("Back in stock.");
  });
}

// ───────────────────────────── money ─────────────────────────────

export type MoneyInput = { kind: MoneyKind; person: string; amount: string; on_date: string; note: string };

export async function addMoney(input: MoneyInput): Promise<Result> {
  return open(async () => {
    const k = MONEY_KINDS.find(m => m.kind === input.kind);
    if (!k) return bad("Choose what happened.");
    const amt = amount(input.amount);
    if (amt == null || amt <= 0) return bad("Type the amount.");
    const pid = await personId(input.person, k.who);
    if (typeof pid !== "string") return pid;
    const { error } = await adminClient().from("inv_money").insert({ kind: k.kind, person_id: pid, amount: amt, on_date: ymd(input.on_date) || dubaiToday(), note: str(input.note, 300) });
    if (error) throw new Error(error.message);
    return ok(`${k.label}: AED ${amt.toLocaleString("en-US")} saved.`);
  });
}

export async function deleteMoney(id: string): Promise<Result> {
  return open(async () => {
    const { error } = await adminClient().from("inv_money").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return ok("Entry deleted.");
  });
}

export type PayInvestorInput = { item_id: string; on_date: string; profit: string; profit_mode: "pay" | "keep"; give_back: string };

/** A sold watch's investor: pay (or keep for them) their profit share, and give back their money if they want it. */
export async function payInvestor(input: PayInvestorInput): Promise<Result> {
  return open(async () => {
    const d = await loadInventory();
    const it = d.items.find(i => i.id === input.item_id);
    if (!it || !it.investor_id) return bad("That watch has no investor.");
    if (it.sold_price == null) return bad("The watch hasn't sold yet.");
    const profit = amount(input.profit) || 0;
    const back = amount(input.give_back) || 0;
    if (profit < 0 || back < 0) return bad("Amounts can't be below zero.");
    if (!profit && !back) return bad("Type their profit, or the money to give back.");
    const date = ymd(input.on_date) || dubaiToday();
    const rows: Record<string, unknown>[] = [];
    if (profit) {
      rows.push({ kind: "dividend", person_id: it.investor_id, item_id: it.id, amount: profit, on_date: date, note: input.profit_mode === "keep" ? `Profit on ${it.code}, kept with you as their money` : `Profit on ${it.code}` });
      if (input.profit_mode === "keep") rows.push({ kind: "investor_in", person_id: it.investor_id, item_id: it.id, amount: profit, on_date: date, note: `Profit on ${it.code}, kept with you` });
    }
    if (back) rows.push({ kind: "investor_back", person_id: it.investor_id, item_id: it.id, amount: back, on_date: date, note: `Their money from ${it.code}` });
    const { error } = await adminClient().from("inv_money").insert(rows);
    if (error) throw new Error(error.message);
    const who = d.people.find(p => p.id === it.investor_id)?.name || "The investor";
    const parts = [profit ? `profit AED ${profit.toLocaleString("en-US")} ${input.profit_mode === "keep" ? "kept as their money" : "paid"}` : "", back ? `AED ${back.toLocaleString("en-US")} given back` : ""].filter(Boolean);
    return ok(`${who}, ${it.code}: ${parts.join(", ")}.`);
  });
}

export async function saveCash(lines: CashLine[], onDate: string): Promise<Result> {
  return open(async () => {
    const clean = (lines || [])
      .map(l => ({ name: str(l.name, 40), amount: amount(l.amount) }))
      .filter(l => l.name || l.amount)
      .slice(0, 12);
    if (clean.some(l => !l.name)) return bad("Give each line a name (e.g. Bank, Cash in the safe).");
    if (clean.some(l => l.amount == null)) return bad("Type an amount on each line (0 is fine).");
    const { error } = await adminClient()
      .from("inv_settings")
      .update({ cash: clean, cash_on: ymd(onDate) || dubaiToday(), updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) throw new Error(error.message);
    return ok("Cash & bank saved.");
  });
}
