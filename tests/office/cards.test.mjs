// Card links: UAE buyers pay the UAE card fee, buyers abroad the international one, and an invoice can be switched by hand.
// Made-up records only. Run: npm run test:office
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = new URL("../../.office-test/office/", import.meta.url).pathname;
const E = require(out + "engine.js");
const M = require(out + "messages.js");
const A = require(out + "accounting.js");
const T = require(out + "types.js");
const { sampleOffice } = require(out + "sample.js");
const { DEFAULT_CHART } = require(out + "chart.js");

const NOW = Date.parse("2026-10-20T08:00:00Z");
const acct = { accounts: DEFAULT_CHART, entries: [], cleared: [], recons: [] };
const scope = (data, no, card_scope) => {
  const a = data.adjustments.find(x => x.invoice_no === no);
  if (a) a.card_scope = card_scope;
  else data.adjustments.push({ invoice_no: no, delivery: "", pays_by: "", delivery_fee: null, discount: null, extra: null, extra_label: "", note: "", card_scope });
  return data;
};

test("a UAE buyer's link has the UAE card fee; a buyer in Oman gets the international fee", () => {
  const o = E.compute(sampleOffice(NOW));
  const uae = o.invoicesByNo.get("TS001-B0001");
  assert.equal(uae.cardIntl, false);
  assert.equal(uae.cardScope, "");
  assert.equal(uae.cardRate, 0.03);
  assert.equal(uae.cardAmount, 16098.9); // 15,630 + 3%
  const oman = o.invoicesByNo.get("TS001-B0004");
  assert.equal(oman.country, "Oman");
  assert.equal(oman.cardIntl, true);
  assert.equal(oman.cardRate, 0.05);
  assert.equal(oman.cardAmount, E.r2(oman.balance * 1.05));
});

test("chosen by hand on the invoice: UAE fee for a buyer abroad, international for a UAE buyer, and back to automatic", () => {
  let o = E.compute(scope(scope(sampleOffice(NOW), "TS001-B0004", "local"), "TS001-B0001", "intl"));
  const oman = o.invoicesByNo.get("TS001-B0004");
  assert.equal(oman.cardScope, "local");
  assert.equal(oman.cardIntl, false);
  assert.equal(oman.cardAmount, E.r2(oman.balance * 1.03));
  assert.equal(oman.deliveryFee, 60); // the rest of the adjustment is untouched
  const uae = o.invoicesByNo.get("TS001-B0001");
  assert.equal(uae.cardIntl, true);
  assert.equal(uae.cardAmount, E.r2(15630 * 1.05));
  o = E.compute(scope(sampleOffice(NOW), "TS001-B0004", ""));
  assert.equal(o.invoicesByNo.get("TS001-B0004").cardIntl, true);
});

test("the international fee follows the setting", () => {
  const data = sampleOffice(NOW);
  data.settings.card_fee_intl_pct = 6;
  const oman = E.compute(data).invoicesByNo.get("TS001-B0004");
  assert.equal(oman.cardRate, 0.06);
  assert.equal(oman.cardAmount, E.r2(oman.balance * 1.06));
  assert.equal(E.cardRate(data.settings), 0.03);
  assert.equal(E.cardRate(data.settings, true), 0.06);
});

test("an international card payment: the fee inside it is worked out at 5%, the invoice is paid, the books agree", () => {
  const data = sampleOffice(NOW);
  const before = E.compute(data).invoicesByNo.get("TS001-B0004");
  const card = before.cardAmount;
  data.ledger.push({ id: "pX", seq: 99, entry_date: "2026-10-19", kind: "Payment", customer_id: "cB0004", invoice_no: "TS001-B0004", method: T.INTL_CARD_METHOD, amount: card, reference: "Ziina test", received_by: "", notes: "", created_at: "2026-10-19T10:00:00Z" });
  const o = E.compute(data);
  const inv = o.invoicesByNo.get("TS001-B0004");
  const fee = E.r2((card * 0.05) / 1.05);
  assert.equal(inv.cardFee, fee);
  assert.equal(inv.total, E.r2(before.total + fee));
  assert.equal(inv.balance, 0);
  assert.equal(inv.status, "Paid");
  const j = A.buildJournal(o, acct);
  assert.equal(A.trialBalance(j, "2099-12-31").debit, A.trialBalance(j, "2099-12-31").credit);
  assert.equal(E.r2(A.balanceOf(j, "4400", "2099-12-31")), E.r2(276 + fee)); // card fees: the sample's UAE one plus this one
});

test("a deposit paid by an international card link keeps only the deposit, not the fee", () => {
  const data = sampleOffice(NOW);
  data.ledger.push({ id: "pD", seq: 98, entry_date: "2026-10-19", kind: "Deposit", customer_id: "cB0004", invoice_no: "", method: T.INTL_CARD_METHOD, amount: 1050, reference: "", received_by: "", notes: "", created_at: "2026-10-19T10:00:00Z" });
  const o = E.compute(data);
  const inv = o.invoicesByNo.get("TS001-B0004");
  assert.equal(inv.depositApplied, 1000);
});

test("messages show the buyer's card fee", () => {
  const o = E.compute(sampleOffice(NOW));
  const w = new M.Wording(o.data.settings, {});
  const oman = o.invoicesByNo.get("TS001-B0004");
  const text = M.invoiceMessage(w, oman, { code: "EN", link: "https://pay.example/x" });
  assert.match(text, /includes the 5% card fee/);
  assert.match(text, new RegExp(oman.cardAmount.toLocaleString("en-US", { minimumFractionDigits: 0 }).replace(/[.,]/g, "\\$&")));
  const uae = M.invoiceMessage(w, o.invoicesByNo.get("TS001-B0001"), { code: "EN", link: "https://pay.example/y" });
  assert.match(uae, /includes the 3% card fee/);
  const rem = M.reminderMessage(w, oman, NOW, { code: "EN" });
  assert.match(rem, /5% card fee/);
  const link = M.cardLinkMessage(w, { code: "EN", name: "Noor", kind: "Deposit", invoice: "", lots: "", watch: "", nLots: 0, cardAmount: 1050, link: "https://pay.example/z", due: null, now: NOW, rate: 0.05 });
  assert.match(link, /5% card fee/);
});

test("the international card method lands in the same account as other Ziina links", () => {
  assert.equal(T.DEFAULT_ACCT_METHODS[T.INTL_CARD_METHOD], T.DEFAULT_ACCT_METHODS["Card link (Ziina)"]);
  assert.ok(T.RECORD_METHODS.includes(T.INTL_CARD_METHOD));
  assert.equal(E.cardIntl("", ""), false);
  assert.equal(E.cardIntl("", T.UAE), false);
  assert.equal(E.cardIntl("", "Saudi Arabia"), true);
  assert.equal(E.cardIntl("local", "Saudi Arabia"), false);
  assert.equal(E.cardIntl("intl", ""), true);
});
