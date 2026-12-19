// CSV downloads of the private inventory, for the owner with the page unlocked only.
import { NextResponse } from "next/server";
import { IS_PREVIEW } from "@/lib/env";
import { dubaiToday, inventoryGate, loadInventory } from "@/lib/inventory/access";
import { views } from "@/lib/inventory/calc";
import { sampleInventory } from "@/lib/inventory/sample";
import { kindLabel } from "@/lib/inventory/types";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // a cell starting with = + - @ would be read as a formula by Excel
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows: unknown[][]) => "\uFEFF" + rows.map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";

export async function GET(req: Request) {
  const what = new URL(req.url).searchParams.get("what") === "money" ? "money" : "watches";
  const today = dubaiToday();
  let data;
  if (IS_PREVIEW) data = sampleInventory(today);
  else {
    const g = await inventoryGate();
    if (g.state !== "open") return new NextResponse("Not found", { status: 404 });
    data = await loadInventory();
  }
  const name = (id: string | null) => (id ? data.people.find(p => p.id === id)?.name || "" : "");
  let rows: unknown[][];
  if (what === "watches") {
    rows = [["No.", "Watch", "Details", "Bought on", "Bought from", "Cost", "Asking", "Investor", "Investor's money", "Investor's share %", "Rolled over", "Sold on", "Sold for", "Sold to", "Received", "Still to come", "Profit", "Investor's profit", "Our profit", "Notes"]];
    for (const i of views(data, today)) {
      rows.push([i.code, i.watch, i.details, i.bought_on, i.bought_from, i.cost, i.asking, i.investorName, i.investor_id ? i.investorMoney : "", i.investor_id ? i.investorPct : "", i.investor_id && !i.investor_new ? "yes" : "", i.sold_on, i.sold_price, i.buyerName, i.sold ? (i.paid_now ?? i.sold_price) : "", i.buyerOwes || "", i.profit, i.investor_id && i.sold ? i.investorShare : "", i.ourProfit, i.notes]);
    }
  } else {
    rows = [["Date", "What", "Who", "Watch", "Amount", "Note"]];
    for (const m of data.money) rows.push([m.on_date, kindLabel(m.kind), name(m.person_id), m.item_id ? data.items.find(i => i.id === m.item_id)?.code || "" : "", m.amount, m.note]);
  }
  return new NextResponse(csv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="inventory-${what}-${today}.csv"`,
      "cache-control": "no-store"
    }
  });
}
