/**
 * Reads everything a briefing needs from this device's records (Dexie only;
 * the slide builder is not imported here, so pages can watch cheaply).
 */
import { db } from '../../database/db';
import type { BriefingData } from './buildBriefing';

/**
 * 'ward' is any hospital patient: admitted (the active admission's briefing),
 * or not admitted (a clinic / outpatient briefing, admission null). The
 * database knows only 'ward' and 'home_care', so outpatients stay 'ward'.
 */
export type BriefingTarget = { setting: 'home_care'; enrolmentId: string } | { setting: 'ward'; patientId: string };

/** null when the patient (or the home care enrolment) is not found. */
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
  const read = async <T,>(f: () => Promise<T[]>): Promise<T[]> => { try { return await f(); } catch { return []; } };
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
  // Added 21 Dec 2026 (photos, wound measurements, doctors' and MDT reviews): a
  // table this device cannot read leaves its slides out rather than the deck.
  const [woundAssessments, photos, mdtEntries, encounters, progress, investigations] = await Promise.all([
    read(() => db.woundAssessments.where('patientId').equals(patientId).toArray()),
    read(() => db.patientPhotos.where('patientId').equals(patientId).toArray()),
    read(() => db.mdtEntries.where('patientId').equals(patientId).toArray()),
    read(() => db.clinicalEncounters.where('patientId').equals(patientId).toArray()),
    read(() => db.problemProgress.where('patientId').equals(patientId).toArray()),
    read(() => db.investigations.where('patientId').equals(patientId).toArray()),
  ]);
  const clinicianIds = [...new Set(encounters.map(x => x.attendingClinician).filter(Boolean))];
  const users = clinicianIds.length ? await read(() => db.users.bulkGet(clinicianIds).then(us => us.filter(Boolean) as NonNullable<typeof us[number]>[])) : [];
  const clinicianNames = Object.fromEntries(users.map(u => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ')]));
  const hospitalId = admission?.hospitalId ?? enrolment?.hospitalId ?? patient.registeredHospitalId;
  const hospital = hospitalId ? await db.hospitals.get(hospitalId) : undefined;
  return {
    setting: target.setting, patient, admission, enrolment,
    problems, treatmentPlans, prescriptions, vitals, labRequests, surgeries, wounds, nutritionPlans,
    woundAssessments, investigations, photos, mdtEntries, encounters, progress, clinicianNames,
    hospitalName: hospital?.name,
  };
}
