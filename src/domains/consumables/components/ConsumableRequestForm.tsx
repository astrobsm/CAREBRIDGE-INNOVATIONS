/**
 * The consumables request sheet: Category → Item → Size → Quantity → note,
 * "Add to request", then "Send to pharmacy". A search box finds any item
 * ("cannula 20", "NG 12", "Hera"). Mobile-first: one column, large targets.
 * Every request goes to the in-hospital pharmacy.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { SurgicalConsumable } from '../../../data/surgicalConsumables';
import {
  OTHER_ITEM_ID, defaultQuantityOf, quickQuantities, requestCategories, requestableItem, searchRequestable, variantFromQuery,
} from '../catalogue';
import { ConsumableRequestError, checkLine, lineLabel, type DraftLine } from '../requests';
import { saveConsumableRequest } from '../service';

interface Props {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  onDone: () => void;
  onCancel: () => void;
}

interface Editor { category: string; itemId: string; name: string; variant: string; quantity: string; note: string }

const emptyEditor = (category = ''): Editor => ({ category, itemId: '', name: '', variant: '', quantity: '', note: '' });

export default function ConsumableRequestForm({ patientId, hospitalId, admissionId, onDone, onCancel }: Props) {
  const { user } = useAuth();
  const categories = useMemo(() => requestCategories(), []);
  const [ed, setEd] = useState<Editor>(() => emptyEditor(categories[0]?.id ?? ''));
  const [lines, setLines] = useState<(DraftLine & { key: number })[]>([]);
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const items = categories.find(c => c.id === ed.category)?.items ?? [];
  const item: SurgicalConsumable | undefined = ed.itemId && ed.itemId !== OTHER_ITEM_ID ? requestableItem(ed.itemId) : undefined;
  const results = useMemo(() => (query.trim().length >= 2 ? searchRequestable(query, 8) : []), [query]);

  const pick = (c: SurgicalConsumable, variant?: string) => {
    setEd({ category: c.category, itemId: c.id, name: '', variant: variant ?? (c.variants?.length === 1 ? c.variants[0] : ''), quantity: String(defaultQuantityOf(c)), note: '' });
    setError('');
  };
  const chooseItem = (id: string) => {
    if (id === OTHER_ITEM_ID) { setEd(e => ({ ...emptyEditor(e.category), itemId: OTHER_ITEM_ID, quantity: '1' })); return; }
    const c = requestableItem(id);
    if (c) pick(c); else setEd(e => emptyEditor(e.category));
  };

  const draft = (): DraftLine | null => (ed.itemId
    ? { itemId: ed.itemId, name: ed.itemId === OTHER_ITEM_ID ? ed.name : undefined, variant: ed.variant || undefined, quantity: Number(ed.quantity), note: ed.note || undefined }
    : null);

  /** Check the item being edited; returns it, or null with the reason shown. */
  const checked = (): DraftLine | null => {
    const d = draft();
    if (!d) { setError('Choose an item.'); return null; }
    try { checkLine(d); setError(''); return d; } catch (e) {
      setError(e instanceof ConsumableRequestError ? e.message : 'Check the item.');
      return null;
    }
  };

  const add = () => {
    const d = checked();
    if (!d) return;
    setLines(ls => [...ls, { ...d, key: Date.now() + ls.length }]);
    setEd(emptyEditor(ed.category));
    setQuery('');
  };

  const save = async () => {
    if (!user) return;
    // The item still in the editor is sent too, once it is complete.
    let all: DraftLine[] = lines;
    if (ed.itemId) { const d = checked(); if (!d) return; all = [...lines, d]; }
    if (!all.length) { setError('Add at least one item.'); return; }
    setBusy(true);
    try {
      const r = await saveConsumableRequest({ patientId, hospitalId, admissionId, lines: all.map(({ itemId, name, variant, quantity, note }) => ({ itemId, name, variant, quantity, note })), notes }, user);
      toast.success(`Sent to the pharmacy: ${r.lines.length} item${r.lines.length === 1 ? '' : 's'}`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The request could not be saved');
    } finally { setBusy(false); }
  };

  const labelOf = (d: DraftLine) => {
    const c = d.itemId === OTHER_ITEM_ID ? undefined : requestableItem(d.itemId);
    return lineLabel({ name: c?.name ?? d.name ?? '', variant: d.variant, quantity: d.quantity, unit: c?.unit ?? 'piece' });
  };

  return (
    <div className="flex flex-col min-h-0 h-full">
      <div className="px-4 sm:px-6 pt-4 pb-2 border-b border-gray-100">
        <h2 className="text-lg font-bold text-gray-900">Request consumables</h2>
        <p className="text-xs text-gray-600">Goes to the in-hospital pharmacy. A doctor can later mark items for the patient to buy outside (Purchase list).</p>
      </div>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        {/* Search across every item */}
        <div>
          <label className="label" htmlFor="cr-search">Search all items</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input id="cr-search" value={query} onChange={e => setQuery(e.target.value)} className="input pl-9" placeholder="e.g. cannula 20, NG 12, Hera gel, Soluset" autoComplete="off" />
          </div>
          {results.length > 0 && (
            <ul className="mt-1 rounded-lg border border-gray-200 divide-y divide-gray-100 max-h-56 overflow-y-auto">
              {results.map(c => {
                const v = variantFromQuery(c, query);
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => { pick(c, v); setQuery(''); }} className="w-full text-left px-3 py-2.5 text-sm hover:bg-sky-50">
                      <span className="font-medium text-gray-900">{c.name}</span>{v && <span className="text-sky-700"> · {v}</span>}
                      <span className="block text-xs text-gray-500">{categories.find(k => k.id === c.category)?.name}{c.variants?.length ? ` · ${c.variants.length} sizes` : ''}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Category → Item → Size → Quantity → note */}
        <div className="rounded-xl border border-gray-200 p-3 space-y-3">
          <div>
            <label className="label" htmlFor="cr-cat">Category</label>
            <select id="cr-cat" value={ed.category} onChange={e => setEd(emptyEditor(e.target.value))} className="input">
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cr-item">Item</label>
            <select id="cr-item" value={ed.itemId} onChange={e => chooseItem(e.target.value)} className="input">
              <option value="">Choose…</option>
              {items.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={OTHER_ITEM_ID}>Other (type it)</option>
            </select>
          </div>
          {ed.itemId === OTHER_ITEM_ID && (
            <div>
              <label className="label" htmlFor="cr-name">Item name</label>
              <input id="cr-name" value={ed.name} onChange={e => setEd({ ...ed, name: e.target.value })} className="input" placeholder="What is needed" maxLength={120} />
            </div>
          )}
          {item?.variants?.length ? (
            <div>
              <label className="label" htmlFor="cr-size">Size</label>
              <select id="cr-size" value={ed.variant} onChange={e => setEd({ ...ed, variant: e.target.value })} className="input">
                <option value="">Choose the size…</option>
                {item.variants.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          ) : null}
          {ed.itemId && (
            <div>
              <label className="label" htmlFor="cr-qty">Quantity{item ? ` (${item.unit})` : ''}</label>
              <div className="flex flex-wrap items-center gap-2">
                <input id="cr-qty" type="number" inputMode="numeric" min={1} max={500} value={ed.quantity} onChange={e => setEd({ ...ed, quantity: e.target.value })} className="input w-24" />
                {quickQuantities(item).map(q => (
                  <button key={q} type="button" onClick={() => setEd({ ...ed, quantity: String(q) })}
                    className={`min-w-[2.75rem] px-3 py-2 rounded-lg border text-sm ${Number(ed.quantity) === q ? 'border-sky-600 bg-sky-50 text-sky-800' : 'border-gray-200'}`}>{q}</button>
                ))}
              </div>
            </div>
          )}
          {ed.itemId && (
            <div>
              <label className="label" htmlFor="cr-note">Note (optional)</label>
              <input id="cr-note" value={ed.note} onChange={e => setEd({ ...ed, note: e.target.value })} className="input" placeholder="e.g. all silicone, for theatre" maxLength={200} />
            </div>
          )}
          {item?.notes && <p className="text-xs text-gray-500">{item.notes}</p>}
          <button type="button" onClick={add} disabled={!ed.itemId} className="btn btn-secondary w-full sm:w-auto"><Plus size={16} /> Add to request</button>
        </div>

        {lines.length > 0 && (
          <div>
            <p className="text-sm font-semibold text-gray-900">On this request ({lines.length})</p>
            <ul className="mt-1 divide-y divide-gray-100 rounded-lg border border-gray-200">
              {lines.map(l => (
                <li key={l.key} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="flex-1 min-w-0">{labelOf(l)}{l.note && <span className="block text-xs text-gray-500">{l.note}</span>}</span>
                  <button type="button" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))} className="p-2 text-red-600" aria-label={`Remove ${labelOf(l)}`}><Trash2 size={16} /></button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <label className="label" htmlFor="cr-notes">Note for the pharmacy (optional)</label>
          <input id="cr-notes" value={notes} onChange={e => setNotes(e.target.value)} className="input" placeholder="e.g. needed before the 2 pm dressing" maxLength={500} />
        </div>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </div>
      <div className="px-4 sm:px-6 py-3 border-t border-gray-100 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
        <button type="button" onClick={() => void save()} disabled={busy || (!lines.length && !ed.itemId)} className="btn btn-primary">
          Send to pharmacy{lines.length + (ed.itemId ? 1 : 0) > 0 ? ` (${lines.length + (ed.itemId ? 1 : 0)})` : ''}
        </button>
      </div>
    </div>
  );
}
