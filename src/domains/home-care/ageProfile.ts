/**
 * Age-specific home care: children (under 18) and older people (65 and
 * over). Pure.
 *
 * The age and the risk tools come from the admission risk tools
 * (src/domains/admissions/risk): ageFromDob, ageGroupOf and selectTools pick
 * Braden Q / Humpty Dumpty / STRONGkids for children and Morse / MNA-SF (with
 * Braden) for adults and older people; ITEM_TOOLS scores them. Nothing is
 * re-implemented here.
 *
 * This module adds what home care needs on top:
 *  - the home-care age band ('child' | 'adult' | 'older' | 'unknown') and
 *    whether a child's assent is expected (7 years and over);
 *  - extra home-safety checks per band (child safety; falls prevention);
 *  - age-specific red flags for the escalation plan;
 *  - the precautions and confirmations shown on a team member's duty link;
 *  - the Clinical Frailty Scale labels and the children's pain tools.
 *
 * International guidance is cited as guidance only (NICE NG143 fever
 * thresholds, Rockwood CFS, WHO); consent follows Nigerian practice: 18 is
 * the age of consent to treatment, and a child is consented by a parent or
 * legal guardian.
 */

import { ageFromDob, ageText as riskAgeText, selectTools, type PatientAge } from '../admissions/risk/ageGroups';
import { ITEM_TOOLS, type ItemToolId } from '../admissions/risk/tools';

export type HomeCareAgeGroup = 'child' | 'adult' | 'older' | 'unknown';

export const AGE_GROUP_TEXT: Record<HomeCareAgeGroup, string> = {
  child: 'Child (under 18)',
  adult: 'Adult',
  older: 'Older person (65 and over)',
  unknown: 'Age not recorded',
};

export const ADULT_AGE = 18;
export const OLDER_AGE = 65;
/** From this age a child's own agreement (assent) is sought as well. */
export const ASSENT_AGE = 7;

export interface AgeProfile {
  group: HomeCareAgeGroup;
  age: PatientAge | null;
  ageText: string;
  assentExpected: boolean;
}

export function ageProfile(dob: unknown, now: Date = new Date()): AgeProfile {
  const age = ageFromDob(dob, now);
  const group: HomeCareAgeGroup = !age ? 'unknown' : age.years < ADULT_AGE ? 'child' : age.years >= OLDER_AGE ? 'older' : 'adult';
  return { group, age, ageText: riskAgeText(age), assentExpected: group === 'child' && !!age && age.years >= ASSENT_AGE };
}

// ── Risk tools (from the admission risk tools) ─────────────────────────────

export interface HomeRiskTool {
  /** An item tool scored here with ITEM_TOOLS, or 'braden' (entered as a score; the Braden calculator is in Calculators). */
  id: ItemToolId | 'braden';
  name: string;
  reason: string;
}

export function riskToolsFor(p: AgeProfile): HomeRiskTool[] {
  if (p.group === 'adult' || p.group === 'unknown') return [];
  const sel = selectTools(p.age);
  const out: HomeRiskTool[] = [];
  const add = (id: ItemToolId | 'braden', reason: string) => out.push({ id, name: id === 'braden' ? 'Braden (pressure injury)' : ITEM_TOOLS[id].name, reason });
  add(sel.falls.tool, sel.falls.reason);
  add(sel.pressure.tool, sel.pressure.reason);
  // MUST (adults) is not an item tool here; older adults get MNA-SF (nutritionExtra) instead.
  if (p.group === 'child' && sel.nutrition.tool === 'strongKids') add('strongKids', sel.nutrition.reason);
  if (sel.nutritionExtra) add(sel.nutritionExtra.tool, sel.nutritionExtra.reason);
  return out;
}

// ── Home safety ────────────────────────────────────────────────────────────

export const CHILD_SAFETY_CHECKS = [
  { id: 'child_meds_locked', label: 'Medicines, cleaning products and sharps locked away from the child' },
  { id: 'child_safe_sleep', label: 'Safe sleep space (infants: on the back, firm flat surface, nothing loose)' },
  { id: 'child_hazards', label: 'Choking, burn, water and electrical hazards made safe' },
  { id: 'child_adult', label: 'A parent / guardian or named responsible adult will be present at EVERY visit' },
] as const;

export const FALLS_CHECKS = [
  { id: 'falls_lighting', label: 'Good lighting, including at night (bedroom to toilet)' },
  { id: 'falls_rugs', label: 'Loose rugs, mats, cables and clutter removed from walkways' },
  { id: 'falls_rails', label: 'Grab rails / something firm to hold in the toilet, bathroom and on steps' },
  { id: 'falls_footwear', label: 'Well-fitting, non-slip footwear (no loose slippers)' },
  { id: 'falls_bathroom', label: 'Non-slip bathroom floor; shower chair or commode if needed' },
  { id: 'falls_bed_chair', label: 'Bed and chair at a safe height; walking aid within reach' },
  { id: 'falls_call', label: 'A way to call for help (phone or bell) within reach' },
] as const;

export function extraSafetyChecks(group: HomeCareAgeGroup): { id: string; label: string }[] {
  if (group === 'child') return [...CHILD_SAFETY_CHECKS];
  if (group === 'older') return [...FALLS_CHECKS];
  return [];
}

// ── Red flags ──────────────────────────────────────────────────────────────

type Rule = { sign: string; action: string; urgency: 'call_coordinator' | 'same_day_review' | 'go_to_hospital' };

export const PAEDIATRIC_RED_FLAGS: Rule[] = [
  { sign: 'Any fever (38.0 °C or more) in a baby under 3 months, or 39.0 °C or more at 3–6 months', action: 'Take the baby to hospital now (call 112 if very unwell), then tell the coordinator.', urgency: 'go_to_hospital' },
  { sign: 'Fever for 5 days or more, or fever with a rash that does not fade when pressed', action: 'Go to hospital now; tell the coordinator.', urgency: 'go_to_hospital' },
  { sign: 'Breathing difficulty: fast breathing, grunting, chest drawing in, or blue lips', action: 'Call 112 / go to hospital now.', urgency: 'go_to_hospital' },
  { sign: 'Floppy, very sleepy or hard to wake, or a weak high-pitched cry', action: 'Go to hospital now.', urgency: 'go_to_hospital' },
  { sign: 'Poor feeding (less than half the usual feeds) or repeated vomiting', action: 'Call the coordinator the same day.', urgency: 'same_day_review' },
  { sign: 'Dehydration: no wet nappy / no urine for 8 hours or more, dry mouth, sunken eyes or fontanelle, no tears', action: 'Call the coordinator now; go to hospital if the child is drowsy.', urgency: 'call_coordinator' },
];

export const OLDER_RED_FLAGS: Rule[] = [
  { sign: 'A fall (even without obvious injury), or found on the floor', action: 'Do not lift if hurt; check for injury and head strike; call the coordinator now (112 if injured or on blood thinners with a head injury).', urgency: 'call_coordinator' },
  { sign: 'New or worse confusion, drowsiness or agitation (possible delirium)', action: 'Call the coordinator now for a same-day review — delirium is a medical emergency until proven otherwise.', urgency: 'call_coordinator' },
  { sign: 'Eating or drinking much less than usual for 24 hours', action: 'Call the coordinator the same day.', urgency: 'same_day_review' },
  { sign: 'Very little urine: under about 500 ml in 24 hours, or nothing for 12 hours', action: 'Call the coordinator now.', urgency: 'call_coordinator' },
  { sign: 'Signs of sepsis: temperature 38 °C or more or below 36 °C, fast breathing, fast pulse, low blood pressure, mottled skin, or new confusion', action: 'Call 112 / go to hospital now, then tell the coordinator.', urgency: 'go_to_hospital' },
];

export function ageRedFlags(group: HomeCareAgeGroup): Rule[] {
  if (group === 'child') return PAEDIATRIC_RED_FLAGS.map(r => ({ ...r }));
  if (group === 'older') return OLDER_RED_FLAGS.map(r => ({ ...r }));
  return [];
}

// ── The team's duty link ───────────────────────────────────────────────────

export const CHILD_PRECAUTIONS = {
  title: 'This patient is a child — precautions',
  points: [
    'A parent, guardian or named responsible adult must be present for the whole of every visit. If no responsible adult is present, do not start the visit; call the coordinator.',
    'Work within your competence in paediatric care. Doses are by weight: check the dose against the current weight in the plan and never round or change a dose yourself.',
    'Assess pain with a child-appropriate tool (FLACC for babies and children who cannot say, Wong-Baker FACES from about 3 years, a 0–10 scale for older children).',
    'Explain what you will do in words the child understands and seek the child\'s agreement as well as the parent\'s consent.',
    'Watch for paediatric red flags: poor feeding, lethargy or floppiness, fever by age, dehydration and breathing difficulty.',
    'If you are worried that a child is being harmed or neglected, tell the safeguarding lead the same day; if the child is in immediate danger, call 112.',
  ],
};

export const OLDER_PRECAUTIONS = {
  title: 'This patient is an older person — precautions',
  points: [
    'Check consent at each visit; if the patient seems unable to understand or decide, involve the named representative and tell the coordinator.',
    'Falls: keep walkways clear, walking aid in reach, footwear on; report any fall, near-fall or new unsteadiness.',
    'Pressure areas: check heels, sacrum and hips at each visit; reposition and keep skin clean and dry as planned.',
    'New confusion, drowsiness or agitation may be delirium: escalate the same visit.',
    'Encourage drinking and eating; record intake and urine as asked; report reduced intake or very little urine.',
    'Medicines: give only from the medication-administration record (MAR), and record each dose.',
    'Make sure hearing aids, glasses and dentures are in use; speak clearly and face the patient.',
    'Be alert to neglect, abuse or financial exploitation of a vulnerable adult, and to carer strain; report concerns to the safeguarding lead the same day.',
  ],
};

export function agePrecautions(group: HomeCareAgeGroup): { title: string; points: string[] }[] {
  if (group === 'child') return [{ title: CHILD_PRECAUTIONS.title, points: [...CHILD_PRECAUTIONS.points] }];
  if (group === 'older') return [{ title: OLDER_PRECAUTIONS.title, points: [...OLDER_PRECAUTIONS.points] }];
  return [];
}

export const PAEDIATRIC_CONFIRMATIONS = [
  { id: 'paediatric_competence', text: 'I am trained and competent in the paediatric care I will give.' },
  { id: 'responsible_adult', text: 'I will not start or continue a visit unless a parent, guardian or named responsible adult is present.' },
];

export const OLDER_CONFIRMATIONS = [
  { id: 'vulnerable_adult', text: 'I will watch for falls, pressure damage, delirium, reduced intake and signs of neglect or abuse, and report them the same day.' },
];

export function ageConfirmations(group: HomeCareAgeGroup): { id: string; text: string }[] {
  if (group === 'child') return PAEDIATRIC_CONFIRMATIONS.map(c => ({ ...c }));
  if (group === 'older') return OLDER_CONFIRMATIONS.map(c => ({ ...c }));
  return [];
}

// ── Scales ─────────────────────────────────────────────────────────────────

/** Clinical Frailty Scale (Rockwood, version 2), as a guide for planning. */
export const CLINICAL_FRAILTY_SCALE: { score: number; label: string }[] = [
  { score: 1, label: 'Very fit' },
  { score: 2, label: 'Fit' },
  { score: 3, label: 'Managing well' },
  { score: 4, label: 'Living with very mild frailty' },
  { score: 5, label: 'Living with mild frailty' },
  { score: 6, label: 'Living with moderate frailty' },
  { score: 7, label: 'Living with severe frailty' },
  { score: 8, label: 'Living with very severe frailty' },
  { score: 9, label: 'Terminally ill' },
];

export const PAIN_TOOLS = ['FLACC', 'Wong-Baker FACES', 'Numeric 0–10'] as const;

/** The pain tool to suggest for a child's age. */
export function suggestedPainTool(age: PatientAge | null): typeof PAIN_TOOLS[number] {
  if (!age || age.years < 3) return 'FLACC';
  if (age.years < 8) return 'Wong-Baker FACES';
  return 'Numeric 0–10';
}
