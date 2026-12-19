/**
 * Two parts of the visit form (19 Dec 2026, owner's choice):
 *
 *   WoundProducts  the unit's formulary products used at this dressing (the
 *                  ones on the patient's wound plan come first, ticked) and
 *                  the tissue in the wound bed, as percentages.
 *   DoseList       every medicine dose: given, refused or held, with the
 *                  time, and the reason when it was not given; a second dose
 *                  of the same medicine can be added.
 *
 * Imports nothing of the EMR (the visit page's import-graph test).
 */

import { doseStatusOf, tissueOf, type DraftMed, type VisitDraft } from './draft';
import {
  DOSE_STATUS_LABEL, DOSE_STATUSES, WOUND_PRODUCT_ROLE_LABEL, WOUND_TISSUE_LABEL, WOUND_TISSUES,
  type DoseStatus, type VisitLinkDocument, type VisitWoundProduct,
} from '../visitTypes';

const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base';
const ROLES: VisitWoundProduct['role'][] = ['cleansing', 'analgesia', 'primary', 'secondary'];

export function WoundProducts({ products, wound, onChange }: {
  products: VisitWoundProduct[]; wound: VisitDraft['wound']; onChange: (w: VisitDraft['wound']) => void;
}) {
  const { total } = tissueOf(wound.tissue);
  const toggle = (id: string) => onChange({ ...wound, products: wound.products.includes(id) ? wound.products.filter(x => x !== id) : [...wound.products, id] });
  return (
    <div className="space-y-2" data-testid="hcv-wound-products">
      <p className="text-sm font-medium">Dressing products used</p>
      {ROLES.filter(r => products.some(p => p.role === r)).map(r => (
        <div key={r} className="space-y-1">
          <p className="text-xs text-gray-600">{WOUND_PRODUCT_ROLE_LABEL[r]}</p>
          <div className="flex flex-wrap gap-2">
            {products.filter(p => p.role === r).map(p => {
              const on = wound.products.includes(p.id);
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => toggle(p.id)} data-testid={`hcv-product-${p.id}`}
                  className={`min-h-[40px] px-3 rounded-full border text-sm ${on ? 'bg-teal-800 text-white border-teal-800' : 'bg-white border-gray-300'}`}>
                  {p.name}{p.planned ? ' (plan)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <p className="text-sm font-medium pt-1">Tissue in the wound bed (% of the bed)</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="hcv-tissue">
        {WOUND_TISSUES.map(k => (
          <label key={k} className="block"><span className="text-xs font-medium">{WOUND_TISSUE_LABEL[k]}</span>
            <input className={field} inputMode="numeric" value={wound.tissue[k]} placeholder="%" aria-label={`${WOUND_TISSUE_LABEL[k]} %`}
              onChange={e => onChange({ ...wound, tissue: { ...wound.tissue, [k]: e.target.value.replace(/[^0-9.]/g, '').slice(0, 5) } })} /></label>
        ))}
      </div>
      {total > 0 && <p className={`text-xs ${total > 100 ? 'text-red-700 font-medium' : 'text-gray-600'}`} data-testid="hcv-tissue-total">Total {Math.round(total)}%{total > 100 ? ' — more than 100%, check the numbers' : ''}</p>}
    </div>
  );
}

const statusClass = (s: DoseStatus, on: boolean) => !on ? 'bg-white border-gray-300'
  : s === 'given' ? 'bg-teal-800 text-white border-teal-800' : s === 'refused' ? 'bg-amber-600 text-white border-amber-600' : 'bg-gray-700 text-white border-gray-700';

let seq = 0;
const newKey = () => `d${Date.now().toString(36)}${(seq++).toString(36)}`;

export function DoseList({ medicines, meds, onChange, now }: {
  medicines: VisitLinkDocument['medicines']; meds: DraftMed[]; onChange: (m: DraftMed[]) => void; now: () => string;
}) {
  const keyOf = (m: DraftMed, i: number) => m.key ?? `${m.id ?? m.name}-${i}`;
  const update = (k: string, patch: Partial<DraftMed>) => onChange(meds.map((m, i) => (keyOf(m, i) === k ? { ...m, ...patch } : m)));
  const setStatus = (k: string, s: DoseStatus) => update(k, { status: s, given: s === 'given' });
  const add = (m: VisitLinkDocument['medicines'][number], s: DoseStatus) =>
    onChange([...meds, { key: newKey(), id: m.id, name: m.name, time: now(), given: s === 'given', status: s, reason: '', note: '' }]);
  return (
    <div className="space-y-2" data-testid="hcv-doses">
      {medicines.map(m => {
        const rows = meds.map((x, i) => ({ x, k: keyOf(x, i) })).filter(r => r.x.id === m.id);
        return (
          <div key={m.id} className="rounded-lg border border-gray-200 p-2 space-y-2" data-testid={`hcv-med-${m.id}`}>
            <p className="text-sm"><strong>{m.name}</strong>{m.detail ? ` — ${m.detail}` : ''}</p>
            {rows.map(({ x, k }, n) => {
              const st = doseStatusOf(x);
              return (
                <div key={k} className="space-y-1 rounded-md bg-gray-50 p-2" data-testid="hcv-dose">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-gray-700">Dose {n + 1}</span>
                    <button type="button" className="text-xs underline text-gray-600" onClick={() => onChange(meds.filter((y, i) => keyOf(y, i) !== k))}>Remove</button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {DOSE_STATUSES.map(s => (
                      <button key={s} type="button" aria-pressed={st === s} onClick={() => setStatus(k, s)}
                        className={`min-h-[44px] rounded-lg border text-sm font-medium ${statusClass(s, st === s)}`}>{DOSE_STATUS_LABEL[s]}</button>
                    ))}
                  </div>
                  <input className={field} type="time" value={x.time} aria-label={`Time of ${m.name} dose ${n + 1}`} onChange={e => update(k, { time: e.target.value })} />
                  {st !== 'given' && (
                    <input className={`${field} ${(x.reason ?? '').trim().length < 2 ? 'border-amber-400' : ''}`} value={x.reason ?? ''} maxLength={200}
                      placeholder={st === 'refused' ? 'Why was it refused?' : 'Why was it held?'} aria-label={`Reason ${m.name} dose ${n + 1} not given`}
                      onChange={e => update(k, { reason: e.target.value })} data-testid="hcv-dose-reason" />
                  )}
                </div>
              );
            })}
            {rows.length === 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {DOSE_STATUSES.map(s => (
                  <button key={s} type="button" onClick={() => add(m, s)} className="min-h-[44px] rounded-lg border border-gray-300 bg-white text-sm font-medium" data-testid={`hcv-dose-${s}`}>{DOSE_STATUS_LABEL[s]}</button>
                ))}
              </div>
            ) : (
              <button type="button" className="text-sm underline text-teal-800" onClick={() => add(m, 'given')}>+ Another dose of this medicine</button>
            )}
          </div>
        );
      })}
      {medicines.length === 0 && <p className="text-xs text-gray-600">No home medicines in the plan.</p>}
    </div>
  );
}
