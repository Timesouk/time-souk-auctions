"use server";
// Back office: private sales (outside the auctions). Their own invoices (PS-0001…), payments and seller payouts.
import { revalidatePath } from "next/cache";
import { adminClient } from "@/lib/supabase/admin";
import { requireAdmin, requireStaff, type Staff } from "@/lib/staff";
import { IS_PREVIEW } from "@/lib/env";
import { compute, r2, type Office } from "@/lib/office/engine";
import { fetchAll, loadOfficeData } from "@/lib/office/load";
import { makeCardLink } from "@/lib/office/cards";
import { nextPrivateNo } from "@/lib/office/private";
import { booksClosedUpTo, closedMessage } from "@/lib/office/lock";
import type { Result } from "../actions";

const ok = (message: string, id?: string): Result => ({ ok: true, message, id });
const NEEDS = "Private sales need one more database update: run supabase/migrations/0014_private_sales.sql in the Supabase SQL Editor (setup guide, Part 1.2).";
const bad = (message: string): Result => ({ ok: false, message: /private_(sales|items|payments)/.test(message) && /does not exist|schema cache|could not find/i.test(message) ? NEEDS : message });

async function guard(fn: (staff: Staff) => Promise<Result>, admin = false): Promise<Result> {
  try {
    if (IS_PREVIEW) return bad("Preview mode: connect Supabase to save.");
    const staff = admin ? await requireAdmin() : await requireStaff();
    return await fn(staff);
  } catch (e) {
    return bad((e as Error).message || "Something went wrong");
  }
}

const refresh = () => revalidatePath("/admin/office", "layout");
const str = (v: unknown, n = 300) => String(v ?? "").trim().slice(0, n);
const ymd = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : null);
const amount = (v: unknown) => {
  const t = String(v ?? "").replace(/[^\d.-]/g, "");
  if (!t) return null;
  const x = Math.round(Number(t) * 100) / 100;
  return Number.isFinite(x) ? x : null;
};
const today = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const office = async () => compute(await loadOfficeData());

/** The sale, or a message saying why it can't be changed. */
function saleOf(o: Office, no: string) {
  const ps = o.private.byNo.get(str(no, 20).toUpperCase());
  if (!o.private.ready) throw new Error(NEEDS);
  if (!ps) throw new Error("That private sale isn't there any more.");
  return ps;
}

/** A change dated on or before the closed books is refused. */
async function lockCheck(...dates: (string | null | undefined)[]) {
  const lock = await booksClosedUpTo();
  if (lock && dates.some(d => d && d <= lock)) throw new Error(closedMessage(lock));
}

/** The buyer from "B0012", "B0012 · Name · @handle" or "@handle". */
function buyerOf(o: Office, text: string) {
  const t = str(text, 160);
  const code = /^[A-Z]{1,2}\d{3,}/i.exec(t)?.[0]?.toUpperCase();
  if (code) return o.data.customers.find(c => c.code.toUpperCase() === code);
  const ig = t.replace(/^@/, "").toLowerCase();
  return o.data.customers.find(c => (c.instagram || "").toLowerCase() === ig);
}

// ───────────────────────────── the sale ─────────────────────────────

export async function createPrivateSale(input: { buyer: string; sale_date: string }) {
  return guard(async staff => {
    const o = await office();
    if (!o.private.ready) return bad(NEEDS);
    const c = buyerOf(o, input.buyer);
    if (!c) return bad("Choose the buyer from the list (add them on Buyers first if they're new).");
    if (c.demo) return bad("Demo buyers are only for the demo auction.");
    const date = ymd(input.sale_date) || today();
    await lockCheck(date);
    const db = adminClient();
    // numbers can collide if two people press at once: try the next one
    for (let tries = 0; tries < 3; tries++) {
      const rows = await fetchAll<{ no: string }>(db, "private_sales", "no", "no");
      const no = nextPrivateNo(rows.map(r => r.no));
      const { error } = await db.from("private_sales").insert({ no, sale_date: date, customer_id: c.id, created_by: staff.id });
      if (!error) {
        refresh();
        return ok(`Private sale ${no} started for ${c.full_name || c.code}. Add the watches next.`, no);
      }
      if (!/duplicate|unique/i.test(error.message)) return bad(error.message);
    }
    return bad("Couldn't get a new number: try again.");
  });
}

export type PrivateDetails = {
  no: string; buyer: string; sale_date: string; delivery: string; pays_by: string; delivery_fee: string; discount: string; extra: string;
  extra_label: string; due_on: string; note: string; card_scope: string;
};

export async function savePrivateDetails(input: PrivateDetails) {
  return guard(async () => {
    const o = await office();
    const ps = saleOf(o, input.no);
    const c = buyerOf(o, input.buyer);
    if (!c) return bad("Choose the buyer from the list.");
    if (c.demo) return bad("Demo buyers are only for the demo auction.");
    const date = ymd(input.sale_date) || ps.sale_date;
    await lockCheck(ps.sale_date, date);
    const money = (v: string, label: string) => {
      if (str(v) === "") return null;
      const x = amount(v);
      if (x == null || x < 0) throw new Error(`${label}: type an amount (0 or more), or leave it empty.`);
      return x;
    };
    const row = {
      customer_id: c.id, sale_date: date,
      delivery: input.delivery === "Courier" || input.delivery === "Pickup" ? input.delivery : "",
      pays_by: str(input.pays_by, 40),
      delivery_fee: money(input.delivery_fee, "Delivery fee"), discount: money(input.discount, "Discount"), extra: money(input.extra, "Extra charge"),
      extra_label: str(input.extra_label, 60), due_on: ymd(input.due_on), note: str(input.note, 500),
      card_scope: input.card_scope === "local" || input.card_scope === "intl" ? input.card_scope : "",
      updated_at: new Date().toISOString()
    };
    const { error } = await adminClient().from("private_sales").update(row).eq("id", ps.id);
    if (error) return bad(error.message);
    refresh();
    return ok("Saved.");
  });
}

/** Cancel a sale (its watches go back: intake ones to stock), or open it again. Admin. */
export async function setPrivateCancelled(no: string, cancel: boolean) {
  return guard(async () => {
    const o = await office();
    const ps = saleOf(o, no);
    await lockCheck(ps.sale_date);
    if (cancel && ps.items.some(i => i.seller_paid_on)) return bad("A seller has already been paid for a watch on this sale: undo that payout first (Sellers › the seller › Private sales).");
    if (!cancel) {
      // an intake watch may have gone into an auction or another sale meanwhile
      for (const i of ps.items) {
        if (!i.intake_item_id) continue;
        const it = o.intake.find(x => x.id === i.intake_item_id);
        if (it && it.status !== "In stock" && !/: in stock$/.test(it.status)) return bad(`${it.item_id} (${i.title}) is now "${it.status}", so this sale can't be opened again.`);
      }
    }
    const { error } = await adminClient().from("private_sales").update({ status: cancel ? "cancelled" : "open", updated_at: new Date().toISOString() }).eq("id", ps.id);
    if (error) return bad(error.message);
    refresh();
    return ok(cancel
      ? `${ps.no} cancelled.${ps.paid > 0.005 ? ` AED ${ps.paid.toLocaleString("en-US")} was paid: refund it below.` : ""}${ps.items.some(i => i.intake_item_id) ? " Watches from intake are back in stock." : ""}`
      : `${ps.no} is open again.`);
  }, true);
}

/** Delete a sale started by mistake: only with no payments. Admin. */
export async function deletePrivateSale(no: string) {
  return guard(async () => {
    const o = await office();
    const ps = saleOf(o, no);
    if (ps.payments.length) return bad("It has payments: remove them first, or cancel the sale instead.");
    if (ps.items.some(i => i.seller_paid_on)) return bad("A seller has been paid for a watch on it: undo that payout first.");
    await lockCheck(ps.sale_date);
    const { error } = await adminClient().from("private_sales").delete().eq("id", ps.id);
    if (error) return bad(error.message);
    refresh();
    return ok(`${ps.no} deleted.`);
  }, true);
}

// ───────────────────────────── watches on it ─────────────────────────────

export type PrivateItemInput = {
  no: string;
  /** "intake": a consigned watch from Intake; "own": ours; "consign": a consignor's watch not on Intake. */
  source: string;
  intake_item_id?: string; seller?: string;
  brand?: string; model?: string; reference?: string; serial?: string; year?: string; box_papers?: string; description?: string;
  price: string; cost?: string; seller_net?: string; fee_pct?: string;
};

function itemMoney(input: Pick<PrivateItemInput, "price" | "cost" | "seller_net" | "fee_pct">) {
  const price = amount(input.price);
  if (price == null || price <= 0) throw new Error("Type the price the buyer pays for it.");
  if (price > 50000000) throw new Error("That price looks too large.");
  const cost = str(input.cost) === "" ? null : amount(input.cost);
  if (cost != null && cost < 0) throw new Error("The cost can't be negative.");
  const net = str(input.seller_net) === "" ? null : amount(input.seller_net);
  if (net != null && (net < 0 || net > price)) throw new Error("The amount for the seller must be between 0 and the price.");
  const fee = str(input.fee_pct) === "" ? null : amount(input.fee_pct);
  if (fee != null && (fee < 0 || fee > 100)) throw new Error("The fee % should be between 0 and 100.");
  return { price, cost, seller_net: net, fee_pct: net != null ? null : fee };
}

export async function addPrivateItem(input: PrivateItemInput) {
  return guard(async () => {
    const o = await office();
    const ps = saleOf(o, input.no);
    if (ps.state === "cancelled") return bad("This sale is cancelled.");
    await lockCheck(ps.sale_date);
    const m = itemMoney(input);
    const position = ps.items.reduce((t, i) => Math.max(t, i.position), 0) + 1;
    let row: Record<string, unknown>;
    if (input.source === "intake") {
      const it = o.intake.find(x => x.id === input.intake_item_id);
      if (!it) return bad("Choose the watch from Intake.");
      if (it.status !== "In stock" && !/: in stock$/.test(it.status)) return bad(`${it.item_id} is "${it.status}", so it can't be sold here.`);
      if (!it.seller || it.seller.demo) return bad("That watch has no (real) seller on its intake receipt.");
      row = {
        seller_id: it.seller.id, intake_item_id: it.id, brand: it.brand, model: it.model, reference: it.reference, serial: it.serial, year: it.year, box_papers: it.box_papers,
        description: "", price: m.price, cost: null, seller_net: m.seller_net,
        // the watch's own fee from intake, unless one was typed or an amount agreed
        fee_pct: m.seller_net != null ? null : m.fee_pct ?? it.fee_pct
      };
    } else {
      const seller = str(input.seller, 40).toUpperCase();
      const sel = seller ? o.data.sellers.find(x => x.code.toUpperCase() === seller.split(/\s/)[0]) : undefined;
      if (input.source === "consign") {
        if (!sel || sel.kind === "own") return bad("Choose the consignor (Sellers).");
        if (sel.demo) return bad("Demo sellers are only for the demo auction.");
      } else if (sel && sel.kind !== "own") return bad("That's a consignor: choose “A consignor's watch” instead.");
      const brand = str(input.brand, 60);
      const model = str(input.model, 80);
      const description = str(input.description, 200);
      if (!brand && !model && !description) return bad("Type the brand and model (or a description).");
      row = {
        seller_id: input.source === "consign" ? sel!.id : sel?.id ?? o.data.sellers.find(x => x.kind === "own" && !x.demo)?.id ?? null,
        brand, model, reference: str(input.reference, 60), serial: str(input.serial, 60), year: str(input.year, 20), box_papers: str(input.box_papers, 60),
        description, price: m.price, cost: input.source === "consign" ? null : m.cost, seller_net: input.source === "consign" ? m.seller_net : null,
        fee_pct: input.source === "consign" ? m.fee_pct : null
      };
    }
    const { error } = await adminClient().from("private_items").insert({ ...row, sale_id: ps.id, position });
    if (error) return bad(/private_items_intake_uq|duplicate/.test(error.message) ? "That intake watch is already on a private sale." : error.message);
    refresh();
    return ok("Added.");
  });
}

export async function updatePrivateItem(input: { id: string; price: string; cost: string; seller_net: string; fee_pct: string; description: string }) {
  return guard(async () => {
    const o = await office();
    const it = o.private.items.find(i => i.id === input.id);
    if (!it) return bad("That watch isn't on the sale any more.");
    const ps = saleOf(o, it.saleNo);
    if (it.seller_paid_on) return bad("The seller has been paid for it: undo that payout first.");
    await lockCheck(ps.sale_date);
    const m = itemMoney(input);
    const consign = it.type === "Consignment";
    const { error } = await adminClient()
      .from("private_items")
      .update({
        price: m.price, cost: consign ? null : m.cost, seller_net: consign ? m.seller_net : null, fee_pct: consign ? m.fee_pct : null,
        description: str(input.description, 200), updated_at: new Date().toISOString()
      })
      .eq("id", it.id);
    if (error) return bad(error.message);
    refresh();
    return ok("Saved.");
  });
}

export async function removePrivateItem(id: string) {
  return guard(async () => {
    const o = await office();
    const it = o.private.items.find(i => i.id === id);
    if (!it) return bad("That watch isn't on the sale any more.");
    const ps = saleOf(o, it.saleNo);
    if (it.seller_paid_on) return bad("The seller has been paid for it: undo that payout first.");
    await lockCheck(ps.sale_date);
    const { error } = await adminClient().from("private_items").delete().eq("id", it.id);
    if (error) return bad(error.message);
    refresh();
    return ok(it.intake_item_id ? "Removed: the watch is back in stock on Intake." : "Removed.");
  });
}

// ───────────────────────────── money ─────────────────────────────

export async function recordPrivatePayment(input: { no: string; kind: string; method: string; amount: string; entry_date: string; reference: string; notes: string }) {
  return guard(async staff => {
    const o = await office();
    const ps = saleOf(o, input.no);
    const kind = input.kind === "Refund" ? "Refund" : "Payment";
    const amt = amount(input.amount);
    if (!amt || amt <= 0) return bad("Type the amount.");
    if (amt > 50000000) return bad("That amount looks too large.");
    const method = str(input.method, 40);
    if (!method) return bad("Choose how it was paid.");
    const date = ymd(input.entry_date) || today();
    await lockCheck(date);
    const { error } = await adminClient().from("private_payments").insert({
      sale_id: ps.id, kind, method, amount: amt, entry_date: date, reference: str(input.reference, 120), received_by: staff.name, notes: str(input.notes, 300), created_by: staff.id
    });
    if (error) return bad(error.message);
    refresh();
    const after = r2(ps.balance + (kind === "Refund" ? amt : -amt));
    return ok(`${kind} of AED ${amt.toLocaleString("en-US")} recorded on ${ps.no}.${kind === "Payment" ? (after <= 0.005 ? " Paid in full." : ` AED ${after.toLocaleString("en-US")} still to pay.`) : ""}`);
  });
}

/** Removes a payment typed by mistake. Admin. */
export async function deletePrivatePayment(id: string) {
  return guard(async () => {
    const db = adminClient();
    const { data: row, error: e1 } = await db.from("private_payments").select("entry_date, card_link_id").eq("id", id).maybeSingle();
    if (e1) return bad(e1.message);
    if (!row) return ok("Already removed.");
    await lockCheck(row.entry_date);
    if (row.card_link_id) await db.from("card_links").update({ status: "paid (record removed)" }).eq("id", row.card_link_id);
    const { error } = await db.from("private_payments").delete().eq("id", id);
    if (error) return bad(error.message);
    refresh();
    return ok("Removed.");
  }, true);
}

export async function createPrivateCardLink(no: string) {
  return guard(async () => {
    const o = await office();
    const ps = saleOf(o, no);
    if (ps.state === "cancelled") return bad("This sale is cancelled.");
    if (ps.balance <= 0.005) return bad("Nothing left to pay.");
    const c = ps.customer;
    const link = await makeCardLink({
      kind: "Private", invoiceNo: ps.no, lotKey: "", customerId: c?.id || null, name: c?.full_name || c?.code || "", amount: ps.balance, cardAmount: ps.cardAmount,
      expiresAt: null, what: `Invoice ${ps.no}`, intl: ps.cardIntl
    });
    refresh();
    return ok(`${ps.cardIntl ? "International" : "UAE"} card link for AED ${ps.cardAmount.toLocaleString("en-US")} made.`, link.url);
  });
}

export async function setPrivateDelivery(input: { no: string; status: string; date: string; courier: string }) {
  return guard(async () => {
    const o = await office();
    const ps = saleOf(o, input.no);
    const st = ["", "Packed", "With courier", "Delivered", "Collected"].includes(input.status) ? input.status : "";
    const done = st === "Delivered" || st === "Collected";
    const { error } = await adminClient()
      .from("private_sales")
      .update({ delivery_status: st, delivered_on: done ? ymd(input.date) || today() : null, courier: str(input.courier, 120), updated_at: new Date().toISOString() })
      .eq("id", ps.id);
    if (error) return bad(error.message);
    refresh();
    return ok(st ? `Marked ${st.toLowerCase()}.` : "Delivery cleared.");
  });
}

// ───────────────────────────── paying consignors ─────────────────────────────

export async function markPrivateSellerPaid(input: { item_ids: string[]; date: string; account: string; ref: string }) {
  return guard(async () => {
    const o = await office();
    const items = o.private.items.filter(i => input.item_ids.includes(i.id));
    if (!items.length) return bad("Tick the watches you paid the seller for.");
    if (new Set(items.map(i => i.seller_id)).size > 1) return bad("Pay one seller at a time.");
    const bad1 = items.find(i => i.type !== "Consignment" || i.cancelled || i.seller_paid_on);
    if (bad1) return bad(`${bad1.saleNo} ${bad1.title} can't be marked paid (${bad1.seller_paid_on ? "already paid" : bad1.cancelled ? "the sale is cancelled" : "it's our own stock"}).`);
    const date = ymd(input.date) || today();
    await lockCheck(date);
    const db = adminClient();
    for (const i of items) {
      const { error } = await db
        .from("private_items")
        .update({ seller_paid_on: date, payout_amount: i.net, payout_account: str(input.account, 10), payout_ref: str(input.ref, 120), updated_at: new Date().toISOString() })
        .eq("id", i.id);
      if (error) return bad(error.message);
    }
    refresh();
    const total = r2(items.reduce((t, i) => t + i.net, 0));
    return ok(`${items[0].seller?.code || "Seller"} marked paid: AED ${total.toLocaleString("en-US")} for ${items.length} ${items.length === 1 ? "watch" : "watches"}.`);
  });
}

export async function undoPrivateSellerPaid(itemId: string) {
  return guard(async () => {
    const o = await office();
    const it = o.private.items.find(i => i.id === itemId);
    if (!it || !it.seller_paid_on) return ok("Nothing to undo.");
    await lockCheck(it.seller_paid_on);
    const { error } = await adminClient()
      .from("private_items")
      .update({ seller_paid_on: null, payout_amount: null, payout_account: "", payout_ref: "", updated_at: new Date().toISOString() })
      .eq("id", it.id);
    if (error) return bad(error.message);
    refresh();
    return ok("Payout undone: mark it again with the right date.");
  }, true);
}
