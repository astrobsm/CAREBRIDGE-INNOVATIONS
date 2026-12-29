/**
 * Stevens-Johnson syndrome / toxic epidermal necrolysis review — a condition
 * review (owner request 28 Dec 2026; owner-confirmed 29 Dec 2026). Opened from "Open with this
 * patient".
 *
 * Reused, not copied: SCORTEN's mortality table (derm-rheum/scores.ts,
 * Bastuji-Garin 2000), the culprit-drug part shared with the drug reaction
 * review (drugReactionShared.ts), the shared condition outputs (Caprini,
 * fluids, nutrition, paracetamol) and the review governance. New here (and
 * owner-confirmed 29 Dec 2026): the complete 7-item SCORTEN from the numbers (missing items shown,
 * never taken as normal), ALDEN for the main suspect drug (Sassolas 2010),
 * the mucosal, skin, fluid, nutrition and infection rules (BAD UK
 * guidelines for SJS/TEN in adults 2016), the codes and the must-not-miss
 * list.
 */
import type { EncounterAnswers, EncounterSection } from '../../../data/encounterModel';
import type { ComputedScore, PlanContext, PlanRule, ProcedureModule, RuleLine, ScoreRule } from '../../types';
import { chosen, hasAny, isOneOf, numOf, YES_NO } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import type { ConditionDiagnosis, ConditionNutritionTargets } from '../../condition/types';
import type { ConditionInputs } from '../../condition/inputs';
import { withGovernance, type MustNotMiss } from '../../governance';
import { SCORTEN_MORTALITY } from '../../../../derm-rheum/scores';
import { BURN_CKD_PROTEIN_G_PER_KG, WOUND_CKD_WARNING } from '../../../../nutrition/engine/burnKidneyProtein';
import { adverseEffectDiagnoses, culpritPlan, culpritSection, CULPRIT_GROUPS, readCulprit } from './drugReactionShared';

export const SJS_REVIEW_ID = 'sjs_ten_review';
const ID = SJS_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const BASIS = 'BAD UK guidelines for SJS/TEN in adults 2016 (Creamer et al.); SCORTEN (Bastuji-Garin 2000); ALDEN (Sassolas 2010)';
const why = (t: string) => `${t} (${BASIS})`;

// ── Questions ───────────────────────────────────────────────────────────────

export type SjsClass = 'sjs' | 'overlap' | 'ten';
/** SJS under 10% detached, overlap 10–30%, TEN over 30% (Bastuji-Garin 1993). */
export const classOf = (bsa: number | null): SjsClass | null => (bsa == null ? null : bsa < 10 ? 'sjs' : bsa <= 30 ? 'overlap' : 'ten');
const bsaOf = (a: EncounterAnswers) => numOf(a, f('bsa_detached'));

const STATUS: EncounterSection = {
  id: f('status'),
  title: 'Skin and mucosa today',
  intent: 'Estimate only the skin that is detached or detaches with light pressure (Nikolsky positive), not the redness. Every SJS / TEN is admitted.',
  fields: [
    {
      id: f('bsa_detached'), label: 'Detached or detachable skin (% body surface area)', kind: 'number', unit: '%', min: 0, max: 100, important: true,
      help: 'Rule of nines, or the patient\'s palm with fingers = 1%.',
      numericFlags: [{ op: '>', value: 10, level: 'red', reason: 'Over 10% detached: SJS/TEN overlap or TEN — burns unit or ICU-level care (BAD 2016).' }],
    },
    {
      id: f('classification'), label: 'Classification', kind: 'select',
      options: [
        { value: 'sjs', label: 'SJS (under 10% detached)' },
        { value: 'overlap', label: 'SJS/TEN overlap (10–30%)', flag: 'red', flagReason: 'SJS/TEN overlap: burns unit or ICU-level care.' },
        { value: 'ten', label: 'TEN (over 30%)', flag: 'red', flagReason: 'TEN: burns unit or ICU-level care.' },
      ],
      derive: a => classOf(bsaOf(a)) ?? undefined,
    },
    {
      id: f('skin_signs'), label: 'Skin signs (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'dusky', label: 'Dusky red or purple macules' },
        { value: 'atypical_targets', label: 'Flat atypical targets' },
        { value: 'blisters', label: 'Blisters', flag: 'red', flagReason: 'Blistering drug reaction.' },
        { value: 'nikolsky', label: 'Nikolsky sign positive (skin slides off with light pressure)', flag: 'red', flagReason: 'Nikolsky positive: epidermal necrolysis.' },
        { value: 'skin_pain', label: 'Skin pain out of proportion', flag: 'amber', flagReason: 'Skin pain is an early sign of epidermal necrolysis.' },
      ],
    },
    {
      id: f('mucosa'), label: 'Mucosal sites involved (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'eyes', label: 'Eyes (red, gritty, discharge, crusted lids)', flag: 'red', flagReason: 'Eye involvement: ophthalmology today — scarring and blindness are preventable.' },
        { value: 'mouth', label: 'Mouth and lips' },
        { value: 'genital', label: 'Genitals or urethra', flag: 'amber', flagReason: 'Genital involvement: adhesions and strictures are preventable — gynaecology or urology review.' },
        { value: 'airway', label: 'Airway (hoarse voice, stridor, breathless, low oxygen)', flag: 'red', flagReason: 'Airway or bronchial involvement: anaesthetics / ICU now.' },
        { value: 'gut', label: 'Gut (diarrhoea, bleeding, painful swallowing)', flag: 'amber', flagReason: 'Gut involvement: fluid losses and bleeding; consider nasogastric feeding.' },
      ],
    },
    {
      id: f('progression'), label: 'Over the last 24 hours', kind: 'select', important: true,
      options: [
        { value: 'spreading', label: 'Still spreading', flag: 'red', flagReason: 'Still spreading: recheck every new drug, the culprit and the level of care.' },
        { value: 'stable', label: 'Not spreading' },
        { value: 'healing', label: 'Re-epithelialising' },
      ],
    },
    { id: f('day_of_illness'), label: 'Days since the first skin sign', kind: 'number', unit: 'days', min: 0, max: 90 },
    { id: f('heart_rate'), label: 'Heart rate', kind: 'number', unit: '/min', min: 20, max: 250, important: true },
    { id: f('malignancy'), label: 'Active cancer (solid or blood)', kind: 'select', important: true, options: YES_NO },
  ],
};

const LABS: EncounterSection = {
  id: f('labs'),
  title: 'Blood results for SCORTEN',
  detail: true,
  intent: 'SCORTEN within 24 hours of admission and again on day 3. A missing result leaves the score incomplete; it is never taken as normal.',
  fields: [
    { id: f('urea'), label: 'Urea', kind: 'number', unit: 'mmol/L', min: 0.5, max: 80 },
    { id: f('bicarbonate'), label: 'Bicarbonate (venous)', kind: 'number', unit: 'mmol/L', min: 3, max: 60 },
    { id: f('glucose'), label: 'Glucose', kind: 'number', unit: 'mmol/L', min: 1, max: 60, prefillFrom: 'core.glucose' },
  ],
};

const EYES: EncounterSection = {
  id: f('eyes'),
  title: 'Eyes, mouth and genitals',
  detail: true,
  fields: [
    {
      id: f('eye_findings'), label: 'Eye findings', kind: 'multiselect',
      options: [
        { value: 'none_seen', label: 'Looked: no involvement' },
        { value: 'conjunctivitis', label: 'Conjunctivitis' },
        { value: 'pseudomembrane', label: 'Pseudomembrane', flag: 'red', flagReason: 'Pseudomembrane: daily ophthalmology care to prevent scarring.' },
        { value: 'epithelial_defect', label: 'Corneal or conjunctival epithelial defect (fluorescein)', flag: 'red', flagReason: 'Epithelial defect: ophthalmology today.' },
        { value: 'lid_margin', label: 'Lid margin ulceration', flag: 'amber', flagReason: 'Lid margin involvement predicts long-term eye problems.' },
      ],
    },
    {
      id: f('ophthalmology'), label: 'Ophthalmology', kind: 'select',
      options: [
        { value: 'seen', label: 'Seen' }, { value: 'today', label: 'Asked to see today' },
        { value: 'not_available', label: 'Not available here', flag: 'amber', flagReason: 'No ophthalmology here: transfer or teleconsult; eye care meanwhile.' },
      ],
    },
    { id: f('eating'), label: 'Able to eat and drink', kind: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'soft', label: 'Soft food only' }, { value: 'no', label: 'No: too painful', flag: 'amber', flagReason: 'Not eating: nasogastric feeding.' }] },
    { id: f('passing_urine'), label: 'Passing urine', kind: 'select', options: [{ value: 'yes', label: 'Yes, without trouble' }, { value: 'painful', label: 'Painful or difficult', flag: 'amber', flagReason: 'Painful voiding: urinary catheter.' }, { value: 'retention', label: 'Retention', flag: 'red', flagReason: 'Urinary retention: catheter now.' }] },
  ],
};

const FLUIDS: EncounterSection = {
  id: f('care'),
  title: 'Fluids and infection watch',
  detail: true,
  fields: [
    { id: f('urine_output'), label: 'Urine output (last 6 hours)', kind: 'number', unit: 'mL/kg/h', min: 0, max: 10, numericFlags: [{ op: '<', value: 0.5, level: 'amber', reason: 'Urine under 0.5 mL/kg/h: more IV fluid.' }] },
    {
      id: f('infection_signs'), label: 'Signs of infection', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None' },
        { value: 'fever', label: 'New fever or low temperature' },
        { value: 'pus', label: 'Pus or a new smell from the skin' },
        { value: 'confusion', label: 'Confusion, falling blood pressure or reduced urine', flag: 'red', flagReason: 'Possible sepsis: blood cultures and IV antibiotics now.' },
      ],
    },
  ],
};

const SEQUELAE: EncounterSection = {
  id: f('sequelae_section'),
  title: 'After SJS / TEN',
  detail: true,
  fields: [
    {
      id: f('sequelae'), label: 'Lasting problems', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None' },
        { value: 'dry_eye', label: 'Dry, painful or light-sensitive eyes', flag: 'amber', flagReason: 'Eye sequelae: ophthalmology follow-up.' },
        { value: 'vision', label: 'Reduced vision', flag: 'red', flagReason: 'Reduced vision: ophthalmology soon.' },
        { value: 'strictures', label: 'Swallowing, urethral or vaginal narrowing', flag: 'amber', flagReason: 'Strictures: ENT/gastro, urology or gynaecology.' },
        { value: 'nails_hair', label: 'Nail or hair loss' },
        { value: 'pigment', label: 'Patchy pigmentation' },
        { value: 'mood', label: 'Low mood, anxiety or nightmares', flag: 'amber', flagReason: 'Psychological sequelae are common: offer support.' },
      ],
    },
  ],
};

const FU_STATUS: EncounterSection = {
  id: f('fu_status'),
  title: 'Skin and mucosa today',
  intent: 'Progression, healing and the mucosal sites at every review.',
  fields: [
    STATUS.fields.find(x => x.id === f('bsa_detached'))!,
    STATUS.fields.find(x => x.id === f('progression'))!,
    { id: f('reepithelialised'), label: 'Re-epithelialised (% of the detached area)', kind: 'number', unit: '%', min: 0, max: 100 },
    STATUS.fields.find(x => x.id === f('mucosa'))!,
    STATUS.fields.find(x => x.id === f('heart_rate'))!,
  ],
};

// ── SCORTEN (complete, from the numbers) ────────────────────────────────────

export interface ScortenValues { age: number | null; malignancy: boolean | null; heartRate: number | null; bsa: number | null; urea: number | null; bicarbonate: number | null; glucose: number | null }

/** Each SCORTEN item: true (scores 1), false, or null when the value is missing. */
export function scortenParts(v: ScortenValues): Record<keyof ScortenValues, boolean | null> {
  const m = <T,>(x: T | null, fn: (x: T) => boolean) => (x == null ? null : fn(x));
  return {
    age: m(v.age, x => x >= 40), malignancy: v.malignancy, heartRate: m(v.heartRate, x => x >= 120), bsa: m(v.bsa, x => x > 10),
    urea: m(v.urea, x => x > 10), bicarbonate: m(v.bicarbonate, x => x < 20), glucose: m(v.glucose, x => x > 14),
  };
}
const SCORTEN_LABELS: Record<keyof ScortenValues, string> = {
  age: 'Age (record the date of birth)', malignancy: 'Active cancer', heartRate: 'Heart rate', bsa: 'Detached skin %', urea: 'Urea', bicarbonate: 'Bicarbonate', glucose: 'Glucose',
};

export const scortenValues = (a: EncounterAnswers, age: number | null): ScortenValues => ({
  age, malignancy: a[f('malignancy')] === 'yes' ? true : a[f('malignancy')] === 'no' ? false : null,
  heartRate: numOf(a, f('heart_rate')), bsa: bsaOf(a), urea: numOf(a, f('urea')), bicarbonate: numOf(a, f('bicarbonate')),
  glucose: numOf(a, f('glucose')) ?? numOf(a, 'core.glucose'),
});

export const scortenScore: ScoreRule = ({ phase, answers, patient }): ComputedScore | null => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return null;
  const parts = scortenParts(scortenValues(answers, patient.ageYears));
  const keys = Object.keys(parts) as (keyof ScortenValues)[];
  const missing = keys.filter(k => parts[k] == null).map(k => SCORTEN_LABELS[k]);
  const base = { id: f('scorten'), name: 'SCORTEN', abbreviation: 'SCORTEN', max: 7, source: 'Bastuji-Garin S et al. J Invest Dermatol 2000;115:149-153' };
  if (missing.length === keys.length) return null;
  if (missing.length) return { ...base, total: null, band: null, incomplete: missing };
  const total = keys.filter(k => parts[k]).length;
  const level = total <= 1 ? 'low' : total === 2 ? 'moderate' : total === 3 ? 'high' : 'very_high';
  return {
    ...base, total, incomplete: [],
    band: { label: `SCORTEN ${total}: predicted mortality ${SCORTEN_MORTALITY[total]}`, level, interpretation: 'Calculate within 24 hours of admission and again on day 3. It guides the level of care and counselling; every SJS / TEN is admitted whatever the score.' },
    ...(total >= 3 ? { flag: { level: 'red' as const, reason: `SCORTEN ${total}: ICU or burns unit care (BAD 2016).` } } : {}),
  };
};

// ── ALDEN for the main suspect drug (Sassolas 2010) ─────────────────────────

export interface AldenInput { onsetDays: number | null; status: string | null; previous: string | null; notoriety: 'strong' | 'associated' | 'suspected' | 'unknown' | null; otherSuspect: boolean | null }

/** Points per ALDEN criterion; null when its answer is missing. */
export function aldenParts(x: AldenInput): Record<'delay' | 'present' | 'rechallenge' | 'dechallenge' | 'notoriety' | 'other', number | null> {
  const prior = x.previous === 'same_drug_same_reaction' || x.previous === 'similar';
  const delay = x.onsetDays == null ? null
    : prior ? (x.onsetDays >= 1 && x.onsetDays <= 4 ? 3 : x.onsetDays >= 5 && x.onsetDays <= 56 ? 1 : x.onsetDays === 0 ? -3 : -1)
      : x.onsetDays >= 5 && x.onsetDays <= 28 ? 3 : x.onsetDays >= 29 && x.onsetDays <= 56 ? 2 : x.onsetDays >= 1 && x.onsetDays <= 4 ? 1 : x.onsetDays === 0 ? -3 : -1;
  const present = x.status == null ? null : x.status === 'stopped_long_before' ? -3 : 0;
  const rechallenge = x.previous == null ? null : { same_drug_same_reaction: 4, similar: 2, other_reaction: 1, none_known: 0, taken_safely: -2 }[x.previous] ?? 0;
  const dechallenge = x.status == null ? null : 0;
  const notoriety = x.notoriety == null ? null : { strong: 3, associated: 2, suspected: 1, unknown: 0 }[x.notoriety];
  const other = x.otherSuspect == null ? null : x.otherSuspect ? -1 : 0;
  return { delay, present, rechallenge, dechallenge, notoriety, other };
}

export const aldenBand = (t: number) => (t < 0 ? 'very unlikely' : t <= 1 ? 'unlikely' : t <= 3 ? 'possible' : t <= 5 ? 'probable' : 'very probable');

const NOTORIETY_RANK = { strong: 3, associated: 2, suspected: 1, unknown: 0 } as const;

export const aldenScore: ScoreRule = ({ phase, answers }): ComputedScore | null => {
  if (phase !== 'wound_review') return null;
  const c = readCulprit(answers, ID);
  if (!c.groups.length && c.onsetDays == null) return null;
  const known = c.groups.filter(g => g !== 'unknown');
  const notoriety = known.length
    ? known.map(g => CULPRIT_GROUPS[g].notoriety).sort((p, q) => NOTORIETY_RANK[q] - NOTORIETY_RANK[p])[0]
    : null;
  const other = answers[f('other_suspect')];
  const parts = aldenParts({ onsetDays: c.onsetDays, status: c.status, previous: c.previous, notoriety, otherSuspect: other === 'yes' ? true : other === 'no' ? false : null });
  const labels: Record<keyof typeof parts, string> = { delay: 'Days from first dose to onset', present: 'The drug now', rechallenge: 'Earlier reactions', dechallenge: 'The drug now', notoriety: 'Suspected drug', other: 'Another equally likely drug' };
  const missing = [...new Set((Object.keys(parts) as (keyof typeof parts)[]).filter(k => parts[k] == null).map(k => labels[k]))];
  const base = { id: f('alden'), name: 'ALDEN (drug causality in SJS/TEN)', abbreviation: 'ALDEN', max: 10, source: 'Sassolas B et al. Clin Pharmacol Ther 2010;88:60-68' };
  if (missing.length) return { ...base, total: null, band: null, incomplete: missing };
  const total = Object.values(parts).reduce<number>((t, p) => t + (p ?? 0), 0);
  const band = aldenBand(total);
  return { ...base, total, incomplete: [], band: { label: `ALDEN ${total}: ${band} culprit`, level: total >= 4 ? 'high' : total >= 2 ? 'moderate' : 'low', interpretation: 'For the main suspect drug. Score each other suspect drug the same way; the drug with the highest score is the likeliest culprit. Never re-challenge.' } };
};

// ── Rules ───────────────────────────────────────────────────────────────────

const AT = (ph: PlanContext['phase']) => ph === 'wound_review' || ph === 'follow_up';
const mucosa = (a: EncounterAnswers) => chosen(a, f('mucosa'));

const careSetting: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const bsa = bsaOf(a);
  const scorten = ctx.scores[f('scorten')]?.total ?? null;
  const lines: RuleLine[] = [];
  if (isOneOf(a, f('care_setting'), 'outpatient')) lines.push(L('Admit: every patient with SJS or TEN is admitted, whatever the size', why('SJS/TEN'), 'urgent'));
  if (bsa == null) lines.push(L('Record the % of detached or detachable skin: it sets the level of care, the fluids and the SCORTEN', why('Detached skin not recorded'), 'urgent'));
  else if (bsa > 10 || (scorten != null && scorten >= 3)) {
    lines.push(L(`Burns unit or ICU-level care with barrier nursing${bsa > 10 ? ` (${bsa}% detached)` : ''}${scorten != null && scorten >= 3 ? `; SCORTEN ${scorten}` : ''}; transfer if not available here`, why('Over 10% detached or SCORTEN 3 or more'), 'urgent'));
  } else lines.push(L('Side room with barrier nursing; a single named team (dermatology or plastic surgery) leads, with the others called in', why('SJS under 10%')));
  if (mucosa(a).includes('airway')) lines.push(L('Airway or bronchial involvement: anaesthetics / ICU now; oxygen saturation continuously; chest X-ray', why('Respiratory involvement'), 'urgent'));
  return { problem: { treatment: lines } };
};

const skinCare: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  return { general: [G('Wound care and dressings',
    L('Warm room (25–28 °C) and a pressure-relieving air mattress; handle gently, no adhesive tape or ECG stickers on the skin', why('Skin care in epidermal necrolysis')),
    L('Leave detached epidermis in place as a natural dressing; pierce tense blisters and let the fluid out, keeping the roof', why('Skin care in epidermal necrolysis')),
    L('Non-adherent dressings (soft silicone or petrolatum-impregnated gauze) on raw areas; white soft paraffin over the whole skin', why('Skin care in epidermal necrolysis')),
    L('No silver sulfadiazine or any other sulfonamide product on the skin', why('Sulfonamides can cause SJS/TEN'), 'urgent'),
  )] };
};

const mucosalCare: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const m = mucosa(a);
  const sex = ctx.patient.sex;
  const lines: RuleLine[] = [];
  const refs: RuleLine[] = [];
  if (!m.length) lines.push(L('Examine the eyes, mouth and genitals and record them: mucosal damage scars if it is missed', why('Mucosa not recorded'), 'urgent'));
  if (m.includes('eyes') || hasAny(a, f('eye_findings'), 'conjunctivitis', 'pseudomembrane', 'epithelial_defect', 'lid_margin')) {
    refs.push(L(isOneOf(a, f('ophthalmology'), 'seen') ? 'Ophthalmology review daily while the eyes are involved' : 'Ophthalmology review today (within 24 hours), then daily while the eyes are involved', why('Eye involvement'), 'urgent'));
    lines.push(L('Preservative-free lubricant eye drops every 2 hours; clean the lids daily and break early adhesions with a glass rod as the ophthalmologist directs', why('Eye care')));
  } else if (m.length && !m.includes('eyes')) lines.push(L('Eyes not involved today: check them every day — eye involvement can start late', why('Eye surveillance')));
  if (m.includes('mouth')) {
    lines.push(L('White soft paraffin to the lips every 2 hours; anti-inflammatory mouthwash (benzydamine) and an antiseptic mouthwash (chlorhexidine 0.2%) twice daily; swab for candida and herpes simplex', why('Oral care')));
  }
  if (m.includes('genital')) {
    if (sex !== 'male') refs.push(L('Gynaecology review: white soft paraffin, a potent topical steroid to the vulva and vagina, and a vaginal dilator or mould to prevent adhesions and narrowing', why('Vulvovaginal involvement'), 'urgent'));
    if (sex !== 'female') refs.push(L('Urology review: white soft paraffin; urinary catheter if voiding is painful or the urethra is involved, to prevent strictures', why('Urogenital involvement')));
  }
  if (isOneOf(a, f('passing_urine'), 'painful', 'retention')) lines.push(L('Urinary catheter now (silicone), and measure urine hourly', why('Painful voiding or retention'), isOneOf(a, f('passing_urine'), 'retention') ? 'urgent' : undefined));
  return { problem: { treatment: lines, referrals: refs } };
};

const infectionWatch: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const sepsis = hasAny(a, f('infection_signs'), 'confusion', 'fever', 'pus');
  return { general: [G('Antibiotic prophylaxis and infection',
    L('No prophylactic antibiotics: the decision is not to give them (they add drug exposure and resistance); treat only infection that is found', why('Infection in SJS/TEN')),
    L('Skin swabs from three raw areas every 48 hours; blood cultures with any fever, low temperature or deterioration', why('Infection surveillance')),
    ...(sepsis ? [L('Signs of infection: blood cultures now, then IV antibiotics chosen with microbiology to cover Staphylococcus aureus and Pseudomonas, avoiding the culprit and its family', why('Suspected infection'), 'urgent')] : []),
  )] };
};

const specialist: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  return { problem: {
    referrals: [L('Dermatology review today: confirm the diagnosis (skin biopsy for histology), and decide on immunomodulation — ciclosporin (3 mg/kg/day for 7–10 days) has the best supporting evidence; steroids or IVIG only by specialist decision', why('Specialist-led treatment'), 'urgent')],
    investigations: [L('FBC, U&E, LFT, glucose, bicarbonate, CRP, magnesium and phosphate; chest X-ray; SCORTEN today and on day 3', why('Admission work-up'))],
    monitoring: [L('Fluid balance with hourly urine output; daily weight, SCORTEN on day 3, the % detached and photographs of the skin every day', why('Daily monitoring'))],
  }, comorbidities: [{ condition: 'Stomach protection', actions: [L('Omeprazole 20 mg once daily while in high-dependency care or unable to eat (stress ulcer protection)', why('Stress ulcer prophylaxis'))] }] };
};

const lateCare: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up') return null;
  const s = chosen(ctx.answers, f('sequelae'));
  const lines: RuleLine[] = [L('Ask about the eyes, swallowing, passing urine, the genitals, nails, skin colour and mood at every visit after discharge', why('Long-term sequelae'))];
  if (s.includes('dry_eye') || s.includes('vision')) lines.push(L('Ophthalmology follow-up for dry eye, lid scarring and vision', why('Eye sequelae'), s.includes('vision') ? 'urgent' : undefined));
  if (s.includes('strictures')) lines.push(L('Refer the stricture: ENT / gastroenterology (oesophagus), urology (urethra) or gynaecology (vagina)', why('Strictures after SJS/TEN')));
  if (s.includes('mood')) lines.push(L('Offer psychological support: anxiety, low mood and post-traumatic symptoms are common after SJS/TEN', why('Psychological sequelae')));
  return { problem: { referrals: lines } };
};

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' ? { counselling: [
  P('SJS / TEN', 'This is a severe reaction to a medicine that makes the skin and the lining of the eyes, mouth and genitals peel. Stopping the medicine stops it getting worse; the skin usually grows back over 2 to 3 weeks. The eyes need special care to protect your sight.', why('Patient information')),
  P('Your family', 'Close relatives may react to the same medicine: tell them its name so they can avoid it.', why('Family advice')),
] } : null);

const NOT_HEALING_ALERT: PlanRule = ctx => (ctx.phase === 'follow_up' && isOneOf(ctx.answers, f('progression'), 'spreading')
  ? { problem: { treatment: [L('Still spreading at a follow-up: look again for a drug still being given (check the chart, the injections and any remedy), and for infection', why('New spread'), 'urgent')] } } : null);

// ── Fluids and nutrition (condition hooks) ──────────────────────────────────

/** IV fluids for a large detachment, set below the burns volume (BAD 2016: less than predicted by the Parkland formula). */
export const sjsHydration = (ctx: PlanContext, i: ConditionInputs): RuleLine[] | null => {
  if (ctx.phase !== 'wound_review') return null;
  const bsa = bsaOf(ctx.answers);
  const poorIntake = i.intake === 'nil' || isOneOf(ctx.answers, f('eating'), 'no');
  if ((bsa == null || bsa < 10) && !poorIntake) return null;
  const lines: RuleLine[] = [];
  if (bsa != null && bsa >= 10 && i.weightKg != null) {
    const ml = Math.round(2 * i.weightKg * bsa / 50) * 50;
    lines.push(L(`IV crystalloid: starting estimate about ${ml} mL over the first 24 hours (2 mL/kg per % detached, ${i.weightKg} kg × ${bsa}%), given evenly and adjusted hourly to a urine output of 0.5–1 mL/kg/h; this is less than a burn of the same size needs — too much fluid causes lung and skin oedema`, why('Fluids in epidermal necrolysis'), 'urgent'));
  } else if (bsa != null && bsa >= 10) {
    lines.push(L('Weigh the patient: the IV fluid estimate is set per kg', 'No weight recorded', 'urgent'));
  }
  if (poorIntake) lines.push(L('Not eating or drinking because of mouth pain: IV maintenance fluid until the nasogastric feed is running', why('Poor oral intake')));
  return lines.length ? lines : null;
};

export const sjsNutrition = (ctx: PlanContext, i: ConditionInputs): ConditionNutritionTargets | null => {
  if (i.weightKg == null) return null;
  const a = ctx.answers;
  const recovery = ctx.phase === 'follow_up' || isOneOf(a, f('progression'), 'healing');
  const kcal: [number, number] = recovery ? [25, 30] : [20, 25];
  const kidney45 = i.kidney === 'ckd_4_5';
  const pr = kidney45 ? BURN_CKD_PROTEIN_G_PER_KG : { low: 1.5, high: 2.0 };
  const bsa = bsaOf(a);
  const mouth = mucosa(a).includes('mouth') || mucosa(a).includes('gut');
  const withheld = (bsa != null && bsa >= 10) || isOneOf(a, f('eating'), 'no')
    ? 'the dietitian plans the feed: nasogastric feeding from day 1 if eating is not enough (mouth and gut involvement), rising as the skin heals.'
    : null;
  return {
    kcal: [Math.round(i.weightKg * kcal[0]), Math.round(i.weightKg * kcal[1])],
    proteinG: [Math.round(i.weightKg * pr.low), Math.round(i.weightKg * pr.high)],
    why: why(`Epidermal necrolysis (${i.weightKg} kg): ${kcal[0]}–${kcal[1]} kcal/kg in the ${recovery ? 'recovery' : 'acute'} phase and protein ${pr.low}–${pr.high} g/kg${mouth ? '; soft or liquid food while the mouth is raw' : ''}${kidney45 ? `. ${WOUND_CKD_WARNING}` : ''}`),
    withheld,
  };
};

// ── Must not miss ─────────────────────────────────────────────────────────

export const SJS_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'ssss', diagnosis: 'Staphylococcal scalded skin syndrome', ask: 'a child (or adult with kidney failure), no mucosal involvement, a very superficial split, a staphylococcal source?',
    ifSuspected: 'Swab the source; skin biopsy or frozen section (subcorneal split); IV anti-staphylococcal antibiotic' },
  { id: 'dress', diagnosis: 'DRESS', ask: 'facial swelling, fever, enlarged nodes, eosinophilia or abnormal liver tests, starting 2–8 weeks after the drug?',
    ifSuspected: 'FBC with eosinophils, LFT, U&E, urine protein; RegiSCAR score (drug reaction review); dermatology today' },
  { id: 'agep', diagnosis: 'Acute generalised exanthematous pustulosis', ask: 'many small sterile pustules on red skin, starting within days of a drug (often an antibiotic)?',
    ifSuspected: 'Swab a pustule to exclude infection; skin biopsy; usually settles within 2 weeks of stopping the drug' },
  { id: 'bullous', diagnosis: 'Pemphigus or bullous pemphigoid', ask: 'an older patient, tense or chronic blisters, no clear culprit drug, weeks of itching first?',
    ifSuspected: 'Skin biopsy for histology and direct immunofluorescence; dermatology' },
  { id: 'gvhd', diagnosis: 'Graft-versus-host disease', ask: 'a recent bone marrow or stem cell transplant, or a blood transfusion in an immunosuppressed patient?',
    ifSuspected: 'Transplant team now; skin biopsy' },
  { id: 'burns', diagnosis: 'A burn or scald', ask: 'any history of heat, chemical or hot water contact, or a pattern that follows a splash or contact?',
    ifSuspected: 'Manage as a burn (Burns review); safeguarding if the history does not fit' },
  { id: 'mirm', diagnosis: 'Mycoplasma-induced rash and mucositis (MIRM)', ask: 'a child or young adult with a cough or chest infection before the rash, severe mucositis and little skin involvement?',
    ifSuspected: 'Mycoplasma serology or PCR and a chest X-ray; macrolide treatment with paediatrics or medicine' },
];

// ── Diagnoses ───────────────────────────────────────────────────────────────

export function sjsDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const c = classOf(bsaOf(ctx.answers));
  const code = c === 'sjs' ? 'L51.1' : c === 'overlap' ? 'L51.3' : c === 'ten' ? 'L51.2' : undefined;
  return [
    code ? { problem: 'SJS / TEN', code, primary: true, why: c === 'sjs' ? 'Stevens-Johnson syndrome (under 10% detached)' : c === 'overlap' ? 'SJS/TEN overlap (10–30% detached)' : 'Toxic epidermal necrolysis (over 30% detached)' }
      : { problem: 'SJS / TEN', primary: true, why: 'record the % of detached skin (SJS under 10%, overlap 10–30%, TEN over 30%)' },
    ...adverseEffectDiagnoses(ctx, ID),
  ];
}

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Stevens-Johnson syndrome / TEN review',
  summary: 'Stevens-Johnson syndrome and toxic epidermal necrolysis: culprit drug (ALDEN) stopped, SCORTEN, level of care, eyes, mouth, genitals and airway, skin care without sulfonamides, fluids below the burns volume, feeding, infection surveillance and long-term follow-up.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'SJS / TEN',
  basis: [
    'UK guidelines for the management of Stevens-Johnson syndrome/toxic epidermal necrolysis in adults 2016 (Creamer D et al., Br J Dermatol 2016)',
    'Bastuji-Garin S et al. SCORTEN. J Invest Dermatol 2000',
    'Sassolas B et al. ALDEN. Clin Pharmacol Ther 2010; EuroSCAR (Mockenhaupt M et al. J Invest Dermatol 2008)',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [STATUS, culpritSection(ID), LABS, EYES, FLUIDS],
    follow_up: [FU_STATUS, EYES, FLUIDS, LABS, SEQUELAE],
  },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('malignancy'), f('culprit_group'), f('culprit_name'), f('onset_days'), f('previous_reaction')],
  avoidNsaids: () => 'NSAIDs can themselves cause SJS/TEN, and the kidneys are at risk from fluid loss (BAD 2016)',
  scores: [scortenScore, aldenScore],
  planRules: [
    ctx => ((ctx.phase === 'wound_review' || ctx.phase === 'follow_up') ? { problem: { goals: [L('Stop the culprit drug, care for the skin and mucosa as for a burn, prevent infection and eye damage, and record the allergy for life', why('Goals of care'))] } } : null),
    ctx => culpritPlan(ctx, ID, true),
    careSetting, skinCare, mucosalCare, infectionWatch, specialist, lateCare, counselling, NOT_HEALING_ALERT,
  ],
  followUp: {
    wound_review: [{ when: 'Daily while admitted', purpose: 'Spread, mucosa, fluids, infection and SCORTEN on day 3' }],
    follow_up: [
      { when: 'Daily', schedule: { kind: 'ward' }, purpose: 'Spread, mucosa, fluids and infection while admitted' },
      { when: '2–4 weeks after discharge', schedule: { kind: 'once', startDay: 14, from: 'discharge' }, purpose: 'Eyes, mucosal strictures, skin, nails and mood; allergy card checked' },
    ],
  },
  handoffs: [
    { label: 'Burns review (fluids and dressings for a large detachment)', moduleId: 'burns_review', targetPhase: 'wound_review', phases: ['wound_review'], when: 'Burns-unit style care for over 10% detachment' },
    { label: 'Wound monitor (daily photographs)', route: '/wound-monitor', phases: ['wound_review', 'follow_up'], when: 'Photograph the skin every day' },
    { label: 'Drug reaction review', moduleId: 'drug_reaction_review', targetPhase: 'wound_review', phases: ['wound_review'], when: 'When the picture is DRESS, AGEP or a milder reaction instead' },
  ],
};

export const sjsTenReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Stevens-Johnson syndrome / TEN',
  phases: ['wound_review', 'follow_up'],
  diagnoses: sjsDiagnoses,
  largeOrDeepWound: ctx => (bsaOf(ctx.answers) ?? 0) >= 10,
  heavyExudate: ctx => (bsaOf(ctx.answers) ?? 0) >= 10,
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin'),
  hydrationOverride: sjsHydration,
  nutritionTargets: sjsNutrition,
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('bsa_detached'), f('skin_signs'), f('mucosa'), f('progression'), f('heart_rate'), f('malignancy'), f('culprit_group'), f('culprit_status'),
      f('onset_days'), f('previous_reaction'), f('urea'), f('bicarbonate'), f('glucose'), f('eye_findings'), f('care_setting'), f('antibiotic_allergy')],
    follow_up: [f('bsa_detached'), f('progression'), f('mucosa'), f('eye_findings'), f('infection_signs'), f('care_setting')],
  },
  mustNotMiss: { wound_review: SJS_MUST_NOT_MISS, follow_up: SJS_MUST_NOT_MISS.filter(m => m.id === 'dress' || m.id === 'bullous') },
  wholePatient: true,
});

/** For tests. */
export const SJS_IDS = { bsa: f('bsa_detached'), mucosa: f('mucosa') };
