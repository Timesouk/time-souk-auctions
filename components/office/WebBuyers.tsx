"use client";
// Website buyer accounts in the back office: sign-ups to match, and handles not checked yet.
import { ConfirmButton, Msg, useAction } from "@/components/admin/ui";
import { useState } from "react";
import { confirmBuyerInstagram, dismissFormEntry, linkFormEntry, linkSignUp, separateSignUp } from "@/app/(admin)/admin/office/web-actions";

export type SignUpRow = {
  profileId: string; created_at: string; name: string; email: string; phone: string; instagram: string;
  match: { id: string; code: string; name: string; phone: string; email: string; linked: boolean; linkedTo: string } | null;
};

export function SignUpsToMatch({ rows }: { rows: SignUpRow[] }) {
  return (
    <section className="panel-card stack" style={{ gap: 10 }}>
      <h2 className="h3">Website sign-ups to match · {rows.length}</h2>
      <p className="fine">
        These people registered with an Instagram handle that already belongs to a buyer, and their email doesn’t match that buyer’s.
        Message the handle on Instagram to check who it is. Same person: press Link (their account then shows that buyer’s purchases and deposits).
        Different person: press Keep separate (they get a buyer code of their own, without the handle; the handle’s Instagram wins stay with the existing buyer).
      </p>
      <div className="tbl-wrap">
        <table>
          <thead><tr><th>Signed up</th><th>Website account</th><th>Existing buyer with that handle</th><th /></tr></thead>
          <tbody>{rows.map(r => <SignUpLine key={r.profileId} r={r} />)}</tbody>
        </table>
      </div>
    </section>
  );
}

function SignUpLine({ r }: { r: SignUpRow }) {
  const { pending, msg, run } = useAction();
  return (
    <tr>
      <td className="fine">{r.created_at.slice(0, 10)}</td>
      <td><b>{r.name}</b> <span className="fine">@{r.instagram}</span><div className="fine">{r.email} · {r.phone}</div></td>
      <td>
        {r.match ? <><b className="mono">{r.match.code}</b> {r.match.name}<div className="fine">{[r.match.email, r.match.phone].filter(Boolean).join(" · ") || "no contact details"}</div></> : "—"}
        {r.match?.linked ? <div className="fine">Already linked to the website account of {r.match.linkedTo}, handle not checked</div> : null}
      </td>
      <td>
        <div className="stack" style={{ gap: 6 }}>
          {r.match ? (
            <ConfirmButton
              label={r.match.linked ? `The handle is theirs: take it off ${r.match.code}` : `Same person: link to ${r.match.code}`}
              confirm="Checked on Instagram it’s them? Tap again"
              disabled={pending}
              onConfirm={() => run(() => linkSignUp(r.profileId, r.match!.id, r.match!.linked))}
            />
          ) : null}
          <ConfirmButton label="Different person: keep separate" confirm="Give them their own buyer code? Tap again" disabled={pending} onConfirm={() => run(() => separateSignUp(r.profileId))} />
        </div>
        <Msg r={msg} />
      </td>
    </tr>
  );
}

/** A buyer's Instagram handle came from their website sign-up or the Instagram form, and staff haven't checked it yet. */
export function UncheckedHandle({ customerId, handle, form = false }: { customerId: string; handle: string; form?: boolean }) {
  const { pending, msg, run } = useAction();
  return (
    <div className="alert info stack" style={{ gap: 8 }}>
      <span>
        @{handle} was typed {form ? "on the Instagram registration form" : "at website sign-up"} and hasn’t been checked. Before invoicing an Instagram win to this buyer,
        message @{handle} on Instagram and make sure it’s the same person (name and WhatsApp number above).
      </span>
      <div><button className="btn sm" type="button" disabled={pending} onClick={() => run(() => confirmBuyerInstagram(customerId))}>Instagram checked: it’s them</button></div>
      <Msg r={msg} />
    </div>
  );
}

export type FormEntryRow = {
  id: string; created_at: string; instagram: string; name: string; phone: string; place: string;
  match: { code: string; name: string; phone: string; place: string } | null;
};

/** Instagram form entries whose handle is an existing buyer's, with another WhatsApp number. */
export function FormEntries({ rows }: { rows: FormEntryRow[] }) {
  return (
    <section className="panel-card stack" style={{ gap: 10 }}>
      <h2 className="h3">Instagram form entries to check · {rows.length}</h2>
      <p className="fine">
        These handles already belong to a buyer with another WhatsApp number, so nothing was changed. Message the handle on Instagram.
        Same person (a new number or address): press Update. Someone typed another person’s handle: press Not them.
      </p>
      <div className="tbl-wrap">
        <table>
          <thead><tr><th>Sent</th><th>From the form</th><th>The buyer with that handle now</th><th /></tr></thead>
          <tbody>{rows.map(r => <FormEntryLine key={r.id} r={r} />)}</tbody>
        </table>
      </div>
    </section>
  );
}

function FormEntryLine({ r }: { r: FormEntryRow }) {
  const { pending, msg, run } = useAction();
  return (
    <tr>
      <td className="fine nowrap">{r.created_at.slice(0, 10)}</td>
      <td><b>{r.name}</b> <span className="fine">@{r.instagram}</span><div className="fine">{r.phone} · {r.place}</div></td>
      <td>{r.match ? <><b className="mono">{r.match.code}</b> {r.match.name}<div className="fine">{[r.match.phone, r.match.place].filter(Boolean).join(" · ") || "no details"}</div></> : "—"}</td>
      <td>
        <div className="stack" style={{ gap: 6 }}>
          {r.match ? <ConfirmButton label={`Same person: update ${r.match.code}`} confirm="Checked on Instagram it’s them? Tap again" disabled={pending} onConfirm={() => run(() => linkFormEntry(r.id))} /> : null}
          <ConfirmButton label="Not them: drop it" confirm="Drop this entry? Tap again" disabled={pending} onConfirm={() => run(() => dismissFormEntry(r.id))} />
        </div>
        <Msg r={msg} />
      </td>
    </tr>
  );
}

/** The Instagram registration link, to copy or show as a QR code on the live. */
export function FormLink({ en, ar, qrEn, qrAr }: { en: string; ar: string; qrEn: string; qrAr: string }) {
  const [copied, setCopied] = useState("");
  const [qr, setQr] = useState<"" | "en" | "ar">("");
  const copy = async (url: string, which: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(which);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      window.prompt("Copy the link:", url);
    }
  };
  const svg = qr === "ar" ? qrAr : qrEn;
  return (
    <section className="panel-card stack" style={{ gap: 10 }}>
      <h2 className="h3">Instagram registration link</h2>
      <p className="fine">
        For Instagram auctions: no account, no email, no password. People who register go straight into Buyers (marked <i>handle not checked</i>) and can add a deposit.
        Links aren’t tappable in Instagram comments: put it in your bio and a story link sticker, send it by DM, or show the QR code on the live.
      </p>
      <div className="stack" style={{ gap: 6 }}>
        {([["en", "English", en], ["ar", "Arabic", ar]] as const).map(([k, label, url]) => (
          <div key={k} className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="fine" style={{ minWidth: 56 }}>{label}</span>
            <code className="mono" style={{ wordBreak: "break-all" }}>{url}</code>
            <button type="button" className="btn sm" onClick={() => copy(url, k)}>{copied === k ? "Copied" : "Copy"}</button>
            <button type="button" className="btn sm" aria-pressed={qr === k} onClick={() => setQr(qr === k ? "" : k)}>{qr === k ? "Hide QR code" : "QR code"}</button>
          </div>
        ))}
      </div>
      {qr ? (
        <div className="stack" style={{ gap: 8, alignItems: "flex-start" }}>
          <div style={{ width: 220, background: "#fff", padding: 10, border: "1px solid var(--bo-line)" }} dangerouslySetInnerHTML={{ __html: svg }} />
          <a className="btn sm" download={`time-souk-register-${qr}.svg`} href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}>Download QR code</a>
        </div>
      ) : null}
    </section>
  );
}
