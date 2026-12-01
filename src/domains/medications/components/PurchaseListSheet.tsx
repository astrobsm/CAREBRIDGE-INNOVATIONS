/**
 * The purchase list for an out-of-hospital pharmacy: two checklists, the
 * current medicines and the consumables still open on the patient's
 * requests, each ticked unless already dispensed. A doctor may mark the
 * ticked items "patient to buy outside", so the in-hospital pharmacy sees
 * them flagged and does not dispense them too. Then Download PDF or Share
 * (Web Share with the PDF, else WhatsApp with the list as text).
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FileDown, Share2 } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { Sheet } from '../../../components/motion';
import type { ShoppingItem } from '../shoppingList';
import type { ShoppingPdfInput } from '../shoppingListPdf';
import {
  consumableKey, defaultTicked, linesByRequest, medicineKey, selectPurchase, type PurchaseConsumable,
} from '../../consumables/purchaseList';
import { unitText } from '../../consumables/catalogue';
import { markBoughtOutside } from '../../consumables/service';

interface Props {
  open: boolean;
  onClose: () => void;
  medicines: ShoppingItem[];
  consumables: PurchaseConsumable[];
  /** A doctor may mark the ticked items "patient to buy outside". */
  doctor: boolean;
  base: Omit<ShoppingPdfInput, 'items' | 'consumables'>;
}

function Row({ checked, onChange, title, detail, flag }: { checked: boolean; onChange: () => void; title: string; detail: string; flag?: string }) {
  return (
    <li>
      <label className="flex items-start gap-3 px-3 py-2.5 cursor-pointer">
        <input type="checkbox" checked={checked} onChange={onChange} className="mt-1 h-5 w-5 rounded border-gray-300" />
        <span className="flex-1 min-w-0 text-sm">
          <span className="font-medium text-gray-900">{title}</span>
          <span className="block text-xs text-gray-600">{detail}</span>
          {flag && <span className="inline-block mt-0.5 text-xs rounded-full px-2 py-0.5 bg-gray-100 text-gray-700">{flag}</span>}
        </span>
      </label>
    </li>
  );
}

export default function PurchaseListSheet({ open, onClose, medicines, consumables, doctor, base }: Props) {
  const { user } = useAuth();
  const [ticked, setTicked] = useState<Set<string>>(() => defaultTicked(medicines, consumables));
  // Opt-in: exporting a list must not, by itself, stop the in-hospital pharmacy dispensing.
  const [markOutside, setMarkOutside] = useState(false);
  const [busy, setBusy] = useState(false);
  // Fresh ticks each time the sheet opens.
  useEffect(() => {
    if (open) { setTicked(defaultTicked(medicines, consumables)); setMarkOutside(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = (k: string) => setTicked(t => { const n = new Set(t); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const chosen = selectPurchase(medicines, consumables, ticked);
  const count = chosen.medicines.length + chosen.consumables.length;

  const go = async (share: boolean) => {
    if (!count) return;
    setBusy(true);
    try {
      // The share sheet first, while the tap still counts as the user's gesture; then the marking.
      const m = await import('../shoppingListPdf');
      const input: ShoppingPdfInput = { ...base, items: chosen.medicines, consumables: chosen.consumables };
      if (share) await m.shareShoppingPdf(input); else m.downloadShoppingPdf(input);
      if (doctor && markOutside && user) {
        const meds = new Map<string, string[]>();
        for (const x of chosen.medicines) if (!x.dispensed) meds.set(x.prescriptionId, [...(meds.get(x.prescriptionId) ?? []), x.lineRef]);
        const changed = await markBoughtOutside(linesByRequest(chosen.consumables), meds, user);
        if (changed) toast.success('Marked "patient to buy outside" for the in-hospital pharmacy');
      }
    } catch (e) {
      console.error('[purchase list] export failed:', e);
      toast.error(e instanceof Error ? e.message : 'Could not make the purchase list');
    } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onClose={onClose} label="Purchase list" size="lg" scroll="content">
      {() => (
        <div className="flex flex-col min-h-0 h-full">
          <div className="px-4 sm:px-6 pt-4 pb-2 border-b border-gray-100">
            <h2 className="text-lg font-bold text-gray-900">Purchase list</h2>
            <p className="text-xs text-gray-600">For the patient to buy from an outside pharmacy. Ticked: everything not yet dispensed here.</p>
          </div>
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-4">
            <div>
              <p className="text-sm font-semibold text-gray-900">Medicines ({medicines.length})</p>
              {medicines.length === 0 ? <p className="text-sm text-gray-500">No current medicines.</p> : (
                <ul className="mt-1 rounded-lg border border-gray-200 divide-y divide-gray-100">
                  {medicines.map(m => (
                    <Row key={medicineKey(m)} checked={ticked.has(medicineKey(m))} onChange={() => toggle(medicineKey(m))}
                      title={m.name} detail={`${m.directions || 'as directed'} · Qty: ${m.quantity}`}
                      flag={m.dispensed ? 'Already dispensed here' : m.outside ? 'Buying outside' : undefined} />
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="text-sm font-semibold text-gray-900">Consumables ({consumables.length})</p>
              {consumables.length === 0 ? <p className="text-sm text-gray-500">No open consumable requests.</p> : (
                <ul className="mt-1 rounded-lg border border-gray-200 divide-y divide-gray-100">
                  {consumables.map(c => (
                    <Row key={consumableKey(c)} checked={ticked.has(consumableKey(c))} onChange={() => toggle(consumableKey(c))}
                      title={`${c.name}${c.variant ? ` — ${c.variant}` : ''}`} detail={`Qty: ${unitText(c.quantity, c.unit)}${c.note ? ` · ${c.note}` : ''}`}
                      flag={c.dispensed ? 'Already dispensed here' : c.outside ? 'Buying outside' : undefined} />
                  ))}
                </ul>
              )}
            </div>
            {doctor && (
              <label className="flex items-start gap-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 cursor-pointer">
                <input type="checkbox" checked={markOutside} onChange={() => setMarkOutside(v => !v)} className="mt-1 h-5 w-5 rounded border-gray-300" />
                <span className="text-sm text-orange-900">Mark the ticked items as "patient to buy outside"
                  <span className="block text-xs text-orange-800">The in-hospital pharmacy sees them flagged and does not dispense them. Items already dispensed are not changed.</span>
                </span>
              </label>
            )}
          </div>
          <div className="px-4 sm:px-6 py-3 border-t border-gray-100 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="btn btn-ghost">Close</button>
            <button type="button" onClick={() => void go(false)} disabled={busy || !count} className="btn btn-secondary"><FileDown size={16} /> Download PDF</button>
            <button type="button" onClick={() => void go(true)} disabled={busy || !count} className="btn btn-primary"><Share2 size={16} /> Share</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
