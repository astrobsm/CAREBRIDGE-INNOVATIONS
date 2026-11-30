/**
 * Every condition template, and how it joins the clerking catalogue.
 *
 *  - A template that refines existing complaints (complaintIds) adds its
 *    history module and examination section to those complaints, so picking
 *    "Keloid" now brings the keloid fields.
 *  - A template with no existing complaint gets its own complaint
 *    `cond_<id>` ("Syndactyly"), in the system "Plastic surgery conditions".
 *
 * This file imports only types from ../../clerking, so the clerking catalogue
 * can import it without a cycle.
 */
import type { ClerkingData, Complaint, ExamSection, QuestionModule } from '../../clerking/types';
import type { AnticipatedComplication, ConditionTemplate, FollowUpItem } from './types';
import { HAND_TEMPLATES } from './hand';
import { SKIN_TEMPLATES } from './skin';
import { WOUND_TEMPLATES } from './wounds';
import { OTHER_TEMPLATES } from './other';
import { DERM_RHEUM_TEMPLATES } from './dermRheum';
import { ACUTE_TEMPLATES } from './acute';
import { VASCULAR_TUMOUR_TEMPLATES } from './vascularTumour';
import { PLASTIC_HAND_TEMPLATES } from './plasticHand';
import { ORTHO_TRAUMA_TEMPLATES } from './orthoTrauma';
import { GENSURG_TEMPLATES } from './genSurg';
import { MEDICINE_TEMPLATES } from './medicine';
import { PAEDIATRIC_ADDON } from './paediatric';
// Specialty audit batch 4b: paediatrics, O&G, dermatology, psychiatry, ENT, ophthalmology, urology, oncology.
import { SPECIALTY_TEMPLATES } from './specialties';

export const CONDITIONS: readonly ConditionTemplate[] = [...HAND_TEMPLATES, ...SKIN_TEMPLATES, ...WOUND_TEMPLATES, ...OTHER_TEMPLATES, ...DERM_RHEUM_TEMPLATES, ...ACUTE_TEMPLATES, ...VASCULAR_TUMOUR_TEMPLATES, ...PLASTIC_HAND_TEMPLATES, ...ORTHO_TRAUMA_TEMPLATES, ...GENSURG_TEMPLATES, ...MEDICINE_TEMPLATES, ...SPECIALTY_TEMPLATES];
export const CONDITION_BY_ID: Record<string, ConditionTemplate> = Object.fromEntries(CONDITIONS.map(t => [t.id, t]));

export const CONDITION_SYSTEM = 'Plastic surgery conditions';
export const conditionComplaintId = (t: Pick<ConditionTemplate, 'id'>) => `cond_${t.id}`;

/** History modules by id, for clerking/modules.ts. */
export const CONDITION_MODULES: Record<string, QuestionModule> = Object.fromEntries(CONDITIONS.map(t => [t.history.id, t.history]));
/** Examination sections by id, for clerking/examination.ts. */
export const CONDITION_EXAMS: Record<string, ExamSection> = Object.fromEntries(CONDITIONS.map(t => [t.exam.id, t.exam]));

/** New complaints for the templates no existing complaint covers. */
export function conditionComplaints(): Complaint[] {
  return CONDITIONS.filter(t => t.complaintIds.length === 0).map(t => ({
    id: conditionComplaintId(t), label: t.label, system: t.group === 'General surgery' ? 'General surgery conditions' : t.group === 'Internal medicine' ? 'Internal medicine conditions' : CONDITION_SYSTEM,
    modules: [t.history.id],
    exams: [t.exam.id, ...(t.group === 'Congenital hand' || t.group === 'Hand' ? ['local_hand'] : t.group === 'Wounds' ? ['local_wound'] : t.group === 'Internal medicine' ? ['general_extra'] : ['local_lump'])],
    differentials: [], synonyms: t.synonyms,
  }));
}

/**
 * Existing complaints, with the refining templates' modules and exams added,
 * and the templates' synonyms, so the complaint search finds "Facial injury"
 * for "lip laceration" and "Finger injury" for "nail bed laceration".
 */
export function withConditionFields(complaints: Complaint[]): Complaint[] {
  return complaints.map(c => {
    const ts = CONDITIONS.filter(t => t.complaintIds.includes(c.id));
    if (!ts.length) return c;
    const synonyms = [...new Set([...(c.synonyms ?? []), ...ts.flatMap(t => t.synonyms)])];
    return { ...c, modules: [...c.modules, ...ts.map(t => t.history.id)], exams: [...ts.map(t => t.exam.id), ...c.exams], synonyms };
  });
}

/** The templates that apply to a clerking, from its complaints. */
export function conditionsIn(data: Pick<ClerkingData, 'complaints'>): ConditionTemplate[] {
  const out: ConditionTemplate[] = [];
  for (const entry of data.complaints) {
    for (const t of CONDITIONS) {
      if ((entry.complaintId === conditionComplaintId(t) || t.complaintIds.includes(entry.complaintId)) && !out.includes(t)) out.push(t);
    }
  }
  return out;
}

/** Templates worth offering for the generic complaints chosen (e.g. "Congenital hand difference" → syndactyly). */
export function suggestedConditions(data: Pick<ClerkingData, 'complaints'>): ConditionTemplate[] {
  const have = new Set(conditionsIn(data).map(t => t.id));
  const ids = new Set(data.complaints.map(c => c.complaintId));
  return CONDITIONS.filter(t => !have.has(t.id) && (t.suggestFor || []).some(id => ids.has(id)));
}

/**
 * Free text a clinician might type for a condition → the template, if any:
 * an exact label / synonym first, else the template whose synonym (5+
 * characters) found in the text is the longest, so "venous leg ulcer, left"
 * finds the venous template rather than the generic "leg ulcer".
 */
export function findCondition(text: string): ConditionTemplate | undefined {
  const q = text.trim().toLowerCase();
  if (!q) return undefined;
  const exact = CONDITIONS.find(t => t.label.toLowerCase() === q || t.synonyms.some(s => s.toLowerCase() === q));
  if (exact) return exact;
  let best: ConditionTemplate | undefined, bestLen = 0;
  for (const t of CONDITIONS) {
    for (const s of t.synonyms) {
      if (s.length >= 5 && s.length > bestLen && q.includes(s.toLowerCase())) { best = t; bestLen = s.length; }
    }
  }
  return best;
}

/** Ids accepted by the follow-up helpers: condition ids, plus "paediatric" for the child add-on. */
const followUpSource = (id: string) => (id === PAEDIATRIC_ADDON.id ? PAEDIATRIC_ADDON : CONDITION_BY_ID[id]);

/** The complications to anticipate for these conditions (and "paediatric"), deduplicated by id, in order. */
export function anticipatedComplicationsFor(conditionIds: string[]): AnticipatedComplication[] {
  const seen = new Set<string>();
  const out: AnticipatedComplication[] = [];
  for (const id of conditionIds) {
    for (const x of followUpSource(id)?.anticipatedComplications ?? []) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      out.push(x);
    }
  }
  return out;
}

/** What to record at follow-up for these conditions (and "paediatric"), deduplicated by id, in order. */
export function followUpItemsFor(conditionIds: string[]): FollowUpItem[] {
  const seen = new Set<string>();
  const out: FollowUpItem[] = [];
  for (const id of conditionIds) {
    for (const x of followUpSource(id)?.followUp?.items ?? []) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      out.push(x);
    }
  }
  return out;
}

export { PAEDIATRIC_ADDON, isPaediatric, withPaediatricAddon, withPaediatricExam } from './paediatric';

export type { AnticipatedComplication, ConditionTemplate, FollowUpItem, FollowUpSpec } from './types';
