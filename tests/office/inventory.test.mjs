// The private inventory's figures: stock, sales, investors (pooled and per watch, rolled over), partners, people who
// owe the owner, cash since it was typed, and what's his. Made-up records only. Run: npm run test:office
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = new URL("../../.office-test/inventory/", import.meta.url).pathname;
const C = require(out + "calc.js");
const { sampleInventory } = require(out + "sample.js");
const P = require(out + "password.js");

const TODAY = "2026-12-19";
const base = () => ({
  people: [
    { id: "pz", name: "Partner Z", kind: "partner", phone: "", share_pct: null, notes: "" },
    { id: "iw", name: "Watch Investor", kind: "investor", phone: "", share_pct: 50, notes: "" },
    { id: "ip", name: "Pool Investor", kind: "investor", phone: "", share_pct: null, notes: "" },
    { id: "b1", name: "Buyer", kind: "other", phone: "", share_pct: null, notes: "" }
  ],
  items: [],
  money: [],
  cash: [],
  cash_on: null
});
const item = o => ({ details: "", bought_on: "2026-12-01", bought_from: "", asking: null, investor_id: null, investor_amount: null, investor_pct: null, investor_new: true, sold_on: null, sold_price: null, sold_to_id: null, paid_now: null, notes: "", ...o });
const money = (id, kind, person_id, amount, on_date = "2026-12-05", item_id = null) => ({ id, kind, person_id, amount, on_date, item_id, note: "" });

test("an investor's watch: theirs until sold, then their money and share; nothing of it is yours", () => {
  const d = base();
  d.cash = [{ name: "Bank", amount: 0 }];
  d.cash_on = "2026-11-30";
  d.items.push(item({ id: "w1", code: "W0001", watch: "Rolex", cost: 20000, investor_id: "iw", investor_pct: 50 }));
  let v = C.inventoryView(d, TODAY);
  assert.equal(v.stock.cost, 20000);
  assert.equal(v.stock.investorMoney, 20000);
  assert.equal(v.investors.capital, 20000);
  // investor's new money came in and paid for the watch: cash unchanged
  assert.equal(v.cash.since, 0);
  assert.equal(v.worth.yours, 0);

  // sells for 30,000 paid in full: profit 10,000, their half 5,000
  Object.assign(d.items[0], { sold_on: "2026-12-10", sold_price: 30000 });
  v = C.inventoryView(d, TODAY);
  const w = v.items[0];
  assert.deepEqual([w.profit, w.investorShare, w.ourProfit, w.investorProfitDue, w.investorMoneyNotBack], [10000, 5000, 5000, 5000, 20000]);
  assert.equal(v.cash.total, 30000);
  assert.equal(v.investors.profitOwed, 5000);
  assert.equal(v.investors.list.find(r => r.person.id === "iw").free, 20000);
  assert.equal(v.worth.yours, 5000);
  assert.equal(v.investors.toPay.length, 1);

  // pay the profit and give their money back
  d.money.push(money("m1", "dividend", "iw", 5000, "2026-12-11", "w1"), money("m2", "investor_back", "iw", 20000, "2026-12-11", "w1"));
  v = C.inventoryView(d, TODAY);
  assert.deepEqual([v.investors.capital, v.investors.profitOwed, v.investors.dividends, v.investors.toPay.length], [0, 0, 5000, 0]);
  assert.equal(v.cash.total, 5000);
  assert.equal(v.worth.yours, 5000);
});

test("rolled over: an investor's money from a sold watch buys the next one without counting twice", () => {
  const d = base();
  d.items.push(
    item({ id: "w1", code: "W0001", watch: "A", cost: 20000, investor_id: "iw", investor_pct: 50, sold_on: "2026-12-10", sold_price: 24000 }),
    item({ id: "w2", code: "W0002", watch: "B", cost: 30000, investor_id: "iw", investor_amount: 20000, investor_pct: 40, investor_new: false, bought_on: "2026-12-12" })
  );
  const r = C.inventoryView(d, TODAY).investors.list.find(x => x.person.id === "iw");
  assert.deepEqual([r.moneyIn, r.capital, r.inWatches, r.free, r.profitOwed, r.owed], [20000, 20000, 20000, 0, 2000, 22000]);
});

test("profit kept with you as their money: becomes their money, cash doesn't move", () => {
  const d = base();
  d.cash = [{ name: "Bank", amount: 1000 }];
  d.cash_on = "2026-12-01";
  d.items.push(item({ id: "w1", code: "W0001", watch: "A", cost: 20000, bought_on: "2026-11-01", investor_id: "iw", investor_pct: 50, sold_on: "2026-12-10", sold_price: 24000 }));
  d.money.push(money("m1", "dividend", "iw", 2000, "2026-12-11", "w1"), money("m2", "investor_in", "iw", 2000, "2026-12-11", "w1"));
  const v = C.inventoryView(d, TODAY);
  const r = v.investors.list.find(x => x.person.id === "iw");
  assert.deepEqual([r.capital, r.profitOwed, r.dividends], [22000, 0, 2000]);
  assert.equal(v.cash.since, 24000);
});

test("pooled investor, partners, and people who owe you (from a sale on credit and a loan)", () => {
  const d = base();
  d.cash = [{ name: "Bank", amount: 50000 }, { name: "Cash", amount: 5000 }];
  d.cash_on = "2026-12-01";
  d.money.push(
    money("a", "investor_in", "ip", 100000, "2026-11-01"),
    money("b", "dividend", "ip", 3000, "2026-12-02"),
    money("c", "partner_in", "pz", 40000, "2026-11-01"),
    money("d", "partner_out", "pz", 7000, "2026-12-03"),
    money("e", "lent", "b1", 4000, "2026-12-04"),
    money("f", "repaid", "b1", 1500, "2026-12-06")
  );
  d.items.push(item({ id: "w1", code: "W0001", watch: "Breitling", cost: 19000, bought_on: "2026-11-15", sold_on: "2026-12-08", sold_price: 23000, sold_to_id: "b1", paid_now: 15000 }));
  const v = C.inventoryView(d, TODAY);
  const owe = v.owes.list.find(o => o.person.id === "b1");
  assert.deepEqual([owe.fromSales, owe.lent, owe.repaid, owe.balance, owe.watches], [8000, 4000, 1500, 10500, ["W0001"]]);
  assert.equal(v.owes.total, 10500);
  assert.deepEqual([v.partners.putIn, v.partners.tookOut], [40000, 7000]);
  const pool = v.investors.list.find(x => x.person.id === "ip");
  assert.deepEqual([pool.moneyIn, pool.capital, pool.dividends, pool.free], [100000, 100000, 3000, 100000]);
  // cash: typed 55,000; since 1 Dec: -3,000 dividend -7,000 partner -4,000 lent +1,500 repaid +15,000 received
  assert.equal(v.cash.since, 2500);
  assert.equal(v.cash.total, 57500);
  // yours: stock 0 + owed 10,500 + cash 57,500 - investors 100,000
  assert.equal(v.worth.yours, -32000);
  assert.deepEqual([v.sold.sales, v.sold.profit, v.sold.ourProfit], [23000, 4000, 4000]);
});

test("periods, watch numbers, and the sample adds up", () => {
  assert.deepEqual(C.period("last", "2026-01-15"), { key: "last", label: "Last month", from: "2025-12-01", to: "2025-12-31" });
  assert.equal(C.period("year", TODAY).from, "2026-01-01");
  assert.equal(C.period(undefined, TODAY).key, "all");
  assert.equal(C.nextCode([]), "W0001");
  assert.equal(C.nextCode(["W0009", "W0012", "X1"]), "W0013");
  assert.equal(C.nextCode(["W9999"]), "W10000");
  const s = sampleInventory(TODAY);
  const v = C.inventoryView(s, TODAY);
  assert.equal(v.worth.yours, Math.round((v.worth.have - v.investors.capital - v.investors.profitOwed) * 100) / 100);
  assert.equal(v.stock.count + v.items.filter(i => i.sold).length, s.items.length);
  const month = C.inventoryView(s, TODAY, "month");
  assert.ok(month.sold.count <= v.sold.count);
});

test("inventory password: hashed with a salt, checked in constant time, weak ones refused", () => {
  const h = P.hashPassword("watch-vault-2026");
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(h, P.hashPassword("watch-vault-2026"));
  assert.equal(P.checkPassword("watch-vault-2026", h), true);
  assert.equal(P.checkPassword("watch-vault-2027", h), false);
  assert.equal(P.checkPassword("x", null), false);
  assert.equal(P.checkPassword("x", "plain"), false);
  assert.match(P.passwordProblem("short"), /at least 8/);
  assert.match(P.passwordProblem("12345678"), /harder/);
  assert.match(P.passwordProblem("aaaaaaaaaa"), /harder/);
  assert.equal(P.passwordProblem("Sunday-Rolex-88"), "");
  assert.equal(P.tokenHash("abc").length, 64);
  assert.notEqual(P.newToken(), P.newToken());
});
