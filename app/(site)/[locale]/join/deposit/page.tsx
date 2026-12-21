// An Instagram-form buyer's deposit page: reached from the form, and back from Ziina after paying. The link is signed.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DepositForm } from "@/components/site/DepositForm";
import { getSettings } from "@/lib/data";
import { getDict, isLocale } from "@/lib/i18n/dict";
import { buyerByCode, DEPOSIT_STEP, MAX_DEPOSIT, MIN_DEPOSIT, settleRecentDeposits } from "@/lib/office/buyer";
import { codeFromToken } from "@/lib/office/igform";
import { ziinaReady } from "@/lib/payments/ziina";
import { money } from "@/lib/format";
import { IS_PREVIEW } from "@/lib/env";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ locale: string }>; searchParams: Promise<{ b?: string; card?: string; paid?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getDict(locale).ig.depositPageTitle, robots: { index: false, follow: false } } : {};
}

export default async function IgDepositPage({ params, searchParams }: P) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const g = t.ig;
  const sp = await searchParams;
  const code = codeFromToken(sp.b);
  const buyer = code && !IS_PREVIEW ? await buyerByCode(code) : null;
  const s = await getSettings();
  const igLink = s.instagram ? `https://www.instagram.com/${s.instagram.replace(/^@/, "")}/` : "";
  const head = (
    <section className="wrap pagehead">
      <span className="kick">{g.kick}</span>
      <h1 className="disp">{g.depositPageTitle}</h1>
      <p className="lede">{g.depositLede}</p>
    </section>
  );
  if (!buyer || buyer.demo || buyer.flag === "Blocked") {
    return (
      <>
        {head}
        <section className="wrap sec narrow"><p className="alert info">{g.badLink}</p></section>
      </>
    );
  }
  // back from Ziina (paid=1 only when the payment went through)
  const paidNow = sp.card === "1" ? await settleRecentDeposits(buyer.id) : 0;
  return (
    <>
      {head}
      <section className="wrap sec narrow stack" style={{ gap: 18 }}>
        {sp.card === "1" && sp.paid === "1" ? <p className={paidNow ? "alert ok" : "alert info"}>{paidNow ? t.dep.paidOk(money(paidNow, locale)) : t.dep.paidPending}</p> : null}
        <p className="fine">{t.account.buyerCode}: <b className="mono">{buyer.code}</b></p>
        <DepositForm locale={locale} cardOn={ziinaReady()} min={MIN_DEPOSIT} step={DEPOSIT_STEP} max={MAX_DEPOSIT} token={sp.b} note={g.cardNote} />
        {igLink ? <div className="row"><a className="btn" href={igLink} target="_blank" rel="noopener">{g.openInstagram}</a></div> : null}
      </section>
    </>
  );
}
