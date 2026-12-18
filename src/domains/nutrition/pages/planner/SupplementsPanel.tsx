/**
 * "Supplements, blood results and salt" on the nutrition Assessment tab:
 * the latest Hb, creatinine (with eGFR), urea, sodium, potassium and
 * magnesium; the supplements the diagnoses and results call for, with doses
 * (supplements/plan.ts); the ones held back and why; and the salt limit.
 * "Prescribe" opens the shared prescribing form with the lines filled in,
 * so every prescribing safety check runs and only a doctor can save it.
 */

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../../database';
import { Sheet } from '../../../../components/motion';
import PrescribeForm from '../../../medications/components/PrescribeForm';
import { patientLines } from '../../../medications/lines';
import { draftQuantity, type DraftLine } from '../../../medications/prescribe';
import { isStale, type RecordLabs } from '../../../patient-record/labs';
import type { ClinicalContext } from '../../engine/types';
import type { NutritionAssessmentRecord } from '../../types';
import type { PlannerPrefill } from '../../mealPlan/patientPrefill';
import { OWNER_CONFIRMED, SALT_RULES } from '../../data/supplementProtocol';
import { labReadings, supplementPlan, type SupplementLine } from '../../supplements/plan';

interface Props {
  patientId: string;
  sex: 'male' | 'female' | null;
  ageYears: number | null;
  pregnant?: boolean;
  lactating?: boolean;
  context: ClinicalContext;
  onContext: (c: ClinicalContext) => void;
  prefill: PlannerPrefill | null;
  labs: RecordLabs | undefined;
  assessments: NutritionAssessmentRecord[];
}

const LAB_ROWS: [key: string, label: string, unit: string][] = [
  ['hb', 'Hb', 'g/dL'], ['creatinine', 'Creatinine', 'µmol/L'], ['urea', 'Urea', 'mmol/L'],
  ['na', 'Sodium', 'mmol/L'], ['k', 'Potassium', 'mmol/L'], ['magnesium', 'Magnesium', 'mmol/L'],
];

const lineText = (l: SupplementLine) => `${l.drug} ${l.dosage} ${l.route === 'oral' ? 'by mouth' : 'IV'}, ${l.frequency.toLowerCase()}, for ${l.duration}`;

export function SupplementsPanel(props: Props) {
  const { context: ctx } = props;
  const [prescribing, setPrescribing] = useState(false);
  // Sickle cell disease and cancer: found in the record, or ticked here (this screen only).
  const [ticked, setTicked] = useState<{ sickleCell?: boolean; malignancy?: boolean }>({});
  const patient = useLiveQuery(() => db.patients.get(props.patientId), [props.patientId]);
  const prescriptions = useLiveQuery(() => db.prescriptions.where('patientId').equals(props.patientId).toArray(), [props.patientId]);
  const lines = useMemo(() => patientLines(prescriptions ?? [], new Date()), [prescriptions]);

  const refeedingLevel = (props.assessments[0]?.engine?.result as { refeeding?: { value?: { level?: string } } } | undefined)?.refeeding?.value?.level ?? null;
  const pc = props.prefill?.conditions ?? {};
  const plan = useMemo(() => supplementPlan({
    ageYears: props.ageYears, sex: props.sex, pregnant: props.pregnant, lactating: props.lactating, refeedingLevel,
    conditions: {
      ...pc,
      wound: pc.wound || !!ctx.majorWound || !!ctx.largeOrHeavilyExudingWound,
      burns: pc.burns || (ctx.burns?.tbsaPercent ?? 0) > 0,
      burnsTbsaPercent: ctx.burns?.tbsaPercent ?? pc.burnsTbsaPercent ?? null,
      sepsis: !!ctx.sepsis || pc.sepsis,
      ckd: pc.ckd || !!ctx.ckdNonDialysis,
      sickleCell: ticked.sickleCell ?? !!pc.sickleCell,
      malignancy: ticked.malignancy ?? !!pc.malignancy,
    },
    labs: labReadings(props.labs),
    activeDrugs: lines.active.flatMap(l => [l.med.name, l.med.genericName ?? '']),
  }), [props.ageYears, props.sex, props.pregnant, props.lactating, refeedingLevel, pc, ctx, props.labs, lines, ticked]);
  const has = (k: 'sickleCell' | 'malignancy') => ticked[k] ?? !!pc[k];

  const drafts: DraftLine[] = plan.lines.map((l, i) => ({
    id: `nutrition-supp-${i}-${l.key}`, category: l.category, name: l.drug, genericName: l.genericName,
    dosage: l.dosage, frequency: l.frequency, route: l.route, duration: l.duration,
    quantity: draftQuantity({ frequency: l.frequency, duration: l.duration, quantity: 0 }), instructions: l.instructions ?? '',
  }));

  return (
    <div className="bg-white rounded-xl border p-4 space-y-3 text-sm" data-testid="nutrition-supplements">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-semibold">Supplements, blood results and salt</h3>
        {!OWNER_CONFIRMED && <span className="text-xs text-amber-700">Draft doses and rules, awaiting clinical sign-off.</span>}
      </div>

      <div>
        <p className="font-medium">Latest blood results</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-1" data-testid="supplement-labs">
          {LAB_ROWS.map(([key, label, unit]) => {
            const v = props.labs?.[key];
            const old = v ? isStale(key, v) : false;
            return (
              <div key={key} className={`rounded border px-2 py-1 ${old ? 'text-gray-400' : ''}`}>
                <span className="text-xs text-gray-500">{label}</span>
                <div>{v ? <>{v.value} {unit} <span className="text-xs">({format(new Date(v.at), 'd MMM')}{old ? ', too old to use' : ''})</span></> : <span className="text-gray-400">not in the record</span>}</div>
                {key === 'creatinine' && plan.egfr && <div className="text-xs text-gray-600">eGFR {plan.egfr.value} ({plan.egfr.stage})</div>}
              </div>
            );
          })}
        </div>
        {plan.ckdPrompt && (
          <p className="mt-2 text-amber-900 bg-amber-50 border border-amber-200 rounded p-2" data-testid="supplement-ckd-prompt">
            {plan.ckdPrompt}{' '}
            <button type="button" className="underline" onClick={() => props.onContext({ ...ctx, ckdNonDialysis: true })}>Tick CKD</button>
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1" data-testid="supplement-conditions">
        {([['sickleCell', 'Sickle cell disease'], ['malignancy', 'Cancer']] as const).map(([k, label]) => (
          <label key={k} className="inline-flex items-center gap-1">
            <input type="checkbox" checked={has(k)} onChange={e => setTicked(t => ({ ...t, [k]: e.target.checked }))} />
            {label}{pc[k] ? <span className="text-xs text-gray-500"> (in the record)</span> : null}
          </label>
        ))}
        <span className="text-xs text-gray-500 w-full">A tick here applies to this screen only; add the diagnosis to the problem list to keep it.</span>
      </div>

      <div>
        <p className="font-medium">Supplements</p>
        {!plan.eligible ? <p className="text-gray-600">{plan.notEligibleReason}</p>
          : plan.lines.length === 0 && plan.held.length === 0 && plan.already.length === 0
            ? <p className="text-gray-600">None called for by the diagnoses and results on record.</p>
            : (
              <ul className="space-y-1 mt-1" data-testid="supplement-lines">
                {plan.lines.map(l => (
                  <li key={l.key}><b>{lineText(l)}</b> <span className="text-gray-500">({l.because.join('; ')})</span></li>
                ))}
                {plan.already.map(n => <li key={n} className="text-gray-500">{n}: already prescribed.</li>)}
                {plan.held.map(h => <li key={h.name} className="text-amber-800">{h.name}: {h.reason}</li>)}
              </ul>
            )}
        {plan.warnings.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-red-800" data-testid="supplement-warnings">{plan.warnings.map(w => <li key={w}>{w}</li>)}</ul>
        )}
        {plan.lines.length > 0 && (
          <button type="button" className="btn btn-primary mt-2" data-testid="supplement-prescribe" disabled={!patient} onClick={() => setPrescribing(true)}>
            Prescribe these ({plan.lines.length})
          </button>
        )}
        {plan.lines.length > 0 && <p className="text-xs text-gray-500 mt-1">Opens the prescription with these lines filled in: change or remove any line; the safety checks run before it is saved.</p>}
      </div>

      {plan.advice.map(a => (
        <div key={a.key} className="rounded border border-sky-200 bg-sky-50 p-2" data-testid={`supplement-advice-${a.key}`}>
          <p className="font-medium">{a.title}</p>
          <ul className="list-disc pl-5">{a.lines.map(l => <li key={l}>{l}</li>)}</ul>
          <p className="text-xs text-gray-500 mt-1">Source: {a.source}</p>
        </div>
      ))}

      <div data-testid="supplement-salt">
        <p className="font-medium">Salt</p>
        {plan.salt.sodiumMgMax
          ? <p>Limit sodium to <b>{plan.salt.sodiumMgMax.toLocaleString('en-GB')} mg a day</b> ({plan.salt.saltG} g of salt, about 1 level teaspoon, from all food): {plan.salt.because.join(', ')}. The meal plan uses this limit.</p>
          : <p className="text-gray-600">No salt limit from the diagnoses on record ({SALT_RULES.conditions.map(c => c.label).join(', ')} would set one).</p>}
        {plan.salt.warnings.map(w => <p key={w} className="text-amber-800">{w}</p>)}
        {plan.potassiumLimitMg && <p>Potassium limited to {plan.potassiumLimitMg.toLocaleString('en-GB')} mg a day in the meal plan (high blood potassium).</p>}
        {plan.preferFoods.length > 0 && <p>The meal plan favours iron-rich foods (liver, beef, goat meat, beans, green leaves): low Hb.</p>}
      </div>

      <Sheet open={prescribing} onClose={() => setPrescribing(false)} label="New prescription" size="3xl" scroll="content" closeOnBackdrop={false}>
        {() => (patient && prescribing ? (
          <PrescribeForm patient={patient} active={lines.active} initial={drafts}
            note="From the nutrition assessment: supplements."
            onDone={() => setPrescribing(false)} onCancel={() => setPrescribing(false)} />
        ) : null)}
      </Sheet>
    </div>
  );
}
