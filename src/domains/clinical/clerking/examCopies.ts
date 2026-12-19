/**
 * Several wounds examined one by one (owner request 19 Dec 2026): a patient
 * with three pressure injuries gets three full copies of the pressure injury
 * examination (site, stage, size, undermining, infection), not one.
 *
 * The first wound is the section itself (`exam[sid]`, as before, so every
 * rule, plan and old clerking keeps reading it). Each further wound is a copy
 * under `exam["<sid>~2"]`, `exam["<sid>~3"]`…, with the same questions.
 */
import type { ClerkingData, ExamSection } from './types';
import { EXAM_SECTIONS } from './examination';

/**
 * Sections that take more than one wound or lesion (owner, 19 Dec 2026: "a
 * single patient can have multiple pressure sores at different stages and
 * phases… same goes with other lesions"), what one copy is called, and
 * whether each copy needs a "which one" box (the section has no site question).
 */
export const REPEATABLE_EXAMS: Record<string, { noun: string; askSite?: boolean }> = {
  local_wound: { noun: 'wound', askSite: true },
  local_lump: { noun: 'lump', askSite: true },
  local_skin_lesion: { noun: 'lesion', askSite: true },
  local_scar: { noun: 'scar', askSite: true },
  cond_pressure_injury_exam: { noun: 'pressure injury' },
  cond_chronic_wound_exam: { noun: 'wound', askSite: true },
  cond_diabetic_foot_exam: { noun: 'ulcer' },
  cond_venous_leg_ulcer_exam: { noun: 'ulcer' },
  cond_lipoma_cyst_exam: { noun: 'lump', askSite: true },
  cond_keloid_exam: { noun: 'keloid', askSite: true },
  cond_pigmented_lesion_exam: { noun: 'lesion', askSite: true },
  cond_vascular_anomaly_exam: { noun: 'lesion', askSite: true },
  cond_laceration_exam: { noun: 'laceration' },
  cond_facial_laceration_exam: { noun: 'laceration' },
  cond_burn_contracture_exam: { noun: 'contracture', askSite: true },
};

/** Where a section with no site question keeps "which one" (left heel, right forearm…), in each copy's answers. */
export const COPY_SITE_KEY = 'copy_site';

/** At most this many copies of one section (first wound included). */
export const MAX_EXAM_COPIES = 12;

const SEP = '~';

/** "cond_pressure_injury_exam~2" → "cond_pressure_injury_exam". */
export const examBaseId = (key: string): string => key.split(SEP)[0];

/** The copy number: 1 for the section itself. */
export const examCopyNumber = (key: string): number => {
  const n = Number(key.split(SEP)[1]);
  return Number.isInteger(n) && n > 1 ? n : 1;
};

/** The section a stored key belongs to (a copy shares its section's questions). */
export function examSectionOf(key: string): ExamSection | undefined {
  const base = examBaseId(key);
  if (base !== key && !REPEATABLE_EXAMS[base]) return undefined;
  return EXAM_SECTIONS[base];
}

/** The copies of one section in the clerking, in order (not the section itself). */
export function examCopyKeys(exam: ClerkingData['exam'] | undefined, sid: string): string[] {
  return Object.keys(exam || {})
    .filter(k => examBaseId(k) === sid && k !== sid && examCopyNumber(k) > 1)
    .sort((a, b) => examCopyNumber(a) - examCopyNumber(b));
}

/** The key for one more copy. */
export function nextExamCopyKey(exam: ClerkingData['exam'] | undefined, sid: string): string {
  const used = examCopyKeys(exam, sid).map(examCopyNumber);
  return `${sid}${SEP}${Math.max(1, ...used) + 1}`;
}

/**
 * "Pressure injury examination", then "Pressure injury examination: pressure
 * injury 2"; with its "which one" answer, "Lump examination: lump 2 (left forearm)".
 */
export function examCopyTitle(key: string, position?: number, answers?: Record<string, unknown>): string {
  const s = examSectionOf(key);
  const base = examBaseId(key);
  if (!s) return key;
  const rep = REPEATABLE_EXAMS[base];
  const n = position ?? examCopyNumber(key);
  const site = typeof answers?.[COPY_SITE_KEY] === 'string' ? String(answers[COPY_SITE_KEY]).trim() : '';
  return `${rep && n > 1 ? `${s.title}: ${rep.noun} ${n}` : s.title}${site ? ` (${site})` : ''}`;
}

/** The section and each of its copies, in order: [sid, sid~2, sid~3…]. */
export function examInstances(exam: ClerkingData['exam'] | undefined, sid: string): string[] {
  return REPEATABLE_EXAMS[sid] ? [sid, ...examCopyKeys(exam, sid)] : [sid];
}
