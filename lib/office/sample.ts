// Made-up records for preview mode (no Supabase): every name, number and handle here is fictional.
import { DEFAULT_CHART } from "./chart";
import { DEFAULT_SETTINGS, DIRECT, type Customer, type IntakeItem, type LedgerEntry, type OAuction, type OfficeData, type OLot, type PrivateData, type Seller } from "./types";
import { DEMO_WATCHES } from "./demo";

const day = (now: number, offset: number) => new Date(now + 4 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);

/**
 * `extras` adds what preview mode shows on top of the basic records (the tests use the basic ones):
 * an Instagram-only auction, a buyer with two lots in one tray who paid the consignor directly for one, and a demo auction.
 */
export function sampleOffice(now = Date.now(), extras = false): OfficeData {
  const past = day(now, -3);
  const next = day(now, 4);
  const auctions: OAuction[] = [
    { id: "a1", number: 1, sale_date: past, live_starts_at: `${past}T21:00:00+04:00`, status: "closed", pay_clock: null, office_notes: "", lot_target: 100 },
    { id: "a2", number: 2, sale_date: next, live_starts_at: `${next}T21:00:00+04:00`, status: "draft", pay_clock: null, office_notes: "", lot_target: 100 }
  ];
  const sellers: Seller[] = [
    { id: "sTS", code: "TS", name: "The Time Souk (own stock)", kind: "own", phone: "", instagram: "", email: "", id_checked: "", fee_pct: null, fee_fixed: null, bank: "", iban: "", notes: "" },
    { id: "sS1", code: "S001", name: "Sample Consignor One", kind: "consignment", phone: "+971500000201", instagram: "sample.consignor", email: "", id_checked: "Emirates ID", fee_pct: 7.5, fee_fixed: null, bank: "Sample Bank", iban: "AE00 0000 0000 0000 0000 001", notes: "" },
    { id: "sS2", code: "S002", name: "Sample Consignor Two", kind: "consignment", phone: "+971500000202", instagram: "", email: "", id_checked: "Passport", fee_pct: 10, fee_fixed: 50, bank: "", iban: "", notes: "" }
  ];
  const people: [string, string, string, string, Partial<Customer>][] = [
    ["B0001", "demo.collector", "Rashid Demo", "+971500000101", {}],
    ["B0002", "watchfan.sample", "Layla Example", "+971500000102", { usual_pay: "Card link (Ziina)", lang: "en" }],
    ["B0003", "test.horology", "Karim Placeholder", "+971500000103", { delivery: "Pickup" }],
    ["B0004", "fictional.buyer", "Noor Sample", "+96890000104", { country: "Oman" }],
    ["B0005", "preview.bidder", "Sami Mock", "+971500000105", { usual_pay: "Cash on delivery", lang: "ar" }],
    ["B0006", "made.up.handle", "Hana Testcase", "+971500000106", {}]
  ];
  const customers: Customer[] = people.map(([code, ig, name, phone, x]) => ({
    id: `c${code}`, code, instagram: ig, full_name: name, phone, email: "", address: "Sample Street 1", area: x.country ? "Muscat" : "Dubai", country: "", delivery: "",
    usual_pay: "", id_checked: true, flag: "OK", notes: "", lang: "", profile_id: null, ...x
  }));
  const watches: [string, string, string, string, number, number | null, string, string | null, number | null][] = [
    // brand, model, ref, seller, start, reserve, box & papers, winner, hammer
    ["Rolex", "Oyster Perpetual 36", "126000", "sS1", 12000, 15000, "Full set", "cB0001", 17500],
    ["Omega", "Seamaster Diver 300M", "210.30.42", "sTS", 9000, null, "Full set", "cB0002", 11000],
    ["Tudor", "Black Bay 58", "79030N", "sS2", 7000, 8500, "Watch + box", "cB0003", 9200],
    ["Cartier", "Tank Must", "WSTA0041", "sTS", 6000, null, "Full set", "cB0004", 7400],
    ["Seiko", "Prospex Alpinist", "SPB121", "sS1", 1200, 1500, "Watch only", "cB0005", 1650],
    ["Longines", "HydroConquest", "L3.781.4", "sS2", 2500, 3000, "Full set", "cB0001", 3100],
    ["TAG Heuer", "Carrera Chronograph", "CBN2A1B", "sS1", 9000, 12000, "Full set", null, null],
    ["Oris", "Aquis Date", "01 733 7766", "sTS", 3500, null, "Watch + papers", "cB0006", 3900]
  ];
  const lots: OLot[] = [];
  const mk = (a: OAuction, i: number, w: (typeof watches)[number], played: boolean): OLot => ({
    id: `l${a.number}-${i + 1}`, auction_id: a.id, lot_number: i + 1, brand: w[0], model: w[1], reference: w[2], year: "", condition: "Excellent", start_price: w[4],
    has_box: /box|Full/.test(w[6]), has_papers: /papers|Full/.test(w[6]), current_bid: null, ends_at: null, no_reserve: !w[5], reserve_met: false, made_pure: false,
    leader_id: null, leader_ig: null, reserve: w[5], cost: w[3] === "sTS" ? Math.round(w[4] * 0.8) : null, seller_fee: null, fee_fixed: null, seller_id: w[3], intake_item_id: null,
    serial: "", box_papers: w[6], intake_date: null, winner_customer_id: played ? w[7] : null, winner_text: played && w[7] ? customers.find(c => c.id === w[7])!.instagram! : "",
    hammer: played ? w[8] : null, underbidder: "", underbid: null, exception: null, delivery_status: "", dispatched_on: null, courier: "", seller_paid_on: null,
    payout_ref: "", payout_account: "", office_notes: "", tray: null, slip_printed_at: null
  });
  watches.forEach((w, i) => lots.push(mk(auctions[0], i, w, true)));
  watches.slice(0, 5).forEach((w, i) => lots.push(mk(auctions[1], i, w, false)));
  lots[1].delivery_status = "Delivered";
  lots[3].delivery_status = "Packed";
  const intake: IntakeItem[] = [
    { id: "i1", receipt_no: "CR-0001", item_id: "CR-0001-01", position: 1, received_on: past, seller_id: "sS1", brand: "IWC", model: "Pilot's Watch Mark XVIII", reference: "IW327001", serial: "", year: "2020", box_papers: "Full set", condition: "Very good", notes: "Light desk-diving marks on the clasp", reserve: 14000, start_price: 10000, fee_pct: null, fee_fixed: null, received_by: "Front desk", returned_on: null },
    { id: "i2", receipt_no: "CR-0001", item_id: "CR-0001-02", position: 2, received_on: past, seller_id: "sS1", brand: "Breitling", model: "Navitimer 41", reference: "AB0139", serial: "", year: "2021", box_papers: "Watch + papers", condition: "Excellent", notes: "", reserve: 18000, start_price: 14000, fee_pct: null, fee_fixed: null, received_by: "Front desk", returned_on: null }
  ];
  const at = (d: string) => `${d}T12:00:00+04:00`;
  const ledger: LedgerEntry[] = [
    { id: "p1", seq: 1, entry_date: past, kind: "Payment", customer_id: "cB0002", invoice_no: "TS001-B0002", method: "Bank transfer", amount: 11030, reference: "Sample transfer", received_by: "", notes: "", created_at: at(past) },
    { id: "p2", seq: 2, entry_date: past, kind: "Deposit", customer_id: "cB0001", invoice_no: "", method: "Cash", amount: 5000, reference: "", received_by: "", notes: "", created_at: at(past) },
    { id: "p3", seq: 3, entry_date: past, kind: "Payment", customer_id: "cB0003", invoice_no: "TS001-B0003", method: "Card link (Ziina)", amount: 9476, reference: "", received_by: "", notes: "", created_at: at(past) }
  ];
  if (extras) addExtras(now, auctions, lots, customers, sellers, ledger, mk, at);
  return {
    settings: { ...DEFAULT_SETTINGS, intl_fee: 150, bank_name: "Sample Bank", bank_account: "SAMPLE ACCOUNT NAME", bank_iban: "AE00 0000 0000 0000 0000 000" },
    auctions, lots, customers, sellers, intake,
    adjustments: [{ invoice_no: "TS001-B0004", delivery: "", pays_by: "", delivery_fee: 60, discount: null, extra: null, extra_label: "", note: "" }],
    ledger,
    sent: [{ id: 1, sent_at: at(past), ref: "TS001-B0002", name: "Layla Example", phone: "+971500000102", total: 11030, balance: 11030, file: "", kind: "Invoice", link: "" }],
    cards: [], messages: {}, now,
    private: extras ? samplePrivate(now) : { sales: [], items: [], payments: [] }
  };
}

/**
 * Two private sales (outside the auctions): our own Omega to a UAE buyer, paid in full and delivered; and a consignor's
 * Breitling from intake to a buyer in Oman, not paid yet.
 */
export function samplePrivate(now = Date.now()): PrivateData {
  const d1 = day(now, -6);
  const d2 = day(now, -1);
  const base = { delivery: "" as const, pays_by: "", delivery_fee: null, discount: null, extra: null, extra_label: "", card_scope: "" as const, note: "", courier: "" };
  const item = { serial: "", year: "", box_papers: "", description: "", cost: null, seller_net: null, fee_pct: null, seller_paid_on: null, payout_amount: null, payout_account: "", payout_ref: "", intake_item_id: null };
  return {
    sales: [
      { ...base, id: "ps1", no: "PS-0001", sale_date: d1, customer_id: "cB0002", due_on: null, status: "open", delivery_status: "Delivered", delivered_on: d1, created_at: `${d1}T15:00:00+04:00` },
      { ...base, id: "ps2", no: "PS-0002", sale_date: d2, customer_id: "cB0004", due_on: day(now, 2), status: "open", delivery_status: "", delivered_on: null, created_at: `${d2}T15:00:00+04:00` }
    ],
    items: [
      { ...item, id: "pi1", sale_id: "ps1", position: 1, seller_id: "sTS", brand: "Omega", model: "Speedmaster Professional", reference: "310.30.42.50.01.001", year: "2022", box_papers: "Full set", price: 21000, cost: 17500 },
      { ...item, id: "pi2", sale_id: "ps2", position: 1, seller_id: "sS1", intake_item_id: "i2", brand: "Breitling", model: "Navitimer 41", reference: "AB0139", year: "2021", box_papers: "Watch + papers", price: 16000 }
    ],
    payments: [
      { id: "pp1", seq: 1, sale_id: "ps1", entry_date: d1, kind: "Payment", method: "Bank transfer", amount: 21030, reference: "Sample transfer", received_by: "", notes: "", card_link_id: null, created_at: `${d1}T16:00:00+04:00` }
    ]
  };
}

type Watch = [string, string, string, string, number, number | null, string, string | null, number | null];

function addExtras(
  now: number, auctions: OAuction[], lots: OLot[], customers: Customer[], sellers: Seller[], ledger: LedgerEntry[],
  mk: (a: OAuction, i: number, w: Watch, played: boolean) => OLot, at: (d: string) => string
) {
  const a1 = auctions[0];
  // auction 2 runs on Instagram only
  auctions[1].instagram = true;
  // B0006 wins a second lot: both go in tray 1. They paid the consignor (S001) directly for it, and us for the rest.
  const extra = mk(a1, 8, ["Breitling", "Navitimer B01 43", "AB0121", "sS1", 3000, 3500, "Full set", "cB0006", 4000], true);
  lots.push(extra);
  for (const l of lots) if (l.auction_id === a1.id && l.winner_customer_id === "cB0006") l.tray = 1;
  ledger.push(
    { id: "p4", seq: 4, entry_date: a1.sale_date, kind: "Payment", customer_id: "cB0006", invoice_no: "TS001-B0006", method: DIRECT, amount: 4000, reference: "Transfer to the seller", received_by: "", notes: "", created_at: at(a1.sale_date), paid_to_seller_id: "sS1" },
    { id: "p5", seq: 5, entry_date: a1.sale_date, kind: "Payment", customer_id: "cB0006", invoice_no: "TS001-B0006", method: "Bank transfer", amount: 3930, reference: "Sample transfer", received_by: "", notes: "", created_at: at(a1.sale_date) }
  );
  // the demo (training) auction, with its own demo sellers and buyer
  const today = new Date(now + 4 * 3600e3).toISOString().slice(0, 10);
  const demo: OAuction = { id: "a999", number: 999, sale_date: today, live_starts_at: `${today}T20:00:00+04:00`, status: "draft", pay_clock: null, office_notes: "", lot_target: 10, demo: true };
  auctions.push(demo);
  sellers.push(
    { id: "sDC", code: "DEMO-C", name: "Demo consignor (training)", kind: "consignment", phone: "", instagram: "", email: "", id_checked: "", fee_pct: 7.5, fee_fixed: null, bank: "", iban: "", notes: "", demo: true },
    { id: "sDO", code: "DEMO-O", name: "Demo own stock (training)", kind: "own", phone: "", instagram: "", email: "", id_checked: "", fee_pct: null, fee_fixed: null, bank: "", iban: "", notes: "", demo: true }
  );
  customers.push({
    id: "cD0001", code: "D0001", instagram: "demo.buyer.one", full_name: "Demo Buyer One", phone: "", email: "", address: "", area: "Dubai", country: "", delivery: "",
    usual_pay: "", id_checked: false, flag: "OK", notes: "", lang: "", profile_id: null, demo: true
  });
  DEMO_WATCHES.slice(0, 4).forEach(([brand, model, ref, , bp, , start, reserve, seller, cost], i) => {
    const l = mk(demo, i, [brand, model, ref, seller === "DEMO-O" ? "sDO" : "sDC", start, reserve, bp, i === 0 ? "cD0001" : null, i === 0 ? 24000 : null], i === 0);
    l.cost = cost;
    lots.push(l);
  });
}

/** Made-up accounting entries for preview mode: opening balances, an expense, a Ziina payout, owners' drawings. */
export function sampleAccounting(now = Date.now()): import("./types").AcctData {
  const d = (offset: number) => new Date(now + 4 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
  const e = (id: string, entry_date: string, kind: import("./types").ManualKind, memo: string, payee: string, lines: [string, number, number][]) => ({
    id, entry_date, kind, memo, payee, reference: "", void: false, void_reason: "", created_at: `${entry_date}T10:00:00+04:00`,
    lines: lines.map(([account_code, debit, credit], i) => ({ id: Number(id.replace(/\D/g, "")) * 10 + i, account_code, debit, credit, memo: "" }))
  });
  return {
    accounts: DEFAULT_CHART,
    entries: [
      e("s1", d(-40), "opening", "Opening balances", "", [["1020", 60000, 0], ["1010", 3000, 0], ["1200", 45000, 0], ["3050", 0, 108000]]),
      e("s2", d(-5), "expense", "Instagram ads", "Meta", [["6100", 700, 0], ["1020", 0, 700]]),
      e("s3", d(-2), "transfer", "Ziina payout", "Ziina", [["1020", 9200, 0], ["6020", 276, 0], ["1030", 0, 9476]]),
      e("s4", d(-1), "expense", "Courier for auction 1", "Courier", [["6010", 150, 0], ["1010", 0, 150]])
    ],
    cleared: [],
    recons: []
  };
}
