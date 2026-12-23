/**
 * The teleconsultation note: what the clinician edits on the call page, its
 * checks before signing, and how it becomes a 'telemedicine' encounter in the
 * patient's record (the same table, sync and screens as every other note).
 *
 * The draft is kept on the server (app_teleconsult_save_note_draft) until the
 * clinician signs; only then is the encounter written to the record.
 */

import type { ClinicalEncounter, Diagnosis } from '../../../types';
import type { TranscriptPart } from '../teleconsultService';

export const NOTE_TEXT_MAX = 4000;
export const DIAGNOSES_MAX = 8;

/**
 * Asked at the start of the call (master prompt section 9), so the clinician
 * knows where to send help in an emergency. Recorded in the signed note.
 */
export interface SafetyChecks {
  /** Where the patient is now (address or landmark). */
  location: string;
  /** A number to call back on if the call drops. */
  callback: string;
  privatePlace: '' | 'yes' | 'no';
  /** Who else is with the patient ('nobody', a name and relationship, …). */
  present: string;
  /** The patient still agrees to go ahead by video. */
  consentConfirmed: boolean;
  /** Set when the clinician saves the checks. */
  at?: string;
}

export const emptySafety = (callback = ''): SafetyChecks => ({ location: '', callback, privatePlace: '', present: '', consentConfirmed: false });

/** What is missing from the safety checks. Empty: complete. */
export function safetyProblems(s: SafetyChecks | undefined): string[] {
  const p: string[] = [];
  if (!s || s.location.trim().length < 3) p.push('Ask where the patient is now.');
  if (!s || s.callback.replace(/\D/g, '').length < 7) p.push('Record a call-back number.');
  if (!s || !s.privatePlace) p.push('Ask whether the patient is somewhere private.');
  if (!s || s.present.trim().length < 2) p.push('Ask who else is with the patient (or write "nobody").');
  if (!s || !s.consentConfirmed) p.push('Confirm the patient still agrees to go ahead.');
  return p;
}

export type DiagnosisKind = 'primary' | 'secondary' | 'differential';
export interface NoteDiagnosis { description: string; code?: string; type: DiagnosisKind }

export interface TeleNote {
  v: 1;
  /** Chosen when the note is started, so signing twice writes one encounter. */
  encounterId: string;
  chiefComplaint: string;
  historyOfPresentIllness: string;
  pastMedicalHistory: string;
  pastSurgicalHistory: string;
  medicationHistory: string;
  allergyHistory: string;
  familyHistory: string;
  socialHistory: string;
  /** What could be seen or was reported on the call (no hands-on examination). */
  examination: string;
  assessment: string;
  diagnoses: NoteDiagnosis[];
  plan: string;
  followUp: string;
  /** When to seek urgent care, as told to the patient. */
  safetyNet: string;
  /** Filled from the conversation (then checked by the clinician). */
  fromConversation?: { at: string; minutes: number };
  /** The pre-call safety checks. */
  safety?: SafetyChecks;
  /** The patient needs to be seen in person (the booking form opens after signing). */
  inPersonReview?: boolean;
  /** Follow-up by video in about this many weeks (an invitation is offered after signing; 20270118200000). */
  videoFollowUpWeeks?: FollowUpWeeks;
}

/** The suggested gaps for a video follow-up, in weeks. */
export const FOLLOW_UP_WEEKS = [1, 2, 4, 6] as const;
export type FollowUpWeeks = (typeof FOLLOW_UP_WEEKS)[number];
export const isFollowUpWeeks = (x: unknown): x is FollowUpWeeks => FOLLOW_UP_WEEKS.includes(x as FollowUpWeeks);
export const weeksWords = (w: FollowUpWeeks) => (w === 1 ? '1 week' : `${w} weeks`);

export const TEXT_FIELDS = [
  'chiefComplaint', 'historyOfPresentIllness', 'pastMedicalHistory', 'pastSurgicalHistory', 'medicationHistory',
  'allergyHistory', 'familyHistory', 'socialHistory', 'examination', 'assessment', 'plan', 'followUp', 'safetyNet',
] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export const FIELD_LABELS: Record<TextField, string> = {
  chiefComplaint: 'Presenting complaint',
  historyOfPresentIllness: 'History of the presenting complaint',
  pastMedicalHistory: 'Past medical history',
  pastSurgicalHistory: 'Past surgical history',
  medicationHistory: 'Drug history',
  allergyHistory: 'Allergies',
  familyHistory: 'Family history',
  socialHistory: 'Social history',
  examination: 'Seen on the call (no hands-on examination)',
  assessment: 'Assessment',
  plan: 'Plan',
  followUp: 'Follow-up',
  safetyNet: 'When to seek urgent care (told to the patient)',
};

export function newEncounterId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `tele-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function emptyNote(encounterId = newEncounterId()): TeleNote {
  return {
    v: 1, encounterId, chiefComplaint: '', historyOfPresentIllness: '', pastMedicalHistory: '', pastSurgicalHistory: '',
    medicationHistory: '', allergyHistory: '', familyHistory: '', socialHistory: '', examination: '', assessment: '',
    diagnoses: [], plan: '', followUp: '', safetyNet: '',
  };
}

const str = (x: unknown, max = NOTE_TEXT_MAX) => (typeof x === 'string' ? x.slice(0, max) : '');

export function cleanDiagnoses(x: unknown): NoteDiagnosis[] {
  if (!Array.isArray(x)) return [];
  const out: NoteDiagnosis[] = [];
  for (const d of x) {
    const description = str((d as NoteDiagnosis)?.description, 200).trim();
    if (!description) continue;
    const t = (d as NoteDiagnosis)?.type;
    const code = str((d as NoteDiagnosis)?.code, 12).trim();
    out.push({ description, type: t === 'primary' || t === 'secondary' ? t : 'differential', ...(code ? { code } : {}) });
    if (out.length >= DIAGNOSES_MAX) break;
  }
  return out;
}

/** A saved draft (from the server, so checked field by field) as a note. */
export function noteFromDraft(raw: unknown): TeleNote | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.encounterId, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
  const n = emptyNote(id);
  for (const f of TEXT_FIELDS) n[f] = str(r[f]);
  n.diagnoses = cleanDiagnoses(r.diagnoses);
  const fc = r.fromConversation as TeleNote['fromConversation'];
  if (fc && typeof fc.at === 'string' && Number.isFinite(fc.minutes)) n.fromConversation = { at: fc.at, minutes: fc.minutes };
  const s = r.safety as Partial<SafetyChecks> | undefined;
  if (s && typeof s === 'object') {
    n.safety = {
      location: str(s.location, 300), callback: str(s.callback, 30),
      privatePlace: s.privatePlace === 'yes' || s.privatePlace === 'no' ? s.privatePlace : '',
      present: str(s.present, 200), consentConfirmed: s.consentConfirmed === true,
      ...(typeof s.at === 'string' ? { at: s.at.slice(0, 40) } : {}),
    };
  }
  if (r.inPersonReview === true) n.inPersonReview = true;
  if (isFollowUpWeeks(r.videoFollowUpWeeks)) n.videoFollowUpWeeks = r.videoFollowUpWeeks;
  return n;
}

/** What must be there before signing. Empty: ready. */
export function signProblems(n: TeleNote): string[] {
  const p: string[] = [];
  if (!n.safety?.at || safetyProblems(n.safety).length) p.push('Complete and save the safety checks.');
  if (n.chiefComplaint.trim().length < 3) p.push('Write the presenting complaint.');
  if (!n.assessment.trim() && !n.diagnoses.length) p.push('Write an assessment or add a diagnosis.');
  if (n.plan.trim().length < 3) p.push('Write the plan.');
  return p;
}

const MODE_WORDS = { video: 'video', audio: 'sound only', phone: 'phone' } as const;

export interface EncounterContext {
  patientId: string;
  hospitalId: string;
  clinicianId: string;
  reference: string;
  callMode: 'video' | 'audio' | 'phone';
  /** When the patient was let in (or the start time). */
  startedAt: Date;
  endedAt: Date;
  /** The patient agreed to recording and the transcript was used. */
  recorded: boolean;
  identityCheckedBy: string | null;
  now?: Date;
}

/** The note as an encounter for the record. */
export function buildEncounter(n: TeleNote, ctx: EncounterContext): ClinicalEncounter {
  const now = ctx.now ?? new Date();
  const lines = [
    `Teleconsultation (${MODE_WORDS[ctx.callMode]}), booking ${ctx.reference}. No hands-on examination.`,
    ctx.identityCheckedBy ? `Identity confirmed on the call (name and date of birth) by ${ctx.identityCheckedBy}.` : '',
    n.safety ? `At the start of the call: patient's location ${n.safety.location.trim() || 'not given'}; call-back number ${n.safety.callback.trim() || 'not given'}; `
      + `${n.safety.privatePlace === 'yes' ? 'in a private place' : n.safety.privatePlace === 'no' ? 'NOT in a private place' : 'privacy not asked'}; `
      + `others present: ${n.safety.present.trim() || 'not asked'}; ${n.safety.consentConfirmed ? 'agreed to go ahead' : 'agreement to go ahead not recorded'}.` : '',
    n.inPersonReview ? 'In-person review needed.' : '',
    n.videoFollowUpWeeks ? `Follow-up by video in about ${weeksWords(n.videoFollowUpWeeks)}.` : '',
    ctx.recorded
      ? 'The patient agreed to recording for the notes. This note was drafted from the transcript, then checked, edited and signed by the clinician.'
      : 'Not recorded.',
    n.assessment.trim() ? `\nAssessment: ${n.assessment.trim()}` : '',
    n.safetyNet.trim() ? `\nWhen to seek urgent care (told to the patient): ${n.safetyNet.trim()}` : '',
  ].filter(Boolean);
  const plan = [n.plan.trim(), n.followUp.trim() ? `Follow-up: ${n.followUp.trim()}` : ''].filter(Boolean).join('\n\n');
  const diagnosis: Diagnosis[] = n.diagnoses.map((d, i) => ({
    id: `${n.encounterId}-dx-${i + 1}`,
    description: d.description,
    ...(d.code ? { icdCode: d.code, code: d.code } : {}),
    type: d.type,
    status: d.type === 'differential' ? 'suspected' : 'confirmed',
  }));
  const opt = (s: string) => (s.trim() ? s.trim() : undefined);
  return {
    id: n.encounterId,
    patientId: ctx.patientId,
    hospitalId: ctx.hospitalId,
    type: 'telemedicine',
    status: 'completed',
    chiefComplaint: n.chiefComplaint.trim(),
    historyOfPresentIllness: opt(n.historyOfPresentIllness),
    pastMedicalHistory: opt(n.pastMedicalHistory),
    pastSurgicalHistory: opt(n.pastSurgicalHistory),
    medicationHistory: opt(n.medicationHistory),
    allergyHistory: opt(n.allergyHistory),
    familyHistory: opt(n.familyHistory),
    socialHistory: opt(n.socialHistory),
    physicalExamination: n.examination.trim() ? { additionalFindings: `Seen on the call: ${n.examination.trim()}` } : undefined,
    diagnosis,
    treatmentPlan: plan || undefined,
    notes: lines.join('\n'),
    attendingClinician: ctx.clinicianId,
    startedAt: ctx.startedAt,
    completedAt: ctx.endedAt,
    createdAt: now,
    updatedAt: now,
  };
}

/** The transcript as text, with the time into the call ("[03:12] Patient: …"). */
export function transcriptText(parts: TranscriptPart[]): string {
  let offset = 0;
  const out: string[] = [];
  for (const p of [...parts].sort((a, b) => a.seq - b.seq)) {
    for (const u of p.utterances ?? []) {
      const t = Math.max(0, Math.round(offset + Number(u.start || 0)));
      const mm = String(Math.floor(t / 60)).padStart(2, '0');
      const ss = String(t % 60).padStart(2, '0');
      out.push(`[${mm}:${ss}] ${u.who === 'clinician' ? 'Clinician' : 'Patient'}: ${u.text}`);
    }
    offset += Number(p.seconds) || 0;
  }
  return out.join('\n');
}

/** The plain-language summary for the patient's page, from the signed note (the clinician edits it before release). */
export function summaryFromNote(n: TeleNote, clinicianName: string): string {
  const parts = [
    n.chiefComplaint.trim() && `What we talked about: ${n.chiefComplaint.trim()}.`,
    (n.assessment.trim() || n.diagnoses.length) && `What we think: ${n.assessment.trim() || n.diagnoses.map(d => d.description).join('; ')}.`,
    n.plan.trim() && `Your plan:\n${n.plan.trim()}`,
    n.followUp.trim() && `Next appointment: ${n.followUp.trim()}`,
    n.videoFollowUpWeeks && `Video follow-up: in about ${weeksWords(n.videoFollowUpWeeks)}. The clinic will send you a link to book it.`,
    `Get help urgently (go to the nearest hospital or call the clinic) if: ${n.safetyNet.trim() || 'you get worse, have a high fever, bleeding that does not stop, or severe pain.'}`,
    `${clinicianName}`,
  ].filter(Boolean) as string[];
  return parts.join('\n\n').replace(/\.\./g, '.').slice(0, 6000);
}
