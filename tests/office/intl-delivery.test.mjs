// International orders: the standard delivery fee for buyers outside the UAE, and the UAE / international filter on Invoices.
// Made-up records only. Run: npm run test:office
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = new URL("../../.office-test/office/", import.meta.url).pathname;
const E = require(out + "engine.js");
const F = require(out + "invoice-filter.js");
const { sampleOffice } = require(out + "sample.js");

const NOW = Date.parse("2026-10-20T08:00:00Z");
// the sample's buyer in Oman, without the delivery fee typed on the invoice
const noTypedFee = (settings = {}) => {
  const data = sampleOffice(NOW);
  data.adjustments = data.adjustments.filter(a => a.invoice_no !== "TS001-B0004");
  Object.assign(data.settings, settings);
  return data;
};
const oman = data => E.compute(data).invoicesByNo.get("TS001-B0004");

test("an international order gets AED 150 delivery by itself", () => {
  const i = oman(noTypedFee({ intl_fee: 150, intl_fee_from: "" }));
  assert.equal(i.country, "Oman");
  assert.equal(i.deliveryFee, 150);
  assert.equal(i.feeMissing, false);
  assert.equal(i.total, i.hammer + 150);
  assert.notEqual(i.nextStep, "Add delivery fee");
});

test("a fee typed on the invoice still wins; pickup has none", () => {
  assert.equal(oman(sampleOffice(NOW)).deliveryFee, 60); // the sample types 60 for this invoice
  const data = noTypedFee({ intl_fee: 150 });
  data.adjustments.push({ invoice_no: "TS001-B0004", delivery: "Pickup", pays_by: "", delivery_fee: null, discount: null, extra: null, extra_label: "", note: "" });
  assert.equal(oman(data).deliveryFee, 0);
});

test("UAE orders keep the UAE fee", () => {
  const i = E.compute(noTypedFee({ intl_fee: 150 })).invoicesByNo.get("TS001-B0001");
  assert.equal(i.deliveryFee, 30);
});

test("empty setting: typed on each invoice, as before", () => {
  const i = oman(noTypedFee({ intl_fee: null }));
  assert.equal(i.deliveryFee, null);
  assert.equal(i.feeMissing, true);
});

test("only auctions from the start date get it, so earlier invoices keep what they had", () => {
  const data = noTypedFee({ intl_fee: 150 });
  const day = data.auctions.find(a => a.id === E.compute(data).invoicesByNo.get("TS001-B0004").auction.id).sale_date;
  assert.equal(oman({ ...data, settings: { ...data.settings, intl_fee_from: day } }).deliveryFee, 150); // on the day: yes
  const after = new Date(Date.parse(day) + 86400e3).toISOString().slice(0, 10);
  const late = oman({ ...data, settings: { ...data.settings, intl_fee_from: after } });
  assert.equal(late.deliveryFee, null); // auction before the start date: unchanged
  assert.equal(late.feeMissing, true);
});

test("Invoices filter: UAE and international", () => {
  const o = E.compute(sampleOffice(NOW));
  const list = o.invoices.filter(i => i.auction?.number === 1);
  const intl = list.filter(i => F.whereInvoice("intl", i));
  const uae = list.filter(i => F.whereInvoice("uae", i));
  assert.ok(intl.length >= 1);
  assert.ok(intl.every(i => i.country !== "United Arab Emirates"));
  assert.ok(uae.every(i => i.country === "United Arab Emirates"));
  assert.equal(intl.length + uae.length, list.length);
  assert.equal(list.filter(i => F.whereInvoice("", i)).length, list.length);
  assert.equal(F.invoiceWhere("intl"), "intl");
  assert.equal(F.invoiceWhere("mars"), "");
});
