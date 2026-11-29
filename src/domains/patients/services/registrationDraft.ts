/**
 * The one way a new patient record is built (pure; no React, no Dexie).
 *
 * The New Patient page, the patient selector's Quick Add and the wound
 * monitor's quick registration all build their record here, so a patient
 * saves the same whichever form registered them:
 *
 * - Required: first and last name. Everything else is optional and left
 *   unset (or blank) rather than guessed: no invented date of birth, sex,
 *   marital status or address.
 * - Date of birth OR age in years; an age stores an estimated date of birth
 *   (1 July of that year) flagged `dobEstimated` (resolveOptionalDateOfBirth).
 * - A blank folder number is left blank so registerPatient() issues the
 *   standard auto-number (CB + YY + 5 digits).
 * - No hospital is stored as no hospital (undefined, never '' or 'global':
 *   one cloud schema types registered_hospital_id as a UUID).
 */

import type { Patient } from '../../../types';
import { resolveOptionalDateOfBirth, type DobMode } from '../registration';

export interface RegistrationInput {
  firstName: string;
  lastName: string;
  middleName?: string;
  /** Which of dateOfBirth / ageYears was entered. Default 'dob'. */
  dobMode?: DobMode;
  /** dd/mm/yyyy */
  dateOfBirth?: string;
  ageYears?: string;
  gender?: '' | 'male' | 'female';
  phone?: string;
  email?: string;
  address?: string;
  /** The folder / hospital number; blank for an auto-number. */
  folderNumber?: string;
  nextOfKinName?: string;
  nextOfKinPhone?: string;
  maritalStatus?: '' | 'single' | 'married' | 'divorced' | 'widowed';
  occupation?: string;
  hospitalId?: string;
}

export interface DraftContext {
  id: string;
  now: Date;
  /** Name of input.hospitalId, looked up by the caller. */
  hospitalName?: string;
  /** For the age-to-DOB estimate; defaults to now. */
  today?: Date;
}

export type DraftResult = { ok: true; draft: Patient } | { ok: false; error: string };

export function buildRegistrationDraft(input: RegistrationInput, ctx: DraftContext): DraftResult {
  const firstName = input.firstName?.trim() ?? '';
  const lastName = input.lastName?.trim() ?? '';
  if (!firstName || !lastName) return { ok: false, error: 'First name and last name are required' };

  const mode = input.dobMode ?? 'dob';
  const dob = resolveOptionalDateOfBirth({ mode, dobText: input.dateOfBirth, ageText: input.ageYears }, ctx.today ?? ctx.now);
  if (!dob.ok) return { ok: false, error: dob.error };

  const hospitalId = input.hospitalId?.trim() || undefined;

  const draft = {
    id: ctx.id,
    // Blank: registerPatient issues an auto-number (CB + YY + 5 digits).
    hospitalNumber: input.folderNumber?.trim() || '',
    firstName,
    lastName,
    middleName: input.middleName?.trim() || undefined,
    dateOfBirth: dob.dateOfBirth,
    dobEstimated: dob.dateOfBirth ? dob.dobEstimated : undefined,
    gender: input.gender || undefined,
    maritalStatus: input.maritalStatus || undefined,
    phone: input.phone?.trim() || '',
    email: input.email?.trim() || undefined,
    address: input.address?.trim() || '',
    city: '',
    state: '',
    occupation: input.occupation?.trim() || undefined,
    allergies: [],
    chronicConditions: [],
    nextOfKin: {
      name: input.nextOfKinName?.trim() || '',
      relationship: '',
      phone: input.nextOfKinPhone?.trim() || '',
      address: '',
    },
    careType: 'hospital',
    hospitalId,
    hospitalName: hospitalId ? ctx.hospitalName : undefined,
    registeredHospitalId: hospitalId,
    isActive: true,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  } as Patient;

  return { ok: true, draft };
}
