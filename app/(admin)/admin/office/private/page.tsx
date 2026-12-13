import Link from "next/link";
import { loadOffice } from "@/lib/office/load";
import { aed, amt } from "@/lib/office/engine";
import { dateText } from "@/lib/office/messages";
import { UAE } from "@/lib/office/types";
import { Pill, SetupNeeded, Tile } from "@/components/office/bits";
import { NewPrivateSale } from "@/components/office/Private";

export const dynamic = "force-dynamic";

const SHOWS: [string, string][] = [["", "All"], ["unpaid", "Unpaid"], ["paid", "Paid"], ["sellers", "Sellers to pay"], ["refund", "Refund due"], ["cancelled", "Cancelled"]];

/** Watches sold outside the auctions: their own invoices, kept apart from everything auction. */
export default async function PrivateSales({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const sp = await searchParams;
  const o = await loadOffice().catch((e: Error) => e);
  if (o instanceof Error) return <SetupNeeded error={o.message} />;
  const show = SHOWS.some(([k]) => k === sp.show) ? sp.show || "" : "";
  const all = o.private.sales.filter(x => !x.demo).slice().reverse();
  const live = all.filter(x => x.state !== "cancelled");
  const pick = (k: string) => (x: (typeof all)[number]) =>
    k === "unpaid" ? x.state !== "cancelled" && x.balance > 0.005
      : k === "paid" ? x.status === "Paid"
        : k === "sellers" ? x.items.some(i => i.payout === "Due to seller")
          : k === "refund" ? x.balance < -0.005
            : k === "cancelled" ? x.state === "cancelled" : true;
  const list = all.filter(pick(show));
  const buyers = o.data.customers
    .filter(c => !c.demo)
    .map(c => ({ code: c.code, label: [c.code, c.full_name, c.instagram ? `@${c.instagram}` : ""].filter(Boolean).join(" · ") }));
  const sum = (f: (x: (typeof all)[number]) => number) => live.reduce((t, x) => t + f(x), 0);
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="adm-head">
        <div>
          <h1 className="disp">Private sales</h1>
          <p className="fine">
            Watches sold outside the auctions, ours or a consignor&apos;s. They get their own invoices (PS-0001…), payments and seller payouts, and never appear on auction
            invoices, statements or summaries. In Accounting they have their own lines.
          </p>
        </div>
      </div>
      {!o.private.ready ? (
        <p className="alert">Private sales need one more database update: run <code>supabase/migrations/0014_private_sales.sql</code> in the Supabase SQL Editor (setup guide, Part 1.2), then reload this page.</p>
      ) : (
        <details className="panel-card" open={!all.length}>
          <summary>New private sale</summary>
          <NewPrivateSale buyers={buyers} />
        </details>
      )}
      <div className="stats">
        <Tile label="Sales" value={live.length} />
        <Tile label="Watches sold for" value={aed(sum(x => x.subtotal))} />
        <Tile label="Our profit" value={aed(sum(x => x.profit))} />
        <Tile label="Collected" value={aed(sum(x => x.paid))} />
        <Tile label="Still to collect" value={aed(sum(x => Math.max(0, x.balance)))} warn={sum(x => Math.max(0, x.balance)) > 0} href="/admin/office/private?show=unpaid" />
        <Tile label="Owed to sellers" value={aed(sum(x => x.owedToSellers))} href="/admin/office/private?show=sellers" />
      </div>
      <div className="chips" role="group" aria-label="Show">
        {SHOWS.map(([k, label]) => (
          <Link key={k} className="chip" href={k ? `/admin/office/private?show=${k}` : "/admin/office/private"} aria-pressed={k === show}>
            {label}<small>{all.filter(pick(k)).length}</small>
          </Link>
        ))}
      </div>
      {list.length ? (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr><th>Invoice</th><th>Date</th><th>Buyer</th><th>Watches</th><th className="n">Total</th><th className="n">Paid</th><th className="n">Balance</th><th>Status</th><th>Delivery</th></tr>
            </thead>
            <tbody>
              {list.map(x => {
                const c = x.customer;
                return (
                  <tr key={x.id}>
                    <td className="mono nowrap"><Link href={`/admin/office/private/${x.no}`}>{x.no}</Link></td>
                    <td className="nowrap">{dateText(x.sale_date, "EN")}</td>
                    <td>
                      {c ? <Link href={`/admin/office/buyers/${c.code}`}>{c.full_name || (c.instagram ? `@${c.instagram}` : c.code)}</Link> : "—"}
                      {x.country !== UAE ? <small className="sub"><span className="src consign">{x.country}</span></small> : null}
                    </td>
                    <td>
                      {x.items.map(i => <span key={i.id} className="sub" style={{ display: "block" }}>{i.title}{i.type === "Consignment" ? <> <span className="src consign">{i.seller?.code}</span></> : null}</span>)}
                      {!x.items.length ? <span className="fine">No watches yet</span> : null}
                    </td>
                    <td className="n">{amt(x.total)}</td>
                    <td className="n">{amt(x.paid)}</td>
                    <td className="n"><b>{amt(x.balance)}</b></td>
                    <td><Pill s={x.overdue ? "Overdue" : x.status} /></td>
                    <td className="fine">{x.delivery_status || (x.state === "cancelled" ? "" : "Not sent")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">{all.length ? "None here." : "No private sales yet. Start one above when you sell a watch outside an auction."}</p>
      )}
    </div>
  );
}
