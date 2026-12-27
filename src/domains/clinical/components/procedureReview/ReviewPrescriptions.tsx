/**
 * The review's prescriptions on the Plan step: every medicine the review
 * suggested, each editable (route, dose, frequency, duration, note), and
 * "Add medicine" for one the review did not suggest — picked from the
 * formulary with the same picker as the manual plan builder, through the
 * prescribing safety check. Edits and added medicines are saved with the
 * review (PlanEdits.rxEdits / addedRx) and go into the plan, so approval,
 * "Prescribe", the PDFs and the treatment plan read them like every line.
 */
import React, { useMemo, useState } from 'react';
import { Pill, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { getFrequencyLabel, getRouteLabel, type DrugFrequency, type DrugRoute } from '../../../../data/bnfDrugDatabase';
import { medicationOptions, searchFormulary, FREQUENCY_PLAIN, type BuilderContext } from '../../clerkingPlan/manualPlan';
import type { PlanLine as BuilderLine } from '../../clerkingPlan/types';
import MedicinePicker, { type MedicineChoice } from '../../clerkingPlan/components/MedicinePicker';
import { inputCls, Label, PickOrOther } from '../../clerkingPlan/components/builderParts';
import type { PlanRx, ScribePlan } from '../../scribe/scribePlan';
import { rxDrugName, rxLineText, rxLines } from '../../procedureReview/prescriptions';
import type { AddedRx, RxEdit } from '../../procedureReview/types';

export interface ReviewPrescriptionsProps {
  /** The plan as generated (before edits). */
  plan: ScribePlan;
  /** Unticked plan lines, by plan position key. */
  excluded: Set<string>;
  rxEdits: Record<string, RxEdit>;
  onRxEdits: (next: Record<string, RxEdit>) => void;
  addedRx: AddedRx[];
  onAddedRx: (next: AddedRx[]) => void;
  ctx: BuilderContext;
  patientId?: string;
  editable: boolean;
}

const asEdit = (rx: PlanRx): RxEdit => ({
  dose: rx.dose, frequency: rx.frequency, route: rx.route, duration: rx.duration ?? '', instructions: rx.instructions ?? '',
});

/** Route, dose, frequency, duration and note of one prescription, with the formulary's options. */
const RxFields: React.FC<{ drugId: string; value: RxEdit; onChange: (v: RxEdit) => void; ctx: BuilderContext; testId: string }> = ({ drugId, value, onChange, ctx, testId }) => {
  const drug = useMemo(() => searchFormulary('', '').find(d => d.id === drugId), [drugId]);
  const o = drug ? medicationOptions(drug, ctx, value.route) : null;
  const routes = [...new Set([...(o?.routes ?? []), ...(value.route ? [value.route] : [])])];
  const freqs = [...new Set([...(o?.frequencies ?? []), ...Object.keys(FREQUENCY_PLAIN)])];
  const set = (patch: Partial<RxEdit>) => onChange({ ...value, ...patch });
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid={testId}>
      <Label text="Route">
        <select className={inputCls} value={value.route ?? ''} onChange={e => set({ route: e.target.value || undefined })} data-testid={`${testId}-route`}>
          <option value="">Not specified</option>
          {routes.map(r => <option key={r} value={r}>{getRouteLabel(r as DrugRoute) ?? r}</option>)}
        </select>
      </Label>
      <PickOrOther label="Dose" value={value.dose} onChange={v => set({ dose: v })} testId={`${testId}-dose`}
        options={[...new Set([value.dose, ...(o?.doses ?? [])].filter(Boolean))].map(d => ({ value: d, label: d }))} />
      <PickOrOther label="Frequency" value={value.frequency} onChange={v => set({ frequency: v })} testId={`${testId}-frequency`}
        options={freqs.map(f => ({ value: f, label: FREQUENCY_PLAIN[f as DrugFrequency] ? getFrequencyLabel(f as DrugFrequency) : f }))} />
      <PickOrOther label="Duration" value={value.duration ?? ''} onChange={v => set({ duration: v })} testId={`${testId}-duration`}
        options={[...new Set([...(value.duration ? [value.duration] : []), ...(o?.durations ?? [])])].map(d => ({ value: d, label: d }))} />
      <div className="sm:col-span-2">
        <Label text="Note (optional)"><input className={inputCls} value={value.instructions ?? ''} onChange={e => set({ instructions: e.target.value })} placeholder="e.g. with food" data-testid={`${testId}-note`} /></Label>
      </div>
      {o?.guide && <p className="sm:col-span-2 text-[11px] text-gray-600 bg-gray-50 rounded p-1.5">Formulary: {o.guide}</p>}
    </div>
  );
};

export const ReviewPrescriptions: React.FC<ReviewPrescriptionsProps> = ({
  plan, excluded, rxEdits, onRxEdits, addedRx, onAddedRx, ctx, patientId, editable,
}) => {
  const rows = useMemo(() => rxLines(plan).map(r => ({ key: r.key, posKey: r.posKey, item: r.line })), [plan]);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // For the picker's "already in the plan" warning: the prescriptions as they stand.
  const existing: BuilderLine[] = [
    ...rows.map(r => {
      const rx = r.item.rx!;
      const e = rxEdits[r.key];
      return { id: r.key, section: 'medications' as const, text: e ? rxLineText(rxDrugName(r.item), { ...rx, ...e }) : r.item.text, source: { kind: 'template' as const, label: 'Review' }, medication: { drug: rxDrugName(r.item), dose: e?.dose ?? rx.dose, route: rx.route ?? '', frequency: rx.frequency, duration: rx.duration ?? '', cautions: [] } };
    }),
    ...addedRx.map(a => ({ id: a.id, section: 'medications' as const, text: rxLineText(a.name, a, a.form), source: { kind: 'clinician' as const, label: 'Added at review' }, medication: { drug: a.name, dose: a.dose, route: a.route ?? '', frequency: a.frequency, duration: a.duration ?? '', cautions: [] } })),
  ];

  const addChoice = (line: BuilderLine, done: () => void, c: MedicineChoice) => {
    const id = `added-${c.drugId}-${Date.now().toString(36)}`;
    onAddedRx([...addedRx, {
      id, drugId: c.drugId, name: c.name, dose: c.dose.trim(), frequency: c.frequency.trim(),
      ...(c.route ? { route: c.route } : {}), ...(c.form ? { form: c.form } : {}),
      ...(c.duration.trim() ? { duration: c.duration.trim() } : {}), ...(c.note.trim() ? { instructions: c.note.trim() } : {}),
      ...(line.medication?.cautions.length ? { cautions: line.medication.cautions } : {}),
    }]);
    done();
    setAdding(false);
  };

  return (
    <section className="border rounded-lg p-3 space-y-2" data-testid="review-prescriptions">
      <h4 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Pill className="w-4 h-4 text-indigo-600" /> Prescriptions</h4>
      <p className="text-[11px] text-gray-500">Each medicine the review suggested, as it goes into the plan. Change the route, dose, frequency, duration or note, or add a medicine the review did not suggest. To leave one out, untick it in the plan below.</p>
      {!rows.length && !addedRx.length && <p className="text-xs text-gray-500">No medicines suggested yet.</p>}
      <ul className="space-y-2">
        {rows.map(r => {
          const rx = r.item.rx!;
          const e = rxEdits[r.key];
          const removed = excluded.has(r.posKey);
          const text = e ? rxLineText(rxDrugName(r.item), { ...rx, ...e }) : r.item.text;
          return (
            <li key={r.key} className={`rounded-lg border p-2 text-sm ${removed ? 'bg-gray-50 text-gray-400' : 'bg-white'}`} data-testid={`rx-row-${r.key}`}>
              <div className="flex flex-wrap items-start gap-2">
                <span className={`flex-1 min-w-[12rem] ${removed ? 'line-through' : ''}`}>{r.item.priority === 'urgent' && <strong className="text-red-700">URGENT: </strong>}{text}</span>
                {removed ? <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-200 text-gray-600">Unticked in the plan</span>
                  : e ? <span className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800" data-testid={`rx-edited-${r.key}`}>Edited by reviewer</span>
                  : <span className="text-[11px] px-1.5 py-0.5 rounded bg-green-50 text-green-800">Suggested</span>}
                {editable && !removed && (
                  <span className="flex gap-1">
                    <button type="button" className="text-xs px-2 py-0.5 border rounded" onClick={() => setOpen(open === r.key ? null : r.key)} data-testid={`rx-edit-${r.key}`}>{open === r.key ? 'Done' : 'Edit'}</button>
                    {e && <button type="button" title="Back to the suggested prescription" className="text-xs px-2 py-0.5 border rounded flex items-center gap-1" onClick={() => { const n = { ...rxEdits }; delete n[r.key]; onRxEdits(n); }} data-testid={`rx-reset-${r.key}`}><RotateCcw className="w-3 h-3" /> Suggested</button>}
                  </span>
                )}
              </div>
              {e && <p className="text-[11px] text-gray-500 mt-0.5">Suggested: {r.item.text}</p>}
              {open === r.key && editable && !removed && (
                <div className="mt-2">
                  <RxFields drugId={rx.drugId} ctx={ctx} testId={`rx-fields-${r.key}`} value={e ?? asEdit(rx)}
                    onChange={v => onRxEdits({ ...rxEdits, [r.key]: v })} />
                </div>
              )}
            </li>
          );
        })}
        {addedRx.map(a => (
          <li key={a.id} className="rounded-lg border p-2 text-sm bg-white" data-testid={`rx-added-${a.drugId}`}>
            <div className="flex flex-wrap items-start gap-2">
              <span className="flex-1 min-w-[12rem]">{rxLineText(a.name, a, a.form)}</span>
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">Added at review</span>
              {editable && (
                <span className="flex gap-1">
                  <button type="button" className="text-xs px-2 py-0.5 border rounded" onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? 'Done' : 'Edit'}</button>
                  <button type="button" title="Remove" className="text-xs px-2 py-0.5 border rounded text-red-700" onClick={() => onAddedRx(addedRx.filter(x => x.id !== a.id))} data-testid={`rx-remove-${a.drugId}`}><Trash2 className="w-3 h-3" /></button>
                </span>
              )}
            </div>
            {a.cautions?.length ? <p className="text-[11px] text-amber-800 mt-0.5">⚠ {a.cautions.join(' ')}</p> : null}
            {open === a.id && editable && (
              <div className="mt-2">
                <RxFields drugId={a.drugId} ctx={ctx} testId={`rx-fields-${a.id}`} value={a}
                  onChange={v => onAddedRx(addedRx.map(x => (x.id === a.id ? { ...x, ...v } : x)))} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {editable && (adding ? (
        <div className="border rounded-lg p-2 space-y-2 bg-indigo-50/40" data-testid="rx-add-panel">
          <div className="flex justify-between items-center">
            <p className="text-xs font-semibold text-indigo-900">Add a medicine from the formulary</p>
            <button type="button" className="text-xs px-2 py-0.5 border rounded bg-white" onClick={() => setAdding(false)}>Close</button>
          </div>
          <MedicinePicker ctx={ctx} existing={existing} busy={false} patientId={patientId} addLabel="Add to the prescriptions"
            newId={() => `added-${Date.now().toString(36)}`} onAdd={addChoice} />
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="px-3 py-1.5 border border-indigo-300 rounded-lg text-sm text-indigo-800 flex items-center gap-1.5" data-testid="rx-add-medicine">
          <Plus className="w-4 h-4" /> Add medicine
        </button>
      ))}
    </section>
  );
};

export default ReviewPrescriptions;
