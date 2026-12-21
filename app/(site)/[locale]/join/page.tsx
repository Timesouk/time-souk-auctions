// The Instagram registration form: a link to share on the live, in the bio or a story. Not linked from the site's
// menus: registering on the website itself is the full account (Register).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IgJoinForm } from "@/components/site/IgJoinForm";
import { getSettings } from "@/lib/data";
import { getDict, isLocale } from "@/lib/i18n/dict";
import { DEPOSIT_STEP, MAX_DEPOSIT, MIN_DEPOSIT } from "@/lib/office/buyer";
import { ziinaReady } from "@/lib/payments/ziina";

type P = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getDict(locale).ig.title, robots: { index: false } } : {};
}

export default async function InstagramJoinPage({ params }: P) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const g = getDict(locale).ig;
  const s = await getSettings();
  return (
    <>
      <section className="wrap pagehead">
        <span className="kick">{g.kick}</span>
        <h1 className="disp">{g.title}</h1>
        <p className="lede">{g.lede}</p>
      </section>
      <section className="wrap sec narrow igjoin">
        <IgJoinForm locale={locale} payDays={s.pay_days} instagram={s.instagram || ""} cardOn={ziinaReady()} min={MIN_DEPOSIT} step={DEPOSIT_STEP} max={MAX_DEPOSIT} />
      </section>
    </>
  );
}
