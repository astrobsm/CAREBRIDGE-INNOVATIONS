/**
 * Saving and reopening lymphoedema assessments.
 *
 * The assessment page computes staging, scores and the treatment protocols on
 * the screen. This file turns what was entered and what was computed into the
 * stored record (Dexie lymphedemaAssessments, Supabase lymphedema_assessments),
 * and turns a stored record back into the page's form values and results so a
 * saved assessment can be reopened.
 *
 * Every field written has a column in the cloud table, so a record survives
 * the round trip through the cloud. Dates follow the table's type (Date
 * objects on the device; the sync sends them as ISO strings).
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import type { BilateralMeasurementValue } from './components/BilateralMeasurements';
import type { VolumeAssessment } from './services/limbVolume';
import {
  calculateFunctionalImpactScore, calculateQualityOfLifeScore, calculateSeverityScore, determineCampisiStage,
  determineISLStage, evaluateDebulkingCandidacy, generateCDTIntensivePlan, generateCDTMaintenancePlan,
  generateInfectionControlPlan, generateSurgicalPlan, generateTreatmentTimeline,
} from './services/lymphedemaService';
import type {
  AssessmentStatus, CampisiStage, CDTIntensivePlan, CDTMaintenancePlan, DebulkingCriteria,
  FunctionalImpactScore, InfectionControlPlan, ISLStage, LymphedemaAssessment, LymphedemaEtiology,
  LymphedemaLimb, LymphedemaSeverityScore, PittingGrade, QualityOfLifeScore, SkinCondition,
  StemmerSignResult, SurgicalPlan, TissueConsistency, TreatmentPhase, TreatmentTimeline,
} from './types';

/**
 * The page's own vocabulary for the limb and the cause. It differs from the
 * model's (LymphedemaLimb, LymphedemaEtiology) and is stored as the page
 * wrote it; the patient's record reads both.
 */
export type FormLimb =
  | 'upper_left' | 'upper_right' | 'lower_left' | 'lower_right'
  | 'upper_bilateral' | 'lower_bilateral' | 'genital' | 'head_neck' | 'trunk';
export type FormEtiology =
  | 'primary_congenital' | 'primary_praecox' | 'primary_tarda'
  | 'secondary_surgery' | 'secondary_radiation' | 'secondary_infection'
  | 'secondary_trauma' | 'secondary_malignancy' | 'secondary_cvi'
  | 'secondary_obesity' | 'secondary_immobility' | 'mixed';

/** The assessment form's values (the page's zod schema has the same shape). */
export interface LymphoedemaFormInputs {
  patientId: string;
  affectedLimb: FormLimb;
  etiology: FormEtiology;
  pittingGrade: number;
  tissueConsistency: 'normal' | 'soft_pitting' | 'firm_non_pitting' | 'fibrotic' | 'woody_hard' | 'mixed';
  stemmerSign: 'positive' | 'equivocal' | 'negative' | 'not_tested';
  limbElevationResponse: 'reduces_significantly' | 'reduces_partially' | 'no_change';
  skinConditions: string[];
  episodesOfCellulitisPerYear: number;
  hasActiveInfection: boolean;
  rangeOfMotion: number;
  gripOrAmbulation: number;
  adl: number;
  occupation: number;
  qolAppearance: number;
  qolSymptoms: number;
  qolEmotions: number;
  qolFunction: number;
  qolOverall: number;
  bmi: number;
  previousCDTMonths: number;
  previousCDTVolumeReductionPercent: number;
  patientMotivated: boolean;
  psychosocialImpact: string;
  comorbidities: string[];
  clinicalNotes?: string;
}

/** What the page computed from the inputs. */
export interface LymphoedemaResults {
  islStage: ISLStage;
  campisiStage: CampisiStage;
  severityScore: LymphedemaSeverityScore;
  functionalImpactScore: FunctionalImpactScore;
  qualityOfLifeScore: QualityOfLifeScore;
  infectionControlPlan: InfectionControlPlan;
  cdtIntensivePlan: CDTIntensivePlan;
  cdtMaintenancePlan: CDTMaintenancePlan;
  debulkingCriteria: DebulkingCriteria;
  surgicalPlan: SurgicalPlan | null;
  treatmentTimeline: TreatmentTimeline;
}

/**
 * Staging, scores and protocols from the form and the side-aware volume
 * comparison. Moved here unchanged from the page so the page and the saved
 * record share one computation.
 */
export function assessLymphoedema(data: LymphoedemaFormInputs, volumeAssessment: VolumeAssessment | null): LymphoedemaResults {
  // Volume comes from the side-aware comparison, which returns null when
  // the laterality does not support one — bilateral disease with no
  // baseline being the ordinary case.
  const volExcess: number | null = volumeAssessment?.excessPercent ?? null;
  const volExcessMl: number = volumeAssessment?.excessMl ?? 0;
  const skin = data.skinConditions as SkinCondition[];
  const tissue = data.tissueConsistency as TissueConsistency;
  const limb = data.affectedLimb as unknown as LymphedemaLimb;
  const functionalImpairment = Math.max(data.rangeOfMotion, data.gripOrAmbulation, data.adl, data.occupation);

  const isl = determineISLStage(
    data.pittingGrade as PittingGrade, tissue, data.limbElevationResponse, skin, volExcess,
    data.stemmerSign as StemmerSignResult,
  );
  const campisi = determineCampisiStage(
    isl, volExcess, data.limbElevationResponse, data.episodesOfCellulitisPerYear, tissue, skin, data.rangeOfMotion,
  );
  const severity = calculateSeverityScore(volExcess, skin, tissue, data.episodesOfCellulitisPerYear, functionalImpairment);
  const functional = calculateFunctionalImpactScore(data.rangeOfMotion, data.gripOrAmbulation, data.adl, data.occupation);
  const qol = calculateQualityOfLifeScore(data.qolAppearance, data.qolSymptoms, data.qolEmotions, data.qolFunction, data.qolOverall);
  const infection = generateInfectionControlPlan(skin, data.episodesOfCellulitisPerYear, data.etiology as unknown as LymphedemaEtiology);
  const intensive = generateCDTIntensivePlan({
    islStage: isl,
    affectedLimb: limb,
    volumeExcessPercent: volExcess,
    skinConditions: skin,
    tissueConsistency: tissue,
    severity: severity.severity,
    comorbidities: data.comorbidities,
  });
  const maintenance = generateCDTMaintenancePlan({
    affectedLimb: limb,
    severity: severity.severity,
    islStage: isl,
    bmi: data.bmi,
  });
  const debulking = evaluateDebulkingCandidacy({
    islStage: isl,
    tissueConsistency: tissue,
    volumeExcessPercent: volExcess,
    volumeExcessMl: volExcessMl,
    episodesOfCellulitisPerYear: data.episodesOfCellulitisPerYear,
    functionalImpairment,
    psychosocialImpact: data.psychosocialImpact || 'Not assessed',
    bmi: data.bmi,
    hasActiveInfection: data.hasActiveInfection,
    cdtMonths: data.previousCDTMonths,
    cdtVolumeReductionPercent: data.previousCDTVolumeReductionPercent,
    patientMotivated: data.patientMotivated,
  });
  const plan: SurgicalPlan | null = debulking.meetsThreshold
    ? generateSurgicalPlan(
      'debulking_suction_assisted',
      {
        affectedLimb: limb,
        islStage: isl,
        volumeExcessMl: volExcessMl,
        volumeExcessPercent: volExcess,
        skinConditions: skin,
        severity: severity.severity,
      },
      'To be assigned',
    )
    : null;
  const timeline = generateTreatmentTimeline({
    islStage: isl,
    severity: severity.severity,
    hasActiveInfection: data.hasActiveInfection,
    skinConditions: skin,
    cdtIntensiveWeeks: intensive.durationWeeks,
    isSurgicalCandidate: debulking.meetsThreshold,
    surgicalProcedure: debulking.meetsThreshold ? 'debulking_suction_assisted' : undefined,
  });
  return {
    islStage: isl,
    campisiStage: campisi,
    severityScore: severity,
    functionalImpactScore: functional,
    qualityOfLifeScore: qol,
    infectionControlPlan: infection,
    cdtIntensivePlan: intensive,
    cdtMaintenancePlan: maintenance,
    debulkingCriteria: debulking,
    surgicalPlan: plan,
    treatmentTimeline: timeline,
  };
}

export interface AssessmentAuthor {
  id: string;
  name: string;
}

export interface BuildLymphoedemaArgs {
  inputs: LymphoedemaFormInputs;
  results: LymphoedemaResults;
  measurements: BilateralMeasurementValue;
  volume: VolumeAssessment | null;
  author: AssessmentAuthor;
  hospitalId?: string;
  /** The saved assessment being updated, if any. */
  prev?: LymphedemaAssessment;
  now?: Date;
  newId?: () => string;
}

/** Finite, rounded to 2 dp, and within the cloud column's range; otherwise null. */
function numeric(v: number | null | undefined, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const r = Math.round(v * 100) / 100;
  return Math.abs(r) < max ? r : null;
}

/**
 * The status shown in the patient's record. A candidate for debulking says
 * so; otherwise the assessment has produced a treatment plan to follow.
 */
export function statusFor(results: Pick<LymphoedemaResults, 'debulkingCriteria'>): AssessmentStatus {
  return results.debulkingCriteria?.meetsThreshold ? 'surgical_candidate' : 'active_treatment';
}

/** The phase the generated plan starts with: infection first if it is active. */
export function phaseFor(inputs: Pick<LymphoedemaFormInputs, 'hasActiveInfection'>): TreatmentPhase {
  return inputs.hasActiveInfection ? 'infection_control' : 'cdt_intensive';
}

/** Volumes of the affected and the other limb, when exactly one limb is affected. */
function unilateralVolumes(volume: VolumeAssessment | null): { affected: number | null; other: number | null } {
  if (!volume) return { affected: null, other: null };
  if (volume.laterality === 'right_only') return { affected: volume.right.volumeMl, other: volume.left.volumeMl };
  if (volume.laterality === 'left_only') return { affected: volume.left.volumeMl, other: volume.right.volumeMl };
  return { affected: null, other: null };
}

/**
 * The record to store. Pure. An update keeps the id, the assessment date,
 * the assessor and the creation time, and appends to the audit log.
 */
export function buildLymphoedemaRecord(a: BuildLymphoedemaArgs): LymphedemaAssessment {
  const { inputs, results, measurements, volume, author, prev } = a;
  if (!inputs.patientId) throw new Error('Choose the patient before saving');
  const now = a.now ?? new Date();
  const vols = unilateralVolumes(volume);
  const limb = inputs.affectedLimb;
  return {
    id: prev?.id ?? (a.newId ?? uuidv4)(),
    patientId: inputs.patientId,
    // Left out rather than '' when unknown: the cloud column references hospitals(id).
    hospitalId: (a.hospitalId || prev?.hospitalId || undefined) as string,
    assessmentDate: prev?.assessmentDate ?? now,
    assessedBy: prev?.assessedBy ?? author.id,
    assessedByName: prev?.assessedByName ?? author.name,
    status: statusFor(results),

    etiology: inputs.etiology as LymphedemaEtiology,
    affectedLimb: limb as LymphedemaLimb,
    isUnilateral: !limb.includes('bilateral'),
    comorbidities: [...(inputs.comorbidities ?? [])],
    bmi: inputs.bmi,

    stemmerSign: inputs.stemmerSign,
    kaposi_stemmer_positive: inputs.stemmerSign === 'positive',
    pittingGrade: inputs.pittingGrade as PittingGrade,
    skinConditions: [...(inputs.skinConditions ?? [])] as SkinCondition[],
    tissueConsistency: inputs.tissueConsistency,
    limbElevationResponse: inputs.limbElevationResponse,
    episodesOfCellulitisPerYear: inputs.episodesOfCellulitisPerYear,
    hasActiveInfection: inputs.hasActiveInfection,

    affectedLimbMeasurements: measurements,
    affectedLimbVolumeMl: numeric(vols.affected, 1e8),
    contralateralLimbVolumeMl: numeric(vols.other, 1e8),
    volumeDifferenceMl: numeric(volume?.excessMl, 1e8),
    // NUMERIC(5,2) in the cloud: a percentage beyond ±999.99 is a typing
    // error, and the measurements themselves are kept above to recompute from.
    volumeDifferencePercent: numeric(volume?.excessPercent, 1000),

    islStage: results.islStage,
    campisiStage: results.campisiStage,
    severityScore: results.severityScore,
    functionalImpactScore: results.functionalImpactScore,
    qualityOfLifeScore: results.qualityOfLifeScore,

    currentTreatmentPhase: phaseFor(inputs),
    infectionControlPlan: results.infectionControlPlan,
    cdtIntensivePlan: results.cdtIntensivePlan,
    cdtMaintenancePlan: results.cdtMaintenancePlan,
    debulkingCriteria: results.debulkingCriteria,
    surgicalPlan: results.surgicalPlan,
    treatmentTimeline: results.treatmentTimeline,

    previousCdtMonths: inputs.previousCDTMonths,
    previousCdtVolumeReductionPercent: inputs.previousCDTVolumeReductionPercent,
    patientMotivated: inputs.patientMotivated,
    psychosocialImpact: inputs.psychosocialImpact ?? '',
    clinicalNotes: inputs.clinicalNotes ?? '',

    auditLog: [
      ...(prev?.auditLog ?? []),
      { action: prev ? 'updated' : 'created', performedBy: author.id, performedAt: now },
    ],
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
}

const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
};

/** A stored record back into the form's values (for reopening it). */
export function inputsFromRecord(r: LymphedemaAssessment): LymphoedemaFormInputs {
  const f = r.functionalImpactScore;
  const q = r.qualityOfLifeScore;
  const upper = String(r.affectedLimb ?? '').includes('upper');
  return {
    patientId: r.patientId,
    affectedLimb: r.affectedLimb as unknown as FormLimb,
    etiology: r.etiology as unknown as FormEtiology,
    pittingGrade: num(r.pittingGrade, 0),
    tissueConsistency: r.tissueConsistency ?? 'soft_pitting',
    stemmerSign: r.stemmerSign ?? 'not_tested',
    limbElevationResponse: r.limbElevationResponse ?? 'reduces_partially',
    skinConditions: [...(r.skinConditions ?? [])],
    episodesOfCellulitisPerYear: num(r.episodesOfCellulitisPerYear, 0),
    hasActiveInfection: !!r.hasActiveInfection,
    rangeOfMotion: num(f?.rangeOfMotion, 0),
    gripOrAmbulation: num(upper ? f?.grip_strength : f?.ambulation, 0),
    adl: num(f?.activitiesOfDailyLiving, 0),
    occupation: num(f?.occupation, 0),
    qolAppearance: num(q?.appearance, 0),
    qolSymptoms: num(q?.symptoms, 0),
    qolEmotions: num(q?.emotions, 0),
    qolFunction: num(q?.function, 0),
    qolOverall: num(q?.overallQoL, 5),
    bmi: num(r.bmi, 25),
    previousCDTMonths: num(r.previousCdtMonths, 0),
    previousCDTVolumeReductionPercent: num(r.previousCdtVolumeReductionPercent, 0),
    patientMotivated: r.patientMotivated ?? true,
    psychosocialImpact: r.psychosocialImpact ?? '',
    comorbidities: [...(r.comorbidities ?? [])],
    clinicalNotes: r.clinicalNotes ?? '',
  };
}

/** The ISL stage as the engine types it: a cloud row may carry it as text. */
function islFrom(v: unknown): ISLStage | null {
  if (v === '2_late') return '2_late';
  const n = typeof v === 'string' ? Number(v) : v;
  return n === 0 || n === 1 || n === 2 || n === 3 ? n : null;
}

/** The saved results, when the record has them (assessments saved by this page do). */
export function resultsFromRecord(r: LymphedemaAssessment): LymphoedemaResults | null {
  const isl = islFrom(r.islStage);
  if (isl === null || !r.severityScore || !r.cdtIntensivePlan || !r.cdtMaintenancePlan || !r.debulkingCriteria || !r.treatmentTimeline || !r.infectionControlPlan) {
    return null;
  }
  return {
    islStage: isl,
    campisiStage: r.campisiStage,
    severityScore: r.severityScore,
    functionalImpactScore: r.functionalImpactScore,
    qualityOfLifeScore: r.qualityOfLifeScore,
    infectionControlPlan: r.infectionControlPlan,
    cdtIntensivePlan: r.cdtIntensivePlan,
    cdtMaintenancePlan: r.cdtMaintenancePlan,
    debulkingCriteria: r.debulkingCriteria,
    surgicalPlan: r.surgicalPlan ?? null,
    treatmentTimeline: r.treatmentTimeline,
  };
}

/** The circumference entry as typed, when the record has one. */
export function measurementsFromRecord(r: LymphedemaAssessment): BilateralMeasurementValue | null {
  const m = r.affectedLimbMeasurements as Partial<BilateralMeasurementValue> | null | undefined;
  if (!m || typeof m !== 'object' || Array.isArray(m) || !m.right || !m.left || !m.affected) return null;
  return {
    right: { ...m.right },
    left: { ...m.left },
    affected: { right: !!m.affected.right, left: !!m.affected.left },
    ...(m.baseline ? { baseline: { ...m.baseline } } : {}),
  };
}

/** Save (or update) an assessment on the device, then send it to the cloud. */
export async function saveLymphoedemaAssessment(args: Omit<BuildLymphoedemaArgs, 'prev'> & { id?: string }): Promise<LymphedemaAssessment> {
  const prev = args.id ? await db.lymphedemaAssessments.get(args.id) : undefined;
  const row = buildLymphoedemaRecord({ ...args, prev });
  await db.lymphedemaAssessments.put(row);
  await syncRecord('lymphedemaAssessments', row as unknown as Record<string, unknown>);
  return row;
}
