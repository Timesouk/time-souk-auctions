// Made-up inventory for preview mode (no Supabase) and tests. Not real people or deals.
import type { InvData } from "./types";

export function sampleInventory(today: string): InvData {
  const d = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
  const people = [
    { id: "p1", name: "Partner A", kind: "partner" as const, phone: "", share_pct: null, notes: "" },
    { id: "p2", name: "Partner B", kind: "partner" as const, phone: "", share_pct: null, notes: "" },
    { id: "i1", name: "Investor One", kind: "investor" as const, phone: "", share_pct: 50, notes: "Funds particular watches, 50% of the profit" },
    { id: "i2", name: "Investor Two", kind: "investor" as const, phone: "", share_pct: null, notes: "Money in the pool, dividend each quarter" },
    { id: "o1", name: "Buyer Karim", kind: "other" as const, phone: "", share_pct: null, notes: "" },
    { id: "o2", name: "Friend Sami", kind: "other" as const, phone: "", share_pct: null, notes: "" }
  ];
  const item = (o: Partial<InvData["items"][number]> & { id: string; code: string; watch: string; cost: number }) => ({
    details: "",
    bought_on: d(30),
    bought_from: "",
    asking: null,
    investor_id: null,
    investor_amount: null,
    investor_pct: null,
    investor_new: true,
    sold_on: null,
    sold_price: null,
    sold_to_id: null,
    paid_now: null,
    notes: "",
    ...o
  });
  const items = [
    item({ id: "w1", code: "W0001", watch: "Rolex Submariner 126610LN", details: "2022, box and papers", cost: 48000, bought_on: d(64), asking: 55000 }),
    item({ id: "w2", code: "W0002", watch: "Omega Speedmaster 310.30.42", details: "2021, full set", cost: 21500, bought_on: d(41), asking: 25000, investor_id: "i1", investor_amount: 21500, investor_pct: 50 }),
    item({ id: "w3", code: "W0003", watch: "Tudor Black Bay 58 79030N", cost: 11800, bought_on: d(12), asking: 13900 }),
    item({ id: "w4", code: "W0004", watch: "Rolex Datejust 41 126334", details: "Wimbledon dial", cost: 52000, bought_on: d(90), sold_on: d(20), sold_price: 58500, investor_id: "i1", investor_amount: 52000, investor_pct: 50 }),
    item({ id: "w5", code: "W0005", watch: "Breitling Navitimer B01 43", cost: 19000, bought_on: d(75), sold_on: d(8), sold_price: 23000, sold_to_id: "o1", paid_now: 15000 }),
    item({ id: "w6", code: "W0006", watch: "Cartier Santos Medium", cost: 24000, bought_on: d(55), sold_on: d(3), sold_price: 27200 }),
    item({ id: "w7", code: "W0007", watch: "Zenith Chronomaster Sport", cost: 33500, bought_on: d(5), asking: 38000, investor_id: "i1", investor_amount: 20000, investor_pct: 40, investor_new: false })
  ];
  const m = (id: string, on_date: string, kind: InvData["money"][number]["kind"], person_id: string, amount: number, note = "", item_id: string | null = null) => ({ id, on_date, kind, person_id, item_id, amount, note });
  const money = [
    m("m1", d(120), "partner_in", "p1", 150000, "Starting money"),
    m("m2", d(120), "partner_in", "p2", 150000, "Starting money"),
    m("m3", d(100), "investor_in", "i2", 100000, "Pooled, 3% a quarter"),
    m("m4", d(40), "dividend", "i2", 3000, "Quarterly dividend"),
    m("m5", d(30), "partner_out", "p1", 12000),
    m("m6", d(25), "partner_out", "p2", 8000),
    m("m7", d(18), "lent", "o2", 5000, "Short loan"),
    m("m8", d(6), "repaid", "o2", 2000),
    m("m9", d(15), "investor_back", "i1", 32000, "Part of their money from W0004", "w4")
  ];
  return {
    people,
    items,
    money,
    cash: [
      { name: "Bank", amount: 128400 },
      { name: "Cash in the safe", amount: 22600 }
    ],
    cash_on: d(10)
  };
}
