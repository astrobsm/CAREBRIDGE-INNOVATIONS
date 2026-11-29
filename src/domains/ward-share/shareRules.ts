/**
 * When "Create today's link" may be pressed. Pure, no imports.
 *
 * The patient (or a relative) must agree to review by a covering clinician
 * first; the database refuses a link without it too (app_ward_shares_guard).
 */

export const PATIENT_AGREES_LABEL = 'Patient (or relative) agrees to review by a covering clinician';

export function shareBlocker(s: { patientAgreed: boolean; online: boolean; busy: boolean }): string | null {
  if (s.busy) return 'Working…';
  if (!s.online) return 'Offline';
  if (!s.patientAgreed) return 'Tick that the patient (or a relative) agrees first.';
  return null;
}

export const canCreateShare = (s: { patientAgreed: boolean; online: boolean; busy: boolean }) => shareBlocker(s) === null;
