"use server";
// Deposits a buyer pays from their account: a Ziina link with no fee. Once paid it's recorded on the back office's
// Payments as their deposit by itself (Ziina's webhook, the every-minute job, or their return to the site).
import { serverClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/env";
import { ziinaReady } from "@/lib/payments/ziina";
import { makeCardLink } from "@/lib/office/cards";
import { buyerForProfile, DEPOSIT_STEP, MAX_DEPOSIT, MIN_DEPOSIT } from "@/lib/office/buyer";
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
  const { data: p } = await adminClient().from("profiles").select("id, full_name, suspended").eq("id", user.id).maybeSingle();
  return p && !p.suspended ? p : null;
}

export async function startCardDeposit(locale: Locale, amountRaw: string, agreed: boolean): Promise<R> {
  const t = getDict(locale);
  const p = await me();
  if (!p) return { ok: false, message: t.bid.errors.sign_in_required };
  if (!agreed) return { ok: false, message: t.dep.agreeRequired };
  const c = await buyerForProfile(p.id);
  if (!c || c.demo) return { ok: false, message: t.dep.notReady };
  if (!ziinaReady()) return { ok: false, message: t.dep.cardOff };
  const amount = Math.round(Number(String(amountRaw ?? "").replace(/[^\d.]/g, "")) || 0);
  if (amount < MIN_DEPOSIT || amount > MAX_DEPOSIT || amount % DEPOSIT_STEP !== 0) return { ok: false, message: t.dep.badAmount(money(MIN_DEPOSIT, locale)) };
  if (limited(`deposit:${p.id}`, 6, 10 * 60e3)) return { ok: false, message: t.auth.tooMany };
  try {
    // no fee on deposits: the buyer pays exactly the deposit
    const link = await makeCardLink({
      kind: "Deposit", invoiceNo: "", lotKey: "", customerId: c.id, name: c.full_name || p.full_name || c.code,
      amount, cardAmount: amount, expiresAt: null, what: `Deposit, buyer ${c.code}`,
      returnUrl: `${SITE_URL}/${locale}/account/deposit?card=1`
    });
    return { ok: true, message: "", url: link.url };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : t.bid.errors.generic };
  }
}
