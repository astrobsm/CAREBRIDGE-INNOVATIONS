/**
 * The teleconsultation note, on the clinician's call page.
 *
 *   1. Confirm the patient's identity on the call (name and date of birth).
 *   1b. Safety checks: where the patient is now, a call-back number, privacy,
 *      who is present, still agrees (master prompt section 9). An Emergency
 *      button shows them with the emergency number, and logs the time.
 *   2. Write the note, or fill it from the conversation (only when the patient
 *      agreed to recording); the draft is saved on the server as you type.
 *   3. Prescribe in a new tab (the call stays open; no controlled drugs).
 *   4. After the call: sign. Only then is the note written to the record, as
 *      a 'telemedicine' encounter.
 *   5. Release a plain-language summary to the patient's booking page.
 *   6. Release the prescriptions and test requests to the same page (PapersPanel).
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, CheckCircle2, ClipboardSignature, FileText, FlaskConical, Phone, Pill, RotateCcw, Send, ShieldAlert, Sparkles, Trash2, UserCheck } from 'lucide-react';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import {
  clinicalRefusal, explainTeleconsultError, getSettings, getTranscript, logCallEvent, markIdentityChecked, practiceNoteId, releaseSummary, saveNoteDraft, signTeleconsult, TRANSCRIPT_KEEP_DAYS, transcriptDeleted,
  type ClinicalResult, type ClinicalState,
} from '../teleconsultService';
import type { TeleconsultBooking } from '../types';
import { lagosLongDate, lagosTime } from '../timezone';
import {
  buildEncounter, DIAGNOSES_MAX, emptyNote, emptySafety, FIELD_LABELS, FOLLOW_UP_WEEKS, isFollowUpWeeks, medicinesForSummary, noteFromDraft, safetyProblems, signProblems, summaryFromNote, transcriptText, weeksWords,
  type DiagnosisKind, type PrescriptionLike, type SafetyChecks, type SummaryMedicine, type TeleNote, type TextField,
} from './noteModel';
import FollowUpInvite from './FollowUpInvite';
import SummaryHistory from './SummaryHistory';
import PapersPanel from './PapersPanel';
import { teleconsultTestRequestLink } from './papers';
import { mergeDraft, requestDraft } from './draftFromConversation';
import { teleconsultPharmacyLink } from './controlledDrugs';
import RequestedTestsPanel from '../../investigations/components/RequestedTestsPanel';
import TestPicker, { pickerAnswers } from '../../investigations/components/TestPicker';

const IcdPicker = lazy(() => import('../../treatment-planning/carePlan/components/IcdPicker').then(m => ({ default: m.IcdPicker })));

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnTeal = 'min-h-[48px] px-4 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-2';
const area = 'w-full min-w-0 rounded-lg border border-gray-300 p-2 text-sm';
const MAIN_FIELDS: TextField[] = ['chiefComplaint', 'historyOfPresentIllness', 'examination', 'assessment', 'plan', 'followUp', 'safetyNet'];
const HISTORY_FIELDS: TextField[] = ['pastMedicalHistory', 'pastSurgicalHistory', 'medicationHistory', 'allergyHistory', 'familyHistory', 'socialHistory'];
const SAVE_AFTER_MS = 1500;

export function ageOn(dateOfBirth: string, at = new Date()): number | null {
  const d = new Date(`${dateOfBirth}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  let a = at.getFullYear() - d.getFullYear();
  if (at.getMonth() < d.getMonth() || (at.getMonth() === d.getMonth() && at.getDate() < d.getDate())) a--;
  return a;
}

export default function TeleNotePanel({ booking, clinical, onClinical, callEnded, admitted, callMode, clinicianName, userId }: {
  booking: TeleconsultBooking;
  clinical: ClinicalState;
  onClinical: (c: ClinicalState) => void;
  /** The call has been ended (signing is possible). */
  callEnded: boolean;
  /** The patient has been let in (the identity check is possible). */
  admitted: boolean;
  callMode: 'video' | 'audio' | 'phone';
  clinicianName: string;
  userId: string;
}) {
  const signed = !!clinical.signed_at;
  const [note, setNote] = useState<TeleNote>(() => noteFromDraft(clinical.note_draft) ?? emptyNote());
  const [saved, setSaved] = useState<'saved' | 'saving' | 'unsaved' | 'failed'>('saved');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<'' | 'identity' | 'safety' | 'fill' | 'sign' | 'release'>('');
  const [fillReport, setFillReport] = useState<{ filled: number; kept: TextField[]; gaps: string[] } | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [confirmSign, setConfirmSign] = useState(false);
  const [dxText, setDxText] = useState('');
  const [dxType, setDxType] = useState<DiagnosisKind>('primary');
  const [summary, setSummary] = useState(clinical.summary_text ?? '');
  /** Medicines prescribed for this consultation (pharmacy page, saved with the call's encounter id). */
  const [medicines, setMedicines] = useState<SummaryMedicine[]>([]);
  const loadMedicines = useCallback(async () => {
    if (!booking.patient_id || booking.is_rehearsal) { setMedicines([]); return; }
    try {
      const list = await db.prescriptions.where('patientId').equals(booking.patient_id).toArray();
      setMedicines(medicinesForSummary(list as unknown as PrescriptionLike[], booking.patient_id, note.encounterId));
    } catch { setMedicines([]); }
  }, [booking.patient_id, booking.is_rehearsal, note.encounterId]);
  useEffect(() => { if (signed) void loadMedicines(); }, [signed, loadMedicines]);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [emergencyNumber, setEmergencyNumber] = useState('112');
  useEffect(() => {
    let alive = true;
    getSettings(booking.hospital_id).then(s => { if (alive && s?.emergency_number) setEmergencyNumber(s.emergency_number); }).catch(() => undefined);
    return () => { alive = false; };
  }, [booking.hospital_id]);
  const noteRef = useRef(note);
  noteRef.current = note;
  // Tests picked from the catalogue during the call (requested from the panel below; they
  // link to this call's encounter, so the papers panel can release them to the patient).
  const [pickedTests, setPickedTests] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The draft is saved on the server shortly after each change.
  const saveNow = useCallback(async (n: TeleNote): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setSaved('saving');
    try {
      const r = await saveNoteDraft(booking.id, n as unknown as Record<string, unknown>);
      if (r.ok) { setSaved('saved'); return true; }
      setSaved('failed');
      setMessage(clinicalRefusal(r));
      return false;
    } catch (e) {
      setSaved('failed');
      setMessage(explainTeleconsultError(e).message);
      return false;
    }
  }, [booking.id]);

  const change = (patch: Partial<TeleNote>) => {
    if (signed) return;
    const n = { ...noteRef.current, ...patch };
    setNote(n);
    setSaved('unsaved');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveNow(noteRef.current), SAVE_AFTER_MS);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const take = (r: ClinicalResult): boolean => {
    if (r.ok) { onClinical(r); setMessage(''); return true; }
    setMessage(clinicalRefusal(r));
    return false;
  };

  const run = async (what: typeof busy, f: () => Promise<void>) => {
    setBusy(what);
    try { await f(); } catch (e) { setMessage(e instanceof Error && !(e as { kind?: string }).kind ? e.message : explainTeleconsultError(e).message); } finally { setBusy(''); }
  };

  const checkIdentity = () => run('identity', async () => { take(await markIdentityChecked(booking.id)); });

  const safety: SafetyChecks = note.safety ?? emptySafety(booking.guardian_phone || booking.phone);
  const safetyMissing = safetyProblems(safety);
  const setSafety = (patch: Partial<SafetyChecks>) => change({ safety: { ...safety, ...patch, at: undefined } });
  const saveSafety = () => run('safety', async () => {
    const n = { ...noteRef.current, safety: { ...safety, at: new Date().toISOString() } };
    setNote(n);
    if (await saveNow(n)) await logCallEvent(booking.id, 'safety_checked').catch(() => undefined);
  });
  const openEmergency = () => {
    setEmergencyOpen(true);
    // The time is logged (no details); the panel opens even if that fails.
    void logCallEvent(booking.id, 'emergency_opened').catch(() => undefined);
  };
  const setInPerson = (on: boolean) => {
    change({ inPersonReview: on || undefined });
    if (on) void logCallEvent(booking.id, 'in_person_needed').catch(() => undefined);
  };

  const fill = () => run('fill', async () => {
    const parts = await getTranscript(booking.id);
    const text = transcriptText(parts);
    if (!text.trim()) { setMessage('Nothing has been turned into text yet. Give it a minute, or type the note.'); return; }
    setTranscript(text);
    const answer = await requestDraft(text, {
      identifiers: [booking.patient_name, booking.guardian_name, booking.phone, booking.guardian_phone, booking.hospital_number, booking.email],
      age: ageOn(booking.date_of_birth),
      sex: booking.sex,
      reason: booking.reason,
    });
    const minutes = Math.round(parts.reduce((s, p) => s + (Number(p.seconds) || 0), 0) / 60);
    const { note: n, kept, filled } = mergeDraft(noteRef.current, answer, minutes);
    setNote(n);
    setFillReport({ filled: filled.length, kept, gaps: answer.gaps });
    await saveNow(n);
  });

  const showTranscript = async () => {
    if (transcript !== null) return;
    try { setTranscript(transcriptText(await getTranscript(booking.id)) || '(Nothing yet.)'); } catch (e) { setMessage(explainTeleconsultError(e).message); }
  };

  const problems = useMemo(() => [
    ...(clinical.identity_checked_at ? [] : ['Confirm the patient\'s identity (step 1).']),
    ...(booking.patient_id || booking.is_rehearsal ? [] : ['Match this booking to the patient\'s record first.']),
    ...signProblems(note),
  ], [clinical.identity_checked_at, booking.patient_id, booking.is_rehearsal, note]);

  const sign = () => run('sign', async () => {
    // Practice (staff training): signed on the server only, written to no record.
    if (booking.is_rehearsal) {
      if (!(await saveNow(noteRef.current))) return;
      if (take(await signTeleconsult(booking.id, practiceNoteId(noteRef.current.encounterId)))) {
        setConfirmSign(false);
      }
      return;
    }
    if (!booking.patient_id) return;
    if (!(await saveNow(noteRef.current))) return;
    const enc = buildEncounter(noteRef.current, {
      patientId: booking.patient_id,
      hospitalId: booking.hospital_id,
      clinicianId: userId,
      reference: booking.reference,
      callMode,
      startedAt: new Date(clinical.call?.admitted_at ?? booking.starts_at),
      endedAt: new Date(clinical.call?.ended_at ?? Date.now()),
      recorded: clinical.recording_consent === true && clinical.transcript_parts > 0,
      identityCheckedBy: clinical.identity_checked_by_name,
    });
    // Written into the record first (put: signing again writes the same encounter), then marked signed.
    await db.clinicalEncounters.put(enc);
    await syncRecord('clinicalEncounters', enc as unknown as Record<string, unknown>);
    if (take(await signTeleconsult(booking.id, enc.id))) {
      setConfirmSign(false);
    }
  });

  const addDiagnosis = (description: string, code?: string) => {
    const d = description.trim().slice(0, 200);
    if (!d || note.diagnoses.length >= DIAGNOSES_MAX) return;
    change({ diagnoses: [...note.diagnoses, { description: d, type: dxType, ...(code ? { code } : {}) }] });
    setDxText('');
  };

  const field = (f: TextField, rows = 3) => (
    <label key={f} className="block space-y-1">
      <span className="text-sm font-medium">{FIELD_LABELS[f]}</span>
      <textarea className={area} rows={rows} value={note[f]} readOnly={signed} onChange={e => change({ [f]: e.target.value } as Partial<TeleNote>)} data-testid={`tc-note-${f}`} />
    </label>
  );

  const canFill = !signed && clinical.recording_consent === true && clinical.transcript_parts > 0;
  const age = ageOn(booking.date_of_birth);

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-3" data-testid="tc-note">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-semibold"><FileText size={20} aria-hidden="true" /> Consultation note</h2>
        {!signed && (
          <button type="button" className="min-h-[44px] px-3 rounded-lg bg-red-700 text-white text-sm font-semibold inline-flex items-center gap-1.5" onClick={openEmergency} aria-expanded={emergencyOpen} data-testid="tc-emergency">
            <ShieldAlert size={16} aria-hidden="true" /> Emergency
          </button>
        )}
      </div>
      {emergencyOpen && (
        <div className="rounded-lg border-2 border-red-600 bg-red-50 p-3 space-y-1.5" role="alertdialog" aria-labelledby="tc-emergency-title" data-testid="tc-emergency-panel">
          <p id="tc-emergency-title" className="font-semibold text-red-900">Emergency: send help to the patient</p>
          <p className="text-sm">Patient: <strong>{booking.patient_name}</strong>{booking.guardian_name ? ` (with ${booking.guardian_name})` : ''}</p>
          <p className="text-sm">Where they are now: <strong data-testid="tc-emergency-location">{safety.location.trim() || 'Not recorded yet: ask now.'}</strong></p>
          <p className="text-sm">Call-back number: <strong>{safety.callback.trim() || booking.phone}</strong>{' '}
            <a className="underline" href={`tel:${(safety.callback.trim() || booking.phone).replace(/[^\d+]/g, '')}`}>call</a></p>
          <a href={`tel:${emergencyNumber.replace(/[^\d+]/g, '')}`} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-red-700 px-4 font-semibold text-white" data-testid="tc-emergency-call">
            <Phone size={18} aria-hidden="true" /> Call {emergencyNumber}
          </a>
          <p className="text-xs text-gray-700">Stay on the call with the patient if you can. Write what happened in the note. The time you opened this is in the booking's history.</p>
          <button type="button" className={btn} onClick={() => setEmergencyOpen(false)}>Close</button>
        </div>
      )}
      {message && <p className="rounded-lg border border-red-300 bg-red-50 p-2.5 text-sm text-red-900" role="alert" data-testid="tc-note-message">{message}</p>}

      {/* 1. Identity */}
      {clinical.identity_checked_at ? (
        <p className="flex items-center gap-2 text-sm text-emerald-800" data-testid="tc-identity-done"><CheckCircle2 size={16} aria-hidden="true" /> Identity confirmed{clinical.identity_checked_by_name ? ` by ${clinical.identity_checked_by_name}` : ''} at {lagosTime(clinical.identity_checked_at)}.</p>
      ) : (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 space-y-2" data-testid="tc-identity">
          <p className="text-sm"><UserCheck size={16} className="inline mr-1" aria-hidden="true" />Ask the patient to say their full name and date of birth. The booking says: <strong>{booking.patient_name}</strong>, born <strong>{lagosLongDate(`${booking.date_of_birth}T12:00:00+01:00`)}</strong>{age !== null ? ` (${age} years)` : ''}{booking.guardian_name ? `; with ${booking.guardian_name} (${booking.guardian_relationship ?? 'guardian'})` : ''}.</p>
          <button type="button" className={btn} onClick={() => void checkIdentity()} disabled={!admitted || busy !== ''} data-testid="tc-identity-confirm">They match: identity confirmed</button>
          {!admitted && <p className="text-xs text-gray-600">Possible once the patient is in the call (or on the phone).</p>}
        </div>
      )}

      {/* 1b. Safety checks */}
      {safety.at && !safetyMissing.length ? (
        <p className="flex items-center gap-2 text-sm text-emerald-800" data-testid="tc-safety-done"><CheckCircle2 size={16} aria-hidden="true" /> Safety checks saved at {lagosTime(safety.at)}: at {safety.location.trim()}, call-back {safety.callback.trim()}.
          {!signed && <button type="button" className="ml-1 underline min-h-[36px]" onClick={() => setSafety({})} data-testid="tc-safety-edit">Change</button>}</p>
      ) : !signed && (
        <fieldset className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 space-y-2" data-testid="tc-safety">
          <legend className="px-1 text-sm font-semibold">Safety checks (ask at the start of the call)</legend>
          <label className="block text-sm">Where are you now? (address or landmark, in case we need to send help)
            <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={safety.location} maxLength={300} onChange={e => setSafety({ location: e.target.value })} data-testid="tc-safety-location" />
          </label>
          <label className="block text-sm">Call-back number if the call drops
            <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" inputMode="tel" value={safety.callback} maxLength={30} onChange={e => setSafety({ callback: e.target.value })} data-testid="tc-safety-callback" />
          </label>
          <div className="text-sm" role="radiogroup" aria-label="Is the patient somewhere private?">
            <span className="block">Are you somewhere private, where others cannot overhear?</span>
            <div className="flex flex-wrap gap-3">
              {(['yes', 'no'] as const).map(v => (
                <label key={v} className="inline-flex min-h-[44px] items-center gap-2"><input type="radio" className="h-5 w-5" name={`tc-private-${booking.id}`} checked={safety.privatePlace === v} onChange={() => setSafety({ privatePlace: v })} data-testid={`tc-safety-private-${v}`} /> {v === 'yes' ? 'Yes' : 'No'}</label>
              ))}
            </div>
          </div>
          <label className="block text-sm">Who else is with you? (write "nobody" if alone)
            <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={safety.present} maxLength={200} onChange={e => setSafety({ present: e.target.value })} data-testid="tc-safety-present" />
          </label>
          <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0" checked={safety.consentConfirmed} onChange={e => setSafety({ consentConfirmed: e.target.checked })} data-testid="tc-safety-consent" /> The patient still agrees to go ahead with this consultation</label>
          {safetyMissing.length > 0 && <ul className="list-disc pl-5 text-xs text-gray-700">{safetyMissing.map(p => <li key={p}>{p}</li>)}</ul>}
          <button type="button" className={btn} disabled={safetyMissing.length > 0 || busy !== ''} onClick={() => void saveSafety()} data-testid="tc-safety-save">Save the safety checks</button>
        </fieldset>
      )}

      {/* 2. The note */}
      {canFill && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 p-2.5 space-y-2">
          <button type="button" className={btn} onClick={() => void fill()} disabled={busy !== ''} data-testid="tc-note-fill">
            <Sparkles size={16} aria-hidden="true" /> {busy === 'fill' ? 'Filling the note…' : 'Fill the note from the conversation'}
          </button>
          <p className="text-xs text-gray-700">Fills only the empty sections; what you typed is kept. Read every section before signing: speech can be misheard.</p>
          {fillReport && (
            <div className="text-sm space-y-1" data-testid="tc-note-fill-report">
              <p>{fillReport.filled} section{fillReport.filled === 1 ? '' : 's'} filled from the conversation{note.fromConversation ? ` (${note.fromConversation.minutes} min)` : ''}.</p>
              {fillReport.kept.length > 0 && <p>Kept what you typed in: {fillReport.kept.map(f => FIELD_LABELS[f]).join(', ')}.</p>}
              {fillReport.gaps.length > 0 && (
                <div><p className="font-medium">Check before signing:</p><ul className="list-disc pl-5">{fillReport.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></div>
              )}
            </div>
          )}
        </div>
      )}

      {MAIN_FIELDS.slice(0, 3).map(f => field(f, f === 'chiefComplaint' ? 2 : 4))}
      <details className="rounded-lg border border-gray-200 p-2">
        <summary className="cursor-pointer text-sm font-medium min-h-[36px]">Past history, drugs, allergies, family and social</summary>
        <div className="space-y-2 pt-2">{HISTORY_FIELDS.map(f => field(f, 2))}</div>
      </details>
      {field('assessment', 3)}

      <div className="space-y-2" data-testid="tc-note-diagnoses">
        <p className="text-sm font-medium">Diagnoses</p>
        {note.diagnoses.length > 0 && (
          <ul className="space-y-1">
            {note.diagnoses.map((d, i) => (
              <li key={i} className="flex items-center gap-2 text-sm">
                <span className="flex-1 min-w-0 break-words">{d.description}{d.code ? ` (${d.code})` : ''} · {d.type}</span>
                {!signed && <button type="button" className="min-h-[36px] px-2 text-red-700" onClick={() => change({ diagnoses: note.diagnoses.filter((_, j) => j !== i) })} aria-label={`Remove ${d.description}`}><Trash2 size={16} aria-hidden="true" /></button>}
              </li>
            ))}
          </ul>
        )}
        {!signed && (
          <>
            <div className="flex flex-wrap gap-2">
              <input className="flex-1 min-w-[12rem] rounded-lg border border-gray-300 p-2 text-sm" value={dxText} onChange={e => setDxText(e.target.value)} placeholder="Diagnosis" aria-label="Diagnosis" data-testid="tc-note-dx" />
              <select className="rounded-lg border border-gray-300 p-2 text-sm min-h-[44px]" value={dxType} onChange={e => setDxType(e.target.value as DiagnosisKind)} aria-label="Kind of diagnosis">
                <option value="primary">Primary</option><option value="secondary">Secondary</option><option value="differential">Differential</option>
              </select>
              <button type="button" className={btn} onClick={() => addDiagnosis(dxText)} disabled={!dxText.trim()} data-testid="tc-note-dx-add">Add</button>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer min-h-[36px]">Search ICD-10</summary>
              <Suspense fallback={<p role="status">Loading…</p>}><IcdPicker onPick={e => addDiagnosis(e.title, e.code)} /></Suspense>
            </details>
          </>
        )}
      </div>

      {MAIN_FIELDS.slice(4).map(f => field(f, f === 'plan' ? 4 : 2))}
      <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={!!note.inPersonReview} disabled={signed} onChange={e => setInPerson(e.target.checked)} data-testid="tc-in-person" />
        In-person review needed (book it after signing)
      </label>
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="tc-video-followup">
        <label className="flex min-h-[44px] items-center gap-2 font-medium">
          <input type="checkbox" checked={!!note.videoFollowUpWeeks} disabled={signed}
            onChange={e => change({ videoFollowUpWeeks: e.target.checked ? 2 : undefined })} data-testid="tc-video-followup-on" />
          Follow-up by video (invite after signing)
        </label>
        {note.videoFollowUpWeeks && (
          <select className="min-h-[44px] rounded-lg border border-gray-300 px-2 text-sm" value={note.videoFollowUpWeeks} disabled={signed}
            onChange={e => { const w = Number(e.target.value); if (isFollowUpWeeks(w)) change({ videoFollowUpWeeks: w }); }}
            aria-label="Follow-up by video in about" data-testid="tc-video-followup-weeks">
            {FOLLOW_UP_WEEKS.map(w => <option key={w} value={w}>in about {weeksWords(w)}</option>)}
          </select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {booking.patient_id && !signed && (
          <a href={teleconsultPharmacyLink(booking.patient_id, note.encounterId)} target="_blank" rel="noopener noreferrer" className={btn} data-testid="tc-prescribe">
            <Pill size={16} aria-hidden="true" /> Prescribe (opens a new tab)
          </a>
        )}
        {booking.patient_id && !signed && (
          <a href={teleconsultTestRequestLink(booking.patient_id, note.encounterId)} target="_blank" rel="noopener noreferrer" className={btn} data-testid="tc-request-tests">
            <FlaskConical size={16} aria-hidden="true" /> Request tests (opens a new tab)
          </a>
        )}
        <span className="text-xs text-gray-600" role="status" data-testid="tc-note-saved">
          {signed ? '' : saved === 'saving' ? 'Saving…' : saved === 'unsaved' ? 'Not saved yet' : saved === 'failed' ? 'Not saved: see the message above' : 'Draft saved'}
        </span>
      </div>

      {booking.patient_id && !booking.is_rehearsal && (
        <div className="space-y-3 rounded-lg border border-gray-200 p-3" data-testid="tc-test-picker">
          {!signed && <TestPicker value={pickedTests} onChange={setPickedTests} disabled={!!busy} />}
          <RequestedTestsPanel patientId={booking.patient_id} answers={pickerAnswers(pickedTests)}
            sourceKey={`teleconsult:${booking.id}`} signed={signed} sourceLabel="video visit"
            context="Requested during: Video visit" hospitalId={booking.hospital_id}
            ensureSaved={async () => (await saveNow(noteRef.current))
              ? { encounterId: noteRef.current.encounterId, sourceKey: `teleconsult:${booking.id}` }
              : null} />
        </div>
      )}

      <details className="rounded-lg border border-gray-200 p-2" onToggle={e => { if ((e.target as HTMLDetailsElement).open) void showTranscript(); }}>
        <summary className="cursor-pointer text-sm font-medium min-h-[36px]">Read the transcript{clinical.transcript_parts ? ` (${clinical.transcript_parts} min)` : ''}</summary>
        {transcriptDeleted(clinical.signed_at, clinical.transcript_parts)
          ? <p className="text-xs text-gray-700 pt-2" data-testid="tc-transcript-deleted">No transcript is kept now: transcripts are deleted {TRANSCRIPT_KEEP_DAYS} days after the note is signed. The signed note is in the record.</p>
          : <pre className="whitespace-pre-wrap break-words text-xs max-h-72 overflow-y-auto pt-2" data-testid="tc-transcript">{transcript ?? 'Loading…'}</pre>}
      </details>

      {/* 4. Sign */}
      {!signed && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 space-y-2" data-testid="tc-sign">
          {!callEnded ? (
            <p className="text-sm text-gray-700">Sign after you end the consultation. Until then this is a draft, not in the record.</p>
          ) : problems.length ? (
            <ul className="list-disc pl-5 text-sm" data-testid="tc-sign-problems">{problems.map(p => <li key={p}>{p}</li>)}</ul>
          ) : confirmSign ? (
            <div className="space-y-2">
              <p className="text-sm">{booking.is_rehearsal ? 'Sign this practice note? It is not put in any patient record.' : `Sign and save this note to ${booking.patient_name}'s record? It cannot be changed afterwards (add later notes as new entries).`}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => setConfirmSign(false)} disabled={busy !== ''}>Not yet</button>
                <button type="button" className={btnTeal} onClick={() => void sign()} disabled={busy !== ''} data-testid="tc-sign-yes"><ClipboardSignature size={18} aria-hidden="true" /> {busy === 'sign' ? 'Signing…' : 'Yes, sign'}</button>
              </div>
            </div>
          ) : (
            <button type="button" className={btnTeal} onClick={() => setConfirmSign(true)} data-testid="tc-sign-open"><ClipboardSignature size={18} aria-hidden="true" /> {booking.is_rehearsal ? 'Sign the practice note' : 'Sign and save to the record'}</button>
          )}
        </div>
      )}

      {/* 5. Summary for the patient */}
      {signed && (
        <div className="space-y-2" data-testid="tc-signed">
          <p className="flex items-center gap-2 text-sm text-emerald-800"><CheckCircle2 size={16} aria-hidden="true" /> Signed by {clinical.signed_by_name ?? clinicianName} at {lagosTime(clinical.signed_at!)}{booking.is_rehearsal ? ' (practice: not in any patient record).' : ' and saved to the record.'}</p>
          <div className="flex flex-wrap gap-2">
            {booking.patient_id && <Link to={`/patients/${booking.patient_id}`} className={btn} data-testid="tc-note-record">Open the patient's record</Link>}
            {booking.patient_id && note.inPersonReview && (
              <Link to={`/appointments/new?patientId=${encodeURIComponent(booking.patient_id)}`} className={btn} data-testid="tc-book-in-person"><CalendarPlus size={16} aria-hidden="true" /> Book the in-person review</Link>
            )}
          </div>
          {note.videoFollowUpWeeks && <FollowUpInvite booking={booking} weeks={note.videoFollowUpWeeks} />}
          <div className="rounded-lg border border-teal-200 bg-teal-50 p-2.5 space-y-2" data-testid="tc-summary">
            <p className="text-sm font-medium">Summary for the patient (they read it on their booking page)</p>
            <textarea className={area} rows={10} value={summary || summaryFromNote(note, clinicianName, medicines, emergencyNumber)} onChange={e => setSummary(e.target.value)} aria-label="Summary for the patient" data-testid="tc-summary-text" />
            <p className="text-xs text-gray-700">Plain words, no abbreviations. Read it as the patient would. The draft is made from the signed note{medicines.length ? `, with the ${medicines.length === 1 ? 'medicine' : `${medicines.length} medicines`} prescribed for this consultation` : ' (no medicine prescribed for this consultation was found on this device)'}. Nothing reaches the patient until you release it.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnTeal} onClick={() => { if (!summary) setSummary(summaryFromNote(note, clinicianName, medicines, emergencyNumber)); void releaseSummaryNow(); }} disabled={busy !== ''} data-testid="tc-summary-release">
                <Send size={18} aria-hidden="true" /> {clinical.summary_released_at ? 'Send the corrected summary' : 'Release to the patient'}
              </button>
              <button type="button" className={btn} onClick={() => { setSummary(''); void loadMedicines(); }} disabled={busy !== ''} data-testid="tc-summary-rebuild">
                <RotateCcw size={16} aria-hidden="true" /> Rebuild from the note
              </button>
            </div>
            {clinical.summary_released_at && <p className="text-sm text-emerald-800" data-testid="tc-summary-released">Released at {lagosTime(clinical.summary_released_at)}. The patient sees it when they open their booking link. Each release is kept; the patient sees only the latest.</p>}
            {clinical.summary_released_at && <SummaryHistory bookingId={booking.id} refreshKey={clinical.summary_released_at} />}
          </div>
          <PapersPanel booking={booking} encounterId={note.encounterId} />
        </div>
      )}
    </section>
  );

  function releaseSummaryNow() {
    const text = (summary || summaryFromNote(noteRef.current, clinicianName, medicines, emergencyNumber)).trim();
    return run('release', async () => { take(await releaseSummary(booking.id, text)); });
  }
}
