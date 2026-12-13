import Link from "next/link";
import { loadOffice } from "@/lib/office/load";
import { amt } from "@/lib/office/engine";
import { dateText } from "@/lib/office/messages";
import { privateForSeller } from "@/lib/office/private";
import { SetupNeeded } from "@/components/office/bits";
import { DocHead } from "@/components/office/DocHead";
import { PrintButton } from "@/components/office/forms";

export const dynamic = "force-dynamic";

/** A consignor's statement for the watches we sold for them privately (outside the auctions). */
export default async function PrivateStatement({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const o = await loadOffice().catch((e: Error) => e);
  if (o instanceof Error) return <SetupNeeded error={o.message} />;
  const x = o.data.sellers.find(s => s.code.toUpperCase() === decodeURIComponent(code).toUpperCase());
  if (!x) return <p className="empty">No seller {code}. <Link href="/admin/office/sellers">All sellers</Link></p>;
  const s = o.data.settings;
  const pv = privateForSeller(o.private, x.id);
  const items = pv.items.slice().sort((a, b) => a.saleDate.localeCompare(b.saleDate) || a.saleNo.localeCompare(b.saleNo));
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="adm-head no-print">
        <div>
          <h1 className="disp">Private sales statement · {x.code}</h1>
          <p className="fine">Only the watches sold privately, outside the auctions. Their auctions have their own statements.</p>
        </div>
        <div className="row">
          <PrintButton />
          <Link className="btn sm" href={`/admin/office/sellers/${x.code}#private`}>Back to {x.code}</Link>
        </div>
      </div>
      <article className="doc">
        <DocHead s={s} />
        <div className="doc-title">
          <h2>PRIVATE SALES STATEMENT</h2>
          <dl>
            <dt>Seller</dt><dd>{x.code}</dd>
            <dt>Date</dt><dd>{dateText(o.today, "EN")}</dd>
          </dl>
        </div>
        <section className="doc-bill">
          <span className="k">For</span>
          <strong>{x.name}</strong>
          <span>{[x.phone, x.email, x.instagram ? `@${x.instagram}` : ""].filter(Boolean).join("  ·  ")}</span>
          {x.iban ? <span>{[x.bank, `IBAN ${x.iban}`].filter(Boolean).join(" · ")}</span> : null}
          <span className="fine">Watches we sold for you privately, outside our auctions. They are not on your auction statements.</span>
        </section>
        {items.length ? (
          <table className="doc-lots">
            <thead>
              <tr><th>Date</th><th>Invoice</th><th>Watch</th><th className="n">Sold for</th><th className="n">Our fee</th><th className="n">Your share</th><th>Your money</th></tr>
            </thead>
            <tbody>
              {items.map(i => (
                <tr key={i.id}>
                  <td className="nowrap">{dateText(i.saleDate, "EN").slice(4)}</td>
                  <td className="mono">{i.saleNo}</td>
                  <td>{i.title}</td>
                  <td className="n">{amt(i.price)}</td>
                  <td className="n">{amt(i.fee + i.vatFee)}</td>
                  <td className="n">{amt(i.net)}</td>
                  <td>{i.payout === "Paid" ? `Paid to you ${dateText(i.seller_paid_on, "EN").slice(4)}` : i.payout === "Due to seller" ? "Due now (buyer has paid)" : "When the buyer pays"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="fine">No private sales for this seller.</p>}
        <div className="doc-foot">
          <div className="doc-pay">
            <p className="fine">{s.vat_fee_pct > 0 ? `Our fee includes VAT at ${s.vat_fee_pct}%. ` : ""}Where we agreed an amount with you for a watch, your share is that amount.</p>
          </div>
          <table className="doc-totals">
            <tbody>
              <tr><td>Sold for</td><td className="n">{amt(pv.sold)}</td></tr>
              <tr><td>Your share</td><td className="n">{amt(pv.share)}</td></tr>
              <tr><td>Paid to you</td><td className="n">{pv.paid ? `−${amt(pv.paid)}` : amt(0)}</td></tr>
              <tr className="tot"><td>Due to you now</td><td className="n">{amt(pv.dueNow)}</td></tr>
              <tr><td>Once buyers pay</td><td className="n">{amt(pv.later)}</td></tr>
            </tbody>
          </table>
        </div>
      </article>
    </div>
  );
}
