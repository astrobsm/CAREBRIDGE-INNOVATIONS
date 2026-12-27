/**
 * The Limb Salvage decision pathway inside the diabetic foot ulcer review
 * (owner request 27 Dec 2026; wording DRAFT until the owner confirms).
 *
 * The Limb Salvage page's own engine decides — limbSalvageService's
 * calculateLimbSalvageScore, determineManagement, recommendAmputationLevel,
 * generateRecommendations and generateConsentOptions, with that page's
 * thresholds. This file only READS the review's answers into the
 * assessment shape the engine takes (one mapper), and reuses the review's own
 * WIfI and SINBAD readings. It is not a second scoring engine.
 *
 * Owner choices (27 Dec):
 *   - a live "Limb salvage or amputation" card (a score in the review), the
 *     decision in the treatment plan, and a linked Limb Salvage assessment
 *     saved with the review (dfuLimbSalvageRecord + linkedRecords.ts);
 *   - HOLD the decision until blood flow is measured: the score is shown,
 *     but no management or amputation level ("Measure ABI or toe pressure
 *     first"). Never assume good blood flow. The Limb Salvage page itself is
 *     unchanged (it still assumes good flow, with its note);
 *   - the Limb Salvage care options, with the patient's and family's choice
 *     recorded next to the existing "Amputation discussed" question.
 *
 * Missing answers stay undefined: they score 0 in the engine, so the total is
 * a minimum, and every one is listed on the card.
 */
import type { EncounterAnswers, EncounterField, EncounterSection } from '../../../data/encounterModel';
import type {
  AmputationLevel, DopplerFindings, LimbSalvageAssessment, LimbSalvageCarePlanOption, LimbSalvageConsentOption,
  LimbSalvageRecommendation, LimbSalvageScore, WagnerGrade,
} from '../../../../../types';
import {
  calculateLimbSalvageScore, determineManagement, generateConsentOptions, generateRecommendations, recommendAmputationLevel,
} from '../../../../../services/limbSalvageService';
import { calculateAbi } from '../../../../vascular/services/perfusion';
import type { ComputedScore, PlanContext, PlanContribution, PlanRule, ReviewPatient, ScoreRule } from '../../types';
import { answered, chosen, isOneOf, numOf } from '../../core/answers';
import { L, merge } from '../../ruleKit';
import { namespaceAdapter } from '../../condition/adapt';
import { reviewAreaCm2 } from '../../photoMeasure';
import { calcificationRisk, pressuresFrom } from './shared';
import { DIABETIC_FOOT_PARTS as DF } from './diabeticFootDebridement';

/** The diabetic foot ulcer review's id (diabeticFootUlcerReview.ts re-exports it). */
export const DFU_MODULE_ID = 'diabetic_foot_ulcer_review';
const ID = DFU_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;
const A = namespaceAdapter(DF.id, ID);

export const LIMB_SALVAGE_SCORE_ID = `${ID}.limb_salvage`;
export const HOLD_TEXT = 'Measure ABI or toe pressure first';

// ── Words ───────────────────────────────────────────────────────────────────

export const MANAGEMENT_LABEL: Record<NonNullable<LimbSalvageAssessment['recommendedManagement']>, string> = {
  conservative: 'limb salvage with wound care and medical optimisation',
  revascularization: 'revascularisation, then wound care',
  minor_amputation: 'minor amputation, keeping the rest of the foot',
  major_amputation: 'major amputation',
};

export const LEVEL_LABEL: Record<AmputationLevel, string> = {
  none: 'no amputation',
  toe_disarticulation: 'toe disarticulation',
  ray_amputation: 'ray amputation',
  transmetatarsal: 'transmetatarsal amputation',
  lisfranc: 'Lisfranc amputation',
  chopart: 'Chopart amputation',
  syme: 'Syme amputation',
  bka: 'below-knee amputation',
  through_knee: 'through-knee amputation',
  aka: 'above-knee amputation',
};

const PROBABILITY_LABEL: Record<LimbSalvageScore['salvageProbability'], string> = {
  excellent: 'excellent', good: 'good', fair: 'fair', poor: 'poor', very_poor: 'very poor',
};

/** The care options, as the clinician records the patient's and family's choice. */
export const CARE_OPTION_LABEL: Record<LimbSalvageConsentOption | 'not_decided', string> = {
  conservative: 'Conservative limb salvage (wound care and medical optimisation)',
  revascularization: 'Revascularisation (angioplasty or bypass) and wound care',
  minor_amputation: 'Minor amputation (toe, ray or transmetatarsal), keeping the rest of the foot',
  major_amputation: 'Major amputation (below or above the knee)',
  palliative: 'Palliative, comfort-focused care',
  mdt_review: 'Multidisciplinary team review before deciding',
  second_opinion: 'A second opinion at another centre',
  decline_all: 'Declines all the recommended treatment',
  not_decided: 'Not decided yet',
};

// ── The section ─────────────────────────────────────────────────────────────

const CARE_OPTION: EncounterField = {
  id: f('care_option'), label: 'Care option the patient and family chose (Limb Salvage pathway)', kind: 'select',
  help: 'The options and the recommended one are on the "Limb salvage or amputation" card. Signed consent is still taken on the consent form.',
  options: (Object.keys(CARE_OPTION_LABEL) as (keyof typeof CARE_OPTION_LABEL)[]).map(value => ({ value, label: CARE_OPTION_LABEL[value] })),
};

/** "Limb salvage or amputation": the existing amputation-discussion question, and the choice. */
export const LIMB_SALVAGE_SECTION: EncounterSection = {
  id: f('limb_salvage'),
  title: 'Limb salvage or amputation',
  intent: 'The Limb Salvage pathway scores this review and suggests the management and any amputation level (card "Limb salvage or amputation"). Record the discussion and the choice here. DRAFT wording.',
  fields: [A.field(DF.amputationDiscussion), CARE_OPTION],
};

// ── Reading the review into the Limb Salvage assessment ─────────────────────

export interface DfuLimbSalvageInput {
  /** What the Limb Salvage engine reads. Blank answers stay undefined. */
  assessment: Partial<LimbSalvageAssessment>;
  /** Asked in this review but not answered. */
  notRecorded: string[];
  /** Scored by the Limb Salvage pathway but not asked in this review. */
  notAsked: string[];
  /** A measured, compressible ABI (0–1.40), else null. */
  abi: number | null;
  /** The toe pressure (mmHg) the decision uses when there is no usable ABI, else null. */
  toePressure: number | null;
  /** Why the decision is held; null when blood flow is measured. */
  holdReason: string | null;
  /** All three WIfI components graded (a partial grading is used for the wound score only). */
  wifiComplete: boolean;
}

const WAVEFORMS = ['triphasic', 'biphasic', 'monophasic', 'absent'] as const;
type Waveform = typeof WAVEFORMS[number];

/** Answers of the review in the debridement module's namespace (for its WIfI / SINBAD / osteomyelitis readings). */
const oldOf = (a: EncounterAnswers) => A.answersToOld(a);

function abiReading(a: EncounterAnswers): { abi: number | null; toe: number | null; holdReason: string | null; noncompressible: boolean } {
  const p = pressuresFrom(a, f);
  const toe = numOf(a, f('toe_pressure'));
  const r = p && p.ankleMmHg != null ? calculateAbi(p, { calcificationRisk: calcificationRisk(a) }) : null;
  if (r?.value != null && r.category !== 'noncompressible') return { abi: r.value, toe: null, holdReason: null, noncompressible: false };
  const noncompressible = r?.category === 'noncompressible';
  // No usable ABI: a toe pressure decides (WIfI toe bands; owner-confirmed 27 Dec 2026). The
  // review's TBI is calculated from this toe pressure, so it never decides on its own here.
  if (toe != null && toe >= 0) return { abi: null, toe, holdReason: null, noncompressible };
  if (noncompressible) {
    return { abi: null, toe: null, noncompressible, holdReason: 'The ABI is above 1.40 (non-compressible), so it cannot show the blood flow: measure a toe pressure' };
  }
  if (p?.ankleMmHg != null) return { abi: null, toe: null, noncompressible, holdReason: `${HOLD_TEXT}: the ankle pressure is recorded but no brachial pressure, so there is no ABI` };
  return { abi: null, toe: null, noncompressible, holdReason: HOLD_TEXT };
}

/** The review's answers as a Limb Salvage assessment. Pure. */
export function dfuLimbSalvageInput(answers: EncounterAnswers, patient: ReviewPatient): DfuLimbSalvageInput {
  const a = answers;
  const old = oldOf(a);
  const notRecorded: string[] = [];
  const notAsked: string[] = [
    'Arterial occlusion map (Doppler / angiogram)', 'Previous debridement', 'Diabetes duration', 'MUST score',
    'Ankle joint integrity', 'White cell count', 'qSOFA', 'Retinopathy',
  ];
  const out: Partial<LimbSalvageAssessment> = {};

  // Patient
  if (patient.ageYears != null) out.patientAge = patient.ageYears; else notRecorded.push('Age (date of birth)');
  // Sex is not scored; it is kept on the saved record only when recorded (never assumed).
  if (patient.sex) out.patientGender = patient.sex;
  const side = a[f('side')];
  if (side === 'right' || side === 'left') out.affectedSide = side; else notRecorded.push('Foot (right or left)');

  // Wound
  const wagner = a[f('wagner')];
  if (typeof wagner === 'string' && /^[0-5]$/.test(wagner)) out.wagnerGrade = Number(wagner) as WagnerGrade;
  else notRecorded.push('Wagner grade');
  const wifi = DF.wifiResultOf(old);
  if (wifi?.wound.grade != null) {
    // calculateWoundScore reads only the wound grade; the saved record keeps WIfI only when all three are graded.
    out.wifiClassification = {
      wound: wifi.wound.grade, ischemia: wifi.ischaemia.grade ?? 0, footInfection: wifi.footInfection.grade ?? 0,
    };
  } else notRecorded.push('WIfI wound grade (wound assessment)');
  const sinbad = DF.sinbadResultOf(old);
  if (sinbad) {
    const { site, ischemia, neuropathy, bacterialInfection, area, depth, total } = sinbad;
    out.sinbadScore = { site, ischemia, neuropathy, bacterialInfection, area, depth, total };
  }
  const region = a[f('region')];
  const gangrene = a[f('gangrene')];
  const place = gangrene === 'dry_toe' || gangrene === 'wet_toe' ? 'toe(s)'
    : region === 'forefoot' ? 'forefoot' : region === 'midfoot' ? 'midfoot' : region === 'hindfoot' ? 'heel / hindfoot' : null;
  if (place) out.woundLocation = `${out.affectedSide ? `${out.affectedSide} ` : ''}${place}`;
  else notRecorded.push('Ulcer site');
  const area = reviewAreaCm2(old);
  if (area != null) {
    out.woundSize = { length: numOf(a, 'core.wound_length') ?? 0, width: numOf(a, 'core.wound_width') ?? 0, depth: numOf(a, 'core.wound_depth') ?? 0, area };
  }
  // Duration: the lower bound of the answer band (scores the minimum).
  const presentation = a[f('presentation')];
  if (presentation === 'under_1w') out.woundDuration = 0;
  else if (presentation === '1_4w') out.woundDuration = 7;
  else if (presentation === 'over_4w') out.woundDuration = 29;
  else notRecorded.push('Time from the first sign to presentation');

  // Blood flow
  const flow = abiReading(a);
  const waveform = a[f('waveform')];
  const arterial: DopplerFindings['arterial'] = {
    femoralArtery: 'not_assessed', poplitealArtery: 'not_assessed', anteriorTibialArtery: 'not_assessed',
    posteriorTibialArtery: 'not_assessed', dorsalisPedisArtery: 'not_assessed', peronealArtery: 'not_assessed',
    ...(flow.abi != null ? { abi: flow.abi } : {}),
    ...(flow.toe != null ? { toePressure: flow.toe } : {}),
    ...(typeof waveform === 'string' && (WAVEFORMS as readonly string[]).includes(waveform) ? { waveform: waveform as Waveform } : {}),
    calcification: flow.noncompressible,
  };
  out.dopplerFindings = {
    arterial,
    venous: {
      greatSaphenousVein: 'not_assessed', smallSaphenousVein: 'not_assessed', poplitealVein: 'not_assessed', femoralVein: 'not_assessed',
      deepVeinThrombosis: false, chronicVenousInsufficiency: false,
    },
  };
  if (flow.abi == null && flow.toe == null) notRecorded.push('ABI (ankle and both brachial pressures) or toe pressure');
  if (!arterial.waveform) notRecorded.push('Pedal Doppler waveform');

  // Neuropathy
  const mono = a[f('monofilament')];
  if (mono === 'lost') out.monofilamentTest = true;
  else if (mono === 'intact') out.monofilamentTest = false;
  else notRecorded.push('Monofilament');
  const vibration = a[f('vibration')];
  if (vibration === 'absent') out.vibrationSense = true;
  else if (vibration === 'present') out.vibrationSense = false;

  // Bone
  const mri = a[f('mri')], bone = a[f('bone_sample')], osteoType = a[f('osteo_type')];
  out.osteomyelitis = {
    suspected: DF.osteoSuspected(old),
    probeToBone: isOneOf(a, f('probe_to_bone'), 'positive'),
    radiographicChanges: isOneOf(a, f('xray'), 'osteomyelitis'),
    mriFindings: mri === 'osteomyelitis' ? 'positive' : mri === 'no_osteomyelitis' ? 'negative' : 'not_done',
    boneBiopsy: bone === 'positive' ? 'positive' : bone === 'negative' ? 'negative' : 'not_done',
    affectedBones: [],
    ...(osteoType === 'acute' || osteoType === 'chronic' ? { chronicity: osteoType } : {}),
  };
  if (!answered(a, f('probe_to_bone'))) notRecorded.push('Probe-to-bone test');

  // Infection: IWGDF/IDSA grade 4 means 2 or more SIRS criteria; grades 1–3 have none.
  const grade = a[f('infection_grade')];
  const crp = numOf(a, f('crp')), esr = numOf(a, f('esr'));
  if (grade === '1' || grade === '2' || grade === '3' || grade === '4') {
    out.sepsis = {
      clinicalFeatures: { alteredMentalStatus: false, qsofaScore: 0 },
      laboratoryFeatures: { ...(crp != null ? { crp } : {}), ...(esr != null ? { esr } : {}) },
      sirsScore: grade === '4' ? 2 : 0,
      sepsisSeverity: grade === '4' ? 'sirs' : 'none',
    };
  } else notRecorded.push('Infection grade');

  // Kidneys (the review's kidney answer; CKD 4–5 scores as stage 4, the minimum).
  const renal = a['core.renal'];
  if (renal === 'normal') out.renalStatus = { onDialysis: false };
  else if (renal === 'ckd_3') out.renalStatus = { onDialysis: false, ckdStage: 3 };
  else if (renal === 'ckd_4_5') out.renalStatus = { onDialysis: false, ckdStage: 4 };
  else if (renal === 'dialysis') out.renalStatus = { onDialysis: true, ckdStage: 5 };
  else notRecorded.push('Kidney function');

  // Comorbidities
  const dmType = a[f('diabetes_type')];
  const cardiac = chosen(a, 'core.cardiac');
  const history = chosen(a, f('history'));
  const hba1c = numOf(a, 'core.hba1c');
  if (!answered(a, 'core.cardiac')) notRecorded.push('Heart disease');
  if (!answered(a, 'core.smoking')) notRecorded.push('Smoking');
  if (!answered(a, 'core.pvd')) notRecorded.push('Peripheral arterial disease');
  if (hba1c == null) notRecorded.push('HbA1c');
  out.comorbidities = {
    diabetesType: (dmType === 'type_1' ? 'type1' : dmType === 'type_2' ? 'type2' : 'other'),
    ...(hba1c != null ? { hba1c } : {}),
    onInsulin: isOneOf(a, 'core.diabetes', 'insulin'),
    oralHypoglycemics: [],
    hypertension: cardiac.includes('hypertension'),
    coronaryArteryDisease: cardiac.includes('ihd'),
    heartFailure: cardiac.includes('heart_failure'),
    previousMI: false,
    previousStroke: false,
    peripheralVascularDisease: isOneOf(a, 'core.pvd', 'confirmed', 'revascularised') || (flow.abi != null && flow.abi < 0.9),
    chronicKidneyDisease: renal === 'ckd_3' || renal === 'ckd_4_5' || renal === 'dialysis',
    retinopathy: false,
    neuropathy: mono === 'lost',
    previousAmputation: history.includes('previous_minor') || history.includes('previous_major') || isOneOf(a, f('contralateral'), 'amputated'),
    smoking: isOneOf(a, 'core.smoking', 'current'),
  };

  // Nutrition (g/L; the engine normalises the unit)
  const albumin = numOf(a, 'core.albumin');
  if (albumin != null) out.albumin = albumin; else notRecorded.push('Serum albumin');
  if (patient.bmi != null) out.bmi = patient.bmi;

  return { assessment: out, notRecorded, notAsked, abi: flow.abi, toePressure: flow.toe, holdReason: flow.holdReason, wifiComplete: !!wifi?.complete };
}

// ── The decision ────────────────────────────────────────────────────────────

export interface DfuLimbSalvageDecision {
  input: DfuLimbSalvageInput;
  score: LimbSalvageScore;
  /** True until a usable ABI or a toe pressure is recorded: no management, no level. */
  held: boolean;
  management: LimbSalvageAssessment['recommendedManagement'] | null;
  level: AmputationLevel | null;
  /** The care options to discuss; while held, every option and none recommended. */
  options: LimbSalvageCarePlanOption[];
  recommendations: LimbSalvageRecommendation[];
}

/** Something the pathway can score: the classification has been started. */
export const hasClassification = (a: EncounterAnswers) =>
  answered(a, f('wagner')) || answered(a, f('region')) || answered(a, f('gangrene'));

/** The Limb Salvage pathway on this review's answers, or null before the classification is started. */
export function dfuLimbSalvageDecision(answers: EncounterAnswers, patient: ReviewPatient): DfuLimbSalvageDecision | null {
  if (!hasClassification(answers)) return null;
  const input = dfuLimbSalvageInput(answers, patient);
  const score = calculateLimbSalvageScore(input.assessment);
  const scored = { ...input.assessment, limbSalvageScore: score };
  const recommendations = generateRecommendations(scored);
  if (input.holdReason) {
    // Held: list every option (a minor and a major level are passed only so
    // the engine includes both) and recommend none. Nothing assumes blood flow.
    const options = generateConsentOptions({ ...scored, recommendedManagement: 'minor_amputation', recommendedAmputationLevel: 'bka' })
      .map(o => ({ ...o, recommended: false }));
    return { input, score, held: true, management: null, level: null, options, recommendations };
  }
  const level = recommendAmputationLevel(scored);
  const management = determineManagement({ ...scored, recommendedAmputationLevel: level });
  const options = generateConsentOptions({ ...scored, recommendedManagement: management, recommendedAmputationLevel: level });
  return { input, score, held: false, management, level, options, recommendations };
}

const MISSING_LABEL: Record<string, string> = { albumin: 'Serum albumin', mustScore: 'MUST score' };

/** Everything that scored 0 for want of an answer, once each. */
export function missingOf(d: DfuLimbSalvageDecision): string[] {
  const fromEngine = (d.score.missingInputs ?? [])
    // The engine's ABI line says it assumes good flow; this review holds the decision instead.
    .filter(m => !m.startsWith('ABI') && m !== 'Doppler waveform' && m !== 'HbA1c' && m !== 'eGFR / CKD stage' && m !== 'Diabetes duration')
    .map(m => MISSING_LABEL[m] ?? m);
  return [...new Set([...d.input.notRecorded, ...fromEngine, ...d.input.notAsked])];
}

export function decisionText(d: DfuLimbSalvageDecision): string {
  if (d.held) return `Decision held: ${d.input.holdReason}.`;
  const level = d.level && d.level !== 'none' ? `; amputation level ${LEVEL_LABEL[d.level]}` : '';
  return `Recommended: ${MANAGEMENT_LABEL[d.management!]}${level}.`;
}

const RISK_LEVEL = { low: 'low', moderate: 'moderate', high: 'high', very_high: 'very_high' } as const;

/** The card: score, salvage chance, the decision (or the hold), the options, what is missing. */
export const dfuLimbSalvageScore: ScoreRule = ({ phase, answers, patient }) => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return null;
  const d = dfuLimbSalvageDecision(answers, patient);
  if (!d) return null;
  const prob = PROBABILITY_LABEL[d.score.salvageProbability];
  const urgent = d.recommendations.filter(r => r.category === 'immediate').map(r => `${r.recommendation} (${r.timeframe ?? 'now'})`);
  const opts = d.options.map(o => `${o.label}${o.recommended ? ' (recommended)' : ''}`);
  const out: ComputedScore = {
    id: LIMB_SALVAGE_SCORE_ID,
    name: 'Limb salvage or amputation (Limb Salvage pathway)',
    abbreviation: 'Limb salvage',
    total: d.score.totalScore,
    max: d.score.maxScore,
    band: {
      label: d.held ? `Salvage chance ${prob} (${d.score.percentage}%): ${HOLD_TEXT.toLowerCase()}` : `Salvage chance ${prob} (${d.score.percentage}%): ${MANAGEMENT_LABEL[d.management!]}`,
      level: RISK_LEVEL[d.score.riskCategory],
      interpretation: `${decisionText(d)} Unanswered items score 0, so the score is a minimum. DRAFT: the Limb Salvage page's thresholds, awaiting owner confirmation.`,
    },
    incomplete: missingOf(d),
    source: 'limbSalvageService (calculateLimbSalvageScore, determineManagement, recommendAmputationLevel, generateConsentOptions): the Limb Salvage page’s own pathway',
    detail: [
      decisionText(d),
      `Care options to discuss: ${opts.join('; ')}${d.held ? '. None is marked recommended until blood flow is measured.' : '.'}`,
      ...urgent,
    ],
  };
  if (!d.held && d.management === 'major_amputation') {
    out.flag = { level: 'amber', reason: `Limb Salvage pathway suggests a major amputation (${d.level ? LEVEL_LABEL[d.level] : 'level to be decided'}): multidisciplinary and family discussion before any decision.` };
  }
  return out;
};

// ── The plan lines ──────────────────────────────────────────────────────────

const why = (d: DfuLimbSalvageDecision) =>
  `Limb Salvage pathway: score ${d.score.totalScore}/${d.score.maxScore} (${d.score.percentage}%), salvage chance ${PROBABILITY_LABEL[d.score.salvageProbability]}${d.input.abi != null ? `, ABI ${d.input.abi}` : d.input.toePressure != null ? `, toe pressure ${d.input.toePressure} mmHg` : ''} (DRAFT)`;

export const dfuLimbSalvagePlan: PlanRule = (ctx: PlanContext) => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const d = dfuLimbSalvageDecision(ctx.answers, ctx.patient);
  if (!d) return null;
  const a = ctx.answers;
  const choice = a[f('care_option')];
  const chosenLabel = typeof choice === 'string' && choice in CARE_OPTION_LABEL ? CARE_OPTION_LABEL[choice as keyof typeof CARE_OPTION_LABEL] : null;
  const parts: (PlanContribution | null | false)[] = [];
  if (d.held) {
    parts.push({ problem: { investigations: [L(`${HOLD_TEXT}: the limb salvage or amputation decision waits for measured blood flow`, `${why(d)}. ${d.input.holdReason}`)] } });
  } else {
    const level = d.level && d.level !== 'none' ? ` (${LEVEL_LABEL[d.level]})` : '';
    parts.push({ problem: { treatment: [L(`Limb salvage or amputation: ${MANAGEMENT_LABEL[d.management!]}${level}`, why(d))] } });
    if (d.management === 'major_amputation') {
      parts.push({ problem: { referrals: [L('Multidisciplinary review (surgery, vascular, diabetes, anaesthesia, rehabilitation) and a family meeting before deciding on a major amputation', why(d), 'urgent')] } });
    }
    if ((d.management === 'minor_amputation' || d.management === 'major_amputation') && isOneOf(a, f('amputation_discussion'), 'not_yet', 'not_relevant')) {
      parts.push({ cautions: [`The Limb Salvage pathway suggests ${MANAGEMENT_LABEL[d.management]}, but amputation is recorded as ${isOneOf(a, f('amputation_discussion'), 'not_yet') ? 'not yet discussed' : 'not relevant now'}: discuss it with the patient and family before theatre.`] });
    }
  }
  if (chosenLabel && choice !== 'not_decided') {
    parts.push({ problem: { treatment: [L(`Care option chosen by the patient and family: ${chosenLabel}`, 'Recorded at this review (Limb Salvage care options)')] } });
    const offered = d.options.some(o => o.id === choice);
    if (!offered) parts.push({ cautions: [`The chosen care option (${chosenLabel}) is not among the options the Limb Salvage pathway lists for this patient: check the choice and record why.`] });
  } else if (d.held || d.management !== 'conservative') {
    parts.push({ problem: { treatment: [L('Discuss the limb salvage care options with the patient and family and record their choice', `${why(d)}; options are on the "Limb salvage or amputation" card`)] } });
  }
  return merge(...parts);
};
