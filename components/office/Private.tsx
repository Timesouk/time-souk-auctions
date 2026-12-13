"use client";
// Private sales (outside the auctions): starting one, its details, the watches on it, money, delivery, paying consignors.
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ConfirmButton, Msg, useAction } from "@/components/admin/ui";
import {
  addPrivateItem, createPrivateCardLink, createPrivateSale, deletePrivatePayment, deletePrivateSale, markPrivateSellerPaid, recordPrivatePayment,
  removePrivateItem, savePrivateDetails, setPrivateCancelled, setPrivateDelivery, undoPrivateSellerPaid, updatePrivateItem,
  type PrivateDetails
} from "@/app/(admin)/admin/office/private-actions";
import { PAY_METHODS, RECORD_METHODS, type MessageOverrides, type OfficeSettings } from "@/lib/office/types";
import { Wording, cardLinkMessage, type Code } from "@/lib/office/messages";
import { WaButton } from "./Wa";

const today = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

export type BuyerOption = { code: string; label: string };

/** Start a private sale: the buyer and the day. Opens the new sale. */
export function NewPrivateSale({ buyers }: { buyers: BuyerOption[] }) {
  const router = useRouter();
  const [buyer, setBuyer] = useState("");
  const [date, setDate] = useState(today());
  const { pending, msg, run } = useAction();
  return (
    <form
      className="stack"
      style={{ gap: 10 }}
      onSubmit={e => {
        e.preventDefault();
        run(() => createPrivateSale({ buyer, sale_date: date }), r => r.ok && r.id && router.push(`/admin/office/private/${r.id}`));
      }}
    >
      <div className="form-grid tight">
        <label className="field wide">Buyer
          <input list="ps-buyers" placeholder="Type a name, @handle or B0012" value={buyer} onChange={e => setBuyer(e.target.value)} autoComplete="off" />
        </label>
        <label className="field">Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      </div>
      <datalist id="ps-buyers">{buyers.map(b => <option key={b.code} value={b.label} />)}</datalist>
      <div className="row">
        <button className="btn pri" disabled={pending || !buyer.trim()}>{pending ? "Starting…" : "Start the sale"}</button>
        <a className="fine" href="/admin/office/buyers">New buyer? Add them on Buyers first.</a>
      </div>
      <Msg r={msg} />
    </form>
  );
}

/** Buyer, date, delivery, payment and charges. */
export function PrivateDetailsForm({ value, buyers, intlNote }: { value: PrivateDetails; buyers: BuyerOption[]; intlNote: string }) {
  const [v, setV] = useState<PrivateDetails>(value);
  const { pending, msg, run } = useAction();
  const f = (k: keyof PrivateDetails) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  return (
    <form
      className="stack"
      style={{ gap: 10 }}
      onSubmit={e => {
        e.preventDefault();
        run(() => savePrivateDetails(v));
      }}
    >
      <span className="k">Details</span>
      <div className="form-grid tight">
        <label className="field wide">Buyer<input list="ps-buyers-edit" {...f("buyer")} autoComplete="off" /></label>
        <label className="field">Date of sale<input type="date" {...f("sale_date")} /></label>
        <label className="field">Pay by<input type="date" {...f("due_on")} /></label>
        <label className="field">Delivery
          <select {...f("delivery")}><option value="">Buyer&apos;s usual</option><option>Courier</option><option>Pickup</option></select>
        </label>
        <label className="field">Pays by
          <select {...f("pays_by")}><option value="">Buyer&apos;s usual</option>{PAY_METHODS.map(m => <option key={m}>{m}</option>)}</select>
        </label>
        <label className="field">Delivery fee (AED)<input inputMode="decimal" placeholder="Empty = standard fee" {...f("delivery_fee")} /></label>
        <label className="field">Card fee
          <select {...f("card_scope")}><option value="">From buyer&apos;s country</option><option value="local">UAE card</option><option value="intl">International card</option></select>
        </label>
        <label className="field">Discount (AED)<input inputMode="decimal" {...f("discount")} /></label>
        <label className="field">Extra charge (AED)<input inputMode="decimal" {...f("extra")} /></label>
        <label className="field">Extra charge label<input placeholder="Other charges" {...f("extra_label")} /></label>
        <label className="field wide">Note printed on the invoice<input {...f("note")} /></label>
      </div>
      <datalist id="ps-buyers-edit">{buyers.map(b => <option key={b.code} value={b.label} />)}</datalist>
      <p className="fine">{intlNote}</p>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save details"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

export type StockOption = { id: string; label: string; seller: string; fee: string };
export type SellerOption = { code: string; label: string };

/** Add a watch: from Intake (a consignor's, in stock), our own, or a consignor's watch that isn't on Intake. */
export function AddPrivateItem({ no, stock, consignors, ownSellers }: { no: string; stock: StockOption[]; consignors: SellerOption[]; ownSellers: SellerOption[] }) {
  const blank = { brand: "", model: "", reference: "", serial: "", year: "", box_papers: "", description: "", price: "", cost: "", seller_net: "", fee_pct: "", seller: "", intake_item_id: "" };
  const [source, setSource] = useState<"intake" | "own" | "consign">(stock.length ? "intake" : "own");
  const [v, setV] = useState(blank);
  const { pending, msg, run } = useAction();
  const f = (k: keyof typeof blank) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  const picked = stock.find(s => s.id === v.intake_item_id);
  return (
    <form
      className="stack"
      style={{ gap: 10 }}
      onSubmit={e => {
        e.preventDefault();
        run(() => addPrivateItem({ ...v, no, source }), r => r.ok && setV(blank));
      }}
    >
      <span className="k">Add a watch</span>
      <div className="chips" role="group" aria-label="Whose watch">
        <button type="button" className="chip" aria-pressed={source === "intake"} onClick={() => setSource("intake")}>From intake <small>{stock.length}</small></button>
        <button type="button" className="chip" aria-pressed={source === "own"} onClick={() => setSource("own")}>Our own stock</button>
        <button type="button" className="chip" aria-pressed={source === "consign"} onClick={() => setSource("consign")}>A consignor&apos;s watch</button>
      </div>
      {source === "intake" ? (
        stock.length ? (
          <div className="form-grid tight">
            <label className="field wide">Watch in stock (consigned)
              <select {...f("intake_item_id")}>
                <option value="">Choose…</option>
                {stock.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
          </div>
        ) : <p className="fine">No consigned watches in stock on Intake.</p>
      ) : (
        <div className="form-grid tight">
          {source === "consign" ? (
            <label className="field">Consignor
              <select {...f("seller")}><option value="">Choose…</option>{consignors.map(s => <option key={s.code} value={s.code}>{s.label}</option>)}</select>
            </label>
          ) : ownSellers.length > 1 ? (
            <label className="field">Own stock of
              <select {...f("seller")}>{ownSellers.map(s => <option key={s.code} value={s.code}>{s.label}</option>)}</select>
            </label>
          ) : null}
          <label className="field">Brand<input {...f("brand")} /></label>
          <label className="field">Model<input {...f("model")} /></label>
          <label className="field">Reference<input {...f("reference")} /></label>
          <label className="field">Serial<input {...f("serial")} /></label>
          <label className="field">Year<input {...f("year")} /></label>
          <label className="field">Box &amp; papers<input placeholder="Full set" {...f("box_papers")} /></label>
          <label className="field wide">Description (optional)<input {...f("description")} /></label>
        </div>
      )}
      <div className="form-grid tight">
        <label className="field">Price to the buyer (AED)<input inputMode="decimal" {...f("price")} required /></label>
        {source === "own" ? (
          <label className="field">What it cost us (AED)<input inputMode="decimal" {...f("cost")} /></label>
        ) : (
          <>
            <label className="field">Agreed for the seller (AED)<input inputMode="decimal" placeholder="Empty = their usual fee" {...f("seller_net")} /></label>
            <label className="field">Or our fee %<input inputMode="decimal" placeholder={picked?.fee || "Seller's usual"} {...f("fee_pct")} disabled={!!v.seller_net.trim()} /></label>
          </>
        )}
      </div>
      {source !== "own" ? <p className="fine">Type what the seller gets if you agreed an amount; otherwise their usual fee is taken off the price (the same rule as auctions).</p> : null}
      <div className="row"><button className="btn pri" disabled={pending || (source === "intake" && !v.intake_item_id)}>{pending ? "Adding…" : "Add to the sale"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

export type ItemRow = {
  id: string; title: string; type: "Own stock" | "Consignment"; seller: string; price: number; cost: number | null; seller_net: number | null; fee_pct: number | null;
  fee: number; net: number; feeText: string; description: string; paid: boolean; intake: string;
};

/** One watch on the sale: change its price, cost or the seller's amount, or take it off. */
export function PrivateItemEditor({ item, locked }: { item: ItemRow; locked: boolean }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ price: String(item.price), cost: item.cost == null ? "" : String(item.cost), seller_net: item.seller_net == null ? "" : String(item.seller_net), fee_pct: item.fee_pct == null ? "" : String(item.fee_pct), description: item.description });
  const { pending, msg, run } = useAction();
  const f = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }) });
  if (locked) return null;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="btn sm" onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? "Close" : "Change"}</button>
        <ConfirmButton label="Remove" confirm={item.intake ? "Remove? It goes back in stock" : "Remove from the sale?"} className="btn sm danger" disabled={pending} onConfirm={() => run(() => removePrivateItem(item.id))} />
      </div>
      {open ? (
        <form
          className="form-grid tight"
          onSubmit={e => {
            e.preventDefault();
            run(() => updatePrivateItem({ id: item.id, ...v }), r => r.ok && setOpen(false));
          }}
        >
          <label className="field">Price (AED)<input inputMode="decimal" {...f("price")} /></label>
          {item.type === "Own stock" ? (
            <label className="field">Cost (AED)<input inputMode="decimal" {...f("cost")} /></label>
          ) : (
            <>
              <label className="field">For the seller (AED)<input inputMode="decimal" placeholder="Empty = their fee" {...f("seller_net")} /></label>
              <label className="field">Or fee %<input inputMode="decimal" placeholder="Seller's usual" {...f("fee_pct")} disabled={!!v.seller_net.trim()} /></label>
            </>
          )}
          <label className="field wide">Description<input {...f("description")} /></label>
          <div className="row"><button className="btn sm pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
        </form>
      ) : null}
      <Msg r={msg} />
    </div>
  );
}

/** Record money in (or a refund). */
export function PrivatePaymentForm({ no, balance, method, refund }: { no: string; balance: number; method: string; refund?: boolean }) {
  const [v, setV] = useState({ kind: refund ? "Refund" : "Payment", method, amount: balance > 0 ? String(balance) : "", entry_date: today(), reference: "", notes: "" });
  const { pending, msg, run } = useAction();
  const f = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  return (
    <form
      className="stack"
      style={{ gap: 10 }}
      onSubmit={e => {
        e.preventDefault();
        run(() => recordPrivatePayment({ ...v, no }));
      }}
    >
      <span className="k">{refund ? `Refund · AED ${money(balance)} to give back` : `Record payment · balance AED ${money(balance)}`}</span>
      <div className="form-grid tight">
        <label className="field">Amount (AED)<input inputMode="decimal" {...f("amount")} /></label>
        <label className="field">Method<select {...f("method")}>{RECORD_METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
        <label className="field">Date<input type="date" {...f("entry_date")} /></label>
        <label className="field">Reference<input placeholder="Transfer ref, receipt no." {...f("reference")} /></label>
      </div>
      <div className="row"><button className="btn pri" disabled={pending}>{pending ? "Saving…" : refund ? "Record refund" : "Record payment"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

export function DeletePrivatePayment({ id }: { id: string }) {
  const { pending, msg, run } = useAction();
  return (
    <>
      <ConfirmButton label="Remove" confirm="Remove this payment?" className="btn sm danger" disabled={pending} onConfirm={() => run(() => deletePrivatePayment(id))} />
      {msg && !msg.ok ? <Msg r={msg} /> : null}
    </>
  );
}

/** Make a Ziina link for the balance, then send it on WhatsApp. */
export function PrivateCardLink({ no, phone, name, code, cardAmount, rate, settings, overrides }: {
  no: string; phone: string; name: string; code: Code; cardAmount: number; rate: number; settings: OfficeSettings; overrides: MessageOverrides;
}) {
  const [url, setUrl] = useState("");
  const { pending, msg, run } = useAction();
  const text = useMemo(
    () => (url ? cardLinkMessage(new Wording(settings, overrides), { code, name, kind: "Invoice", invoice: no, lots: "", watch: "", nLots: 0, cardAmount, link: url, due: null, now: Date.now(), rate }) : ""),
    [url, settings, overrides, code, name, no, cardAmount, rate]
  );
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row">
        <button type="button" className="btn" disabled={pending} onClick={() => run(() => createPrivateCardLink(no), r => r.ok && r.id && setUrl(r.id))}>
          {pending ? "Making…" : "Make a card link"}
        </button>
        {url ? <WaButton label="Send link on WhatsApp" className="btn pri" phone={phone} text={text} mode={settings.wa_mode} log={{ ref: no, name, total: null, balance: null, kind: "Card link", link: url }} /> : null}
      </div>
      {url ? <p className="fine mono" style={{ wordBreak: "break-all" }}>{url}</p> : null}
      <Msg r={msg} />
    </div>
  );
}

export function PrivateDeliveryForm({ no, status, date, courier, pickup }: { no: string; status: string; date: string; courier: string; pickup: boolean }) {
  const [v, setV] = useState({ status, date: date || today(), courier });
  const { pending, msg, run } = useAction();
  const steps = pickup ? ["", "Packed", "Collected"] : ["", "Packed", "With courier", "Delivered"];
  return (
    <form
      className="stack"
      style={{ gap: 10 }}
      onSubmit={e => {
        e.preventDefault();
        run(() => setPrivateDelivery({ no, ...v }));
      }}
    >
      <span className="k">Delivery</span>
      <div className="chips" role="group" aria-label="Delivery status">
        {steps.map(s => <button key={s || "none"} type="button" className="chip" aria-pressed={v.status === s} onClick={() => setV({ ...v, status: s })}>{s || "Not sent"}</button>)}
      </div>
      <div className="form-grid tight">
        {v.status === "Delivered" || v.status === "Collected" ? <label className="field">On<input type="date" value={v.date} onChange={e => setV({ ...v, date: e.target.value })} /></label> : null}
        {!pickup ? <label className="field wide">Courier / AWB<input value={v.courier} onChange={e => setV({ ...v, courier: e.target.value })} /></label> : null}
      </div>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save delivery"}</button></div>
      <Msg r={msg} />
    </form>
  );
}

/** Cancel (or open again), or delete a sale started by mistake. Admin. */
export function PrivateSaleAdmin({ no, cancelled, canDelete }: { no: string; cancelled: boolean; canDelete: boolean }) {
  const router = useRouter();
  const { pending, msg, run } = useAction();
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className="k">{cancelled ? "Cancelled" : "Cancel or delete"}</span>
      <div className="row">
        {cancelled ? (
          <ConfirmButton label="Open the sale again" confirm="Open it again?" disabled={pending} onConfirm={() => run(() => setPrivateCancelled(no, false))} />
        ) : (
          <ConfirmButton label="Cancel this sale" confirm="Cancel it? Intake watches go back in stock" className="btn sm danger" disabled={pending} onConfirm={() => run(() => setPrivateCancelled(no, true))} />
        )}
        {canDelete ? (
          <ConfirmButton label={`Delete ${no}`} confirm={`Delete ${no} for good?`} className="btn sm danger" disabled={pending}
            onConfirm={() => run(() => deletePrivateSale(no), r => r.ok && router.push("/admin/office/private"))} />
        ) : null}
      </div>
      <p className="fine">{canDelete ? "Delete is for a sale started by mistake (no payments)." : "A sale with payments can be cancelled, then refunded."}</p>
      <Msg r={msg} />
    </div>
  );
}

export type PayoutRow = { id: string; sale: string; title: string; price: number; net: number; payout: string; paidOn: string | null; ref: string };

/** On a seller's page: tick the private-sale watches paid for, mark them paid; undo (admin). */
export function PrivatePayouts({ rows, accounts, defaultAccount, admin }: { rows: PayoutRow[]; accounts: { code: string; name: string }[]; defaultAccount: string; admin: boolean }) {
  const open = rows.filter(r => !r.paidOn);
  const [ticked, setTicked] = useState<string[]>(open.filter(r => r.payout === "Due to seller").map(r => r.id));
  const [v, setV] = useState({ date: today(), account: defaultAccount, ref: "" });
  const { pending, msg, run } = useAction();
  const total = rows.filter(r => ticked.includes(r.id)).reduce((t, r) => t + r.net, 0);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="tbl-wrap">
        <table>
          <thead><tr><th /><th>Sale</th><th>Watch</th><th className="n">Sold for</th><th className="n">Their share</th><th>Paid to them</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <td>{!r.paidOn ? <input type="checkbox" aria-label={`Pay ${r.title}`} checked={ticked.includes(r.id)} onChange={e => setTicked(t => (e.target.checked ? [...t, r.id] : t.filter(x => x !== r.id)))} /> : null}</td>
                <td className="mono nowrap"><a href={`/admin/office/private/${r.sale}`}>{r.sale}</a></td>
                <td>{r.title}</td>
                <td className="n">{money(r.price)}</td>
                <td className="n"><b>{money(r.net)}</b></td>
                <td>
                  {r.paidOn ? (
                    <span className="row" style={{ gap: 6 }}>
                      <span className="pill ok">Paid {r.paidOn}</span>
                      {r.ref ? <small className="fine">{r.ref}</small> : null}
                      {admin ? <ConfirmButton label="Undo" confirm="Undo this payout?" disabled={pending} onConfirm={() => run(() => undoPrivateSellerPaid(r.id))} /> : null}
                    </span>
                  ) : (
                    <span className={`pill ${r.payout === "Due to seller" ? "warn" : ""}`}>{r.payout === "Due to seller" ? "Due now" : "When the buyer pays"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open.length ? (
        <form
          className="stack"
          style={{ gap: 8 }}
          onSubmit={e => {
            e.preventDefault();
            run(() => markPrivateSellerPaid({ item_ids: ticked, ...v }), r => r.ok && setTicked([]));
          }}
        >
          <div className="form-grid tight">
            <label className="field">Paid on<input type="date" value={v.date} onChange={e => setV({ ...v, date: e.target.value })} /></label>
            <label className="field">Paid from
              <select value={v.account} onChange={e => setV({ ...v, account: e.target.value })}>{accounts.map(a => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select>
            </label>
            <label className="field">Reference<input value={v.ref} onChange={e => setV({ ...v, ref: e.target.value })} /></label>
          </div>
          <div className="row">
            <button className="btn pri" disabled={pending || !ticked.length}>{pending ? "Saving…" : `Mark AED ${money(total)} paid`}</button>
          </div>
        </form>
      ) : null}
      <Msg r={msg} />
    </div>
  );
}
