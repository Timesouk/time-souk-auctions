"use client";
// Website buyer accounts in the back office: bank-transfer deposits they told us about, and sign-ups to match.
import { useState } from "react";
import { ConfirmButton, Msg, useAction } from "@/components/admin/ui";
import { dismissDepositNotice, linkSignUp, recordDepositNotice } from "@/app/(admin)/admin/office/web-actions";

export type NoticeRow = { id: string; created_at: string; amount: number; code: string; name: string; instagram: string | null; phone: string };

export function DepositNotices({ rows }: { rows: NoticeRow[] }) {
  return (
    <section className="panel-card stack" style={{ gap: 10 }}>
      <h2 className="h3">Deposits buyers say they sent · {rows.length}</h2>
      <p className="fine">From the website (My account › Add a deposit › bank transfer). When the money is in the bank, press Record: it goes on Payments as their deposit. Change the amount first if a different amount arrived.</p>
      <div className="tbl-wrap">
        <table>
          <thead><tr><th>Sent</th><th>Buyer</th><th className="n">Amount</th><th /></tr></thead>
          <tbody>{rows.map(r => <NoticeLine key={r.id} r={r} />)}</tbody>
        </table>
      </div>
    </section>
  );
}

function NoticeLine({ r }: { r: NoticeRow }) {
  const { pending, msg, run } = useAction();
  const [amount, setAmount] = useState(String(r.amount));
  return (
    <tr>
      <td className="fine">{new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
      <td><b className="mono">{r.code}</b> {r.name}{r.instagram ? <span className="fine"> @{r.instagram}</span> : null}{r.phone ? <div className="fine">{r.phone}</div> : null}</td>
      <td className="n"><input className="num" style={{ width: 110 }} value={amount} onChange={e => setAmount(e.target.value)} aria-label="Amount that arrived" /></td>
      <td>
        <div className="inline-form">
          <button className="btn sm pri" type="button" disabled={pending} onClick={() => run(() => recordDepositNotice(r.id, amount))}>Record</button>
          <ConfirmButton label="Not arrived" confirm="Take it off the list?" disabled={pending} onConfirm={() => run(() => dismissDepositNotice(r.id))} />
        </div>
        <Msg r={msg} />
      </td>
    </tr>
  );
}

export type SignUpRow = {
  profileId: string; created_at: string; name: string; email: string; phone: string; instagram: string;
  match: { id: string; code: string; name: string; phone: string; email: string; linked: boolean } | null;
};

export function SignUpsToMatch({ rows }: { rows: SignUpRow[] }) {
  return (
    <section className="panel-card stack" style={{ gap: 10 }}>
      <h2 className="h3">Website sign-ups to match · {rows.length}</h2>
      <p className="fine">
        These people registered with an Instagram handle that already belongs to a buyer, but their email and WhatsApp number don’t match that buyer’s.
        Check with them on Instagram. If it’s the same person, press Link: their account then shows that buyer’s purchases and deposits.
        If not, leave it: they can still bid on the website, and their Instagram wins stay with the existing buyer.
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
      <td>{r.match ? <><b className="mono">{r.match.code}</b> {r.match.name}<div className="fine">{[r.match.email, r.match.phone].filter(Boolean).join(" · ") || "no contact details"}</div></> : "—"}</td>
      <td>
        {r.match && !r.match.linked ? (
          <ConfirmButton label={`Same person: link to ${r.match.code}`} confirm="Checked it’s them? Tap again" disabled={pending} onConfirm={() => run(() => linkSignUp(r.profileId, r.match!.id))} />
        ) : <span className="fine">{r.match?.linked ? "That buyer already has a website account" : ""}</span>}
        <Msg r={msg} />
      </td>
    </tr>
  );
}
