// Private sales: watches sold outside the auctions, our own or consigned. Worked out on their own, so nothing here
// touches auction invoices, auction statements, sellers' auction balances or the auction summary.
// (Kept free of engine.ts so the two can't depend on each other.)
import { bandFor, feeRule } from "./fees";
import {
  COD, INTL_CARD_METHOD, UAE,
  type CardScope, type Customer, type OfficeData, type PrivateItem, type PrivatePayment, type PrivateSale, type Seller
} from "./types";

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100 || 0;
const n0 = (v: number | null | undefined) => Number(v) || 0;

export type PrivateItemView = PrivateItem & {
  saleNo: string;
  saleDate: string;
  cancelled: boolean;
  seller: Seller | undefined;
  /** A consignor's watch, or ours. */
  type: "Own stock" | "Consignment";
  /** "Rolex Submariner · ref 124060" */
  title: string;
  /** How the fee was set: the amount agreed with the seller, or a % (the watch's own, the seller's or the standard). */
  feeFrom: "agreed" | "rule" | "";
  feePct: number | null;
  fee: number;
  vatFee: number;
  /** What the seller gets for it. */
  net: number;
  /** Ours: price less cost. Consigned: our fee. */
  profit: number;
  /** The buyer has paid the whole invoice. */
  buyerPaid: boolean;
  payout: "" | "Paid" | "Due to seller" | "Waiting for the buyer" | "Cancelled";
  /** What's still to pay the seller for it. */
  toPay: number;
  customer: Customer | undefined;
};

export type PrivatePaymentView = PrivatePayment & {
  saleNo: string;
  customer: Customer | undefined;
  /** Refunds count as money going out. */
  signed: number;
  /** The card fee inside a card payment. */
  cardFee: number;
};

export type PrivateStatus = "Cancelled" | "No items" | "Unpaid" | "Part paid" | "Paid" | "Refund due";

export type PrivateSaleView = Omit<PrivateSale, "delivery" | "status"> & {
  /** As stored: open, or cancelled. */
  state: PrivateSale["status"];
  customer: Customer | undefined;
  items: PrivateItemView[];
  payments: PrivatePaymentView[];
  country: string;
  delivery: "Courier" | "Pickup";
  paysBy: string;
  /** Watches only. */
  subtotal: number;
  own: number;
  consign: number;
  /** null: international and no standard fee: type it on the sale. */
  deliveryFee: number | null;
  feeMissing: boolean;
  cod: number;
  extra: number;
  discount: number;
  vat: number;
  cardFee: number;
  total: number;
  paid: number;
  balance: number;
  status: PrivateStatus;
  overdue: boolean;
  cardScope: CardScope;
  cardIntl: boolean;
  cardRate: number;
  cardAmount: number;
  fees: number;
  profit: number;
  owedToSellers: number;
  demo: boolean;
};

export type PrivateOffice = {
  /** False until 0014 is run. */
  ready: boolean;
  sales: PrivateSaleView[];
  byNo: Map<string, PrivateSaleView>;
  items: PrivateItemView[];
  payments: PrivatePaymentView[];
  /** Intake watches sold privately: intake item id → sale number (cancelled sales left out). */
  intakeSold: Map<string, string>;
};

/** "PS-0007" after the highest number so far. */
export function nextPrivateNo(nos: string[]) {
  let max = 0;
  for (const no of nos) {
    const m = /^PS-(\d+)$/i.exec(no);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `PS-${String(max + 1).padStart(4, "0")}`;
}

export const isPrivateNo = (no: string) => /^PS-\d+$/i.test(no);

/** "Rolex Submariner · ref 124060" (or the description typed). */
export const itemTitle = (i: Pick<PrivateItem, "brand" | "model" | "reference" | "description">) =>
  [`${i.brand} ${i.model}`.trim() || i.description || "Watch", i.reference ? `ref ${i.reference}` : ""].filter(Boolean).join(" · ");

/** Works out every private sale. */
export function computePrivate(
  data: OfficeData,
  ctx: { today: string; customers: Map<string, Customer>; sellers: Map<string, Seller> }
): PrivateOffice {
  const s = data.settings;
  const raw = data.private || { sales: [], items: [], payments: [] };
  const rate = n0(s.card_fee_pct) / 100;
  const rateIntl = n0(s.card_fee_intl_pct ?? 5) / 100;
  const feeMethods = new Set((s.card_fee_methods || []).map(m => m.toLowerCase()));
  const feeInside = (amount: number, method: string) => {
    const r = method.toLowerCase() === INTL_CARD_METHOD.toLowerCase() ? rateIntl : feeMethods.has(method.toLowerCase()) ? rate : 0;
    return r ? r2((amount * r) / (1 + r)) : 0;
  };
  const itemsBySale = new Map<string, PrivateItem[]>();
  for (const it of raw.items) itemsBySale.set(it.sale_id, [...(itemsBySale.get(it.sale_id) || []), it]);
  const paysBySale = new Map<string, PrivatePayment[]>();
  for (const p of raw.payments) paysBySale.set(p.sale_id, [...(paysBySale.get(p.sale_id) || []), p]);

  const sales: PrivateSaleView[] = [];
  const allItems: PrivateItemView[] = [];
  const allPays: PrivatePaymentView[] = [];
  const intakeSold = new Map<string, string>();

  for (const sale of raw.sales.slice().sort((a, b) => a.no.localeCompare(b.no))) {
    const customer = sale.customer_id ? ctx.customers.get(sale.customer_id) : undefined;
    const cancelled = sale.status === "cancelled";
    const country = customer?.country || UAE;
    const delivery: "Courier" | "Pickup" = (sale.delivery || customer?.delivery || "Courier") === "Pickup" ? "Pickup" : "Courier";
    const paysBy = sale.pays_by || customer?.usual_pay || "Bank transfer";
    const its = (itemsBySale.get(sale.id) || []).slice().sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    const pays: PrivatePaymentView[] = (paysBySale.get(sale.id) || [])
      .slice()
      .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.seq - b.seq)
      .map(p => ({ ...p, saleNo: sale.no, customer, signed: p.kind === "Refund" ? -n0(p.amount) : n0(p.amount), cardFee: p.kind === "Refund" ? 0 : feeInside(n0(p.amount), p.method) }));

    const subtotal = cancelled ? 0 : r2(its.reduce((t, i) => t + n0(i.price), 0));
    // the same standard delivery as auctions: UAE, or international from the day that fee applies
    const intlStd = s.intl_fee != null && (!s.intl_fee_from || sale.sale_date >= s.intl_fee_from) ? n0(s.intl_fee) : null;
    const std = country === UAE ? n0(s.uae_fee) : intlStd;
    const deliveryFee = cancelled || delivery === "Pickup" ? 0 : sale.delivery_fee != null ? n0(sale.delivery_fee) : std;
    const cod = !cancelled && paysBy === COD && country === UAE && delivery !== "Pickup" ? n0(s.cod_fee) : 0;
    const extra = cancelled ? 0 : n0(sale.extra);
    const discount = cancelled ? 0 : n0(sale.discount);
    const vat = cancelled ? 0 : r2(((subtotal + n0(deliveryFee) + cod + extra - discount) * n0(s.vat_sales_pct)) / 100);
    const cardFee = r2(pays.reduce((t, p) => t + p.cardFee, 0));
    const total = cancelled ? cardFee : r2(subtotal + n0(deliveryFee) + cod + extra - discount + vat + cardFee);
    const paid = r2(pays.reduce((t, p) => t + p.signed, 0));
    const balance = r2(total - paid);
    const status: PrivateStatus =
      cancelled ? (balance < -0.005 ? "Refund due" : "Cancelled")
        : !its.length ? "No items"
          : balance > 0.005 ? (paid > 0.005 ? "Part paid" : "Unpaid")
            : balance < -0.005 ? "Refund due" : "Paid";
    const buyerPaid = !cancelled && its.length > 0 && balance <= 0.005;
    const cardScope: CardScope = sale.card_scope === "local" || sale.card_scope === "intl" ? sale.card_scope : "";
    const cardIntl = cardScope === "intl" ? true : cardScope === "local" ? false : country !== UAE;
    const cr = cardIntl ? rateIntl : rate;

    const items: PrivateItemView[] = its.map(i => {
      const seller = i.seller_id ? ctx.sellers.get(i.seller_id) : undefined;
      const type: PrivateItemView["type"] = seller && seller.kind !== "own" ? "Consignment" : "Own stock";
      const price = n0(i.price);
      let fee = 0;
      let vatFee = 0;
      let feePct: number | null = null;
      let feeFrom: PrivateItemView["feeFrom"] = "";
      if (type === "Consignment") {
        const v = n0(s.vat_fee_pct);
        if (i.seller_net != null) {
          // the seller gets exactly what was agreed; the rest is our fee (VAT on it, if any, comes out of it)
          feeFrom = "agreed";
          const gross = r2(Math.max(0, price - n0(i.seller_net)));
          vatFee = v ? r2((gross * v) / (100 + v)) : 0;
          fee = r2(gross - vatFee);
        } else {
          feeFrom = "rule";
          const rule = feeRule({ seller_fee: i.fee_pct, fee_fixed: null }, seller, s, sale.sale_date);
          const band = rule.scale ? bandFor(rule.scale, price) : null;
          feePct = rule.scale ? band?.pct ?? 0 : rule.pct;
          const fixed = rule.scale ? band?.fixed ?? 0 : rule.fixed;
          fee = Math.min(price, Math.max(r2((price * n0(feePct)) / 100) + n0(fixed), n0(s.fee_min)));
          vatFee = r2((fee * v) / 100);
        }
      }
      const net = type === "Consignment" ? (i.seller_net != null ? n0(i.seller_net) : r2(price - fee - vatFee)) : 0;
      const profit = type === "Own stock" ? r2(price - n0(i.cost)) : fee;
      const payout: PrivateItemView["payout"] =
        type === "Own stock" ? "" : cancelled ? "Cancelled" : i.seller_paid_on ? "Paid" : buyerPaid ? "Due to seller" : "Waiting for the buyer";
      const view: PrivateItemView = {
        ...i, price, saleNo: sale.no, saleDate: sale.sale_date, cancelled, seller, type, title: itemTitle(i), feeFrom, feePct, fee, vatFee, net, profit,
        buyerPaid, payout, toPay: payout === "Due to seller" || payout === "Waiting for the buyer" ? net : 0, customer
      };
      if (i.intake_item_id && !cancelled) intakeSold.set(i.intake_item_id, sale.no);
      return view;
    });

    const view: PrivateSaleView = {
      ...sale, state: sale.status, delivery, customer, items, payments: pays, country, paysBy, subtotal,
      own: r2(items.filter(i => i.type === "Own stock" && !cancelled).reduce((t, i) => t + i.price, 0)),
      consign: r2(items.filter(i => i.type === "Consignment" && !cancelled).reduce((t, i) => t + i.price, 0)),
      deliveryFee, feeMissing: deliveryFee === null, cod, extra, discount, vat, cardFee, total, paid, balance, status,
      overdue: !cancelled && balance > 0.005 && !!sale.due_on && sale.due_on < ctx.today,
      cardScope, cardIntl, cardRate: cr, cardAmount: balance > 0.005 ? r2(balance * (1 + cr)) : 0,
      fees: cancelled ? 0 : r2(items.reduce((t, i) => t + i.fee, 0)),
      profit: cancelled ? 0 : r2(items.reduce((t, i) => t + i.profit, 0)),
      owedToSellers: r2(items.reduce((t, i) => t + i.toPay, 0)),
      demo: !!customer?.demo
    };
    sales.push(view);
    allItems.push(...items);
    allPays.push(...pays);
  }
  return { ready: !data.needs0014, sales, byNo: new Map(sales.map(x => [x.no, x])), items: allItems, payments: allPays, intakeSold };
}

/** A seller's private sales: what they're owed now, later and in all. */
export function privateForSeller(p: PrivateOffice, sellerId: string) {
  const items = p.items.filter(i => i.seller_id === sellerId && i.type === "Consignment" && !i.cancelled);
  const sum = (f: (i: PrivateItemView) => boolean, v: (i: PrivateItemView) => number) => r2(items.filter(f).reduce((t, i) => t + v(i), 0));
  return {
    items,
    sold: sum(() => true, i => i.price),
    share: sum(() => true, i => i.net),
    paid: sum(i => i.payout === "Paid", i => (i.payout_amount != null ? n0(i.payout_amount) : i.net)),
    dueNow: sum(i => i.payout === "Due to seller", i => i.toPay),
    later: sum(i => i.payout === "Waiting for the buyer", i => i.toPay)
  };
}
