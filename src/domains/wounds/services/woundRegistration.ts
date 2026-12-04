/**
 * Registering a monitored wound: what must be filled in, and the record that
 * is created from the form.
 *
 * Pure, with no database or browser dependency. Shared by "Register wound"
 * (NewWoundModal) and the batch flow ("Measure several wounds"), so a wound
 * registered either way is checked and written the same way.
 */

import type { WoundChronicity } from '../../../data/woundClassification';

/** The registration fields, as the form holds them. */
export interface NewWoundDetails {
  label?: string;
  woundChronicity?: WoundChronicity;
  woundType?: string;
  anatomicalLocation?: string;
  bodySide?: string;
  stage?: string;
  dateFirstSeen?: string;
  dateOfInjury?: string;
  cause?: string;
}

/** The sides a wound can be on. */
export const BODY_SIDES = ['Left', 'Right', 'Midline', 'Bilateral'];

/** A blank registration form: left side, first seen today. */
export function blankNewWound(today: string = new Date().toISOString().slice(0, 10)): NewWoundDetails {
  return { bodySide: 'Left', dateFirstSeen: today };
}

/**
 * The first thing still missing before the wound can be registered, as the
 * message shown to the clinician; null when it can be.
 */
export function newWoundProblem(form: NewWoundDetails): string | null {
  const woundType = form.woundType?.trim() || '';
  if (!form.woundChronicity) return 'Choose whether the wound is acute or chronic.';
  if (!woundType) return `Choose the ${form.woundChronicity} wound type, or pick "Other" and describe it.`;
  if (!form.anatomicalLocation?.trim()) return 'Anatomical location is required.';
  return null;
}

/** The patient fields a registration copies onto the wound. */
export interface RegistrationPatient {
  id: string;
  registeredHospitalId?: string;
  hospitalNumber?: string;
}

/** What createWound is given (structurally its CreateWoundInput). */
export interface NewWoundRecord {
  patientId: string;
  hospitalId?: string;
  hospitalNumber?: string;
  label: string;
  woundType: string;
  woundChronicity?: WoundChronicity;
  anatomicalLocation?: string;
  bodySide?: string;
  etiology: string;
  stage?: string;
  dateFirstSeen?: string;
  dateOfInjury?: string;
  cause?: string;
  createdBy?: string;
}

/**
 * The wound to create from a completed form. `label` overrides the form's
 * own (the batch flow names each photo, and that name becomes the wound's).
 */
export function newWoundRecord(
  patient: RegistrationPatient,
  form: NewWoundDetails,
  opts: { createdBy?: string; label?: string } = {},
): NewWoundRecord {
  const woundType = form.woundType?.trim() || '';
  return {
    patientId: patient.id,
    hospitalId: patient.registeredHospitalId,
    hospitalNumber: patient.hospitalNumber,
    label: opts.label?.trim() || form.label || `${form.anatomicalLocation} ${woundType}`.trim(),
    woundType,
    woundChronicity: form.woundChronicity,
    anatomicalLocation: form.anatomicalLocation,
    bodySide: form.bodySide,
    // The wound type is the aetiology now; nutrition and other readers use `etiology`.
    etiology: woundType,
    stage: form.stage,
    dateFirstSeen: form.dateFirstSeen,
    dateOfInjury: form.dateOfInjury,
    cause: form.cause?.trim() || undefined,
    createdBy: opts.createdBy,
  };
}
