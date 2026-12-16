"use client";
// Register / sign in.
// Register: email code → your details (all required) and a password → an optional deposit.
// Sign in: email and password, or an email code when the password is forgotten (then choose a new one).
// Picks up wherever the buyer left off.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/client";
import { getDict, COUNTRY_VALUES } from "@/lib/i18n/dict";
import { toE164 } from "@/lib/format";
import type { Locale, MyStatus } from "@/lib/types";

type Step = "loading" | "email" | "code" | "details" | "password" | "done";

/** Supabase's answer when the new password is the one already set. */
export const samePassword = (e: { code?: string; message: string }) => e.code === "same_password" || /same|different from the old/i.test(e.message);

/** The database's sign-up checks, in the buyer's language. */
export function profileErrorText(a: ReturnType<typeof getDict>["auth"], msg: string) {
  if (msg.startsWith("instagram_taken")) return a.igTaken;
  if (msg.startsWith("instagram_required")) return a.igRequired;
  if (msg.startsWith("phone_required")) return a.phoneRequired;
  if (msg.startsWith("bad_phone")) return a.badPhone;
  if (msg.startsWith("city_required")) return a.cityRequired;
  if (msg.startsWith("address_required")) return a.addressRequired;
  if (msg.startsWith("name_required")) return a.nameRequired;
  if (msg.startsWith("terms_required")) return a.termsRequired;
  return msg;
}

const MIN_PASSWORD = 8;

export function JoinFlow({ locale, mode, next, payDays }: {
  locale: Locale;
  mode: "signin" | "register" | "account";
  next: string;
  payDays: number;
  /** No longer used: mobile numbers aren't checked by code any more. */
  channels?: ("whatsapp" | "sms")[];
}) {
  const t = getDict(locale);
  const a = t.auth;
  const router = useRouter();
  const sb = browserClient();
  const [step, setStep] = useState<Step>("loading");
  const [status, setStatus] = useState<MyStatus | null>(null);
  // sign-in: password first; the code is the way in when it's forgotten
  const [byCode, setByCode] = useState(mode !== "signin");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [country, setCountry] = useState(COUNTRY_VALUES[0]);
  const [ig, setIg] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // a sign-up finished in this visit goes on to the (optional) deposit page
  const [fresh, setFresh] = useState(false);
  // the password was saved in this visit (so a second try at the details form doesn't set it again)
  const [pwSaved, setPwSaved] = useState(false);

  const route = useCallback((s: MyStatus | null, justSaved = false) => {
    setStatus(s);
    if (!s) return setStep("email");
    if (!s.terms_accepted || !s.details_complete) {
      setName(s.full_name || "");
      if (s.country) setCountry(COUNTRY_VALUES.includes(s.country) ? s.country : "Other");
      setIg(s.instagram ? `@${s.instagram}` : "");
      setPhone(s.phone || "");
      setAddress(s.address || "");
      setCity(s.city || "");
      setFresh(true);
      return setStep("details");
    }
    if (!s.has_password) return setStep("password");
    if (justSaved || fresh) {
      // the deposit window: optional, with "Skip for now"
      router.push(`/${locale}/account/deposit?welcome=1&next=${encodeURIComponent(next)}`);
      return;
    }
    if (mode === "signin") {
      router.push(next);
      router.refresh();
      return;
    }
    setStep("done");
  }, [fresh, locale, mode, next, router]);

  const loadStatus = useCallback(async (justSaved = false) => {
    if (!sb) return route(null);
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return route(null);
    const { data } = await sb.rpc("my_status");
    route((data as MyStatus) || null, justSaved);
  }, [sb, route]);

  useEffect(() => {
    loadStatus();
    // only on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!sb) {
    return (
      <div className="authbox">
        <h1 className="disp">{mode === "register" ? a.registerTitle : a.signInTitle}</h1>
        <p className="alert info">{a.unavailable}</p>
      </div>
    );
  }

  const emailOk = () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function signInWithPassword(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!emailOk()) return setErr(a.badEmail);
    setBusy(true);
    const { error } = await sb!.auth.signInWithPassword({ email: email.trim(), password: pw });
    setBusy(false);
    if (error) return setErr(error.status === 429 ? a.tooMany : a.wrongPassword);
    // signed in with a password, so they have one
    await sb!.rpc("mark_password_set");
    router.refresh();
    await loadStatus();
  }

  async function sendEmailCode(e?: React.FormEvent) {
    e?.preventDefault();
    setErr("");
    if (!emailOk()) return setErr(a.badEmail);
    setBusy(true);
    const { error } = await sb!.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true, data: { lang: locale } } });
    setBusy(false);
    if (error) return setErr(error.status === 429 ? a.tooMany : error.message);
    setCode("");
    setStep("code");
  }

  async function verifyEmailCode(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    const { error } = await sb!.auth.verifyOtp({ email: email.trim(), token: code.replace(/\D/g, ""), type: "email" });
    setBusy(false);
    if (error) return setErr(error.status === 429 ? a.tooMany : a.badCode);
    router.refresh();
    await loadStatus();
  }

  function passwordProblem() {
    if (pw.length < MIN_PASSWORD) return a.passwordShort;
    if (pw !== pw2) return a.passwordMismatch;
    return "";
  }

  async function savePassword(): Promise<boolean> {
    if (pwSaved) return true;
    const { error } = await sb!.auth.updateUser({ password: pw });
    // "same password" just means it's already set
    if (error && !samePassword(error)) {
      setErr(error.status === 429 ? a.tooMany : error.message);
      return false;
    }
    // Supabase can't tell a chosen password from the random one it gives code sign-ups: note it
    await sb!.rpc("mark_password_set");
    setPwSaved(true);
    return true;
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const e164 = toE164(phone);
    if (name.trim().length < 2) return setErr(a.nameRequired);
    if (!ig.replace(/[^A-Za-z0-9._]/g, "")) return setErr(a.igRequired);
    if (!phone.trim()) return setErr(a.phoneRequired);
    if (!e164) return setErr(a.badPhone);
    if (!city.trim()) return setErr(a.cityRequired);
    if (address.trim().length < 5) return setErr(a.addressRequired);
    const needPw = !status?.has_password;
    if (needPw) {
      const p = passwordProblem();
      if (p) return setErr(p);
    }
    if (!agree) return setErr(a.termsRequired);
    setBusy(true);
    if (needPw && !(await savePassword())) return setBusy(false);
    const { data, error } = await sb!.rpc("complete_profile", {
      p_full_name: name, p_country: country, p_instagram: ig, p_lang: locale, p_accept_terms: true,
      p_address: address.trim(), p_city: city.trim(), p_phone: e164
    });
    setBusy(false);
    if (error) return setErr(profileError(error.message));
    setFresh(true);
    route({ ...(data as MyStatus), has_password: needPw ? true : (data as MyStatus).has_password }, true);
  }

  async function choosePassword(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const p = passwordProblem();
    if (p) return setErr(p);
    setBusy(true);
    const okPw = await savePassword();
    setBusy(false);
    if (!okPw) return;
    route(status ? { ...status, has_password: true } : null);
  }

  const profileError = (msg: string) => profileErrorText(a, msg);

  const stepIndex = step === "email" || step === "code" ? 0 : step === "details" || step === "password" ? 1 : 2;
  const showStepper = mode === "register" || step === "details";
  const title =
    step === "done" ? a.doneTitle :
    step === "details" ? a.detailsTitle :
    step === "password" ? a.passwordTitle :
    mode === "register" ? a.registerTitle : a.signInTitle;

  const passwordFields = (
    <>
      <label className="field">{a.passwordNew}<input type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required value={pw} onChange={e => setPw(e.target.value)} /></label>
      <label className="field">{a.passwordConfirm}<input type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required value={pw2} onChange={e => setPw2(e.target.value)} /></label>
      <p className="fine">{a.passwordNote}</p>
    </>
  );

  return (
    <div className="authbox">
      {showStepper && step !== "done" && step !== "loading" ? (
        <div className="stepper" aria-hidden="true">
          {[a.stepEmail, a.stepDetails, a.stepDeposit].map((s, i) => (
            <span key={s} className={i === stepIndex ? "on" : i < stepIndex ? "done" : ""}>{s}</span>
          ))}
        </div>
      ) : null}
      <h1 className="disp">{title}</h1>

      {step === "loading" ? <p className="fine">{t.common.loading}</p> : null}

      {step === "email" && !byCode ? (
        <form className="stack" onSubmit={signInWithPassword}>
          <p>{a.signInLede}</p>
          <label className="field">{a.email}<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
          <label className="field">{a.password}<input type="password" autoComplete="current-password" required value={pw} onChange={e => setPw(e.target.value)} /></label>
          <button className="btn pri lg" type="submit" disabled={busy}>{a.signIn}</button>
          <button className="btn sm" type="button" onClick={() => { setErr(""); setByCode(true); }}>{a.useCode}</button>
          <p className="fine">
            {a.noAccount} <Link href={`/${locale}/register?next=${encodeURIComponent(next)}`}>{t.nav.register}</Link>
          </p>
        </form>
      ) : null}

      {step === "email" && byCode ? (
        <form className="stack" onSubmit={sendEmailCode}>
          <p>{mode === "register" ? a.registerLede : a.codeLede}</p>
          <label className="field">{a.email}<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
          <button className="btn pri lg" type="submit" disabled={busy}>{a.sendCode}</button>
          {mode !== "register" ? <button className="btn sm" type="button" onClick={() => { setErr(""); setByCode(false); }}>{a.usePassword}</button> : null}
          <p className="fine">
            {mode === "register" ? a.haveAccount : a.noAccount}{" "}
            <Link href={`/${locale}/${mode === "register" ? "sign-in" : "register"}?next=${encodeURIComponent(next)}`}>{mode === "register" ? t.nav.signIn : t.nav.register}</Link>
          </p>
        </form>
      ) : null}

      {step === "code" ? (
        <form className="stack" onSubmit={verifyEmailCode}>
          <p>{a.codeSent(email)}</p>
          <label className="field">{a.code}<input className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required value={code} onChange={e => setCode(e.target.value)} /></label>
          <button className="btn pri lg" type="submit" disabled={busy || code.replace(/\D/g, "").length < 6}>{a.verify}</button>
          <div className="row">
            <button className="btn sm" type="button" onClick={() => sendEmailCode()} disabled={busy}>{a.resend}</button>
            <button className="btn sm" type="button" onClick={() => setStep("email")}>{a.changeEmail}</button>
          </div>
        </form>
      ) : null}

      {step === "details" ? (
        <form className="stack" onSubmit={saveDetails}>
          <label className="field">{a.fullName}<input autoComplete="name" required value={name} onChange={e => setName(e.target.value)} /></label>
          <label className="field">{a.instagram}<input required value={ig} onChange={e => setIg(e.target.value)} placeholder="@yourname" dir="ltr" autoCapitalize="none" spellCheck={false} /></label>
          <p className="fine">{a.instagramNote}</p>
          <label className="field">{a.phone}<input type="tel" required autoComplete="tel" dir="ltr" placeholder={a.phonePh} value={phone} onChange={e => setPhone(e.target.value)} /></label>
          <label className="field">{a.country}
            <select required value={country} onChange={e => setCountry(e.target.value)}>
              {COUNTRY_VALUES.map((v, i) => <option key={v} value={v}>{t.countries[i]}</option>)}
            </select>
          </label>
          <label className="field">{a.city}<input required maxLength={80} autoComplete="address-level2" value={city} onChange={e => setCity(e.target.value)} /></label>
          <label className="field">{a.address}
            <textarea required rows={2} maxLength={500} autoComplete="street-address" placeholder={a.addressPh} value={address} onChange={e => setAddress(e.target.value)} />
          </label>
          <p className="fine">{a.addressNote}</p>
          {!status?.has_password ? passwordFields : null}
          <label className="check">
            <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
            <span>{a.agree(payDays)} <Link href={`/${locale}/terms`} target="_blank">{a.readTerms}</Link></span>
          </label>
          <button className="btn pri lg" type="submit" disabled={busy}>{a.continue}</button>
        </form>
      ) : null}

      {step === "password" ? (
        <form className="stack" onSubmit={choosePassword}>
          <p>{a.passwordLede}</p>
          {passwordFields}
          <button className="btn pri lg" type="submit" disabled={busy}>{a.savePassword}</button>
        </form>
      ) : null}

      {step === "done" && status ? (
        <div className="stack">
          <span className="k">{t.account.paddle}</span>
          <span className="paddle-big">{status.paddle}</span>
          <p>{a.doneBody(status.paddle)}</p>
          <Link className="btn pri lg" href={next}>{a.goBid}</Link>
        </div>
      ) : null}

      {err ? <p className="alert" role="alert">{err}</p> : null}
    </div>
  );
}
