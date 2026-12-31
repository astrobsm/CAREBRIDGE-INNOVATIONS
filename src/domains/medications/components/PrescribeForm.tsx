/**
 * New prescription for one patient (the Medications tab). Category → drug
 * from the practice catalogue (built from the dosing data, src/data/dosing),
 * or "Search all drugs" (the BNF list through MedicationTypeahead). Picking
 * the drug and route fills Dose, How often, Duration and Instructions from
 * the patient's age and weight (medications/autofill.ts), with a line saying
 * how the dose was worked out; every field stays editable, a field the
 * prescriber typed in is never overwritten by a later suggestion, and "Use
 * suggested" re-applies it. A child without a recent weight gets no mg/kg
 * dose (record a weight first); newborns are never auto-dosed. Quantity
 * calculated and editable; several medicines per prescription. Live safety
 * checks (prescribe.prescribeSafety); major / contraindicated flags need a
 * typed reason. The kidney note from the patient's eGFR; a warning (not a
 * block) when the dose a day is above the maximum. Doctors only.
 *
 * Quick packs (Analgesics, Antibiotics, DVT prophylaxis): a panel of medicines
 * chosen from the patient's state (packs/quickPacks.ts, QuickPackPanel); the
 * ticked ones join the prescription as ordinary lines, so the dose suggestion
 * and every safety check above still apply to them.
 *
 * Content only: the host shows it in a Sheet.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import { AlertCircle, Plus, Save, Trash2, X, Zap } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { MedicationRoute, Patient } from '../../../types';
import MedicationTypeahead from '../../../components/pharmacy/MedicationTypeahead';
import { catalogueDrug, drugsInCategory, medicationCategories, type CatalogueDrug } from '../../../data/prescribingCatalogue';
import { ALL_PRESCRIBING_ROUTES, drugRecord, routeChoices, routeLabel, type CatalogueCategory, type DrugRecord, type PatientFacts } from '../../../data/dosing';
import { getGFRForPatient, type GFRResult } from '../../../services/gfrCalculationService';
import { getDrugDosingRecommendation } from '../../../services/renalDosingService';
import { canSign } from '../../clinical/clerking/lifecycle';
import { actorOf } from '../../clinical/services/clerkingService';
import { loadMedContext, type MedContext } from '../../mdt/service';
import type { SafetyFlag } from '../../mdt/records';
import type { RxLine } from '../lines';
import { draftProblems, draftQuantity, emptyDraft, MIN_REASON, missingReasons, needsOverride, prescribeSafety, reasonOk, type DraftLine, type Replaces } from '../prescribe';
import { lineRefOfMed } from '../withdrawal';
import { applySuggestion, lineDailyWarning, patientFacts, recordForLine, suggestionFor, touch, type AutoField } from '../autofill';
import { relatedReactionWarnings } from '../reactionAlerts';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import type { AdverseEvent } from '../../riskScores/records';
import { savePrescription } from '../service';
import { usePrescribingSafety } from '../safety/usePrescribingSafety';
import PrescribingSafetyGate from '../safety/components/PrescribingSafetyGate';
import { DrugSafetyChip } from '../safety/components/DrugSafetyBadges';
import { effectiveAnswers, isScreenFlag, mergeScreenFlags, screenFlags, type MedScreen } from '../safety/drugRules';
import { isResultFlag, mergeResultFlags, resultFlags } from '../safety/resultRules';
import { useResultFacts } from '../safety/useResultFacts';
import { abxFlags, isAbxFlag } from '../safety/antibioticRules';
import { comboFitFlags, gradeCombos, isComboFlag, type ComboLine } from '../safety/antibioticCombos';
import { useAbxFacts } from '../safety/useAbxFacts';
import { ComboDraftBadge, ResultDraftBadge } from '../safety/components/ResultRxWarnings';
import { AbxDraftBadge } from '../safety/components/AbxStewardship';
import { confirmNote } from '../safety/gate';
import { patientFacts as safetyFacts } from '../safety/safetyItems';
import QuickPackPanel, { type RowEdit } from './QuickPackPanel';
import { adviceNote, packDraft, PACK_TITLES, type PackKind, type PackRow } from '../packs/quickPacks';

export const ALL_DRUGS = 'all_bnf';
const SEARCH_ALL = '__search_all__';

interface Props {
  patient: Pick<Patient, 'id' | 'hospitalId' | 'registeredHospitalId' | 'allergies'>;
  active: RxLine[];
  initial?: DraftLine[];
  /** A dose change or a switch: the line it replaces (withdrawn when this saves). */
  replaces?: Replaces;
  note?: string;
  onDone: () => void;
  onCancel: () => void;
}

interface Choices { doses: string[]; routes: string[]; frequency: string[]; maxDaily?: string; renalAdjust?: boolean }

const SEV_STYLE: Record<SafetyFlag['severity'], string> = {
  contraindicated: 'bg-red-50 border-red-300 text-red-900',
  major: 'bg-orange-50 border-orange-300 text-orange-900',
  caution: 'bg-amber-50 border-amber-200 text-amber-900',
  info: 'bg-sky-50 border-sky-200 text-sky-900',
};
const SEV_LABEL: Record<SafetyFlag['severity'], string> = { contraindicated: 'Contraindicated', major: 'Major', caution: 'Caution', info: 'Note' };

// Every route can be picked (owner, 20 Dec 2026); the drug's preferred routes come first.
const ALL_ROUTE_VALUES: string[] = ALL_PRESCRIBING_ROUTES;
const choicesOf = (x: CatalogueDrug): Choices => ({ doses: x.doses, routes: x.routes, frequency: x.frequency, maxDaily: x.maxDaily, renalAdjust: x.renalAdjust });

/** The fields typed into a draft that arrived filled (a dose change, a plan link): kept from suggestions. */
const touchedFromValues = (d: DraftLine): DraftLine => ({
  ...d,
  touched: (['dosage', 'frequency', 'duration', 'instructions'] as AutoField[]).filter(f => !!(d[f as keyof DraftLine] as string | undefined)?.trim()),
});

interface LineProps {
  d: DraftLine; n: number; onChange: (d: DraftLine) => void; onRemove?: () => void;
  gfr: GFRResult | null; allergies: string[]; events: AdverseEvent[];
  /** The patient's age / weight / eGFR, once loaded (null while loading: no suggestion yet). */
  facts: PatientFacts | null;
  patientId: string;
  /** The prescribing safety screen for this line (badge; the reasons are in Safety checks). */
  safetyScreen?: MedScreen;
}

function LineEditor({ d, n, onChange, onRemove, gfr, allergies, events, facts, patientId, safetyScreen }: LineProps) {
  // The moment a drug is picked: a reaction or allergy to it, or to a related medicine.
  const related = useMemo(() => (d.name ? relatedReactionWarnings(d.name, { allergies, events }) : []), [d.name, allergies, events]);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [search, setSearch] = useState(d.category === ALL_DRUGS ? d.name : '');
  const catalogue = useMemo(() => (d.category && d.category !== ALL_DRUGS ? drugsInCategory(d.category) : []), [d.category]);
  const record = useMemo(() => recordForLine(d), [d]);
  useEffect(() => {
    const hit = catalogue.find(x => x.name === d.name);
    if (hit) setChoices(choicesOf(hit));
  }, [catalogue, d.name]);

  const line = useMemo(() => (facts ? suggestionFor(d, facts) : null), [d, facts]);
  const s = line?.suggestion;

  const withQuantity = (next: DraftLine) => ({ ...next, quantity: draftQuantity(next) });
  const set = (patch: Partial<DraftLine>) => onChange(withQuantity({ ...d, ...patch }));
  /** A field typed by the prescriber: kept from later suggestions. */
  const typed = (field: AutoField, patch: Partial<DraftLine>) => onChange(withQuantity(touch({ ...d, ...patch }, field)));

  /** Write the suggestion for this line (drug / route / category just changed), keeping typed fields. */
  const fill = (next: DraftLine, force = false) => {
    const sug = facts ? suggestionFor(next, facts) : null;
    onChange(sug ? applySuggestion(next, sug.suggestion, { force }) : withQuantity(next));
  };

  /**
   * The route for a newly picked drug: the prescriber's chosen route if the drug has it, else the route with
   * its own dosing for the chosen category (oral acetylcysteine under Antioxidants), else the preferred route.
   */
  const routeFor = (r: DrugRecord | undefined, fallback?: string): MedicationRoute => {
    if (r) return (d.touched?.includes('route') && r.routes.some(x => x.route === d.route) ? d.route
      : (r.routes.find(x => d.category && x.byCategory?.[d.category as CatalogueCategory]) ?? r.routes[0]).route);
    return (fallback as MedicationRoute) || d.route;
  };

  const pickCatalogue = (drug?: CatalogueDrug) => {
    if (!drug) { set({ name: '', genericName: '' }); setChoices(null); return; }
    setChoices(choicesOf(drug));
    const r = drugRecord(drug.name);
    const next: DraftLine = { ...d, name: drug.name, genericName: drug.genericName, route: routeFor(r, drug.routes[0]) };
    if (r) fill(next);
    else set({ ...next, dosage: d.touched?.includes('dosage') ? d.dosage : drug.doses[0] || '', frequency: d.touched?.includes('frequency') ? d.frequency : drug.frequency[0] || '' });
  };

  // The patient's facts arrive after the drug was picked: fill the empty line once.
  useEffect(() => {
    if (facts && record && !d.dosage && !d.frequency) fill(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facts]);

  const renal = useMemo(() => {
    const renalAdjust = record ? !!record.renal : choices?.renalAdjust;
    if (!gfr || !d.name || !renalAdjust || gfr.gfrCKDEPI >= 60) return null;
    try { return getDrugDosingRecommendation((d.genericName || d.name).toLowerCase().replace(/\s+/g, '_'), gfr.gfrCKDEPI); } catch { return null; }
  }, [gfr, d.name, d.genericName, choices?.renalAdjust, record]);
  const listId = (k: string) => `rx-${d.id}-${k}`;
  const routes = routeChoices(record, ALL_ROUTE_VALUES);
  const preferred = record ? routes.preferred as string[] : [...new Set(choices?.routes ?? [])];
  const otherRoutes = ALL_ROUTE_VALUES.filter(r => !preferred.includes(r));
  const differsFromSuggestion = !!s && s.status === 'ok' && (
    (s.dose && s.dose !== d.dosage) || (s.frequency && s.frequency !== d.frequency) || (s.duration && s.duration !== d.duration) || (s.instructions && s.instructions !== (d.instructions || '')));
  const daily = facts ? lineDailyWarning(d, facts) : null;
  const notes = (s?.notes ?? []).filter(x => !(renal && x.startsWith('Kidneys')));
  const routeMissing = record && !record.routes.some(x => x.route === d.route);

  return (
    <div className="rounded-xl border border-gray-200 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-gray-900 flex flex-wrap items-center gap-2">Medicine {n + 1}{d.name ? `: ${d.name}` : ''} <DrugSafetyChip screen={safetyScreen} /></p>
        {onRemove && <button type="button" onClick={onRemove} className="p-1.5 text-gray-400 hover:text-red-600" aria-label="Remove this medicine"><Trash2 size={16} /></button>}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="label text-xs" htmlFor={listId('cat')}>Category</label>
          <select id={listId('cat')} value={d.category} onChange={e => { setChoices(null); setSearch(''); onChange({ ...d, category: e.target.value, name: '', genericName: '' }); }} className="input text-sm">
            <option value="">Choose a category…</option>
            <option value={ALL_DRUGS}>All drugs in the database (search)</option>
            {medicationCategories.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('drug')}>Drug</label>
          {d.category === ALL_DRUGS ? (
            <MedicationTypeahead
              value={search}
              onChange={(med, custom) => {
                if (med) {
                  setSearch(med.name);
                  const r = drugRecord(med.name, med.genericName);
                  setChoices(r ? choicesOf(catalogueDrug(r)) : { doses: med.doses, routes: med.routes, frequency: med.frequency, maxDaily: med.maxDaily, renalAdjust: med.renalAdjust });
                  const next: DraftLine = { ...d, name: med.name, genericName: med.genericName, route: routeFor(r, med.routes[0]) };
                  if (r) fill(next);
                  else set({ ...next, dosage: d.touched?.includes('dosage') ? d.dosage : med.doses[0] || '', frequency: d.touched?.includes('frequency') ? d.frequency : med.frequency[0] || '' });
                } else if (custom) { setSearch(custom); setChoices(null); set({ name: custom, genericName: '' }); }
                else { setSearch(''); setChoices(null); set({ name: '', genericName: '' }); }
              }}
              placeholder="Type a drug name…"
              showCategoryFilter={false}
            />
          ) : (
            <select id={listId('drug')} value={catalogue.some(x => x.name === d.name) ? d.name : ''} disabled={!d.category}
              onChange={e => {
                if (e.target.value === SEARCH_ALL) { setChoices(null); setSearch(''); onChange({ ...d, category: ALL_DRUGS, name: '', genericName: '' }); return; }
                pickCatalogue(catalogue.find(x => x.name === e.target.value));
              }} className="input text-sm">
              <option value="">{d.category ? 'Choose the drug…' : 'Choose a category first'}</option>
              {catalogue.map(x => <option key={x.name} value={x.name}>{x.name}{x.genericName && x.genericName !== x.name ? ` (${x.genericName})` : ''}</option>)}
              {d.category && <option value={SEARCH_ALL}>Search all drugs…</option>}
            </select>
          )}
          {!d.category && d.name && <p className="text-xs text-gray-600 mt-1">{d.name}</p>}
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('dose')}>Dose</label>
          <input id={listId('dose')} list={listId('doses')} value={d.dosage} onChange={e => typed('dosage', { dosage: e.target.value })} className="input text-sm" placeholder="e.g. 500mg" />
          <datalist id={listId('doses')}>{(choices?.doses ?? []).map(x => <option key={x} value={x} />)}</datalist>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('route')}>Route</label>
          <select id={listId('route')} value={d.route} onChange={e => fill(touch({ ...d, route: e.target.value as MedicationRoute }, 'route'))} className="input text-sm">
            {preferred.length > 0 ? (
              <>
                <optgroup label="Preferred">{preferred.map(r => <option key={r} value={r}>{routeLabel(r)}</option>)}</optgroup>
                <optgroup label="Other routes">{otherRoutes.map(r => <option key={r} value={r}>{routeLabel(r)}</option>)}</optgroup>
              </>
            ) : ALL_ROUTE_VALUES.map(r => <option key={r} value={r}>{routeLabel(r)}</option>)}
            {!preferred.includes(d.route) && !otherRoutes.includes(d.route) && <option value={d.route}>{routeLabel(d.route)}</option>}
          </select>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('freq')}>How often</label>
          <input id={listId('freq')} list={listId('freqs')} value={d.frequency} onChange={e => typed('frequency', { frequency: e.target.value })} className="input text-sm" placeholder="e.g. 8 hourly" />
          <datalist id={listId('freqs')}>{(choices?.frequency ?? ['Once daily', '12 hourly', '8 hourly', '6 hourly', 'At night', 'When needed', 'Stat']).map(x => <option key={x} value={x} />)}</datalist>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('dur')}>Duration</label>
          <input id={listId('dur')} list={listId('durs')} value={d.duration} onChange={e => typed('duration', { duration: e.target.value })} className="input text-sm" placeholder="e.g. 5 days" />
          <datalist id={listId('durs')}>{['1 day', '3 days', '5 days', '7 days', '10 days', '14 days', '1 month', 'Stat'].map(x => <option key={x} value={x} />)}</datalist>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('qty')}>Quantity{!d.quantityEdited && d.frequency && d.duration ? ' (calculated)' : ''}</label>
          <input id={listId('qty')} type="number" min={0} value={d.quantity || ''} onChange={e => onChange({ ...d, quantity: Number(e.target.value) || 0, quantityEdited: true })} className="input text-sm" />
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('ins')}>Instructions</label>
          <input id={listId('ins')} value={d.instructions || ''} onChange={e => typed('instructions', { instructions: e.target.value })} className="input text-sm" placeholder="e.g. after food" />
        </div>
      </div>

      {/* How the suggestion was worked out (or why there is none). */}
      {d.name && !facts && record && <p className="text-xs text-gray-500">Loading the patient's age and weight for the dose suggestion…</p>}
      {routeMissing && <p className="text-xs text-gray-600">No dosing in this list for {d.name} by the {routeLabel(d.route).toLowerCase()} route: enter the dose yourself.</p>}
      {s && (
        <div className={`text-xs rounded-lg px-3 py-2 border ${s.status === 'ok' ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`} aria-live="polite">
          <p>
            {s.basis}
            {s.status === 'needs_weight' && <> <Link to={`/patients/${patientId}/vitals`} className="underline font-medium">Record vitals</Link></>}
            {differsFromSuggestion && <> · <button type="button" className="underline font-medium" onClick={() => fill(d, true)}>Use suggested</button></>}
          </p>
          {s.maxDailyText && <p className="mt-0.5">{s.maxDailyText}</p>}
          {notes.map(x => <p key={x} className="mt-0.5">{x}</p>)}
        </div>
      )}
      {daily && <p className="text-sm rounded-lg px-3 py-2 border bg-orange-50 border-orange-300 text-orange-900">⚠ {daily} Check the dose (you can still prescribe it).</p>}
      {related.map(w => (
        <p key={w.key} className={`text-sm rounded-lg px-3 py-2 border ${w.source === 'reported' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-red-50 border-red-200 text-red-800'}`}>⚠ {w.text}</p>
      ))}
      {!s && choices?.maxDaily && <p className="text-xs text-gray-600">Maximum daily: {choices.maxDaily}</p>}
      {renal && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800">
          <p className="font-semibold">Kidney dosing (eGFR {gfr!.gfrCKDEPI.toFixed(0)}): {renal.recommendedDose}</p>
          {renal.warnings?.length > 0 && <p>{renal.warnings.join('; ')}</p>}
          {record?.renal && <p>{record.renal}</p>}
        </div>
      )}
    </div>
  );
}

export default function PrescribeForm({ patient, active, initial, replaces, note, onDone, onCancel }: Props) {
  const { user } = useAuth();
  const doctor = canSign(user ? actorOf(user) : null);
  const [drafts, setDrafts] = useState<DraftLine[]>(() => (initial?.length ? initial.map(touchedFromValues) : [emptyDraft(uuidv4())]));
  const [notes, setNotes] = useState(note ?? '');
  // The line being replaced is not "current" for the duplicate / interaction checks.
  const current = useMemo(() => (replaces?.prescriptionId && replaces.lineRef
    ? active.filter(l => !(l.prescription.id === replaces.prescriptionId && lineRefOfMed(l.med) === replaces.lineRef))
    : active), [active, replaces?.prescriptionId, replaces?.lineRef]);
  // The typed reason for each warning prescribed through (flag id → reason).
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const events = useLiveQuery(() => db.adverseEvents.where('patientId').equals(patient.id).toArray(), [patient.id]) ?? [];
  const allergies = useMemo(() => patient.allergies ?? [], [patient.allergies]);
  const [ctx, setCtx] = useState<MedContext | null>(null);
  const [gfr, setGfr] = useState<GFRResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [pack, setPack] = useState<PackKind | null>(null);
  const admissions = useLiveQuery(() => db.admissions.where('patientId').equals(patient.id).toArray(), [patient.id]);

  useEffect(() => {
    let live = true;
    loadMedContext(patient.id).then(c => { if (live) setCtx(c); }).catch(() => undefined);
    getGFRForPatient(patient.id).then(g => { if (live) setGfr(g); }).catch(() => undefined);
    return () => { live = false; };
  }, [patient.id]);

  // Age, weight and eGFR for the dose suggestions (the eGFR service fills in when the basis has none).
  const facts = useMemo<PatientFacts | null>(() => {
    if (!ctx) return null;
    const f = patientFacts(ctx.basis);
    return f.egfr == null && gfr ? { ...f, egfr: gfr.gfrCKDEPI } : f;
  }, [ctx, gfr]);

  // The prescribing safety check (G6PD, sulphonamide allergy, peptic ulcer…): answered and confirmed
  // before anything is prescribed; its findings join the safety checks below (one step, one set of reasons).
  const safety = usePrescribingSafety(patient.id, drafts.map(d => ({ key: `new:${d.id}`, name: d.name, route: d.route })));
  const screenByLine = useMemo(() => new Map(safety.result.meds.map(m => [m.key, m])), [safety.result]);
  // Each new medicine against the latest results (kidney, potassium, clotting, liver, glucose): dated warnings, a reason to prescribe through.
  const resultFactsNow = useResultFacts(patient.id);
  // Antibiotic stewardship: a new antibiotic against the latest culture (owner 30 Dec 2026).
  const abxFactsNow = useAbxFacts(patient.id);
  // Antimicrobial combinations (owner 30 Dec 2026, DRAFT): the interaction checks graded, protocol pairs as notes, and the regimen against the infection.
  const comboLines = useMemo<ComboLine[]>(() => [
    ...current.map(l => ({ lineId: `cur:${l.key}`, name: l.med.name || l.med.genericName || '', route: l.med.route, indication: l.med.abxIndication })),
    ...drafts.filter(d => d.name.trim()).map(d => ({ lineId: `new:${d.id}`, name: d.name, route: d.route })),
  ], [current, drafts]);
  const flags = useMemo(
    () => mergeResultFlags(
      mergeScreenFlags(ctx ? gradeCombos(prescribeSafety(drafts, current, ctx.basis), comboLines, abxFactsNow) : [], screenFlags(safety.result)),
      [
        ...comboFitFlags(comboLines, abxFactsNow).filter(f => f.lineIds.some(id => id.startsWith('new:'))),
        ...(resultFactsNow ? resultFlags(drafts.map(d => ({ lineId: `new:${d.id}`, name: d.name, route: d.route })), resultFactsNow) : []),
        ...(abxFactsNow ? abxFlags(drafts.map(d => ({ lineId: `new:${d.id}`, name: d.name, route: d.route, frequency: d.frequency, instructions: d.instructions, duration: d.duration, startedAt: new Date(abxFactsNow.now) })), abxFactsNow) : []),
      ],
    ),
    [drafts, current, ctx, safety.result, resultFactsNow, abxFactsNow, comboLines],
  );
  // Quick packs: the safety check's answers (saved, or pre-filled from the record), the active admission's
  // diagnosis and Caprini score.
  const packAnswers = useMemo(() => effectiveAnswers(safety.patient?.prescribingSafety, safety.patient, safetyFacts(safety.patient)), [safety.patient]);
  const admission = useMemo(() => (admissions ?? []).filter(a => a.status === 'active')
    .sort((a, b) => new Date(b.admissionDate).getTime() - new Date(a.admissionDate).getTime())[0], [admissions]);
  const diagnosis = [admission?.admissionDiagnosis, ...(admission?.provisionalDiagnosis ?? []), admission?.indicationForAdmission].filter(Boolean).join('; ');
  const capriniRaw = admission?.riskAssessments?.dvtCaprini?.score;
  const caprini = capriniRaw != null && Number.isFinite(Number(capriniRaw)) ? Number(capriniRaw) : null;

  /** The ticked pack rows onto the prescription: medicines as lines (an empty first line is replaced), advice into the notes. */
  const addFromPack = (picked: Array<{ row: PackRow; edit: RowEdit }>) => {
    const lines = picked.filter(p => p.row.kind === 'drug').map(p => packDraft(p.row, uuidv4(), p.edit));
    const advice = picked.filter(p => p.row.kind === 'advice').map(p => adviceNote(p.row));
    if (lines.length) setDrafts(ds => [...ds.filter(d => d.name.trim()), ...lines]);
    if (advice.length) setNotes(n => [n.trim(), ...advice].filter(Boolean).join('; '));
    toast.success(`Added to the prescription: ${[...lines.map(l => l.name), ...advice].join(', ')}`);
    setPack(null);
  };

  const missing = missingReasons(flags, reasons);
  const unackedCautions = flags.filter(f => isScreenFlag(f) && f.severity === 'caution' && !safety.acknowledged.has(f.id));
  const problems = [
    ...safety.checkProblems,
    ...draftProblems(drafts),
    ...(missing.length ? [`Type the reason for each warning you prescribe through (at least ${MIN_REASON} characters)`] : []),
    ...(unackedCautions.length ? ['Tick each prescribing safety caution to acknowledge it'] : []),
  ];

  const save = async () => {
    if (!user || !doctor) return;
    if (problems.length) { toast.error(problems[0]); return; }
    setBusy(true);
    try {
      await savePrescription({
        drafts, patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId || user.hospitalId || '',
        flags, reasons, replaces,
        notes: [notes.trim(), confirmNote(safety.alerts.filter(a => !a.uncertain).map(a => a.text))].filter(Boolean).join('\n'),
      }, user);
      toast.success('Prescribed: it is with the pharmacy for dispensing');
      onDone();
    } catch (e) {
      console.error('Error prescribing:', e);
      toast.error(e instanceof Error ? e.message : 'The prescription could not be saved');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-4 sm:px-6 py-4 border-b border-gray-200 flex items-center justify-between flex-shrink-0">
        <h2 className="text-lg font-bold text-gray-900">{replaces ? `${replaces.kind === 'switch' ? 'Change medicine' : 'Change dose'}: ${replaces.name}` : 'New prescription'}</h2>
        <button type="button" onClick={onCancel} className="p-2 hover:bg-gray-100 rounded-lg" aria-label="Close"><X size={20} /></button>
      </div>
      <div className="px-4 sm:px-6 py-4 space-y-4 overflow-y-auto flex-1">
        {!doctor && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Only a doctor can prescribe.</p>}
        {replaces && (
          <p className="text-sm text-sky-900 bg-sky-50 rounded-lg px-3 py-2" data-testid="rx-replaces-banner">
            {replaces.prescriptionId
              ? `${replaces.text} will be stopped when you save this ${replaces.kind === 'switch' ? 'new medicine' : 'new dose'}. Cancel and nothing changes.`
              : `${replaces.text} was withdrawn (dose changed). Enter the new dose below.`}
          </p>
        )}
        <PrescribingSafetyGate safety={safety} autoOpen={doctor} showFindings={false} />
        {ctx && ctx.basis.allergies.length > 0 && <p className="text-sm text-red-800"><AlertCircle size={14} className="inline mr-1" />Allergies: {ctx.basis.allergies.join(', ')}</p>}
        {gfr && (
          <p className={`text-sm rounded-lg px-3 py-2 border ${gfr.gfrCKDEPI < 30 ? 'bg-red-50 border-red-200 text-red-800' : gfr.gfrCKDEPI < 60 ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-green-50 border-green-200 text-green-800'}`}>
            Kidney function: eGFR {Math.round(gfr.gfrCKDEPI)} mL/min/1.73m² — {gfr.stageDescription}{gfr.gfrCKDEPI < 60 ? '. Doses may need adjusting.' : ''}
          </p>
        )}

        <div className="space-y-2" aria-label="Quick packs">
          <p className="text-sm font-semibold text-gray-900 flex items-center gap-1"><Zap size={14} /> Quick packs</p>
          <div className="flex flex-wrap gap-2">
            {(['analgesics', 'antibiotics', 'vte'] as PackKind[]).map(k => (
              <button key={k} type="button" onClick={() => setPack(p => (p === k ? null : k))} aria-expanded={pack === k}
                className={`btn text-sm ${pack === k ? 'btn-primary' : 'btn-secondary'}`}>{PACK_TITLES[k]}</button>
            ))}
          </div>
          {pack && (
            <QuickPackPanel key={pack} kind={pack} ageYears={facts?.ageYears ?? safety.facts.ageYears} weightKg={facts?.weightKg} egfr={facts?.egfr ?? gfr?.gfrCKDEPI}
              answers={packAnswers} diagnosis={diagnosis} caprini={caprini} hasAdmission={!!admission} onAdd={addFromPack} onClose={() => setPack(null)} />
          )}
        </div>

        {drafts.map((d, n) => (
          <LineEditor key={d.id} d={d} n={n} gfr={gfr} allergies={allergies} events={events} facts={facts} patientId={patient.id} safetyScreen={screenByLine.get(`new:${d.id}`)}
            onChange={x => setDrafts(ds => ds.map(y => (y.id === d.id ? x : y)))}
            onRemove={drafts.length > 1 ? () => setDrafts(ds => ds.filter(y => y.id !== d.id)) : undefined} />
        ))}
        <button type="button" onClick={() => setDrafts(ds => [...ds, emptyDraft(uuidv4(), ds[ds.length - 1]?.category === ALL_DRUGS ? ALL_DRUGS : '')])} className="btn btn-secondary text-sm">
          <Plus size={16} /> Add another medicine
        </button>

        {flags.length > 0 && (
          <section className="space-y-2" aria-label="Safety checks">
            <p className="text-sm font-semibold text-gray-900">Safety checks</p>
            {flags.map(f => (
              <div key={f.id} className={`rounded-lg border p-2 text-sm ${SEV_STYLE[(isResultFlag(f) || f.abxCombo) && f.severity === 'major' ? 'contraindicated' : f.severity]}`} data-testid={isComboFlag(f) ? 'rx-form-combo-flag' : isResultFlag(f) ? 'rx-form-result-flag' : undefined}>
                <p><span className="font-semibold">{isComboFlag(f) ? 'Antibiotic combination' : isAbxFlag(f) ? (f.severity === 'info' ? 'Antibiotic note' : 'Antibiotic warning') : isResultFlag(f) ? (f.severity === 'info' ? 'Results' : 'Result warning') : SEV_LABEL[f.severity]}{isComboFlag(f) ? <ComboDraftBadge /> : isResultFlag(f) && f.severity !== 'info' && (isAbxFlag(f) ? <AbxDraftBadge /> : <ResultDraftBadge />)}:</span> {f.message}</p>
                {f.action && <p className="text-xs mt-0.5">{f.action}</p>}
                {needsOverride(f) && (
                  <div className="mt-1">
                    <label className="text-xs font-medium" htmlFor={`why-${f.id}`}>Not refused: to prescribe anyway, type your reason (kept with the prescription and your name) *</label>
                    <input id={`why-${f.id}`} value={reasons[f.id] ?? ''} onChange={e => setReasons(r => ({ ...r, [f.id]: e.target.value }))}
                      className={`input text-sm mt-1 ${reasons[f.id] && !reasonOk(reasons[f.id]) ? 'border-red-400' : ''}`} placeholder={`At least ${MIN_REASON} characters`} />
                  </div>
                )}
                {isScreenFlag(f) && f.severity === 'caution' && (
                  <label className="mt-1 flex items-center gap-2 text-xs font-medium">
                    <input type="checkbox" className="h-4 w-4" checked={safety.acknowledged.has(f.id)} onChange={() => safety.toggleAck(f.id)} />
                    I have read this caution
                  </label>
                )}
              </div>
            ))}
          </section>
        )}
        {!ctx && <p className="text-xs text-gray-500">Loading allergies, kidney function and current medicines for the safety checks…</p>}

        <div>
          <label className="label" htmlFor="rx-notes">Notes (optional)</label>
          <input id="rx-notes" value={notes} onChange={e => setNotes(e.target.value)} className="input" placeholder="For the pharmacy or the nurses" />
        </div>
      </div>
      <div className="px-4 sm:px-6 py-4 border-t border-gray-200 flex items-center justify-between gap-3 flex-shrink-0">
        <p className="text-xs text-gray-500 truncate">{problems[0] || `${drafts.length} medicine${drafts.length === 1 ? '' : 's'}`}</p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
          <button type="button" onClick={save} disabled={busy || !doctor || problems.length > 0} className="btn btn-primary"><Save size={18} /> Prescribe</button>
        </div>
      </div>
    </div>
  );
}
