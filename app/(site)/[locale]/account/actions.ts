"use server";
// Deposits a buyer makes from their account: by card (a Ziina link, recorded on the back office's Payments
// by itself once paid) or by bank transfer (staff are told, and record it when the money arrives).
import { serverClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/env";
import { ziinaReady } from "@/lib/payments/ziina";
import { makeCardLink } from "@/lib/office/cards";
import { buyerForProfile, cardDeposit, depositInfo, MIN_DEPOSIT } from "@/lib/office/buyer";
import { emailHtml, emailReady, sendEmail, staffEmails } from "@/lib/notify/email";
import { getDict } from "@/lib/i18n/dict";
import { money } from "@/lib/format";
import { limited } from "@/lib/http";
import type { Locale } from "@/lib/types";

type R = { ok: boolean; message: string; url?: string };

async function me() {
  const sb = await serverClient();
  if (!sb) return null;
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: p } = await adminClient().from("profiles").select("id, full_name, email, phone, country, instagram, suspended").eq("id", user.id).maybeSingle();
  return p && !p.suspended ? p : null;
}

const amountOf = (v: unknown) => Math.round(Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0);

export async function startCardDeposit(locale: Locale, amountRaw: string): Promise<R> {
  const t = getDict(locale);
  const p = await me();
  if (!p) return { ok: false, message: t.bid.errors.sign_in_required };
  const c = await buyerForProfile(p.id);
  if (!c || c.demo) return { ok: false, message: t.dep.notReady };
  if (!ziinaReady()) return { ok: false, message: t.dep.cardOff };
  const amount = amountOf(amountRaw);
  if (amount < MIN_DEPOSIT || amount > 5_000_000) return { ok: false, message: t.dep.badAmount(money(MIN_DEPOSIT, locale)) };
  if (limited(`deposit:${p.id}`, 6, 10 * 60e3)) return { ok: false, message: t.auth.tooMany };
  const cost = cardDeposit(amount, p.country || "", await depositInfo());
  try {
    const link = await makeCardLink({
      kind: "Deposit", invoiceNo: "", lotKey: "", customerId: c.id, name: c.full_name || p.full_name || c.code,
      amount, cardAmount: cost.card, expiresAt: null, what: `Deposit, buyer ${c.code}`, intl: cost.intl,
      returnUrl: `${SITE_URL}/${locale}/account/deposit?card=1`
    });
    return { ok: true, message: "", url: link.url };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : t.bid.errors.generic };
  }
}

export async function noteBankDeposit(locale: Locale, amountRaw: string): Promise<R> {
  const t = getDict(locale);
  const p = await me();
  if (!p) return { ok: false, message: t.bid.errors.sign_in_required };
  const c = await buyerForProfile(p.id);
  if (!c || c.demo) return { ok: false, message: t.dep.notReady };
  const amount = amountOf(amountRaw);
  if (amount < MIN_DEPOSIT || amount > 5_000_000) return { ok: false, message: t.dep.badAmount(money(MIN_DEPOSIT, locale)) };
  if (limited(`deposit-bank:${p.id}`, 4, 60 * 60e3)) return { ok: false, message: t.auth.tooMany };
  const { error } = await adminClient().from("deposit_notices").insert({ profile_id: p.id, customer_id: c.id, amount, reference: c.code });
  if (error) return { ok: false, message: t.bid.errors.generic };
  const staff = staffEmails();
  if (staff.length && emailReady()) {
    const who = `${c.code} · ${p.full_name}${p.instagram ? ` · @${p.instagram}` : ""}${p.phone ? ` · ${p.phone}` : ""}`;
    const line = `${who} says they sent a deposit of ${money(amount)} by bank transfer (reference ${c.code}).`;
    await sendEmail({
      to: staff,
      subject: `Deposit by bank transfer: ${c.code} · ${money(amount)}`,
      text: `${line}\nWhen it arrives: Back office › Payments › Deposits buyers say they sent › Record.`,
      html: emailHtml({
        lang: "en", heading: "Deposit sent by bank transfer", blocks: [line, "When the money arrives, record it in the back office: Payments › Deposits buyers say they sent › Record."],
        button: { label: "Open Payments", href: `${SITE_URL}/admin/office/payments` }, footer: "The Time Souk admin"
      })
    }).catch(() => null);
  }
  return { ok: true, message: t.dep.bankThanks };
}
