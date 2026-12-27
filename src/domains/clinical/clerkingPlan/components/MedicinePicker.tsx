/**
 * Pick a medicine from the formulary (data/bnfDrugDatabase): category,
 * search, route, strength, dose, frequency, duration and a note, with the
 * formulary guide, the child's weight-based dose, a preview of the plan line,
 * the duplicate warning and the prescribing safety check (G6PD, allergies,
 * kidneys, pregnancy). Used by the manual plan builder's Medications tab and
 * by "Add medicine" in the procedure review, so both pick the same way.
 */
import React, { useMemo, useState } from 'react';
import { getFrequencyLabel, getRouteLabel, type BNFDrug, type DrugCategory, type DrugRoute } from '../../../../data/bnfDrugDatabase';
import { drugCategories, duplicatesOf, medicationLine, medicationOptions, searchFormulary, FREQUENCY_PLAIN, type BuilderContext } from '../manualPlan';
import type { PlanLine } from '../types';
import { usePrescribingSafety } from '../../../medications/safety/usePrescribingSafety';
import PrescribingSafetyGate from '../../../medications/safety/components/PrescribingSafetyGate';
import { AddButton, Dups, inputCls, Label, PickOrOther, Preview } from './builderParts';

export interface MedicinePickerProps {
  ctx: BuilderContext;
  /** Lines already in the plan, for the duplicate warning. */
  existing: PlanLine[];
  busy: boolean;
  /** The patient: the medicine goes through the prescribing safety check first. */
  patientId?: string;
  /** An id for the new line. */
  newId: () => string;
  /**
   * The chosen medicine as a plan line (safety overrides in its cautions) and
   * as picked (formulary id and codes); call done() once it is added.
   */
  onAdd: (line: PlanLine, done: () => void, choice: MedicineChoice) => void;
  /** The add button's label (default "Add medicine"). */
  addLabel?: string;
}

/** The medicine as picked: formulary id, route and frequency codes, free text as typed. */
export interface MedicineChoice {
  drugId: string;
  name: string;
  route: string;
  form?: string;
  dose: string;
  frequency: string;
  duration: string;
  note: string;
}

export default function MedicinePicker({ ctx, existing, busy, patientId, newId, onAdd, addLabel = 'Add medicine' }: MedicinePickerProps) {
  const cats = useMemo(() => drugCategories(), []);
  const [cat, setCat] = useState<DrugCategory | ''>('');
  const [q, setQ] = useState('');
  const [drugId, setDrugId] = useState('');
  const [route, setRoute] = useState('');
  const [formulation, setFormulation] = useState('');
  const [dose, setDose] = useState('');
  const [freq, setFreq] = useState('');
  const [duration, setDuration] = useState('');
  const [note, setNote] = useState('');
  const drugs = useMemo(() => searchFormulary(q, cat), [q, cat]);
  const drug: BNFDrug | undefined = drugs.find(d => d.id === drugId) ?? (drugId ? searchFormulary('', '').find(d => d.id === drugId) : undefined);
  const o = drug ? medicationOptions(drug, ctx, route) : null;
  const choose = (id: string) => {
    setDrugId(id);
    const d = searchFormulary('', '').find(x => x.id === id);
    const opts = d ? medicationOptions(d, ctx) : null;
    setRoute(opts?.routes[0] ?? ''); setFormulation(''); setNote('');
    setDose(opts?.defaultDose ?? '');
    setFreq(opts?.frequencies[0] ?? ''); setDuration('');
  };
  const weightBasis = o?.weight && dose === o.weight.dose ? o.weight.basis : undefined;
  const candidate = drug && dose.trim() && freq.trim()
    ? medicationLine({ drug, route, formulation: formulation || undefined, dose, frequency: freq, duration, weightBasis, note }, ctx, newId()) : null;
  const dups = candidate ? duplicatesOf(candidate, existing) : [];
  // The prescribing safety check (G6PD, sulphonamide allergy, peptic ulcer…) for the medicine about to be added.
  const safety = usePrescribingSafety(patientId, drug ? [{ key: 'candidate', name: drug.genericName, route }] : []);
  const safetyBlocks = !!patientId && !!candidate && !safety.ready;
  /** A contraindication planned through: its reason goes with the line's cautions (clinician copy). */
  const withSafety = (line: PlanLine): PlanLine => {
    const o = safety.overridesFor('candidate');
    if (!o.length || !line.medication) return line;
    return { ...line, medication: { ...line.medication, cautions: [...line.medication.cautions, ...o.map(x => `Planned despite: ${x.message} Reason: "${x.reason}" (${x.byName || 'prescriber'}).`)] } };
  };
  const dbFreq = new Set(o ? (ctx.facts.isChild && drug?.dosage.pediatric ? drug.dosage.pediatric.frequency : drug!.dosage.adult.frequency) : []);

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Label text="Category"><select className={inputCls} value={cat} onChange={e => { setCat(e.target.value as DrugCategory | ''); setDrugId(''); }} data-testid="manual-med-category">
          <option value="">All categories</option>{cats.map(c => <option key={c} value={c}>{c}</option>)}</select></Label>
        <Label text="Search medicines"><input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder="Generic or brand name" data-testid="manual-med-search" /></Label>
      </div>
      <Label text={`Medicine (${drugs.length})`}>
        <select className={inputCls} value={drugId} onChange={e => choose(e.target.value)} data-testid="manual-med-drug">
          <option value="">Choose a medicine…</option>
          {drugs.map(d => <option key={d.id} value={d.id}>{d.genericName}{d.brandNames.length ? ` — ${d.brandNames.slice(0, 2).join(', ')}` : ''}</option>)}
        </select>
      </Label>
      {drug && o && (
        <>
          <p className="text-[11px] text-gray-600 bg-gray-50 rounded p-1.5">Formulary: {o.guide}</p>
          {ctx.facts.isChild && (o.weight
            ? <p className="text-[11px] text-indigo-800 bg-indigo-50 rounded p-1.5" data-testid="manual-weight-dose">Weight-based dose: <strong>{o.weight.dose}</strong> per dose — {o.weight.basis}{dose !== o.weight.dose && <button type="button" className="ml-1 underline" onClick={() => setDose(o.weight!.dose)}>use it</button>}</p>
            : <p className="text-[11px] text-amber-800 bg-amber-50 rounded p-1.5">{o.weightNote}</p>)}
          <div className="grid gap-2 sm:grid-cols-2">
            <Label text="Route"><select className={inputCls} value={route} onChange={e => { setRoute(e.target.value); setFormulation(''); }} data-testid="manual-med-route">
              {o.routes.map(r => <option key={r} value={r}>{getRouteLabel(r as DrugRoute)}</option>)}</select></Label>
            <Label text="Strength / form"><select className={inputCls} value={formulation} onChange={e => setFormulation(e.target.value)} data-testid="manual-med-form">
              <option value="">Not specified</option>{o.formulations.map(f => <option key={f} value={f}>{f}</option>)}</select></Label>
            <PickOrOther key={`dose-${drug.id}`} label="Dose" value={dose} onChange={setDose} testId="manual-med-dose"
              options={[...(o.weight ? [{ value: o.weight.dose, label: `${o.weight.dose} (by weight)` }] : []), ...o.doses.filter(d => d !== o.weight?.dose).map(d => ({ value: d, label: d }))]} />
            <PickOrOther key={`freq-${drug.id}`} label="Frequency" value={freq} onChange={setFreq} testId="manual-med-frequency"
              options={o.frequencies.map(f => ({ value: f, label: `${getFrequencyLabel(f)}${FREQUENCY_PLAIN[f] && !getFrequencyLabel(f).toLowerCase().includes(FREQUENCY_PLAIN[f]) ? ` — ${FREQUENCY_PLAIN[f]}` : ''}`, group: dbFreq.has(f) ? 'Formulary' : 'Other frequencies' }))} />
            <PickOrOther key={`dur-${drug.id}`} label="Duration" value={duration} onChange={setDuration} testId="manual-med-duration" options={o.durations.map(d => ({ value: d, label: d }))} />
            <Label text="Note (optional)"><input className={inputCls} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. with food" /></Label>
          </div>
        </>
      )}
      <Preview line={candidate} />
      <Dups lines={dups} />
      {patientId && drug && <PrescribingSafetyGate safety={safety} autoOpen />}
      <AddButton disabled={busy || !candidate || safetyBlocks} dup={!!dups.length} onClick={() => candidate && drug && onAdd(withSafety(candidate), () => { setDrugId(''); setQ(''); safety.reset(); }, {
        drugId: drug.id, name: drug.genericName, route, form: formulation || undefined, dose, frequency: freq, duration, note,
      })} testId="manual-add-medicine">{addLabel}</AddButton>
    </div>
  );
}
