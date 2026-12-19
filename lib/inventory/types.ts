// The owner's private inventory: watches, investors, partners, people who owe him, and the money between them.

export type PersonKind = "partner" | "investor" | "other";

export type InvPerson = {
  id: string;
  name: string;
  kind: PersonKind;
  phone: string;
  /** Investors: their usual share of the profit on watches they fund (%). */
  share_pct: number | null;
  notes: string;
};

export type InvItem = {
  id: string;
  code: string;
  watch: string;
  details: string;
  bought_on: string | null;
  bought_from: string;
  cost: number;
  asking: number | null;
  /** Empty: bought with the business's own money. */
  investor_id: string | null;
  /** How much of the cost is the investor's money (empty = all of it). */
  investor_amount: number | null;
  /** The investor's share of the profit when it sells (%). */
  investor_pct: number | null;
  /** The investor handed over new money for this watch (false: their money already with you, rolled over). */
  investor_new: boolean;
  sold_on: string | null;
  sold_price: number | null;
  sold_to_id: string | null;
  /** Received when it sold (empty = all of it). The buyer owes the rest. */
  paid_now: number | null;
  notes: string;
};

export type MoneyKind = "investor_in" | "dividend" | "investor_back" | "partner_in" | "partner_out" | "lent" | "repaid";

export type InvMoney = {
  id: string;
  on_date: string;
  kind: MoneyKind;
  person_id: string;
  item_id: string | null;
  amount: number;
  note: string;
};

export type CashLine = { name: string; amount: number };

export type InvData = {
  people: InvPerson[];
  items: InvItem[];
  money: InvMoney[];
  cash: CashLine[];
  cash_on: string | null;
};

/** What each kind of money entry means, who it's with, and how it reads in the history. */
export const MONEY_KINDS: { kind: MoneyKind; label: string; who: PersonKind | "any"; help: string }[] = [
  { kind: "investor_in", label: "Investor put money in", who: "investor", help: "Money an investor gave you for the business (not for one particular watch)." },
  { kind: "dividend", label: "Dividend paid to an investor", who: "investor", help: "Profit you paid an investor. Their money stays invested." },
  { kind: "investor_back", label: "Investor's money given back", who: "investor", help: "You returned some or all of the money an investor put in." },
  { kind: "partner_in", label: "Partner put money in", who: "partner", help: "A partner's own money put into the business." },
  { kind: "partner_out", label: "Partner took money out", who: "partner", help: "Money a partner took out of the business for themselves." },
  { kind: "lent", label: "Someone owes me", who: "any", help: "You lent someone money or paid something for them. Watches sold on credit are counted by themselves, from the sale." },
  { kind: "repaid", label: "Someone paid me back", who: "any", help: "Money received from someone who owed you, for a loan or a watch." }
];

export const kindLabel = (k: MoneyKind) => MONEY_KINDS.find(m => m.kind === k)?.label || k;

export const PERSON_KINDS: { kind: PersonKind; label: string }[] = [
  { kind: "partner", label: "Partner" },
  { kind: "investor", label: "Investor" },
  { kind: "other", label: "Other" }
];
