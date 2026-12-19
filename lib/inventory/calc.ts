// Every figure on the Inventory page, worked out from the records. Pure: no database, no clock (today is passed in).
import type { CashLine, InvData, InvItem, InvMoney, InvPerson, MoneyKind } from "./types";

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100 || 0;
const sum = (xs: number[]) => r2(xs.reduce((a, b) => a + b, 0));
const dayMs = 864e5;
const days = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / dayMs));

export type ItemView = InvItem & {
  sold: boolean;
  /** Sold for less what it cost. */
  profit: number | null;
  investorName: string;
  /** The investor's money in this watch (0: all ours). */
  investorMoney: number;
  investorPct: number;
  /** The investor's share of the profit (sold watches). */
  investorShare: number;
  /** Profit less the investor's share. */
  ourProfit: number | null;
  /** Sold watches: their share of the profit not paid yet. */
  investorProfitDue: number;
  /** Sold watches: their money in it not given back for this watch (it may stay with you for the next watch). */
  investorMoneyNotBack: number;
  buyerName: string;
  /** Still to come from the buyer. */
  buyerOwes: number;
  /** Days from buying to selling (or to today). */
  days: number | null;
};

export type OwesRow = { person: InvPerson; fromSales: number; lent: number; repaid: number; balance: number; watches: string[] };

export type InvestorRow = {
  person: InvPerson;
  /** Money they gave you: put in, and new money for particular watches. */
  moneyIn: number;
  back: number;
  /** Their money still with you. */
  capital: number;
  /** Of that, in watches you still have. */
  inWatches: number;
  /** Their money with you that isn't in a watch now: to give back or put in the next one. */
  free: number;
  dividends: number;
  /** Their share of the profit on sold watches, not paid yet. */
  profitOwed: number;
  /** Everything that's theirs: their money still with you and profit not paid. */
  owed: number;
  watchesInStock: number;
  watchesSold: number;
};

export type PartnerRow = { person: InvPerson; putIn: number; tookOut: number };

export type PeriodKey = "all" | "year" | "month" | "last";
export type Period = { key: PeriodKey; label: string; from: string; to: string };

export function period(key: string | undefined, today: string): Period {
  const y = today.slice(0, 4);
  const m = today.slice(0, 7);
  if (key === "year") return { key: "year", label: `This year (${y})`, from: `${y}-01-01`, to: `${y}-12-31` };
  if (key === "month") return { key: "month", label: "This month", from: `${m}-01`, to: `${m}-31` };
  if (key === "last") {
    const d = new Date(`${m}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    const lm = d.toISOString().slice(0, 7);
    return { key: "last", label: "Last month", from: `${lm}-01`, to: `${lm}-31` };
  }
  return { key: "all", label: "All time", from: "0000-01-01", to: "9999-12-31" };
}

/** How each money entry moves your cash: + in, - out. */
export const CASH_SIGN: Record<MoneyKind, 1 | -1> = {
  investor_in: 1,
  partner_in: 1,
  repaid: 1,
  dividend: -1,
  investor_back: -1,
  partner_out: -1,
  lent: -1
};

export function views(d: InvData, today: string): ItemView[] {
  const who = new Map(d.people.map(p => [p.id, p]));
  return d.items.map(it => {
    const sold = it.sold_price != null;
    const inv = it.investor_id ? who.get(it.investor_id) : undefined;
    const investorMoney = it.investor_id ? r2(it.investor_amount ?? it.cost) : 0;
    const investorPct = it.investor_id ? Number(it.investor_pct ?? 0) : 0;
    const profit = sold ? r2(Number(it.sold_price) - it.cost) : null;
    const investorShare = sold && it.investor_id ? r2(((profit || 0) * investorPct) / 100) : 0;
    const linked = d.money.filter(m => m.item_id === it.id && m.person_id === it.investor_id);
    const backPaid = sum(linked.filter(m => m.kind === "investor_back").map(m => m.amount));
    const profitPaid = sum(linked.filter(m => m.kind === "dividend").map(m => m.amount));
    const investorProfitDue = sold && it.investor_id ? r2(investorShare - profitPaid) : 0;
    const paidNow = sold ? (it.paid_now ?? Number(it.sold_price)) : 0;
    return {
      ...it,
      sold,
      profit,
      investorName: inv?.name || "",
      investorMoney,
      investorPct,
      investorShare,
      ourProfit: profit == null ? null : r2(profit - investorShare),
      investorProfitDue,
      investorMoneyNotBack: sold && it.investor_id ? Math.max(0, r2(investorMoney - backPaid)) : 0,
      buyerName: it.sold_to_id ? who.get(it.sold_to_id)?.name || "" : "",
      buyerOwes: sold ? r2(Number(it.sold_price) - paidNow) : 0,
      days: it.bought_on ? days(it.bought_on, sold && it.sold_on ? it.sold_on : today) : null
    };
  });
}

export function owes(d: InvData, items: ItemView[]): OwesRow[] {
  const rows = new Map<string, OwesRow>();
  const row = (id: string) => {
    let r = rows.get(id);
    if (!r) {
      const person = d.people.find(p => p.id === id);
      if (!person) return null;
      r = { person, fromSales: 0, lent: 0, repaid: 0, balance: 0, watches: [] };
      rows.set(id, r);
    }
    return r;
  };
  for (const it of items) {
    if (!it.sold || !it.sold_to_id || !it.buyerOwes) continue;
    const r = row(it.sold_to_id);
    if (!r) continue;
    r.fromSales = r2(r.fromSales + it.buyerOwes);
    r.watches.push(it.code);
  }
  for (const m of d.money) {
    if (m.kind !== "lent" && m.kind !== "repaid") continue;
    const r = row(m.person_id);
    if (!r) continue;
    if (m.kind === "lent") r.lent = r2(r.lent + m.amount);
    else r.repaid = r2(r.repaid + m.amount);
  }
  return [...rows.values()]
    .map(r => ({ ...r, balance: r2(r.fromSales + r.lent - r.repaid) }))
    .filter(r => r.balance !== 0)
    .sort((a, b) => b.balance - a.balance);
}

export function investors(d: InvData, items: ItemView[]): InvestorRow[] {
  const ids = new Set([...d.people.filter(p => p.kind === "investor").map(p => p.id), ...items.filter(i => i.investor_id).map(i => i.investor_id as string)]);
  const out: InvestorRow[] = [];
  for (const id of ids) {
    const person = d.people.find(p => p.id === id);
    if (!person) continue;
    const mine = (k: MoneyKind) => sum(d.money.filter(m => m.person_id === id && m.kind === k).map(m => m.amount));
    const theirs = items.filter(i => i.investor_id === id);
    const newMoney = sum(theirs.filter(i => i.investor_new).map(i => i.investorMoney));
    const moneyIn = r2(mine("investor_in") + newMoney);
    const back = mine("investor_back");
    const capital = r2(moneyIn - back);
    const sold = theirs.filter(i => i.sold);
    const linkedDividends = sum(d.money.filter(m => m.person_id === id && m.kind === "dividend" && m.item_id && sold.some(i => i.id === m.item_id)).map(m => m.amount));
    const profitOwed = r2(sum(sold.map(i => i.investorShare)) - linkedDividends);
    out.push({
      person,
      moneyIn,
      back,
      capital,
      inWatches: sum(theirs.filter(i => !i.sold).map(i => i.investorMoney)),
      free: r2(capital - sum(theirs.filter(i => !i.sold).map(i => i.investorMoney))),
      dividends: mine("dividend"),
      profitOwed,
      owed: r2(capital + profitOwed),
      watchesInStock: theirs.filter(i => !i.sold).length,
      watchesSold: sold.length
    });
  }
  return out.sort((a, b) => b.owed - a.owed || a.person.name.localeCompare(b.person.name));
}

export function partners(d: InvData): PartnerRow[] {
  const ids = new Set([...d.people.filter(p => p.kind === "partner").map(p => p.id), ...d.money.filter(m => m.kind === "partner_in" || m.kind === "partner_out").map(m => m.person_id)]);
  return [...ids]
    .map(id => d.people.find(p => p.id === id))
    .filter((p): p is InvPerson => !!p)
    .map(person => ({
      person,
      putIn: sum(d.money.filter(m => m.person_id === person.id && m.kind === "partner_in").map(m => m.amount)),
      tookOut: sum(d.money.filter(m => m.person_id === person.id && m.kind === "partner_out").map(m => m.amount))
    }))
    .sort((a, b) => a.person.name.localeCompare(b.person.name));
}

/** Cash in and out from the records dated after a day: what's changed since cash was last typed (expenses aren't here). */
export function cashSince(d: InvData, after: string): number {
  let c = 0;
  for (const m of d.money) if (m.on_date > after) c += CASH_SIGN[m.kind] * m.amount;
  for (const it of d.items) {
    if (it.bought_on && it.bought_on > after) {
      c -= it.cost;
      if (it.investor_id && it.investor_new) c += it.investor_amount ?? it.cost;
    }
    if (it.sold_price != null && it.sold_on && it.sold_on > after) c += it.paid_now ?? Number(it.sold_price);
  }
  return r2(c);
}

export type InvView = ReturnType<typeof inventoryView>;

export function inventoryView(d: InvData, today: string, periodKey?: string) {
  const items = views(d, today);
  const per = period(periodKey, today);
  const stock = items.filter(i => !i.sold).sort((a, b) => (a.bought_on || "").localeCompare(b.bought_on || "") || a.code.localeCompare(b.code));
  const soldAll = items.filter(i => i.sold).sort((a, b) => (b.sold_on || "").localeCompare(a.sold_on || "") || b.code.localeCompare(a.code));
  const sold = soldAll.filter(i => (i.sold_on || "") >= per.from && (i.sold_on || "") <= per.to);
  const owe = owes(d, items);
  const inv = investors(d, items);
  const par = partners(d);

  const typedCash = sum(d.cash.map(c => Number(c.amount) || 0));
  const since = d.cash_on ? cashSince(d, d.cash_on) : 0;
  const cash = d.cash_on ? r2(typedCash + since) : null;

  const stockCost = sum(stock.map(i => i.cost));
  const owedToYou = sum(owe.map(o => o.balance));
  const investorsOwed = sum(inv.map(i => i.owed));
  const have = r2(stockCost + owedToYou + (cash ?? 0));

  return {
    today,
    period: per,
    items,
    stock: {
      list: stock,
      count: stock.length,
      cost: stockCost,
      investorMoney: sum(stock.map(i => i.investorMoney)),
      ourMoney: r2(stockCost - sum(stock.map(i => i.investorMoney))),
      asking: sum(stock.map(i => i.asking || 0)),
      oldestDays: stock.reduce((m, i) => Math.max(m, i.days || 0), 0)
    },
    sold: {
      list: sold,
      count: sold.length,
      sales: sum(sold.map(i => Number(i.sold_price))),
      cost: sum(sold.map(i => i.cost)),
      profit: sum(sold.map(i => i.profit || 0)),
      investorShare: sum(sold.map(i => i.investorShare)),
      ourProfit: sum(sold.map(i => i.ourProfit || 0))
    },
    owes: { list: owe, total: owedToYou, count: owe.filter(o => o.balance > 0).length },
    investors: {
      list: inv,
      moneyIn: sum(inv.map(i => i.moneyIn)),
      capital: sum(inv.map(i => i.capital)),
      dividends: sum(inv.map(i => i.dividends)),
      profitOwed: sum(inv.map(i => i.profitOwed)),
      owed: investorsOwed,
      /** Sold watches whose investor's profit share isn't paid yet. */
      toPay: items.filter(i => i.sold && i.investor_id && i.investorProfitDue > 0)
    },
    partners: { list: par, putIn: sum(par.map(p => p.putIn)), tookOut: sum(par.map(p => p.tookOut)) },
    cash: { lines: d.cash as CashLine[], typed: typedCash, on: d.cash_on, since, total: cash },
    worth: { stock: stockCost, owedToYou, cash, have, investorsOwed, yours: r2(have - investorsOwed) }
  };
}

/** Next watch code: W0001, W0002… */
export function nextCode(codes: string[]): string {
  const n = codes.reduce((m, c) => Math.max(m, Number((/^W(\d+)$/.exec(c) || [])[1] || 0)), 0) + 1;
  return `W${String(n).padStart(Math.max(4, String(n).length), "0")}`;
}

/** Text for one money entry in the history. */
export function moneyText(m: InvMoney, people: InvPerson[], items: InvItem[]): { who: string; watch: string } {
  return { who: people.find(p => p.id === m.person_id)?.name || "?", watch: m.item_id ? items.find(i => i.id === m.item_id)?.code || "" : "" };
}
