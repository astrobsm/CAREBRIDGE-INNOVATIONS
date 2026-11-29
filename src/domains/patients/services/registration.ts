/**
 * Register a new patient: the save path shared by every registration form
 * (New Patient page, patient selector Quick Add, wound monitor).
 *
 * Builds the record with buildRegistrationDraft, refuses a hospital the user
 * may not register at, saves it through registerPatient (which refuses a
 * duplicate number and issues the auto-number), then pushes it to the cloud
 * when online. A failed push is not an error: the record syncs later.
 */

import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database/db';
import { syncRecord } from '../../../services/cloudSyncService';
import type { Patient } from '../../../types';
import { registerPatient, isDuplicateHospitalNumberError } from './patientDedupeService';
import { registrationScopeProblem } from './registrationScope';
import { buildRegistrationDraft, type RegistrationInput } from './registrationDraft';

export { buildRegistrationDraft, type RegistrationInput } from './registrationDraft';

export interface RegistrationResult {
  patient: Patient;
  /** For the success toast. */
  message: string;
}

export async function registerNewPatient(
  input: RegistrationInput,
  user: { id: string; role?: string } | null | undefined,
): Promise<RegistrationResult> {
  const hospitalId = input.hospitalId?.trim() || undefined;

  const scopeProblem = await registrationScopeProblem(hospitalId, user);
  if (scopeProblem) throw new Error(scopeProblem);

  const now = new Date();
  const built = buildRegistrationDraft(input, {
    id: uuidv4(),
    now,
    hospitalName: hospitalId ? (await db.hospitals.get(hospitalId))?.name : undefined,
  });
  if (!built.ok) throw new Error(built.error);

  let patient: Patient;
  try {
    patient = await registerPatient(built.draft);
  } catch (dbError) {
    if (isDuplicateHospitalNumberError(dbError)) throw dbError;
    console.error('[PatientRegistration] DB error:', dbError);
    throw new Error('Failed to save patient locally');
  }

  try {
    if (navigator.onLine) {
      await syncRecord('patients', patient as unknown as Record<string, unknown>);
    }
  } catch (syncError) {
    console.warn('[PatientRegistration] Cloud sync deferred:', syncError);
  }

  return {
    patient,
    message: navigator.onLine
      ? `Patient registered — ${patient.hospitalNumber}`
      : `Patient registered (offline) — will sync when online`,
  };
}
