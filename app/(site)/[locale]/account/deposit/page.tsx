import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DepositForm } from "@/components/site/DepositForm";
import { getMyStatus } from "@/lib/data";
import { getDict, isLocale } from "@/lib/i18n/dict";
import { buyerForProfile, cardDeposit, depositInfo, MIN_DEPOSIT } from "@/lib/office/buyer";
import { settleCardLink, type CardLinkRow } from "@/lib/office/cards";
import { adminClient } from "@/lib/supabase/admin";
import { serverClient } from "@/lib/supabase/server";
import { ziinaReady } from "@/lib/payments/ziina";
import { money } from "@/lib/format";
import { safeNext } from "@/lib/next-path";
import { IS_PREVIEW } from "@/lib/env";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ locale: string }>; searchParams: Promise<{ welcome?: string; next?: string; card?: string; paid?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getDict(locale).dep.title, robots: { index: false } } : {};
}

/** Back from Ziina: records any of this buyer's recent deposit links that are now paid. */
async function settleRecent(customerId: string) {
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const { data } = await adminClient()
    .from("card_links").select("*")
    .eq("customer_id", customerId).eq("kind", "Deposit").gte("created_at", since)
    .order("created_at", { ascending: false }).limit(5);
  // the newest link is the one they just paid; older ones are checked too, in case one was missed
  let latest = 0;
  for (const [i, l] of ((data || []) as CardLinkRow[]).entries()) {
    const row = { ...l, amount: Number(l.amount), fee: Number(l.fee), card_amount: Number(l.card_amount) };
    try {
      const st = await settleCardLink(row);
      if (i === 0 && st === "paid") latest = row.amount;
    } catch {
      /* the every-minute job tries again */
    }
  }
  return latest;
}

export default async function DepositPage({ params, searchParams }: P) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const d = t.dep;
  const sp = await searchParams;
  if (IS_PREVIEW) redirect(`/${locale}/sign-in`);
  const me = await getMyStatus();
  if (!me) redirect(`/${locale}/sign-in?next=/${locale}/account/deposit`);
  if (!me.verified) redirect(`/${locale}/account`);
  const sb = (await serverClient())!;
  const { data: { user } } = await sb.auth.getUser();
  const buyer = user ? await buyerForProfile(user.id) : null;
  const next = safeNext(sp.next, `/${locale}/auctions`);
  const welcome = sp.welcome === "1";

  const head = (
    <section className="wrap pagehead">
      <span className="kick">{t.account.title}</span>
      <h1 className="disp">{welcome ? d.welcomeTitle : d.title}</h1>
      <p className="lede">{d.lede}</p>
    </section>
  );

  if (!buyer) {
    return (
      <>
        {head}
        <section className="wrap sec narrow stack">
          <p className="alert info">{d.notReady}</p>
          <div className="row">
            <Link className="btn pri" href={welcome ? next : `/${locale}/account`}>{welcome ? d.goBid : d.back}</Link>
          </div>
        </section>
      </>
    );
  }

  // back from Ziina (paid=1 only when the payment went through; a cancelled payment comes back without it)
  const paidNow = sp.card === "1" ? await settleRecent(buyer.id) : 0;
  const info = await depositInfo();
  const cost = cardDeposit(1000, me.country || "", info);

  return (
    <>
      {head}
      <section className="wrap sec narrow stack" style={{ gap: 18 }}>
        {sp.card === "1" && sp.paid === "1" ? <p className={paidNow ? "alert ok" : "alert info"}>{paidNow ? d.paidOk(money(paidNow, locale)) : d.paidPending}</p> : null}
        <p className="fine">{t.account.buyerCode}: <b className="mono">{buyer.code}</b></p>
        <DepositForm locale={locale} code={buyer.code} cardPct={cost.pct} cardOn={ziinaReady()} bank={info.bank} min={MIN_DEPOSIT} />
        <div className="row">
          {welcome ? <Link className="btn" href={next}>{d.skip}</Link> : <Link className="btn" href={`/${locale}/account`}>{d.back}</Link>}
        </div>
      </section>
    </>
  );
}
