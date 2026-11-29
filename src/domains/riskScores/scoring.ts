/**
 * Caprini and Braden for the clerking, the ward round and every other capture
 * point: the bands, and the items prefilled from what the clerking already
 * knows. Pure. The totals come from the existing engines (the /calculators
 * hub's computeDvt, riskCalculators.scoreBraden): nothing is re-scored here.
 *
 * BANDS (the hub's, which the owner has already seen in /calculators):
 *   Caprini  0 very low · 1–2 low · 3–4 moderate · 5–8 high · 9+ very high
 *   Braden   19–23 no risk · 15–18 mild · 13–14 moderate · 10–12 high · ≤9 very high
 *
 * PREFILL is a suggestion: every prefilled item is listed with the reason, and
 * the clinician unticks what is not so. Nothing unknown is ticked; a Braden
 * subscale the clerking says nothing about stays unscored.
 */
import { computeDvt, NO_DVT_FLAGS, type DvtFlags } from '../calculators/engine/hub/dvt';
import { scoreBraden } from '../clinician-assistant/services/riskCalculators';
import type { ClerkingData } from '../clinical/clerking/types';
import type { PatientContext } from '../clinical/clerking/engine';
import { bmiOf } from '../clinical/clerking/engine';
import { patientFacts } from '../clinical/clerkingPlan/facts';
import type { BradenBand, CapriniBand, RiskBand, RiskScoreType } from './records';

// ── Bands ──────────────────────────────────────────────────────────────────

export const CAPRINI_BAND_LABEL: Record<CapriniBand, string> = {
  very_low: 'very low', low: 'low', moderate: 'moderate', high: 'high', very_high: 'very high',
};
export const BRADEN_BAND_LABEL: Record<BradenBand, string> = {
  no_risk: 'no risk', mild: 'mild risk', moderate: 'moderate risk', high: 'high risk', very_high: 'very high risk',
};

export function capriniBand(score: number): CapriniBand {
  if (score <= 0) return 'very_low';
  if (score <= 2) return 'low';
  if (score <= 4) return 'moderate';
  if (score <= 8) return 'high';
  return 'very_high';
}

export function bradenBand(score: number): BradenBand {
  if (score >= 19) return 'no_risk';
  if (score >= 15) return 'mild';
  if (score >= 13) return 'moderate';
  if (score >= 10) return 'high';
  return 'very_high';
}

export function bandOf(type: RiskScoreType, score: number): RiskBand {
  return type === 'caprini' ? capriniBand(score) : bradenBand(score);
}

export function bandLabel(type: RiskScoreType, band: RiskBand | string | undefined): string {
  if (!band) return '';
  return type === 'caprini' ? CAPRINI_BAND_LABEL[band as CapriniBand] ?? band : BRADEN_BAND_LABEL[band as BradenBand] ?? band;
}

/** Severity rank: 0 none … 4 worst, for either scale (so a change can be called better or worse). */
export function bandRank(type: RiskScoreType, band: RiskBand | string): number {
  const order: string[] = type === 'caprini'
    ? ['very_low', 'low', 'moderate', 'high', 'very_high']
    : ['no_risk', 'mild', 'moderate', 'high', 'very_high'];
  return Math.max(0, order.indexOf(band));
}

/** The CalculatorResult.riskLevel vocabulary (the cloud CHECK: low / moderate / high / very_high / critical). */
export function riskLevelOf(type: RiskScoreType, band: RiskBand): 'low' | 'moderate' | 'high' | 'very_high' {
  if (type === 'caprini') return band === 'very_low' || band === 'low' ? 'low' : band as 'moderate' | 'high' | 'very_high';
  return band === 'no_risk' || band === 'mild' ? 'low' : band as 'moderate' | 'high' | 'very_high';
}

// ── Caprini ────────────────────────────────────────────────────────────────

export type CapriniFlagKey = keyof DvtFlags;

/** The Caprini items the clerking shows, in the hub's order, with their points. */
export const CAPRINI_ITEMS: Array<{ key: CapriniFlagKey; label: string; points: number }> = [
  { key: 'minorSurgery', label: 'Minor surgery planned', points: 1 },
  { key: 'majorSurgery', label: 'Major surgery > 45 min planned', points: 2 },
  { key: 'bmi30Plus', label: 'BMI over 30', points: 1 },
  { key: 'swollenLegs', label: 'Swollen legs (current)', points: 1 },
  { key: 'varicoseVeins', label: 'Varicose veins', points: 1 },
  { key: 'pregnancy', label: 'Pregnant', points: 1 },
  { key: 'postpartum', label: 'Postpartum (under 1 month)', points: 1 },
  { key: 'ocp', label: 'Oestrogen contraception / HRT', points: 1 },
  { key: 'bedrest', label: 'Medical patient on bed rest', points: 1 },
  { key: 'sepsis', label: 'Sepsis (under 1 month)', points: 1 },
  { key: 'lungDisease', label: 'Serious lung disease (incl. pneumonia, COPD)', points: 1 },
  { key: 'mi', label: 'Acute myocardial infarction', points: 1 },
  { key: 'chf', label: 'Heart failure (under 1 month)', points: 1 },
  { key: 'inflammatory', label: 'Inflammatory bowel disease', points: 1 },
  { key: 'plasterCast', label: 'Plaster cast / brace', points: 1 },
  { key: 'centralLine', label: 'Central venous access', points: 2 },
  { key: 'bedridden', label: 'Confined to bed > 72 hours', points: 2 },
  { key: 'paralysis', label: 'Paralysis / paresis', points: 2 },
  { key: 'cancer', label: 'Malignancy (current or within 6 months)', points: 2 },
  { key: 'chemotherapy', label: 'On chemotherapy', points: 1 },
  { key: 'previousDVT', label: 'Previous DVT / PE', points: 3 },
  { key: 'familyHistory', label: 'Family history of thrombosis', points: 3 },
  { key: 'thrombophilia', label: 'Known thrombophilia', points: 3 },
  { key: 'heparinThrombocytopenia', label: 'Heparin-induced thrombocytopenia', points: 3 },
  { key: 'stroke', label: 'Stroke (under 1 month)', points: 5 },
  { key: 'hipPelvisFracture', label: 'Hip, pelvis or leg fracture', points: 5 },
  { key: 'acuteSpinal', label: 'Acute spinal cord injury', points: 5 },
];

export type CapriniTicks = Partial<Record<CapriniFlagKey, boolean>>;

export interface CapriniPrefill {
  ticks: CapriniTicks;
  /** Why each prefilled item was ticked. */
  reasons: Partial<Record<CapriniFlagKey, string>>;
}

/** The operation the patient is booked for, when there is one (from the surgeries store). */
export interface PlannedOperation { category?: 'minor' | 'intermediate' | 'major' | 'super_major'; name?: string }

const asList = (v: unknown): string[] => (v == null || v === '' ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);

/** One answer wherever the clerking holds it: a complaint's history, then the examination sections. */
function answerOf(data: ClerkingData, id: string): unknown {
  for (const c of data.complaints) if (c.answers?.[id] !== undefined) return c.answers[id];
  for (const sec of Object.values(data.exam || {})) if (sec && (sec as Record<string, unknown>)[id] !== undefined) return (sec as Record<string, unknown>)[id];
  return undefined;
}

/** Caprini items the clerking already answers. */
export function capriniPrefill(data: ClerkingData, ctx: PatientContext, planned?: PlannedOperation | null): CapriniPrefill {
  const ticks: CapriniTicks = {};
  const reasons: CapriniPrefill['reasons'] = {};
  const tick = (k: CapriniFlagKey, why: string) => { ticks[k] = true; reasons[k] = why; };
  const h = data.history || {};
  const pmh = h.pmh || {};
  const yes = (id: string) => pmh[id]?.status === 'Yes';
  const f = patientFacts({ data, ctx });
  const meds = data.medications.map(m => `${m.name} ${m.indication || ''}`.toLowerCase()).join(' | ');

  const bmi = bmiOf(data);
  if (bmi != null && bmi > 30) tick('bmi30Plus', `BMI ${bmi.toFixed(1)}`);
  else if (yes('obesity')) tick('bmi30Plus', 'Obesity in the past history');
  if (asList(answerOf(data, 'vasc_varicose')).includes('Yes')) tick('varicoseVeins', 'Varicose veins on examination');
  if (h.gyn?.pregnancy_possible === 'Pregnancy confirmed') tick('pregnancy', 'Pregnancy confirmed');
  if (h.gyn?.contraception === 'Combined pill (oestrogen — VTE risk)') tick('ocp', 'Combined oral contraceptive');
  else if (/\b(hrt|oestrogen|estrogen|estradiol|oestradiol|microgynon|combined pill)\b/.test(meds)) tick('ocp', 'Oestrogen in the drug history');
  if (h.social?.mobility === 'Bed-bound') tick('bedridden', 'Bed-bound (social history)');
  if (f.sepsis) tick('sepsis', 'Fever with tachycardia, hypotension or altered consciousness');
  if (yes('asthma_copd')) tick('lungDisease', 'Asthma / COPD in the past history — untick if mild asthma');
  if (yes('cancer')) {
    tick('cancer', 'Cancer in the past history — untick if treated more than 6 months ago and in remission');
    if (asList(pmh.cancer?.treatment).includes('Chemotherapy')) tick('chemotherapy', 'Chemotherapy in the cancer history');
  }
  if (yes('thromboembolism')) tick('previousDVT', 'Previous DVT / PE');
  if (asList(h.family?.family_conditions).includes('Blood clots')) tick('familyHistory', 'Blood clots in close relatives');
  if (planned?.category) {
    if (planned.category === 'minor') tick('minorSurgery', `Booked: ${planned.name || 'minor operation'}`);
    else tick('majorSurgery', `Booked: ${planned.name || `${planned.category.replace('_', '-')} operation`}`);
  }
  return { ticks, reasons };
}

export interface CapriniScore { score: number; band: CapriniBand; items: string[] }

/** Total through the hub's computeDvt (the engine's own scoring). Null without an age. */
export function scoreCapriniTicks(ageYears: number | null | undefined, ticks: CapriniTicks): CapriniScore | null {
  if (ageYears == null || !Number.isFinite(ageYears)) return null;
  const flags: DvtFlags = { ...NO_DVT_FLAGS };
  for (const [k, v] of Object.entries(ticks)) if (v && k in flags) flags[k as CapriniFlagKey] = true;
  // Pregnancy and postpartum are one item: keep the first.
  if (flags.pregnancy && flags.postpartum) flags.postpartum = false;
  // Chemotherapy is scored only with malignancy (the engine's rule).
  const r = computeDvt({ age: Math.max(0, Math.min(120, Math.floor(ageYears))), flags });
  if ('errors' in r) return null;
  const items = (['5-point', '3-point', '2-point', '1-point'] as const).flatMap(k => r.result.scoreBreakdown[k]);
  return { score: r.result.score, band: capriniBand(r.result.score), items };
}

// ── Braden ─────────────────────────────────────────────────────────────────

export const BRADEN_KEYS = ['sensoryPerception', 'moisture', 'activity', 'mobility', 'nutrition', 'frictionShear'] as const;
export type BradenKey = typeof BRADEN_KEYS[number];
export type BradenScores = Partial<Record<BradenKey, number>>;

export const BRADEN_LABEL: Record<BradenKey, string> = {
  sensoryPerception: 'Sensory perception', moisture: 'Moisture', activity: 'Activity', mobility: 'Mobility', nutrition: 'Nutrition', frictionShear: 'Friction & shear',
};
export const BRADEN_MAX: Record<BradenKey, number> = { sensoryPerception: 4, moisture: 4, activity: 4, mobility: 4, nutrition: 4, frictionShear: 3 };
export const BRADEN_OPTION_LABELS: Record<BradenKey, string[]> = {
  sensoryPerception: ['Completely limited', 'Very limited', 'Slightly limited', 'No impairment'],
  moisture: ['Constantly moist', 'Very moist', 'Occasionally moist', 'Rarely moist'],
  activity: ['Bedfast', 'Chairfast', 'Walks occasionally', 'Walks frequently'],
  mobility: ['Completely immobile', 'Very limited', 'Slightly limited', 'No limitation'],
  nutrition: ['Very poor', 'Probably inadequate', 'Adequate', 'Excellent'],
  frictionShear: ['Problem', 'Potential problem', 'No apparent problem'],
};

export interface BradenPrefill { scores: BradenScores; reasons: Partial<Record<BradenKey, string>> }

/** Braden subscales the clerking already answers (mobility, consciousness, diet). Unknown stays unscored. */
export function bradenPrefill(data: ClerkingData): BradenPrefill {
  const scores: BradenScores = {};
  const reasons: BradenPrefill['reasons'] = {};
  const set = (k: BradenKey, v: number, why: string) => { scores[k] = v; reasons[k] = why; };
  const h = data.history || {};
  const mobility = h.social?.mobility;
  if (mobility === 'Independent') { set('activity', 4, 'Independent'); set('mobility', 4, 'Independent'); set('frictionShear', 3, 'Independent'); }
  else if (mobility === 'Walks with aid') { set('activity', 3, 'Walks with aid'); set('mobility', 3, 'Walks with aid'); }
  else if (mobility === 'Wheelchair') { set('activity', 2, 'Wheelchair'); set('mobility', 3, 'Wheelchair'); set('frictionShear', 2, 'Wheelchair'); }
  else if (mobility === 'Bed-bound') { set('activity', 1, 'Bed-bound'); set('mobility', 2, 'Bed-bound'); set('frictionShear', 2, 'Bed-bound'); }
  const avpu = String(data.vitals?.consciousness || '');
  if (avpu === 'Alert') set('sensoryPerception', 4, 'Alert');
  else if (avpu === 'New confusion' || avpu === 'Responds to voice') set('sensoryPerception', 3, avpu);
  else if (avpu === 'Responds to pain') set('sensoryPerception', 2, avpu);
  else if (avpu === 'Unresponsive') set('sensoryPerception', 1, avpu);
  const wasted = data.exam?.general?.nutrition === 'Wasted / cachectic';
  if (wasted) set('nutrition', 1, 'Wasted / cachectic');
  else if (h.social?.diet === 'Poor intake' || h.pmh?.malnutrition?.status === 'Yes') set('nutrition', 2, h.social?.diet === 'Poor intake' ? 'Poor intake' : 'Malnutrition / weight loss');
  else if (h.social?.diet === 'Adequate') set('nutrition', 3, 'Adequate diet');
  return { scores, reasons };
}

export interface BradenScore { score: number; band: BradenBand }

/** Total through riskCalculators.scoreBraden; null until every subscale is scored. */
export function scoreBradenScores(s: BradenScores): BradenScore | null {
  for (const k of BRADEN_KEYS) {
    const v = s[k];
    if (v == null || !Number.isInteger(v) || v < 1 || v > BRADEN_MAX[k]) return null;
  }
  const score = scoreBraden({
    sensory_perception: s.sensoryPerception, moisture: s.moisture, activity: s.activity,
    mobility: s.mobility, nutrition: s.nutrition, friction_shear: s.frictionShear,
  });
  return { score, band: bradenBand(score) };
}

export const bradenMissing = (s: BradenScores): BradenKey[] => BRADEN_KEYS.filter(k => s[k] == null);
