"use client";
// The deposit window: choose an amount (AED 1,000 steps), agree to the deposit policy, pay on Ziina. Optional.
import { useState } from "react";
import { getDict } from "@/lib/i18n/dict";
import { money } from "@/lib/format";
import { startCardDeposit } from "@/app/(site)/[locale]/account/actions";
import { startFormDeposit } from "@/app/(site)/[locale]/join/actions";
import type { Locale } from "@/lib/types";

/** token: an Instagram-form buyer's signed deposit link (no account); note: wording under the pay button. */
export function DepositForm({ locale, cardOn, min, step, max, token, note }: { locale: Locale; cardOn: boolean; min: number; step: number; max: number; token?: string; note?: string }) {
  const t = getDict(locale);
  const d = t.dep;
  const [amount, setAmount] = useState(min * 5);
  const [typed, setTyped] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));

  async function pay() {
    setMsg("");
    if (!agree) return setMsg(d.agreeRequired);
    setBusy(true);
    const r = await (token ? startFormDeposit(locale, token, String(amount), agree) : startCardDeposit(locale, String(amount), agree)).catch(() => ({ ok: false, message: t.bid.errors.generic, url: "" }));
    if (r.ok && r.url) {
      window.location.href = r.url;
      return;
    }
    setBusy(false);
    setMsg(r.message);
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="stack" style={{ gap: 8 }}>
        <span className="k">{d.amount}</span>
        <div className="stepper-amt">
          <button type="button" className="btn" aria-label={d.less} disabled={busy || amount <= min} onClick={() => { setTyped(null); setAmount(a => clamp(a - step)); }}>−</button>
          <input
            className="input num"
            inputMode="numeric"
            aria-label={d.amount}
            value={typed ?? money(amount, locale)}
            onFocus={() => setTyped(String(amount))}
            onChange={e => setTyped(e.target.value.replace(/[^\d]/g, ""))}
            onBlur={() => { setAmount(clamp(Number(typed) || min)); setTyped(null); }}
          />
          <button type="button" className="btn" aria-label={d.more} disabled={busy || amount >= max} onClick={() => { setTyped(null); setAmount(a => clamp(a + step)); }}>+</button>
        </div>
        <span className="fine">{d.steps(money(min, locale))}</span>
      </div>

      <section className="stack" style={{ gap: 8 }}>
        <h2 className="h3">{d.policyTitle}</h2>
        <ul className="policy">
          {d.policy.map(line => <li key={line}>{line}</li>)}
        </ul>
        <label className="check">
          <input type="checkbox" checked={agree} onChange={e => { setAgree(e.target.checked); setMsg(""); }} />
          <span>{d.agree}</span>
        </label>
      </section>

      {cardOn ? (
        <div className="stack" style={{ gap: 8 }}>
          <div><button className="btn pri lg" type="button" disabled={busy} onClick={pay}>{d.payCard(money(amount, locale))}</button></div>
          <p className="fine">{note || d.cardNote}</p>
        </div>
      ) : <p className="alert info">{d.cardOff}</p>}

      {msg ? <p className="alert" role="alert">{msg}</p> : null}
    </div>
  );
}
