// The back office's rules: every number the auction workbook calculated, in one place.
// Pure functions (no database), so the same answers show on every page and the rules can be tested.
import { bandFor, feeRule, type FeeBand } from "./fees";
import { computePrivate, type PrivateOffice } from "./private";
import {
  COD, DIRECT, INTL_CARD_METHOD, UAE,
  type Adjustment, type CardScope, type CardLink, type Customer, type IntakeItem, type LedgerEntry, type OAuction, type OfficeData,
  type OfficeSettings, type OLot, type Seller, type SentLog
} from "./types";

export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100 || 0;
const n0 = (v: number | null | undefined) => Number(v) || 0;
export const pad3 = (n: number) => String(n).padStart(3, "0");
export const pad2 = (n: number) => String(n).padStart(2, "0");

/** Today's date in Dubai (UTC+4 all year) as yyyy-mm-dd. */
export const dubaiDate = (ms: number) => new Date(ms + 4 * 3600e3).toISOString().slice(0, 10);

/** Lot IDs as the workbook writes them: auction 2, lot 5 → "2-05". */
export const lotKey = (auctionNo: number, lotNo: number) => `${auctionNo}-${pad2(lotNo)}`;
/** One invoice per buyer per auction: auction 2, buyer B0044 → "TS002-B0044". */
export const invoiceNo = (auctionNo: number, customerCode: string) => `TS${pad3(auctionNo)}-${customerCode}`;
export const normHandle = (h: string | null | undefined) => String(h || "").replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, "").toLowerCase();

/** The card fee as a fraction (3% → 0.03): UAE cards, or international ones. */
export const cardRate = (s: OfficeSettings, intl = false) => n0(intl ? s.card_fee_intl_pct ?? 5 : s.card_fee_pct) / 100;

/** A buyer outside the UAE pays the international card fee (no country = UAE). */
export const intlCountry = (country: string | null | undefined) => !!country && country !== UAE;

/** Whether a card link uses the international fee: chosen by hand ("local" / "intl"), or from the buyer's country. */
export const cardIntl = (scope: CardScope | string | null | undefined, country: string | null | undefined) =>
  scope === "intl" ? true : scope === "local" ? false : intlCountry(country);

/** When an auction's payment clock runs out (ms): auction day at the clock time + hours to pay. */
export function auctionDue(a: OAuction | undefined, s: OfficeSettings): number | null {
  if (!a?.sale_date) return null;
  const clock = (a.pay_clock || s.pay_clock || "21:00").slice(0, 5);
  const start = Date.parse(`${a.sale_date}T${clock}:00+04:00`);
  return Number.isFinite(start) ? start + n0(s.hours_to_pay || 48) * 3600e3 : null;
}

// ───────────────────────────── lots ─────────────────────────────

export type LotStatus = "Sold" | "Sold – add buyer" | "Winner missing" | "Not scheduled" | "Upcoming" | "Open" | "Unsold" | "Withdrawn" | "Buyer defaulted" | "Returned by buyer";

export type LotView = OLot & {
  auction: OAuction | undefined;
  auctionNo: number;
  key: string;
  seller: Seller | undefined;
  /** "Own stock", "Consignment", or "" when there's no seller. */
  type: "Own stock" | "Consignment" | "";
  customer: Customer | undefined;
  sold: boolean;
  status: LotStatus;
  /** The invoice this lot is on (sold lots with a known buyer). */
  invoiceNo: string | null;
  /** The invoice it was on, even if it has since been withdrawn or returned. */
  invoiceKey: string | null;
  reserveCheck: "" | "Below reserve" | "No reserve set";
  feePct: number | null;
  feeFixed: number | null;
  /** The fee scale this lot's fee came from (the band is picked by the sold price), or null for a flat fee. */
  feeScale: FeeBand[] | null;
  fee: number;
  vatFee: number;
  net: number;
  profit: number;
  payout: "" | "Paid" | "Due to seller" | "Seller owes us" | "Wait – buyer not paid";
  /** In the demo (training) auction. */
  demo: boolean;
  /** What settling this lot with its seller would move: its net, less what the buyer paid the seller directly (negative = the seller owes us). */
  toPay: number;
  /** For the payout form: how this lot shares a direct payment with the seller's other lots on the same invoice. */
  settle: SettleLot | null;
};

/**
 * A consigned lot not yet settled with its seller, as the payout forms need it.
 * - `own`: the seller's share of this lot that's already in their hands, because its buyer paid them directly
 *   (on `ownOn`). It's theirs: it only ever comes off this lot.
 * - `pool`: money the seller holds that's ours, dated and tagged with the auction it came from (+ a buyer paid them more
 *   than their share: our fee, delivery, other watches; − it was used on a payout). `auction: null` is money between us
 *   on account (we paid them in advance, or they paid us back). Shared by all their lots.
 * - `auction` / `auctionUnpaid`: the lot's auction, and how many of the seller's lots in it are still open.
 */
export type PoolEntry = { on: string; amount: number; auction?: string | null };
export type SettleLot = {
  id: string; seller: string; order: number; net: number; sellerUnpaid: number;
  own: number; ownOn: string | null;
  pool: PoolEntry[];
  auction?: string; auctionUnpaid?: number;
};

/** What a seller holds of ours on a date (all of it when no date is given), optionally only from some auctions. */
export const poolAt = (pool: PoolEntry[], asOf?: string, where?: (auction: string | null) => boolean) =>
  r2(pool.filter(e => (!asOf || e.on <= asOf) && (!where || where(e.auction ?? null))).reduce((t, e) => t + e.amount, 0));

/**
 * The cash that moves for each lot when these lots are settled with their seller, on `asOf` (a payout only uses money the
 * seller had by then). Each lot first loses what its own buyer already paid the seller. Then money of ours they hold comes
 * off, auction by auction: by default only money from the same auction's buyers (and money between us on account), so
 * paying one auction never borrows from another; `cross: true` also takes money held from other auctions. While other lots
 * stay open a lot never goes below 0; settling the last open lot of an auction takes whatever that auction leaves, so it can
 * go negative (they owe us); with `cross`, the seller's very last open lot takes everything left. `takeOff: false` pays
 * every lot its full share (nothing taken off).
 */
export function settleCash(picked: SettleLot[], asOf?: string, takeOff = true, cross = false): Map<string, number> {
  const out = new Map<string, number>();
  const bySeller = new Map<string, SettleLot[]>();
  for (const l of picked) {
    const g = bySeller.get(l.seller);
    if (g) g.push(l);
    else bySeller.set(l.seller, [l]);
  }
  for (const ls of bySeller.values()) {
    ls.sort((a, b) => a.order - b.order);
    if (!takeOff) {
      for (const l of ls) out.set(l.id, r2(l.net));
      continue;
    }
    // what's left in each auction's pot ("" = on account), on the payout date
    const left = new Map<string, number>();
    for (const e of ls[0].pool || []) {
      if (asOf && e.on > asOf) continue;
      const k = e.auction || "";
      left.set(k, r2((left.get(k) || 0) + e.amount));
    }
    const take = (k: string, max: number, all: boolean) => {
      const have = left.get(k) || 0;
      const t = all ? have : Math.min(Math.max(have, 0), Math.max(max, 0));
      left.set(k, r2(have - t));
      return t;
    };
    const lastOfAuction = new Map<string, string>();
    for (const l of ls) lastOfAuction.set(l.auction || "", l.id);
    const pickedIn = (k: string) => ls.filter(l => (l.auction || "") === k).length;
    const sellerFinishing = ls.length >= ls[0].sellerUnpaid;
    ls.forEach((l, i) => {
      const own = !asOf || !l.ownOn || l.ownOn <= asOf ? l.own || 0 : 0;
      let base = r2(l.net - own);
      const k = l.auction || "";
      // all of the seller's open lots in this auction are being settled, and this is the last of them
      const auctionLast = (k ? pickedIn(k) >= (l.auctionUnpaid ?? l.sellerUnpaid) : sellerFinishing) && lastOfAuction.get(k) === l.id;
      const veryLast = sellerFinishing && i === ls.length - 1;
      // 1. money from this auction's buyers (all of it on the auction's last open lot)
      base = r2(base - take(k, base, auctionLast));
      // 2. money between us on account (all of it on the seller's very last open lot)
      if (k) base = r2(base - take("", base, veryLast));
      // 3. only when asked: money held from other auctions (all of it on the very last open lot)
      if (cross) for (const other of [...left.keys()].filter(x => x !== k && x !== "")) base = r2(base - take(other, base, veryLast));
      out.set(l.id, base);
    });
  }
  return out;
}

function lotView(l: OLot, ctx: { auctions: Map<string, OAuction>; sellers: Map<string, Seller>; customers: Map<string, Customer>; s: OfficeSettings; today: string }): LotView {
  const auction = ctx.auctions.get(l.auction_id);
  const auctionNo = auction?.number || 0;
  const seller = l.seller_id ? ctx.sellers.get(l.seller_id) : undefined;
  const type: LotView["type"] = l.seller_id ? (seller?.kind === "own" ? "Own stock" : "Consignment") : "";
  const customer = l.winner_customer_id ? ctx.customers.get(l.winner_customer_id) : undefined;
  const hammer = n0(l.hammer);
  const hasWinner = !!(l.winner_customer_id || String(l.winner_text || "").trim());
  const sold = !l.exception && hasWinner && hammer > 0;
  const inv = customer ? invoiceNo(auctionNo, customer.code) : null;
  let status: LotStatus;
  if (l.exception) status = l.exception;
  else if (sold) status = customer ? "Sold" : "Sold – add buyer";
  else if (hammer > 0) status = "Winner missing";
  else if (!auction?.sale_date) status = "Not scheduled";
  else if (auction.sale_date > ctx.today) status = "Upcoming";
  else if (auction.sale_date === ctx.today) status = "Open";
  else status = "Unsold";
  const consign = type === "Consignment";
  // the lot's own fee, the seller's (scale or flat), or the standard (scale or flat); a scale picks the band by the sold price
  const rule = consign ? feeRule(l, seller, ctx.s, auction?.sale_date) : null;
  const band = rule?.scale ? bandFor(rule.scale, hammer) : null;
  const feePct = rule ? (rule.scale ? band?.pct ?? 0 : rule.pct) : null;
  const feeFixed = rule ? (rule.scale ? band?.fixed ?? 0 : rule.fixed) : null;
  const fee = sold && consign ? Math.min(hammer, Math.max(r2((hammer * n0(feePct)) / 100) + n0(feeFixed), n0(ctx.s.fee_min))) : 0;
  const vatFee = r2((fee * n0(ctx.s.vat_fee_pct)) / 100);
  const net = sold && consign ? r2(hammer - fee - vatFee) : 0;
  const profit = sold ? (type === "Own stock" ? r2(hammer - n0(l.cost)) : fee) : 0;
  const reserve = n0(l.reserve);
  const reserveCheck: LotView["reserveCheck"] = sold && reserve > 0 && hammer < reserve ? "Below reserve" : consign && !reserve && !l.exception ? "No reserve set" : "";
  return {
    ...l, auction, auctionNo, key: lotKey(auctionNo, l.lot_number), seller, type, customer, sold, status,
    invoiceNo: sold ? inv : null,
    invoiceKey: hasWinner && hammer > 0 && customer ? inv : null,
    reserveCheck, feePct, feeFixed, feeScale: rule?.scale || null, fee, vatFee, net, profit,
    payout: "", // filled in once invoices are known
    demo: !!auction?.demo, toPay: net, settle: null
  };
}

// ───────────────────────────── money in ─────────────────────────────

export type LedgerView = LedgerEntry & {
  customer: Customer | undefined;
  /** Refunds count as money going out. */
  signed: number;
  /** The card fee inside a card payment (the full amount received includes it). */
  cardFee: number;
  auctionNo: number | null;
  /** "Open" (the invoice exists), "Cancelled" (its lots were all withdrawn or returned), "Not found", or "" (no invoice). */
  order: "" | "Open" | "Cancelled" | "Not found";
  check: string;
  /** The consignor the buyer paid directly (method DIRECT). */
  paidTo: Seller | undefined;
  /** Part of the demo (training) auction. */
  demo: boolean;
};

export type InvoiceStatus = "Paid" | "Paid – fee to add" | "Refund due" | "Deposit paid" | "Part paid" | "COD – collect" | "Unpaid";

export type InvoiceView = {
  no: string;
  auction: OAuction | undefined;
  auctionNo: number;
  customer: Customer;
  lots: LotView[];
  hammer: number;
  delivery: "Courier" | "Pickup";
  paysBy: string;
  country: string;
  /** null = overseas and the fee hasn't been typed yet. */
  deliveryFee: number | null;
  feeMissing: boolean;
  cod: number;
  extra: number;
  extraLabel: string;
  discount: number;
  vat: number;
  /** Card fees already charged on card payments to this invoice. */
  cardFee: number;
  total: number;
  /** Payments (minus refunds) made against this invoice. */
  paidDirect: number;
  depositApplied: number;
  paid: number;
  balance: number;
  due: number | null;
  status: InvoiceStatus;
  hoursOverdue: number | null;
  deliveryStatus: "Delivered" | "Collected" | "With courier" | "Part delivered" | "Packed" | "Not sent";
  nextStep: string;
  sentAt: string | null;
  lastReminder: string | null;
  reminders: number;
  /** What a card link for the balance would be, card fee included. */
  cardAmount: number;
  /** Card links for this invoice use the international fee. */
  cardIntl: boolean;
  /** Chosen by hand on the invoice: "local" / "intl"; "" = from the buyer's country. */
  cardScope: CardScope;
  /** The card fee for this invoice's links, as a fraction. */
  cardRate: number;
  lang: "both" | "en" | "ar";
  tray: number | null;
  note: string;
  adjustment: Adjustment | undefined;
  /** Paid by the buyer straight to the consignor (inside paidDirect). */
  paidToSeller: number;
  /** In the demo (training) auction. */
  demo: boolean;
};

export type CustomerView = Customer & {
  lotsWon: number;
  bought: number;
  outstanding: number;
  depositsTaken: number;
  depositsRefunded: number;
  depositsUsed: number;
  depositHeld: number;
};

export type SellerView = Seller & {
  lotsEntered: number;
  lotsSold: number;
  hammer: number;
  fees: number;
  net: number;
  /** Cash we paid the seller (less any they paid us back) when settling lots. */
  paidOut: number;
  /** What buyers paid this seller directly (for their own lots or anyone else's). */
  direct: number;
  /** Settled outside lot payouts: + we paid them on account, − they paid us. */
  settled: number;
  /** Money they hold that hasn't been netted off a payout yet (direct payments, less what's settled). */
  held: number;
  /** Still to pay the seller (negative = the seller owes us). */
  owed: number;
  profit: number;
};

export type RefundDue = {
  source: "invoice" | "cancelled" | "deposit";
  ref: string;
  auctionNo: number | null;
  customer: Customer | undefined;
  why: string;
  amount: number;
  paidBy: string;
};

export type IntakeView = IntakeItem & {
  seller: Seller | undefined;
  lot: LotView | undefined;
  status: string;
};

export type AuctionSummary = {
  auction: OAuction;
  lots: number;
  sold: number;
  unsold: number;
  sellThrough: number | null;
  hammer: number;
  ownSales: number;
  ownCost: number;
  ownProfit: number;
  sellerFees: number;
  profit: number;
  invoices: number;
  billed: number;
  collected: number;
  outstanding: number;
  depositsApplied: number;
  owedToSellers: number;
  target: number;
};

export type Office = {
  data: OfficeData;
  today: string;
  lots: LotView[];
  lotsById: Map<string, LotView>;
  invoices: InvoiceView[];
  invoicesByNo: Map<string, InvoiceView>;
  ledger: LedgerView[];
  customers: CustomerView[];
  customersById: Map<string, CustomerView>;
  sellers: SellerView[];
  sellersById: Map<string, SellerView>;
  refunds: RefundDue[];
  /** Unpaid invoices from every auction (cash on delivery excluded), in invoice order. */
  owing: InvoiceView[];
  intake: IntakeView[];
  auctions: AuctionSummary[];
  /** Private sales (outside the auctions), worked out on their own. */
  private: PrivateOffice;
};

const lastSent = (sent: SentLog[], ref: string, kind: string) => {
  let best: string | null = null;
  let count = 0;
  for (const x of sent) {
    if (x.ref === ref && x.kind === kind) {
      count++;
      if (!best || x.sent_at > best) best = x.sent_at;
    }
  }
  return { best, count };
};

/** Works everything out from the stored records. */
export function compute(data: OfficeData): Office {
  const s = data.settings;
  const today = dubaiDate(data.now);
  const auctions = new Map(data.auctions.map(a => [a.id, a]));
  const auctionsById = auctions;
  const auctionByNo = new Map(data.auctions.map(a => [a.number, a]));
  const sellers = new Map(data.sellers.map(x => [x.id, x]));
  const customers = new Map(data.customers.map(c => [c.id, c]));
  const byCode = new Map(data.customers.map(c => [c.code.toUpperCase(), c]));
  const rate = cardRate(s);
  const rateIntl = cardRate(s, true);
  const feeMethods = new Set((s.card_fee_methods || []).map(m => m.toLowerCase()));
  const demoNos = new Set(data.auctions.filter(a => a.demo).map(a => a.number));
  const demoInvoice = (no: string) => demoNos.size > 0 && demoNos.has(Number(/^TS(\d+)-/i.exec(no || "")?.[1]));

  // Lots, in auction then lot order.
  const lots = data.lots
    .map(l => lotView(l, { auctions, sellers, customers, s, today }))
    .sort((a, b) => a.auctionNo - b.auctionNo || a.lot_number - b.lot_number);

  // Invoice keys that ever existed (lots later withdrawn or returned included), for cancelled orders.
  const everInvoiced = new Set(lots.map(l => l.invoiceKey).filter(Boolean) as string[]);

  // Payments: signed amounts and the card fee inside card payments (international card links at their own rate).
  const feeInside = (amount: number, method: string) => {
    const r = method.toLowerCase() === INTL_CARD_METHOD.toLowerCase() ? rateIntl : feeMethods.has(method.toLowerCase()) ? rate : 0;
    return r ? r2((amount * r) / (1 + r)) : 0;
  };
  const ledgerBase = data.ledger
    .slice()
    .sort((a, b) => a.seq - b.seq)
    .map(e => ({
      ...e,
      signed: e.kind === "Refund" ? -n0(e.amount) : n0(e.amount),
      cardFee: e.kind === "Refund" ? 0 : feeInside(n0(e.amount), String(e.method || ""))
    }));

  // Group sold lots into one invoice per buyer per auction, in the order buyers first won.
  const groups = new Map<string, LotView[]>();
  for (const l of lots) {
    if (!l.invoiceNo) continue;
    const g = groups.get(l.invoiceNo);
    if (g) g.push(l);
    else groups.set(l.invoiceNo, [l]);
  }
  const adjBy = new Map(data.adjustments.map(a => [a.invoice_no, a]));
  const byInvoice = new Map<string, typeof ledgerBase>();
  for (const e of ledgerBase) {
    if (!e.invoice_no) continue;
    const arr = byInvoice.get(e.invoice_no);
    if (arr) arr.push(e);
    else byInvoice.set(e.invoice_no, [e]);
  }

  // A buyer's deposit pool: deposits (less their card fee) minus deposits refunded.
  const pool = new Map<string, number>();
  for (const e of ledgerBase) {
    if (!e.customer_id) continue;
    if (e.kind === "Deposit") pool.set(e.customer_id, (pool.get(e.customer_id) || 0) + e.signed - e.cardFee);
    else if (e.kind === "Refund" && !e.invoice_no) pool.set(e.customer_id, (pool.get(e.customer_id) || 0) + e.signed);
  }

  type Draft = Omit<InvoiceView, "depositApplied" | "paid" | "balance" | "status" | "hoursOverdue" | "nextStep" | "cardAmount" | "cardRate"> & { toCover: number };
  const drafts: Draft[] = [];
  for (const [no, ls] of groups) {
    const first = ls[0];
    const customer = first.customer!;
    const adj = adjBy.get(no);
    const country = customer.country || UAE;
    const delivery = (adj?.delivery || customer.delivery || "Courier") as "Courier" | "Pickup";
    const paysBy = adj?.pays_by || customer.usual_pay || "Bank transfer";
    const hammer = r2(ls.reduce((t, l) => t + n0(l.hammer), 0));
    // outside the UAE: the standard international fee, for auctions from the day it applies; else typed on the invoice
    const day = first.auction?.sale_date || "";
    const intlStd = s.intl_fee != null && (!s.intl_fee_from || !day || day >= s.intl_fee_from) ? n0(s.intl_fee) : null;
    const std = country === UAE ? n0(s.uae_fee) : intlStd;
    const deliveryFee = delivery === "Pickup" ? 0 : adj && adj.delivery_fee != null ? n0(adj.delivery_fee) : std;
    const cod = paysBy === COD && country === UAE && delivery !== "Pickup" ? n0(s.cod_fee) : 0;
    const extra = n0(adj?.extra);
    const discount = n0(adj?.discount);
    const vat = r2(((hammer + n0(deliveryFee) + cod + extra - discount) * n0(s.vat_sales_pct)) / 100);
    const pays = (byInvoice.get(no) || []).filter(e => e.kind !== "Deposit");
    const cardFee = r2(pays.reduce((t, e) => t + e.cardFee, 0));
    const total = r2(hammer + n0(deliveryFee) + cod + extra - discount + vat + cardFee);
    const paidDirect = r2(pays.reduce((t, e) => t + e.signed, 0));
    const sentInv = lastSent(data.sent, no, "Invoice");
    const rem = lastSent(data.sent, no, "Reminder");
    const delivered = (st: string) => ls.filter(l => l.delivery_status === st).length;
    const done = delivered("Delivered") + delivered("Collected");
    const deliveryStatus: InvoiceView["deliveryStatus"] =
      done === ls.length ? (delivery === "Pickup" ? "Collected" : "Delivered")
        : delivered("With courier") > 0 ? "With courier"
          : done > 0 ? "Part delivered"
            : delivered("Packed") > 0 ? "Packed" : "Not sent";
    const trays = ls.map(l => n0(l.tray)).filter(t => t > 0);
    const cardScope: CardScope = adj?.card_scope === "local" || adj?.card_scope === "intl" ? adj.card_scope : "";
    drafts.push({
      no, auction: first.auction, auctionNo: first.auctionNo, customer, lots: ls, hammer, delivery, paysBy, country,
      deliveryFee, feeMissing: deliveryFee === null, cod, extra, extraLabel: adj?.extra_label || "", discount, vat, cardFee, total, paidDirect,
      toCover: Math.max(0, r2(total - paidDirect)),
      due: auctionDue(first.auction, s),
      deliveryStatus, sentAt: sentInv.best, lastReminder: rem.best, reminders: rem.count,
      lang: (customer.lang || s.wa_lang || "both") as InvoiceView["lang"],
      tray: trays.length ? Math.max(...trays) : null,
      note: adj?.note || "", adjustment: adj,
      paidToSeller: r2(pays.filter(e => e.method === DIRECT).reduce((t, e) => t + e.signed, 0)),
      demo: !!first.auction?.demo,
      cardScope, cardIntl: cardIntl(cardScope, customer.country)
    });
  }

  // Deposits go to a buyer's invoices oldest auction first.
  const invoices: InvoiceView[] = drafts.map(d => {
    const earlier = drafts.filter(x => x.customer.id === d.customer.id && x.auctionNo < d.auctionNo).reduce((t, x) => t + x.toCover, 0);
    const depositApplied = Math.max(0, Math.min(d.toCover, r2((pool.get(d.customer.id) || 0) - earlier)));
    const paid = r2(d.paidDirect + depositApplied);
    const balance = r2(d.total - paid);
    let status: InvoiceStatus;
    if (balance <= 0) status = d.feeMissing ? "Paid – fee to add" : balance < -0.005 ? "Refund due" : "Paid";
    else if (paid > 0) status = d.paidDirect <= 0 ? "Deposit paid" : "Part paid";
    else status = d.paysBy === COD ? "COD – collect" : "Unpaid";
    const hoursOverdue = d.due && balance > 0 && d.paysBy !== COD && data.now > d.due ? Math.round((data.now - d.due) / 3600e3) : null;
    let nextStep: string;
    if (d.deliveryStatus === "Delivered" || d.deliveryStatus === "Collected") nextStep = "Done";
    else if (d.feeMissing) nextStep = "Add delivery fee";
    else if (d.paysBy === COD && (d.country !== UAE || d.delivery === "Pickup")) nextStep = "Check: COD is for UAE courier only";
    else if (balance <= 0 || d.paysBy === COD) nextStep = d.delivery === "Pickup" ? "Ready for pickup" : "Ready to ship";
    else if (hoursOverdue && hoursOverdue > 0) nextStep = "Overdue: cancel the order?";
    else nextStep = "Wait for payment";
    const { toCover: _drop, ...rest } = d;
    void _drop;
    const cr = d.cardIntl ? rateIntl : rate;
    return { ...rest, depositApplied, paid, balance, status, hoursOverdue, nextStep, cardRate: cr, cardAmount: balance <= 0 ? 0 : r2(balance * (1 + cr)) };
  });
  const invoicesByNo = new Map(invoices.map(i => [i.no, i]));

  // Seller payout state, now that invoices are known.
  const sellerLots = new Map<string, LotView[]>();
  for (const l of lots) {
    if (!l.sold || l.type !== "Consignment") continue;
    if (l.seller_paid_on) l.payout = "Paid";
    else if (!l.invoiceNo) l.payout = "Wait – buyer not paid";
    else l.payout = (invoicesByNo.get(l.invoiceNo)?.balance ?? 1) <= 0 ? "Due to seller" : "Wait – buyer not paid";
    const k = l.seller_id || l.id;
    const g = sellerLots.get(k);
    if (g) g.push(l);
    else sellerLots.set(k, [l]);
  }
  // Money a seller holds that's ours to net off their payouts: buyers who paid them directly (for their own lot, another
  // seller's or our own stock), plus anything we paid them on account, less what they've paid us back.
  const directTo = new Map<string, number>();
  const directInvoice = new Set<string>();
  for (const e of ledgerBase) {
    if (e.kind !== "Payment" || e.method !== DIRECT || !e.paid_to_seller_id) continue;
    directTo.set(e.paid_to_seller_id, r2((directTo.get(e.paid_to_seller_id) || 0) + e.signed));
    if (e.invoice_no) directInvoice.add(`${e.paid_to_seller_id}|${e.invoice_no}`);
  }
  const settledTo = new Map<string, number>();
  for (const x of data.settlements || []) settledTo.set(x.seller_id, r2((settledTo.get(x.seller_id) || 0) + n0(x.amount)));
  const cashOf = (l: LotView) => (l.payout_amount != null ? Number(l.payout_amount) : l.net);
  const heldBy = new Map<string, number>();
  const heldOf = (sellerId: string, ls: LotView[]) => {
    const applied = ls.filter(l => l.seller_paid_on).reduce((t, l) => t + (l.net - cashOf(l)), 0);
    return r2((directTo.get(sellerId) || 0) - applied + (settledTo.get(sellerId) || 0));
  };
  // what each seller was paid directly, per invoice, and when
  const directPays = new Map<string, Map<string, { amount: number; on: string }>>();
  for (const e of ledgerBase) {
    if (e.kind !== "Payment" || e.method !== DIRECT || !e.paid_to_seller_id) continue;
    const m = directPays.get(e.paid_to_seller_id) || new Map<string, { amount: number; on: string }>();
    const k = e.invoice_no || `(none)${e.id}`;
    const x = m.get(k) || { amount: 0, on: e.entry_date };
    x.amount = r2(x.amount + e.signed);
    if (e.entry_date > x.on) x.on = e.entry_date;
    m.set(k, x);
    directPays.set(e.paid_to_seller_id, m);
  }
  for (const [k, ls] of sellerLots) {
    const held = heldOf(k, ls);
    heldBy.set(k, held);
    // Split what the seller was paid directly: their share of their own watches on that invoice (theirs, kept for those
    // lots) and the rest (ours: our fee, delivery, other watches), as dated pool entries.
    const own = new Map<string, { amount: number; on: string }>();
    // money of ours they hold, by the auction it came from (null: on account)
    const sources: { on: string; amount: number; auction: string | null }[] = [];
    const sinks: { on: string; amount: number; auction: string | null; order: number }[] = [];
    for (const [no, x] of directPays.get(k) || []) {
      let left = x.amount;
      for (const l of ls.filter(v => v.invoiceNo === no).sort((a, b) => a.lot_number - b.lot_number)) {
        const c = r2(Math.max(0, Math.min(left, l.net)));
        left = r2(left - c);
        if (c > 0) own.set(l.id, { amount: c, on: x.on });
      }
      const m = /^TS(\d+)-/i.exec(no);
      const auction = m ? auctionByNo.get(Number(m[1]))?.id ?? null : null;
      if (left > 0.005) sources.push({ on: x.on, amount: left, auction });
      else if (left < -0.005) sinks.push({ on: x.on, amount: -left, auction, order: 0 });
    }
    for (const l of ls.filter(v => v.seller_paid_on)) {
      // a settled lot used its own buyer's money first; anything more came out of what they held (or, paid in full by
      // us while its buyer also paid the seller, the buyer's money is now ours, held from that auction)
      const c = own.get(l.id);
      const d = r2((c?.amount || 0) - (l.net - cashOf(l)));
      if (d > 0.005) sources.push({ on: c && c.on > l.seller_paid_on! ? c.on : l.seller_paid_on!, amount: d, auction: l.auction_id });
      else if (d < -0.005) sinks.push({ on: l.seller_paid_on!, amount: -d, auction: l.auction_id, order: l.auctionNo * 1e4 + l.lot_number });
    }
    for (const x of data.settlements || []) {
      if (x.seller_id !== k) continue;
      const a = r2(n0(x.amount));
      if (a > 0.005) sources.push({ on: x.entry_date, amount: a, auction: null });
      else if (a < -0.005) sinks.push({ on: x.entry_date, amount: -a, auction: null, order: 9e9 });
    }
    // what each payout (or payback) used: the same auction's money first, then the oldest, then on account
    const auNo = (id: string | null) => (id ? auctionsById.get(id)?.number ?? 0 : 1e9);
    sources.sort((a, b) => a.on.localeCompare(b.on) || auNo(a.auction) - auNo(b.auction));
    sinks.sort((a, b) => a.on.localeCompare(b.on) || a.order - b.order);
    const pool: PoolEntry[] = [];
    for (const s of sinks) {
      const order = [...sources.filter(x => s.auction && x.auction === s.auction), ...sources.filter(x => x.auction && x.auction !== s.auction), ...sources.filter(x => !x.auction && s.auction)];
      for (const src of s.auction ? order : sources) {
        if (s.amount <= 0.005) break;
        const t = r2(Math.min(src.amount, s.amount));
        src.amount = r2(src.amount - t);
        s.amount = r2(s.amount - t);
      }
      // used more than they held: we owe them that much, on that auction (or on account)
      if (s.amount > 0.005) pool.push({ on: s.on, amount: -s.amount, auction: s.auction });
    }
    for (const src of sources) if (src.amount > 0.005) pool.push({ on: src.on, amount: src.amount, auction: src.auction });
    pool.sort((a, b) => a.on.localeCompare(b.on));
    const unpaid = ls.filter(l => !l.seller_paid_on);
    const order = (l: LotView) =>
      (directInvoice.has(`${k}|${l.invoiceNo}`) ? 0 : l.payout === "Due to seller" ? 1 : 2) * 1e9 + l.auctionNo * 1e4 + l.lot_number;
    const settle = unpaid.map((l): SettleLot => ({
      id: l.id, seller: k, order: order(l), net: l.net, sellerUnpaid: unpaid.length,
      own: own.get(l.id)?.amount || 0, ownOn: own.get(l.id)?.on || null, pool,
      auction: l.auction_id, auctionUnpaid: unpaid.filter(v => v.auction_id === l.auction_id).length
    }));
    const cash = settleCash(settle);
    unpaid.forEach((l, i) => {
      l.settle = settle[i];
      l.toPay = cash.get(l.id) ?? l.net;
      if (l.payout === "Due to seller" && l.toPay < -0.005) l.payout = "Seller owes us";
    });
    for (const l of ls) if (l.seller_paid_on) l.toPay = 0;
  }

  // The payments list with its checks.
  const ledger: LedgerView[] = ledgerBase.map(e => {
    const customer = e.customer_id ? customers.get(e.customer_id) : undefined;
    let order: LedgerView["order"] = "";
    let auctionNo: number | null = null;
    if (e.invoice_no) {
      const inv = invoicesByNo.get(e.invoice_no);
      if (inv) {
        order = "Open";
        auctionNo = inv.auctionNo;
      } else {
        const code = e.invoice_no.split("-").slice(1).join("-").toUpperCase();
        order = everInvoiced.has(e.invoice_no) || byCode.has(code) ? "Cancelled" : "Not found";
        if (order === "Cancelled") auctionNo = Number(e.invoice_no.slice(2, 5)) || null;
      }
    }
    const held = e.invoice_no ? r2((byInvoice.get(e.invoice_no) || []).reduce((t, x) => t + (x.kind === "Deposit" ? 0 : x.signed), 0)) : 0;
    let check = "";
    if (e.kind === "Payment" && !e.invoice_no) check = "A payment needs an invoice no. (before invoicing, record a deposit)";
    else if (order === "Not found") check = "Invoice not found";
    else if (order === "Cancelled" && held > 0.005) check = `Order cancelled: AED ${held.toFixed(2)} to refund`;
    else if (e.kind === "Refund" && order === "Open" && (invoicesByNo.get(e.invoice_no)?.balance || 0) > 0.005) check = "Refund leaves this invoice unpaid: check";
    else if (!e.customer_id && !e.invoice_no) check = "Choose the buyer";
    else if (e.method === DIRECT && (e.kind !== "Payment" || !e.paid_to_seller_id)) check = "Paid to the seller directly: choose the seller (payments only)";
    else if (String(e.method).toLowerCase() === "cash" && n0(e.amount) >= n0(s.cash_alert) && n0(s.cash_alert) > 0) check = "Cash at or above the alert: check reporting";
    const paidTo = e.paid_to_seller_id ? sellers.get(e.paid_to_seller_id) : undefined;
    const demo = !!customer?.demo || demoInvoice(e.invoice_no) || !!paidTo?.demo;
    return { ...e, customer, auctionNo, order, check, paidTo, demo };
  });

  // Buyers: what they won, owe, and the deposit they still hold.
  const customersOut: CustomerView[] = data.customers.map(c => {
    const won = lots.filter(l => l.sold && l.winner_customer_id === c.id && (c.demo || !l.demo));
    const mine = invoices.filter(i => i.customer.id === c.id && (c.demo || !i.demo));
    const deps = ledgerBase.filter(e => e.customer_id === c.id && e.kind === "Deposit");
    const depositsTaken = r2(deps.reduce((t, e) => t + n0(e.amount) - e.cardFee, 0));
    const depositsRefunded = r2(ledgerBase.filter(e => e.customer_id === c.id && e.kind === "Refund" && !e.invoice_no).reduce((t, e) => t + n0(e.amount), 0));
    const depositsUsed = r2(mine.reduce((t, i) => t + i.depositApplied, 0));
    return {
      ...c, lotsWon: won.length, bought: r2(won.reduce((t, l) => t + n0(l.hammer), 0)), outstanding: r2(mine.reduce((t, i) => t + i.balance, 0)),
      depositsTaken, depositsRefunded, depositsUsed, depositHeld: r2(depositsTaken - depositsRefunded - depositsUsed)
    };
  });
  const customersById = new Map(customersOut.map(c => [c.id, c]));

  // Sellers: what sold, what they're owed.
  const sellersOut: SellerView[] = data.sellers.map(x => {
    const mine = lots.filter(l => l.seller_id === x.id && (x.demo || !l.demo));
    const sold = mine.filter(l => l.sold);
    const net = r2(mine.reduce((t, l) => t + l.net, 0));
    const paidOut = r2(mine.filter(l => l.payout === "Paid").reduce((t, l) => t + cashOf(l), 0));
    const direct = r2(ledger.filter(e => e.paid_to_seller_id === x.id && e.method === DIRECT && e.kind === "Payment" && (x.demo || !e.demo)).reduce((t, e) => t + e.signed, 0));
    const settled = settledTo.get(x.id) || 0;
    const applied = mine.filter(l => l.payout === "Paid").reduce((t, l) => t + (l.net - cashOf(l)), 0);
    return {
      ...x, lotsEntered: mine.length, lotsSold: sold.length, hammer: r2(sold.reduce((t, l) => t + n0(l.hammer), 0)),
      fees: r2(mine.reduce((t, l) => t + l.fee, 0)), net, paidOut, direct, settled, held: r2(direct - applied + settled),
      owed: r2(net - paidOut - direct - settled), profit: r2(mine.reduce((t, l) => t + l.profit, 0))
    };
  });
  const sellersById = new Map(sellersOut.map(x => [x.id, x]));

  // Money to give back.
  const lastMethod = (pred: (e: (typeof ledgerBase)[number]) => boolean) => {
    const m = ledgerBase.filter(pred);
    return m.length ? m[m.length - 1].method : "";
  };
  const refunds: RefundDue[] = [];
  for (const i of invoices) {
    if (i.demo) continue;
    if (i.balance < -0.005) {
      refunds.push({ source: "invoice", ref: i.no, auctionNo: i.auctionNo, customer: i.customer, why: "Paid more than the invoice (lot returned or overpaid)", amount: r2(-i.balance), paidBy: lastMethod(e => e.invoice_no === i.no && e.kind !== "Refund") });
    }
  }
  const seenCancelled = new Set<string>();
  for (const e of ledger) {
    if (e.order !== "Cancelled" || e.demo || seenCancelled.has(e.invoice_no)) continue;
    seenCancelled.add(e.invoice_no);
    const held = r2((byInvoice.get(e.invoice_no) || []).reduce((t, x) => t + (x.kind === "Deposit" ? 0 : x.signed), 0));
    if (held > 0.005) {
      const code = e.invoice_no.split("-").slice(1).join("-").toUpperCase();
      refunds.push({ source: "cancelled", ref: e.invoice_no, auctionNo: e.auctionNo, customer: e.customer || byCode.get(code), why: "Order cancelled after payment (lots withdrawn or returned)", amount: held, paidBy: lastMethod(x => x.invoice_no === e.invoice_no && x.kind !== "Refund") });
    }
  }
  for (const c of customersOut) {
    if (!c.demo && c.depositHeld > 0.005) refunds.push({ source: "deposit", ref: "Deposit", auctionNo: null, customer: c, why: "Deposit held, not used on an invoice", amount: c.depositHeld, paidBy: lastMethod(e => e.customer_id === c.id && e.kind === "Deposit") });
  }

  // Private sales: on their own, so nothing above includes them.
  const priv = computePrivate(data, { today, customers, sellers });

  // Intake: where each consigned watch is now (sold privately, or its latest lot).
  const latestLot = new Map<string, LotView>();
  for (const l of lots) if (l.intake_item_id && (!l.demo || l.seller?.demo)) latestLot.set(l.intake_item_id, l);
  const intake: IntakeView[] = data.intake
    .slice()
    .sort((a, b) => a.receipt_no.localeCompare(b.receipt_no) || a.position - b.position || a.item_id.localeCompare(b.item_id))
    .map(it => {
      const lot = latestLot.get(it.id);
      let status: string;
      const ps = priv.intakeSold.get(it.id);
      if (it.returned_on) status = "Returned to seller";
      else if (ps) status = `Sold privately · ${ps}`;
      else if (!lot) status = "In stock";
      else if (lot.delivery_status === "Returned to seller") status = "Returned to seller";
      else if (lot.status === "Sold" || lot.status === "Sold – add buyer") status = lot.payout === "Paid" ? "Sold · seller paid" : "Sold";
      else if (["Upcoming", "Open", "Not scheduled", "Winner missing"].includes(lot.status)) status = `In auction ${lot.auctionNo}`;
      else status = `${lot.status}: in stock`;
      return { ...it, seller: it.seller_id ? sellers.get(it.seller_id) : undefined, lot, status };
    });

  // Auction by auction.
  const summaries: AuctionSummary[] = data.auctions
    .slice()
    .sort((a, b) => b.number - a.number)
    .map(a => {
      const ls = lots.filter(l => l.auction_id === a.id);
      const inCat = ls.filter(l => l.exception !== "Withdrawn");
      const sold = ls.filter(l => l.sold);
      const own = sold.filter(l => l.type === "Own stock");
      const invs = invoices.filter(i => i.auction?.id === a.id);
      const ownSales = r2(own.reduce((t, l) => t + n0(l.hammer), 0));
      const ownCost = r2(own.reduce((t, l) => t + n0(l.cost), 0));
      const billed = r2(invs.reduce((t, i) => t + i.total, 0));
      const collected = r2(invs.reduce((t, i) => t + i.paid, 0));
      return {
        auction: a, lots: inCat.length, sold: sold.length, unsold: inCat.length - sold.length,
        sellThrough: inCat.length ? sold.length / inCat.length : null,
        hammer: r2(sold.reduce((t, l) => t + n0(l.hammer), 0)), ownSales, ownCost, ownProfit: r2(ownSales - ownCost),
        sellerFees: r2(ls.reduce((t, l) => t + l.fee, 0)), profit: r2(ls.reduce((t, l) => t + l.profit, 0)),
        invoices: invs.length, billed, collected, outstanding: r2(billed - collected),
        depositsApplied: r2(invs.reduce((t, i) => t + i.depositApplied, 0)),
        owedToSellers: r2(ls.filter(l => l.payout !== "Paid").reduce((t, l) => t + l.toPay, 0)),
        target: a.lot_target || n0(s.lot_target) || 100
      };
    });

  return {
    data, today, lots, lotsById: new Map(lots.map(l => [l.id, l])), invoices, invoicesByNo, ledger,
    customers: customersOut, customersById, sellers: sellersOut, sellersById, refunds,
    owing: invoices.filter(i => i.balance > 0 && i.paysBy !== COD && !i.demo),
    intake, auctions: summaries, private: priv
  };
}

// ───────────────────────────── small helpers for pages ─────────────────────────────

/**
 * The back office without the demo (training) auction: its lots, invoices and payments, and the demo buyers and sellers.
 * The accounts and every money report are built from this.
 */
export function withoutDemo(d: OfficeData): OfficeData {
  const demoAuctions = new Set(d.auctions.filter(a => a.demo).map(a => a.id));
  const demoNos = new Set(d.auctions.filter(a => a.demo).map(a => a.number));
  const demoCust = new Set(d.customers.filter(c => c.demo).map(c => c.id));
  const demoSell = new Set(d.sellers.filter(x => x.demo).map(x => x.id));
  if (!demoAuctions.size && !demoCust.size && !demoSell.size) return d;
  const demoInv = (no: string) => demoNos.has(Number(/^TS(\d+)-/i.exec(no || "")?.[1]));
  return {
    ...d,
    auctions: d.auctions.filter(a => !a.demo),
    lots: d.lots.filter(l => !demoAuctions.has(l.auction_id)),
    customers: d.customers.filter(c => !c.demo),
    sellers: d.sellers.filter(x => !x.demo),
    intake: d.intake.filter(i => !i.seller_id || !demoSell.has(i.seller_id)),
    adjustments: d.adjustments.filter(a => !demoInv(a.invoice_no)),
    ledger: d.ledger.filter(e => !(e.customer_id && demoCust.has(e.customer_id)) && !demoInv(e.invoice_no) && !(e.paid_to_seller_id && demoSell.has(e.paid_to_seller_id))),
    sent: d.sent.filter(x => !demoInv(x.ref)),
    cards: d.cards.filter(c => !demoInv(c.invoice_no) && !(c.customer_id && demoCust.has(c.customer_id))),
    settlements: (d.settlements || []).filter(x => !demoSell.has(x.seller_id)),
    private: d.private ? withoutDemoPrivate(d.private, demoCust, demoSell) : d.private
  };
}

/** Private sales to demo buyers, or of demo sellers' watches, are left out of the accounts too. */
function withoutDemoPrivate(p: NonNullable<OfficeData["private"]>, demoCust: Set<string>, demoSell: Set<string>) {
  const drop = new Set(p.sales.filter(x => x.customer_id && demoCust.has(x.customer_id)).map(x => x.id));
  for (const i of p.items) if (i.seller_id && demoSell.has(i.seller_id)) drop.add(i.sale_id);
  if (!drop.size) return p;
  return { sales: p.sales.filter(x => !drop.has(x.id)), items: p.items.filter(i => !drop.has(i.sale_id)), payments: p.payments.filter(x => !drop.has(x.sale_id)) };
}

/** One lot of an auction, as the tray planner needs it. */
export type TrayLot = { id: string; lot_number: number; winner: string | null; hammer: number | null; exception: string | null; tray: number | null };

/**
 * Trays for buyers who win more than one lot in an auction, so their watches go together.
 * A buyer whose lots already have a tray keeps it for the rest; otherwise they get the next free number.
 * Lots that already have a tray are never changed.
 */
export function planTrays(lots: TrayLot[]) {
  const sold = lots.filter(l => l.winner && n0(l.hammer) > 0 && !l.exception).sort((a, b) => a.lot_number - b.lot_number);
  const byWinner = new Map<string, TrayLot[]>();
  for (const l of sold) {
    const g = byWinner.get(l.winner!);
    if (g) g.push(l);
    else byWinner.set(l.winner!, [l]);
  }
  let max = lots.reduce((m, l) => Math.max(m, n0(l.tray)), 0);
  const set: { id: string; tray: number }[] = [];
  const trays: { winner: string; tray: number; lots: number[] }[] = [];
  for (const [winner, ls] of byWinner) {
    if (ls.length < 2) continue;
    const missing = ls.filter(l => !(n0(l.tray) > 0));
    if (!missing.length) continue;
    const have = ls.map(l => n0(l.tray)).filter(t => t > 0);
    const tray = have.length ? Math.min(...have) : ++max;
    for (const l of missing) set.push({ id: l.id, tray });
    trays.push({ winner, tray, lots: ls.map(l => l.lot_number) });
  }
  return { set, trays };
}

/** "AED 1,250" / "AED 1,250.50" */
export const aed = (n: number | null | undefined) => {
  const v = Number(n) || 0;
  const whole = Math.abs(v - Math.round(v)) < 0.005;
  return `AED ${v.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
};
/** "1,250" / "1,250.50" */
export const amt = (n: number | null | undefined) => aed(n).slice(4);

/** The next buyer code (B0001, B0002, …); demo buyers get D0001, D0002, … */
export function nextCustomerCode(customers: Pick<Customer, "code">[], prefix: "B" | "D" = "B") {
  let max = 0;
  const re = prefix === "D" ? /^D(\d+)$/i : /^B(\d+)$/i;
  for (const c of customers) {
    const m = re.exec(c.code);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${String(max + 1).padStart(4, "0")}`;
}

/** The next consignment receipt number (CR-0001, …) and item IDs (CR-0001-01, …). */
export function nextReceiptNo(items: Pick<IntakeItem, "receipt_no">[]) {
  let max = 0;
  for (const it of items) {
    const m = /^CR-(\d+)$/i.exec(it.receipt_no);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `CR-${String(max + 1).padStart(4, "0")}`;
}
export function nextItemId(items: Pick<IntakeItem, "item_id">[], receipt: string) {
  let max = 0;
  const pre = `${receipt.toUpperCase()}-`;
  for (const it of items) {
    if (it.item_id.toUpperCase().startsWith(pre)) max = Math.max(max, Number(it.item_id.slice(pre.length)) || 0);
  }
  return `${receipt}-${pad2(max + 1)}`;
}

/** Finds a buyer from what staff type: an @handle, a buyer code, or a phone number. */
/** The buyer with this Instagram handle: as their own handle first, else as one of their other handles (0018). */
export function byHandle<T extends { instagram: string | null; aliases?: string[] }>(customers: T[], handle: string | null | undefined): T | undefined {
  const h = normHandle(handle);
  if (!h) return undefined;
  return customers.find(c => normHandle(c.instagram) === h) || customers.find(c => (c.aliases || []).includes(h));
}

export function findCustomer(customers: Customer[], typed: string): Customer | undefined {
  const t = String(typed || "").trim();
  if (!t) return undefined;
  const code = t.toUpperCase();
  const byCode = customers.find(c => c.code.toUpperCase() === code);
  if (byCode) return byCode;
  const h = normHandle(t);
  if (h) {
    const byIg = byHandle(customers, h);
    if (byIg) return byIg;
  }
  const digits = t.replace(/\D/g, "");
  if (digits.length >= 8) return customers.find(c => c.phone.replace(/\D/g, "").endsWith(digits.slice(-9)));
  return undefined;
}

export type { Adjustment, CardLink, Customer, IntakeItem, LedgerEntry, OAuction, OfficeData, OfficeSettings, OLot, Seller, SentLog };
