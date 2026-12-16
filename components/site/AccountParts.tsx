"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/supabase/client";
import { getDict, COUNTRY_VALUES } from "@/lib/i18n/dict";
import { toE164 } from "@/lib/format";
import { profileErrorText, samePassword } from "./JoinFlow";
import type { Locale, MyStatus } from "@/lib/types";

export function SignOutButton({ locale, label }: { locale: Locale; label: string }) {
  const router = useRouter();
  return (
    <button
      className="btn"
      type="button"
      onClick={async () => {
        await browserClient()?.auth.signOut();
        router.push(`/${locale}`);
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}

/** Name, Instagram, mobile, country, city, address and language: all required except language. */
export function AccountForm({ locale, me }: { locale: Locale; me: MyStatus }) {
  const t = getDict(locale);
  const a = t.auth;
  const router = useRouter();
  const [name, setName] = useState(me.full_name);
  const [country, setCountry] = useState(COUNTRY_VALUES.includes(me.country) ? me.country : "Other");
  const [ig, setIg] = useState(me.instagram ? `@${me.instagram}` : "");
  const [phone, setPhone] = useState(me.phone || "");
  const [lang, setLang] = useState<Locale>(me.lang);
  const [address, setAddress] = useState(me.address || "");
  const [city, setCity] = useState(me.city || "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={async e => {
        e.preventDefault();
        setMsg("");
        const e164 = toE164(phone);
        if (!e164) return setMsg(a.badPhone);
        setBusy(true);
        const { error } = await browserClient()!.rpc("complete_profile", {
          p_full_name: name, p_country: country, p_instagram: ig, p_lang: lang, p_accept_terms: true,
          p_address: address.trim(), p_city: city.trim(), p_phone: e164
        });
        setBusy(false);
        setMsg(error ? profileErrorText(a, error.message) : t.account.saved);
        if (!error) router.refresh();
      }}
    >
      <label className="field">{a.fullName}<input value={name} onChange={e => setName(e.target.value)} required /></label>
      <label className="field">{a.instagram}<input value={ig} onChange={e => setIg(e.target.value)} dir="ltr" required autoCapitalize="none" spellCheck={false} /></label>
      <label className="field">{a.phone}<input type="tel" value={phone} onChange={e => setPhone(e.target.value)} dir="ltr" required autoComplete="tel" placeholder={a.phonePh} /></label>
      <label className="field">{a.country}
        <select value={country} onChange={e => setCountry(e.target.value)}>
          {COUNTRY_VALUES.map((v, i) => <option key={v} value={v}>{t.countries[i]}</option>)}
        </select>
      </label>
      <label className="field">{a.city}<input required maxLength={80} autoComplete="address-level2" value={city} onChange={e => setCity(e.target.value)} /></label>
      <label className="field">{a.address}
        <textarea required rows={2} maxLength={500} autoComplete="street-address" placeholder={a.addressPh} value={address} onChange={e => setAddress(e.target.value)} />
      </label>
      <label className="field">Language · اللغة
        <select value={lang} onChange={e => setLang(e.target.value as Locale)}>
          <option value="en">English</option>
          <option value="ar">العربية</option>
        </select>
      </label>
      <button className="btn" type="submit" disabled={busy}>{t.account.save}</button>
      {msg ? <p className="fine" role="status">{msg}</p> : null}
    </form>
  );
}

/** Set or change the password used with the email to sign in. */
export function PasswordForm({ locale, hasPassword }: { locale: Locale; hasPassword: boolean }) {
  const a = getDict(locale).auth;
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={async e => {
        e.preventDefault();
        setMsg("");
        if (pw.length < 8) return setMsg(a.passwordShort);
        if (pw !== pw2) return setMsg(a.passwordMismatch);
        setBusy(true);
        const { error } = await browserClient()!.auth.updateUser({ password: pw });
        if (error && !samePassword(error)) {
          setBusy(false);
          return setMsg(error.status === 429 ? a.tooMany : error.message);
        }
        await browserClient()!.rpc("mark_password_set");
        setBusy(false);
        setPw("");
        setPw2("");
        setMsg(a.passwordSaved);
      }}
    >
      {!hasPassword ? <p className="fine">{a.passwordLede}</p> : null}
      <label className="field">{a.passwordNew}<input type="password" autoComplete="new-password" minLength={8} required value={pw} onChange={e => setPw(e.target.value)} /></label>
      <label className="field">{a.passwordConfirm}<input type="password" autoComplete="new-password" minLength={8} required value={pw2} onChange={e => setPw2(e.target.value)} /></label>
      <button className="btn" type="submit" disabled={busy}>{hasPassword ? a.changePassword : a.savePassword}</button>
      {msg ? <p className="fine" role="status">{msg}</p> : null}
    </form>
  );
}
