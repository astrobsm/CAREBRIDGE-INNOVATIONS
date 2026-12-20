/**
 * Loads a patient's briefing from this device's records and rebuilds it
 * whenever any of them change (useLiveQuery), so the deck is always current.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database/db';
import { buildBriefing, type BriefingData } from './buildBriefing';
import type { Briefing } from './types';

export type BriefingTarget = { setting: 'home_care'; enrolmentId: string } | { setting: 'ward'; patientId: string };

/** undefined while loading; null when the patient, enrolment or active admission is not found. */
export async function loadBriefingData(target: BriefingTarget): Promise<BriefingData | null> {
  const enrolment = target.setting === 'home_care' ? await db.homeCareEnrolments.get(target.enrolmentId) : null;
  const patientId = target.setting === 'home_care' ? enrolment?.patientId : target.patientId;
  if (!patientId) return null;
  const patient = await db.patients.get(patientId);
  if (!patient) return null;
  const admission = target.setting === 'ward'
    ? (await db.admissions.where('patientId').equals(patientId).toArray())
      .filter(a => a.status === 'active')
      .sort((a, b) => new Date(b.admissionDate).getTime() - new Date(a.admissionDate).getTime())[0] ?? null
    : null;
  if (target.setting === 'ward' && !admission) return null;
  const [problems, treatmentPlans, prescriptions, vitals, labRequests, surgeries, wounds, nutritionPlans] = await Promise.all([
    db.clinicalProblems.where('patientId').equals(patientId).toArray(),
    db.treatmentPlans.where('patientId').equals(patientId).toArray(),
    db.prescriptions.where('patientId').equals(patientId).toArray(),
    db.vitalSigns.where('patientId').equals(patientId).toArray(),
    db.labRequests.where('patientId').equals(patientId).toArray(),
    db.surgeries.where('patientId').equals(patientId).toArray(),
    db.monitoredWounds.where('patientId').equals(patientId).toArray(),
    db.nutritionPlans.where('patientId').equals(patientId).toArray(),
  ]);
  const hospitalId = admission?.hospitalId ?? enrolment?.hospitalId ?? patient.registeredHospitalId;
  const hospital = hospitalId ? await db.hospitals.get(hospitalId) : undefined;
  return {
    setting: target.setting, patient, admission, enrolment,
    problems, treatmentPlans, prescriptions, vitals, labRequests, surgeries, wounds, nutritionPlans,
    hospitalName: hospital?.name,
  };
}

export function useBriefing(target: BriefingTarget): Briefing | null | undefined {
  const key = target.setting === 'home_care' ? `h:${target.enrolmentId}` : `w:${target.patientId}`;
  return useLiveQuery(async () => {
    const data = await loadBriefingData(target);
    return data ? buildBriefing(data, new Date()) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
