// A private sale's invoice (outside the auctions): the same co-branded look as auction invoices, without auction and lot numbers.
// Used in the back office (print or save as PDF) and on the buyer's private invoice link.
import { amt } from "@/lib/office/engine";
import { dateText, pctText } from "@/lib/office/messages";
import type { PrivateSaleView } from "@/lib/office/private";
import { COD, UAE, type OfficeSettings } from "@/lib/office/types";
import { DocHead } from "./DocHead";

export function PrivateDoc({ ps, s }: { ps: PrivateSaleView; s: OfficeSettings }) {
  const c = ps.customer;
  const paid = ps.balance <= 0.005;
  const cancelled = ps.state === "cancelled";
  return (
    <article className="doc">
      <DocHead s={s} />

      <div className="doc-title">
        <h2>{cancelled ? "CANCELLED" : s.vat_sales_pct > 0 ? "TAX INVOICE" : "INVOICE"}</h2>
        <dl>
          <dt>Invoice no.</dt><dd className="mono">{ps.no}</dd>
          <dt>Date</dt><dd>{dateText(ps.sale_date, "EN")}</dd>
          {!paid && !cancelled && ps.due_on && ps.paysBy !== COD ? (<><dt>Please pay by</dt><dd>{dateText(ps.due_on, "EN")}</dd></>) : null}
          <dt>Status</dt><dd><b>{ps.status}</b></dd>
        </dl>
      </div>

      <section className="doc-bill">
        <span className="k">Bill to</span>
        <strong>{c ? c.full_name || (c.instagram ? `@${c.instagram}` : c.code) : "—"}</strong>
        {c ? <span>{[c.instagram ? `@${c.instagram}` : "", c.phone, c.email].filter(Boolean).join("  ·  ")}</span> : null}
        {c ? <span>{[c.address, c.area, ps.country === UAE ? "UAE" : ps.country].filter(Boolean).join(", ")}</span> : null}
        <span className="fine">{c ? `Buyer ${c.code} · ` : ""}{ps.delivery === "Pickup" ? "Pickup" : "Courier delivery"} · pays by {ps.paysBy}</span>
      </section>

      <table className="doc-lots">
        <thead>
          <tr><th>Watch</th><th>Year</th><th>Box &amp; papers</th><th className="n">Price (AED)</th></tr>
        </thead>
        <tbody>
          {ps.items.map(i => (
            <tr key={i.id}>
              <td>
                {`${i.brand} ${i.model}`.trim() || i.description || "Watch"}
                {i.reference ? <small> · ref {i.reference}</small> : null}
                {i.serial ? <small> · serial {i.serial}</small> : null}
                {i.description && (i.brand || i.model) ? <small><br />{i.description}</small> : null}
              </td>
              <td>{i.year}</td>
              <td>{i.box_papers}</td>
              <td className="n">{amt(i.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="doc-foot">
        <div className="doc-pay">
          {cancelled ? (
            <p><b>This sale was cancelled.</b>{ps.balance < -0.005 ? ` AED ${amt(-ps.balance)} will be refunded.` : ""}</p>
          ) : !paid && ps.paysBy !== COD ? (
            <>
              <span className="k">How to pay</span>
              {s.bank_iban ? (
                <p>
                  <b>Bank transfer: AED {amt(ps.balance)}</b><br />
                  {s.bank_name}<br />
                  {s.bank_account ? <>Account name: {s.bank_account}<br /></> : null}
                  IBAN: <span className="mono">{s.bank_iban}</span>
                  {s.bank_swift ? <> · SWIFT {s.bank_swift}</> : null}<br />
                  Reference: <span className="mono">{ps.no}</span>
                </p>
              ) : null}
              <p><b>Card: AED {amt(ps.cardAmount)}</b> (includes the {pctText(ps.cardRate)} {ps.cardIntl ? "international " : ""}card fee). Ask us on WhatsApp for a secure card link.</p>
              <p className="fine">Tabby or Tamara: ask us on WhatsApp.</p>
            </>
          ) : ps.paysBy === COD && !paid ? (
            <p><b>Cash on delivery:</b> please have AED {amt(ps.balance)} ready for the courier.</p>
          ) : (
            <p><b>Paid in full. Thank you!</b></p>
          )}
          {ps.note ? <p className="doc-note">{ps.note}</p> : null}
        </div>
        <table className="doc-totals">
          <tbody>
            <tr><td>{ps.items.length === 1 ? "Watch" : "Watches"}</td><td className="n">{amt(ps.subtotal)}</td></tr>
            <tr><td>{ps.delivery === "Pickup" ? "Delivery: pickup" : `Delivery (${ps.country === UAE ? "UAE" : ps.country})`}</td><td className="n">{ps.feeMissing ? "to be confirmed" : amt(ps.deliveryFee)}</td></tr>
            {ps.cod ? <tr><td>Cash on delivery charge</td><td className="n">{amt(ps.cod)}</td></tr> : null}
            {ps.extra ? <tr><td>{ps.extra_label || "Other charges"}</td><td className="n">{amt(ps.extra)}</td></tr> : null}
            {ps.discount ? <tr><td>Discount</td><td className="n">−{amt(ps.discount)}</td></tr> : null}
            {ps.vat ? <tr><td>VAT {s.vat_sales_pct}%</td><td className="n">{amt(ps.vat)}</td></tr> : null}
            {ps.cardFee ? <tr><td>Card payment fee</td><td className="n">{amt(ps.cardFee)}</td></tr> : null}
            <tr className="tot"><td>Total (AED)</td><td className="n">{amt(ps.total)}</td></tr>
            {ps.paid ? <tr><td>Already paid</td><td className="n">−{amt(ps.paid)}</td></tr> : null}
            <tr className="tot"><td>{ps.balance < 0 ? "To refund" : "Balance due"}</td><td className="n">{amt(Math.abs(ps.balance))}</td></tr>
          </tbody>
        </table>
      </div>
      {s.inv_terms ? <p className="doc-terms">{s.inv_terms}</p> : null}
    </article>
  );
}
