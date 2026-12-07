/**
 * Assessment on the engine: the patient and clinical context (prefilled from
 * the record, editable), then assessNutrition() through the stage 2 service
 * (MUST, BMI, energy, protein, fluid, refeeding risk), saved as a traceable
 * assessment. Older assessments show read-only.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import type { ClinicalContext, NutritionPatient } from '../../engine/types';
import type { NutritionAssessment } from '../../engine/assess';
import type { Range } from '../../engine/estimate';
import type { NutritionAssessmentRecord } from '../../types';
import { buildAssessmentRecord, loadAssessmentData, runAndSaveAssessment } from '../../services/assessmentService';
import type { PlannerPrefill } from '../../mealPlan/patientPrefill';
import UnitNumberField from '../../../../components/common/UnitNumberField';

const num = (v: string) => (v.trim() === '' ? null : Number(v));
const show = (v: number | Range | null | undefined, unit = '') =>
  v === null || v === undefined ? '—' : typeof v === 'number' ? `${Math.round(v * 10) / 10}${unit}` : `${v.low}–${v.high}${unit}`;

interface Props {
  patientId: string;
  userId: string;
  hospitalId?: string;
  patient: NutritionPatient;
  context: ClinicalContext;
  onPatient: (p: NutritionPatient) => void;
  onContext: (c: ClinicalContext) => void;
  prefill: PlannerPrefill | null;
  assessments: NutritionAssessmentRecord[];
}

export function PatientContextFields({ patient, context, onPatient, onContext }: Pick<Props, 'patient' | 'context' | 'onPatient' | 'onContext'>) {
  const p = patient; const c = context;
  const box = (label: string, checked: boolean, on: (v: boolean) => void) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={checked} onChange={e => on(e.target.checked)} />{label}</label>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className="text-sm">Age (years)<input type="number" className="input w-full" value={p.ageYears ?? ''} onChange={e => onPatient({ ...p, ageYears: num(e.target.value) })} /></label>
        <label className="text-sm">Sex
          <select className="input w-full" value={p.sex ?? ''} onChange={e => onPatient({ ...p, sex: (e.target.value || null) as NutritionPatient['sex'] })}>
            <option value="">—</option><option value="male">Male</option><option value="female">Female</option>
          </select>
        </label>
        {/* Stored in kg and cm as always; typed in kg/lb and cm/in. */}
        <label className="text-sm">Weight<UnitNumberField analyte="weight" storedUnit="kg" step="0.1" className="input w-full" value={p.weightKg} onChange={t => onPatient({ ...p, weightKg: num(t) })} /></label>
        <label className="text-sm">Height<UnitNumberField analyte="height" storedUnit="cm" className="input w-full" value={p.heightCm} onChange={t => onPatient({ ...p, heightCm: num(t) })} /></label>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {box('Pregnant', !!p.pregnant, v => onPatient({ ...p, pregnant: v }))}
        {box('Breastfeeding', !!p.lactating, v => onPatient({ ...p, lactating: v }))}
        {box('On dialysis', !!p.dialysis, v => onPatient({ ...p, dialysis: v }))}
        {box('Parenteral nutrition', !!p.parenteralNutrition, v => onPatient({ ...p, parenteralNutrition: v }))}
        {box('Diabetes', !!c.diabetes, v => onContext({ ...c, diabetes: v }))}
        {box('CKD (not on dialysis)', !!c.ckdNonDialysis, v => onContext({ ...c, ckdNonDialysis: v }))}
        {box('Major wound', !!c.majorWound, v => onContext({ ...c, majorWound: v }))}
        {box('Large / heavily exuding wound', !!c.largeOrHeavilyExudingWound, v => onContext({ ...c, largeOrHeavilyExudingWound: v }))}
        {box('Sepsis', !!c.sepsis, v => onContext({ ...c, sepsis: v }))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className="text-sm">Setting
          <select className="input w-full" value={c.setting ?? 'ward'} onChange={e => onContext({ ...c, setting: e.target.value as ClinicalContext['setting'] })}>
            <option value="ward">Ward</option><option value="outpatient">Outpatient</option><option value="icu">ICU</option>
          </select>
        </label>
        <label className="text-sm">Burns TBSA (%)<input type="number" className="input w-full" value={c.burns?.tbsaPercent ?? ''}
          onChange={e => { const t = num(e.target.value); onContext({ ...c, burns: t ? { ...(c.burns ?? {}), tbsaPercent: t } : null }); }} /></label>
        <label className="text-sm">Post-burn day<input type="number" className="input w-full" value={c.burns?.postBurnDay ?? ''} disabled={!c.burns?.tbsaPercent}
          onChange={e => onContext({ ...c, burns: { ...(c.burns ?? {}), postBurnDay: num(e.target.value) } })} /></label>
      </div>
    </div>
  );
}

export default function AssessmentTab(props: Props) {
  const { patientId, prefill, assessments } = props;
  const [acute, setAcute] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<NutritionAssessmentRecord | null>(null);
  const [busy, setBusy] = useState(false);

  if (!patientId) return <p className="text-gray-500 text-sm p-6 text-center">Choose a patient to assess.</p>;

  const extras = () => ({ patient: props.patient, context: props.context, must: { acuteDiseaseEffect: acute } });
  const run = async () => {
    setBusy(true);
    try {
      const data = await loadAssessmentData(patientId);
      setPreview(buildAssessmentRecord(data, extras(), { assessedBy: props.userId, hospitalId: props.hospitalId }));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Assessment failed'); }
    setBusy(false);
  };
  const save = async () => {
    setBusy(true);
    try {
      await runAndSaveAssessment(patientId, extras(), { assessedBy: props.userId, hospitalId: props.hospitalId });
      toast.success('Assessment saved');
      setPreview(null);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
    setBusy(false);
  };
  const result = preview?.engine?.result as NutritionAssessment | undefined;

  return (
    <div className="space-y-4">
      {prefill && (
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-sm space-y-1">
          <p className="font-medium text-blue-900">Filled in from the record (check and correct):</p>
          <ul className="list-disc pl-5 text-blue-900">
            {prefill.sources.map((s, i) => <li key={i}>{s.field}: {s.value} <span className="text-blue-700">({s.source})</span></li>)}
            {prefill.diagnoses.map((d, i) => <li key={`d${i}`}>{d.field}: {d.value} <span className="text-blue-700">({d.source})</span></li>)}
            {prefill.allergies.matched.length > 0 && <li>Food allergies: {prefill.allergies.matched.map(a => a.text).join(', ')}</li>}
            {prefill.allergies.unmatched.length > 0 && <li className="text-amber-800">Allergies not matched to a food group (add as "avoid" if they are foods): {prefill.allergies.unmatched.join(', ')}</li>}
          </ul>
        </div>
      )}
      <div className="bg-white rounded-xl border p-4 space-y-4">
        <h3 className="font-semibold">Patient and clinical context</h3>
        <PatientContextFields patient={props.patient} context={props.context} onPatient={props.onPatient} onContext={props.onContext} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={acute === true} onChange={e => setAcute(e.target.checked ? true : false)} />
          MUST step 3: acutely ill and no (or likely no) nutritional intake for more than 5 days
        </label>
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={run}>Run assessment</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>Save assessment</button>
        </div>
      </div>

      {result && result.status === 'refer' && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-800 text-sm">{result.population.reason}</div>
      )}
      {result && result.status !== 'refer' && (
        <div className="bg-white rounded-xl border p-4 space-y-3 text-sm">
          <h3 className="font-semibold">Engine result <span className="text-xs text-gray-500">({result.validationStatus}; config {result.configVersion})</span></h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="BMI" value={show(result.bmi.value)} />
            <Stat label="MUST" value={result.screening.must.value ? `${result.screening.must.value.total}${result.screening.must.value.complete ? '' : '+'} (${result.screening.must.value.risk.riskLevel})` : '—'} />
            <Stat label="Fluid mL/day" value={show(result.fluid.value)} />
            <Stat label="Refeeding risk" value={result.refeeding.value ? String(result.refeeding.value.level) : '—'} />
          </div>
          <Estimates title="Energy (kcal/day)" rows={result.energy.map(e => [e.method, show(e.value), e.status])} />
          <Estimates title="Protein (g/day)" rows={result.protein.map(e => [e.method, show(e.value), e.status])} />
          <p className="text-xs text-gray-500">All coefficients are pending verification against primary sources: review before clinical use.</p>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="font-semibold">Saved assessments</h3>
        {assessments.length === 0 && <p className="text-sm text-gray-500">None yet.</p>}
        {assessments.map(a => (
          <div key={a.id} className="bg-white rounded-lg border p-3 text-sm flex flex-wrap gap-x-6 gap-y-1">
            <span className="font-medium">{a.assessedAt ? format(new Date(a.assessedAt), 'd MMM yyyy HH:mm') : '—'}</span>
            <span>BMI {a.bmi ?? '—'}</span>
            <span>MUST {typeof a.mustScore === 'number' ? a.mustScore : '—'}{a.mustBreakdown ? ` (${a.mustBreakdown.riskLevel})` : ''}</span>
            <span>{a.weight ? `${a.weight} kg` : ''}</span>
            <span className="text-gray-500">{a.engine ? 'engine' : 'older record (read-only)'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="bg-gray-50 rounded-lg p-2 text-center"><p className="text-lg font-bold">{value}</p><p className="text-xs text-gray-500">{label}</p></div>;
}

function Estimates({ title, rows }: { title: string; rows: [string, string, string][] }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="text-gray-700">{rows.map(([m, v, s], i) => <li key={i}>{m}: <b>{v}</b>{s !== 'computed' ? <span className="text-gray-400"> ({s})</span> : null}</li>)}</ul>
    </div>
  );
}
