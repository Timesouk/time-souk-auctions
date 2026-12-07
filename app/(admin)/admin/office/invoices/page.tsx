import Link from "next/link";
import { loadOffice, pickAuction } from "@/lib/office/load";
import { aed, amt, type InvoiceView } from "@/lib/office/engine";
import { dateText } from "@/lib/office/messages";
import { hoursSince, invoiceMessages } from "@/lib/office/view";
import { COD, UAE } from "@/lib/office/types";
import { INVOICE_SHOWS as SHOWS, INVOICE_WHERE as WHERES, invoiceShow, invoiceWhere, showInvoice as pick, whereInvoice } from "@/lib/office/invoice-filter";
import { AuctionPicker, DemoNote, LotKeys, Pill, SetupNeeded } from "@/components/office/bits";
import { WaButton } from "@/components/office/Wa";
import { BulkDelivery, RowDelivered, Tick, TickAll, type DeliveryInv } from "@/components/office/Delivery";
import { stillOwes } from "@/lib/office/delivery";

export const dynamic = "force-dynamic";

export default async function OfficeInvoices({ searchParams }: { searchParams: Promise<{ a?: string; show?: string; where?: string; all?: string }> }) {
  const sp = await searchParams;
  const o = await loadOffice().catch((e: Error) => e);
  if (o instanceof Error) return <SetupNeeded error={o.message} />;
  const all = sp.all === "1";
  const a = all ? null : pickAuction(o, sp.a);
  const show = invoiceShow(sp.show);
  const where = invoiceWhere(sp.where);
  const s = o.data.settings;
  // "every auction" leaves out the demo (training) auction
  const every = all ? o.invoices.filter(i => !i.demo) : o.invoices.filter(i => i.auction?.id === a?.id);
  // UAE / international narrows the list first; the status filters count within it
  const base = every.filter(i => whereInvoice(where, i));
  const list = base.filter(i => pick(show, i));
  const gap = s.remind_gap_hours || 12;
  const href = (k: string, everything = all, w = where) => `/admin/office/invoices?${everything ? "all=1" : `a=${a?.number ?? ""}`}${k ? `&show=${k}` : ""}${w ? `&where=${w}` : ""}`;
  const keep = { ...(show ? { show } : {}), ...(where ? { where } : {}) };
  const keepQ = new URLSearchParams(keep).toString();
  const totals = list.reduce((t, i) => ({ total: t.total + i.total, paid: t.paid + i.paid, bal: t.bal + Math.max(0, i.balance) }), { total: 0, paid: 0, bal: 0 });
  const remindable = list.filter(i => i.balance > 0 && i.paysBy !== COD);
  const dinv = (i: (typeof list)[number]): DeliveryInv => ({ no: i.no, status: i.deliveryStatus, pickup: i.delivery === "Pickup", owe: stillOwes(i) });
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="adm-head">
        <div>
          <h1 className="disp">Invoices{a ? ` · auction ${a.number}` : " · every auction"}</h1>
          <p className="fine">One invoice per buyer per auction, every lot they won combined. They update as results and payments are typed.</p>
        </div>
        <div className="row">
          {!all ? <AuctionPicker auctions={o.data.auctions} current={a} action="/admin/office/invoices" extra={keep} /> : null}
          {!all && a && list.length ? (
            <Link className="btn sm" href={`/admin/office/invoices/print?a=${a.number}${keepQ ? `&${keepQ}` : ""}`}>
              {show || where ? `Print these ${list.length}` : `Print all ${list.length}`}
            </Link>
          ) : null}
          <Link className="btn sm" href={all ? `/admin/office/invoices${keepQ ? `?${keepQ}` : ""}` : href(show, true)}>{all ? "One auction" : "Every auction"}</Link>
        </div>
      </div>
      {!all && a?.demo ? <DemoNote /> : null}
      <div className="inv-filters">
        <div className="chips" role="group" aria-label="Status">
          {SHOWS.map(([k, label]) => {
            const n = base.filter(i => pick(k, i)).length;
            return <Link key={k} className="chip" href={href(k)} aria-pressed={k === show}>{label}<small>{n}</small></Link>;
          })}
        </div>
        <div className="chips" role="group" aria-label="Where the buyer is">
          {WHERES.map(([k, label]) => {
            const n = every.filter(i => whereInvoice(k, i) && pick(show, i)).length;
            return <Link key={k} className="chip" href={href(show, all, k)} aria-pressed={k === where}>{label}<small>{n}</small></Link>;
          })}
        </div>
      </div>
      <div className="stats">
        <div><span className="k">Invoices</span><b>{list.length}</b></div>
        <div><span className="k">Billed</span><b>{aed(totals.total)}</b></div>
        <div><span className="k">Paid</span><b>{aed(totals.paid)}</b></div>
        <div><span className="k">Still to collect</span><b className={totals.bal > 0 ? "warn-ink" : undefined}>{aed(totals.bal)}</b></div>
      </div>
      {show === "unpaid" || show === "overdue" ? (
        <p className="fine">
          Reminders: press <b>Remind</b> on each row; WhatsApp opens with the reminder typed in. Buyers reminded in the last {gap} hours show the time instead. Cash on delivery isn&apos;t listed.
          {remindable.length ? ` ${remindable.filter(i => (hoursSince(i.lastReminder, o.data.now) ?? 999) >= gap).length} to remind now.` : ""}
        </p>
      ) : null}
      {list.length === 0 ? (
        <p className="empty">No invoices here{base.length ? " with this filter" : " yet: they appear when lots are sold with a buyer"}.</p>
      ) : (
        <>
        <BulkDelivery formId="inv-delivery" rows={list.map(dinv)} />
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th className="no-print"><TickAll formId="inv-delivery" /></th>
                <th>Invoice</th><th>Buyer</th><th>Lots</th><th className="n">Total</th><th className="n">Paid</th><th className="n">Balance</th>
                <th>Status</th><th>Due</th><th>Next step</th><th />
              </tr>
            </thead>
            <tbody>
              {list.map(i => {
                const m = invoiceMessages(o, i);
                const since = hoursSince(i.lastReminder, o.data.now);
                const recent = since != null && since < gap;
                const who = i.customer.full_name || (i.customer.instagram ? `@${i.customer.instagram}` : i.customer.code);
                return (
                  <tr key={i.no}>
                    <td className="no-print"><Tick formId="inv-delivery" no={i.no} /></td>
                    <td className="mono nowrap"><Link href={`/admin/office/invoices/${i.no}`}>{i.no}</Link></td>
                    <td>
                      <Link href={`/admin/office/buyers/${i.customer.code}`}>{who}</Link>
                      {i.customer.flag !== "OK" ? <> <span className="pill warn">{i.customer.flag}</span></> : null}
                      {i.customer.instagram && i.customer.full_name ? <small className="sub">@{i.customer.instagram}</small> : null}
                      {i.country !== UAE ? <small className="sub"><span className="src consign">{i.country}</span></small> : null}
                    </td>
                    <td className="mono"><LotKeys keys={i.lots.map(l => l.key)} /></td>
                    <td className="n">{amt(i.total)}{i.feeMissing ? <small className="sub">+ delivery</small> : null}</td>
                    <td className="n">{amt(i.paid)}</td>
                    <td className="n"><b>{amt(i.balance)}</b></td>
                    <td><Pill s={i.status} />{i.deliveryStatus !== "Not sent" ? <small className="sub">{i.deliveryStatus}</small> : null}</td>
                    <td className="nowrap">
                      {i.balance > 0 && i.paysBy !== COD && i.due ? (i.hoursOverdue ? <span className="warn-ink">{i.hoursOverdue}h overdue</span> : dateText(new Date(i.due + 4 * 3600e3).toISOString().slice(0, 10), "EN")) : ""}
                      <small className="sub">{i.sentAt ? `Sent ${dateText(new Date(Date.parse(i.sentAt) + 4 * 3600e3).toISOString().slice(0, 10), "EN").slice(4)}` : "Not sent"}</small>
                    </td>
                    <td className="fine" style={{ minWidth: "9em" }}>{i.nextStep}</td>
                    <td className="nowrap">
                      <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                        <WaButton label={i.sentAt ? "Resend" : "Send"} phone={i.customer.phone} text={m.invoice} mode={s.wa_mode}
                          log={{ ref: i.no, name: who, total: i.total, balance: i.balance, kind: "Invoice", link: "" }} />
                        {i.balance > 0 && i.paysBy !== COD ? (
                          recent ? <span className="fine ok-ink" title="Reminded recently">{since}h ago</span> : (
                            <WaButton label="Remind" phone={i.customer.phone} text={m.reminder} mode={s.wa_mode}
                              log={{ ref: i.no, name: who, total: i.total, balance: i.balance, kind: "Reminder", link: "" }} />
                          )
                        ) : null}
                        {stillOwes(i) === 0 || i.deliveryStatus === "With courier" ? <RowDelivered inv={dinv(i)} /> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
