/**
 * Who may do what in teleconsultations. The server enforces the same lists
 * (app_teleconsult_role_can in 20270107100000_teleconsult_booking.sql); a
 * test keeps the two in step. super_admin may do everything.
 *
 *   view      see the bookings
 *   book      link a booking to a patient, cancel it
 *   payments  confirm, reject, refund (the home-care payments roles)
 *   manage    settings, clinicians and anyone's availability
 * A clinician may always edit their own availability.
 */

export type TeleconsultAction = 'view' | 'book' | 'payments' | 'manage';

const DOCTORS = [
  'surgeon', 'doctor', 'plastic_surgeon', 'anaesthetist', 'consultant', 'resident', 'registrar', 'senior_registrar',
  'medical_officer', 'house_officer', 'endocrinologist', 'cardiologist', 'nephrologist', 'neurologist', 'gastroenterologist',
  'obstetrician', 'radio_oncologist',
] as const;

export const TELECONSULT_ROLES: Record<TeleconsultAction, readonly string[]> = {
  view: ['hospital_admin', 'accountant', 'nurse', ...DOCTORS],
  book: ['hospital_admin', 'nurse', ...DOCTORS],
  payments: ['hospital_admin', 'accountant', 'surgeon', 'plastic_surgeon', 'consultant'],
  manage: ['hospital_admin'],
};

export function teleconsultRoles(action: TeleconsultAction): string[] {
  return ['super_admin', ...TELECONSULT_ROLES[action]];
}

export function canTeleconsult(role: string | null | undefined, action: TeleconsultAction): boolean {
  if (!role) return false;
  return role === 'super_admin' || TELECONSULT_ROLES[action].includes(role);
}
