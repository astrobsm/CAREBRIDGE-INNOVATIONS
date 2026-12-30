/**
 * Reads everything a briefing needs from this device's records (Dexie only;
 * the slide builder is not imported here, so pages can watch cheaply).
 */
import { db } from '../../database/db';
import type { BriefingData } from './buildBriefing';
import { RECORD_TABLES } from './record/recordSlides';
import type { Row } from './record/describe';

/**
 * 'ward' is any hospital patient: admitted (the active admission's briefing),
 * or not admitted (a clinic / outpatient briefing, admission null). The
 * database knows only 'ward' and 'home_care', so outpatients stay 'ward'.
 */
export type BriefingTarget = { setting: 'home_care'; enrolmentId: string } | { setting: 'ward'; patientId: string };

/**
 * Every entry made for the patient, table by table (record/tables.ts). A table
 * this device cannot read (an older database, a table not yet synced) is left
 * out rather than the deck.
 */
export async function loadRecord(patientId: string): Promise<NonNullable<BriefingData['record']>> {
  const rows: Record<string, Row[]> = {};
  const tableOf = (name: string) => { try { return db.table(name); } catch { return null; } };
  const byPatient = async (name: string): Promise<Row[]> => {
    const t = tableOf(name);
    if (!t) return [];
    try { return (await t.where('patientId').equals(patientId).toArray()) as Row[]; } catch { return []; }
  };
  await Promise.all(RECORD_TABLES.filter(t => t.by === 'patientId').map(async t => { rows[t.table] = await byPatient(t.table); }));
  const ids = (name: string) => (rows[name] ?? []).map(r => String(r.id ?? '')).filter(Boolean);
  const byParent = async (name: string, key: string, parents: string[]): Promise<Row[]> => {
    const t = tableOf(name);
    if (!t || !parents.length) return [];
    try { return (await t.where(key).anyOf(parents).toArray()) as Row[]; } catch { return []; }
  };
  rows.admissionNotes = await byParent('admissionNotes', 'admissionId', ids('admissions'));
  rows.treatmentProgress = await byParent('treatmentProgress', 'treatmentPlanId', ids('treatmentPlans'));
  const [scannedDocuments, visitPhotos] = await Promise.all([byPatient('scannedDocuments'), byPatient('homeCareVisitPhotos')]);
  return { rows, scannedDocuments, visitPhotos };
}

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
  // Transfusions for the result trend charts (a store this device cannot read leaves the markers out).
  const [bloodTransfusions, transfusionOrders] = await Promise.all([
    read(() => db.bloodTransfusions.where('patientId').equals(patientId).toArray()),
    read(() => db.transfusionOrders.where('patientId').equals(patientId).toArray()),
  ]);
  const record = await loadRecord(patientId);
  // Names for entries that keep only a user id (every staff member: a short list).
  const users = await read(() => db.users.toArray());
  const clinicianNames = Object.fromEntries(users.map(u => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ')]));
  const hospitalId = admission?.hospitalId ?? enrolment?.hospitalId ?? patient.registeredHospitalId;
  const hospital = hospitalId ? await db.hospitals.get(hospitalId) : undefined;
  return {
    setting: target.setting, patient, admission, enrolment,
    problems, treatmentPlans, prescriptions, vitals, labRequests, surgeries, wounds, nutritionPlans,
    woundAssessments, investigations, photos, mdtEntries, encounters, progress, clinicianNames, record,
    transfusions: { transfusions: bloodTransfusions, orders: transfusionOrders },
    hospitalName: hospital?.name,
  };
}
