/**
 * Who may do what in home care. Pure: the role decides, as in the app's
 * rolePermissions (src/contexts/AuthContext.tsx); super_admin may do all.
 *
 *  view       see enrolments (clinicians, admins, accountant, home-care givers)
 *  manage     enrol, edit the plan, invite the team, send the plan, accept
 *             submissions, start / complete / withdraw (clinicians and nurses
 *             who coordinate care, and admins)
 *  payments   record or void an up-front payment (admins, the accountant and
 *             the senior surgeons who run the practice)
 *  capacity   record a capacity note for an adult signed for by someone else
 *             (doctors)
 */

export type HomeCareAction = 'view' | 'manage' | 'payments' | 'capacity';

const CLINICAL_LEADS = [
  'surgeon', 'plastic_surgeon', 'consultant', 'senior_registrar', 'registrar', 'doctor', 'medical_officer', 'resident',
];

const ROLES: Record<HomeCareAction, string[]> = {
  view: ['hospital_admin', ...CLINICAL_LEADS, 'nurse', 'dietician', 'physiotherapist', 'home_care_giver', 'accountant', 'house_officer', 'pharmacist'],
  manage: ['hospital_admin', ...CLINICAL_LEADS, 'nurse'],
  payments: ['hospital_admin', 'accountant', 'surgeon', 'plastic_surgeon', 'consultant'],
  // A capacity note (agreement v3) is a doctor's record: doctors only.
  capacity: [...CLINICAL_LEADS, 'house_officer'],
};

/** Every role allowed an action (super_admin first). For menus that list roles. */
export function homeCareRoles(action: HomeCareAction): string[] {
  return ['super_admin', ...ROLES[action]];
}

export function canHomeCare(role: string | null | undefined, action: HomeCareAction): boolean {
  if (!role) return false;
  if (role === 'super_admin') return true;
  return ROLES[action].includes(role);
}
