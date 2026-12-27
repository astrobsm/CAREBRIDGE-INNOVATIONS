/**
 * The Surgical Fitness sheet: the record's latest values (date, source,
 * staleness) with the clinician's corrections, the rules-based assessment by
 * domain with every rule cited, the editable recommended note (copy / insert /
 * save / PDF), the meal-plan hand-off, and the separate Assisted analysis.
 * Phone-first; works offline except Assisted analysis.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, ChevronDown, ClipboardCopy, FileDown, Loader2, RefreshCw, Save, Sparkles, UtensilsCrossed, WifiOff } from 'lucide-react';
import { Sheet } from '../../../../components/motion';
import { useAuth } from '../../../../contexts/AuthContext';
import type { Surgery } from '../../../../types';
import { patientFullName } from '../../../../utils/patientName';
import { CITATIONS, VERIFICATION_LABEL } from '../citations';
import { LAB_ANALYTE, LAB_META } from '../context';
import { UnitValueInput } from '../../../../components/common/UnitSelect';
import UnitNumberField from '../../../../components/common/UnitNumberField';
import type { AnalyteId } from '../../../../utils/units';
import { assessFitness } from '../engine';
import { applyOverrides, clinicianDatum, labRowKeys, type FitnessOverrides } from '../inputs';
import { buildFitnessNote, sexWord, ageWords } from '../note';
import { mealPlanHandoff, mealPlanUrl } from '../mealPlanHandoff';
import { fitnessSignKey, readFitnessPayload } from '../record';
import { maySignOff, signOffValid, signedLine, type SignOff } from '../../../../utils/clinicianSignOff';
import { ANAESTHESIA_LABEL, BLEED_LABEL, CV_LABEL, GRADE_LABEL } from '../procedure';
import { ageInDays } from '../calculators';
import { VERDICT_LABEL, type ConditionId, type DomainResult, type FitnessInputs, type LabKey, type Level, type ProcedurePlan, type Verdict } from '../types';
import type { AssistedResult } from '../assisted';
import { EcgCapture } from './EcgCapture';
import { DopplerCapture } from './DopplerCapture';
import ScoredToolPicker from '../../../../components/clinical/ScoredToolPicker';
import { DASI_TOOL, FOUR_AT_TOOL, MNA_SF_TOOL, MUST_TOOL, STRONG_KIDS_TOOL, totalAfterPick } from '../../../../components/clinical/scoredTools';
import { CLINICAL_FRAILTY_SCALE } from '../../../home-care/ageProfile';
import { MapFieldChips } from '../../../investigations/components/MapFieldChips';
import RequestedTestsPanel from '../../../investigations/components/RequestedTestsPanel';
import { readStatus, statusPhrase } from '../../../investigations/fieldStatus';

export interface SurgicalFitnessSheetProps {
  open: boolean;
  onClose: () => void;
  patientId: string;
  surgeryId?: string | null;
  /** Booking details not yet saved (the booking wizard). */
  surgery?: Partial<Surgery> | null;
  /** Put the note into the page's own text field, if it has one. */
  onInsert?: (text: string) => void;
}

const VERDICT_STYLE: Record<Verdict, string> = {
  proceed: 'bg-green-50 border-green-300 text-green-900',
  proceed_with_precautions: 'bg-amber-50 border-amber-300 text-amber-900',
  optimise: 'bg-orange-50 border-orange-300 text-orange-900',
  postpone: 'bg-red-50 border-red-300 text-red-900',
};
const LEVEL_CHIP: Record<Level, string> = { info: 'bg-green-100 text-green-800', precaution: 'bg-amber-100 text-amber-800', optimise: 'bg-orange-100 text-orange-800', postpone: 'bg-red-100 text-red-800' };
const LEVEL_WORD: Record<Level, string> = { info: 'OK', precaution: 'Precaution', optimise: 'Optimise', postpone: 'Postpone' };

const CONDITION_CHOICES: [ConditionId, string][] = [
  ['diabetes', 'Diabetes'], ['insulinTreated', 'On insulin'], ['hypertension', 'Hypertension'], ['ihd', 'Ischaemic heart disease'], ['heartFailure', 'Heart failure'],
  ['severeValve', 'Valve disease'], ['arrhythmia', 'Arrhythmia / AF'], ['cerebrovascular', 'Stroke / TIA'], ['ckd', 'Chronic kidney disease'], ['dialysis', 'On dialysis'],
  ['liverDisease', 'Liver disease'], ['copd', 'COPD'], ['asthma', 'Asthma'], ['osa', 'Sleep apnoea'], ['recentUrti', 'Cold / chest infection in last 2–4 weeks'],
  ['smoker', 'Smoker'], ['sickleCell', 'Sickle cell disease'], ['hiv', 'HIV'], ['activeTb', 'Active TB'], ['hepB', 'Hepatitis B'], ['hepC', 'Hepatitis C'],
  ['g6pd', 'G6PD deficiency'], ['bleedingDisorder', 'Bleeding disorder'], ['previousVte', 'Previous DVT / PE'], ['thrombophilia', 'Thrombophilia'],
  ['malignancy', 'Cancer'], ['chemotherapy', 'Chemotherapy (recent)'], ['radiotherapySite', 'Radiotherapy to the site'], ['steroidUse', 'Long-term steroids'],
  ['immunosuppressed', 'Immunosuppressed'], ['pad', 'Peripheral arterial disease'], ['diabeticFoot', 'Diabetic foot'], ['footUlcer', 'Foot ulcer'],
  ['lowerLimbWound', 'Leg / foot wound'], ['activeInfection', 'Active infection'], ['sepsis', 'Sepsis'], ['malnutrition', 'Malnutrition'],
  ['pressureInjury', 'Pressure injury'], ['immobile', 'Immobile / bed-bound'], ['dementia', 'Dementia / cognitive impairment'], ['falls', 'Falls'],
  ['congenitalHeart', 'Congenital heart disease'], ['prematurity', 'Born premature'], ['epilepsy', 'Epilepsy'], ['pulmonaryHypertension', 'Pulmonary hypertension'],
  ['alcoholExcess', 'Alcohol excess'], ['safeguardingConcern', 'Safeguarding concern'],
];

type Tab = 'assessment' | 'inputs' | 'note' | 'assisted';

export default function SurgicalFitnessSheet(props: SurgicalFitnessSheetProps) {
  return (
    <Sheet open={props.open} onClose={props.onClose} label="Surgical fitness" size="3xl" scroll="content">
      {close => <SheetBody {...props} close={close} />}
    </Sheet>
  );
}

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

function SheetBody({ patientId, surgeryId, surgery, onInsert, close }: SurgicalFitnessSheetProps & { close: () => void }) {
  const { user } = useAuth();
  const online = useOnline();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [base, setBase] = useState<FitnessInputs | null>(null);
  const [patient, setPatient] = useState<import('../../../../types').Patient | null>(null);
  const [overrides, setOverrides] = useState<FitnessOverrides>({});
  const [note, setNote] = useState('');
  const [noteEdited, setNoteEdited] = useState(false);
  const [assisted, setAssisted] = useState<AssistedResult | null>(null);
  const [savedId, setSavedId] = useState<string | undefined>();
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [mealLink, setMealLink] = useState<{ url: string; at: string } | null>(null);
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  const [tab, setTab] = useState<Tab>('assessment');
  const [reloadKey, setReloadKey] = useState(0);

  // The booking details arrive as a fresh object on every parent render: read them through a ref,
  // and reload only when what they say changes.
  const surgeryRef = useRef(surgery);
  surgeryRef.current = surgery;
  const surgeryKey = surgery ? [surgery.procedureName, surgery.category, surgery.type, surgery.anaesthesiaType].join('|') : '';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true); setError(null);
      try {
        const [{ gatherFitnessRecord }, { listFitnessAssessments }] = await Promise.all([import('../gather'), import('../store')]);
        const g = await gatherFitnessRecord(patientId, { surgeryId, surgery: surgeryRef.current });
        if (cancelled) return;
        if (!g) { setError('Patient not found on this device.'); return; }
        setBase(g.inputs); setPatient(g.patient);
        const saved = (await listFitnessAssessments(patientId, surgeryId ?? undefined))[0];
        const payload = readFitnessPayload(saved);
        if (!cancelled && payload) {
          setOverrides(payload.overrides ?? {});
          setNote(payload.note); setNoteEdited(true);
          setAssisted(payload.assisted ?? null);
          setMealLink(payload.mealPlanLink ?? null);
          setSignOff(payload.signOff ?? null);
          setSavedId(saved.id); setSavedAt(saved.calculatedAt);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'The record could not be read.');
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [patientId, surgeryId, surgeryKey, reloadKey]);

  const inputs = useMemo(() => (base ? applyOverrides({ ...base, now: new Date().toISOString() }, overrides) : null), [base, overrides]);
  const assessment = useMemo(() => (inputs ? assessFitness(inputs) : null), [inputs]);
  const includeHivAssisted = inputs?.hiv.includeInAssisted !== false;
  const includeHivExport = inputs?.hiv.includeInExport === true;

  // The note follows the assessment until the clinician edits it.
  useEffect(() => {
    if (assessment && inputs && !noteEdited) setNote(buildFitnessNote(assessment, inputs, { includeHiv: true }));
  }, [assessment, inputs, noteEdited]);

  const patch = useCallback((p: FitnessOverrides) => setOverrides(o => ({
    ...o, ...p,
    labs: p.labs ? { ...o.labs, ...p.labs } : o.labs,
    vitals: p.vitals ? { ...o.vitals, ...p.vitals } : o.vitals,
    conditions: p.conditions ? { ...o.conditions, ...p.conditions } : o.conditions,
    patient: p.patient ? { ...o.patient, ...p.patient } : o.patient,
    procedure: p.procedure ? { ...o.procedure, ...p.procedure } : o.procedure,
    functional: p.functional ? { ...o.functional, ...p.functional } : o.functional,
    cardiac: p.cardiac ? { ...o.cardiac, ...p.cardiac } : o.cardiac,
    bleeding: p.bleeding ? { ...o.bleeding, ...p.bleeding } : o.bleeding,
    stopBang: p.stopBang ? { ...o.stopBang, ...p.stopBang } : o.stopBang,
    sickle: p.sickle ? { ...o.sickle, ...p.sickle } : o.sickle,
    hiv: p.hiv ? { ...o.hiv, ...p.hiv } : o.hiv,
    nutrition: p.nutrition ? { ...o.nutrition, ...p.nutrition } : o.nutrition,
    foot: p.foot ? { ...o.foot, ...p.foot } : o.foot,
  })), []);

  const name = patient ? patientFullName(patient, 'Patient') : 'Patient';

  // The sign-off covers this verdict and note; any change makes it lapse.
  const signKey = assessment ? fitnessSignKey(assessment.verdict, note, includeHivExport) : '';
  const signed = signOffValid(signOff, signKey) ? signOff : null;

  /** Saves and returns the saved assessment's id, or null. */
  const save = async (withSignOff: SignOff | null = signed): Promise<string | null> => {
    if (!inputs || !assessment || !user) { toast.error('Sign in to save.'); return null; }
    try {
      const { saveFitnessAssessment } = await import('../store');
      const row = await saveFitnessAssessment({
        id: savedId, patientId, patientName: name, hospitalId: patient?.registeredHospitalId || user.hospitalId, surgeryId: surgeryId ?? null,
        inputs, overrides, assessment, note, assisted, mealPlanLink: mealLink, signOff: withSignOff,
        by: { id: user.id, name: `${user.firstName} ${user.lastName}`.trim(), role: user.role }, now: new Date().toISOString(),
      });
      setSavedId(row.id); setSavedAt(row.calculatedAt);
      toast.success(surgeryId ? 'Saved with the surgery' : 'Saved to the patient record');
      return row.id;
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Save failed'); return null; }
  };

  const signNow = async () => {
    if (!user || !assessment || !maySignOff(user.role)) return;
    if (!window.confirm('Sign off this fitness assessment? The PDF will name you as the clinician who checked it. Changing the note or the verdict later needs a new sign-off.')) return;
    const so: SignOff = { byId: user.id, byName: `${user.firstName} ${user.lastName}`.trim(), role: user.role, at: new Date().toISOString(), key: signKey };
    if (await save(so)) { setSignOff(so); toast.success('Signed off: the PDF now names you as the signing clinician'); }
  };

  const exportPdf = async () => {
    if (!assessment || !inputs) return;
    try {
      const { buildFitnessPdf, fitnessPdfFileName } = await import('../pdf');
      const doc = buildFitnessPdf(assessment, {
        patient: { name, hospitalNumber: patient?.hospitalNumber, ageText: ageWords(assessment.ageYears, inputs.patient.ageDays), sex: sexWord(inputs.patient.sex) },
        procedure: inputs.procedure.name || 'Planned procedure', note, includeHiv: includeHivExport,
        clinician: user ? `${user.firstName} ${user.lastName}` : undefined,
        signOff: signed,
      });
      doc.save(fitnessPdfFileName(name));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The PDF could not be made'); }
  };

  const openMealPlan = () => {
    if (!assessment?.mealPlan) return;
    const url = mealPlanUrl(mealPlanHandoff(patientId, assessment.mealPlan));
    setMealLink({ url, at: new Date().toISOString() });
    window.open(url, '_blank', 'noopener');
  };

  if (loading) return <div className="p-8 flex items-center justify-center gap-2 text-gray-600"><Loader2 className="w-5 h-5 animate-spin" /> Reading the record…</div>;
  if (error || !inputs || !assessment) return <div className="p-6"><p className="text-red-700 mb-3">{error ?? 'Nothing to assess.'}</p><button className="px-4 py-2 border rounded-lg" onClick={close}>Close</button></div>;

  const ctx = { ageBand: assessment.ageBand, sex: sexWord(inputs.patient.sex) };
  const applicable = assessment.domains.filter(d => d.applicable);
  const missingKeys = applicable.flatMap(d => d.missing.map(m => m.key));

  return (
    <div className="flex flex-col min-h-0 h-full">
      <div className="px-4 pt-4 pb-2 border-b space-y-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-lg leading-tight">Surgical fitness</h2>
            <p className="text-xs text-gray-600 truncate">{name} · {ageWords(assessment.ageYears, inputs.patient.ageDays)} {sexWord(inputs.patient.sex)} · {inputs.procedure.name || 'procedure not set'}</p>
          </div>
          <button type="button" className="p-2 rounded-lg border" aria-label="Re-read the record" title="Re-read the record" onClick={() => setReloadKey(k => k + 1)}><RefreshCw className="w-4 h-4" /></button>
          <button type="button" className="px-3 py-2 rounded-lg border text-sm" onClick={close}>Close</button>
        </div>
        <div className={`border rounded-xl p-3 ${VERDICT_STYLE[assessment.verdict]}`}>
          <p className="font-bold">{VERDICT_LABEL[assessment.verdict]}</p>
          {assessment.urgencyNote && <p className="text-xs mt-1">{assessment.urgencyNote}</p>}
          {assessment.reasons.filter(r => r.level !== 'precaution').slice(0, 4).map((r, i) => <p key={i} className="text-xs mt-1">• {r.text}</p>)}
          {assessment.missingEssential.length > 0 && <p className="text-xs mt-1 font-medium flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Missing: {assessment.missingEssential.join(', ')} — the verdict is provisional.</p>}
        </div>
        <div className="flex gap-1 overflow-x-auto text-sm" role="tablist">
          {([['assessment', 'Assessment'], ['inputs', `Inputs${missingKeys.length ? ` (${new Set(missingKeys).size} to add)` : ''}`], ['note', 'Note & export'], ['assisted', 'Assisted analysis']] as [Tab, string][]).map(([t, l]) => (
            <button key={t} role="tab" aria-selected={tab === t} type="button" className={`px-3 py-1.5 rounded-full whitespace-nowrap ${tab === t ? 'bg-gray-900 text-white' : 'bg-gray-100'}`} onClick={() => setTab(t)}>{l}</button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {tab === 'assessment' && (
          <>
            {applicable.map(d => <DomainCard key={d.id} d={d} />)}
            <p className="text-xs text-gray-500">{assessment.engineVersion}. Rules-based decision support against cited guidance; the anaesthetist and surgeon decide.</p>
          </>
        )}
        {tab === 'inputs' && <InputsPanel inputs={inputs} base={base!} overrides={overrides} patch={patch} setOverrides={setOverrides} missing={missingKeys} online={online} ctx={ctx} perfusion={!!assessment.domains.find(d => d.id === 'perfusion')?.applicable} />}
        {tab === 'inputs' && (
          <RequestedTestsPanel patientId={patientId} patient={patient ?? undefined} answers={overrides.fieldStatus ?? {}}
            sourceKey={savedId ? `fitness:${savedId}` : null} signed={!!signed} sourceLabel="assessment"
            ensureSaved={async () => { const id = signed ? savedId : await save(); return id ? { sourceKey: `fitness:${id}` } : null; }}
            context={`Requested during: Surgical fitness assessment${inputs.procedure.name ? ` for ${inputs.procedure.name}` : ''}`}
            diagnosis={inputs.procedure.name ? `Pre-operative: ${inputs.procedure.name}` : 'Pre-operative assessment'}
            hospitalId={patient?.registeredHospitalId || user?.hospitalId} />
        )}
        {tab === 'note' && (
          <div className="space-y-2">
            <textarea className="w-full border rounded-lg p-2 text-sm font-mono" rows={18} value={note} onChange={e => { setNote(e.target.value); setNoteEdited(true); }} aria-label="Recommended note" />
            {noteEdited && <button type="button" className="text-xs underline" onClick={() => setNoteEdited(false)}>Rewrite from the current assessment (discards edits)</button>}
            {signed ? (
              <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-3 flex items-start gap-2" data-testid="fitness-signed">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0" aria-hidden="true" />
                <div className="text-sm text-emerald-900"><p className="font-semibold">{signedLine(signed)}</p><p className="text-xs">The PDF prints this instead of the draft notice. Editing the note or a change in the verdict needs a new sign-off.</p></div>
              </div>
            ) : (
              <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center gap-3" data-testid="fitness-unsigned">
                <div className="flex-1 text-sm text-amber-900">
                  <p className="font-semibold">Not yet signed: the PDF will say it is a draft</p>
                  <p className="text-xs">{signOff ? 'The note or verdict changed since the last sign-off. ' : ''}Check the verdict and the note, then sign off.</p>
                </div>
                {user && maySignOff(user.role) ? (
                  <button type="button" onClick={signNow} data-testid="fitness-sign" className="px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-base font-semibold inline-flex items-center justify-center gap-2">
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" /> Sign off this assessment
                  </button>
                ) : <p className="text-xs text-amber-900">A doctor signs off the assessment.</p>}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1" onClick={() => navigator.clipboard?.writeText(note).then(() => toast.success('Copied'), () => toast.error('Copy failed'))}><ClipboardCopy className="w-4 h-4" /> Copy</button>
              {onInsert && <button type="button" className="px-3 py-2 rounded-lg border text-sm" onClick={() => { onInsert(note); toast.success('Inserted'); }}>Insert into the form</button>}
              <button type="button" className="px-3 py-2 rounded-lg bg-gray-900 text-white text-sm flex items-center gap-1" onClick={() => void save()}><Save className="w-4 h-4" /> {surgeryId ? 'Save with the surgery' : 'Save to the record'}</button>
              <button type="button" className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1" onClick={exportPdf} data-testid="fitness-pdf"><FileDown className="w-4 h-4" /> {signed ? 'PDF (signed)' : 'PDF (draft)'}</button>
            </div>
            {savedAt && <p className="text-xs text-gray-500">Last saved {new Date(savedAt).toLocaleString('en-GB')}.</p>}
            {inputs.conditions.hiv?.present && (
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={includeHivExport} onChange={e => patch({ hiv: { includeInExport: e.target.checked } })} />
                <span>Include HIV details in the PDF. Off by default: the PDF may be shared or given to the patient (NDPA 2023 — sensitive data). The saved record keeps them.</span></label>
            )}
            <div className="border rounded-lg p-3 space-y-1">
              <p className="font-medium text-sm flex items-center gap-1"><UtensilsCrossed className="w-4 h-4" /> Nutrition targets</p>
              {assessment.mealPlan ? (
                <>
                  <p className="text-sm">{assessment.mealPlan.energyKcal ? `${assessment.mealPlan.energyKcal.low}–${assessment.mealPlan.energyKcal.high} kcal` : 'Energy —'} · {assessment.mealPlan.proteinG ? `${assessment.mealPlan.proteinG.low}–${assessment.mealPlan.proteinG.high} g protein` : 'protein —'} · {assessment.mealPlan.fluidMl ? `${assessment.mealPlan.fluidMl.low}–${assessment.mealPlan.fluidMl.high} mL fluid` : 'fluid as prescribed by the renal team'} per day</p>
                  <ul className="text-xs text-gray-600 list-disc pl-4">{assessment.mealPlan.basis.map((b, i) => <li key={i}>{b}</li>)}</ul>
                  <button type="button" className="mt-1 px-3 py-2 rounded-lg border text-sm" onClick={openMealPlan}>Open meal plan with these targets</button>
                  {mealLink && <p className="text-xs text-gray-500">Meal plan opened {new Date(mealLink.at).toLocaleString('en-GB')} with these targets (save to keep the link with this assessment).</p>}
                </>
              ) : <p className="text-sm text-gray-600">Weight is needed for targets.</p>}
            </div>
          </div>
        )}
        {tab === 'assisted' && <AssistedPanel inputs={inputs} assessment={assessment} patient={patient} online={online} includeHiv={includeHivAssisted} setIncludeHiv={v => patch({ hiv: { includeInAssisted: v } })} result={assisted} setResult={setAssisted} adoptNote={t => { setNote(t); setNoteEdited(true); setTab('note'); }} />}
      </div>
    </div>
  );
}

function DomainCard({ d }: { d: DomainResult }) {
  const [open, setOpen] = useState(d.level !== 'info');
  const cites = [...new Set([...d.cites, ...d.findings.flatMap(f => f.cites)])].filter(c => CITATIONS[c]);
  return (
    <div className="border rounded-xl">
      <button type="button" className="w-full flex items-center gap-2 p-3 text-left" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className={`text-xs px-2 py-0.5 rounded-full ${LEVEL_CHIP[d.level]}`}>{LEVEL_WORD[d.level]}</span>
        <span className="font-medium text-sm flex-1 min-w-0">{d.title}{d.value ? <span className="text-gray-600 font-normal"> · {d.value}</span> : null}</span>
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-2 text-sm">
          <p className="text-xs text-gray-500">Thresholds for: {d.ageBand}{d.grade ? ` · ${d.grade}` : ''}</p>
          {d.findings.map((f, i) => (
            <p key={i} className="flex gap-2"><span className={`shrink-0 text-[10px] h-fit px-1.5 py-0.5 rounded ${LEVEL_CHIP[f.level]}`}>{LEVEL_WORD[f.level]}</span><span>{f.text} <span className="text-xs text-gray-500">[{f.cites.map(c => CITATIONS[c]?.short ?? c).join('; ')}]</span></span></p>
          ))}
          {d.recommendations.length > 0 && <ul className="list-disc pl-5 space-y-0.5">{d.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ul>}
          {d.notValidated.length > 0 && <p className="text-xs text-gray-600">Not applied (not validated at this age): {d.notValidated.join('; ')}</p>}
          {d.missing.length > 0 && <p className="text-xs text-amber-800">To add: {d.missing.map(m => `${m.label} (${m.why})`).join('; ')}</p>}
          {d.explanation.length > 0 && (
            <details className="text-xs text-gray-700"><summary className="cursor-pointer">Why</summary><ul className="list-disc pl-4 mt-1 space-y-0.5">{d.explanation.map((e, i) => <li key={i}>{e}</li>)}</ul></details>
          )}
          {cites.length > 0 && (
            <details className="text-xs text-gray-600"><summary className="cursor-pointer">Sources</summary><ul className="mt-1 space-y-0.5">{cites.map(c => <li key={c}>{CITATIONS[c].full} <em>({VERIFICATION_LABEL[CITATIONS[c].verified]})</em></li>)}</ul></details>
          )}
        </div>
      )}
    </div>
  );
}

// ── Inputs ────────────────────────────────────────────────────────────────

function Section({ title, children, defaultOpen = false, flag }: { title: string; children: React.ReactNode; defaultOpen?: boolean; flag?: boolean }) {
  return (
    <details className="border rounded-xl" open={defaultOpen}>
      <summary className="cursor-pointer p-3 font-medium text-sm flex items-center gap-2">{title}{flag && <span className="w-2 h-2 rounded-full bg-amber-500" aria-label="needs input" />}</summary>
      <div className="px-3 pb-3 space-y-2">{children}</div>
    </details>
  );
}

function Num({ label, value, onChange, step, unit }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; step?: number; unit?: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="flex-1 text-gray-700">{label}</span>
      <input type="number" inputMode="decimal" step={step ?? 'any'} className="border rounded px-2 py-1 w-24" value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} />
      {unit && <span className="w-16 text-xs text-gray-500">{unit}</span>}
    </label>
  );
}

/** Num with a unit selector: the value is still kept in `stored` (kg, cm, °C), exactly as Num kept it. */
function NumUnit({ label, value, onChange, analyte, stored }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; analyte: AnalyteId; stored: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="flex-1 text-gray-700">{label}</span>
      <UnitNumberField analyte={analyte} storedUnit={stored} step="any" className="border rounded px-2 py-1 w-24"
        selectClassName="w-16 border rounded px-1 py-1 text-xs text-gray-700 bg-white"
        value={value} onChange={t => onChange(t === '' ? null : Number(t))} />
    </label>
  );
}

function YesNo({ label, value, onChange }: { label: string; value: boolean | null | undefined; onChange: (v: boolean | null) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="flex-1 text-gray-700">{label}</span>
      <select className="border rounded px-2 py-1" value={value == null ? '' : value ? 'y' : 'n'} onChange={e => onChange(e.target.value === '' ? null : e.target.value === 'y')}>
        <option value="">Not asked</option><option value="y">Yes</option><option value="n">No</option>
      </select>
    </label>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="flex-1 text-gray-700">{label}</span>
      <select className="border rounded px-2 py-1 max-w-[60%]" value={value} onChange={e => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map(k => <option key={k} value={k}>{options[k]}</option>)}
      </select>
    </label>
  );
}

function InputsPanel({ inputs, base, overrides, patch, setOverrides, missing, online, ctx, perfusion }: {
  inputs: FitnessInputs; base: FitnessInputs; overrides: FitnessOverrides; patch: (p: FitnessOverrides) => void;
  setOverrides: React.Dispatch<React.SetStateAction<FitnessOverrides>>; missing: string[]; online: boolean; ctx: { ageBand: string; sex: string }; perfusion: boolean;
}) {
  const [addLab, setAddLab] = useState<LabKey | ''>('');
  const [newMed, setNewMed] = useState('');
  const [showDoppler, setShowDoppler] = useState(perfusion || !!inputs.doppler);
  const p = inputs.procedure;
  const setProc = (x: Partial<ProcedurePlan>) => patch({ procedure: x });
  const [extraLabs, setExtraLabs] = useState<LabKey[]>([]);
  const labKeys = [...new Set([...labRowKeys(inputs, missing), ...extraLabs])];
  const now = inputs.now;
  const child = (inputs.patient.ageDays ?? 99999) < 18 * 365.25;
  const older = (inputs.patient.ageDays ?? 0) >= 65 * 365.25;
  const miss = (prefix: string) => missing.some(k => k.startsWith(prefix));

  const staleBadge = (k: LabKey) => {
    const d = inputs.labs[k];
    if (!d) return <span className="text-xs text-amber-700">{statusPhrase(readStatus(overrides.fieldStatus, `fitness.${k}`)) ?? 'missing'}</span>;
    const age = ageInDays(d.at, now);
    const win = LAB_META[k].staleDays;
    return <span className="text-xs text-gray-500">{d.at ? `${d.at.slice(0, 10)} · ${age}d` : 'no date'} · {d.source === 'clinician' ? 'entered here' : d.sourceLabel ?? 'record'}{age != null && age > win ? <b className="text-amber-700"> · STALE (&gt;{win}d)</b> : null}</span>;
  };

  return (
    <div className="space-y-2">
      <Section title="Planned procedure and anaesthesia" defaultOpen>
        <label className="flex items-center gap-2 text-sm"><span className="flex-1 text-gray-700">Procedure</span><input className="border rounded px-2 py-1 w-[60%]" value={p.name} onChange={e => setProc({ name: e.target.value })} /></label>
        <p className="text-xs text-gray-500">Profile from: {p.profileSource ?? 'record'} — change anything that is wrong.</p>
        <Pick label="Grade (NICE NG45)" value={p.grade} options={GRADE_LABEL} onChange={v => setProc({ grade: v })} />
        <Pick label="Urgency" value={p.urgency} options={{ elective: 'Elective', expedited: 'Expedited (days)', urgent: 'Urgent (hours)', emergency: 'Emergency' }} onChange={v => setProc({ urgency: v })} />
        <Pick label="Anaesthesia" value={p.anaesthesia} options={ANAESTHESIA_LABEL} onChange={v => setProc({ anaesthesia: v })} />
        <Pick label="Bleeding risk (CHEST 2022)" value={p.bleedingRisk} options={BLEED_LABEL} onChange={v => setProc({ bleedingRisk: v })} />
        <Pick label="Cardiac risk of surgery (ESC 2022)" value={p.cvRisk} options={CV_LABEL} onChange={v => setProc({ cvRisk: v })} />
        <div className="flex flex-wrap gap-3 text-sm">
          {([['sourceControl', 'Source control of infection'], ['freeFlap', 'Free flap'], ['foot', 'Foot'], ['lowerLimb', 'Lower limb'], ['amputation', 'Amputation'], ['headNeck', 'Head and neck'], ['upperAbdominal', 'Upper abdominal'], ['intrathoracic', 'Intrathoracic'], ['tourniquet', 'Tourniquet'], ['bloodLossOver500', 'Blood loss >500 mL expected']] as [keyof ProcedurePlan, string][]).map(([k, l]) => (
            <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={!!p[k]} onChange={e => setProc({ [k]: e.target.checked } as Partial<ProcedurePlan>)} />{l}</label>
          ))}
        </div>
        <Num label="Expected duration" unit="min" value={p.durationMin} onChange={v => setProc({ durationMin: v })} />
      </Section>

      <Section title="Patient" defaultOpen flag={!inputs.patient.weightKg || inputs.patient.ageDays == null}>
        <p className="text-xs text-gray-500">Age {inputs.patient.ageDays == null ? 'not recorded (add the date of birth to the patient record)' : `${ctx.ageBand}`}.</p>
        <Pick label="Sex" value={(inputs.patient.sex ?? '') as 'male' | 'female' | ''} options={{ '': 'Not recorded', male: 'Male', female: 'Female' }} onChange={v => patch({ patient: { sex: v || null } })} />
        <NumUnit label={`Weight${inputs.patient.weightKg?.at ? ` (${inputs.patient.weightKg.at.slice(0, 10)})` : ''}`} analyte="weight" stored="kg" value={inputs.patient.weightKg?.value} onChange={v => patch({ patient: { weightKg: v == null ? null : clinicianDatum(v, { at: now, unit: 'kg' }) } })} />
        <NumUnit label={`Height${inputs.patient.heightCm?.at ? ` (${inputs.patient.heightCm.at.slice(0, 10)})` : ''}`} analyte="height" stored="cm" value={inputs.patient.heightCm?.value} onChange={v => patch({ patient: { heightCm: v == null ? null : clinicianDatum(v, { at: now, unit: 'cm' }) } })} />
        {child && <Num label="Gestation at birth (if premature)" unit="weeks" value={inputs.patient.gestationAtBirthWeeks} onChange={v => patch({ patient: { gestationAtBirthWeeks: v } })} />}
        {inputs.patient.sex === 'female' && !child && <YesNo label="Pregnant" value={inputs.patient.pregnant} onChange={v => patch({ patient: { pregnant: v, pregnancyChecked: v != null } })} />}
      </Section>

      <Section title="Results (latest, with date and source)" defaultOpen flag={miss('lab:')}>
        {/* Results with more than one common unit get a unit selector; the sheet still keeps the LAB_META unit. */}
        <div className="divide-y">
          {labKeys.map(k => {
            const d = inputs.labs[k];
            const fromRecord = base.labs[k];
            return (
              <div key={k} className="py-1.5">
                <div className="flex items-center gap-2 text-sm">
                  <span className="flex-1">{LAB_META[k].label}</span>
                  {LAB_ANALYTE[k] ? (
                    <UnitValueInput analyte={LAB_ANALYTE[k]!} value={d?.value} className="border rounded px-2 py-1 w-24" selectClassName="w-20 border rounded px-1 py-1 text-xs text-gray-700 bg-white"
                      onChange={v => patch({ labs: { [k]: v == null ? null : clinicianDatum(v, { at: now, unit: LAB_META[k].unit }) } })} />
                  ) : (
                    <>
                      <input type="number" inputMode="decimal" step="any" className="border rounded px-2 py-1 w-24" value={d?.value ?? ''} onChange={e => patch({ labs: { [k]: e.target.value === '' ? null : clinicianDatum(Number(e.target.value), { at: now, unit: LAB_META[k].unit }) } })} />
                      <span className="w-20 text-xs text-gray-500">{LAB_META[k].unit}</span>
                    </>
                  )}
                </div>
                <MapFieldChips map={overrides.fieldStatus ?? {}} onMap={next => patch({ fieldStatus: next })}
                  field={{ id: `fitness.${k}`, label: LAB_META[k].label, kind: 'number', unit: LAB_META[k].unit }}
                  hasValue={d?.value != null} onClearValue={() => { if (overrides.labs?.[k]) patch({ labs: { [k]: null } }); }} />
                <div className="flex items-center gap-2">
                  {staleBadge(k)}
                  {overrides.labs?.[k] !== undefined && fromRecord && <button type="button" className="text-xs underline ml-auto" onClick={() => setOverrides(o => { const labs = { ...o.labs }; delete labs[k]; return { ...o, labs }; })}>Use record value ({fromRecord.value})</button>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 items-center">
          <select className="border rounded px-2 py-1 text-sm flex-1" value={addLab} onChange={e => setAddLab(e.target.value as LabKey)}>
            <option value="">Add a result…</option>
            {(Object.keys(LAB_META) as LabKey[]).filter(k => !labKeys.includes(k)).map(k => <option key={k} value={k}>{LAB_META[k].label}</option>)}
          </select>
          <button type="button" className="px-3 py-1 border rounded text-sm disabled:opacity-50" disabled={!addLab} onClick={() => { if (addLab) { setExtraLabs(x => [...x, addLab]); setAddLab(''); } }}>Add</button>
        </div>
        <p className="text-xs text-gray-500">Values entered here are dated today and marked as entered on this sheet. D-dimer in mg/L FEU (DDU × 2). A value typed in mg/dL (or g/dL, BUN mg/dL) is converted to the unit shown first in its list.</p>
      </Section>

      <Section title="Vital signs" flag={!inputs.vitals.sbp}>
        {([['sbp', 'Systolic BP', 'mmHg'], ['dbp', 'Diastolic BP', 'mmHg'], ['hr', 'Heart rate', '/min'], ['rr', 'Respiratory rate', '/min'], ['spo2', 'SpO₂ (air)', '%'], ['temp', 'Temperature', '°C']] as const).map(([k, l, u]) => k === 'temp' ? (
          // Kept in °C as always; typed in °C or °F.
          <NumUnit key={k} label={`${l}${inputs.vitals[k]?.at ? ` (${inputs.vitals[k]!.at!.slice(0, 10)})` : ''}`} analyte="temperature" stored="°C" value={inputs.vitals[k]?.value} onChange={v => patch({ vitals: { [k]: v == null ? null : clinicianDatum(v, { at: now }) } })} />
        ) : (
          <Num key={k} label={`${l}${inputs.vitals[k]?.at ? ` (${inputs.vitals[k]!.at!.slice(0, 10)})` : ''}`} unit={u} value={inputs.vitals[k]?.value} onChange={v => patch({ vitals: { [k]: v == null ? null : clinicianDatum(v, { at: now }) } })} />
        ))}
      </Section>

      <Section title="Conditions">
        <div className="grid sm:grid-cols-2 gap-x-3 gap-y-1">
          {CONDITION_CHOICES.map(([id, l]) => {
            const f = inputs.conditions[id];
            return (
              <label key={id} className="flex items-start gap-2 text-sm" title={f?.evidence}>
                <input type="checkbox" className="mt-1" checked={!!f?.present} onChange={e => patch({ conditions: { [id]: e.target.checked ? { present: true, source: 'clinician' } : null } })} />
                <span>{l}{f?.present && f.source === 'record' ? <span className="text-xs text-gray-500"> · {f.evidence?.slice(0, 40)}</span> : null}</span>
              </label>
            );
          })}
        </div>
      </Section>

      <Section title={`Medicines (${inputs.medications.length})`}>
        <ul className="text-sm list-disc pl-5">{inputs.medications.map((m, i) => <li key={i}>{m.name}{m.source === 'clinician' ? <span className="text-xs text-gray-500"> · added here</span> : null}</li>)}</ul>
        <div className="flex gap-2"><input className="border rounded px-2 py-1 text-sm flex-1" placeholder="Add a medicine (include herbal)" value={newMed} onChange={e => setNewMed(e.target.value)} />
          <button type="button" className="px-3 py-1 border rounded text-sm" disabled={!newMed.trim()} onClick={() => { setOverrides(o => ({ ...o, medicationsAdded: [...(o.medicationsAdded ?? []), newMed.trim()] })); setNewMed(''); }}>Add</button></div>
        {inputs.allergies.length > 0 && <p className="text-xs">Allergies: {inputs.allergies.join(', ')}</p>}
      </Section>

      <Section title="Function, frailty and cognition" flag={miss('functional')}>
        <YesNo label="Can climb 2 flights of stairs (≥4 METs)" value={inputs.functional.metsAtLeast4} onChange={v => patch({ functional: { metsAtLeast4: v } })} />
        {!child && <ScoredToolPicker tool={DASI_TOOL} answers={inputs.functional.dasiItems} legacyTotal={inputs.functional.dasi} testId="fit-dasi"
          intro="Tick what the patient CAN do now; the app adds the DASI score."
          onChange={(a, r) => patch({ functional: { dasiItems: a, dasi: totalAfterPick(a, r, inputs.functional.dasi) } })} />}
        {(older || !child) && (
          <label className="flex items-center gap-2 text-sm">
            <span className="flex-1 text-gray-700">Clinical Frailty Scale (1–9)</span>
            <select className="border rounded px-2 py-1 max-w-[60%]" value={inputs.functional.cfs ?? ''} data-testid="fit-cfs"
              onChange={e => patch({ functional: { cfs: e.target.value === '' ? null : Number(e.target.value) } })}>
              <option value="">Not recorded</option>
              {CLINICAL_FRAILTY_SCALE.map(c => <option key={c.score} value={c.score}>{c.score} — {c.label}</option>)}
            </select>
          </label>
        )}
        {older && <ScoredToolPicker tool={FOUR_AT_TOOL} answers={inputs.functional.fourATItems} legacyTotal={inputs.functional.fourAT} testId="fit-4at"
          onChange={(a, r) => patch({ functional: { fourATItems: a, fourAT: totalAfterPick(a, r, inputs.functional.fourAT) } })} />}
        <Pick label="Capacity for this decision" value={(inputs.functional.capacity ?? '') as 'has' | 'lacks' | 'unknown' | ''} options={{ '': 'Not recorded', has: 'Has capacity', lacks: 'Lacks capacity', unknown: 'Not yet assessed' }} onChange={v => patch({ functional: { capacity: v || null } })} />
      </Section>

      <Section title="Heart and breathing">
        <label className="flex items-center gap-2 text-sm"><span className="flex-1">Myocardial infarction — date</span><input type="date" className="border rounded px-2 py-1" value={inputs.cardiac.recentMi?.date?.slice(0, 10) ?? ''} onChange={e => patch({ cardiac: { recentMi: e.target.value ? { date: e.target.value } : null } })} /></label>
        <label className="flex items-center gap-2 text-sm"><span className="flex-1">Coronary stent — date</span><input type="date" className="border rounded px-2 py-1" value={inputs.cardiac.pci?.date?.slice(0, 10) ?? ''} onChange={e => patch({ cardiac: { pci: e.target.value ? { date: e.target.value, acs: inputs.cardiac.pci?.acs } : null } })} /></label>
        <YesNo label="New or unexplained cardiac symptoms" value={inputs.cardiac.symptomsUnexplained} onChange={v => patch({ cardiac: { symptomsUnexplained: v } })} />
        <YesNo label="Murmur" value={inputs.cardiac.murmur} onChange={v => patch({ cardiac: { murmur: v } })} />
        {!child && (<>
          <YesNo label="Snores loudly" value={inputs.stopBang.snoring} onChange={v => patch({ stopBang: { snoring: v } })} />
          <YesNo label="Tired in the daytime" value={inputs.stopBang.tired} onChange={v => patch({ stopBang: { tired: v } })} />
          <YesNo label="Observed to stop breathing" value={inputs.stopBang.observedApnoea} onChange={v => patch({ stopBang: { observedApnoea: v } })} />
          <YesNo label="Neck >40 cm" value={inputs.stopBang.neckOver40} onChange={v => patch({ stopBang: { neckOver40: v } })} />
        </>)}
      </Section>

      <Section title="Bleeding history and clots" flag={miss('bleeding')}>
        <YesNo label="Bleeding after surgery, dental work or childbirth" value={inputs.bleeding.surgicalOrDentalBleeding} onChange={v => patch({ bleeding: { surgicalOrDentalBleeding: v } })} />
        <YesNo label="Easy bruising" value={inputs.bleeding.easyBruising} onChange={v => patch({ bleeding: { easyBruising: v } })} />
        {inputs.patient.sex === 'female' && <YesNo label="Heavy periods" value={inputs.bleeding.heavyMenses} onChange={v => patch({ bleeding: { heavyMenses: v } })} />}
        <YesNo label="Family bleeding disorder" value={inputs.bleeding.familyBleedingDisorder} onChange={v => patch({ bleeding: { familyBleedingDisorder: v } })} />
        <label className="flex items-center gap-2 text-sm"><span className="flex-1">Herbal medicines</span><input className="border rounded px-2 py-1 w-[55%]" value={inputs.bleeding.herbalMedicines ?? ''} onChange={e => patch({ bleeding: { herbalMedicines: e.target.value || null } })} /></label>
        <YesNo label="Signs of DVT / PE now" value={inputs.vteSigns} onChange={v => setOverrides(o => ({ ...o, vteSigns: v }))} />
      </Section>

      {(inputs.conditions.sickleCell?.present || inputs.sickle.genotype) && (
        <Section title="Sickle cell" flag={miss('sickle')}>
          <label className="flex items-center gap-2 text-sm"><span className="flex-1">Genotype</span>
            <select className="border rounded px-2 py-1" value={inputs.sickle.genotype?.value ?? ''} onChange={e => patch({ sickle: { genotype: e.target.value ? { value: e.target.value, source: 'clinician' } : null } })}>
              <option value="">Not recorded</option>{['SS', 'SC', 'Sβ0', 'Sβ+', 'AS'].map(g => <option key={g} value={g}>Hb{g}</option>)}
            </select></label>
          <NumUnit label="Steady-state Hb" analyte="hb" stored="g/dL" value={inputs.sickle.steadyStateHb} onChange={v => patch({ sickle: { steadyStateHb: v } })} />
          <label className="flex items-center gap-2 text-sm"><span className="flex-1">Last crisis — date</span><input type="date" className="border rounded px-2 py-1" value={inputs.sickle.recentCrisis?.date?.slice(0, 10) ?? ''} onChange={e => patch({ sickle: { recentCrisis: e.target.value ? { date: e.target.value } : null } })} /></label>
          {([['acuteChestHistory', 'Previous acute chest syndrome'], ['hydroxyurea', 'On hydroxyurea'], ['chronicTransfusion', 'Regular transfusions'], ['alloantibodies', 'Red-cell antibodies'], ['priorStroke', 'Previous stroke'], ['pulmonaryHypertension', 'Pulmonary hypertension'], ['nephropathy', 'Sickle nephropathy'], ['legUlcers', 'Leg ulcers'], ['avn', 'Avascular necrosis']] as const).map(([k, l]) => (
            <YesNo key={k} label={l} value={inputs.sickle[k]} onChange={v => patch({ sickle: { [k]: v } })} />
          ))}
        </Section>
      )}

      {inputs.conditions.hiv?.present && (
        <Section title="HIV" flag={miss('hiv') || miss('lab:cd4') || miss('lab:viralLoad')}>
          <YesNo label="On antiretroviral therapy" value={inputs.hiv.onArt} onChange={v => patch({ hiv: { onArt: v } })} />
          <label className="flex items-center gap-2 text-sm"><span className="flex-1">Regimen</span><input className="border rounded px-2 py-1 w-[55%]" value={inputs.hiv.regimen ?? ''} onChange={e => patch({ hiv: { regimen: e.target.value || null } })} /></label>
          <YesNo label="Adherence good" value={inputs.hiv.adherenceGood} onChange={v => patch({ hiv: { adherenceGood: v } })} />
          <YesNo label="Current opportunistic infection" value={inputs.hiv.opportunisticInfection} onChange={v => patch({ hiv: { opportunisticInfection: v } })} />
          <YesNo label="On cotrimoxazole prophylaxis" value={inputs.hiv.cotrimoxazole} onChange={v => patch({ hiv: { cotrimoxazole: v } })} />
          <p className="text-xs text-gray-500">CD4 and viral load are in Results. Add the ART medicines under Medicines so interactions are checked.</p>
        </Section>
      )}

      <Section title="Nutrition" flag={miss('nutrition')}>
        <Num label="Weight lost" unit="%" value={inputs.nutrition.weightLossPercent} onChange={v => patch({ nutrition: { weightLossPercent: v } })} />
        <Num label="…over" unit="months" value={inputs.nutrition.weightLossMonths} onChange={v => patch({ nutrition: { weightLossMonths: v } })} />
        <Num label="Eating (% of usual / needs)" unit="%" value={inputs.nutrition.intakePercent} onChange={v => patch({ nutrition: { intakePercent: v } })} />
        <Num label="Days of reduced intake" unit="days" value={inputs.nutrition.reducedIntakeDays} onChange={v => patch({ nutrition: { reducedIntakeDays: v } })} />
        <YesNo label="GI symptoms / malabsorption" value={inputs.nutrition.giSymptoms} onChange={v => patch({ nutrition: { giSymptoms: v } })} />
        <YesNo label="Reduced muscle mass" value={inputs.nutrition.reducedMuscle} onChange={v => patch({ nutrition: { reducedMuscle: v } })} />
        <YesNo label="Large or deep wound / pressure injury" value={inputs.nutrition.largeWound} onChange={v => patch({ nutrition: { largeWound: v } })} />
        {child ? (<>
          <Num label="MUAC" unit="cm" value={inputs.nutrition.muacCm} onChange={v => patch({ nutrition: { muacCm: v } })} />
          <YesNo label="Bilateral pitting oedema" value={inputs.nutrition.bilateralOedema} onChange={v => patch({ nutrition: { bilateralOedema: v } })} />
          <Num label="Weight-for-height z" value={inputs.nutrition.whz} onChange={v => patch({ nutrition: { whz: v } })} />
          <Num label="Height-for-age z" value={inputs.nutrition.haz} onChange={v => patch({ nutrition: { haz: v } })} />
          <Num label="BMI-for-age z (5 years and over)" value={inputs.nutrition.bmiForAgeZ} onChange={v => patch({ nutrition: { bmiForAgeZ: v } })} />
          <ScoredToolPicker tool={STRONG_KIDS_TOOL} answers={inputs.nutrition.strongKidsItems} legacyTotal={inputs.nutrition.strongKids} testId="fit-strongkids"
            onChange={(a, r) => patch({ nutrition: { strongKidsItems: a, strongKids: totalAfterPick(a, r, inputs.nutrition.strongKids) } })} />
        </>) : (<>
          <ScoredToolPicker tool={MUST_TOOL} answers={inputs.nutrition.mustItems} legacyTotal={inputs.nutrition.mustScore} testId="fit-must"
            intro="Leave it blank to let the app calculate MUST from the BMI and weight loss above."
            onChange={(a, r) => patch({ nutrition: { mustItems: a, mustScore: totalAfterPick(a, r, inputs.nutrition.mustScore) } })} />
          {older && <ScoredToolPicker tool={MNA_SF_TOOL} answers={inputs.nutrition.mnaSfItems} legacyTotal={inputs.nutrition.mnaSf} testId="fit-mnasf"
            onChange={(a, r) => patch({ nutrition: { mnaSfItems: a, mnaSf: totalAfterPick(a, r, inputs.nutrition.mnaSf) } })} />}
          {older && <Num label="Calf circumference" unit="cm" value={inputs.nutrition.calfCm} onChange={v => patch({ nutrition: { calfCm: v } })} />}
        </>)}
      </Section>

      <Section title={`ECG${inputs.ecg ? ' (on file)' : ''}`} flag={miss('ecg')}>
        <EcgCapture value={inputs.ecg} onChange={r => setOverrides(o => ({ ...o, ecg: r }))} ctx={ctx} online={online} />
      </Section>

      <Section title="Doppler and diabetic foot (optional)" defaultOpen={perfusion} flag={perfusion && !inputs.doppler}>
        {!showDoppler ? <button type="button" className="px-3 py-2 border rounded-lg text-sm" onClick={() => setShowDoppler(true)}>Add a Doppler</button> : (<>
          <DopplerCapture value={inputs.doppler} onChange={r => setOverrides(o => ({ ...o, doppler: r }))} ctx={ctx} online={online} />
          <Pick label="WIfI wound grade" value={String(inputs.foot.wound ?? '') as '' | '0' | '1' | '2' | '3'} options={{ '': 'Not graded', '0': '0 — no ulcer (rest pain)', '1': '1 — small shallow ulcer', '2': '2 — deeper ulcer / bone / limited gangrene', '3': '3 — extensive ulcer or gangrene' }} onChange={v => patch({ foot: { wound: v === '' ? null : (Number(v) as 0 | 1 | 2 | 3) } })} />
          <Pick label="Infection (IWGDF/IDSA)" value={String(inputs.foot.infection ?? '') as '' | '1' | '2' | '3' | '4'} options={{ '': 'Not graded', '1': '1 — uninfected', '2': '2 — mild', '3': '3 — moderate', '4': '4 — severe (SIRS)' }} onChange={v => patch({ foot: { infection: v === '' ? null : (Number(v) as 1 | 2 | 3 | 4) } })} />
        </>)}
      </Section>
    </div>
  );
}

// ── Assisted analysis ────────────────────────────────────────────────────

function AssistedPanel({ inputs, assessment, patient, online, includeHiv, setIncludeHiv, result, setResult, adoptNote }: {
  inputs: FitnessInputs; assessment: ReturnType<typeof assessFitness>; patient: import('../../../../types').Patient | null; online: boolean;
  includeHiv: boolean; setIncludeHiv: (v: boolean) => void; result: AssistedResult | null; setResult: (r: AssistedResult | null) => void; adoptNote: (t: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const { requestAssistedAnalysis } = await import('../assistedClient');
      setResult(await requestAssistedAnalysis(inputs, assessment, patient, { includeHiv }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Assisted analysis failed.'); } finally { setBusy(false); }
  };
  const AGREE = { agree: 'Agrees', partly: 'Partly agrees', disagree: 'Disagrees' } as const;
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-700">A critical second opinion on the rules-based assessment. It is sent without the name, hospital number, date of birth, phone or address (age band and sex only; dates as "days ago"), and the reply is shown here, apart from the assessment — it never changes the verdict.</p>
      {inputs.conditions.hiv?.present && (
        <label className="flex items-start gap-2 text-sm border rounded-lg p-2">
          <input type="checkbox" className="mt-1" checked={includeHiv} onChange={e => setIncludeHiv(e.target.checked)} />
          <span>Include HIV details in assisted analysis. On by default because ART interactions and CD4/viral load change the advice; switch off to send nothing about HIV (it is sensitive data under NDPA 2023).</span>
        </label>
      )}
      {!online ? (
        <p className="text-sm text-amber-800 flex items-center gap-2"><WifiOff className="w-4 h-4" /> Offline — Assisted analysis needs a connection. The rules-based assessment works offline.</p>
      ) : (
        <button type="button" className="px-4 py-2.5 rounded-lg bg-violet-700 text-white text-sm flex items-center gap-2 disabled:opacity-60" disabled={busy} onClick={run}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {busy ? 'Analysing…' : result ? 'Run again' : 'Run Assisted analysis'}
        </button>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      {result && (
        <div className="border border-violet-200 bg-violet-50/40 rounded-xl p-3 space-y-2 text-sm">
          <p className="text-xs uppercase tracking-wide text-violet-800">Assisted analysis — a draft to check, not the assessment</p>
          {result.overall && <p><b>{AGREE[result.overall.agree]}</b>{result.overall.verdict ? ` · suggests: ${result.overall.verdict.replace(/_/g, ' ')}` : ''}. {result.overall.reason}</p>}
          {result.domains.length > 0 && <ul className="space-y-1">{result.domains.map((d, i) => <li key={i}><b>{assessment.domains.find(x => x.id === d.id)?.title ?? d.id}</b> — {AGREE[d.agree]}: {d.comment}</li>)}</ul>}
          {result.missed.length > 0 && <><p className="font-medium">Possibly missed</p><ul className="list-disc pl-5">{result.missed.map((m, i) => <li key={i}>{m}</li>)}</ul></>}
          {result.optimisation.length > 0 && <><p className="font-medium">Optimisation</p><ul className="list-disc pl-5">{result.optimisation.map((m, i) => <li key={i}>{m}</li>)}</ul></>}
          {result.caveats.length > 0 && <p className="text-xs text-gray-600">Caveats: {result.caveats.join(' ')}</p>}
          {result.improvedNote && (
            <details><summary className="cursor-pointer font-medium">Suggested note</summary>
              <pre className="whitespace-pre-wrap text-xs mt-1">{result.improvedNote}</pre>
              <button type="button" className="mt-1 px-3 py-1.5 border rounded-lg text-sm" onClick={() => adoptNote(result.improvedNote)}>Use as the note (then edit)</button>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
