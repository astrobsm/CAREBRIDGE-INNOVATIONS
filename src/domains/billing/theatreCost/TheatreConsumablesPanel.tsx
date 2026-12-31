/**
 * Theatre consumables cost on the operation page (wording owner-confirmed 31 Dec 2026).
 * Suggested bill lines from the post-operative note; billing staff confirm or
 * edit each one before it goes on the operation's bill. Nothing is added by
 * itself. See theatreCost.ts.
 */
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { Receipt, Check, Trash2, AlertTriangle } from 'lucide-react';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { useAuth } from '../../../contexts/AuthContext';
import { pickableConsumables, formatCurrency } from '../../../data/surgicalConsumables';
import { billableConsumables } from '../../owner-signoff/overrides';
import { useSignoffOverrides } from '../../owner-signoff/overrideStore';
import type { Invoice, PostOperativeNote } from '../../../types';
import {
  THEATRE_COST_WORDING_CONFIRMED, itemsFromNote, suggestLines, quantityFor, theatreInvoiceId,
  upsertTheatreLine, removeTheatreLine, theatreTotal, confirmedFor, lineProblem,
  type SuggestedLine, type PricedCandidate,
} from './theatreCost';

export const TheatreCostDraftBadge = () => (THEATRE_COST_WORDING_CONFIRMED ? null : (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="theatre-cost-draft">Draft</span>
));

/** Whoever can see and edit bills today (the Billing menu's permission). */
export const canEditBills = (hasPermission: (p: string) => boolean) => hasPermission('manage_billing') || hasPermission('view_invoices');

const NOT_LISTED = '__not_listed__';

interface RowProps {
  line: SuggestedLine;
  onBill: Invoice | undefined;
  surgeryId: string;
  canEdit: boolean;
  onConfirm: (l: { key: string; kind: SuggestedLine['item']['kind']; consumableId: string | null; description: string; unit: string; quantity: number; unitPrice: number }) => Promise<void>;
  onRemove: (key: string) => Promise<void>;
}

function Row({ line, onBill, surgeryId, canEdit, onConfirm, onRemove }: RowProps) {
  const { item, candidates } = line;
  const existing = confirmedFor(onBill, surgeryId, item.key);
  const [choiceId, setChoiceId] = useState<string>(line.chosen?.id ?? (line.priceMissing ? NOT_LISTED : ''));
  const chosen: PricedCandidate | null = candidates.find(c => c.id === choiceId) ?? null;
  const [qty, setQty] = useState<string>(line.quantity != null ? String(line.quantity) : '');
  const [price, setPrice] = useState<string>(line.chosen ? String(line.chosen.unitPrice) : '');
  const [desc, setDesc] = useState<string>(item.noteText.replace(/^[^:]+:\s*/, ''));
  const [unit, setUnit] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const pick = (id: string) => {
    setChoiceId(id);
    const c = candidates.find(x => x.id === id) ?? null;
    setPrice(c ? String(c.unitPrice) : '');
    const q = quantityFor(item, c);
    setQty(q != null ? String(q) : '');
  };

  const manual = choiceId === NOT_LISTED;
  const description = chosen ? `${chosen.name}${item.size ? ` — ${item.size}` : ''}` : desc;
  const unitText = chosen ? chosen.unit : unit;
  const draft = { quantity: Number(qty), unitPrice: Number(price), description, unit: unitText };
  const problem = !chosen && !manual ? 'Choose the item from the price list' : lineProblem(draft);

  const confirm = async () => {
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      await onConfirm({ key: item.key, kind: item.kind, consumableId: chosen?.id ?? null, ...draft });
    } finally { setBusy(false); }
  };

  return (
    <li className="py-3 border-b border-gray-100 last:border-0" data-testid={`theatre-line-${item.key}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-gray-900">{item.noteText}</p>
          <p className="text-xs text-gray-500">From the post-operative note{item.noteCount != null ? ` · count in note: ${item.noteCount}` : ''}</p>
        </div>
        {existing ? (
          <span className="rounded-full bg-green-50 border border-green-200 px-2 py-0.5 text-xs text-green-800">
            On the bill: {existing.quantity} × {formatCurrency(existing.unitPrice)} = {formatCurrency(existing.amount ?? existing.total ?? 0)}
          </span>
        ) : line.priceMissing ? (
          <span className="rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-xs text-red-800 flex items-center gap-1"><AlertTriangle className="w-3 h-3" />Price missing</span>
        ) : (
          <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs text-amber-800">Suggested — not on the bill</span>
        )}
      </div>

      {canEdit && (
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <label className="sm:col-span-5 text-xs text-gray-600">Item on the price list
            <select className="input mt-0.5 w-full" value={choiceId} onChange={e => pick(e.target.value)} aria-label="Item on the price list">
              {!line.chosen && <option value="">Choose…</option>}
              {candidates.map(c => (
                <option key={c.id} value={c.id}>{c.name} — {formatCurrency(c.unitPrice)} per {c.unit}{c.priceToConfirm ? ' (price to confirm)' : ''}</option>
              ))}
              <option value={NOT_LISTED}>Not on the price list — enter a price</option>
            </select>
          </label>
          {manual && (<>
            <label className="sm:col-span-3 text-xs text-gray-600">What it is
              <input className="input mt-0.5 w-full" value={desc} onChange={e => setDesc(e.target.value)} aria-label="What it is" />
            </label>
            <label className="sm:col-span-2 text-xs text-gray-600">Price is per
              <input className="input mt-0.5 w-full" placeholder="e.g. vial, pack" value={unit} onChange={e => setUnit(e.target.value)} aria-label="Price is per" />
            </label>
          </>)}
          <label className="sm:col-span-1 text-xs text-gray-600">Qty{chosen ? ` (${chosen.unit})` : ''}
            <input className="input mt-0.5 w-full" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} aria-label="Quantity" />
          </label>
          <label className="sm:col-span-2 text-xs text-gray-600">Unit price (₦)
            <input className="input mt-0.5 w-full" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} aria-label="Unit price" />
          </label>
          <div className="sm:col-span-12 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary btn-sm flex items-center gap-1" disabled={busy} onClick={confirm}>
              <Check className="w-4 h-4" />{existing ? 'Update the bill line' : 'Confirm and add to the bill'}
            </button>
            {existing && (
              <button type="button" className="btn btn-secondary btn-sm flex items-center gap-1" disabled={busy}
                onClick={async () => { setBusy(true); try { await onRemove(item.key); } finally { setBusy(false); } }}>
                <Trash2 className="w-4 h-4" />Take off the bill
              </button>
            )}
            {problem && <span className="text-xs text-gray-500">{problem}</span>}
            {!problem && Number(qty) > 0 && Number(price) > 0 && (
              <span className="text-xs text-gray-700">Line total {formatCurrency(Math.round(Number(qty) * Number(price)))}</span>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function TheatreConsumablesPanel({ note }: { note: PostOperativeNote }) {
  const { user, hasPermission } = useAuth();
  const overrides = useSignoffOverrides();
  const canEdit = canEditBills(hasPermission);
  const invoiceId = theatreInvoiceId(note.surgeryId);
  const invoice = useLiveQuery(() => db.invoices.get(invoiceId), [invoiceId]);

  const lines = useMemo(
    () => suggestLines(itemsFromNote(note), billableConsumables(pickableConsumables(), overrides)),
    [note, overrides],
  );
  const { total, lines: onBill } = theatreTotal(invoice, note.surgeryId);

  const write = async (change: (current: Invoice | undefined) => Invoice) => {
    let saved: Invoice | undefined;
    await db.transaction('rw', db.invoices, async () => {
      saved = change(await db.invoices.get(invoiceId));
      await db.invoices.put(saved);
    });
    if (saved) void syncRecord('invoices', saved as unknown as Record<string, unknown>);
  };

  const onConfirm: RowProps['onConfirm'] = async l => {
    if (!user) { toast.error('Sign in again'); return; }
    try {
      await write(cur => upsertTheatreLine(cur, {
        surgeryId: note.surgeryId, patientId: note.patientId, hospitalId: note.hospitalId || user.hospitalId || 'hospital-1',
        procedureName: note.procedureName, userId: user.id, now: new Date(),
      }, l));
      toast.success('Bill line saved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the bill line');
    }
  };

  const onRemove = async (key: string) => {
    try {
      await write(cur => {
        if (!cur) throw new Error('Nothing on the bill');
        return removeTheatreLine(cur, note.surgeryId, key, new Date());
      });
      toast.success('Taken off the bill');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not change the bill');
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-sm p-4 border border-gray-100" data-testid="theatre-consumables-panel">
      <h3 className="font-semibold text-gray-900 mb-1 flex items-center gap-2">
        <Receipt className="w-5 h-5 text-emerald-600" />
        Theatre consumables cost<TheatreCostDraftBadge />
      </h3>
      <p className="text-xs text-gray-600 mb-3">
        Suggested from what the note says was used, priced from the price list. Nothing goes on the bill until a member of the billing staff confirms each line.
        Quantities are filled only when the note gives a count in the price list's unit; check every quantity against what was used.
      </p>
      <div className="mb-3 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-sm flex flex-wrap justify-between gap-2" data-testid="theatre-cost-total">
        <span>On the bill for this operation: <strong>{onBill}</strong> line{onBill === 1 ? '' : 's'}</span>
        <span>Theatre consumables total: <strong>{formatCurrency(total)}</strong></span>
      </div>
      {invoice && <p className="text-xs text-gray-500 mb-2">Bill {invoice.invoiceNumber} · {invoice.status}</p>}
      {!canEdit && <p className="text-xs text-gray-500 mb-2">Only billing staff can add these to the bill.</p>}
      {lines.length === 0 ? (
        <p className="text-sm text-gray-500">The note lists no sutures, dressings, drains, catheter or implant.</p>
      ) : (
        <ul>
          {lines.map(l => (
            <Row key={l.item.key} line={l} onBill={invoice} surgeryId={note.surgeryId} canEdit={canEdit} onConfirm={onConfirm} onRemove={onRemove} />
          ))}
        </ul>
      )}
    </div>
  );
}

export default TheatreConsumablesPanel;
