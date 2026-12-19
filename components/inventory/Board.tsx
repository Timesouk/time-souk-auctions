"use client";
// The Inventory page, unlocked: everything at a glance at the top, quick-add buttons, then each list.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ConfirmButton, useAction } from "@/components/admin/ui";
import { deleteMoney } from "@/app/(admin)/admin/inventory/actions";
import { CASH_SIGN, type InvView, type ItemView } from "@/lib/inventory/calc";
import { kindLabel, PERSON_KINDS, type InvMoney, type InvPerson, type MoneyKind } from "@/lib/inventory/types";
import { aed, CashForm, ChangePasswordForm, MoneyForm, NameLists, PayInvestorForm, PersonForm, SellForm, WatchForm } from "./Forms";
import { LockButton } from "./Gate";

type Panel =
  | { t: "watch"; item: ItemView | null }
  | { t: "sell"; item: ItemView | null }
  | { t: "money"; kind: MoneyKind; person?: string; amount?: number }
  | { t: "pay"; item: ItemView }
  | { t: "cash" }
  | { t: "person"; person: InvPerson | null }
  | { t: "password" };

const n0 = (n: number | null | undefined) => (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const dateText = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" }) : "");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function Board({ view, people, money, preview }: { view: InvView; people: InvPerson[]; money: InvMoney[]; preview: boolean }) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [seq, setSeq] = useState(0);
  const [allHistory, setAllHistory] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const openPanel = (p: Panel) => {
    setPanel(p);
    setSeq(s => s + 1);
  };
  const close = () => setPanel(null);
  useEffect(() => {
    if (panel) top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [panel, seq]);

  const v = view;
  const empty = !v.items.length && !money.length;
  const cashAge = v.cash.on ? Math.round((Date.parse(v.today) - Date.parse(v.cash.on)) / 864e5) : null;
  const history = [...money].sort((a, b) => b.on_date.localeCompare(a.on_date));
  const shown = allHistory ? history : history.slice(0, 25);
  const itemCode = (id: string | null) => (id ? v.items.find(i => i.id === id)?.code || "" : "");
  const nameOf = (id: string) => people.find(p => p.id === id)?.name || "?";

  return (
    <div className="stack ivt" style={{ gap: 20 }}>
      <NameLists people={people} />
      <div className="adm-head">
        <div>
          <h1 className="disp">Inventory</h1>
          <p className="fine">Only you can open this page. It locks itself after 30 minutes without use.</p>
        </div>
        <div className="row no-print">
          {preview ? <span className="pill warn">Sample data</span> : <LockButton />}
        </div>
      </div>

      <div className="stats ivt-tiles">
        <Tile href="#stock" k="In stock" v={aed(v.stock.cost)} sub={`${plural(v.stock.count, "watch", "watches")} at cost`} />
        <Tile href="#sold" k={`Sold · ${v.period.label}`} v={aed(v.sold.sales)} sub={`${plural(v.sold.count, "watch", "watches")} · profit ${aed(v.sold.profit)}`} />
        <Tile href="#owed" k="Owed to you" v={aed(v.owes.total)} sub={plural(v.owes.count, "person", "people")} />
        <Tile href="#investors" k="Investors' money with you" v={aed(v.investors.capital)} sub={`Taken in all: ${aed(v.investors.moneyIn)} · dividends paid ${aed(v.investors.dividends)}`} />
        <Tile href="#partners" k="Partners took out" v={aed(v.partners.tookOut)} sub={`Put in ${aed(v.partners.putIn)}`} />
        <Tile href="#yours" k="Yours" v={aed(v.worth.yours)} sub={v.worth.cash == null ? "Type cash & bank to complete it" : "What you have, less what's the investors'"} strong />
      </div>

      <div className="ivt-add no-print">
        <button type="button" className="btn pri" onClick={() => openPanel({ t: "watch", item: null })}>+ Watch bought</button>
        <button type="button" className="btn" onClick={() => openPanel({ t: "sell", item: null })} disabled={!v.stock.count}>Watch sold</button>
        <button type="button" className="btn" onClick={() => openPanel({ t: "money", kind: "investor_in" })}>Money in / out</button>
        <button type="button" className="btn" onClick={() => openPanel({ t: "cash" })}>Cash &amp; bank</button>
      </div>

      <div ref={top} className="ivt-panel-anchor" />
      {panel ? (
        <section className="panel-card ivt-panel" key={seq}>
          {panel.t === "watch" ? <WatchForm item={panel.item} people={people} onClose={close} /> : null}
          {panel.t === "sell" ? <SellForm stock={v.stock.list} item={panel.item} onClose={close} /> : null}
          {panel.t === "money" ? <MoneyForm start={panel.kind} person={panel.person} amount={panel.amount} onClose={close} /> : null}
          {panel.t === "pay" ? <PayInvestorForm item={panel.item} onClose={close} /> : null}
          {panel.t === "cash" ? <CashForm lines={v.cash.lines} onClose={close} /> : null}
          {panel.t === "person" ? <PersonForm person={panel.person} onClose={close} /> : null}
          {panel.t === "password" ? <ChangePasswordForm onClose={close} /> : null}
        </section>
      ) : null}

      {empty ? (
        <section className="panel-card">
          <span className="k">Start here</span>
          <ol className="ivt-steps">
            <li><b>+ Watch bought</b> for each watch you have now: what it is and what it cost. If an investor&apos;s money bought it, say whose and their share of the profit.</li>
            <li><b>Money in / out</b> for what each partner and investor has put in so far, dividends paid, and money people owe you.</li>
            <li><b>Cash &amp; bank</b>: what&apos;s in the bank and in cash today. Then <b>Yours</b> shows what&apos;s yours after the investors.</li>
          </ol>
        </section>
      ) : null}

      {/* things to do */}
      {v.investors.toPay.length || v.worth.cash == null || (cashAge != null && cashAge > 30) ? (
        <section className="stack ivt-todo" style={{ gap: 8 }}>
          {v.investors.toPay.map(i => (
            <p key={i.id} className="alert info ivt-todo-row">
              <span><b>{i.investorName}</b>&apos;s profit on {i.code} ({i.watch}): <b>{aed(i.investorProfitDue)}</b> not paid yet.</span>
              <button type="button" className="btn sm" onClick={() => openPanel({ t: "pay", item: i })}>Pay or keep for them</button>
            </p>
          ))}
          {v.worth.cash == null && !empty ? (
            <p className="alert info ivt-todo-row">
              <span>Type what&apos;s in the bank and in cash, so <b>Yours</b> is complete.</span>
              <button type="button" className="btn sm" onClick={() => openPanel({ t: "cash" })}>Cash &amp; bank</button>
            </p>
          ) : null}
          {cashAge != null && cashAge > 30 ? (
            <p className="alert info ivt-todo-row">
              <span>Cash &amp; bank was last typed {cashAge} days ago. Expenses aren&apos;t counted here, so update it now and then.</span>
              <button type="button" className="btn sm" onClick={() => openPanel({ t: "cash" })}>Update</button>
            </p>
          ) : null}
        </section>
      ) : null}

      {/* what's yours */}
      <section id="yours" className="stack" style={{ gap: 8 }}>
        <h2 className="h-sec">What&apos;s yours</h2>
        <div className="tbl-wrap ivt-narrow">
          <table className="report">
            <tbody>
              <tr><td>Watches in stock, at cost</td><td className="n">{n0(v.worth.stock)}</td></tr>
              <tr><td>+ Owed to you</td><td className="n">{n0(v.worth.owedToYou)}</td></tr>
              <tr>
                <td>
                  + Cash &amp; bank{" "}
                  {v.cash.on ? (
                    <small className="sub">
                      {n0(v.cash.typed)} typed on {dateText(v.cash.on)}
                      {v.cash.since ? `, ${v.cash.since > 0 ? "+" : "−"}${n0(Math.abs(v.cash.since))} from entries since` : ""}
                    </small>
                  ) : <small className="sub">not typed yet</small>}
                </td>
                <td className="n">{v.cash.total == null ? <button type="button" className="linkbtn" onClick={() => openPanel({ t: "cash" })}>Type it</button> : n0(v.cash.total)}</td>
              </tr>
              <tr className="sub-tot"><td>What you have</td><td className="n">{n0(v.worth.have)}</td></tr>
              <tr><td>− Investors&apos; money with you</td><td className="n">{n0(v.investors.capital)}</td></tr>
              <tr><td>− Investors&apos; profit not paid yet</td><td className="n">{n0(v.investors.profitOwed)}</td></tr>
              <tr className="tot"><td>Yours (AED)</td><td className={`n${v.worth.yours < 0 ? " warn-ink" : ""}`}>{n0(v.worth.yours)}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* stock */}
      <section id="stock" className="stack" style={{ gap: 8 }}>
        <div className="ivt-sec-head">
          <h2 className="h-sec">In stock <small>{plural(v.stock.count, "watch", "watches")}</small></h2>
          <button type="button" className="btn sm no-print" onClick={() => openPanel({ t: "watch", item: null })}>+ Watch bought</button>
        </div>
        {v.stock.count ? (
          <div className="tbl-wrap">
            <table className="report ivt-table">
              <thead>
                <tr><th>No.</th><th>Watch</th><th>Bought</th><th className="n">Days</th><th className="n">Cost</th><th>Whose money</th><th className="n">Asking</th><th className="no-print" /></tr>
              </thead>
              <tbody>
                {v.stock.list.map(i => (
                  <tr key={i.id}>
                    <td className="mono nowrap">{i.code}</td>
                    <td>{i.watch}{i.details ? <small className="sub">{i.details}</small> : null}</td>
                    <td className="nowrap">{dateText(i.bought_on)}</td>
                    <td className={`n${(i.days || 0) > 90 ? " warn-ink" : ""}`}>{i.days ?? ""}</td>
                    <td className="n">{n0(i.cost)}</td>
                    <td>{i.investor_id ? <Whose i={i} /> : <span className="fine">Ours</span>}</td>
                    <td className="n">{i.asking ? n0(i.asking) : ""}</td>
                    <td className="nowrap no-print ivt-acts">
                      <button type="button" className="btn sm" onClick={() => openPanel({ t: "sell", item: i })}>Sold</button>
                      <button type="button" className="btn sm" onClick={() => openPanel({ t: "watch", item: i })}>Edit</button>
                    </td>
                  </tr>
                ))}
                <tr className="tot">
                  <td colSpan={4}>Total{v.stock.investorMoney ? <small className="sub">Investors&apos; money {n0(v.stock.investorMoney)} · ours {n0(v.stock.ourMoney)}</small> : null}</td>
                  <td className="n">{n0(v.stock.cost)}</td>
                  <td />
                  <td className="n">{v.stock.asking ? n0(v.stock.asking) : ""}</td>
                  <td className="no-print" />
                </tr>
              </tbody>
            </table>
          </div>
        ) : <p className="fine">Nothing in stock.</p>}
      </section>

      {/* sold */}
      <section id="sold" className="stack" style={{ gap: 8 }}>
        <div className="ivt-sec-head">
          <h2 className="h-sec">Sold <small>{v.period.label}</small></h2>
          <nav className="chips no-print" aria-label="Period">
            {([["all", "All time"], ["year", "This year"], ["month", "This month"], ["last", "Last month"]] as const).map(([k, label]) => (
              <Link key={k} className="chip" aria-pressed={v.period.key === k} href={`/admin/inventory${k === "all" ? "" : `?p=${k}`}#sold`} scroll={false}>{label}</Link>
            ))}
          </nav>
        </div>
        {v.sold.count ? (
          <div className="tbl-wrap">
            <table className="report ivt-table">
              <thead>
                <tr><th>No.</th><th>Watch</th><th>Sold</th><th className="n">Sold for</th><th className="n">Cost</th><th className="n">Profit</th><th className="n">Investor&apos;s share</th><th className="n">Yours</th><th className="n">Still to come</th><th className="no-print" /></tr>
              </thead>
              <tbody>
                {v.sold.list.map(i => (
                  <tr key={i.id}>
                    <td className="mono nowrap">{i.code}</td>
                    <td>{i.watch}{i.buyerName ? <small className="sub">to {i.buyerName}</small> : null}</td>
                    <td className="nowrap">{dateText(i.sold_on)}</td>
                    <td className="n">{n0(i.sold_price)}</td>
                    <td className="n">{n0(i.cost)}</td>
                    <td className={`n${(i.profit || 0) < 0 ? " warn-ink" : ""}`}>{n0(i.profit)}</td>
                    <td className="n">{i.investor_id ? <>{n0(i.investorShare)}<small className="sub">{i.investorName} {i.investorPct}%</small></> : ""}</td>
                    <td className="n">{n0(i.ourProfit)}</td>
                    <td className={`n${i.buyerOwes ? " warn-ink" : ""}`}>{i.buyerOwes ? n0(i.buyerOwes) : ""}</td>
                    <td className="nowrap no-print ivt-acts">
                      {i.investor_id && (i.investorProfitDue > 0 || i.investorMoneyNotBack > 0) ? <button type="button" className="btn sm" onClick={() => openPanel({ t: "pay", item: i })}>Investor</button> : null}
                      <button type="button" className="btn sm" onClick={() => openPanel({ t: "sell", item: i })}>Edit sale</button>
                      <button type="button" className="btn sm" onClick={() => openPanel({ t: "watch", item: i })}>Watch</button>
                    </td>
                  </tr>
                ))}
                <tr className="tot">
                  <td colSpan={3}>Total</td>
                  <td className="n">{n0(v.sold.sales)}</td>
                  <td className="n">{n0(v.sold.cost)}</td>
                  <td className="n">{n0(v.sold.profit)}</td>
                  <td className="n">{v.sold.investorShare ? n0(v.sold.investorShare) : ""}</td>
                  <td className="n">{n0(v.sold.ourProfit)}</td>
                  <td className="n">{(() => { const t = v.sold.list.reduce((a, i) => a + i.buyerOwes, 0); return t ? n0(t) : ""; })()}</td>
                  <td className="no-print" />
                </tr>
              </tbody>
            </table>
          </div>
        ) : <p className="fine">Nothing sold {v.period.key === "all" ? "yet" : "in this period"}.</p>}
      </section>

      {/* owed to you */}
      <section id="owed" className="stack" style={{ gap: 8 }}>
        <div className="ivt-sec-head">
          <h2 className="h-sec">Owed to you</h2>
          <button type="button" className="btn sm no-print" onClick={() => openPanel({ t: "money", kind: "lent" })}>+ Someone owes me</button>
        </div>
        {v.owes.list.length ? (
          <div className="tbl-wrap">
            <table className="report ivt-table">
              <thead><tr><th>Who</th><th className="n">For watches</th><th className="n">Lent / other</th><th className="n">Paid back</th><th className="n">Owes you</th><th className="no-print" /></tr></thead>
              <tbody>
                {v.owes.list.map(o => (
                  <tr key={o.person.id}>
                    <td>{o.person.name}{o.watches.length ? <small className="sub">{o.watches.join(", ")}</small> : null}</td>
                    <td className="n">{o.fromSales ? n0(o.fromSales) : ""}</td>
                    <td className="n">{o.lent ? n0(o.lent) : ""}</td>
                    <td className="n">{o.repaid ? n0(o.repaid) : ""}</td>
                    <td className={`n${o.balance < 0 ? " warn-ink" : ""}`}><b>{n0(o.balance)}</b>{o.balance < 0 ? <small className="sub">they paid more: you owe them</small> : null}</td>
                    <td className="nowrap no-print ivt-acts">
                      {o.balance > 0 ? <button type="button" className="btn sm" onClick={() => openPanel({ t: "money", kind: "repaid", person: o.person.name, amount: o.balance })}>They paid</button> : null}
                    </td>
                  </tr>
                ))}
                <tr className="tot"><td colSpan={4}>Total</td><td className="n">{n0(v.owes.total)}</td><td className="no-print" /></tr>
              </tbody>
            </table>
          </div>
        ) : <p className="fine">Nobody owes you anything.</p>}
      </section>

      {/* investors */}
      <section id="investors" className="stack" style={{ gap: 8 }}>
        <div className="ivt-sec-head">
          <h2 className="h-sec">Investors</h2>
          <span className="row no-print">
            <button type="button" className="btn sm" onClick={() => openPanel({ t: "money", kind: "investor_in" })}>+ Money in</button>
            <button type="button" className="btn sm" onClick={() => openPanel({ t: "money", kind: "dividend" })}>+ Dividend paid</button>
          </span>
        </div>
        {v.investors.list.length ? (
          <div className="tbl-wrap">
            <table className="report ivt-table">
              <thead>
                <tr>
                  <th>Investor</th>
                  <th className="n" title="Money they gave you, in the pool or for particular watches">Money in</th>
                  <th className="n">Given back</th>
                  <th className="n">With you now</th>
                  <th className="n" title="Of it, in watches you still have">In watches</th>
                  <th className="n" title="With you but not in a watch: to give back or put in the next one">Free</th>
                  <th className="n">Dividends paid</th>
                  <th className="n">Profit not paid</th>
                  <th className="no-print" />
                </tr>
              </thead>
              <tbody>
                {v.investors.list.map(r => (
                  <tr key={r.person.id}>
                    <td>{r.person.name}<small className="sub">{[r.watchesInStock ? `${plural(r.watchesInStock, "watch", "watches")} in stock` : "", r.watchesSold ? `${r.watchesSold} sold` : "", r.person.share_pct != null ? `usually ${r.person.share_pct}%` : ""].filter(Boolean).join(" · ")}</small></td>
                    <td className="n">{n0(r.moneyIn)}</td>
                    <td className="n">{r.back ? n0(r.back) : ""}</td>
                    <td className="n"><b>{n0(r.capital)}</b></td>
                    <td className="n">{r.inWatches ? n0(r.inWatches) : ""}</td>
                    <td className="n">{r.free ? n0(r.free) : ""}</td>
                    <td className="n">{r.dividends ? n0(r.dividends) : ""}</td>
                    <td className={`n${r.profitOwed > 0 ? " warn-ink" : ""}`}>{r.profitOwed ? n0(r.profitOwed) : ""}</td>
                    <td className="nowrap no-print ivt-acts">
                      <button type="button" className="btn sm" onClick={() => openPanel({ t: "money", kind: "investor_in", person: r.person.name })}>Money</button>
                    </td>
                  </tr>
                ))}
                <tr className="tot">
                  <td>Total</td>
                  <td className="n">{n0(v.investors.moneyIn)}</td>
                  <td className="n">{n0(v.investors.list.reduce((a, r) => a + r.back, 0))}</td>
                  <td className="n">{n0(v.investors.capital)}</td>
                  <td className="n">{n0(v.investors.list.reduce((a, r) => a + r.inWatches, 0))}</td>
                  <td className="n">{n0(v.investors.list.reduce((a, r) => a + r.free, 0))}</td>
                  <td className="n">{n0(v.investors.dividends)}</td>
                  <td className="n">{n0(v.investors.profitOwed)}</td>
                  <td className="no-print" />
                </tr>
              </tbody>
            </table>
          </div>
        ) : <p className="fine">No investors yet. Add one with <b>+ Money in</b>, or when a watch is bought with their money.</p>}
      </section>

      {/* partners */}
      <section id="partners" className="stack" style={{ gap: 8 }}>
        <div className="ivt-sec-head">
          <h2 className="h-sec">Partners</h2>
          <span className="row no-print">
            <button type="button" className="btn sm" onClick={() => openPanel({ t: "money", kind: "partner_out" })}>+ Took money out</button>
            <button type="button" className="btn sm" onClick={() => openPanel({ t: "money", kind: "partner_in" })}>+ Put money in</button>
          </span>
        </div>
        {v.partners.list.length ? (
          <div className="tbl-wrap ivt-narrow">
            <table className="report ivt-table">
              <thead><tr><th>Partner</th><th className="n">Put in</th><th className="n">Took out</th><th className="no-print" /></tr></thead>
              <tbody>
                {v.partners.list.map(p => (
                  <tr key={p.person.id}>
                    <td>{p.person.name}</td>
                    <td className="n">{n0(p.putIn)}</td>
                    <td className="n"><b>{n0(p.tookOut)}</b></td>
                    <td className="nowrap no-print ivt-acts"><button type="button" className="btn sm" onClick={() => openPanel({ t: "money", kind: "partner_out", person: p.person.name })}>Took out</button></td>
                  </tr>
                ))}
                <tr className="tot"><td>Total</td><td className="n">{n0(v.partners.putIn)}</td><td className="n">{n0(v.partners.tookOut)}</td><td className="no-print" /></tr>
              </tbody>
            </table>
          </div>
        ) : <p className="fine">No partners yet. Add them with <b>+ Put money in</b> or <b>+ Took money out</b>.</p>}
      </section>

      {/* money history */}
      <section id="history" className="stack" style={{ gap: 8 }}>
        <div className="ivt-sec-head">
          <h2 className="h-sec">Money history <small>{plural(money.length, "entry", "entries")}</small></h2>
          <button type="button" className="btn sm no-print" onClick={() => openPanel({ t: "money", kind: "investor_in" })}>+ Money in / out</button>
        </div>
        {money.length ? (
          <div className="tbl-wrap">
            <table className="report ivt-table">
              <thead><tr><th>Date</th><th>What</th><th>Who</th><th className="n">Amount</th><th>Note</th><th className="no-print" /></tr></thead>
              <tbody>
                {shown.map(m => (
                  <tr key={m.id}>
                    <td className="nowrap">{dateText(m.on_date)}</td>
                    <td>{kindLabel(m.kind)}{m.item_id ? <small className="sub">{itemCode(m.item_id)}</small> : null}</td>
                    <td>{nameOf(m.person_id)}</td>
                    <td className={`n ${CASH_SIGN[m.kind] > 0 ? "ok-ink" : ""}`}>{CASH_SIGN[m.kind] > 0 ? "+" : "−"}{n0(m.amount)}</td>
                    <td className="fine">{m.note}</td>
                    <td className="nowrap no-print ivt-acts"><DeleteMoney id={m.id} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="fine">No money entries yet.</p>}
        {history.length > 25 ? (
          <button type="button" className="linkbtn no-print" onClick={() => setAllHistory(a => !a)}>{allHistory ? "Show the latest 25" : `Show all ${history.length}`}</button>
        ) : null}
        <p className="fine">+ is money that came to you, − money that left you.</p>
      </section>

      {/* people */}
      <section id="people" className="stack" style={{ gap: 8 }}>
        <div className="ivt-sec-head">
          <h2 className="h-sec">People</h2>
          <button type="button" className="btn sm no-print" onClick={() => openPanel({ t: "person", person: null })}>+ Add a person</button>
        </div>
        {people.length ? (
          <div className="tbl-wrap">
            <table className="report ivt-table">
              <thead><tr><th>Name</th><th>Type</th><th>Phone</th><th>Notes</th><th className="no-print" /></tr></thead>
              <tbody>
                {people.map(p => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{PERSON_KINDS.find(k => k.kind === p.kind)?.label}{p.kind === "investor" && p.share_pct != null ? <small className="sub">usually {p.share_pct}% of profit</small> : null}</td>
                    <td className="nowrap">{p.phone}</td>
                    <td className="fine">{p.notes}</td>
                    <td className="nowrap no-print ivt-acts"><button type="button" className="btn sm" onClick={() => openPanel({ t: "person", person: p })}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="fine">People are added as you type their names.</p>}
      </section>

      <section className="row no-print ivt-foot">
        <a className="btn sm" href="/admin/inventory/export?what=watches">Download watches (CSV)</a>
        <a className="btn sm" href="/admin/inventory/export?what=money">Download money history (CSV)</a>
        <button type="button" className="btn sm" onClick={() => openPanel({ t: "password" })}>Change inventory password</button>
      </section>
    </div>
  );
}

function Tile({ href, k, v, sub, strong }: { href: string; k: string; v: string; sub: string; strong?: boolean }) {
  return (
    <div className={strong ? "ivt-yours" : undefined}>
      <a href={href}>
        <span className="k">{k}</span>
        <b>{v}</b>
        <small>{sub}</small>
      </a>
    </div>
  );
}

function Whose({ i }: { i: ItemView }) {
  return (
    <span>
      {i.investorName}
      <small className="sub">
        {n0(i.investorMoney)}{i.investorMoney !== i.cost ? ` of ${n0(i.cost)}` : ""} · {i.investorPct}% of profit{i.investor_new ? "" : " · rolled over"}
      </small>
    </span>
  );
}

function DeleteMoney({ id }: { id: string }) {
  const { pending, run } = useAction();
  return <ConfirmButton label={pending ? "…" : "Delete"} confirm="Delete?" onConfirm={() => run(() => deleteMoney(id))} disabled={pending} />;
}
