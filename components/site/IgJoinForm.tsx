"use client";
// The Instagram registration form: name, handle, WhatsApp, country, city, address and the terms. No account,
// no email, no password. It goes straight into Buyers; then an optional deposit.
import Link from "next/link";
import { useState } from "react";
import { COUNTRY_VALUES, getDict } from "@/lib/i18n/dict";
import { registerInstagram, type IgResult } from "@/app/(site)/[locale]/join/actions";
import { DepositForm } from "./DepositForm";
import type { Locale } from "@/lib/types";

type Props = { locale: Locale; payDays: number; instagram: string; cardOn: boolean; min: number; step: number; max: number };

export function IgJoinForm({ locale, payDays, instagram, cardOn, min, step, max }: Props) {
  const t = getDict(locale);
  const a = t.auth;
  const g = t.ig;
  const [v, setV] = useState({ name: "", instagram: "", phone: "", country: COUNTRY_VALUES[0], city: "", address: "", website: "" });
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<IgResult | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const igLink = instagram ? `https://www.instagram.com/${instagram.replace(/^@/, "")}/` : "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (v.name.trim().length < 2) return setErr(a.nameRequired);
    if (!v.instagram.replace(/[^A-Za-z0-9._]/g, "")) return setErr(a.igRequired);
    if (!v.phone.trim()) return setErr(a.phoneRequired);
    if (!v.city.trim()) return setErr(a.cityRequired);
    if (v.address.trim().length < 5) return setErr(a.addressRequired);
    if (!agreed) return setErr(a.termsRequired);
    setBusy(true);
    const r = await registerInstagram(locale, { ...v, agreed }).catch(() => ({ ok: false, message: t.bid.errors.generic }) as IgResult);
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    setDone(r);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (done) {
    const review = done.status === "review" || !done.code;
    return (
      <div className="stack" style={{ gap: 22 }}>
        <div className="authbox stack" style={{ gap: 10 }}>
          <h2 className="disp ivt-done-title">{review ? g.reviewTitle : g.doneTitle}</h2>
          {review ? <p>{g.reviewBody(done.ig || "")}</p> : (
            <>
              <span className="k">{t.account.buyerCode}</span>
              <span className="paddle-big mono">{done.code}</span>
              <p>{g.doneBody(done.code!, done.ig || "")}</p>
            </>
          )}
          {igLink ? <div><a className="btn" href={igLink} target="_blank" rel="noopener">{g.openInstagram}</a></div> : null}
        </div>
        {!review && done.token ? (
          <section className="authbox stack" style={{ gap: 14 }}>
            <h2 className="h3">{g.depositTitle}</h2>
            <p className="fine">{g.depositLede}</p>
            <DepositForm locale={locale} cardOn={cardOn} min={min} step={step} max={max} token={done.token} note={g.cardNote} />
            <p className="fine">{g.noDeposit}</p>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <form className="authbox stack" onSubmit={submit} noValidate>
      <label className="field">{a.fullName}<input autoComplete="name" required value={v.name} onChange={set("name")} /></label>
      <label className="field">{a.instagram}<input required value={v.instagram} onChange={set("instagram")} placeholder="@yourname" dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
      <p className="fine">{g.instagramNote}</p>
      <label className="field">{a.phone}<input type="tel" required autoComplete="tel" dir="ltr" placeholder={a.phonePh} value={v.phone} onChange={set("phone")} /></label>
      <label className="field">{a.country}
        <select required value={v.country} onChange={set("country")}>
          {COUNTRY_VALUES.map((c, i) => <option key={c} value={c}>{t.countries[i]}</option>)}
        </select>
      </label>
      <label className="field">{a.city}<input required maxLength={80} autoComplete="address-level2" value={v.city} onChange={set("city")} /></label>
      <label className="field">{a.address}
        <textarea required rows={2} maxLength={500} autoComplete="street-address" placeholder={a.addressPh} value={v.address} onChange={set("address")} />
      </label>
      <p className="fine">{g.addressNote}</p>
      {/* left empty by people: a trap for scripts */}
      <label className="hp" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} /></label>
      <label className="check">
        <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
        <span>{a.agree(payDays)} <Link href={`/${locale}/terms`} target="_blank">{a.readTerms}</Link></span>
      </label>
      <button className="btn pri lg" type="submit" disabled={busy}>{busy ? "…" : g.submit}</button>
      {err ? <p className="alert" role="alert">{err}</p> : null}
    </form>
  );
}
