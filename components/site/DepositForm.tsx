"use client";
// The deposit window: pay by card (Ziina) or by bank transfer. Optional.
import { useState } from "react";
import { getDict } from "@/lib/i18n/dict";
import { money } from "@/lib/format";
import { noteBankDeposit, startCardDeposit } from "@/app/(site)/[locale]/account/actions";
import type { Locale } from "@/lib/types";

export function DepositForm({ locale, code, cardPct, cardOn, bank, min }: {
  locale: Locale;
  code: string;
  /** The card fee this buyer pays, in % (international outside the UAE). */
  cardPct: number;
  cardOn: boolean;
  bank: { name: string; account: string; iban: string; swift: string; holder: string } | null;
  min: number;
}) {
  const t = getDict(locale);
  const d = t.dep;
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const n = Math.round(Number(amount.replace(/[^\d.]/g, "")) || 0);
  const fee = Math.round(n * cardPct) / 100;
  const valid = n >= min;

  async function card() {
    setMsg(null);
    if (!valid) return setMsg({ ok: false, text: d.badAmount(money(min, locale)) });
    setBusy(true);
    const r = await startCardDeposit(locale, String(n)).catch(() => ({ ok: false, message: t.bid.errors.generic, url: "" }));
    if (r.ok && r.url) {
      window.location.href = r.url;
      return;
    }
    setBusy(false);
    setMsg({ ok: false, text: r.message });
  }

  async function bankSent() {
    setMsg(null);
    if (!valid) return setMsg({ ok: false, text: d.badAmount(money(min, locale)) });
    setBusy(true);
    const r = await noteBankDeposit(locale, String(n)).catch(() => ({ ok: false, message: t.bid.errors.generic }));
    setBusy(false);
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) setAmount("");
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <label className="field">{d.amount}
        <input className="input num" inputMode="numeric" value={amount} onChange={e => { setAmount(e.target.value); setMsg(null); }} placeholder={String(min * 10)} />
        <span className="fine">{d.min(money(min, locale))}</span>
      </label>

      <div className="panel-card stack" style={{ gap: 10 }}>
        <h2 className="h3">{d.byCard}</h2>
        {cardOn ? (
          <>
            <p className="fine">{d.cardNote(String(cardPct))}{valid ? ` ${d.cardTotal(money(n, locale), money(fee, locale), money(n + fee, locale))}` : ""}</p>
            <div><button className="btn pri lg" type="button" disabled={busy} onClick={card}>{d.payCard}</button></div>
          </>
        ) : <p className="fine">{d.cardOff}</p>}
      </div>

      <div className="panel-card stack" style={{ gap: 10 }}>
        <h2 className="h3">{d.byBank}</h2>
        {bank ? (
          <>
            <p className="fine">{d.bankNote}</p>
            <div className="bankbox" dir="ltr">
              {[bank.holder, bank.name, bank.account ? `Account ${bank.account}` : "", bank.iban ? `IBAN ${bank.iban}` : "", bank.swift ? `SWIFT ${bank.swift}` : "", `Reference: ${code}`].filter(Boolean).join("\n")}
            </div>
            <div><button className="btn" type="button" disabled={busy} onClick={bankSent}>{d.sentBank}</button></div>
          </>
        ) : <p className="fine">{d.bankMissing}</p>}
      </div>

      {msg ? <p className={msg.ok ? "alert ok" : "alert"} role="status">{msg.text}</p> : null}
    </div>
  );
}
