/**
 * Sickle cell leg ulcer engine: the owner's protocol v1.0 (protocol.ts) as
 * pure, testable rules. No React, no database.
 *
 * What it does, in the protocol's order:
 *   section 4  red flags (and "routine planning stopped" when any is present)
 *   section 5  the starred items still missing
 *   section 6  the evaluation steps: area (with its method), ABPI per leg and
 *              the compression band, bone, atypical edge, SCD activity, barriers
 *   section 7  the treatment plan as rows: problem, action, who, when, basis
 *   section 8  the measurement trend and the green / amber / red status
 *   section 9  energy and protein targets with the arithmetic, and the gates
 *   section 10 the fluid target with the arithmetic, cups and sachets
 *   section 11 after healing
 *
 * It never estimates a value it was not given: a missing value is
 * "not provided", and a target that needs it is not calculated.
 *
 * `numbers` is the flat set of figures a later drafting step must agree with
 * (stage 2 checks a drafted plan against it).
 */
import {
  ABPI_BANDS, ADULTS_ONLY_LINE, AFTER_HEALING, AFTER_HEALING_INTRO, AMBER_AT_WEEKS, AMBER_REDUCTION_PCT,
  ATYPICAL_BIOPSY, BARRIERS, BLOOD_TESTS, BONE_WORKUP, COMPRESSION, CUP_ML, EGFR_LIMIT, ESCALATION,
  EVIDENCE_HONESTY, FEVER_C, FLUID_ASK_CLINICIAN, FLUID_CONDITIONS, FLUID_CONSENSUS, FLUID_OUTSIDE_RANGE,
  FLUID_RULES, FLUID_STOP_AND_CALL, FLUID_TABLE, FOLIC_ACID, FOLIC_ACID_LOCAL, G6PD_FAVA, GOOD_ODDS_AREA_CM2,
  GOOD_ODDS_NOTE, GOOD_ODDS_WEEKS, HB_DROP_G_DL, HYDROXYUREA, INFECTION, IRON, ISCHAEMIC_ABPI, KCAL_PER_KG,
  MEAL_GATES, MICRONUTRIENTS, NO_VALIDATED_TARGET, NOT_PROVIDED, PAIN, PROTEIN_G_PER_KG, PYODERMA,
  RED_FLAG_STOP, REFEEDING_BMI, RULE_OF_THUMB_NOTE, SACHET_ML, SCD_ACTIVITY, SCU_RED_FLAGS, SIGN_OFF_LINE,
  STATUS_TABLE, TRANSFUSION, VENOUS_REFLUX, VENOUS_SWELLING_NOTE, VOXELOTOR, WOUND_CARE, DRESSING_BY_EXUDATE,
  type CompressionBand, type ScuBasis, type ScuRedFlagId, type ScuStatus,
} from './protocol';

// ── Input ────────────────────────────────────────────────────────────────────

export type Tri = 'yes' | 'no' | 'unknown';

/** How an area was measured. Only areas measured the same way are compared. */
export type AreaMethod = 'traced' | 'lxw' | 'entered';
export const AREA_METHOD_LABEL: Record<AreaMethod, string> = {
  traced: 'traced on the wound monitor',
  lxw: 'length × width',
  entered: 'area typed in (method not recorded)',
};

/** One dated measurement of THIS ulcer (wound monitor or an earlier review). */
export interface ScuMeasurement {
  at: string;
  areaCm2: number;
  method: AreaMethod;
  lengthCm?: number | null;
  widthCm?: number | null;
  /** Where it came from, e.g. "Wound monitor" or "Sickle cell ulcer review". */
  source: string;
  painRest?: number | null;
  painDressing?: number | null;
  exudate?: string | null;
  infection?: boolean | null;
  compressionWorn?: boolean | null;
  weightKg?: number | null;
  proteinTargetMet?: boolean | null;
  fluidTargetMet?: boolean | null;
}

export interface AbpiLegInput {
  /** ABPI typed directly. */
  value?: number | null;
  /** Ankle pressures (mmHg) of this leg: dorsalis pedis and posterior tibial. */
  anklePressures?: (number | null | undefined)[];
}

export interface ScuInput {
  /** ISO time of this review. */
  now: string;
  ageYears: number | null;
  sex: 'male' | 'female' | null;
  weightKg: number | null;
  /** The weight the clinician or dietitian chose for calculations (obesity). */
  calcWeightKg?: number | null;
  heightCm?: number | null;
  bmi: number | null;
  /** Pregnant: yes / possibly is treated as yes; unknown when not asked. */
  pregnant: Tri;
  breastfeeding: Tri;
  /** The allergy question was asked (the answer may be "none"). */
  allergiesAsked: boolean;
  allergies: string[];
  penicillinAllergy: Tri;
  /** The medicines were reviewed (prescribed, over-the-counter and herbal). */
  medicinesReviewed: boolean;
  medicines: string[];
  genotype?: string | null;
  g6pd: 'normal' | 'deficient' | 'unknown';
  usualHb: number | null;
  hb: number | null;
  symptomaticAnaemia: boolean;
  kidney: {
    /** Kidney disease known: yes / no / unknown (not asked). */
    disease: Tri;
    advanced: boolean;
    dialysis: boolean;
    egfr: number | null;
    albuminuria: 'none' | 'present' | 'marked' | 'unknown';
  };
  heartFailure: Tri;
  pulmonaryHypertensionOverload: boolean;
  lowSodium: boolean;
  generalisedOedema: boolean;
  fluidRestriction: boolean;
  diabetes: boolean;
  liverDisease: boolean;
  ironOverload: Tri;
  swallowingProblem: boolean;
  veryLittleIntakeOver5Days: boolean;
  rapidWeightLoss: boolean;
  hydroxyurea: { on: Tri; ulcerAfterStartOrIncrease: Tri };
  nsaidRisks: { aceOrArb: boolean; anticoagulant: boolean; pepticUlcer: boolean; dehydration: boolean };
  /** Section 4 findings ticked by the clinician. */
  redFlags: ScuRedFlagId[];
  temperatureC: number | null;
  /** Arm pressures (mmHg); the higher one is the denominator for both legs. */
  armPressures?: (number | null | undefined)[];
  abpi: { left: AbpiLegInput; right: AbpiLegInput };
  venousReflux: 'present' | 'absent' | 'not_done';
  ulcer: {
    site: string | null;
    side: 'left' | 'right' | null;
    /** ISO date the ulcer started. */
    startDate: string | null;
    lengthCm: number | null;
    widthCm: number | null;
    /** The area of THIS visit when it came from the monitor (traced) or was typed. */
    areaCm2?: number | null;
    areaMethod?: AreaMethod | null;
    depthCm?: number | null;
    boneExposedOrProbed: Tri;
    infectionSigns: Tri;
    painRest: number | null;
    painDressing: number | null;
    exudate: 'none' | 'light' | 'moderate' | 'heavy' | null;
    violaceousUnderminedEdge: boolean;
    raisedFungatingEdge: boolean;
    deep: boolean;
    atypicalOrNotHealing: boolean;
    dryIschaemic: boolean;
  };
  /** Earlier measurements of this ulcer, any order. */
  series: ScuMeasurement[];
  /** Section 6 step 8. */
  barriers: string[];
  /** What the patient drinks now, litres a day. */
  currentFluidLitres: number | null;
  /** Targets met at this visit (for the trend). */
  proteinTargetMet?: boolean | null;
  fluidTargetMet?: boolean | null;
  compressionWorn?: boolean | null;
}

// ── Output ───────────────────────────────────────────────────────────────────

export interface ScuRedFlag { id: ScuRedFlagId; finding: string; action: string; why: string }

export interface ScuPlanRow {
  problem: string;
  action: string;
  who: string;
  when: string;
  basis: ScuBasis;
  /** A safety line (red flags, ischaemia, no compression): urgent in the plan. */
  urgent?: boolean;
}

export interface AbpiLegResult {
  side: 'left' | 'right';
  value: number | null;
  /** "142 ÷ 130 = 1.09", or "typed in", or NOT_PROVIDED. */
  arithmetic: string;
  band: CompressionBand;
}

export interface ScuTrendRow {
  date: string;
  areaCm2: number;
  method: AreaMethod;
  pctFromFirst: number | null;
  painRest: number | null;
  painDressing: number | null;
  exudate: string | null;
  infection: boolean | null;
  compressionWorn: boolean | null;
  weightKg: number | null;
  proteinTargetMet: boolean | null;
  fluidTargetMet: boolean | null;
}

export interface ScuTrend {
  rows: ScuTrendRow[];
  current: ScuMeasurement | null;
  /** Percentage reduction from the first comparable visit; null when not computable. */
  pctFromFirst: number | null;
  /** The previous visit's % smaller than the first visit (owner rule 31 Dec 2026: every % is from the first). */
  previousPctFromFirst: number | null;
  /** "(12.0 − 9.0) ÷ 12.0 × 100 = 25%". */
  arithmeticFirst: string | null;
  arithmeticPreviousFromFirst: string | null;
  /** Why a figure was not computed (different methods, one visit). */
  notes: string[];
  weeksSinceFirst: number | null;
  status: ScuStatus | null;
  statusReasons: string[];
}

export interface ScuMeals {
  gate: 'targets' | 'kidney' | 'kidney_unknown' | 'specialist' | 'weight_needed';
  weightUsedKg: number | null;
  kcal: [number, number] | null;
  proteinG: [number, number] | null;
  arithmetic: string[];
  warnings: string[];
  /** A 7-day plan may be built (targets set, no refeeding risk). */
  sevenDayPlanAllowed: boolean;
  diabetes: boolean;
  lines: string[];
}

export interface ScuFluids {
  gate: 'target' | 'ask_clinician' | 'specialist' | 'weight_needed';
  litres: [number, number] | null;
  arithmetic: string[];
  cups: [number, number] | null;
  sachets: [number, number] | null;
  schedule: string[];
  reasons: string[];
  lines: string[];
}

export interface ScuResult {
  /** Adult, not pregnant or breastfeeding, age and (for women) pregnancy status known. */
  numbersAllowed: boolean;
  numbersWithheldReason: string | null;
  redFlags: ScuRedFlag[];
  planningStopped: boolean;
  missing: string[];
  area: { value: number; method: AreaMethod; arithmetic: string } | null;
  ageWeeks: number | null;
  goodOdds: string;
  abpi: { left: AbpiLegResult; right: AbpiLegResult; decidingLeg: 'left' | 'right' | 'lower'; band: CompressionBand };
  evaluation: { step: string; result: string }[];
  problems: string[];
  tests: { today: string[]; twoWeeks: string[]; ifAvailable: string[] };
  plan: ScuPlanRow[];
  trend: ScuTrend;
  meals: ScuMeals;
  fluids: ScuFluids;
  afterHealing: string[];
  uncertainties: string[];
  nextReview: { date: string | null; days: number | null; who: string; why: string };
  summary: string[];
  signOff: string;
  /** Every figure a drafted plan must agree with. */
  numbers: Record<string, number | null>;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(r2(n)));
const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
const dateOf = (iso: string) => iso.slice(0, 10);
const weeksBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / (7 * DAY);

/** ABPI = higher ankle pressure ÷ higher arm pressure (section 6 step 4). */
export function abpiForLeg(side: 'left' | 'right', leg: AbpiLegInput, armPressures: (number | null | undefined)[] = []): AbpiLegResult {
  const ankles = (leg.anklePressures ?? []).filter(finite).filter(n => n > 0);
  const arms = armPressures.filter(finite).filter(n => n > 0);
  let value: number | null = null;
  let arithmetic: string = NOT_PROVIDED;
  if (ankles.length && arms.length) {
    const a = Math.max(...ankles), b = Math.max(...arms);
    value = r2(a / b);
    arithmetic = `${a} ÷ ${b} = ${fmt(value)} (higher ankle pressure ÷ higher arm pressure)`;
  } else if (finite(leg.value)) {
    value = r2(leg.value);
    arithmetic = `${fmt(value)} (typed in)`;
  }
  return { side, value, arithmetic, band: compressionBand(value) };
}

export function compressionBand(abpi: number | null): CompressionBand {
  if (abpi == null) return 'not_measured';
  if (abpi < 0.5) return 'none_urgent';
  if (abpi < 0.8) return 'none_reduced_specialist';
  if (abpi <= 1.3) return 'strong';
  return 'unreliable';
}

/** Linear interpolation in the fluid table; null outside 45–75 kg. */
export function fluidRangeFor(weightKg: number): [number, number] | null {
  const t = FLUID_TABLE;
  if (weightKg < t[0].kg || weightKg > t[t.length - 1].kg) return null;
  for (let i = 0; i < t.length - 1; i++) {
    const a = t[i], b = t[i + 1];
    if (weightKg >= a.kg && weightKg <= b.kg) {
      const f = (weightKg - a.kg) / (b.kg - a.kg);
      return [r1(a.low + f * (b.low - a.low)), r1(a.high + f * (b.high - a.high))];
    }
  }
  return null;
}

/** Spread `cups` 250 mL cups from 7 am to 7 pm. */
export function cupSchedule(cups: number): string[] {
  if (cups <= 0) return [];
  const start = 7 * 60, end = 19 * 60;
  const out: string[] = [];
  for (let i = 0; i < cups; i++) {
    const m = cups === 1 ? start : Math.round(start + (i * (end - start)) / (cups - 1));
    const h = Math.floor(m / 60), min = m % 60;
    const label = `${((h + 11) % 12) + 1}:${String(min).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
    out.push(`${label}: 1 cup (${CUP_ML} mL)`);
  }
  return out;
}

const pct = (from: number, to: number) => (from > 0 ? r1(((from - to) / from) * 100) : null);
const pctText = (from: number, to: number, p: number) => `(${fmt(from)} − ${fmt(to)}) ÷ ${fmt(from)} × 100 = ${fmt(p)}%`;

// ── The engine ───────────────────────────────────────────────────────────────

export function evaluateSickleUlcer(i: ScuInput): ScuResult {
  // ── Who the numbers are for (section 2, rule 7) ────────────────────────────
  const pregnantish = i.pregnant === 'yes';
  const womanPregnancyUnknown = i.sex === 'female' && i.pregnant === 'unknown' && (i.ageYears == null || (i.ageYears >= 12 && i.ageYears <= 55));
  let numbersWithheldReason: string | null = null;
  if (i.ageYears == null) numbersWithheldReason = `Age ${NOT_PROVIDED}: no calculated doses or targets until it is recorded.`;
  else if (i.ageYears < 18) numbersWithheldReason = `Under 18. ${ADULTS_ONLY_LINE}`;
  else if (pregnantish || i.breastfeeding === 'yes') numbersWithheldReason = `Pregnant or breastfeeding. ${ADULTS_ONLY_LINE}`;
  else if (womanPregnancyUnknown) numbersWithheldReason = `Pregnancy status ${NOT_PROVIDED}: no calculated doses or targets until it is recorded.`;
  const numbersAllowed = numbersWithheldReason == null;

  // ── Section 6 step 4: ABPI per leg ─────────────────────────────────────────
  const left = abpiForLeg('left', i.abpi.left, i.armPressures);
  const right = abpiForLeg('right', i.abpi.right, i.armPressures);
  const ulcerLeg = i.ulcer.side === 'left' ? left : i.ulcer.side === 'right' ? right : null;
  // The ulcer's leg decides; with the side unknown, the lower ABPI (or not measured) decides.
  const decidingLeg: 'left' | 'right' | 'lower' = ulcerLeg ? ulcerLeg.side : 'lower';
  const deciding = ulcerLeg ?? (left.value == null || right.value == null
    ? { value: null, band: 'not_measured' as CompressionBand }
    : left.value <= right.value ? left : right);
  const band = deciding.band;

  // ── Section 4: red flags ───────────────────────────────────────────────────
  const flagWhy = new Map<ScuRedFlagId, string[]>();
  const raise = (id: ScuRedFlagId, why: string) => flagWhy.set(id, [...(flagWhy.get(id) ?? []), why]);
  for (const id of i.redFlags) raise(id, 'ticked by the clinician');
  if (finite(i.temperatureC) && i.temperatureC >= FEVER_C) raise('sepsis', `temperature ${fmt(i.temperatureC)} °C`);
  const lowAbpi = [left, right].filter(l => l.value != null && l.value < ISCHAEMIC_ABPI);
  for (const l of lowAbpi) raise('ischaemia', `ABPI ${fmt(l.value!)} in the ${l.side} leg`);
  if (finite(i.hb) && finite(i.usualHb) && i.usualHb - i.hb >= HB_DROP_G_DL) {
    raise('anaemia', `Hb ${fmt(i.hb)} g/dL is ${fmt(r1(i.usualHb - i.hb))} g/dL below the usual ${fmt(i.usualHb)} g/dL`);
  }
  if (i.symptomaticAnaemia) raise('anaemia', 'symptomatic anaemia');
  if (i.ulcer.boneExposedOrProbed === 'yes') raise('osteomyelitis', 'bone visible or probed');
  if (finite(i.temperatureC) && i.temperatureC >= FEVER_C && i.ulcer.deep) raise('osteomyelitis', 'fever with a deep ulcer');
  if (i.ulcer.raisedFungatingEdge) raise('malignancy', 'raised, fungating or easily bleeding edge');
  const redFlags: ScuRedFlag[] = SCU_RED_FLAGS.filter(d => flagWhy.has(d.id))
    .map(d => ({ id: d.id, finding: d.finding, action: d.action, why: [...new Set(flagWhy.get(d.id))].join('; ') }));
  const planningStopped = redFlags.length > 0;

  // ── Section 5: starred items missing ───────────────────────────────────────
  const missing: string[] = [];
  if (i.ageYears == null) missing.push('Age');
  if (!finite(i.weightKg)) missing.push('Weight');
  if (i.sex !== 'male' && (i.pregnant === 'unknown' || i.breastfeeding === 'unknown')) missing.push('Pregnancy or breastfeeding status');
  if (!i.allergiesAsked) missing.push('Allergies');
  if (i.kidney.disease === 'unknown') missing.push('Kidney disease');
  if (i.heartFailure === 'unknown') missing.push('Heart failure');
  if (!i.medicinesReviewed) missing.push('Medicines (prescribed, over-the-counter and herbal)');
  if (!i.ulcer.site || !i.ulcer.side) missing.push('Ulcer site and side');
  if (!i.ulcer.startDate) missing.push('Ulcer start date');
  if (!finite(i.ulcer.lengthCm) || !finite(i.ulcer.widthCm)) missing.push('Ulcer length × width in cm');
  if (i.ulcer.infectionSigns === 'unknown') missing.push('Infection signs');
  if (i.ulcer.boneExposedOrProbed === 'unknown') missing.push('Bone visible or probed');
  if (!finite(i.ulcer.painRest) || !finite(i.ulcer.painDressing)) missing.push('Pain 0 to 10 at rest and at dressing change');
  if (left.value == null || right.value == null) missing.push('ABPI for each leg');
  if (!finite(i.kidney.egfr)) missing.push('Creatinine and eGFR');

  // ── Section 6 step 2: area, with its method ───────────────────────────────
  let area: ScuResult['area'] = null;
  const u = i.ulcer;
  if (finite(u.areaCm2) && u.areaCm2 > 0 && u.areaMethod && u.areaMethod !== 'lxw') {
    area = { value: r2(u.areaCm2), method: u.areaMethod, arithmetic: `${fmt(r2(u.areaCm2))} cm² (${AREA_METHOD_LABEL[u.areaMethod]})` };
  } else if (finite(u.lengthCm) && finite(u.widthCm) && u.lengthCm > 0 && u.widthCm > 0) {
    const v = r2(u.lengthCm * u.widthCm);
    area = { value: v, method: 'lxw', arithmetic: `${fmt(u.lengthCm)} × ${fmt(u.widthCm)} = ${fmt(v)} cm² (length × width)` };
  }
  const ageWeeks = u.startDate ? Math.max(0, Math.floor(weeksBetween(u.startDate, i.now))) : null;
  const goodOddsParts: string[] = [];
  if (area) goodOddsParts.push(area.value < GOOD_ODDS_AREA_CM2 ? `under ${GOOD_ODDS_AREA_CM2} cm²` : `${GOOD_ODDS_AREA_CM2} cm² or more`);
  if (ageWeeks != null) goodOddsParts.push(ageWeeks < GOOD_ODDS_WEEKS ? `under ${GOOD_ODDS_WEEKS} weeks old` : `${GOOD_ODDS_WEEKS} weeks old or more`);
  const goodOdds = `${GOOD_ODDS_NOTE} [SCD]. This ulcer: ${goodOddsParts.length ? goodOddsParts.join(', ') : `area and age ${NOT_PROVIDED}`}.`;

  // ── Section 8: trend ───────────────────────────────────────────────────────
  const trend = buildTrend(i, area);
  if (planningStopped && trend.status !== 'red') {
    trend.status = 'red';
    trend.statusReasons = ['a red flag is present', `${STATUS_TABLE.red.definition}: ${STATUS_TABLE.red.response}.`];
  }

  // ── Section 6: evaluation pathway ──────────────────────────────────────────
  const evaluation: { step: string; result: string }[] = [];
  evaluation.push({ step: '1. Red flags', result: planningStopped ? `Present: ${redFlags.map(f => f.finding.split(',')[0]).join('; ')}. ${RED_FLAG_STOP}` : 'None found in what was recorded.' });
  evaluation.push({ step: '2. Measure', result: `${area ? `Area ${area.arithmetic}.` : `Area ${NOT_PROVIDED}.`} Ulcer age ${ageWeeks != null ? `${ageWeeks} weeks` : NOT_PROVIDED}. ${goodOdds}` });
  const boneConcern = u.boneExposedOrProbed === 'yes' || u.deep || u.atypicalOrNotHealing;
  evaluation.push({ step: '3. Bone involved?', result: u.boneExposedOrProbed === 'yes' ? `Bone visible or probed. ${BONE_WORKUP}` : boneConcern ? `Deep or recalcitrant ulcer. ${BONE_WORKUP}` : u.boneExposedOrProbed === 'no' ? 'No bone visible or probed.' : `Bone ${NOT_PROVIDED}.` });
  evaluation.push({ step: '4. Arterial supply adequate?', result: `Left leg ABPI ${left.arithmetic}; right leg ABPI ${right.arithmetic}. Deciding leg: ${decidingLeg === 'lower' ? 'side not recorded, so the lower ABPI decides' : decidingLeg}. ${ABPI_BANDS[band].range}: ${ABPI_BANDS[band].meaning} [General].` });
  evaluation.push({ step: '5. Venous reflux?', result: i.venousReflux === 'present' ? `Present on duplex. ${band === 'strong' ? 'Suggest compression and an opinion on endovenous ablation [General].' : 'Compression only as step 4 allows; an opinion on endovenous ablation [General].'}` : i.venousReflux === 'absent' ? 'No reflux on duplex.' : `Duplex ${NOT_PROVIDED}. ${VENOUS_REFLUX} [General].` });
  evaluation.push({ step: '6. Atypical or not healing?', result: [u.atypicalOrNotHealing || u.raisedFungatingEdge ? ATYPICAL_BIOPSY : null, u.violaceousUnderminedEdge ? PYODERMA : null].filter(Boolean).join(' ') || 'No atypical features recorded.' });
  evaluation.push({ step: '7. Sickle cell disease activity and organ damage?', result: scdActivity(i) });
  evaluation.push({ step: '8. Barriers?', result: i.barriers.length ? i.barriers.join('; ') : `${NOT_PROVIDED}. ${BARRIERS}` });

  const problems: string[] = [];
  if (planningStopped) problems.push(`Red flag: ${redFlags.map(f => f.action).join('; ')}`);
  problems.push(`Sickle cell leg ulcer${u.site ? `, ${u.site}` : ''}${u.side ? ` (${u.side})` : ''}${area ? `, ${fmt(area.value)} cm²` : ''}${ageWeeks != null ? `, ${ageWeeks} weeks` : ''}`);
  if (u.infectionSigns === 'yes') problems.push('Signs of infection');
  if (u.boneExposedOrProbed === 'yes') problems.push('Possible osteomyelitis (bone visible or probed)');
  if (band === 'none_urgent' || band === 'none_reduced_specialist') problems.push(`Arterial disease (ABPI ${ABPI_BANDS[band].range})`);
  if (i.venousReflux === 'present') problems.push('Venous reflux');
  if (finite(u.painRest) && u.painRest >= 4 || finite(u.painDressing) && u.painDressing >= 4) problems.push(`Pain ${finite(u.painRest) ? u.painRest : '?'}/10 at rest, ${finite(u.painDressing) ? u.painDressing : '?'}/10 at dressing change`);
  for (const b of i.barriers) problems.push(`Barrier: ${b}`);

  const tests = rankTests(i, boneConcern);
  const meals = buildMeals(i, numbersAllowed, numbersWithheldReason);
  const fluids = buildFluids(i, numbersAllowed, numbersWithheldReason);
  const plan = buildPlan(i, { numbersAllowed, band, decidingLeg, redFlags, area, ageWeeks, trend });

  const uncertainties = [
    EVIDENCE_HONESTY,
    'Compression thresholds, the dressing choice and the energy and protein targets are [General]: borrowed from other wounds.',
    RULE_OF_THUMB_NOTE,
    'The fluid table rests on consensus, not trials [General].',
    ...(i.hydroxyurea.on === 'yes' ? ['Hydroxyurea and leg ulcers: guidance conflicts.'] : []),
    ...(trend.notes),
  ];

  // Section 8: weekly at first, every 2 weeks once improving; same day for red.
  const statusRed = planningStopped || trend.status === 'red';
  const improving = trend.status === 'green' && trend.rows.length >= 2;
  const days = statusRed ? 0 : improving ? 14 : 7;
  const nextReview = {
    date: dateOf(new Date(new Date(i.now).getTime() + days * DAY).toISOString()),
    days,
    who: 'The reviewing clinician (wound clinic)',
    why: statusRed ? 'Red flag or red status: same-day clinician review' : improving ? 'Improving: every 2 weeks once improving [Judgement]' : 'Weekly at first [Judgement]',
  };

  const summary = [
    planningStopped ? `RED FLAG: ${redFlags.map(f => f.action).join('; ')}.` : 'No red flag in what was recorded.',
    `Ulcer ${area ? `${fmt(area.value)} cm² (${AREA_METHOD_LABEL[area.method]})` : `area ${NOT_PROVIDED}`}${trend.pctFromFirst != null ? `, ${fmt(trend.pctFromFirst)}% smaller than the first visit` : ''}${trend.status ? `; status ${trend.status.toUpperCase()}` : ''}.`,
    `Compression: ${ABPI_BANDS[band].meaning}.${missing.length ? ` Missing: ${missing.length} starred item${missing.length === 1 ? '' : 's'}.` : ''}`,
  ];

  const numbers: Record<string, number | null> = {
    area_cm2: area?.value ?? null,
    ulcer_age_weeks: ageWeeks,
    abpi_left: left.value,
    abpi_right: right.value,
    pct_from_first: trend.pctFromFirst,
    previous_pct_from_first: trend.previousPctFromFirst,
    kcal_low: meals.kcal?.[0] ?? null,
    kcal_high: meals.kcal?.[1] ?? null,
    protein_low_g: meals.proteinG?.[0] ?? null,
    protein_high_g: meals.proteinG?.[1] ?? null,
    fluid_low_l: fluids.litres?.[0] ?? null,
    fluid_high_l: fluids.litres?.[1] ?? null,
    cups_low: fluids.cups?.[0] ?? null,
    cups_high: fluids.cups?.[1] ?? null,
    next_review_days: nextReview.days,
  };

  return {
    numbersAllowed, numbersWithheldReason, redFlags, planningStopped, missing, area, ageWeeks, goodOdds,
    abpi: { left, right, decidingLeg, band }, evaluation, problems, tests, plan, trend, meals, fluids,
    afterHealing: [AFTER_HEALING_INTRO, ...AFTER_HEALING], uncertainties, nextReview, summary, signOff: SIGN_OFF_LINE, numbers,
  };
}

function scdActivity(i: ScuInput): string {
  const parts: string[] = [];
  parts.push(`Hb ${finite(i.hb) ? `${fmt(i.hb)} g/dL` : NOT_PROVIDED}${finite(i.usualHb) ? ` (usual ${fmt(i.usualHb)} g/dL)` : ''}`);
  parts.push(`kidney: ${i.kidney.disease === 'yes' ? 'disease known' : i.kidney.disease === 'no' ? 'no known disease' : NOT_PROVIDED}${finite(i.kidney.egfr) ? `, eGFR ${fmt(i.kidney.egfr)}` : ''}${i.kidney.albuminuria !== 'unknown' ? `, albuminuria ${i.kidney.albuminuria}` : ''}`);
  parts.push(`heart failure: ${i.heartFailure === 'unknown' ? NOT_PROVIDED : i.heartFailure}`);
  if (i.pulmonaryHypertensionOverload) parts.push('pulmonary hypertension with fluid overload');
  if (i.ironOverload === 'yes') parts.push('iron overload');
  return `${parts.join('; ')}. ${SCD_ACTIVITY}`;
}

function rankTests(i: ScuInput, boneConcern: boolean): ScuResult['tests'] {
  const today: string[] = [];
  const twoWeeks: string[] = [];
  const ifAvailable: string[] = ['HbF', 'Zinc', 'Vitamin D'];
  if (!finite(i.kidney.egfr)) today.push('Creatinine and eGFR');
  else twoWeeks.push('Creatinine and eGFR (repeat as the clinician sets)');
  if (!finite(i.hb) || i.symptomaticAnaemia || (finite(i.hb) && finite(i.usualHb) && i.usualHb - i.hb >= HB_DROP_G_DL)) today.push('Full blood count');
  else twoWeeks.push('Full blood count');
  if (boneConcern) today.push('CRP, ESR and X-ray (then MRI); bone biopsy is the reference test');
  else twoWeeks.push('CRP');
  twoWeeks.push('Reticulocytes', 'LDH', 'Bilirubin', 'Electrolytes', 'Urine albumin', 'Ferritin', 'Albumin', 'Glucose');
  if (i.venousReflux === 'not_done') twoWeeks.push('Venous duplex');
  if (!i.pulmonaryHypertensionOverload) ifAvailable.push('Echocardiogram, if pulmonary hypertension has not been screened for');
  return { today, twoWeeks, ifAvailable };
}

function buildTrend(i: ScuInput, area: ScuResult['area']): ScuTrend {
  const points = [...i.series].filter(p => finite(p.areaCm2) && p.areaCm2 >= 0);
  // This visit, unless the same measurement is already in the series (pulled from the monitor).
  if (area) {
    const today = dateOf(i.now);
    const dup = points.some(p => dateOf(p.at) === today && p.method === area.method && Math.abs(p.areaCm2 - area.value) < 0.01);
    if (!dup) {
      points.push({
        at: i.now, areaCm2: area.value, method: area.method, lengthCm: i.ulcer.lengthCm, widthCm: i.ulcer.widthCm,
        source: 'This review', painRest: i.ulcer.painRest, painDressing: i.ulcer.painDressing, exudate: i.ulcer.exudate,
        infection: i.ulcer.infectionSigns === 'unknown' ? null : i.ulcer.infectionSigns === 'yes', weightKg: i.weightKg,
        compressionWorn: i.compressionWorn ?? null, proteinTargetMet: i.proteinTargetMet ?? null, fluidTargetMet: i.fluidTargetMet ?? null,
      });
    }
  }
  points.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const current = points[points.length - 1] ?? null;
  const notes: string[] = [];
  let pctFromFirst: number | null = null, previousPctFromFirst: number | null = null;
  let arithmeticFirst: string | null = null, arithmeticPreviousFromFirst: string | null = null;
  let weeksSinceFirst: number | null = null;
  const same = current ? points.filter(p => p.method === current.method) : [];
  const firstSame = same[0];
  const prevSame = same.length >= 2 ? same[same.length - 2] : null;
  if (current && points.length >= 2) {
    if (points[0].method !== current.method) {
      notes.push(`The first visit was measured by ${AREA_METHOD_LABEL[points[0].method]} and this one by ${AREA_METHOD_LABEL[current.method]}: not compared. ${firstSame && firstSame !== current ? `Compared instead with the first visit measured the same way (${dateOf(firstSame.at)}).` : ''}`.trim());
    }
    const prevAny = points[points.length - 2];
    if (prevAny.method !== current.method) {
      notes.push(`The previous visit was measured by ${AREA_METHOD_LABEL[prevAny.method]} and this one by ${AREA_METHOD_LABEL[current.method]}: not compared.${prevSame ? ` Compared instead with ${dateOf(prevSame.at)}, measured the same way.` : ''}`);
    }
  } else if (current) {
    notes.push('One measurement so far: no trend yet.');
  }
  if (current && firstSame && firstSame !== current) {
    const p = pct(firstSame.areaCm2, current.areaCm2);
    if (p != null) { pctFromFirst = p; arithmeticFirst = pctText(firstSame.areaCm2, current.areaCm2, p); }
    weeksSinceFirst = r1(weeksBetween(firstSame.at, current.at));
  }
  // The previous visit against the FIRST visit too, never against each other.
  if (current && prevSame && firstSame && prevSame !== firstSame) {
    const p = pct(firstSame.areaCm2, prevSame.areaCm2);
    if (p != null) { previousPctFromFirst = p; arithmeticPreviousFromFirst = `${dateOf(prevSame.at)}: ${pctText(firstSame.areaCm2, prevSame.areaCm2, p)}`; }
  }
  const firstAny = points[0];
  const rows: ScuTrendRow[] = points.map(p => ({
    date: dateOf(p.at), areaCm2: p.areaCm2, method: p.method,
    pctFromFirst: firstAny && p.method === firstAny.method && firstAny.areaCm2 > 0 && p !== firstAny ? pct(firstAny.areaCm2, p.areaCm2) : null,
    painRest: p.painRest ?? null, painDressing: p.painDressing ?? null, exudate: p.exudate ?? null, infection: p.infection ?? null,
    compressionWorn: p.compressionWorn ?? null, weightKg: p.weightKg ?? null, proteinTargetMet: p.proteinTargetMet ?? null, fluidTargetMet: p.fluidTargetMet ?? null,
  }));

  // ── Status (section 8 Interpret) ───────────────────────────────────────────
  const statusReasons: string[] = [];
  let status: ScuStatus | null = null;
  if (current && prevSame) {
    const red: string[] = [];
    if (current.areaCm2 > prevSame.areaCm2) red.push(`larger than on ${dateOf(prevSame.at)} (${fmt(prevSame.areaCm2)} → ${fmt(current.areaCm2)} cm²)`);
    const prevAny = points[points.length - 2];
    if (current.infection === true && prevAny.infection !== true) red.push('new infection signs');
    const worse = (a?: number | null, b?: number | null) => finite(a) && finite(b) && b > a;
    if (worse(prevAny.painRest, current.painRest) || worse(prevAny.painDressing, current.painDressing)) red.push('worse pain');
    const amber: string[] = [];
    if (weeksSinceFirst != null && weeksSinceFirst >= AMBER_AT_WEEKS && pctFromFirst != null && pctFromFirst < AMBER_REDUCTION_PCT) {
      amber.push(`${fmt(pctFromFirst)}% smaller after ${fmt(weeksSinceFirst)} weeks: under about ${AMBER_REDUCTION_PCT}% at ${AMBER_AT_WEEKS} weeks [General]`);
    }
    if (same.length >= 3) {
      const [a, b, c] = same.slice(-3);
      if (b.areaCm2 >= a.areaCm2 && c.areaCm2 >= b.areaCm2) amber.push('no change over 2 visits');
    }
    if (current.proteinTargetMet === false) amber.push('protein target missed');
    if (current.fluidTargetMet === false) amber.push('fluid target missed');
    if (red.length) { status = 'red'; statusReasons.push(...red); }
    else if (amber.length) { status = 'amber'; statusReasons.push(...amber); }
    else if (current.areaCm2 < prevSame.areaCm2 && current.infection !== true) {
      status = 'green';
      statusReasons.push(`shrinking (${fmt(prevSame.areaCm2)} → ${fmt(current.areaCm2)} cm²), pain not worse, no infection recorded`);
    } else {
      status = 'amber';
      statusReasons.push(current.infection === true ? 'infection signs still present' : 'not shrinking since the previous visit');
    }
    statusReasons.push(`${STATUS_TABLE[status].definition}: ${STATUS_TABLE[status].response}.`);
  }
  return { rows, current, pctFromFirst, previousPctFromFirst, arithmeticFirst, arithmeticPreviousFromFirst, notes, weeksSinceFirst, status, statusReasons };
}

function buildMeals(i: ScuInput, numbersAllowed: boolean, withheld: string | null): ScuMeals {
  const out: ScuMeals = { gate: 'targets', weightUsedKg: null, kcal: null, proteinG: null, arithmetic: [], warnings: [], sevenDayPlanAllowed: false, diabetes: i.diabetes, lines: [] };
  out.lines.push(`Fruit and vegetables: at least 5 portions a day [General].`, `${MICRONUTRIENTS} [General].`, NO_VALIDATED_TARGET);
  if (i.g6pd === 'deficient') out.warnings.push(G6PD_FAVA);
  if (i.ironOverload === 'yes') out.warnings.push(MEAL_GATES.ironOverload);
  const refeeding = (finite(i.bmi) && i.bmi < REFEEDING_BMI) || i.veryLittleIntakeOver5Days || i.rapidWeightLoss;
  if (refeeding) out.warnings.push(MEAL_GATES.refeeding);
  if (i.liverDisease || i.swallowingProblem || i.heartFailure === 'yes') {
    out.warnings.push(`${[i.liverDisease && 'liver disease', i.swallowingProblem && 'swallowing problems', i.heartFailure === 'yes' && 'heart failure'].filter(Boolean).join(', ')}: plan meals with the dietitian.`);
  }
  if (!numbersAllowed) { out.gate = 'specialist'; out.warnings.unshift(withheld ?? ADULTS_ONLY_LINE); return out; }
  const obese = finite(i.bmi) && i.bmi >= 30;
  const weight = obese ? (finite(i.calcWeightKg) ? i.calcWeightKg : null) : (finite(i.weightKg) ? i.weightKg : null);
  if (weight == null) {
    out.gate = 'weight_needed';
    out.warnings.unshift(obese ? MEAL_GATES.obesity : `Weight ${NOT_PROVIDED}: no energy or protein target until it is recorded.`);
    return out;
  }
  out.weightUsedKg = weight;
  out.kcal = [Math.round(weight * KCAL_PER_KG[0]), Math.round(weight * KCAL_PER_KG[1])];
  out.arithmetic.push(`Energy: ${fmt(weight)} kg × ${KCAL_PER_KG[0]}–${KCAL_PER_KG[1]} kcal/kg = ${out.kcal[0]}–${out.kcal[1]} kcal a day [General]${obese ? ' (the weight chosen for calculations)' : ''}`);
  const kidneyDisease = i.kidney.disease === 'yes' || i.kidney.dialysis || i.kidney.advanced
    || (finite(i.kidney.egfr) && i.kidney.egfr < EGFR_LIMIT) || i.kidney.albuminuria === 'marked';
  const kidneyUnknown = !kidneyDisease && i.kidney.disease !== 'no' && !finite(i.kidney.egfr);
  if (kidneyDisease) {
    out.gate = 'kidney';
    out.warnings.unshift(MEAL_GATES.kidney);
    out.arithmetic.push('Protein: no raised target (kidney disease, eGFR below 60, or marked albuminuria).');
    return out;
  }
  if (kidneyUnknown) {
    out.gate = 'kidney_unknown';
    out.warnings.unshift(MEAL_GATES.kidneyUnknown);
    out.arithmetic.push('Protein: no raised target until kidney function is known.');
    return out;
  }
  out.proteinG = [Math.round(weight * PROTEIN_G_PER_KG[0]), Math.round(weight * PROTEIN_G_PER_KG[1])];
  out.arithmetic.push(`Protein: ${fmt(weight)} kg × ${PROTEIN_G_PER_KG[0]}–${PROTEIN_G_PER_KG[1]} g/kg = ${out.proteinG[0]}–${out.proteinG[1]} g a day, spread over 3 meals and 1 or 2 snacks [General]`);
  out.sevenDayPlanAllowed = !refeeding;
  return out;
}

function buildFluids(i: ScuInput, numbersAllowed: boolean, withheld: string | null): ScuFluids {
  const out: ScuFluids = { gate: 'target', litres: null, arithmetic: [], cups: null, sachets: null, schedule: [], reasons: [], lines: [...FLUID_RULES, FLUID_STOP_AND_CALL] };
  if (!numbersAllowed) { out.gate = 'specialist'; out.reasons.push(withheld ?? ADULTS_ONLY_LINE); return out; }
  const conditions: string[] = [];
  if (i.heartFailure === 'yes') conditions.push('heart failure');
  if (i.pulmonaryHypertensionOverload) conditions.push('pulmonary hypertension with fluid overload');
  if (i.kidney.advanced || i.kidney.dialysis) conditions.push('advanced kidney disease or dialysis');
  if (i.lowSodium) conditions.push('low sodium');
  if (i.generalisedOedema) conditions.push('generalised oedema');
  if (i.fluidRestriction) conditions.push('an existing fluid restriction');
  if (conditions.length) {
    out.gate = 'ask_clinician';
    out.reasons.push(`${FLUID_ASK_CLINICIAN}: ${conditions.join(', ')}.`);
    return out;
  }
  const unknown: string[] = [];
  if (i.heartFailure === 'unknown') unknown.push('heart failure');
  if (i.kidney.disease === 'unknown') unknown.push('kidney disease');
  if (unknown.length) {
    out.gate = 'ask_clinician';
    out.reasons.push(`${unknown.join(' and ')} ${NOT_PROVIDED}: these must be excluded before a target is set (${FLUID_CONDITIONS}).`);
    return out;
  }
  if (!finite(i.weightKg)) { out.gate = 'weight_needed'; out.reasons.push(`Weight ${NOT_PROVIDED}.`); return out; }
  const range = fluidRangeFor(i.weightKg);
  if (!range) { out.gate = 'ask_clinician'; out.reasons.push(`Weight ${fmt(i.weightKg)} kg. ${FLUID_OUTSIDE_RANGE}`); return out; }
  out.litres = range;
  const row = FLUID_TABLE.find(t => t.kg === i.weightKg);
  if (row) out.arithmetic.push(`${fmt(i.weightKg)} kg: ${row.low}–${row.high} L a day from the table [General].`);
  else {
    const hi = FLUID_TABLE.findIndex(t => t.kg > i.weightKg!);
    const a = FLUID_TABLE[hi - 1], b = FLUID_TABLE[hi];
    out.arithmetic.push(`${fmt(i.weightKg)} kg lies between ${a.kg} kg (${a.low}–${a.high} L) and ${b.kg} kg (${b.low}–${b.high} L): ${fmt(r2((i.weightKg - a.kg) / (b.kg - a.kg)))} of the way, so ${range[0]}–${range[1]} L a day [General].`);
  }
  out.cups = [Math.round((range[0] * 1000) / CUP_ML), Math.round((range[1] * 1000) / CUP_ML)];
  out.sachets = [r1((range[0] * 1000) / SACHET_ML), r1((range[1] * 1000) / SACHET_ML)];
  out.arithmetic.push(`${range[0]} L ÷ ${CUP_ML} mL = ${out.cups[0]} cups (${out.sachets[0]} sachets of ${SACHET_ML} mL); ${range[1]} L = ${out.cups[1]} cups (${out.sachets[1]} sachets).`);
  out.arithmetic.push(FLUID_CONSENSUS);
  if (finite(i.currentFluidLitres)) {
    out.arithmetic.push(i.currentFluidLitres < range[0]
      ? `Drinks about ${fmt(i.currentFluidLitres)} L now: increase gradually towards ${range[0]} L.`
      : `Drinks about ${fmt(i.currentFluidLitres)} L now: already within or above the lower end.`);
  } else out.arithmetic.push(`Current daily fluid ${NOT_PROVIDED}.`);
  out.schedule = cupSchedule(out.cups[0]);
  out.reasons.push(VENOUS_SWELLING_NOTE);
  return out;
}

function buildPlan(i: ScuInput, c: {
  numbersAllowed: boolean; band: CompressionBand; decidingLeg: string; redFlags: ScuRedFlag[];
  area: ScuResult['area']; ageWeeks: number | null; trend: ScuTrend;
}): ScuPlanRow[] {
  const rows: ScuPlanRow[] = [];
  const row = (problem: string, action: string, who: string, when: string, basis: ScuBasis, urgent?: boolean) =>
    rows.push({ problem, action, who, when, basis, ...(urgent ? { urgent } : {}) });

  for (const f of c.redFlags) row(`Red flag: ${f.finding}`, f.action, 'The clinician on duty', 'Today', 'General', true);
  if (c.redFlags.length) row('Routine planning', RED_FLAG_STOP, 'The clinician', 'Before any routine plan', 'General', true);

  // Wound
  const u = i.ulcer;
  row('Wound', WOUND_CARE.cleanse, 'Nurse or carer at each dressing change', 'Each dressing change', 'General');
  row('Wound', u.dryIschaemic || u.violaceousUnderminedEdge
    ? `Do not debride: ${u.dryIschaemic ? 'a dry ischaemic wound' : 'suspected pyoderma gangrenosum'}.`
    : WOUND_CARE.debride, 'Wound clinic', 'As needed', 'General', u.dryIschaemic || u.violaceousUnderminedEdge);
  row('Wound', u.exudate
    ? `Dressing for ${u.exudate === 'none' ? 'no or light' : u.exudate} exudate: ${DRESSING_BY_EXUDATE[u.exudate]}. No dressing is proven superior [SCD], so give a low-cost option.`
    : `Exudate ${NOT_PROVIDED}. ${WOUND_CARE.dressing}`, 'Wound clinic', 'Each dressing change', 'SCD');
  row('Wound', WOUND_CARE.skin, 'Nurse or carer', 'Each dressing change', 'General');

  // Pain
  row('Pain', PAIN.plan, 'Prescriber', 'From today', 'General');
  const nsaidReasons = [
    i.kidney.disease === 'yes' || i.kidney.advanced || i.kidney.dialysis || (finite(i.kidney.egfr) && i.kidney.egfr < EGFR_LIMIT) ? 'kidney disease' : null,
    i.kidney.albuminuria === 'present' || i.kidney.albuminuria === 'marked' ? 'albuminuria' : null,
    i.nsaidRisks.aceOrArb ? 'an ACE inhibitor or ARB' : null,
    i.nsaidRisks.dehydration ? 'dehydration' : null,
    i.nsaidRisks.pepticUlcer ? 'peptic ulcer' : null,
    i.nsaidRisks.anticoagulant ? 'anticoagulation' : null,
  ].filter(Boolean);
  row('Pain', nsaidReasons.length ? `Avoid or question NSAIDs: ${nsaidReasons.join(', ')}.` : PAIN.nsaid, 'Prescriber', 'Before any NSAID', 'General', nsaidReasons.length > 0);
  row('Pain', PAIN.opioid, 'Prescriber', 'If an opioid is used', 'General');

  // Compression
  if (c.band === 'strong') {
    const dvt = c.redFlags.some(f => f.id === 'dvt');
    row('Compression', dvt ? 'Assess for deep vein thrombosis before compressing.' : COMPRESSION.only, 'Wound clinic', dvt ? 'Before any compression' : 'Change once or twice weekly', 'General', dvt);
    row('Compression', COMPRESSION.safety, 'Wound clinic (tell the patient)', 'When compression starts', 'General');
  } else {
    row('Compression', `${ABPI_BANDS[c.band].range}: ${ABPI_BANDS[c.band].meaning}.`, c.band === 'not_measured' ? 'Wound clinic: measure ABPI for each leg' : 'Vascular team', c.band === 'none_urgent' ? 'Urgent' : 'Before any compression', 'General', c.band === 'none_urgent' || c.band === 'none_reduced_specialist');
  }
  if (i.venousReflux === 'present') row('Venous reflux', 'An opinion on endovenous ablation.', 'Vascular team', 'Within the next weeks', 'General');
  if (i.venousReflux === 'not_done') row('Venous reflux', VENOUS_REFLUX + '.', 'Wound clinic', 'Within 2 weeks', 'General');

  // Infection
  if (u.infectionSigns === 'yes') {
    if (!c.numbersAllowed) {
      row('Infection', 'Signs of infection: antibiotic choice and dose by the prescriber; no calculated adult dose for this patient.', 'Prescriber', 'Today', 'General', true);
    } else if (i.penicillinAllergy === 'no') {
      row('Infection', `Option: ${INFECTION.flucloxacillin.replace(/^For non-severe infection, one adult option is /, 'for non-severe infection, ')}`, 'Prescriber (checks allergy, kidney and liver function and interactions)', 'Today', 'General');
    } else if (i.penicillinAllergy === 'yes') {
      row('Infection', `Option: ${INFECTION.allergy}`, 'Prescriber', 'Today', 'General');
    } else {
      row('Infection', 'Allergy status not provided: check for penicillin allergy before choosing an antibiotic.', 'Prescriber', 'Today', 'General', true);
    }
    row('Infection', INFECTION.reassess, 'Prescriber', '2 to 3 days', 'General');
    row('Infection', 'Do not swab at first presentation. After cleaning, swab if the ulcer worsens or does not improve on treatment.', 'Wound clinic', 'If not improving', 'General');
  } else {
    row('Infection', INFECTION.colonisation, 'Wound clinic', 'Each visit', 'General');
  }

  // Bone and atypical
  if (u.boneExposedOrProbed === 'yes' || u.deep || u.atypicalOrNotHealing) row('Bone', BONE_WORKUP, 'Wound clinic', u.boneExposedOrProbed === 'yes' ? 'Same day' : 'Within 2 weeks', 'General', u.boneExposedOrProbed === 'yes');
  if (u.atypicalOrNotHealing || u.raisedFungatingEdge) row('Atypical ulcer', ATYPICAL_BIOPSY, 'Wound clinic / plastic surgery', u.raisedFungatingEdge ? 'Urgent' : 'Within 2 weeks', 'General', u.raisedFungatingEdge);
  if (u.violaceousUnderminedEdge) row('Atypical ulcer', PYODERMA, 'Wound clinic / dermatology', 'Before any sharp debridement', 'General', true);

  // Sickle cell treatment, with haematology
  row('Sickle cell treatment', i.hydroxyurea.on === 'yes' && i.hydroxyurea.ulcerAfterStartOrIncrease === 'yes'
    ? `${HYDROXYUREA} This ulcer began or worsened after a start or dose increase: flag for review.`
    : HYDROXYUREA, 'Haematology', 'Next haematology review', 'Judgement', i.hydroxyurea.ulcerAfterStartOrIncrease === 'yes');
  row('Sickle cell treatment', TRANSFUSION, 'Haematology', 'If considered', 'General');
  row('Sickle cell treatment', VOXELOTOR, 'Haematology', 'Not to be started', 'General');
  row('Sickle cell treatment', `${FOLIC_ACID} ${FOLIC_ACID_LOCAL}`, 'Haematology / prescriber', 'Continue', 'Judgement');
  row('Sickle cell treatment', IRON, 'Prescriber', 'Only with proven deficiency', 'General');

  // Escalation
  const big = c.area != null && c.area.value > GOOD_ODDS_AREA_CM2;
  const old = c.ageWeeks != null && c.ageWeeks > GOOD_ODDS_WEEKS;
  if (big || old) row('Escalation', ESCALATION.early, 'Wound clinic', 'Now', 'Judgement');
  if (c.trend.weeksSinceFirst != null && c.trend.weeksSinceFirst >= 4 && c.trend.status !== 'green') row('Escalation', ESCALATION.stalled, 'Wound clinic', 'At 4 to 6 weeks', 'Judgement');
  if (c.ageWeeks != null && c.ageWeeks >= 12) row('Escalation', ESCALATION.twelveWeeks, 'Wound care, haematology, vascular, plastic surgery and pain teams', 'Now (open 12 weeks or more)', 'Judgement');

  // Monitoring
  row('Monitoring', BLOOD_TESTS, 'Clinician', 'As set by the clinician', 'General');
  return rows;
}

/** The trend rows as table cells (section 8 output). */
export const TREND_HEADERS = ['Date', 'Area (cm²)', 'Method', '% change from first visit', 'Pain at rest', 'Pain at dressing', 'Exudate', 'Infection', 'Compression worn', 'Weight', 'Protein target met', 'Fluid target met'] as const;
const yn = (b: boolean | null) => (b == null ? '-' : b ? 'Yes' : 'No');
export const trendCells = (r: ScuTrendRow): string[] => [
  r.date, fmt(r.areaCm2), AREA_METHOD_LABEL[r.method], r.pctFromFirst == null ? '-' : `${fmt(r.pctFromFirst)}%`,
  r.painRest == null ? '-' : String(r.painRest), r.painDressing == null ? '-' : String(r.painDressing), r.exudate ?? '-',
  yn(r.infection), yn(r.compressionWorn), r.weightKg == null ? '-' : `${fmt(r.weightKg)} kg`, yn(r.proteinTargetMet), yn(r.fluidTargetMet),
];

export { STATUS_TABLE };
