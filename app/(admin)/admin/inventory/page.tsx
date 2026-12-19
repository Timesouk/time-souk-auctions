// The owner's private inventory. Anyone else who opens this address gets "page not found".
import { notFound } from "next/navigation";
import { IS_PREVIEW } from "@/lib/env";
import { dubaiToday, inventoryGate, loadInventory } from "@/lib/inventory/access";
import { inventoryView } from "@/lib/inventory/calc";
import { sampleInventory } from "@/lib/inventory/sample";
import { Board } from "@/components/inventory/Board";
import { SetPasswordForm, UnlockForm } from "@/components/inventory/Gate";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inventory", robots: { index: false, follow: false } };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const sp = await searchParams;
  const today = dubaiToday();
  if (IS_PREVIEW) {
    const data = sampleInventory(today);
    return <Board view={inventoryView(data, today, sp.p)} people={data.people} money={data.money} preview />;
  }
  const gate = await inventoryGate();
  switch (gate.state) {
    case "not-owner":
      notFound();
    case "setup":
      return (
        <div className="stack ivt-setup">
          <h1 className="disp">Inventory</h1>
          <p className="alert">{gate.message}</p>
        </div>
      );
    case "no-owner":
      return (
        <div className="stack ivt-setup">
          <h1 className="disp">Inventory</h1>
          <p className="fine">The private inventory has no owner yet. In Supabase › SQL Editor › New query, run this with the owner&apos;s own sign-in email:</p>
          <pre className="ivt-code">select public.inventory_owner(&apos;you@yourdomain.com&apos;);</pre>
          <p className="fine">Then reload this page. Only that person will see Inventory in the menu and be able to open it.</p>
        </div>
      );
    case "no-password":
      return <SetPasswordForm />;
    case "locked":
      return <UnlockForm lockedUntil={gate.lockedUntil} />;
  }
  const data = await loadInventory();
  return <Board view={inventoryView(data, today, sp.p)} people={data.people} money={data.money} preview={false} />;
}
