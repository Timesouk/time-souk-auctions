import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { JoinFlow } from "@/components/site/JoinFlow";
import { AccountForm, PasswordForm, SignOutButton } from "@/components/site/AccountParts";
import { getMyStatus, getSettings } from "@/lib/data";
import { serverClient } from "@/lib/supabase/server";
import { getDict, isLocale } from "@/lib/i18n/dict";
import { isPure, lotPath } from "@/lib/auction";
import { dateShort, money, pad2 } from "@/lib/format";
import { safeNext } from "@/lib/next-path";
import { IS_PREVIEW } from "@/lib/env";
import { loadOffice } from "@/lib/office/load";
import { signRef } from "@/lib/office/links";
import type { InvoiceStatus } from "@/lib/office/engine";
import type { Locale } from "@/lib/types";
import { adminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getDict(locale).account.title, robots: { index: false } } : {};
}

type BidLot = { id: string; lot_number: number; brand: string; model: string; current_bid: number | null; leader_paddle: number | null; ends_at: string | null; no_reserve: boolean; reserve_met: boolean; made_pure: boolean; auctions: { number: number } | null };
type Purchase = { no: string; date: string; where: string; items: string[]; total: number; balance: number; state: "paid" | "part" | "unpaid" | "refund" | "cod" | "cancelled" };

const INVOICE_STATE: Record<InvoiceStatus, Purchase["state"]> = {
  Paid: "paid", "Paid – fee to add": "paid", "Refund due": "refund", "Deposit paid": "part", "Part paid": "part", "COD – collect": "cod", Unpaid: "unpaid"
};
const PILL: Record<Purchase["state"], string> = { paid: "ok", part: "warn", unpaid: "warn", refund: "st-block", cod: "st-block", cancelled: "st-unsold" };

/** This buyer's back-office records: invoices from every auction (Instagram or website), private sales and deposits. */
async function buyerRecords(profileId: string, locale: Locale) {
  const t = getDict(locale).account;
  const [o, { data: prof }] = await Promise.all([
    loadOffice().catch(() => null),
    adminClient().from("profiles").select("instagram, instagram_confirmed").eq("id", profileId).maybeSingle()
  ]);
  const c = o?.customers.find(x => x.profile_id === profileId && !x.demo);
  if (!o || !c) return null;
  // Until staff check the Instagram handle typed at sign-up, Instagram wins under that handle aren't shown here:
  // only invoices for lots this account won on the website itself.
  const handleChecked = !c.instagram || !!prof?.instagram_confirmed || prof?.instagram !== c.instagram;
  const purchases: Purchase[] = [
    ...o.invoices.filter(i => i.customer.id === c.id && !i.demo && (handleChecked || i.lots.every(l => l.leader_id === profileId))).map(i => ({
      no: i.no,
      date: i.auction?.sale_date || "",
      where: t.auctionN(i.auctionNo),
      items: i.lots.map(l => `${l.key} · ${[l.brand, l.model].filter(Boolean).join(" ")}`),
      total: i.total,
      balance: Math.max(0, i.balance),
      state: INVOICE_STATE[i.status] || "unpaid"
    })),
    ...(o.private.ready ? o.private.sales : [])
      .filter(s => s.customer?.id === c.id && !s.demo && s.status !== "No items")
      .map(s => ({
        no: s.no,
        date: s.sale_date,
        where: t.privateSale,
        items: s.items.map(it => [it.brand, it.model].filter(Boolean).join(" ")),
        total: s.total,
        balance: Math.max(0, s.balance),
        state: (s.status === "Cancelled" ? "cancelled" : s.status === "Paid" ? "paid" : s.status === "Part paid" ? "part" : s.status === "Refund due" ? "refund" : "unpaid") as Purchase["state"]
      }))
  ].sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no));
  const deposits = o.ledger.filter(e => e.customer_id === c.id && e.kind === "Deposit" && !e.demo).slice().reverse();
  return { code: c.code, held: c.depositHeld, used: c.depositsUsed, purchases, deposits };
}

export default async function AccountPage({ params, searchParams }: P) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const sp = await searchParams;
  if (IS_PREVIEW) redirect(`/${locale}/sign-in`);
  const me = await getMyStatus();
  if (!me) redirect(`/${locale}/sign-in?next=/${locale}/account`);
  const s = await getSettings();
  if (!me.verified && !me.suspended) {
    return (
      <div className="wrap narrow">
        <JoinFlow locale={locale} mode="account" next={safeNext(sp.next, `/${locale}`)} payDays={s.pay_days} />
      </div>
    );
  }

  const sb = (await serverClient())!;
  const { data: { user } } = await sb.auth.getUser();
  const [{ data: bids }, { data: maxes }, { data: invoices }, records] = await Promise.all([
    sb.from("bids").select("amount, lot_id, lots(id,lot_number,brand,model,current_bid,leader_paddle,ends_at,no_reserve,reserve_met,made_pure,auctions!lots_auction_id_fkey(number))").order("id", { ascending: false }).limit(300),
    sb.from("max_bids").select("lot_id, amount"),
    sb.from("invoices").select("id, number, amount, cod_fee, cod_requested_at, due_date, status, pay_token, lots(lot_number, brand, model)").neq("status", "void").order("created_at", { ascending: false }),
    user ? buyerRecords(user.id, locale) : Promise.resolve(null)
  ]);
  const maxBy = new Map((maxes || []).map(m => [m.lot_id as string, m.amount as number]));
  const seen = new Map<string, { lot: BidLot; mine: number }>();
  for (const b of (bids || []) as unknown as { amount: number; lot_id: string; lots: BidLot | null }[]) {
    if (!b.lots) continue;
    const cur = seen.get(b.lot_id);
    if (!cur || b.amount > cur.mine) seen.set(b.lot_id, { lot: b.lots, mine: b.amount });
  }
  const now = Date.now();
  const rows = [...seen.values()].map(({ lot, mine }) => {
    const closed = !!lot.ends_at && Date.parse(lot.ends_at) <= now;
    const leading = lot.leader_paddle === me.paddle;
    const state = closed ? (leading && isPure(lot) ? "won" : "lost") : leading ? "leading" : "outbid";
    return { lot, mine, state, max: maxBy.get(lot.id) };
  });
  const webInvoices = (invoices || []) as unknown as { id: string; number: string; amount: number; cod_fee: number | null; cod_requested_at: string | null; due_date: string; status: string; pay_token: string; lots: { lot_number: number; brand: string; model: string } | null }[];
  const ac = t.account;

  return (
    <>
      <section className="wrap pagehead">
        <span className="kick">{ac.title}</span>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <div className="row" style={{ gap: 28, alignItems: "flex-end" }}>
            <div>
              <span className="k">{ac.paddle}</span>
              <span className="paddle-big">{me.paddle}</span>
            </div>
            {records ? (
              <div>
                <span className="k">{ac.buyerCode}</span>
                <span className="paddle-big mono">{records.code}</span>
              </div>
            ) : null}
          </div>
          <SignOutButton locale={locale} label={t.nav.signOut} />
        </div>
      </section>

      <section className="wrap sec cols">
        <div className="block">
          <h2 className="h3">{ac.purchases}</h2>
          {!records ? (
            <p className="alert info">{ac.pendingMatch}</p>
          ) : records.purchases.length ? (
            <div className="tbl-wrap">
              <table>
                <tbody>
                  {records.purchases.map(p => (
                    <tr key={p.no}>
                      <td>
                        <span className="mono">{p.no}</span> <span className="fine">· {p.where}{p.date ? ` · ${dateShort(p.date, locale)}` : ""}</span>
                        {p.items.map(it => <div key={it} className="fine">{it}</div>)}
                      </td>
                      <td className="n">
                        {money(p.total, locale)}
                        {p.balance > 0.005 && p.state !== "paid" && p.state !== "cancelled" ? <><br /><span className="fine">{ac.balance(money(p.balance, locale))}</span></> : null}
                      </td>
                      <td>
                        <span className={`pill ${PILL[p.state]}`}>{ac.status[p.state]}</span>
                        {p.state !== "cancelled" ? <><br /><Link className="fine" href={`/${locale}/invoice/${signRef(p.no)}`}>{ac.viewInvoice}</Link></> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="fine">{ac.noPurchases}</p>}

          {rows.length ? (
            <>
              <h2 className="h3" style={{ marginTop: 18 }}>{ac.myBids}</h2>
              <div className="tbl-wrap">
                <table>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.lot.id}>
                        <td>
                          <Link href={lotPath(locale, r.lot.auctions?.number || 1, r.lot.lot_number)}>{t.common.lotN(pad2(r.lot.lot_number))} · {r.lot.brand} {r.lot.model}</Link>
                          {r.max ? <><br /><span className="fine">{ac.state.max(money(r.max, locale))}</span></> : null}
                        </td>
                        <td className="n">{money(r.lot.current_bid, locale)}</td>
                        <td><span className={`pill ${r.state === "leading" || r.state === "won" ? "ok" : r.state === "outbid" ? "warn" : "st-unsold"}`}>{ac.state[r.state as "leading" | "outbid" | "won" | "lost"]}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          {webInvoices.length ? (
            <>
              <h2 className="h3" style={{ marginTop: 18 }}>{ac.invoices}</h2>
              <div className="tbl-wrap">
                <table>
                  <tbody>
                    {webInvoices.map(inv => (
                      <tr key={inv.id}>
                        <td><span className="mono">{inv.number}</span><br />{inv.lots ? `${inv.lots.brand} ${inv.lots.model}` : ""}</td>
                        <td className="n">{money(inv.amount + (inv.cod_requested_at ? inv.cod_fee || 0 : 0), locale)}<br /><span className="fine">{inv.status === "paid" ? ac.paid : inv.cod_requested_at ? t.pay.cod : ac.due(dateShort(inv.due_date, locale))}</span></td>
                        <td>{inv.status === "paid" ? <span className="pill ok">{ac.paid}</span> : <Link className="btn sm pri" href={`/${locale}/pay/${inv.pay_token}`}>{ac.payNow}</Link>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>

        <div className="block">
          <h2 className="h3">{ac.deposit}</h2>
          {records ? (
            <div className="stack" style={{ gap: 10 }}>
              <div className="stats">
                <div><span className="k">{ac.depositHeld}</span><b>{money(records.held, locale)}</b></div>
                {records.used > 0.005 ? <div><span className="k">{ac.depositUsed}</span><b>{money(records.used, locale)}</b></div> : null}
              </div>
              <p className="fine">{ac.depositNote} <Link href={`/${locale}/terms`}>{ac.policyLink}</Link></p>
              <div><Link className="btn pri" href={`/${locale}/account/deposit`}>{ac.addDeposit}</Link></div>
              {records.deposits.length ? (
                <div className="tbl-wrap">
                  <table>
                    <tbody>
                      {records.deposits.map(e => (
                        <tr key={e.id}>
                          <td>{dateShort(e.entry_date, locale)}</td>
                          <td className="fine">{/ziina|card/i.test(e.method) ? "Card (Ziina)" : e.method}</td>
                          <td className="n">{money(e.amount - e.cardFee, locale)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="fine">{ac.noDeposits}</p>}
            </div>
          ) : <p className="fine">{t.dep.notReady}</p>}

          <h2 className="h3" style={{ marginTop: 18 }}>{ac.details}</h2>
          <ul className="checks">
            <li className={me.email_verified ? "" : "no"}>{ac.emailOk} · <span className="fine ltr">{me.email}</span></li>
            <li className={me.details_complete ? "" : "no"}>{ac.detailsOk}</li>
            <li className={me.terms_accepted ? "" : "no"}>{ac.termsOk}</li>
          </ul>
          <AccountForm locale={locale} me={me} />

          <h2 className="h3" style={{ marginTop: 18 }}>{ac.security}</h2>
          <PasswordForm locale={locale} hasPassword={!!me.has_password} />
        </div>
      </section>
    </>
  );
}
