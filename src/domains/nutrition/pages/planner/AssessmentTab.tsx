/**
 * Assessment on the engine: the patient and clinical context (prefilled from
 * the record, editable), then assessNutrition() through the stage 2 service
 * (MUST, BMI, energy, protein, fluid, refeeding risk), saved as a traceable
 * assessment. Older assessments show read-only; one calculated with an
 * older config (1.0.0) offers "Recalculate with v2", which saves a NEW
 * assessment and leaves the stored one as it was.
 *
 * Config v2: MUAC is required (BAPEN: 10 cm below the tip of the shoulder);
 * weight and height are entered only when actually measured; height otherwise
 * comes from knee height, medial tibial length or ulna, shown with its SEE.
 */

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import type { ClinicalContext, NutritionPatient } from '../../engine/types';
import type { NutritionAssessment } from '../../engine/assess';
import type { Range } from '../../engine/estimate';
import type { NutritionAssessmentRecord } from '../../types';
import {
  buildAssessmentRecord, canRecalculate, loadAssessmentData, recalculatedRecord, runAndSaveAssessment, saveRecalculatedAssessment,
  assessmentConfigVersion,
} from '../../services/assessmentService';
import { resolveHeight, type HeightEstimate } from '../../engine/anthropometry';
import { ACTIVE_NUTRITION_CONFIG } from '../../engine/config';
import type { PlannerPrefill } from '../../mealPlan/patientPrefill';
import UnitNumberField from '../../../../components/common/UnitNumberField';
import { FeedingRouteFields } from './FeedingRouteFields';
import { estimateBody, type BodyEstimate } from '../../mealPlan/bodyEstimate';
import { SupplementsPanel } from './SupplementsPanel';
import type { RecordLabs } from '../../../patient-record/labs';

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
  /** The record's results (latest of each, however old). */
  labs?: RecordLabs;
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
        <label className="text-sm">Weight <span className="text-xs text-gray-500">(only if weighed — else leave blank)</span><UnitNumberField analyte="weight" storedUnit="kg" step="0.1" className="input w-full" value={p.weightKg} onChange={t => onPatient({ ...p, weightKg: num(t) })} /></label>
        <label className="text-sm">Height <span className="text-xs text-gray-500">(only if measured — else leave blank)</span><UnitNumberField analyte="height" storedUnit="cm" className="input w-full" value={p.heightCm} onChange={t => onPatient({ ...p, heightCm: num(t) })} /></label>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className="text-sm">Weight was
          <select className="input w-full" value={p.weightKg == null ? '' : p.weightSource ?? 'measured'} disabled={p.weightKg == null}
            onChange={e => onPatient({ ...p, weightSource: (e.target.value || undefined) as NutritionPatient['weightSource'] })}>
            <option value="">— no weight —</option><option value="measured">Weighed</option><option value="reported">Reported by the patient</option>
          </select>
        </label>
        <label className="text-sm">Height was
          <select className="input w-full" value={p.heightCm == null ? '' : p.heightSource ?? 'measured'} disabled={p.heightCm == null}
            onChange={e => onPatient({ ...p, heightSource: (e.target.value || undefined) as NutritionPatient['heightSource'] })}>
            <option value="">— no height —</option><option value="measured">Measured standing</option><option value="reported">Reported by the patient</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {box('Pregnant', !!p.pregnant, v => onPatient({ ...p, pregnant: v }))}
        {box('Breastfeeding', !!p.lactating, v => onPatient({ ...p, lactating: v }))}
        {box('On dialysis', !!p.dialysis, v => onPatient({ ...p, dialysis: v }))}
        {box('Parenteral nutrition', !!p.parenteralNutrition, v => onPatient({ ...p, parenteralNutrition: v }))}
        {box('Diabetes', !!c.diabetes, v => onContext({ ...c, diabetes: v }))}
        {box('CKD (not on dialysis)', !!c.ckdNonDialysis, v => onContext({ ...c, ckdNonDialysis: v, ...(v ? {} : { ckdStage4to5: undefined }) }))}
        {c.ckdNonDialysis && box('CKD stage 4–5 (eGFR under 30)', !!c.ckdStage4to5, v => onContext({ ...c, ckdStage4to5: v }))}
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
      <FeedingRouteFields value={c.feeding} onChange={feeding => onContext({ ...c, feeding })} />
    </div>
  );
}

export default function AssessmentTab(props: Props) {
  const { patientId, prefill, assessments } = props;
  const [acute, setAcute] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<NutritionAssessmentRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [muac, setMuac] = useState('');
  const [tibial, setTibial] = useState('');
  const [knee, setKnee] = useState('');
  const [recalc, setRecalc] = useState<{ from: NutritionAssessmentRecord; record: NutritionAssessmentRecord } | null>(null);

  const muacCm = num(muac);
  const tibialCm = num(tibial);
  const kneeCm = num(knee);
  const anthropometry = { ...(muacCm != null ? { muacCm } : {}), ...(tibialCm != null ? { tibialLengthCm: tibialCm } : {}), ...(kneeCm != null ? { kneeHeightCm: kneeCm } : {}) };
  // Estimated weight and height go to the patient (marked estimated), so the meal plan and the targets use them.
  const body = estimateBody(props.patient, { muacCm, kneeHeightCm: kneeCm, tibialLengthCm: tibialCm });
  const patchKey = body.patch ? JSON.stringify(body.patch) : '';
  useEffect(() => {
    if (body.patch) props.onPatient({ ...props.patient, ...body.patch });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patchKey]);

  if (!patientId) return <p className="text-gray-500 text-sm p-6 text-center">Choose a patient to assess.</p>;
  const extras = () => ({ patient: props.patient, context: props.context, must: { acuteDiseaseEffect: acute }, anthropometry });
  // Live: the height the assessment will use (measured, or estimated with its SEE).
  const height = resolveHeight({ ageYears: props.patient.ageYears, sex: props.patient.sex, heightCm: props.patient.heightCm,
    heightSource: props.patient.heightSource, tibialLengthCm: tibialCm, kneeHeightCm: kneeCm });
  const muacMissing = muacCm == null;
  const run = async () => {
    if (muacMissing) { toast.error('MUAC is required'); return; }
    setBusy(true);
    try {
      const data = await loadAssessmentData(patientId);
      setPreview(buildAssessmentRecord(data, extras(), { assessedBy: props.userId, hospitalId: props.hospitalId }));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Assessment failed'); }
    setBusy(false);
  };
  const save = async () => {
    if (muacMissing) { toast.error('MUAC is required'); return; }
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
        <div className="border-t pt-3 space-y-2" data-testid="nutrition-measurements">
          <h4 className="font-medium text-sm">Measurements</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm">MUAC (cm) <span className="text-red-600">* required</span>
              <input type="number" step="0.1" inputMode="decimal" className={`input w-full ${muacMissing ? 'border-red-300' : ''}`} value={muac} onChange={e => setMuac(e.target.value)} aria-required="true" />
              <span className="block text-xs text-gray-500">Mid-upper arm circumference, measured 10 cm below the tip of the shoulder.</span>
            </label>
            <label className="text-sm">Medial tibial length (cm)
              <input type="number" step="0.1" inputMode="decimal" className="input w-full" value={tibial} onChange={e => setTibial(e.target.value)} />
              <span className="block text-xs text-gray-500">{ACTIVE_NUTRITION_CONFIG.anthropometry.tibialHeight?.value.howToMeasure} For height when the patient cannot stand.</span>
            </label>
            <label className="text-sm">Knee height (cm)
              <input type="number" step="0.1" inputMode="decimal" className="input w-full" value={knee} onChange={e => setKnee(e.target.value)} data-testid="knee-height" />
              <span className="block text-xs text-gray-500">Lying, knee and ankle bent at 90°: from the heel to the top of the knee. With the MUAC it gives the weight; it also gives the height.</span>
            </label>
          </div>
          <HeightLine h={height} />
          <WeightLine b={body} patient={props.patient} />
        </div>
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
          <HeightLine h={result.height as HeightEstimate} />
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

      <SupplementsPanel patientId={patientId} sex={props.patient.sex ?? null} ageYears={props.patient.ageYears ?? null}
        pregnant={!!props.patient.pregnant} lactating={!!props.patient.lactating} context={props.context} onContext={props.onContext}
        prefill={prefill} labs={props.labs} assessments={assessments} />

      <div className="space-y-2">
        <h3 className="font-semibold">Saved assessments</h3>
        {assessments.length === 0 && <p className="text-sm text-gray-500">None yet.</p>}
        {assessments.map(a => (
          <div key={a.id} className="bg-white rounded-lg border p-3 text-sm flex flex-wrap gap-x-6 gap-y-1">
            <span className="font-medium">{a.assessedAt ? format(new Date(a.assessedAt), 'd MMM yyyy HH:mm') : '—'}</span>
            <span>BMI {a.bmi ?? '—'}</span>
            <span>MUST {typeof a.mustScore === 'number' ? a.mustScore : '—'}{a.mustBreakdown ? ` (${a.mustBreakdown.riskLevel})` : ''}</span>
            <span>{a.weight ? `${a.weight} kg` : ''}</span>
            <span className="text-gray-500">{a.engine ? `engine, config ${assessmentConfigVersion(a) ?? '?'}` : 'older record (read-only)'}</span>
            {canRecalculate(a) && (
              <button type="button" className="text-indigo-700 hover:underline text-xs" data-testid="recalc-v2"
                onClick={() => setRecalc({ from: a, record: recalculatedRecord(a, { assessedBy: props.userId }) })}>
                Recalculate with v{ACTIVE_NUTRITION_CONFIG.version.split('.')[0]}
              </button>
            )}
          </div>
        ))}
        {recalc && <RecalcPanel recalc={recalc} busy={busy} onClose={() => setRecalc(null)} onSave={async () => {
          setBusy(true);
          try { await saveRecalculatedAssessment(recalc.from, { assessedBy: props.userId }); toast.success('Saved as a new assessment; the original is unchanged'); setRecalc(null); }
          catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
          setBusy(false);
        }} />}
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

/** The height used, how it was obtained, and its SEE when estimated. */
function HeightLine({ h }: { h: HeightEstimate | undefined }) {
  if (!h) return null;
  if (h.value == null) return <p className="text-xs text-amber-800" data-testid="height-line">Height: not available — measure it, or enter a knee height or tibial length.</p>;
  const how = h.heightMethod === 'measured' ? 'measured' : h.heightMethod === 'reported' ? 'reported by the patient'
    : h.heightMethod === 'tibial_length' ? 'estimated from tibial length' : h.heightMethod === 'knee_height' ? 'estimated from knee height'
      : h.heightMethod === 'ulna_length' ? 'estimated from ulna length' : h.method;
  const caveats = h.warnings.filter(w => /outside the|Sex not recorded/.test(w));
  return (
    <div className="text-sm bg-sky-50 border border-sky-200 rounded-lg p-2" data-testid="height-line">
      <p>Height <b>{h.value} cm</b>{h.seeCm != null ? <> <b>± {h.seeCm} cm</b> (SEE)</> : null} — {how}.</p>
      {h.seeCm != null && <p className="text-xs text-gray-600">{h.assumptions.filter(a => /^Equation|Sex not recorded/.test(a)).join(' ')} BMI uses this height only when a weight is recorded.</p>}
      {caveats.map((c, i) => <p key={i} className="text-xs text-amber-800">{c}</p>)}
    </div>
  );
}

/** The weight used: measured, or estimated from knee height + MUAC (Ross), and that it feeds the meal plan. */
function WeightLine({ b, patient }: { b: BodyEstimate; patient: NutritionPatient }) {
  if (patient.weightKg != null && patient.weightSource !== 'estimated') {
    return <p className="text-xs text-gray-600" data-testid="weight-line">Weight {patient.weightKg} kg ({patient.weightSource ?? 'measured'}).</p>;
  }
  if (b.weight && b.weight.status === 'computed' && typeof b.weight.value === 'number') {
    const eq = b.weight.assumptions.find(a => a.startsWith('Equation'));
    return (
      <div className="text-sm bg-sky-50 border border-sky-200 rounded-lg p-2" data-testid="weight-line">
        <p>Weight <b>{b.weight.value} kg</b> — estimated from knee height and MUAC.</p>
        <p className="text-xs text-gray-600">{eq} Used for the energy and protein targets and the meal plan, marked "estimated"; weigh the patient when you can.</p>
      </div>
    );
  }
  return <p className="text-xs text-amber-800" data-testid="weight-line">{b.weightNote ?? 'Weight: not available.'}</p>;
}

/** A stored older-config assessment beside its recalculation: nothing is changed until "Save as new". */
function RecalcPanel({ recalc, busy, onClose, onSave }: {
  recalc: { from: NutritionAssessmentRecord; record: NutritionAssessmentRecord }; busy: boolean; onClose: () => void; onSave: () => void;
}) {
  const before = recalc.from.engine?.result as NutritionAssessment | undefined;
  const after = recalc.record.engine?.result as NutritionAssessment | undefined;
  const row = (r: NutritionAssessment | undefined) => r && r.status !== 'refer'
    ? { height: show(r.height.value, ' cm'), bmi: show(r.bmi.value), must: r.screening.must.value ? `${r.screening.must.value.total}${r.screening.must.value.complete ? '' : '+'}` : '—' }
    : { height: '—', bmi: '—', must: '—' };
  const b = row(before), a = row(after);
  return (
    <div className="bg-white rounded-xl border border-indigo-200 p-3 text-sm space-y-2" data-testid="recalc-panel">
      <p className="font-medium">Recalculated with config {recalc.record.configVersion} — the stored assessment (config {assessmentConfigVersion(recalc.from)}) is not changed.</p>
      <table className="text-sm"><thead><tr><th className="text-left pr-4"></th><th className="text-left pr-4">Stored ({assessmentConfigVersion(recalc.from)})</th><th className="text-left">Recalculated ({recalc.record.configVersion})</th></tr></thead>
        <tbody>
          <tr><td className="pr-4">Height</td><td className="pr-4">{b.height}</td><td>{a.height}</td></tr>
          <tr><td className="pr-4">BMI</td><td className="pr-4">{b.bmi}</td><td>{a.bmi}</td></tr>
          <tr><td className="pr-4">MUST</td><td className="pr-4">{b.must}</td><td>{a.must}</td></tr>
        </tbody>
      </table>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onSave}>Save as a new assessment</button>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
