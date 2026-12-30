/**
 * The patient's Medications tab: doses due and overdue now (admitted
 * patients), today's doses, the current medicines (change dose or medicine,
 * stop, course completed, resume for doctors; withhold for doctors and nurses), a new prescription, side effects and reactions, and
 * the withdrawn and completed history. A patient who is not admitted sees the
 * current medicines and "Record a dose given here", without overdue reminders.
 * The Consumables section (requests to the in-hospital pharmacy) and the
 * Purchase list (medicines and consumables for an outside pharmacy, PDF or
 * share) sit with the current medicines.
 *
 * The logic is in the pure modules beside this folder (lines, chart, doses,
 * withdrawal, prescribe, reactionScreen); writes go through ../service.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import { Pill, Plus, Clock, CheckCircle2, XCircle, AlertTriangle, PauseCircle, ShoppingCart } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { Sheet } from '../../../components/motion';
import type { Admission, MedicationRoute, Patient, Prescription } from '../../../types';
import type { ScheduledMedication } from '../../medication-chart/types';
import { ageInYears } from '../../../utils/safeDate';
import { categoryLabel, categoryOfDrug } from '../../../data/prescribingCatalogue';
import { canSign } from '../../clinical/clerking/lifecycle';
import { actorOf } from '../../clinical/services/clerkingService';
import { confirmedReactions } from '../../riskScores/adverseEvents';
import AdverseEventsPanel from '../../riskScores/components/AdverseEventsPanel';
import { patientLines, lineText, normName, type RxLine } from '../lines';
import { pickDayChart, rowLiveAt } from '../chart';
import { chartDoses, rowDoses, slotToGive, type DoseSlot, type SlotStatus } from '../doses';
import { WITHHOLD_REASONS, completedText, heldBadge, heldText, isHeld, lineRefOfMed, withdrawnText } from '../withdrawal';
import { draftFromLine, emptyDraft, overrideText, type DraftLine, type Replaces } from '../prescribe';
import { relatedReactionWarnings } from '../reactionAlerts';
import { completeMedication, continueDespiteResult, resumeMedication, syncDayChart, withdrawMedication, withholdMedications } from '../service';
import type { SafetyFlag } from '../../mdt/records';
import { resultFlags } from '../safety/resultRules';
import { useResultFacts } from '../safety/useResultFacts';
import ResultRxWarnings, { openResultFlags } from '../safety/components/ResultRxWarnings';
import { canAdminister } from '../administer';
import { copyCaregiverDosesForPatient } from '../../home-care/family/caregiverDoseSync';
import { isCaregiverDose } from '../../home-care/family/caregiverDoses';
import AdministerDoseForm, { type PrescribeRequest } from './AdministerDoseForm';
import PrescribeForm from './PrescribeForm';
import PrescribingAlertsStrip from '../safety/components/PrescribingAlertsStrip';
import PrescribingSafetySheet from '../safety/components/PrescribingSafetySheet';
import { shoppingItems } from '../shoppingList';
import type { ShoppingPdfInput } from '../shoppingListPdf';
import { isBuyingOutside } from '../sourcing';
import PurchaseListSheet from './PurchaseListSheet';
import ConsumablesSection from '../../consumables/components/ConsumablesSection';
import { purchaseConsumables } from '../../consumables/purchaseList';
import { patientFullName } from '../../../utils/patientName';

interface Props {
  patient: Patient;
  prescriptions: Prescription[];
  admissions: Admission[];
}

type Mode =
  | { kind: 'administer'; chartId: string; row: ScheduledMedication; time?: string }
  | { kind: 'prescribe'; initial?: DraftLine[]; replaces?: Replaces; note?: string }
  | { kind: 'change'; line: RxLine }
  | null;

const STOP_REASONS = ['Side effect or reaction', 'No longer needed', 'Course changed', 'Wrong prescription', 'Patient declined'];

const SLOT_STYLE: Record<SlotStatus, string> = {
  given: 'bg-green-100 text-green-800 border-green-200',
  not_given: 'bg-gray-100 text-gray-700 border-gray-300',
  due: 'bg-amber-100 text-amber-900 border-amber-300 font-semibold',
  overdue: 'bg-red-100 text-red-800 border-red-300 font-semibold',
  upcoming: 'bg-white text-gray-700 border-gray-200',
  held: 'bg-purple-50 text-purple-800 border-purple-200',
};
const SLOT_LABEL: Record<SlotStatus, string> = { given: 'Given', not_given: 'Not given', due: 'Due', overdue: 'Overdue', upcoming: 'Upcoming', held: 'On hold' };
const SLOT_ICON = (s: SlotStatus) => (s === 'given' ? <CheckCircle2 size={12} /> : s === 'not_given' ? <XCircle size={12} /> : s === 'overdue' ? <AlertTriangle size={12} /> : s === 'held' ? <PauseCircle size={12} /> : <Clock size={12} />);

const fmt = (d: Date) => format(d, 'd MMM yyyy');

type ChangeChoice = 'dose' | 'switch' | 'stop' | 'complete';
const CHANGE_CHOICES: { id: ChangeChoice; label: string; hint: string }[] = [
  { id: 'dose', label: 'Change the dose', hint: 'Type the new dose, how often and for how long' },
  { id: 'switch', label: 'Change to another medicine', hint: 'Prescribe a different medicine in its place' },
  { id: 'stop', label: 'Stop', hint: 'Withdraw it now, with a reason' },
  { id: 'complete', label: 'Mark course completed', hint: 'The course is finished: no more doses' },
];

/**
 * One medicine's Change panel (doctors): a new dose (typed freely), another
 * medicine, stop (withdraw), or course completed. A new dose / medicine opens
 * the prescribe sheet with its safety checks; the old line is withdrawn only
 * when that saves.
 */
function ChangeForm({ line, onPrescribe, onDone, onCancel }: {
  line: RxLine; onPrescribe: (initial: DraftLine[], replaces: Replaces) => void; onDone: () => void; onCancel: () => void;
}) {
  const { user } = useAuth();
  const [choice, setChoice] = useState<ChangeChoice | null>(null);
  const [dosage, setDosage] = useState(line.med.dosage || '');
  const [frequency, setFrequency] = useState(line.med.frequency || '');
  const [duration, setDuration] = useState(line.med.duration || '');
  const [newName, setNewName] = useState('');
  const [pick, setPick] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const lineRef = lineRefOfMed(line.med);
  const replaces = (kind: 'dose' | 'switch'): Replaces => ({ name: line.med.name, text: lineText(line.med), kind, prescriptionId: line.prescription.id, lineRef });
  const reason = [pick, text.trim()].filter(Boolean).join(': ');
  const doseChanged = dosage.trim() !== (line.med.dosage || '').trim() || frequency.trim() !== (line.med.frequency || '').trim() || duration.trim() !== (line.med.duration || '').trim();

  const run = async (what: 'stop' | 'complete') => {
    if (!user) return;
    if (what === 'stop' && !reason) return;
    setBusy(true);
    try {
      if (what === 'stop') { await withdrawMedication(line.prescription.id, lineRef, reason, user); toast.success(`${line.med.name} stopped`); }
      else { await completeMedication(line.prescription.id, lineRef, text, user); toast.success(`${line.med.name}: course marked completed`); }
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The medicine could not be changed');
    } finally { setBusy(false); }
  };

  return (
    <div className="p-4 sm:p-6 space-y-4" data-testid="mt-change-form">
      <h2 className="text-lg font-bold text-gray-900">Change or stop: {line.med.name}</h2>
      <p className="text-sm text-gray-700">{lineText(line.med)}{line.med.duration ? ` for ${line.med.duration}` : ''}</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="What to do">
        {CHANGE_CHOICES.map(c => (
          <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} data-testid={`mt-change-${c.id}`}
            onClick={() => { setChoice(c.id); setPick(''); setText(''); }}
            className={`text-left rounded-lg border px-3 py-2 ${choice === c.id ? (c.id === 'stop' ? 'border-red-500 bg-red-50' : 'border-sky-600 bg-sky-50') : 'border-gray-200 hover:bg-gray-50'}`}>
            <span className={`block text-sm font-medium ${c.id === 'stop' ? 'text-red-800' : 'text-gray-900'}`}>{c.label}</span>
            <span className="block text-xs text-gray-600">{c.hint}</span>
          </button>
        ))}
      </div>

      {choice === 'dose' && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="label">New dose</span>
              <input value={dosage} onChange={e => setDosage(e.target.value)} className="input" placeholder="e.g. 750 mg" data-testid="mt-change-dosage" /></label>
            <label className="block"><span className="label">How often</span>
              <input value={frequency} onChange={e => setFrequency(e.target.value)} className="input" placeholder="e.g. 12 hourly" data-testid="mt-change-frequency" /></label>
            <label className="block"><span className="label">For how long</span>
              <input value={duration} onChange={e => setDuration(e.target.value)} className="input" placeholder="e.g. 5 days" data-testid="mt-change-duration" /></label>
          </div>
          <p className="text-xs text-gray-600">Type anything. The prescription opens next with the safety checks; the current dose stops only when you save it.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" disabled={!dosage.trim() || !doseChanged} data-testid="mt-change-continue"
              onClick={() => onPrescribe([{ ...draftFromLine(line, uuidv4()), dosage: dosage.trim(), frequency: frequency.trim(), duration: duration.trim() }], replaces('dose'))}
              className="btn btn-primary">{doseChanged ? 'Continue' : 'Type the new dose first'}</button>
          </div>
        </div>
      )}

      {choice === 'switch' && (
        <div className="space-y-3">
          <label className="block"><span className="label">New medicine (optional: you can also pick it on the next screen)</span>
            <input value={newName} onChange={e => setNewName(e.target.value)} className="input" placeholder="e.g. Ceftriaxone" data-testid="mt-change-newname" /></label>
          <p className="text-xs text-gray-600">{line.med.name} stops only when you save the new prescription.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" data-testid="mt-change-continue"
              onClick={() => onPrescribe([{ ...emptyDraft(uuidv4(), newName.trim() ? (categoryOfDrug(newName.trim()) ?? '') : ''), name: newName.trim(), route: line.med.route }], replaces('switch'))}
              className="btn btn-primary">Continue</button>
          </div>
        </div>
      )}

      {choice === 'stop' && (
        <div className="space-y-3">
          <p className="label">Reason *</p>
          <div className="flex flex-wrap gap-2">
            {STOP_REASONS.map(r => (
              <button key={r} type="button" onClick={() => setPick(r)} className={`px-3 py-1.5 rounded-full border text-sm ${pick === r ? 'border-sky-600 bg-sky-50 text-sky-800' : 'border-gray-200'}`}>{r}</button>
            ))}
          </div>
          <input value={text} onChange={e => setText(e.target.value)} className="input" placeholder="Details (optional, or the reason if none above fits)" data-testid="mt-change-reason" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" onClick={() => void run('stop')} disabled={busy || !reason} className="btn btn-danger" data-testid="mt-change-confirm">Stop {line.med.name}</button>
          </div>
        </div>
      )}

      {choice === 'complete' && (
        <div className="space-y-3">
          <input value={text} onChange={e => setText(e.target.value)} className="input" placeholder="Note (optional), e.g. infection settled" data-testid="mt-change-note" />
          <p className="text-xs text-gray-600">It moves to "Withdrawn and completed" and no more doses are due.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" onClick={() => void run('complete')} disabled={busy} className="btn btn-primary" data-testid="mt-change-confirm">Mark course completed</button>
          </div>
        </div>
      )}

      {!choice && <div className="flex justify-end"><button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button></div>}
    </div>
  );
}

export default function MedicationsTab({ patient, prescriptions, admissions }: Props) {
  const { user } = useAuth();
  const doctor = canSign(user ? actorOf(user) : null);
  const [now, setNow] = useState(() => new Date());
  const [mode, setMode] = useState<Mode>(null);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  const admission = admissions.find(a => a.status === 'active');
  const charts = useLiveQuery(() => db.medicationCharts.where('patientId').equals(patient.id).toArray(), [patient.id]);
  const users = useLiveQuery(() => db.users.toArray(), []);
  const events = useLiveQuery(() => db.adverseEvents.where('patientId').equals(patient.id).toArray(), [patient.id]);
  const reactions = useMemo(() => confirmedReactions(events ?? []), [events]);
  const nameOf = (id: string) => { const u = (users ?? []).find(x => x.id === id); return u ? `${u.firstName} ${u.lastName}`.trim() : ''; };
  const ageYears = ageInYears(patient.dateOfBirth);

  const lines = useMemo(() => patientLines(prescriptions, now), [prescriptions, now]);
  // Each running medicine against the latest results (kidney, potassium, clotting, liver, glucose); held lines are skipped.
  const resultFactsNow = useResultFacts(patient.id);
  const resultsByLine = useMemo(() => {
    const m = new Map<string, SafetyFlag[]>();
    if (!resultFactsNow) return m;
    const flags = resultFlags(lines.active.filter(l => !isHeld(l.med)).map(l => ({ lineId: `cur:${l.key}`, name: l.med.name, route: l.med.route })), resultFactsNow);
    for (const f of flags) for (const id of f.lineIds) m.set(id, [...(m.get(id) ?? []), f]);
    return m;
  }, [resultFactsNow, lines.active]);
  const continueResult = async (l: RxLine, f: SafetyFlag, why: string) => {
    if (!user) return;
    try {
      await continueDespiteResult(l.prescription.id, lineRefOfMed(l.med), f, why, user);
      toast.success(`${l.med.name}: continued, reason saved`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the reason');
    }
  };
  const hospital = useLiveQuery(() => (patient.hospitalId ? db.hospitals.get(patient.hospitalId) : undefined), [patient.hospitalId]);
  const toBuy = useMemo(() => shoppingItems(lines.active), [lines.active]);
  // Consumable requests (cannulas, giving sets, dressings...): the section below and the purchase list.
  const consumableRequests = useLiveQuery(() => db.consumableRequests.where('patientId').equals(patient.id).toArray(), [patient.id]);
  const openConsumables = useMemo(() => purchaseConsumables(consumableRequests ?? [], now), [consumableRequests, now]);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  // The purchase list for an out-of-hospital pharmacy (PDF, or shared to WhatsApp): who prescribed and who requested.
  const listBase = (): Omit<ShoppingPdfInput, 'items' | 'consumables'> => ({
    patient: { name: patientFullName(patient).trim(), hospitalNumber: patient.hospitalNumber || '', age: ageYears ?? undefined, gender: patient.gender },
    hospitalName: hospital?.name || 'AstroHEALTH',
    prescribers: [...new Set(lines.active.map(l => nameOf(l.prescription.prescribedBy)).filter(Boolean))],
    requesters: [...new Set(openConsumables.map(c => c.requestedByName || '').filter(Boolean))],
  });
  const chart = useMemo(() => (charts ? pickDayChart(charts, patient.id, now) : null), [charts, patient.id, now]);
  const doses = useMemo(() => chartDoses(chart, now), [chart, now]);

  // Keep today's chart in step with the prescriptions (admitted patients), and
  // repair it when it loses its rows on this device (chartSig: an incomplete
  // realtime event once emptied the chart while the tab stayed open).
  const rxSig = prescriptions.map(p => `${p.id}:${p.status}:${p.supersededAt ?? ''}:${(p.medications ?? []).map(m => `${m.id}${m.withdrawnAt ?? ''}${m.heldAt ?? ''}${m.completedAt ?? ''}`).join(',')}`).join('|');
  const dayKey = format(now, 'yyyy-MM-dd');
  const chartSig = chart ? `${chart.id}:${Array.isArray(chart.scheduledMedications) ? chart.scheduledMedications.length : 'x'}:${Array.isArray(chart.administrations) ? 'a' : 'x'}` : 'none';
  // Loop guard: at most 4 reconciliations a minute from this tab, so a chart that
  // keeps changing under it can never make the page re-render in a loop.
  const syncRuns = useRef<number[]>([]);
  useEffect(() => {
    if (!admission && !chart) return;
    const t = Date.now();
    syncRuns.current = syncRuns.current.filter(x => t - x < 60_000);
    if (syncRuns.current.length >= 4) { console.warn('Medication chart: reconciliation paused for a minute (repeated changes).'); return; }
    syncRuns.current.push(t);
    void syncDayChart(patient.id, user ?? null).catch(e => console.error('Medication chart reconciliation failed:', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id, !!admission, rxSig, dayKey, chartSig]);

  // Home care: the caregiver's medicine entries onto the chart (online; once each).
  useEffect(() => {
    if (!user || typeof navigator === 'undefined' || !navigator.onLine) return;
    void copyCaregiverDosesForPatient(patient.id, user).catch(e => console.warn('Caregiver doses not copied to the chart:', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id, user?.id, dayKey]);

  // ?chart=1 (the hub's "Medication chart" quick action): scroll to today's doses.
  useEffect(() => {
    if (searchParams.get('chart') !== '1' || charts === undefined) return;
    // Not cleared on re-render: removing the parameter below re-runs this effect.
    setTimeout(() => document.getElementById('todays-doses')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    const next = new URLSearchParams(searchParams);
    next.delete('chart');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, charts]);

  // ?prescribe=1&rxDrug=… (from the MAR page's Stop now): open the prescribe sheet prefilled.
  useEffect(() => {
    if (searchParams.get('prescribe') !== '1') return;
    const drug = searchParams.get('rxDrug') || '';
    const d: DraftLine = { ...emptyDraft(uuidv4(), categoryOfDrug(drug) ?? ''), name: drug, dosage: searchParams.get('rxDose') || '', route: (searchParams.get('rxRoute') as MedicationRoute) || 'oral', frequency: searchParams.get('rxFreq') || '', instructions: searchParams.get('rxNote') || '' };
    setMode({ kind: 'prescribe', initial: drug ? [d] : undefined, note: searchParams.get('rxNote') || undefined });
    const next = new URLSearchParams(searchParams);
    ['prescribe', 'rxDrug', 'rxDose', 'rxRoute', 'rxFreq', 'rxNote'].forEach(k => next.delete(k));
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const administer = (row: ScheduledMedication, time?: string) => chart && setMode({ kind: 'administer', chartId: chart.id, row, time });
  const prescribeFrom = (r: PrescribeRequest) => {
    const s = r.suggestion;
    const d: DraftLine = s
      ? { ...emptyDraft(uuidv4(), categoryOfDrug(s.drug) ?? ''), name: s.drug, dosage: s.dosage, route: s.route, frequency: s.frequency, instructions: s.note }
      : emptyDraft(uuidv4());
    setMode({ kind: 'prescribe', initial: [d], note: r.note });
  };

  /**
   * Give (record) a dose of a current medicine. Admitted: against the slot due
   * now, else the latest overdue, else the next upcoming (given early); an extra
   * dose when nothing is left today. Not admitted: a dose given here (the
   * clinic), outside any schedule. Makes or repairs today's chart first if the
   * medicine is not on it yet.
   */
  const rowOf = (c: { scheduledMedications?: ScheduledMedication[] } | null | undefined, l: RxLine) =>
    (Array.isArray(c?.scheduledMedications) ? c!.scheduledMedications : []).find(r => r.prescriptionId === l.prescription.id
      && (r.medicationId ? r.medicationId === l.med.id : normName(r.medicationName) === normName(l.med.name)) && rowLiveAt(r, new Date()));
  const giveDose = async (l: RxLine) => {
    try {
      let c = chart;
      let row = rowOf(c, l);
      if (!c || !row) {
        c = await syncDayChart(patient.id, user ?? null, { create: true });
        row = rowOf(c, l);
      }
      if (!c || !row) { toast.error('This medicine is not on today\'s chart (a stat or weekly dose not due today).'); return; }
      const slot = admission ? slotToGive(rowDoses(row, c.administrations ?? [], new Date(c.chartDate as unknown as string), new Date())) : undefined;
      setMode({ kind: 'administer', chartId: c.id, row, time: slot?.time });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The chart could not be opened');
    }
  };

  // Withhold: tick medicines, give one reason.
  const [pick, setPick] = useState<Set<string> | null>(null);
  const [whyPick, setWhyPick] = useState<string>('');
  const [whyText, setWhyText] = useState('');
  const [withholding, setWithholding] = useState(false);
  const canWithhold = canAdminister(user ?? null);
  const withholdable = lines.active.filter(l => !isHeld(l.med));
  const reasonOf = () => [whyPick === 'other' ? '' : whyPick, whyText.trim()].filter(Boolean).join(': ');
  const togglePick = (key: string) => setPick(s => { const n = new Set(s ?? []); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const closeWithhold = () => { setPick(null); setWhyPick(''); setWhyText(''); };
  const withhold = async () => {
    if (!user || !pick?.size) return;
    const reason = reasonOf();
    if (!reason) { toast.error('Choose or type the reason for withholding.'); return; }
    setWithholding(true);
    try {
      const picks = withholdable.filter(l => pick.has(l.key)).map(l => ({ prescriptionId: l.prescription.id, lineRef: l.med.id || `name:${(l.med.name || '').trim().toLowerCase()}` }));
      const names = await withholdMedications(patient.id, picks, reason, user);
      toast.success(names.length ? `Withheld: ${names.join(', ')}` : 'Nothing to withhold (already on hold)');
      closeWithhold();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not withhold');
    } finally { setWithholding(false); }
  };

  const resume = async (l: RxLine) => {
    if (!user) return;
    try { await resumeMedication(l.prescription.id, l.med.id || `name:${(l.med.name || '').trim().toLowerCase()}`, user); toast.success(`${l.med.name} resumed`); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not resume'); }
  };

  const nowList: DoseSlot[] = admission ? [...doses.overdue, ...doses.due] : [];
  const rowsToday = doses.rows.filter(r => r.live || r.records.length || r.slots.some(s => s.status !== 'upcoming'));
  const history = [...lines.withdrawn, ...lines.completed, ...lines.stopped].sort((a, b) => (b.endedAt?.getTime() ?? 0) - (a.endedAt?.getTime() ?? 0));

  return (
    <div className="p-3 sm:p-4 space-y-4">
      {/* The prescribing safety check's positives (G6PD, sulpha allergy, peptic ulcer…). */}
      <PrescribingAlertsStrip patient={patient} onOpen={doctor ? () => setSafetyOpen(true) : undefined} />
      {safetyOpen && <PrescribingSafetySheet open patient={patient} onClose={() => setSafetyOpen(false)} onSaved={() => undefined} />}
      {/* (d) New prescription */}
      <div className="flex flex-wrap items-center gap-2">
        {doctor
          ? <button type="button" onClick={() => setMode({ kind: 'prescribe' })} className="btn btn-primary text-sm"><Plus size={16} /> New prescription</button>
          : <p className="text-sm text-gray-600">Prescriptions are written by a doctor. You can record doses and side effects here.</p>}
        {(toBuy.length > 0 || openConsumables.length > 0) && (
          <button type="button" onClick={() => setPurchaseOpen(true)} className="btn btn-secondary text-sm" title="Medicines and consumables for the patient to buy from an outside pharmacy: PDF or share (WhatsApp)">
            <ShoppingCart size={16} /> Purchase list
          </button>
        )}
        {!admission && <span className="text-xs text-gray-500">Not admitted: no dose reminders. Use "Record a dose given here" for a clinic dose.</span>}
      </div>

      {/* (a) Due and overdue now */}
      {admission && (
        <section className="rounded-xl border border-gray-200" aria-label="Due and overdue now">
          <p className="px-4 pt-3 text-sm font-semibold text-gray-900">Due and overdue now</p>
          {nowList.length === 0
            ? <p className="px-4 py-3 text-sm text-gray-500">Nothing due right now.</p>
            : (
              <ul className="divide-y divide-gray-100">
                {nowList.map(s => (
                  <li key={`${s.row.id}-${s.time}`} className="px-4 py-3 flex items-center gap-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full border ${SLOT_STYLE[s.status]}`}>{SLOT_LABEL[s.status]} {s.time}</span>
                    <span className="flex-1 min-w-0 text-sm"><span className="font-medium text-gray-900">{s.row.medicationName}</span> <span className="text-gray-600">{s.row.dosage} · {s.row.route.toUpperCase()}</span></span>
                    <button type="button" onClick={() => administer(s.row, s.time)} className="btn btn-primary text-sm">Administer</button>
                  </li>
                ))}
              </ul>
            )}
        </section>
      )}

      {/* (b) Today's doses */}
      {/* Admitted: always shown (every slot of the day; an upcoming one can be given early). */}
      {(admission || (chart && rowsToday.length > 0)) && (
        <section id="todays-doses" className="rounded-xl border border-gray-200 scroll-mt-4" aria-label="Today's doses">
          <p className="px-4 pt-3 text-sm font-semibold text-gray-900">Today's doses <span className="font-normal text-gray-500">· {format(now, 'EEE d MMM')}</span></p>
          {admission && rowsToday.length > 0 && <p className="px-4 pt-1 text-xs text-gray-500">Tap a time to give or record that dose (an upcoming time can be given early).</p>}
          {rowsToday.length === 0 && (
            <p className="px-4 py-3 text-sm text-gray-500">
              {!chart && lines.active.length ? 'Preparing today\'s medication chart…' : 'No doses on today\'s chart.'}
            </p>
          )}
          <ul className="divide-y divide-gray-100">
            {rowsToday.map(r => (
              <li key={r.row.id} className={`px-4 py-3 space-y-2 ${r.live ? '' : 'opacity-60'}`}>
                <p className="text-sm"><span className="font-medium text-gray-900">{r.row.medicationName}</span> <span className="text-gray-600">{r.row.dosage} · {r.row.route.toUpperCase()}</span>
                  {!r.live && <span className="ml-2 text-xs text-gray-500">ended</span>}
                  {r.held && <span className="ml-2 text-xs rounded-full px-2 py-0.5 bg-purple-100 text-purple-800">On hold</span>}</p>
                <div className="flex flex-wrap gap-1.5">
                  {r.slots.map(s => (
                    <button key={s.time} type="button" disabled={!r.live || s.status === 'held'}
                      onClick={() => administer(r.row, s.time)}
                      title={s.administration ? `${SLOT_LABEL[s.status]} at ${s.administration.actualTime} by ${s.administration.administeredByName}` : SLOT_LABEL[s.status]}
                      className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg border ${admission || s.administration ? SLOT_STYLE[s.status] : SLOT_STYLE.upcoming} disabled:cursor-not-allowed`}>
                      {SLOT_ICON(admission || s.administration ? s.status : 'upcoming')} {s.time}{s.administration ? ` · ${s.administration.actualTime}` : ''}
                    </button>
                  ))}
                  {r.prn && r.live && !r.held && (
                    <button type="button" onClick={() => administer(r.row)} className="text-xs px-2 py-1 rounded-lg border border-sky-300 text-sky-800 bg-sky-50">
                      Give a dose{r.lastGiven ? ` · last ${r.lastGiven.actualTime}` : ''}
                    </button>
                  )}
                  {r.records.filter(a => a.unscheduled).map(a => (
                    <span key={a.id} data-testid={isCaregiverDose(a) ? 'mt-caregiver-dose' : undefined}
                      title={[a.administeredByName, a.reasonNotGiven].filter(Boolean).join(' · ') || undefined}
                      className={`text-xs px-2 py-1 rounded-lg border ${a.status === 'given' || a.status === 'self_administered' ? 'border-gray-200 text-gray-700' : 'border-red-200 text-red-800'}`}>
                      {a.status === 'given' || a.status === 'self_administered' ? 'Given' : a.status === 'refused' ? 'Refused' : 'Not given'} {a.actualTime}{isCaregiverDose(a) ? ' · caregiver link' : ''}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* (c) Current medicines */}
      <section className="rounded-xl border border-gray-200" aria-label="Current medications">
        <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-gray-900">Current medications <span className="font-normal text-gray-500">({lines.active.length})</span></p>
          {canWithhold && withholdable.length > 0 && !pick && (
            <button type="button" data-testid="mt-withhold-start" onClick={() => setPick(new Set())}
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-purple-300 text-purple-800 bg-purple-50">
              <PauseCircle size={14} /> Withhold medicines
            </button>
          )}
        </div>
        {pick && (
          <div className="mx-4 mt-2 rounded-lg border border-purple-200 bg-purple-50 p-3 space-y-2" data-testid="mt-withhold-panel">
            <p className="text-sm font-medium text-purple-900">Tick the medicines to withhold below, then give the reason.</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Reason">
              {[...WITHHOLD_REASONS, 'other'].map(r => (
                <button key={r} type="button" role="radio" aria-checked={whyPick === r} onClick={() => setWhyPick(r)}
                  className={`text-xs px-2 py-1 rounded-full border ${whyPick === r ? 'border-purple-600 bg-purple-600 text-white' : 'border-purple-200 bg-white text-purple-900'}`}>
                  {r === 'other' ? 'Other reason' : r}
                </button>
              ))}
            </div>
            <label className="block text-xs text-purple-900">{whyPick === 'other' ? 'Reason' : 'Note (optional)'}
              <input data-testid="mt-withhold-note" value={whyText} onChange={e => setWhyText(e.target.value)} maxLength={300}
                placeholder={whyPick === 'other' ? 'Why these medicines are withheld' : 'e.g. until after the operation'}
                className="mt-1 w-full rounded-lg border border-purple-200 px-2 py-1.5 text-sm text-gray-900" />
            </label>
            <p className="text-xs text-purple-900">No doses are due while a medicine is withheld; a doctor taps Resume when it can be given again.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" data-testid="mt-withhold-confirm" disabled={!pick.size || !reasonOf() || withholding} onClick={() => void withhold()}
                className="text-sm px-3 py-1.5 rounded-lg bg-purple-700 text-white font-medium disabled:opacity-50">
                {withholding ? 'Withholding…' : pick.size ? `Withhold ${pick.size} medicine${pick.size === 1 ? '' : 's'}` : 'Tick the medicines first'}
              </button>
              <button type="button" onClick={closeWithhold} className="text-sm px-3 py-1.5 rounded-lg border border-gray-300 text-gray-700">Cancel</button>
            </div>
          </div>
        )}
        {lines.active.length === 0 ? <p className="px-4 py-3 text-sm text-gray-500">No current prescribed medicines.</p> : (
          <ul className="divide-y divide-gray-100">
            {lines.active.map(l => {
              const held = isHeld(l.med);
              return (
                <li key={l.key} className="px-4 py-3 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {pick && !held && (
                      <input type="checkbox" className="h-5 w-5 accent-purple-700" checked={pick.has(l.key)} onChange={() => togglePick(l.key)}
                        aria-label={`Withhold ${l.med.name}`} data-testid="mt-withhold-tick" />
                    )}
                    <p className="font-medium text-gray-900">{l.med.name}</p>
                    <span className="text-sm text-gray-700">{[l.med.dosage, l.med.route, l.med.frequency].filter(Boolean).join(' · ')}</span>
                    {(l.med.category || categoryOfDrug(l.med.name)) && <span className="text-xs rounded-full px-2 py-0.5 bg-gray-100 text-gray-700">{categoryLabel(l.med.category || categoryOfDrug(l.med.name))}</span>}
                    {!l.med.isDispensed && isBuyingOutside(l.med)
                      ? <span className="text-xs rounded-full px-2 py-0.5 bg-orange-100 text-orange-800" title={l.med.sourcingMarkedByName ? `Marked by ${l.med.sourcingMarkedByName}` : undefined}>Patient buying outside</span>
                      : <span className={`text-xs rounded-full px-2 py-0.5 ${l.med.isDispensed ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{l.med.isDispensed ? 'Dispensed' : 'Awaiting pharmacy'}</span>}
                    {held && <span className="text-xs rounded-full px-2 py-0.5 bg-purple-100 text-purple-800" data-testid="mt-held-badge">{heldBadge(l.med)}</span>}
                  </div>
                  <p className="text-xs text-gray-600">
                    Started {fmt(l.startedAt)} · {l.courseAssumed ? `no fixed course (reviewed by ${fmt(l.courseEndsAt)})` : `course ends ${fmt(l.courseEndsAt)}${l.daysLeft != null ? ` (${l.daysLeft} day${l.daysLeft === 1 ? '' : 's'} left)` : ''}`}
                    {nameOf(l.prescription.prescribedBy) && ` · ${nameOf(l.prescription.prescribedBy)}`}
                  </p>
                  {l.med.instructions && <p className="text-xs text-gray-600">{l.med.instructions}</p>}
                  {held && <p className="text-xs text-purple-800">{heldText(l.med)}{l.med.heldAdvice ? ` · Suggested: ${l.med.heldAdvice}` : ''}</p>}
                  {relatedReactionWarnings(l.med.name, { allergies: patient.allergies ?? [], events: events ?? [] }).map(w => (
                    <p key={w.key} className={`text-xs ${w.source === 'reported' ? 'text-amber-800' : 'text-red-700'}`}>⚠ {w.text}</p>
                  ))}
                  {(l.med.safetyOverrides ?? []).map(o => <p key={o.flagId} className="text-xs text-orange-800">{overrideText(o)}</p>)}
                  <ResultRxWarnings flags={openResultFlags(resultsByLine.get(`cur:${l.key}`) ?? [], l.med.safetyOverrides)} doctor={doctor} onContinue={(f, why) => continueResult(l, f, why)} />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {admission && !held && <button type="button" onClick={() => giveDose(l)} className="text-xs px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700">Give dose</button>}
                    {!admission && !held && <button type="button" onClick={() => giveDose(l)} className="text-xs px-2.5 py-1.5 rounded-lg border border-emerald-300 text-emerald-800">Record a dose given here</button>}
                    {doctor && held && <button type="button" onClick={() => resume(l)} className="text-xs px-2.5 py-1.5 rounded-lg border border-emerald-300 text-emerald-800">Resume</button>}
                    {doctor && <button type="button" onClick={() => setMode({ kind: 'change', line: l })} data-testid="mt-change-start" className="text-xs px-2.5 py-1.5 rounded-lg border border-sky-300 text-sky-800">Change / stop</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* (c2) Consumables requested for the patient (to the in-hospital pharmacy) */}
      <ConsumablesSection patientId={patient.id} hospitalId={admission?.hospitalId || patient.hospitalId} admissionId={admission?.id}
        requests={consumableRequests ?? []} />

      <PurchaseListSheet open={purchaseOpen} onClose={() => setPurchaseOpen(false)} medicines={toBuy} consumables={openConsumables}
        doctor={doctor} base={listBase()} />

      {/* (e) Side effects and reactions */}
      <AdverseEventsPanel patient={patient} mode="patient" />

      {/* (f) History */}
      <details className="rounded-xl border border-gray-200">
        <summary className="px-4 py-3 text-sm font-semibold text-gray-900 cursor-pointer">Withdrawn and completed ({history.length})</summary>
        {history.length === 0 ? <p className="px-4 pb-3 text-sm text-gray-500">None.</p> : (
          <ul className="divide-y divide-gray-100">
            {history.map(l => (
              <li key={l.key} className="px-4 py-2 text-sm">
                <span className={l.state === 'withdrawn' ? 'line-through text-gray-500' : 'text-gray-800'}>{lineText(l.med)}</span>
                <span className="block text-xs text-gray-600">
                  {l.state === 'withdrawn' ? withdrawnText(l.med)
                    : l.state === 'completed' ? completedText(l.med, l.endedAt)
                      : l.state === 'superseded' ? 'Replaced by the MDT harmonised prescription' : 'Prescription cancelled'}
                  {` · started ${fmt(l.startedAt)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>

      <Sheet open={!!mode} onClose={() => setMode(null)} label={mode?.kind === 'prescribe' ? 'New prescription' : mode?.kind === 'change' ? 'Change or stop a medicine' : 'Record a dose'}
        size={mode?.kind === 'prescribe' ? '3xl' : 'md'} scroll="content" closeOnBackdrop={false}>
        {() => (
          <>
            {mode?.kind === 'administer' && (
              <AdministerDoseForm chartId={mode.chartId} patientId={patient.id} row={mode.row} scheduledTime={mode.time} reactions={reactions} ageYears={ageYears}
                onDone={() => setMode(null)} onCancel={() => setMode(null)} onPrescribe={r => setTimeout(() => prescribeFrom(r), 0)} />
            )}
            {mode?.kind === 'prescribe' && (
              <PrescribeForm patient={patient} active={lines.active} initial={mode.initial} replaces={mode.replaces} note={mode.note}
                onDone={() => setMode(null)} onCancel={() => setMode(null)} />
            )}
            {mode?.kind === 'change' && (
              <ChangeForm line={mode.line} onCancel={() => setMode(null)} onDone={() => setMode(null)}
                onPrescribe={(initial, replaces) => setMode({ kind: 'prescribe', initial, replaces })} />
            )}
          </>
        )}
      </Sheet>
    </div>
  );
}
