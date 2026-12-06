/**
 * Load a consent link's snapshot from this device's records (Dexie).
 */
import { db } from '../../database';
import { reviewPatientFrom } from '../clinical/procedureReview/engine';
import { actorName } from '../surgery/journey/surgeryWrite';
import { patientFullName } from '../../utils/patientName';
import { buildConsentSnapshot } from './snapshot';
import type { ConsentShareSnapshot } from './types';

/** The snapshot for one surgery, from this device's records. */
export async function loadConsentSnapshot(surgeryId: string, sharedBy: string): Promise<ConsentShareSnapshot> {
  const surgery = await db.surgeries.get(surgeryId);
  const draft = surgery?.preopPackage?.consent;
  if (!surgery || !draft) throw new Error('There is no consent for this operation yet: build the pre-op package first.');
  const [patient, hospital, surgeon] = await Promise.all([
    db.patients.get(surgery.patientId),
    surgery.hospitalId ? db.hospitals.get(surgery.hospitalId) : Promise.resolve(undefined),
    surgery.surgeonId ? db.users.get(surgery.surgeonId) : Promise.resolve(undefined),
  ]);
  if (!patient) throw new Error('Patient not found on this device');
  return buildConsentSnapshot({
    draft, patientName: patientFullName(patient).trim(), ageYears: reviewPatientFrom(patient, new Date()).ageYears,
    hospitalName: hospital?.name, surgeonName: surgeon ? actorName(surgeon) : surgery.surgeon || null,
    scheduledDate: surgery.scheduledDate, sharedBy,
  });
}
