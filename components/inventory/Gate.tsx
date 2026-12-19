"use client";
// The Inventory page's lock: choose its password the first time, type it to open, and lock it again.
import { useState } from "react";
import { Msg, useAction } from "@/components/admin/ui";
import { lockInventory, setInventoryPassword, unlockInventory } from "@/app/(admin)/admin/inventory/actions";

function LockIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function UnlockForm({ lockedUntil }: { lockedUntil: string | null }) {
  const [pw, setPw] = useState("");
  const { pending, msg, run } = useAction();
  return (
    <form className="ivt-gate" onSubmit={e => { e.preventDefault(); run(() => unlockInventory(pw), () => setPw("")); }}>
      <LockIcon />
      <h1 className="disp">Inventory</h1>
      <p className="fine">Only you can open this page. Type your inventory password (not your sign-in password).</p>
      {lockedUntil && !msg ? <p className="alert">Too many wrong tries. Try again after {new Date(lockedUntil).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" })}.</p> : null}
      <label className="field">Inventory password<input type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} autoFocus required /></label>
      <button className="btn pri blk" disabled={pending || !pw}>{pending ? "Checking…" : "Open"}</button>
      <Msg r={msg && !msg.ok ? msg : null} />
      <p className="fine">Forgot it? In Supabase › SQL Editor run <code>select public.inventory_reset_password();</code> then choose a new one here. Your records stay.</p>
    </form>
  );
}

export function SetPasswordForm() {
  const [v, setV] = useState({ pw: "", again: "" });
  const { pending, msg, run } = useAction();
  return (
    <form className="ivt-gate" onSubmit={e => { e.preventDefault(); run(() => setInventoryPassword(v.pw, v.again)); }}>
      <LockIcon />
      <h1 className="disp">Inventory</h1>
      <p className="fine">
        Your private inventory. Choose a password for it, different from your sign-in password. You&apos;ll type it each time you open this page, and again after 30 minutes without use.
      </p>
      <label className="field">New inventory password<input type="password" autoComplete="new-password" value={v.pw} onChange={e => setV({ ...v, pw: e.target.value })} autoFocus required minLength={8} /></label>
      <label className="field">Same password again<input type="password" autoComplete="new-password" value={v.again} onChange={e => setV({ ...v, again: e.target.value })} required minLength={8} /></label>
      <button className="btn pri blk" disabled={pending}>{pending ? "Saving…" : "Save password and open"}</button>
      <Msg r={msg && !msg.ok ? msg : null} />
      <p className="fine">At least 8 characters. Keep it in your password manager: it&apos;s stored scrambled, so it can be reset but never read back.</p>
    </form>
  );
}

export function LockButton() {
  const { pending, run } = useAction();
  return (
    <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => lockInventory())}>
      {pending ? "Locking…" : "Lock now"}
    </button>
  );
}
