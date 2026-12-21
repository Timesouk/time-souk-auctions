import Link from "next/link";
import { loadOffice } from "@/lib/office/load";
import { aed, amt, byHandle } from "@/lib/office/engine";
import { SetupNeeded } from "@/components/office/bits";
import { NewBuyer } from "@/components/office/NewBuyer";
import QRCode from "qrcode";
import { FormEntries, FormLink, SignUpsToMatch, type FormEntryRow, type SignUpRow } from "@/components/office/WebBuyers";
import { adminClient } from "@/lib/supabase/admin";
import { IS_PREVIEW, SITE_URL } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function OfficeBuyers({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  const sp = await searchParams;
  const o = await loadOffice().catch((e: Error) => e);
  if (o instanceof Error) return <SetupNeeded error={o.message} />;
  const q = String(sp.q || "").trim().toLowerCase().replace(/^@/, "");
  const show = sp.show || "";
  // the Instagram registration form (0017); the page still works before that script is run
  const sb = IS_PREVIEW ? null : adminClient();
  const formQ = sb ? await sb.from("customers").select("id, ig_unchecked, ig_form_at").or("ig_unchecked.eq.true,ig_form_at.not.is.null") : null;
  const form = new Map(((formQ && !formQ.error ? formQ.data : []) || []).map(r => [r.id as string, r as { id: string; ig_unchecked: boolean; ig_form_at: string | null }]));
  const entriesQ = sb ? await sb.from("ig_form_entries").select("*").eq("status", "open").order("created_at").limit(200) : null;
  const place = (city: string, country: string) => [city, country || "UAE"].filter(Boolean).join(", ");
  const entries: FormEntryRow[] = ((entriesQ && !entriesQ.error ? entriesQ.data : []) || []).map(e => {
    const c = o.data.customers.find(x => x.id === e.customer_id);
    return {
      id: e.id, created_at: e.created_at, instagram: e.instagram, name: e.full_name, phone: e.phone, place: place(e.city, e.country),
      match: c ? { code: c.code, name: c.full_name, phone: c.phone, place: place(c.area, c.country) } : null
    };
  });
  const joinEn = `${SITE_URL}/en/join`;
  const joinAr = `${SITE_URL}/ar/join`;
  const qr = (url: string) => QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } });
  const [qrEn, qrAr] = await Promise.all([qr(joinEn), qr(joinAr)]);
  const list = o.customers
    .filter(c => !q || `${c.code} ${c.instagram || ""} ${(c.aliases || []).join(" ")} ${c.full_name} ${c.phone} ${c.email} ${c.area}`.toLowerCase().includes(q))
    .filter(c => (show === "owing" ? c.outstanding > 0.005 : show === "deposit" ? c.depositHeld > 0.005 : show === "flagged" ? c.flag !== "OK" : show === "nophone" ? !c.phone : show === "igform" ? !!form.get(c.id)?.ig_form_at : true))
    .sort((a, b) => b.code.localeCompare(a.code));
  const chips: [string, string, number][] = [
    ["", "Everyone", o.customers.length],
    ["owing", "Owe money", o.customers.filter(c => c.outstanding > 0.005).length],
    ["deposit", "Deposit held", o.customers.filter(c => c.depositHeld > 0.005).length],
    ["nophone", "No WhatsApp number", o.customers.filter(c => !c.phone).length],
    ["igform", "Instagram form", o.customers.filter(c => !!form.get(c.id)?.ig_form_at).length],
    ["flagged", "Flagged", o.customers.filter(c => c.flag !== "OK").length]
  ];
  // website sign-ups whose Instagram handle is another buyer's, waiting for staff (0015)
  const linked = new Set(o.data.customers.map(c => c.profile_id).filter(Boolean));
  const { data: profs } = IS_PREVIEW ? { data: [] } : await adminClient()
    .from("profiles").select("id, full_name, email, phone, instagram, instagram_confirmed, created_at")
    .eq("role", "bidder").not("terms_accepted_at", "is", null).not("instagram", "is", null)
    .order("created_at", { ascending: false }).limit(1000);
  const byId = new Map((profs || []).map(p => [p.id, p]));
  const toMatch: SignUpRow[] = (profs || []).filter(p => !linked.has(p.id)).map(p => {
    const c = byHandle(o.data.customers.filter(x => !x.demo), p.instagram);
    const holder = c?.profile_id ? byId.get(c.profile_id) : undefined;
    return {
      profileId: p.id, created_at: p.created_at, name: p.full_name, email: p.email, phone: p.phone || "", instagram: p.instagram,
      match: c ? { id: c.id, code: c.code, name: c.full_name, phone: c.phone, email: c.email, linked: !!c.profile_id, linkedTo: holder ? `${holder.full_name} (${holder.email})` : "another account" } : null
    };
  });
  // buyers whose handle came from a website sign-up nobody has checked yet
  const unchecked = new Set((profs || []).filter(p => !p.instagram_confirmed).map(p => p.id));
  return (
    <div className="stack" style={{ gap: 16 }}>
      {toMatch.length ? <SignUpsToMatch rows={toMatch} /> : null}
      {entries.length ? <FormEntries rows={entries} /> : null}
      <div className="adm-head">
        <div>
          <h1 className="disp">Buyers</h1>
          <p className="fine">Everyone who has won a lot on Instagram or the website, and everyone who registered on the website. Each has a buyer code (B0001) used on invoices.</p>
        </div>
        <form className="inline-form" action="/admin/office/buyers">
          {show ? <input type="hidden" name="show" value={show} /> : null}
          <input name="q" defaultValue={sp.q || ""} placeholder="@handle, name, phone, code…" aria-label="Find a buyer" />
          <button className="btn sm">Find</button>
        </form>
      </div>
      <NewBuyer />
      <FormLink en={joinEn} ar={joinAr} qrEn={qrEn} qrAr={qrAr} />
      <div className="chips">
        {chips.map(([k, label, n]) => (
          <Link key={k} className="chip" href={`/admin/office/buyers${k ? `?show=${k}` : ""}`} aria-pressed={k === show}>{label}<small>{n}</small></Link>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="empty">No buyers found.</p>
      ) : (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr><th>Code</th><th>Instagram</th><th>Name</th><th>WhatsApp</th><th>Country</th><th className="n">Lots won</th><th className="n">Bought</th><th className="n">Owes</th><th className="n">Deposit held</th><th>Flag</th></tr>
            </thead>
            <tbody>
              {list.slice(0, 500).map(c => (
                <tr key={c.id}>
                  <td className="mono"><Link href={`/admin/office/buyers/${c.code}`}>{c.code}</Link>{c.demo ? <small className="sub">demo</small> : null}{c.instagram && ((c.profile_id && unchecked.has(c.profile_id)) || form.get(c.id)?.ig_unchecked) ? <small className="sub">handle not checked</small> : null}</td>
                  <td>{c.instagram ? `@${c.instagram}` : ""}{c.aliases?.length ? <small className="sub">also {c.aliases.map(a => `@${a}`).join(", ")}</small> : null}</td>
                  <td>{c.full_name}</td>
                  <td className="mono nowrap">{c.phone || <span className="warn-ink">missing</span>}</td>
                  <td>{c.country || "UAE"}</td>
                  <td className="n">{c.lotsWon || ""}</td>
                  <td className="n">{c.bought ? amt(c.bought) : ""}</td>
                  <td className="n">{c.outstanding > 0.005 ? <b className="warn-ink">{amt(c.outstanding)}</b> : ""}</td>
                  <td className="n">{c.depositHeld > 0.005 ? amt(c.depositHeld) : ""}</td>
                  <td>{c.flag !== "OK" ? <span className="pill warn">{c.flag}</span> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > 500 ? <p className="fine">Showing the newest 500 of {list.length}. Search to find others.</p> : null}
      <p className="fine">Total owed by buyers: {aed(o.customers.filter(c => !c.demo).reduce((t, c) => t + Math.max(0, c.outstanding), 0))}.</p>
    </div>
  );
}
