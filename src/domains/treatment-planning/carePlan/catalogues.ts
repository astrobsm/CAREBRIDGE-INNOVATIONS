/**
 * What each plan section offers. Reused, never copied: investigations from
 * the clerking plan builder (the request catalogue + the wound protocol),
 * the risk tools chosen by age (admissions/risk/ageGroups), the nutrition
 * monitoring schedule (nutrition engine), the exercise library (home care),
 * dressings / cleansing / who dresses and procedure timings (clerking plan
 * builder), procedures (surgical fee list), the wound scales and phases
 * (clerking/woundSites).
 *
 * The nursing, monitoring and therapy item lists and their default
 * frequencies are drafts awaiting the owner's sign-off (CARE_PLAN_LISTS_CONFIRMED).
 */
import { investigationCategories, dressingOptions, DRESSING_CLEANSING, WHO_DRESSES, PROCEDURE_TIMINGS, procedureCategories } from '../../clinical/clerkingPlan/manualPlan';
import { ageFromDob, selectTools } from '../../admissions/risk/ageGroups';
import { monitoringSchedule } from '../../nutrition/engine';
import { EXERCISES, EXERCISE_GROUPS } from '../../home-care/physioProtocol';
import { DEPTH_STAGES, PRESSURE_STAGES, WAGNER_GRADES, ULCER_PHASES, ULCER_PHASE_HINT, WOUND_ROW_SIDES } from '../../clinical/clerking/woundSites';
import { everyFromText, type PlanEvery } from './frequency';
import type { ScheduledLine } from './types';

/** False until the owner signs off the item lists and default frequencies below. */
export const CARE_PLAN_LISTS_CONFIRMED = true; // Owner signed off 20 Dec 2026 (ownerSignoff.test.ts pins the content).

export interface PlanOption {
  key: string;
  label: string;
  every: PlanEvery;
  group?: string;
  hint?: string;
}

// ── Investigations ─────────────────────────────────────────────────────────

/** Category → group → test, as the clerking plan builder offers them; first request once. */
export function investigationOptions(): { id: string; label: string; groups: { id: string; label: string; options: PlanOption[] }[] }[] {
  return investigationCategories().map(c => ({
    id: c.id, label: c.label,
    groups: c.groups.map(g => ({ id: g.id, label: g.label, options: g.tests.map(t => ({ key: t.key, label: t.label, every: 'once' as PlanEvery, hint: t.why })) })),
  }));
}

// ── Nursing care (draft) ───────────────────────────────────────────────────

export const NURSING_OPTIONS: PlanOption[] = [
  { key: 'vitals', label: 'Vital signs (BP, pulse, temperature, breathing, SpO₂)', every: 'every_4h', group: 'Observation' },
  { key: 'reposition', label: 'Turn / reposition', every: 'every_2h', group: 'Pressure care' },
  { key: 'pressure_areas', label: 'Inspect all pressure areas', every: 'every_shift', group: 'Pressure care' },
  { key: 'support_surface', label: 'Pressure-relieving mattress / cushion in use', every: 'daily', group: 'Pressure care' },
  { key: 'heel_offload', label: 'Heels off the bed (pillow under calves or heel boots)', every: 'every_shift', group: 'Pressure care' },
  { key: 'wound_check', label: 'Check the dressing (strike-through, smell, pain)', every: 'every_shift', group: 'Wound' },
  { key: 'oral_care', label: 'Mouth care', every: 'twice_daily', group: 'Hygiene' },
  { key: 'bed_bath', label: 'Bed bath / personal hygiene', every: 'daily', group: 'Hygiene' },
  { key: 'continence', label: 'Continence care and barrier cream', every: 'every_4h', group: 'Hygiene' },
  { key: 'catheter', label: 'Urinary catheter care', every: 'twice_daily', group: 'Lines and tubes' },
  { key: 'iv_site', label: 'IV cannula site check (VIP score)', every: 'every_shift', group: 'Lines and tubes' },
  { key: 'drain', label: 'Drain care and output', every: 'every_shift', group: 'Lines and tubes' },
  { key: 'ng_tube', label: 'NG / PEG tube care and position check', every: 'every_shift', group: 'Lines and tubes' },
  { key: 'tracheostomy', label: 'Tracheostomy care and suction', every: 'every_4h', group: 'Lines and tubes' },
  { key: 'intake_output', label: 'Intake and output chart', every: 'daily', group: 'Charts' },
  { key: 'feeding_assist', label: 'Help with meals / feeding chart', every: 'three_daily', group: 'Charts' },
  { key: 'mobilise', label: 'Sit out of bed / mobilise', every: 'twice_daily', group: 'Mobility' },
  { key: 'elevation', label: 'Elevate the limb', every: 'every_shift', group: 'Mobility' },
  { key: 'compression', label: 'Compression bandage / stockings check', every: 'daily', group: 'Mobility' },
  { key: 'falls', label: 'Falls precautions (bed low, call bell in reach)', every: 'every_shift', group: 'Safety' },
  { key: 'education', label: 'Teach the patient and carer', every: 'daily', group: 'Safety' },
];

// ── Risk assessment ────────────────────────────────────────────────────────

const RISK_TOOL: Record<string, { label: string; every: PlanEvery }> = {
  braden: { label: 'Braden scale (pressure injury risk)', every: 'daily' },
  bradenQ: { label: 'Braden Q (pressure injury risk, child)', every: 'daily' },
  neonatalSkin: { label: 'Neonatal skin and device check', every: 'every_shift' },
  caprini: { label: 'Caprini score (VTE risk)', every: 'weekly' },
  paedVte: { label: 'Paediatric VTE risk factors', every: 'weekly' },
  must: { label: 'MUST (malnutrition screening)', every: 'weekly' },
  strongKids: { label: 'STRONGkids (malnutrition screening, child)', every: 'weekly' },
  mnaSf: { label: 'MNA-SF (nutrition, 65 and over)', every: 'weekly' },
  morse: { label: 'Morse Fall Scale', every: 'weekly' },
  humptyDumpty: { label: 'Humpty Dumpty Falls Scale (child)', every: 'weekly' },
};
const OTHER_RISKS: PlanOption[] = [
  { key: 'news2', label: 'NEWS2 (early warning score)', every: 'every_4h' },
  { key: 'pain_score', label: 'Pain score', every: 'every_4h' },
  { key: 'four_at', label: '4AT (delirium)', every: 'daily' },
  { key: 'gcs', label: 'Glasgow Coma Scale', every: 'every_4h' },
  { key: 'sepsis_screen', label: 'Sepsis screen (qSOFA)', every: 'every_shift' },
];

/** The tools for this patient's age first (with why), then the rest. */
export function riskOptions(dateOfBirth?: unknown): PlanOption[] {
  const sel = selectTools(ageFromDob(dateOfBirth));
  const chosen = [sel.pressure, sel.vte, sel.nutrition, ...(sel.nutritionExtra ? [sel.nutritionExtra] : []), sel.falls];
  const forAge: PlanOption[] = chosen.map(c => ({ key: c.tool, label: RISK_TOOL[c.tool].label, every: RISK_TOOL[c.tool].every, group: 'Suggested for this patient', hint: c.reason }));
  const rest = Object.entries(RISK_TOOL).filter(([k]) => !chosen.some(c => c.tool === k)).map(([k, v]) => ({ key: k, label: v.label, every: v.every, group: 'Other tools' }));
  return [...forAge, ...OTHER_RISKS.map(o => ({ ...o, group: 'Scores and screens' })), ...rest];
}

// ── Monitoring (draft) ─────────────────────────────────────────────────────

export const MONITORING_OPTIONS: PlanOption[] = [
  { key: 'm_bp', label: 'Blood pressure', every: 'every_4h' },
  { key: 'm_temp', label: 'Temperature', every: 'every_4h' },
  { key: 'm_glucose', label: 'Blood glucose', every: 'three_daily' },
  { key: 'm_fluid', label: 'Fluid balance', every: 'daily' },
  { key: 'm_urine', label: 'Urine output', every: 'every_4h' },
  { key: 'm_weight', label: 'Weight', every: 'weekly' },
  { key: 'm_wound_size', label: 'Wound measurement and photograph', every: 'weekly' },
  { key: 'm_neurovascular', label: 'Neurovascular observations of the limb', every: 'every_4h' },
  { key: 'm_flap', label: 'Flap / graft check (colour, warmth, refill)', every: 'every_2h' },
  { key: 'm_drain_output', label: 'Drain output', every: 'daily' },
  { key: 'm_stool', label: 'Stool chart', every: 'daily' },
  { key: 'm_hb', label: 'Haemoglobin', every: 'weekly' },
];

// ── Nutrition ──────────────────────────────────────────────────────────────

export const NUTRITION_ROUTES = ['By mouth', 'By mouth with supplements', 'NG tube', 'PEG tube', 'Parenteral (IV)', 'Mixed'];
export const NUTRITION_DIETS = ['Regular', 'Soft', 'Pureed', 'Liquid', 'Clear liquid', 'High protein', 'Diabetic', 'Renal', 'Cardiac (low salt)', 'Low residue'];
export const NUTRITION_RISK_LEVELS = [
  { id: 'low', label: 'Low risk' },
  { id: 'medium', label: 'Medium risk' },
  { id: 'high', label: 'High risk' },
  { id: 'refeeding_high', label: 'High risk of refeeding syndrome' },
] as const;

/** The nutrition engine's monitoring schedule for a risk level, as plan lines (its own wording kept as the note). */
export function nutritionMonitoringLines(level: (typeof NUTRITION_RISK_LEVELS)[number]['id'], newId: () => string): ScheduledLine[] {
  return monitoringSchedule(level).items.map(i => {
    const every = everyFromText(i.frequency);
    return { id: newId(), key: `nut:${i.item}`, label: i.item, every, note: i.frequency };
  });
}

// ── Wound care ─────────────────────────────────────────────────────────────

export const WOUND_SCALES = [
  { id: 'npiap', label: 'Pressure injury (NPIAP)', stages: PRESSURE_STAGES },
  { id: 'wagner', label: 'Diabetic foot (Wagner)', stages: WAGNER_GRADES },
  { id: 'depth', label: 'Other wound (depth)', stages: DEPTH_STAGES },
] as const;
export const WOUND_SIDES = WOUND_ROW_SIDES;
export const WOUND_PHASES = ULCER_PHASES.map(p => ({ id: p, label: `${p} — ${ULCER_PHASE_HINT[p]}` }));
export const DRESSINGS = dressingOptions();
export const CLEANSING = DRESSING_CLEANSING;
export const WHO_DRESSES_OPTIONS = WHO_DRESSES;
/** Dressing change frequencies (the plan's own scale). */
export const DRESSING_EVERY: PlanEvery[] = ['daily', 'twice_daily', 'alternate_days', 'twice_weekly', 'weekly', 'when_needed'];

/** Debridement methods (the pressure-injury protocol's TIME list, as choices). */
export const DEBRIDEMENT_METHODS = [
  'Surgical debridement in theatre',
  'Sharp debridement at the bedside',
  'Autolytic (hydrogel, honey, moist dressing)',
  'Enzymatic (collagenase ointment)',
  'Mechanical (wet-to-dry, monofilament pad)',
  'Larval (maggot) therapy',
];
export const DEBRIDEMENT_WHEN = [...PROCEDURE_TIMINGS.map(t => t.label), 'At every dressing change'];

// ── Physiotherapy ──────────────────────────────────────────────────────────

const THERAPIES: PlanOption[] = [
  { key: 'pt_chest', label: 'Chest physiotherapy', every: 'twice_daily', group: 'Therapy' },
  { key: 'pt_incentive', label: 'Incentive spirometry', every: 'every_2h', group: 'Therapy' },
  { key: 'pt_mobilise', label: 'Mobilisation / walking practice', every: 'twice_daily', group: 'Therapy' },
  { key: 'pt_rom', label: 'Range-of-motion exercises (passive / active)', every: 'three_daily', group: 'Therapy' },
  { key: 'pt_splint', label: 'Splinting / positioning', every: 'daily', group: 'Therapy' },
  { key: 'pt_gait', label: 'Gait training with walking aid', every: 'daily', group: 'Therapy' },
  { key: 'pt_scar', label: 'Scar massage and pressure garments', every: 'twice_daily', group: 'Therapy' },
  { key: 'pt_contracture', label: 'Contracture stretching', every: 'three_daily', group: 'Therapy' },
];

export function physioOptions(): PlanOption[] {
  const group = (g: string) => EXERCISE_GROUPS.find(x => x.id === g)?.label ?? g;
  return [...THERAPIES, ...EXERCISES.map(e => ({ key: `ex:${e.id}`, label: e.label, every: 'twice_daily' as PlanEvery, group: `Exercise library — ${group(e.group)}` }))];
}

// ── Procedures ─────────────────────────────────────────────────────────────

export const PROCEDURE_GROUPS = () => procedureCategories();
export const PROCEDURE_WHEN = PROCEDURE_TIMINGS.map(t => ({ id: t.id, label: t.label }));
