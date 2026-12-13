import Link from "next/link";
import { loadOffice } from "@/lib/office/load";
import { amt, r2 } from "@/lib/office/engine";
import { dateText } from "@/lib/office/messages";
import { privateMessages } from "@/lib/office/view";
import { COD, INTL_CARD_METHOD } from "@/lib/office/types";
import { Pill, SetupNeeded } from "@/components/office/bits";
import { PrivateDoc } from "@/components/office/PrivateDoc";
import { WaButton } from "@/components/office/Wa";
import { CopyButton, PrintButton } from "@/components/office/forms";
import {
  AddPrivateItem, DeletePrivatePayment, PrivateCardLink, PrivateDeliveryForm, PrivateDetailsForm, PrivateItemEditor, PrivatePaymentForm, PrivateSaleAdmin
} from "@/components/office/Private";
import { ziinaReady } from "@/lib/payments/ziina";
import { getStaff } from "@/lib/staff";
import { IS_PREVIEW } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function PrivateSalePage({ params }: { params: Promise<{ no: string }> }) {
  const { no } = await params;
  const o = await loadOffice().catch((e: Error) => e);
  if (o instanceof Error) return <SetupNeeded error={o.message} />;
  const ref = decodeURIComponent(no).toUpperCase();
  const ps = o.private.byNo.get(ref);
  if (!ps) {
    return (
      <div className="stack">
        <h1 className="disp">{ref}</h1>
        <p className="alert">There&apos;s no private sale with this number.</p>
        <Link href="/admin/office/private">All private sales</Link>
      </div>
    );
  }
  const staff = IS_PREVIEW ? null : await getStaff();
  const admin = IS_PREVIEW || staff?.role === "admin";
  const s = o.data.settings;
  const c = ps.customer;
  const who = c ? c.full_name || (c.instagram ? `@${c.instagram}` : c.code) : "No buyer";
  const m = privateMessages(o, ps);
  const cancelled = ps.state === "cancelled";
  // the sale as stored (empty fields = the buyer's usual / the standard fee)
  const raw = o.data.private?.sales.find(x => x.id === ps.id);
  const sent = o.data.sent.filter(x => x.ref === ps.no).sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  const n = (v: number | null | undefined) => (v == null ? "" : String(v));
  const buyers = o.data.customers
    .filter(x => !x.demo)
    .map(x => ({ code: x.code, label: [x.code, x.full_name, x.instagram ? `@${x.instagram}` : ""].filter(Boolean).join(" · ") }));
  const stock = o.intake
    .filter(it => (it.status === "In stock" || /: in stock$/.test(it.status)) && it.seller && !it.seller.demo && it.seller.kind !== "own")
    .map(it => ({
      id: it.id, label: `${it.item_id} · ${`${it.brand} ${it.model}`.trim()}${it.reference ? ` (${it.reference})` : ""} · ${it.seller!.code}`,
      seller: it.seller!.code, fee: it.fee_pct != null ? `${it.fee_pct}% (intake)` : it.seller!.fee_pct != null ? `${it.seller!.fee_pct}% (seller)` : `${s.fee_pct}% (standard)`
    }));
  const consignors = o.data.sellers.filter(x => x.kind !== "own" && !x.demo).map(x => ({ code: x.code, label: `${x.code} · ${x.name}` }));
  const ownSellers = o.data.sellers.filter(x => x.kind === "own" && !x.demo).map(x => ({ code: x.code, label: `${x.code} · ${x.name}` }));
  const intlNote = `Delivery is standard unless typed: UAE AED ${amt(s.uae_fee)}${s.intl_fee != null ? `, outside the UAE AED ${amt(s.intl_fee)}` : "; outside the UAE type it here"}. Card fee: ${s.card_fee_pct}% UAE cards, ${s.card_fee_intl_pct}% international (from the buyer's country unless chosen).`;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="adm-head no-print">
        <div>
          <h1 className="disp">{ps.no}</h1>
          <p className="fine">
            Private sale · {c ? <Link href={`/admin/office/buyers/${c.code}`}>{who}</Link> : who} · {dateText(ps.sale_date, "EN")} · <Pill s={ps.overdue ? "Overdue" : ps.status} />
          </p>
        </div>
        <div className="row">
          {c?.phone && ps.items.length && !cancelled ? (
            <WaButton label={sent.some(x => x.kind === "Invoice") ? "Resend invoice" : "Send invoice on WhatsApp"} className="btn pri" phone={c.phone} text={m.invoice} mode={s.wa_mode}
              log={{ ref: ps.no, name: who, total: ps.total, balance: ps.balance, kind: "Invoice", link: "" }} />
          ) : null}
          <PrintButton />
          <CopyButton text={m.url} label="Copy buyer's link" />
          <Link className="btn sm" href="/admin/office/private">All private sales</Link>
        </div>
      </div>
      {c && !c.phone ? <p className="alert no-print">No WhatsApp number for this buyer yet: <Link href={`/admin/office/buyers/${c.code}`}>add it on their page</Link>.</p> : null}
      {ps.feeMissing ? <p className="alert no-print">Delivery outside the UAE: type the delivery fee under Details before sending.</p> : null}
      {cancelled ? <p className="alert no-print">This sale is cancelled{ps.balance < -0.005 ? `: AED ${amt(-ps.balance)} was paid and is still to refund` : ""}.</p> : null}

      <section className="panel-card no-print">
        <h2 className="h-sec">Watches on this sale</h2>
        {ps.items.length ? (
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr><th>Watch</th><th>Whose</th><th className="n">Price</th><th className="n">Our fee / profit</th><th className="n">Seller gets</th><th>Seller paid</th><th /></tr>
              </thead>
              <tbody>
                {ps.items.map(i => (
                  <tr key={i.id}>
                    <td>
                      {i.title}
                      {i.intake_item_id ? <small className="sub">From intake {o.intake.find(x => x.id === i.intake_item_id)?.item_id}</small> : null}
                      {i.description ? <small className="sub">{i.description}</small> : null}
                    </td>
                    <td>{i.type === "Consignment" ? <Link href={`/admin/office/sellers/${i.seller?.code}#private`}>{i.seller?.code} · {i.seller?.name}</Link> : "Our own stock"}</td>
                    <td className="n">{amt(i.price)}</td>
                    <td className="n">
                      {amt(i.profit)}
                      <small className="sub">
                        {i.type === "Own stock" ? (i.cost != null ? `cost ${amt(i.cost)}` : "cost not typed") : i.feeFrom === "agreed" ? "agreed amount" : `${i.feePct ?? 0}% fee`}
                      </small>
                    </td>
                    <td className="n">{i.type === "Consignment" ? <b>{amt(i.net)}</b> : "—"}</td>
                    <td>{i.type === "Consignment" ? <Pill s={i.payout === "Paid" ? `Paid ${i.seller_paid_on}` : i.payout} /> : ""}</td>
                    <td>
                      <PrivateItemEditor
                        locked={cancelled || !!i.seller_paid_on}
                        item={{
                          id: i.id, title: i.title, type: i.type, seller: i.seller?.code || "", price: i.price, cost: i.cost, seller_net: i.seller_net, fee_pct: i.fee_pct,
                          fee: i.fee, net: i.net, feeText: "", description: i.description, paid: !!i.seller_paid_on, intake: i.intake_item_id || ""
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="fine">No watches yet: add the first one below.</p>}
        {!cancelled ? (
          <details className="panel-card" open={!ps.items.length}>
            <summary>Add a watch</summary>
            <AddPrivateItem no={ps.no} stock={stock} consignors={consignors} ownSellers={ownSellers} />
          </details>
        ) : null}
      </section>

      <div className="inv-layout">
        <PrivateDoc ps={ps} s={s} />
        <aside className="stack no-print" style={{ gap: 14 }}>
          {!cancelled && ps.balance > 0.005 && ps.paysBy !== COD && !ps.demo ? (
            <div className="panel-card">
              <span className="k">Card payment link · AED {amt(ps.cardAmount)} incl. {r2(ps.cardRate * 100)}% {ps.cardIntl ? "international" : "UAE"} card fee</span>
              {m.link ? <p className="fine">A link for this amount is already open; it&apos;s in the invoice message.</p> : null}
              {ziinaReady() ? (
                <PrivateCardLink no={ps.no} phone={c?.phone || ""} name={c?.full_name || ""} code={m.code} cardAmount={ps.cardAmount} rate={ps.cardRate} settings={s} overrides={o.data.messages} key={ps.cardAmount} />
              ) : <p className="fine">Ziina isn&apos;t connected to the website yet (ZIINA_API_KEY in Vercel): make the link in the Ziina app and record the payment below when it&apos;s paid.</p>}
              <p className="fine">Change UAE / international under Details (Card fee).</p>
            </div>
          ) : null}
          {ps.balance > 0.005 ? (
            <div className="panel-card">
              <PrivatePaymentForm no={ps.no} balance={ps.balance} method={ps.cardIntl && ps.paysBy === "Card link (Ziina)" ? INTL_CARD_METHOD : ps.paysBy} key={`p${ps.balance}`} />
            </div>
          ) : null}
          {ps.balance < -0.005 ? (
            <div className="panel-card">
              <PrivatePaymentForm no={ps.no} balance={-ps.balance} method={ps.payments.filter(p => p.kind === "Payment").pop()?.method || "Bank transfer"} refund key={`r${ps.balance}`} />
            </div>
          ) : null}
          {!cancelled && ps.items.length ? (
            <div className="panel-card">
              <PrivateDeliveryForm no={ps.no} status={ps.delivery_status} date={ps.delivered_on || ""} courier={ps.courier} pickup={ps.delivery === "Pickup"} />
            </div>
          ) : null}
          <div className="panel-card">
            <PrivateDetailsForm
              intlNote={intlNote}
              buyers={buyers}
              value={{
                no: ps.no, buyer: c ? [c.code, c.full_name, c.instagram ? `@${c.instagram}` : ""].filter(Boolean).join(" · ") : "", sale_date: ps.sale_date,
                delivery: raw?.delivery || "", pays_by: raw?.pays_by || "", delivery_fee: n(raw?.delivery_fee), discount: n(raw?.discount), extra: n(raw?.extra),
                extra_label: ps.extra_label, due_on: ps.due_on || "", note: ps.note, card_scope: ps.cardScope
              }}
            />
          </div>
          <div className="panel-card">
            <span className="k">Payments on this sale</span>
            {ps.payments.length ? (
              <div className="tbl-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Type</th><th>Method</th><th className="n">Amount</th><th /></tr></thead>
                  <tbody>
                    {ps.payments.map(p => (
                      <tr key={p.id}>
                        <td className="nowrap">{p.entry_date}</td>
                        <td>{p.kind}</td>
                        <td>{p.method}{p.reference ? <small className="sub">{p.reference}</small> : null}{p.cardFee ? <small className="sub">incl. card fee {amt(p.cardFee)}</small> : null}</td>
                        <td className="n">{p.kind === "Refund" ? "−" : ""}{amt(p.amount)}</td>
                        <td>{admin ? <DeletePrivatePayment id={p.id} /> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="fine">None yet.</p>}
          </div>
          <div className="panel-card">
            <span className="k">Sent on WhatsApp</span>
            {sent.length ? (
              <ul className="plain">
                {sent.map(x => <li key={x.id}><span className="mono">{new Date(Date.parse(x.sent_at) + 4 * 3600e3).toISOString().slice(0, 16).replace("T", " ")}</span> · {x.kind}</li>)}
              </ul>
            ) : <p className="fine">Not sent yet.</p>}
          </div>
          {admin ? (
            <div className="panel-card">
              <PrivateSaleAdmin no={ps.no} cancelled={cancelled} canDelete={!ps.payments.length && !ps.items.some(i => i.seller_paid_on)} />
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
