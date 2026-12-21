"use server";
// The Instagram registration form (no account, no email, no password) and its optional deposit.
import { headers } from "next/headers";
import { adminClient } from "@/lib/supabase/admin";
import { IS_PREVIEW, SITE_URL } from "@/lib/env";
import { getDict } from "@/lib/i18n/dict";
import { money, normIg, toE164 } from "@/lib/format";
import { limited } from "@/lib/http";
import { codeFromToken, depositToken } from "@/lib/office/igform";
import { makeCardLink } from "@/lib/office/cards";
import { buyerByCode, DEPOSIT_STEP, MAX_DEPOSIT, MIN_DEPOSIT } from "@/lib/office/buyer";
import { ziinaReady } from "@/lib/payments/ziina";
import type { Locale } from "@/lib/types";

export type IgInput = { name: string; instagram: string; phone: string; country: string; city: string; address: string; agreed: boolean; website?: string };
export type IgResult = { ok: boolean; message: string; status?: "new" | "updated" | "filled" | "review"; code?: string; ig?: string; token?: string };

async function ip() {
  const h = await headers();
  return (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

export async function registerInstagram(locale: Locale, input: IgInput): Promise<IgResult> {
  const t = getDict(locale);
  const a = t.auth;
  if (IS_PREVIEW) return { ok: false, message: t.ig.preview };
  // a box people can't see: only scripts fill it in
  if (String(input.website || "").trim()) return { ok: true, message: "", status: "review", ig: normIg(input.instagram) || "" };
  const name = String(input.name || "").trim();
  const ig = normIg(input.instagram);
  const phone = toE164(String(input.phone || ""));
  if (name.length < 2) return { ok: false, message: a.nameRequired };
  if (!ig) return { ok: false, message: a.igRequired };
  if (!String(input.phone || "").trim()) return { ok: false, message: a.phoneRequired };
  if (!phone) return { ok: false, message: a.badPhone };
  if (!String(input.country || "").trim()) return { ok: false, message: t.ig.countryRequired };
  if (!String(input.city || "").trim()) return { ok: false, message: a.cityRequired };
  if (String(input.address || "").trim().length < 5) return { ok: false, message: a.addressRequired };
  if (!input.agreed) return { ok: false, message: a.termsRequired };
  if (limited(`igform:${await ip()}`, 8, 10 * 60e3) || limited(`igform-phone:${phone}`, 4, 10 * 60e3)) return { ok: false, message: a.tooMany };

  const { data, error } = await adminClient().rpc("ig_register", {
    p_full_name: name, p_instagram: ig, p_phone: phone, p_country: String(input.country).slice(0, 60),
    p_city: String(input.city).slice(0, 80), p_address: String(input.address).slice(0, 500), p_lang: locale
  });
  if (error) {
    const m = error.message || "";
    const map: [string, string][] = [
      ["name_required", a.nameRequired], ["instagram_required", a.igRequired], ["phone_required", a.phoneRequired], ["bad_phone", a.badPhone],
      ["country_required", t.ig.countryRequired], ["city_required", a.cityRequired], ["address_required", a.addressRequired], ["too_many", a.tooMany]
    ];
    const hit = map.find(([k]) => m.includes(k));
    if (!hit) console.error("ig_register", m);
    return { ok: false, message: hit ? hit[1] : t.bid.errors.generic };
  }
  const r = data as { status: IgResult["status"]; code?: string };
  return { ok: true, message: "", status: r.status, code: r.code, ig, token: r.code ? depositToken(r.code) : undefined };
}

/** A deposit from the Instagram form: a Ziina link with no fee, recorded under their buyer number once paid. */
export async function startFormDeposit(locale: Locale, token: string, amountRaw: string, agreed: boolean): Promise<{ ok: boolean; message: string; url?: string }> {
  const t = getDict(locale);
  const d = t.dep;
  if (IS_PREVIEW) return { ok: false, message: t.ig.preview };
  const code = codeFromToken(token);
  if (!code) return { ok: false, message: t.ig.badLink };
  if (!agreed) return { ok: false, message: d.agreeRequired };
  const c = await buyerByCode(code);
  if (!c || c.demo || c.flag === "Blocked") return { ok: false, message: t.ig.badLink };
  if (!ziinaReady()) return { ok: false, message: d.cardOff };
  const amount = Math.round(Number(String(amountRaw ?? "").replace(/[^\d.]/g, "")) || 0);
  if (amount < MIN_DEPOSIT || amount > MAX_DEPOSIT || amount % DEPOSIT_STEP !== 0) return { ok: false, message: d.badAmount(money(MIN_DEPOSIT, locale)) };
  if (limited(`igdeposit:${code}`, 6, 10 * 60e3)) return { ok: false, message: t.auth.tooMany };
  try {
    const link = await makeCardLink({
      kind: "Deposit", invoiceNo: "", lotKey: "", customerId: c.id, name: c.full_name || c.code,
      amount, cardAmount: amount, expiresAt: null, what: `Deposit, buyer ${c.code}`,
      returnUrl: `${SITE_URL}/${locale}/join/deposit?b=${encodeURIComponent(token)}&card=1`
    });
    return { ok: true, message: "", url: link.url };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : t.bid.errors.generic };
  }
}
