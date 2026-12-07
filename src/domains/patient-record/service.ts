/**
 * The patient's record for any module: facts, laboratory results, risks.
 * Reads the device database (Dexie), which the cloud sync keeps current, so
 * it works offline. Nothing here writes.
 */
import { db } from '../../database';
import { latestRisk } from '../riskScores/service';
import type { Investigation, LabRequest } from '../../types';
import { buildPatientFacts, type PatientFacts } from './facts';
import { resolvePatientLabs, type LabOptions, type RecordLabs } from './labs';
import { latestAsa, type LatestRisks } from './risks';

/** The raw rows the facts are built from (also read by the live hook). */
export async function loadFactsSources(patientId: string) {
  const [patient, admissions, encounters, vitals, problems, adverseEvents] = await Promise.all([
    db.patients.get(patientId),
    db.admissions.where('patientId').equals(patientId).toArray(),
    db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
    db.vitalSigns.where('patientId').equals(patientId).toArray(),
    db.clinicalProblems.where('patientId').equals(patientId).toArray(),
    db.adverseEvents.where('patientId').equals(patientId).toArray(),
  ]);
  return { patient: patient ?? null, admissions, encounters, vitals, problems, adverseEvents };
}

export async function getPatientFacts(patientId: string): Promise<PatientFacts> {
  return buildPatientFacts(await loadFactsSources(patientId));
}

export async function loadLabSources(patientId: string): Promise<{ investigations: Investigation[]; labRequests: LabRequest[] }> {
  const [investigations, labRequests] = await Promise.all([
    db.investigations.where('patientId').equals(patientId).toArray(),
    db.labRequests.where('patientId').equals(patientId).toArray(),
  ]);
  return { investigations, labRequests };
}

/** Latest value per analyte from investigations AND the Laboratory page's results. Sex from the patient record when not given. */
export async function getPatientLabs(patientId: string, opts: LabOptions = {}): Promise<RecordLabs> {
  const { investigations, labRequests } = await loadLabSources(patientId);
  const sex = opts.sex !== undefined ? opts.sex : (await db.patients.get(patientId))?.gender ?? null;
  return resolvePatientLabs(investigations, labRequests, { ...opts, sex });
}

/** Caprini and Braden (latest in the risk history) and ASA (this surgery's assessment, else the newest). */
export async function latestRisks(patientId: string, surgeryId?: string | null): Promise<LatestRisks> {
  const [caprini, braden, assessments] = await Promise.all([
    latestRisk(patientId, 'caprini'),
    latestRisk(patientId, 'braden'),
    db.preoperativeAssessments.where('patientId').equals(patientId).toArray(),
  ]);
  return { caprini, braden, asa: latestAsa(assessments, surgeryId) };
}
