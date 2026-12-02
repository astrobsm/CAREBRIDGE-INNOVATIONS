/**
 * Everything the medical scribe reads about one patient, from this device's
 * database (Dexie). Shared by the Medical Scribe Summary panel (a live query)
 * and the Medical Scribe case analysis (report/gather.ts), so both read the
 * record the same way.
 */
import { db } from '../../../database';
import { forPatient } from './scribeService';
import type { ScribeSources } from './scribeSummary';

export async function loadScribeSources(patientId: string): Promise<ScribeSources | null> {
  const patient = await db.patients.get(patientId);
  if (!patient) return null;
  const [admissions, encounters, rounds, prescriptions, investigations, vitals, surgeries, problems, planItems, scribe, mdtEntries] = await Promise.all([
    db.admissions.where('patientId').equals(patientId).toArray(),
    db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
    db.wardRounds.toArray(),
    db.prescriptions.where('patientId').equals(patientId).toArray(),
    db.investigations.where('patientId').equals(patientId).toArray(),
    db.vitalSigns.where('patientId').equals(patientId).toArray(),
    db.surgeries.where('patientId').equals(patientId).toArray(),
    db.clinicalProblems.where('patientId').equals(patientId).toArray(),
    db.clinicalPlanItems.where('patientId').equals(patientId).toArray(),
    forPatient(patientId),
    db.mdtEntries.where('patientId').equals(patientId).toArray(),
  ]);
  return {
    patient, admissions, encounters, prescriptions, investigations, surgeries, scribe, mdtEntries,
    problems: problems.filter(p => p.status !== 'withdrawn'),
    planItems: planItems.filter(p => p.status !== 'withdrawn'),
    vitals: vitals.sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()),
    wardRoundEntries: rounds.flatMap(r => (r.patients || []).filter(p => p.patientId === patientId).map(p => ({
      date: r.roundDate, roundType: r.roundType, doctor: r.leadDoctorName, diagnosis: p.diagnosis, notes: p.notes, orders: p.orders,
    }))),
  };
}
