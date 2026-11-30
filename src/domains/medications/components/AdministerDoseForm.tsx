/**
 * Record a dose, screen first. The user asks the patient about the medicine's
 * side effects and the red flags (reactionScreen.screenItems), ticks what is
 * positive or presses "None of these"; the app then classifies it and offers
 * Give / Give with the remedy / Withhold for senior review / Stop now, the
 * recommended one first, with the remedies, alternatives and (anaphylaxis)
 * the emergency box. Every positive screen records one adverse event.
 *
 * Content only: the MAR page and the patient's Medications tab each show it in
 * their own Sheet.
 */
import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, Siren, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { AdministrationStatus, ScheduledMedication } from '../../medication-chart/types';
import type { ConfirmedReaction } from '../../riskScores/records';
import { reactionWarningsFor } from '../../riskScores/adverseEvents';
import { canSign } from '../../clinical/clerking/lifecycle';
import { actorOf } from '../../clinical/services/clerkingService';
import { loadMedContext, type MedContext } from '../../mdt/service';
import { canAdminister, doseProblems, type DoseInput } from '../administer';
import {
  aeActionFor, aeSeverityFor, alternativesFor, classifyScreen, doseOptions, emergencyFor, remediesFor, screenItems, suggestionText,
  SUGGESTION_LABEL, type DoseOptionId, type SuggestedDrug,
} from '../reactionScreen';
import { recordDose, type AfterDose } from '../service';
import { relatedReactionWarnings } from '../reactionAlerts';
import { overrideText } from '../prescribe';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';

/** What the host opens after the dose: the prescribe sheet prefilled (a doctor's Stop now, or a remedy). */
export interface PrescribeRequest { suggestion?: SuggestedDrug; replaces?: string; note?: string }

interface Props {
  chartId: string;
  patientId: string;
  row: ScheduledMedication;
  /** The chart time ("08:00"); leave out for a dose outside the schedule. */
  scheduledTime?: string;
  /** Confirmed reactions of the patient. */
  reactions: ConfirmedReaction[];
  ageYears?: number | null;
  onDone: () => void;
  onCancel: () => void;
  /** Open the prescribe sheet (the patient's Medications tab). Leave out where there is none (the MAR page). */
  onPrescribe?: (r: PrescribeRequest) => void;
}

const OTHER_OUTCOMES: Array<{ value: AdministrationStatus; label: string }> = [
  { value: 'refused', label: 'Refused by the patient' },
  { value: 'not_available', label: 'Medicine not available' },
  { value: 'patient_away', label: 'Patient away from the ward' },
  { value: 'self_administered', label: 'Self-administered' },
];

export default function AdministerDoseForm({ chartId, patientId, row, scheduledTime, reactions, ageYears, onDone, onCancel, onPrescribe }: Props) {
  const { user } = useAuth();
  const doctor = canSign(user ? actorOf(user) : null);
  const allowed = canAdminister(user);
  const drug = row.genericName || row.medicationName;
  const items = useMemo(() => screenItems(drug), [drug]);

  const [askedAt] = useState(() => new Date().toISOString());
  const [ticked, setTicked] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [answered, setAnswered] = useState<'none' | 'positive' | null>(null);
  const [choice, setChoice] = useState<DoseOptionId | 'other' | null>(null);
  const [otherStatus, setOtherStatus] = useState<AdministrationStatus>('refused');
  const [actualTime, setActualTime] = useState(format(new Date(), 'HH:mm'));
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState('');
  const [notes, setNotes] = useState('');
  const [details, setDetails] = useState('');
  const [altPick, setAltPick] = useState<number>(-1);
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState<MedContext | null>(null);

  useEffect(() => { let live = true; loadMedContext(patientId).then(c => { if (live) setCtx(c); }).catch(() => undefined); return () => { live = false; }; }, [patientId]);

  const rx = useLiveQuery(() => db.prescriptions.get(row.prescriptionId), [row.prescriptionId]);
  const line = rx?.medications?.find(m => (row.medicationId ? m.id === row.medicationId : m.name === row.medicationName));
  const positives = useMemo(() => [...ticked, ...(other.trim() ? [other.trim()] : [])], [ticked, other]);
  const cls = useMemo(() => classifyScreen({ drug, positives: answered === 'positive' ? positives : [], reactions, overridden: (line?.safetyOverrides ?? []).some(o => o.kind === 'reaction' || o.kind === 'allergy') }), [drug, positives, answered, reactions, line]);
  const set = useMemo(() => doseOptions(cls, doctor), [cls, doctor]);
  const recommended = set.options.find(o => o.recommended)?.id ?? set.options[0]?.id;
  const chosen = choice ?? (answered ? recommended : null);
  const remedies = useMemo(() => remediesFor({ drug, cls: cls.cls, positives, ageYears }), [drug, cls.cls, positives, ageYears]);
  const alts = useMemo(() => (chosen === 'stop' && ctx
    ? alternativesFor({
      drug, cls: cls.cls === 'none' ? 'mild' : cls.cls, positives, basis: ctx.basis,
      current: ctx.current.filter(c => c.key !== undefined && c.drug.toLowerCase() !== row.medicationName.toLowerCase()).map(c => ({ drug: c.drug, dose: c.dose, route: c.route, frequency: c.frequency })),
    })
    : null), [chosen, ctx, drug, cls.cls, positives, row.medicationName]);
  const emergency = set.emergency ? emergencyFor(ageYears) : null;
  // Before the screen: allergies and reactions (confirmed or reported) to this medicine or a related one,
  // and any warning the prescriber overrode (with the reason), so the nurse sees it before giving.
  const patientRow = useLiveQuery(() => db.patients.get(patientId), [patientId]);
  const events = useLiveQuery(() => db.adverseEvents.where('patientId').equals(patientId).toArray(), [patientId]);
  const related = useMemo(() => relatedReactionWarnings(row.genericName || row.medicationName, { allergies: patientRow?.allergies ?? [], events: events ?? [] }), [row.genericName, row.medicationName, patientRow?.allergies, events]);
  const warnings = related.length ? [] : reactionWarningsFor(reactions, [row.genericName || '', row.medicationName].filter(Boolean)).slice(0, 3);

  const toggle = (label: string) => { setTicked(t => (t.includes(label) ? t.filter(x => x !== label) : [...t, label])); setAnswered(null); setChoice(null); };
  const positiveText = positives.join(', ');
  const remedyText = remedies.map(r => (r.drug ? suggestionText(r.drug) : r.title)).join('; ');

  const status: AdministrationStatus = chosen === 'give' || chosen === 'give_with_remedy' ? 'given' : chosen === 'other' ? otherStatus : 'withheld';
  const reasonNotGiven = chosen === 'withhold_review' ? `Withheld for senior review: ${positiveText || 'see notes'}`
    : chosen === 'stop' ? `Stopped for reaction: ${positiveText || 'see notes'}`
      : reason;
  const input: DoseInput = {
    row, scheduledTime, actualTime, status, reasonNotGiven, notes: [notes, reason && chosen !== 'other' ? reason : ''].filter(Boolean).join('\n'),
    screen: answered ? { askedAt, positives: answered === 'positive' ? positives : [], none: answered === 'none', classification: cls.cls, decision: chosen ?? undefined, ...(override.trim() ? { overrideReason: override.trim() } : {}) } : null,
    reaction: answered === 'positive' && positives.length ? {
      effects: positives, description: details, severity: aeSeverityFor(cls.cls),
      action: aeActionFor(chosen === 'other' || !chosen ? 'withhold_review' : chosen),
      treatment: remedyText || undefined, onsetLocal: format(new Date(), "yyyy-MM-dd'T'HH:mm"),
    } : null,
  };
  const problems = [
    ...(!answered ? ['Ask the patient first: tick what they report, or None of these'] : []),
    ...doseProblems(input),
    ...(chosen === 'give' && cls.cls === 'serious' && !override.trim() ? ['Type the reason for giving it despite the reaction'] : []),
  ];

  const save = async () => {
    if (!user) return;
    if (problems.length) { toast.error(problems[0]); return; }
    let after: AfterDose | undefined;
    const urgent = cls.cls === 'serious' || cls.cls === 'anaphylaxis';
    const advice = [remedyText && `remedy ${remedyText}`, alts?.suggestions.length ? `alternative ${alts.suggestions.map(suggestionText).join(' or ')}` : ''].filter(Boolean).join('; ');
    if (chosen === 'withhold_review') after = { action: 'hold', kind: 'review', reason: reasonNotGiven, urgent, advice };
    if (chosen === 'stop') after = doctor
      ? { action: 'withdraw', reason: reasonNotGiven }
      : { action: 'hold', kind: 'stop_requested', reason: reasonNotGiven, urgent: true, advice };
    setBusy(true);
    try {
      const r = await recordDose(chartId, input, user, after);
      if (r.severeReaction) toast.error('Severe reaction recorded: inform the doctor now', { duration: 8000 });
      if (r.reactionFailed) toast.error('The dose was recorded but the reaction was not: record it again from Side effects and reactions');
      if (r.lineActionFailed) toast.error(`The dose was recorded, but the medicine could not be ${after?.action === 'withdraw' ? 'withdrawn' : 'put on hold'}: ${r.lineActionFailed}`);
      else if (r.lineAction === 'held') toast.success(after?.kind === 'stop_requested' ? 'Not given and on hold: the doctor has an urgent review task' : 'Withheld and on hold for senior review');
      else if (r.lineAction === 'withdrawn') toast.success(`${row.medicationName} withdrawn`);
      else toast.success(status === 'given' ? 'Dose recorded' : 'Recorded as not given');
      onDone();
      if (doctor && chosen === 'stop' && onPrescribe) {
        const s = alts?.suggestions[altPick >= 0 ? altPick : 0];
        onPrescribe({ suggestion: s, replaces: `${row.medicationName} ${row.dosage}`, note: `Replaces ${row.medicationName} (stopped for reaction: ${positiveText})` });
      }
    } catch (e) {
      console.error('Error recording the dose:', e);
      toast.error(e instanceof Error ? e.message : 'The dose could not be recorded');
    } finally {
      setBusy(false);
    }
  };

  const chip = (active: boolean) => `px-3 py-2 rounded-lg border text-sm text-left ${active ? 'border-red-400 bg-red-50 text-red-900 font-medium' : 'border-gray-200 hover:border-gray-300'}`;

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-4 sm:px-6 py-4 border-b border-gray-200 flex items-center justify-between flex-shrink-0">
        <h2 className="text-lg font-bold text-gray-900">Record a dose</h2>
        <button type="button" onClick={onCancel} className="p-2 hover:bg-gray-100 rounded-lg" aria-label="Close"><X size={20} /></button>
      </div>

      <div className="px-4 sm:px-6 py-4 space-y-4 overflow-y-auto flex-1">
        {emergency && (
          <div className="rounded-xl border-2 border-red-500 bg-red-50 p-3 space-y-2" role="alert">
            <p className="flex items-center gap-2 font-bold text-red-800"><Siren size={18} /> Possible anaphylaxis — emergency</p>
            {emergency.forPatient && <p className="text-sm font-semibold text-red-900">Adrenaline for this patient: {emergency.forPatient}</p>}
            <ol className="list-decimal pl-5 space-y-1 text-sm text-red-900">{emergency.steps.map(s => <li key={s}>{s}</li>)}</ol>
            <ul className="text-xs text-red-900 space-y-0.5">{emergency.adrenaline.map(a => <li key={a.who}>{a.who}: {a.dose}</li>)}</ul>
            <p className="text-[11px] text-red-700">Resuscitation Council UK, 2021.</p>
          </div>
        )}

        <div className="p-3 bg-emerald-50 rounded-lg">
          <p className="font-semibold text-emerald-900">{row.medicationName}</p>
          <p className="text-sm text-emerald-700">{row.dosage} · {row.route.toUpperCase()}</p>
          <p className="text-xs text-emerald-700 mt-1">{scheduledTime ? `Due at ${scheduledTime}` : 'Outside the schedule (when needed, a clinic dose or an extra dose)'}</p>
          {row.specialInstructions && <p className="text-xs text-emerald-800 mt-1">{row.specialInstructions}</p>}
        </div>

        {related.map(w => (
          <p key={w.key} className={`text-sm rounded-lg px-3 py-2 border ${w.source === 'reported' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-red-50 border-red-200 text-red-800 font-medium'}`}>⚠ {w.text}</p>
        ))}
        {(line?.safetyOverrides ?? []).map(o => (
          <p key={o.flagId} className="text-xs rounded-lg px-3 py-2 bg-orange-50 border border-orange-200 text-orange-900">{overrideText(o)}</p>
        ))}
        {warnings.map(w => (
          <p key={w.reaction.eventId} className={`text-sm rounded-lg px-3 py-2 ${w.contraindicated ? 'bg-red-50 text-red-800 border border-red-200 font-medium' : 'bg-amber-50 text-amber-900'}`}>⚠ {w.text}</p>
        ))}
        {!allowed && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Only nurses and doctors record doses.</p>}

        {/* 1. Ask the patient */}
        <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-label="Side effect screen">
          <p className="font-medium text-gray-900">Ask the patient — since the last dose, any of these?</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {items.map(it => (
              <button key={it.label} type="button" onClick={() => toggle(it.label)} className={chip(ticked.includes(it.label))} aria-pressed={ticked.includes(it.label)}>
                {ticked.includes(it.label) ? '☑' : '☐'} {it.label}{it.serious && <span className="ml-1 text-[11px] text-red-700">(serious)</span>}
              </button>
            ))}
          </div>
          <input value={other} onChange={e => { setOther(e.target.value); setAnswered(null); setChoice(null); }} className="input text-sm" placeholder="Something else (type it)" />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { setTicked([]); setOther(''); setAnswered('none'); setChoice(null); }}
              className={`btn ${answered === 'none' ? 'btn-primary' : 'btn-secondary'} text-sm`}>None of these</button>
            <button type="button" disabled={!positives.length} onClick={() => { setAnswered('positive'); setChoice(null); }}
              className={`btn ${answered === 'positive' ? 'btn-primary' : 'btn-secondary'} text-sm disabled:opacity-50`}>
              {positives.length ? `Continue with ${positives.length} ticked` : 'Tick what the patient reports'}
            </button>
          </div>
        </section>

        {/* 2. What to do */}
        {answered && (
          <section className="space-y-3" aria-label="What to do">
            {cls.cls !== 'none' && (
              <p className={`text-sm rounded-lg px-3 py-2 ${cls.cls === 'mild' ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-800 border border-red-200'}`}>
                <AlertTriangle size={14} className="inline mr-1" />
                {cls.cls === 'mild' ? 'Mild, expected side effect' : cls.cls === 'serious' ? 'Serious reaction' : 'Possible anaphylaxis'}
                {cls.reasons.length > 0 && `: ${cls.reasons.join('; ')}`}
              </p>
            )}
            <div className="grid gap-2">
              {set.options.map(o => (
                <button key={o.id} type="button" onClick={() => setChoice(o.id)}
                  className={`p-3 rounded-lg border-2 text-left ${chosen === o.id ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 hover:border-gray-300'}`}>
                  <span className="font-medium text-gray-900">{o.label}</span>
                  {o.recommended && <span className="ml-2 text-xs rounded-full px-2 py-0.5 bg-emerald-600 text-white">Recommended</span>}
                  <span className="block text-xs text-gray-600 mt-0.5">{o.why}</span>
                </button>
              ))}
              {(cls.cls === 'none' || cls.cls === 'mild') && (
                <button type="button" onClick={() => setChoice('other')}
                  className={`p-3 rounded-lg border-2 text-left ${chosen === 'other' ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 hover:border-gray-300'}`}>
                  <span className="font-medium text-gray-900">Another outcome</span>
                  <span className="block text-xs text-gray-600 mt-0.5">Refused, not available, patient away, self-administered.</span>
                </button>
              )}
            </div>

            {chosen === 'other' && (
              <div className="space-y-2">
                <select value={otherStatus} onChange={e => setOtherStatus(e.target.value as AdministrationStatus)} className="input" aria-label="Outcome">
                  {OTHER_OUTCOMES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {otherStatus !== 'self_administered' && (
                  <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} className="input" placeholder="Reason the dose was not given *" />
                )}
              </div>
            )}

            {chosen === 'give' && cls.cls === 'serious' && (
              <div>
                <label className="label" htmlFor="dose-override">Reason for giving it despite the reaction *</label>
                <textarea id="dose-override" value={override} onChange={e => setOverride(e.target.value)} rows={2} className="input" placeholder="Recorded with the dose" />
              </div>
            )}

            {remedies.length > 0 && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-2">
                <p className="text-sm font-medium text-sky-900">Treat the reaction <span className="text-xs font-normal">({SUGGESTION_LABEL})</span></p>
                {remedies.map(r => (
                  <div key={r.id} className="text-sm text-sky-900">
                    <p><span className="font-medium">{r.title}:</span> {r.text}</p>
                    {r.drug && doctor && onPrescribe && (
                      <button type="button" onClick={() => onPrescribe({ suggestion: r.drug, note: `For ${r.title.toLowerCase()} with ${row.medicationName}` })}
                        className="mt-1 text-xs px-2.5 py-1 rounded-lg bg-sky-700 text-white">Prescribe {r.drug.drug}</button>
                    )}
                  </div>
                ))}
                {!doctor && <p className="text-xs text-sky-800">A recommendation for the doctor: it is written into the review.</p>}
              </div>
            )}

            {chosen === 'stop' && (
              <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 space-y-2">
                <p className="text-sm font-medium text-violet-900">Alternative <span className="text-xs font-normal">({SUGGESTION_LABEL})</span></p>
                {!alts && <p className="text-xs text-violet-800">Checking the patient's allergies and medicines…</p>}
                {alts?.suggestions.map((s, n) => (
                  <label key={s.drug} className="flex items-start gap-2 text-sm text-violet-900">
                    {doctor && <input type="radio" name="alt" checked={(altPick < 0 ? 0 : altPick) === n} onChange={() => setAltPick(n)} className="mt-1" />}
                    <span><span className="font-medium">{suggestionText(s)}</span><span className="block text-xs">{s.note}</span>
                      {s.flags.length > 0 && <span className="block text-xs text-amber-800">{s.flags.map(f => f.message).join(' ')}</span>}</span>
                  </label>
                ))}
                {alts?.message && <p className="text-xs text-violet-800">{alts.message}</p>}
                <p className="text-xs text-violet-800">{doctor
                  ? 'Recording withdraws the medicine and opens a new prescription with the alternative you choose.'
                  : 'The dose is not given and the medicine is put on hold; the doctor gets an urgent task to confirm the stop and choose an alternative.'}</p>
              </div>
            )}

            {chosen === 'withhold_review' && (
              <p className="text-xs text-gray-600">The dose is withheld and the medicine put on hold: no further doses are due until a doctor resumes or withdraws it.</p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="dose-time">Time *</label>
                <input id="dose-time" type="time" value={actualTime} onChange={e => setActualTime(e.target.value)} className="input" />
              </div>
              {answered === 'positive' && (
                <div>
                  <label className="label" htmlFor="dose-ae">About the reaction (optional)</label>
                  <input id="dose-ae" value={details} onChange={e => setDetails(e.target.value)} className="input" placeholder="When it started, how bad" />
                </div>
              )}
            </div>
            <div>
              <label className="label" htmlFor="dose-notes">Notes (optional)</label>
              <textarea id="dose-notes" value={notes} onChange={e => setNotes(e.target.value)} rows={2} className="input" placeholder="Observations, the patient's response" />
            </div>
          </section>
        )}
      </div>

      <div className="px-4 sm:px-6 py-4 border-t border-gray-200 flex justify-end gap-3 flex-shrink-0">
        <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
        <button type="button" onClick={save} disabled={busy || !allowed || problems.length > 0} className="btn btn-primary flex items-center gap-2" title={problems[0]}>
          <CheckCircle2 size={18} /> Record
        </button>
      </div>
    </div>
  );
}
