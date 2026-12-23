/**
 * The teleconsultation note, on the clinician's call page.
 *
 *   1. Confirm the patient's identity on the call (name and date of birth).
 *   2. Write the note, or fill it from the conversation (only when the patient
 *      agreed to recording); the draft is saved on the server as you type.
 *   3. Prescribe in a new tab (the call stays open; no controlled drugs).
 *   4. After the call: sign. Only then is the note written to the record, as
 *      a 'telemedicine' encounter.
 *   5. Release a plain-language summary to the patient's booking page.
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ClipboardSignature, FileText, Pill, Send, Sparkles, Trash2, UserCheck } from 'lucide-react';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import {
  clinicalRefusal, explainTeleconsultError, getTranscript, markIdentityChecked, releaseSummary, saveNoteDraft, signTeleconsult,
  type ClinicalResult, type ClinicalState,
} from '../teleconsultService';
import type { TeleconsultBooking } from '../types';
import { lagosLongDate, lagosTime } from '../timezone';
import {
  buildEncounter, DIAGNOSES_MAX, emptyNote, FIELD_LABELS, noteFromDraft, signProblems, summaryFromNote, transcriptText,
  type DiagnosisKind, type TeleNote, type TextField,
} from './noteModel';
import { mergeDraft, requestDraft } from './draftFromConversation';
import { teleconsultPharmacyLink } from './controlledDrugs';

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
  const [busy, setBusy] = useState<'' | 'identity' | 'fill' | 'sign' | 'release'>('');
  const [fillReport, setFillReport] = useState<{ filled: number; kept: TextField[]; gaps: string[] } | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [confirmSign, setConfirmSign] = useState(false);
  const [dxText, setDxText] = useState('');
  const [dxType, setDxType] = useState<DiagnosisKind>('primary');
  const [summary, setSummary] = useState(clinical.summary_text ?? '');
  const noteRef = useRef(note);
  noteRef.current = note;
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
    ...(booking.patient_id ? [] : ['Match this booking to the patient\'s record first.']),
    ...signProblems(note),
  ], [clinical.identity_checked_at, booking.patient_id, note]);

  const sign = () => run('sign', async () => {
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
      setSummary(s => s || summaryFromNote(noteRef.current, clinicianName));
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
      <h2 className="flex items-center gap-2 text-lg font-semibold"><FileText size={20} aria-hidden="true" /> Consultation note</h2>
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

      <div className="flex flex-wrap items-center gap-2">
        {booking.patient_id && !signed && (
          <a href={teleconsultPharmacyLink(booking.patient_id, note.encounterId)} target="_blank" rel="noopener noreferrer" className={btn} data-testid="tc-prescribe">
            <Pill size={16} aria-hidden="true" /> Prescribe (opens a new tab)
          </a>
        )}
        <span className="text-xs text-gray-600" role="status" data-testid="tc-note-saved">
          {signed ? '' : saved === 'saving' ? 'Saving…' : saved === 'unsaved' ? 'Not saved yet' : saved === 'failed' ? 'Not saved: see the message above' : 'Draft saved'}
        </span>
      </div>

      <details className="rounded-lg border border-gray-200 p-2" onToggle={e => { if ((e.target as HTMLDetailsElement).open) void showTranscript(); }}>
        <summary className="cursor-pointer text-sm font-medium min-h-[36px]">Read the transcript{clinical.transcript_parts ? ` (${clinical.transcript_parts} min)` : ''}</summary>
        <pre className="whitespace-pre-wrap break-words text-xs max-h-72 overflow-y-auto pt-2" data-testid="tc-transcript">{transcript ?? 'Loading…'}</pre>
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
              <p className="text-sm">Sign and save this note to {booking.patient_name}'s record? It cannot be changed afterwards (add later notes as new entries).</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => setConfirmSign(false)} disabled={busy !== ''}>Not yet</button>
                <button type="button" className={btnTeal} onClick={() => void sign()} disabled={busy !== ''} data-testid="tc-sign-yes"><ClipboardSignature size={18} aria-hidden="true" /> {busy === 'sign' ? 'Signing…' : 'Yes, sign'}</button>
              </div>
            </div>
          ) : (
            <button type="button" className={btnTeal} onClick={() => setConfirmSign(true)} data-testid="tc-sign-open"><ClipboardSignature size={18} aria-hidden="true" /> Sign and save to the record</button>
          )}
        </div>
      )}

      {/* 5. Summary for the patient */}
      {signed && (
        <div className="space-y-2" data-testid="tc-signed">
          <p className="flex items-center gap-2 text-sm text-emerald-800"><CheckCircle2 size={16} aria-hidden="true" /> Signed by {clinical.signed_by_name ?? clinicianName} at {lagosTime(clinical.signed_at!)} and saved to the record.</p>
          {booking.patient_id && <Link to={`/patients/${booking.patient_id}`} className={btn} data-testid="tc-note-record">Open the patient's record</Link>}
          <div className="rounded-lg border border-teal-200 bg-teal-50 p-2.5 space-y-2" data-testid="tc-summary">
            <p className="text-sm font-medium">Summary for the patient (they read it on their booking page)</p>
            <textarea className={area} rows={8} value={summary || summaryFromNote(note, clinicianName)} onChange={e => setSummary(e.target.value)} data-testid="tc-summary-text" />
            <p className="text-xs text-gray-700">Plain words, no abbreviations. Read it as the patient would.</p>
            <button type="button" className={btnTeal} onClick={() => { if (!summary) setSummary(summaryFromNote(note, clinicianName)); void releaseSummaryNow(); }} disabled={busy !== ''} data-testid="tc-summary-release">
              <Send size={18} aria-hidden="true" /> {clinical.summary_released_at ? 'Send the corrected summary' : 'Release to the patient'}
            </button>
            {clinical.summary_released_at && <p className="text-sm text-emerald-800" data-testid="tc-summary-released">Released at {lagosTime(clinical.summary_released_at)}. The patient sees it when they open their booking link.</p>}
          </div>
        </div>
      )}
    </section>
  );

  function releaseSummaryNow() {
    const text = (summary || summaryFromNote(noteRef.current, clinicianName)).trim();
    return run('release', async () => { take(await releaseSummary(booking.id, text)); });
  }
}
