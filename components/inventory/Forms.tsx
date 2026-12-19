"use client";
// The Inventory page's forms: a watch bought, a watch sold, money in or out, paying an investor, cash and bank,
// a person, and the inventory password.
import { useMemo, useState } from "react";
import { Msg, useAction } from "@/components/admin/ui";
import {
  addMoney,
  changeInventoryPassword,
  deletePerson,
  deleteWatch,
  payInvestor,
  saveCash,
  savePerson,
  saveWatch,
  sellWatch,
  unsellWatch
} from "@/app/(admin)/admin/inventory/actions";
import { MONEY_KINDS, PERSON_KINDS, type CashLine, type InvPerson, type MoneyKind, type PersonKind } from "@/lib/inventory/types";
import type { ItemView } from "@/lib/inventory/calc";

export const today = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
export const num = (v: string | number | null | undefined) => {
  const t = String(v ?? "").replace(/[^\d.-]/g, "");
  return t ? Number(t) || 0 : 0;
};
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100 || 0;
export const aed = (n: number | null | undefined) => `AED ${r2(Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const plain = (n: number | null | undefined) => (n == null ? "" : String(n));

type Done = () => void;

function Head({ title, onClose, children }: { title: string; onClose: Done; children?: React.ReactNode }) {
  return (
    <div className="ivt-form-head">
      <div>
        <h2 className="h-sec">{title}</h2>
        {children ? <p className="fine">{children}</p> : null}
      </div>
      <button type="button" className="btn sm" onClick={onClose}>Close</button>
    </div>
  );
}

function Money({ label, value, onChange, hint, required, autoFocus }: { label: string; value: string; onChange: (v: string) => void; hint?: string; required?: boolean; autoFocus?: boolean }) {
  return (
    <label className="field">
      {label}
      <span className="ivt-aed">
        <span aria-hidden="true">AED</span>
        <input inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} placeholder="0" required={required} autoFocus={autoFocus} />
      </span>
      {hint ? <small className="fine">{hint}</small> : null}
    </label>
  );
}

// ───────────────────────────── a watch bought (or edited) ─────────────────────────────

export function WatchForm({ item, people, onClose }: { item: ItemView | null; people: InvPerson[]; onClose: Done }) {
  const investors = people.filter(p => p.kind === "investor");
  const [v, setV] = useState(() => ({
    watch: item?.watch || "",
    details: item?.details || "",
    bought_on: item?.bought_on || today(),
    bought_from: item?.bought_from || "",
    cost: plain(item?.cost),
    asking: plain(item?.asking),
    whose: (item?.investor_id ? "investor" : "ours") as "ours" | "investor",
    investor: item?.investorName || "",
    investor_amount: plain(item?.investor_amount),
    investor_pct: plain(item?.investor_pct),
    investor_new: item ? item.investor_new : true,
    notes: item?.notes || ""
  }));
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const { pending, msg, run } = useAction();
  const known = investors.find(p => p.name.toLowerCase() === v.investor.trim().toLowerCase());
  const cost = num(v.cost);
  const theirs = v.investor_amount ? num(v.investor_amount) : cost;
  const share = v.investor_pct ? num(v.investor_pct) : known?.share_pct ?? null;
  const save = () =>
    run(
      () => saveWatch({ id: item?.id || "", ...v }),
      r => {
        if (r.ok && !item) setV({ ...v, watch: "", details: "", cost: "", asking: "", investor_amount: "", notes: "", bought_from: "" });
        if (r.ok && item) onClose();
      }
    );
  return (
    <form className="stack ivt-form" style={{ gap: 12 }} onSubmit={e => { e.preventDefault(); save(); }}>
      <Head title={item ? `Edit ${item.code}` : "Watch bought"} onClose={onClose}>
        {item ? "Change anything and save." : "Only the watch and what it cost are needed. It gets the next number (W0001…)."}
      </Head>
      <div className="form-grid">
        <label className="field ivt-wide">Watch<input value={v.watch} onChange={set("watch")} placeholder="Rolex Submariner 126610LN" required autoFocus={!item} /></label>
        <Money label="What it cost" value={v.cost} onChange={x => setV({ ...v, cost: x })} required />
        <label className="field">Bought on<input type="date" value={v.bought_on} onChange={set("bought_on")} /></label>
        <label className="field"><span>Bought from <small className="fine">(optional)</small></span><input value={v.bought_from} onChange={set("bought_from")} /></label>
        <Money label="Asking price (optional)" value={v.asking} onChange={x => setV({ ...v, asking: x })} />
        <label className="field ivt-wide"><span>Details <small className="fine">(optional: year, box and papers, serial)</small></span><input value={v.details} onChange={set("details")} /></label>
      </div>
      <fieldset className="ivt-whose">
        <legend>Whose money bought it?</legend>
        <div className="seg" role="group" aria-label="Whose money bought it?">
          <button type="button" aria-pressed={v.whose === "ours"} onClick={() => setV({ ...v, whose: "ours" })}>Ours</button>
          <button type="button" aria-pressed={v.whose === "investor"} onClick={() => setV({ ...v, whose: "investor" })}>An investor&apos;s</button>
        </div>
        {v.whose === "investor" ? (
          <div className="form-grid">
            <label className="field">Investor<input list="ivt-investors" value={v.investor} onChange={set("investor")} placeholder="Name" required />
              {v.investor.trim() && !known ? <small className="fine">New investor: they&apos;ll be added.</small> : null}
            </label>
            <Money label="Their money in it" value={v.investor_amount} onChange={x => setV({ ...v, investor_amount: x })} hint={`Empty = all of it${cost ? ` (${aed(cost)})` : ""}`} />
            <label className="field">Their share of the profit
              <span className="ivt-aed"><input inputMode="decimal" value={v.investor_pct} onChange={set("investor_pct")} placeholder={known?.share_pct != null ? String(known.share_pct) : "50"} /><span aria-hidden="true">%</span></span>
              {share != null && cost && theirs ? <small className="fine">Their money: {aed(theirs)} of {aed(cost)}</small> : null}
            </label>
            <label className="check ivt-wide">
              <input type="checkbox" checked={!v.investor_new} onChange={e => setV({ ...v, investor_new: !e.target.checked })} />
              Their money was already with me (rolled over from an earlier watch), not new money from them
            </label>
          </div>
        ) : null}
      </fieldset>
      <label className="field"><span>Notes <small className="fine">(optional)</small></span><textarea value={v.notes} onChange={set("notes")} rows={2} /></label>
      <div className="row">
        <button className="btn pri" disabled={pending}>{pending ? "Saving…" : item ? "Save" : "Add to stock"}</button>
        {item ? <DeleteWatch id={item.id} onDone={onClose} /> : null}
      </div>
      <Msg r={msg} />
    </form>
  );
}

function DeleteWatch({ id, onDone }: { id: string; onDone: Done }) {
  const [armed, setArmed] = useState(false);
  const { pending, msg, run } = useAction();
  return (
    <>
      <button type="button" className={`btn${armed ? " danger" : ""}`} disabled={pending} onClick={() => (armed ? run(() => deleteWatch(id), r => r.ok && onDone()) : setArmed(true))}>
        {armed ? "Tap again to delete it" : "Delete watch"}
      </button>
      {msg && !msg.ok ? <Msg r={msg} /> : null}
    </>
  );
}

// ───────────────────────────── a watch sold ─────────────────────────────

export function SellForm({ stock, item, onClose }: { stock: ItemView[]; item: ItemView | null; onClose: Done }) {
  const [id, setId] = useState(item?.id || "");
  const [v, setV] = useState(() => ({
    sold_on: item?.sold_on || today(),
    sold_price: plain(item?.sold_price),
    paid_now: item?.sold && item.paid_now != null ? String(item.paid_now) : "",
    buyer: item?.buyerName || ""
  }));
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const { pending, msg, run } = useAction();
  const list = item?.sold ? [item, ...stock] : stock;
  const w = list.find(i => i.id === id);
  const price = num(v.sold_price);
  const paid = v.paid_now === "" ? price : num(v.paid_now);
  const profit = w && price ? r2(price - w.cost) : null;
  const share = w && profit != null && w.investor_id ? r2((profit * w.investorPct) / 100) : 0;
  const save = () => run(() => sellWatch({ id, ...v }), r => r.ok && onClose());
  return (
    <form className="stack ivt-form" style={{ gap: 12 }} onSubmit={e => { e.preventDefault(); save(); }}>
      <Head title={item?.sold ? `Sale of ${item.code}` : item ? `${item.code} sold` : "Watch sold"} onClose={onClose}>
        If they haven&apos;t paid it all yet, type what you received: the rest shows under <b>Owed to you</b>.
      </Head>
      <div className="form-grid">
        <label className="field ivt-wide">Watch
          <select value={id} onChange={e => setId(e.target.value)} required disabled={!!item}>
            <option value="">Choose a watch in stock…</option>
            {list.map(i => <option key={i.id} value={i.id}>{i.code} · {i.watch} · cost {aed(i.cost)}</option>)}
          </select>
        </label>
        <Money label="Sold for" value={v.sold_price} onChange={x => setV({ ...v, sold_price: x })} required autoFocus={!!item} />
        <label className="field">Sold on<input type="date" value={v.sold_on} onChange={set("sold_on")} /></label>
        <Money label="Received so far" value={v.paid_now} onChange={x => setV({ ...v, paid_now: x })} hint="Empty = paid in full" />
        <label className="field"><span>Sold to {paid < price ? "" : <small className="fine">(optional)</small>}</span><input list="ivt-everyone" value={v.buyer} onChange={set("buyer")} required={paid < price} placeholder="Name" /></label>
      </div>
      {w && price ? (
        <p className="ivt-calc">
          Profit <b className={profit! < 0 ? "warn-ink" : ""}>{aed(profit)}</b>
          {w.investor_id ? <> · {w.investorName}&apos;s {w.investorPct}% <b>{aed(share)}</b> · yours <b>{aed(r2(profit! - share))}</b></> : null}
          {paid < price ? <> · still to come <b>{aed(r2(price - paid))}</b></> : null}
        </p>
      ) : null}
      <div className="row">
        <button className="btn pri" disabled={pending || !id}>{pending ? "Saving…" : "Save sale"}</button>
        {item?.sold ? <UndoSale id={item.id} onDone={onClose} /> : null}
      </div>
      <Msg r={msg} />
    </form>
  );
}

function UndoSale({ id, onDone }: { id: string; onDone: Done }) {
  const [armed, setArmed] = useState(false);
  const { pending, msg, run } = useAction();
  return (
    <>
      <button type="button" className={`btn${armed ? " danger" : ""}`} disabled={pending} onClick={() => (armed ? run(() => unsellWatch(id), r => r.ok && onDone()) : setArmed(true))}>
        {armed ? "Tap again: put it back in stock" : "Not sold: back in stock"}
      </button>
      {msg && !msg.ok ? <Msg r={msg} /> : null}
    </>
  );
}

// ───────────────────────────── money in or out ─────────────────────────────

export function MoneyForm({ start, person, amount, onClose }: { start: MoneyKind; person?: string; amount?: number; onClose: Done }) {
  const [kind, setKind] = useState<MoneyKind>(start);
  const [v, setV] = useState({ person: person || "", amount: amount ? String(amount) : "", on_date: today(), note: "" });
  const { pending, msg, run } = useAction();
  const k = MONEY_KINDS.find(m => m.kind === kind)!;
  const list = k.who === "investor" ? "ivt-investors" : k.who === "partner" ? "ivt-partners" : "ivt-everyone";
  const save = () => run(() => addMoney({ kind, ...v }), r => r.ok && setV({ ...v, amount: "", note: "" }));
  return (
    <form className="stack ivt-form" style={{ gap: 12 }} onSubmit={e => { e.preventDefault(); save(); }}>
      <Head title="Money in / out" onClose={onClose} />
      <div className="chips ivt-kinds" role="group" aria-label="What happened">
        {MONEY_KINDS.map(m => (
          <button key={m.kind} type="button" className="chip" aria-pressed={kind === m.kind} onClick={() => setKind(m.kind)}>{m.label}</button>
        ))}
      </div>
      <p className="fine">{k.help}</p>
      <div className="form-grid">
        <label className="field">{k.who === "investor" ? "Investor" : k.who === "partner" ? "Partner" : "Who"}<input list={list} value={v.person} onChange={e => setV({ ...v, person: e.target.value })} placeholder="Name" required autoFocus={!person} /></label>
        <Money label="Amount" value={v.amount} onChange={x => setV({ ...v, amount: x })} required autoFocus={!!person} />
        <label className="field">Date<input type="date" value={v.on_date} onChange={e => setV({ ...v, on_date: e.target.value })} /></label>
        <label className="field"><span>Note <small className="fine">(optional)</small></span><input value={v.note} onChange={e => setV({ ...v, note: e.target.value })} /></label>
      </div>
      <div className="row"><button className="btn pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

// ───────────────────────────── a sold watch's investor ─────────────────────────────

export function PayInvestorForm({ item, onClose }: { item: ItemView; onClose: Done }) {
  const [v, setV] = useState({
    on_date: today(),
    profit: item.investorProfitDue > 0 ? String(item.investorProfitDue) : "",
    profit_mode: "pay" as "pay" | "keep",
    give_back: item.investorMoneyNotBack > 0 ? String(item.investorMoneyNotBack) : "",
    back: item.investorMoneyNotBack > 0
  });
  const { pending, msg, run } = useAction();
  const save = () => run(() => payInvestor({ item_id: item.id, on_date: v.on_date, profit: v.profit, profit_mode: v.profit_mode, give_back: v.back ? v.give_back : "" }), r => r.ok && onClose());
  return (
    <form className="stack ivt-form" style={{ gap: 12 }} onSubmit={e => { e.preventDefault(); save(); }}>
      <Head title={`${item.investorName}: ${item.code}`} onClose={onClose}>
        {item.watch} sold for {aed(item.sold_price)}, profit {aed(item.profit)}. Their {item.investorPct}% is {aed(item.investorShare)}; their money in it was {aed(item.investorMoney)}.
      </Head>
      <div className="form-grid">
        <Money label="Their profit" value={v.profit} onChange={x => setV({ ...v, profit: x })} />
        <label className="field ivt-wide">Their profit is
          <span className="seg" role="group" aria-label="Profit">
            <button type="button" aria-pressed={v.profit_mode === "pay"} onClick={() => setV({ ...v, profit_mode: "pay" })}>Paid to them</button>
            <button type="button" aria-pressed={v.profit_mode === "keep"} onClick={() => setV({ ...v, profit_mode: "keep" })}>Kept as their money</button>
          </span>
        </label>
        <label className="check ivt-wide"><input type="checkbox" checked={v.back} onChange={e => setV({ ...v, back: e.target.checked })} /> Also give them back their money from this watch</label>
        {v.back ? <Money label="Money given back" value={v.give_back} onChange={x => setV({ ...v, give_back: x })} /> : <p className="fine ivt-wide">Their money stays with you for the next watch: it shows as <b>Free</b> on their line under Investors.</p>}
        <label className="field">Date<input type="date" value={v.on_date} onChange={e => setV({ ...v, on_date: e.target.value })} /></label>
      </div>
      <div className="row"><button className="btn pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

// ───────────────────────────── cash and bank ─────────────────────────────

export function CashForm({ lines, onClose }: { lines: CashLine[]; onClose: Done }) {
  const [rows, setRows] = useState(() => (lines.length ? lines : [{ name: "Bank", amount: 0 }, { name: "Cash", amount: 0 }]).map(l => ({ name: l.name, amount: l.amount ? String(l.amount) : "" })));
  const [on, setOn] = useState(today());
  const { pending, msg, run } = useAction();
  const total = rows.reduce((a, r) => a + num(r.amount), 0);
  const save = () => run(() => saveCash(rows.map(r => ({ name: r.name, amount: num(r.amount) })), on), r => r.ok && onClose());
  return (
    <form className="stack ivt-form" style={{ gap: 12 }} onSubmit={e => { e.preventDefault(); save(); }}>
      <Head title="Cash & bank" onClose={onClose}>
        What you have today in each bank account and in cash. Until you update it, money in and out typed here is added or taken off by itself (expenses aren&apos;t, so update it now and then).
      </Head>
      <div className="stack" style={{ gap: 8 }}>
        {rows.map((r, i) => (
          <div key={i} className="ivt-cash-row">
            <input aria-label="Account" value={r.name} onChange={e => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Bank, Cash in the safe…" />
            <span className="ivt-aed"><span aria-hidden="true">AED</span><input aria-label="Amount" inputMode="decimal" value={r.amount} onChange={e => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} placeholder="0" /></span>
            <button type="button" className="btn sm" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove this line">✕</button>
          </div>
        ))}
        <div className="row">
          {rows.length < 12 ? <button type="button" className="btn sm" onClick={() => setRows([...rows, { name: "", amount: "" }])}>+ Another account</button> : null}
          <span className="fine">Total <b>{aed(total)}</b></span>
        </div>
      </div>
      <label className="field" style={{ maxWidth: 220 }}>As of<input type="date" value={on} onChange={e => setOn(e.target.value)} /></label>
      <div className="row"><button className="btn pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

// ───────────────────────────── a person ─────────────────────────────

export function PersonForm({ person, onClose }: { person: InvPerson | null; onClose: Done }) {
  const [v, setV] = useState({
    name: person?.name || "",
    kind: (person?.kind || "investor") as PersonKind,
    phone: person?.phone || "",
    share_pct: plain(person?.share_pct),
    notes: person?.notes || ""
  });
  const { pending, msg, run } = useAction();
  const [armed, setArmed] = useState(false);
  return (
    <form className="stack ivt-form" style={{ gap: 12 }} onSubmit={e => { e.preventDefault(); run(() => savePerson({ id: person?.id || "", ...v }), r => r.ok && onClose()); }}>
      <Head title={person ? `Edit ${person.name}` : "Add a person"} onClose={onClose} />
      <div className="form-grid">
        <label className="field">Name<input value={v.name} onChange={e => setV({ ...v, name: e.target.value })} required autoFocus /></label>
        <label className="field">Type
          <select value={v.kind} onChange={e => setV({ ...v, kind: e.target.value as PersonKind })}>
            {PERSON_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Phone <small className="fine">(optional)</small></span><input value={v.phone} onChange={e => setV({ ...v, phone: e.target.value })} /></label>
        {v.kind === "investor" ? (
          <label className="field"><span>Usual profit share <small className="fine">(optional)</small></span>
            <span className="ivt-aed"><input inputMode="decimal" value={v.share_pct} onChange={e => setV({ ...v, share_pct: e.target.value })} placeholder="50" /><span aria-hidden="true">%</span></span>
          </label>
        ) : null}
        <label className="field ivt-wide"><span>Notes <small className="fine">(optional: the deal, how often dividends are paid…)</small></span><input value={v.notes} onChange={e => setV({ ...v, notes: e.target.value })} /></label>
      </div>
      <div className="row">
        <button className="btn pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {person ? (
          <button type="button" className={`btn${armed ? " danger" : ""}`} disabled={pending} onClick={() => (armed ? run(() => deletePerson(person.id), r => r.ok && onClose()) : setArmed(true))}>
            {armed ? "Tap again to delete" : "Delete"}
          </button>
        ) : null}
      </div>
      <Msg r={msg} />
    </form>
  );
}

// ───────────────────────────── password ─────────────────────────────

export function ChangePasswordForm({ onClose }: { onClose: Done }) {
  const [v, setV] = useState({ current: "", pw: "", again: "" });
  const { pending, msg, run } = useAction();
  return (
    <form className="stack ivt-form" style={{ gap: 12, maxWidth: 420 }} onSubmit={e => { e.preventDefault(); run(() => changeInventoryPassword(v.current, v.pw, v.again), r => r.ok && setV({ current: "", pw: "", again: "" })); }}>
      <Head title="Change the inventory password" onClose={onClose}>It&apos;s separate from your sign-in password. At least 8 characters.</Head>
      <label className="field">Current inventory password<input type="password" autoComplete="current-password" value={v.current} onChange={e => setV({ ...v, current: e.target.value })} required /></label>
      <label className="field">New password<input type="password" autoComplete="new-password" value={v.pw} onChange={e => setV({ ...v, pw: e.target.value })} required minLength={8} /></label>
      <label className="field">New password again<input type="password" autoComplete="new-password" value={v.again} onChange={e => setV({ ...v, again: e.target.value })} required minLength={8} /></label>
      <div className="row"><button className="btn pri" disabled={pending}>{pending ? "Saving…" : "Change password"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

/** Names for the name boxes, by kind. */
export function NameLists({ people }: { people: InvPerson[] }) {
  const by = useMemo(() => ({
    investors: people.filter(p => p.kind === "investor"),
    partners: people.filter(p => p.kind === "partner"),
    everyone: [...new Map(people.map(p => [p.name.toLowerCase(), p])).values()]
  }), [people]);
  return (
    <>
      <datalist id="ivt-investors">{by.investors.map(p => <option key={p.id} value={p.name} />)}</datalist>
      <datalist id="ivt-partners">{by.partners.map(p => <option key={p.id} value={p.name} />)}</datalist>
      <datalist id="ivt-everyone">{by.everyone.map(p => <option key={p.id} value={p.name} />)}</datalist>
    </>
  );
}
