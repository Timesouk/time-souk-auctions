"use client";
// A buyer's Instagram handles: their own, and others they bid from. Wins under any of them go on this buyer's invoice.
import { useState } from "react";
import { ConfirmButton, Msg, useAction } from "@/components/admin/ui";
import { addBuyerAlias, mergeBuyers, removeBuyerAlias } from "@/app/(admin)/admin/office/actions";

export function BuyerHandles({ customerId, code, main, aliases, admin }: { customerId: string; code: string; main: string | null; aliases: string[]; admin: boolean }) {
  const [handle, setHandle] = useState("");
  const add = useAction();
  const merge = useAction();
  // the handle is a buyer of its own: offer to merge it into this one
  const other = add.msg && !add.msg.ok && add.msg.id ? add.msg.id : null;
  const otherCode = other ? /buyer ([A-Z]\d+)/i.exec(add.msg?.message || "")?.[1] || "that buyer" : "";
  return (
    <section className="panel-card stack" style={{ gap: 10 }}>
      <span className="k">Instagram handles</span>
      <p className="fine">
        {main ? <>Their handle: <b>@{main}</b>. </> : null}
        Bids from more than one account? Add the others: wins under any of them go on {code}&apos;s invoice. Already a buyer of its own? Type it anyway (or their buyer code) to merge them.
      </p>
      {aliases.length ? (
        <ul className="handles">
          {aliases.map(a => <AliasLine key={a} customerId={customerId} handle={a} />)}
        </ul>
      ) : null}
      <form
        className="inline-form"
        onSubmit={e => {
          e.preventDefault();
          merge.setMsg(null);
          add.run(() => addBuyerAlias(customerId, handle), r => r.ok && setHandle(""));
        }}
      >
        <input style={{ minWidth: 250 }} value={handle} onChange={e => setHandle(e.target.value)} placeholder="@other.account or buyer code" aria-label="Another Instagram handle, or the buyer code of the same person" autoCapitalize="none" spellCheck={false} />
        <button className="btn sm" disabled={add.pending || !handle.trim()}>Add handle</button>
      </form>
      <Msg r={add.msg} />
      {other ? (
        admin ? (
          <div className="stack" style={{ gap: 6 }}>
            <p className="fine">
              Merging moves everything of {otherCode} to {code}: the lots they won go on {code}&apos;s invoices, their handle becomes one of {code}&apos;s,
              their details fill in any empty ones here, and {otherCode} is deleted. Not possible while {otherCode} has payments, card links, private sales or a website account.
            </p>
            <div>
              <ConfirmButton label={`Same person: merge ${otherCode} into ${code}`} confirm="Merge them? Tap again" disabled={merge.pending} onConfirm={() => merge.run(() => mergeBuyers(customerId, other), r => r.ok && add.setMsg(null))} />
            </div>
          </div>
        ) : <p className="fine">Only an admin can merge two buyers.</p>
      ) : null}
      <Msg r={merge.msg} />
    </section>
  );
}

function AliasLine({ customerId, handle }: { customerId: string; handle: string }) {
  const { pending, msg, run } = useAction();
  return (
    <li>
      <span className="mono">@{handle}</span>
      <ConfirmButton label="Remove" confirm="Remove it? Tap again" disabled={pending} onConfirm={() => run(() => removeBuyerAlias(customerId, handle))} />
      <Msg r={msg && !msg.ok ? msg : null} />
    </li>
  );
}
