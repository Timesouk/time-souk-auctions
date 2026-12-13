// Private sales (outside the auctions): their own invoices, payments and seller payouts, kept apart from everything auction,
// with their own lines in the accounts. Made-up records only. Run: npm run test:office
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = new URL("../../.office-test/office/", import.meta.url).pathname;
const E = require(out + "engine.js");
const P = require(out + "private.js");
const A = require(out + "accounting.js");
const M = require(out + "messages.js");
const T = require(out + "types.js");
const SA = require(out + "seller-account.js");
const { sampleOffice, samplePrivate } = require(out + "sample.js");
const { DEFAULT_CHART } = require(out + "chart.js");

const NOW = Date.parse("2026-10-20T08:00:00Z");
const acct = { accounts: DEFAULT_CHART, entries: [], cleared: [], recons: [] };
const END = "2099-12-31";
const withPrivate = (edit) => {
  const d = sampleOffice(NOW);
  d.private = samplePrivate(NOW);
  if (edit) edit(d);
  return d;
};
const bal = (o, code) => A.balanceOf(A.buildJournal(o, acct), code, END);

test("private sales change nothing on the auction side", () => {
  const base = E.compute(sampleOffice(NOW));
  const o = E.compute(withPrivate());
  const pick = x => JSON.stringify(x);
  assert.equal(pick(o.invoices.map(i => [i.no, i.total, i.paid, i.balance, i.status])), pick(base.invoices.map(i => [i.no, i.total, i.paid, i.balance, i.status])));
  assert.equal(pick(o.lots.map(l => [l.key, l.fee, l.net, l.payout])), pick(base.lots.map(l => [l.key, l.fee, l.net, l.payout])));
  assert.equal(pick(o.sellers.map(x => [x.code, x.owed])), pick(base.sellers.map(x => [x.code, x.owed])));
  assert.equal(pick(o.customers.map(c => [c.code, c.depositHeld])), pick(base.customers.map(c => [c.code, c.depositHeld])));
  assert.equal(pick(o.auctions), pick(base.auctions));
  assert.equal(pick(o.owing.map(i => i.no)), pick(base.owing.map(i => i.no)));
  assert.equal(pick(o.ledger.map(e => e.id)), pick(base.ledger.map(e => e.id)));
  // the seller's auction account and statements
  for (const x of o.data.sellers) assert.equal(pick(SA.sellerNowAndLater(o, x.id)), pick(SA.sellerNowAndLater(base, x.id)));
  // and the auction accounts in the books
  for (const code of ["1100", "2100", "4010", "4100", "4200", "4400", "5010", "2200"]) assert.equal(bal(o, code), bal(base, code), `account ${code}`);
});

test("an own watch to a UAE buyer: price, standard delivery, paid in full", () => {
  const ps = E.compute(withPrivate()).private.byNo.get("PS-0001");
  assert.equal(ps.subtotal, 21000);
  assert.equal(ps.deliveryFee, 30);
  assert.equal(ps.total, 21030);
  assert.equal(ps.balance, 0);
  assert.equal(ps.status, "Paid");
  assert.equal(ps.items[0].type, "Own stock");
  assert.equal(ps.profit, 3500);
});

test("a consigned intake watch to a buyer abroad: AED 150 delivery, 5% card fee, the seller's usual fee, waiting for the buyer", () => {
  const o = E.compute(withPrivate());
  const ps = o.private.byNo.get("PS-0002");
  assert.equal(ps.country, "Oman");
  assert.equal(ps.deliveryFee, 150);
  assert.equal(ps.total, 16150);
  assert.equal(ps.status, "Unpaid");
  assert.equal(ps.cardIntl, true);
  assert.equal(ps.cardAmount, E.r2(16150 * 1.05));
  const i = ps.items[0];
  assert.equal(i.type, "Consignment");
  assert.equal(i.fee, 1200); // S001: 7.5%
  assert.equal(i.net, 14800);
  assert.equal(i.payout, "Waiting for the buyer");
  assert.equal(o.intake.find(x => x.id === "i2").status, "Sold privately · PS-0002");
});

test("an agreed amount for the seller sets their share; the rest is our fee", () => {
  const ps = E.compute(withPrivate(d => { d.private.items[1].seller_net = 15000; })).private.byNo.get("PS-0002");
  assert.equal(ps.items[0].net, 15000);
  assert.equal(ps.items[0].fee, 1000);
  assert.equal(ps.items[0].feeFrom, "agreed");
  const vat = E.compute(withPrivate(d => { d.private.items[1].seller_net = 15000; d.settings.vat_fee_pct = 5; })).private.byNo.get("PS-0002").items[0];
  assert.equal(vat.net, 15000);
  assert.equal(E.r2(vat.fee + vat.vatFee), 1000); // VAT comes out of our 1,000, never the seller's amount
});

test("paid by an international card link: 5% inside it, the seller becomes due, then paid; the books agree", () => {
  const card = E.r2(16150 * 1.05);
  const d = withPrivate(x => {
    x.private.payments.push({ id: "pp2", seq: 2, sale_id: "ps2", entry_date: x.private.sales[1].sale_date, kind: "Payment", method: T.INTL_CARD_METHOD, amount: card, reference: "Ziina", received_by: "", notes: "", card_link_id: null, created_at: "" });
  });
  let o = E.compute(d);
  let ps = o.private.byNo.get("PS-0002");
  assert.equal(ps.cardFee, E.r2((card * 0.05) / 1.05));
  assert.equal(ps.balance, 0);
  assert.equal(ps.items[0].payout, "Due to seller");
  assert.equal(P.privateForSeller(o.private, "sS1").dueNow, 14800);
  d.private.items[1].seller_paid_on = d.private.sales[1].sale_date;
  d.private.items[1].payout_amount = 14800;
  d.private.items[1].payout_account = "1020";
  o = E.compute(d);
  ps = o.private.byNo.get("PS-0002");
  assert.equal(ps.items[0].payout, "Paid");
  assert.equal(P.privateForSeller(o.private, "sS1").paid, 14800);
  const j = A.buildJournal(o, acct);
  const tb = A.trialBalance(j, END);
  assert.equal(tb.debit, tb.credit);
  assert.equal(A.balanceOf(j, "1110", END), 0); // both private buyers paid
  assert.equal(A.balanceOf(j, "2110", END), 0); // the consignor is paid
  assert.equal(E.r2(A.balanceOf(j, "4420", END)), ps.cardFee);
  assert.equal(A.balanceOf(j, "4120", END), 1200);
  assert.equal(A.balanceOf(j, "4220", END), 180);
  assert.equal(A.balanceOf(j, "4020", END), 21000);
  assert.equal(A.balanceOf(j, "5020", END), 17500);
});

test("a cancelled sale: nothing to pay, the intake watch is back in stock, money paid is a refund due", () => {
  const d = withPrivate(x => {
    x.private.sales[1].status = "cancelled";
    x.private.payments.push({ id: "pp3", seq: 3, sale_id: "ps2", entry_date: x.private.sales[1].sale_date, kind: "Payment", method: "Bank transfer", amount: 1000, reference: "", received_by: "", notes: "", card_link_id: null, created_at: "" });
  });
  let o = E.compute(d);
  const ps = o.private.byNo.get("PS-0002");
  assert.equal(ps.total, 0);
  assert.equal(ps.balance, -1000);
  assert.equal(ps.status, "Refund due");
  assert.equal(ps.items[0].payout, "Cancelled");
  assert.equal(o.intake.find(x => x.id === "i2").status, "In stock");
  assert.equal(bal(o, "1110"), -1000);
  d.private.payments.push({ id: "pp4", seq: 4, sale_id: "ps2", entry_date: d.private.sales[1].sale_date, kind: "Refund", method: "Bank transfer", amount: 1000, reference: "", received_by: "", notes: "", card_link_id: null, created_at: "" });
  o = E.compute(d);
  assert.equal(o.private.byNo.get("PS-0002").status, "Cancelled");
  assert.equal(bal(o, "1110"), 0);
  assert.equal(bal(o, "2110"), 0);
});

test("pickup has no delivery; a typed fee wins; cash on delivery adds its charge", () => {
  assert.equal(E.compute(withPrivate(d => { d.private.sales[1].delivery = "Pickup"; })).private.byNo.get("PS-0002").deliveryFee, 0);
  assert.equal(E.compute(withPrivate(d => { d.private.sales[1].delivery_fee = 90; })).private.byNo.get("PS-0002").deliveryFee, 90);
  const cod = E.compute(withPrivate(d => { d.private.payments = []; d.private.sales[0].pays_by = T.COD; })).private.byNo.get("PS-0001");
  assert.equal(cod.cod, 10);
  assert.equal(cod.total, 21040);
});

test("the WhatsApp invoice lists the watches and how to pay", () => {
  const o = E.compute(withPrivate());
  const w = new M.Wording(o.data.settings, {});
  const text = M.privateInvoiceMessage(w, o.private.byNo.get("PS-0002"), { code: "EN", link: "https://pay.example/x" });
  assert.match(text, /PS-0002/);
  assert.match(text, /Breitling Navitimer 41 · ref AB0139: AED 16,000/);
  assert.match(text, /Delivery \(Oman\): AED 150/);
  assert.match(text, /includes the 5% card fee/);
  assert.doesNotMatch(text, /Auction|Lot /);
});

test("demo buyers' private sales stay out of the books; numbering", () => {
  const d = withPrivate(x => { x.customers.push({ ...x.customers[0], id: "cD9", code: "D0009", demo: true }); x.private.sales[0].customer_id = "cD9"; });
  const clean = E.withoutDemo(d);
  assert.equal(clean.private.sales.length, 1);
  assert.equal(P.nextPrivateNo(["PS-0001", "PS-0012", "TS001-B0001"]), "PS-0013");
  assert.equal(P.nextPrivateNo([]), "PS-0001");
  assert.equal(P.isPrivateNo("PS-0003"), true);
  assert.equal(P.isPrivateNo("TS003-B0001"), false);
});
