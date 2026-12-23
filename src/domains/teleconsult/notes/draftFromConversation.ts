/**
 * Fills the teleconsultation note from the conversation: the transcript, with
 * the patient's identifiers taken out, goes through the app's AI proxy (the
 * same one the scribe uses) and comes back as the note's sections. The
 * clinician then checks, edits and signs: nothing is saved to the record from
 * here.
 *
 * Only empty sections are filled; whatever the clinician has typed is kept.
 */

import { aiFailureReason, proxyChat } from '../../../services/aiProxy';
import { deidentifyText } from '../../clinical/clerking/aiSuggestions';
import { cleanDiagnoses, NOTE_TEXT_MAX, TEXT_FIELDS, type TeleNote, type TextField } from './noteModel';

export const TRANSCRIPT_MAX_CHARS = 120_000;

export const DRAFT_SYSTEM_PROMPT = `You write the draft consultation note for a clinician after a teleconsultation (video, sound-only or phone) at a private surgical practice in Nigeria.

You receive the transcript. Each line is "[mm:ss] Clinician: ..." or "[mm:ss] Patient: ...". Names, phone numbers and hospital numbers have been replaced with tokens such as [PATIENT]. The transcript comes from speech recognition, so some words may be wrong; where a word does not make sense in context, leave it out rather than guess.

Rules:
- Use only what was said. Never invent symptoms, findings, results, doses, diagnoses or plans. If a section was not discussed, return "" for it.
- There was no hands-on examination. "examination" holds only what the clinician said they could see on the call or asked the patient to show or measure (for example "wound edges look pink, no visible pus", "patient reports temperature 37.8 °C"). Say who reported it.
- "diagnoses": only diagnoses the clinician stated or clearly considered. Use type "primary" only if the clinician stated it as the diagnosis; otherwise "differential".
- Medicines, doses and allergies exactly as said. If a dose was not said, do not add one.
- "plan": what the clinician said will be done (medicines, dressings, tests, referrals), as short lines.
- "safetyNet": the warning signs the clinician told the patient to act on, if any were said.
- "gaps": up to 6 short items the clinician may want to check before signing (things unclear, contradictory or not asked, such as allergies never asked).
- British English, concise clinical style, no headings inside the text.

Return only JSON with exactly these keys:
{"chiefComplaint":"","historyOfPresentIllness":"","pastMedicalHistory":"","pastSurgicalHistory":"","medicationHistory":"","allergyHistory":"","familyHistory":"","socialHistory":"","examination":"","assessment":"","diagnoses":[{"description":"","type":"primary|secondary|differential"}],"plan":"","followUp":"","safetyNet":"","gaps":[""]}`;

export interface DraftPatient {
  /** Names, phone numbers, hospital number: replaced before anything is sent. */
  identifiers: Array<string | null | undefined>;
  age: number | null;
  sex: 'male' | 'female';
  reason: string;
}

/** Every piece of the names, as well as the whole: "Ada Obi" → "Ada Obi", "Ada", "Obi". */
export function nameParts(names: Array<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const t = String(n ?? '').trim();
    if (!t) continue;
    out.add(t);
    for (const p of t.split(/\s+/)) if (p.replace(/[^A-Za-z]/g, '').length >= 2) out.add(p);
  }
  // Longest first, so a full name is replaced before its parts.
  return [...out].sort((a, b) => b.length - a.length);
}

export function buildDraftPrompt(transcript: string, p: DraftPatient): string {
  const safe = deidentifyText(transcript.slice(0, TRANSCRIPT_MAX_CHARS), nameParts(p.identifiers));
  const reason = deidentifyText(p.reason.slice(0, 500), nameParts(p.identifiers));
  return [
    `Patient: ${p.age === null ? 'age unknown' : `${p.age} years old`}, ${p.sex}.`,
    `Reason given when booking: ${reason}`,
    '',
    'Transcript:',
    safe,
  ].join('\n');
}

export interface DraftAnswer {
  fields: Partial<Record<TextField, string>>;
  diagnoses: TeleNote['diagnoses'];
  gaps: string[];
}

export function parseDraftAnswer(raw: string): DraftAnswer | null {
  let j: unknown;
  try { j = JSON.parse(raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  const fields: DraftAnswer['fields'] = {};
  for (const f of TEXT_FIELDS) {
    const v = typeof o[f] === 'string' ? (o[f] as string).trim().slice(0, NOTE_TEXT_MAX) : '';
    if (v) fields[f] = v;
  }
  const gaps = Array.isArray(o.gaps) ? o.gaps.filter((g): g is string => typeof g === 'string' && !!g.trim()).map(g => g.trim().slice(0, 200)).slice(0, 6) : [];
  return { fields, diagnoses: cleanDiagnoses(o.diagnoses), gaps };
}

/** Put the answer into the note: empty sections only. Returns the note and the sections left as typed. */
export function mergeDraft(n: TeleNote, a: DraftAnswer, minutes: number, at = new Date().toISOString()): { note: TeleNote; kept: TextField[]; filled: TextField[] } {
  const note: TeleNote = { ...n, diagnoses: [...n.diagnoses] };
  const kept: TextField[] = [];
  const filled: TextField[] = [];
  for (const f of TEXT_FIELDS) {
    const v = a.fields[f];
    if (!v) continue;
    if (note[f].trim()) { if (note[f].trim() !== v) kept.push(f); continue; }
    note[f] = v;
    filled.push(f);
  }
  if (!note.diagnoses.length && a.diagnoses.length) note.diagnoses = a.diagnoses;
  note.fromConversation = { at, minutes };
  return { note, kept, filled };
}

export async function requestDraft(transcript: string, p: DraftPatient, signal?: AbortSignal): Promise<DraftAnswer> {
  let raw: string;
  try {
    raw = await proxyChat({
      system: DRAFT_SYSTEM_PROMPT,
      prompt: buildDraftPrompt(transcript, p),
      maxTokens: 6000,
      responseFormat: { type: 'json_object' },
      effort: 'medium',
      signal,
    });
  } catch (e) {
    throw new Error(`${aiFailureReason(e)} Type the note instead; the transcript is still there to read.`);
  }
  const a = parseDraftAnswer(raw);
  if (!a) throw new Error('The draft came back damaged. Try again, or type the note.');
  return a;
}
