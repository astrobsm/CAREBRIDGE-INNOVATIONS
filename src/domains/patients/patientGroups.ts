/**
 * In-patients and out-patients on the Patients page.
 *
 * An in-patient is a patient with an admission whose status is 'active';
 * everyone else is an out-patient. Admissions point at a patient by
 * `patientId`. Admissions carry no hospital number, but an admission whose
 * patientId matches no listed patient is also tried against the patients'
 * hospital numbers (an import or a hand-made record may have used it).
 *
 * The practice has no units or teams, so in-patients are grouped by ward only:
 * wards A to Z (ignoring case), "Ward not recorded" last, and within a ward
 * the patients by surname, then first name, then middle name.
 *
 * Pure: no database, no React, so it is unit-tested.
 */

export type PatientGroup = 'inpatients' | 'outpatients';

export const WARD_NOT_RECORDED = 'Ward not recorded';

export interface GroupablePatient {
  id: string;
  hospitalNumber?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
}

export interface GroupableAdmission {
  id?: string;
  patientId: string;
  status: string;
  wardName?: string | null;
  bedNumber?: string | null;
  admissionDate?: Date | string | number | null;
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const key = (s: string | null | undefined) => norm(s).toLowerCase();

function timeOf(d: GroupableAdmission['admissionDate']): number {
  if (d === null || d === undefined) return 0;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Each listed patient's active admission, keyed by patient id. A patient with
 * more than one active admission (a stale record) gets the most recent one.
 */
export function activeAdmissionsByPatient<A extends GroupableAdmission>(
  patients: readonly GroupablePatient[],
  admissions: readonly A[] | null | undefined,
): Map<string, A> {
  const out = new Map<string, A>();
  if (!admissions || admissions.length === 0) return out;

  const ids = new Set(patients.map((p) => p.id));
  const byHospitalNumber = new Map<string, string>();
  for (const p of patients) {
    const hn = key(p.hospitalNumber);
    if (hn && !byHospitalNumber.has(hn)) byHospitalNumber.set(hn, p.id);
  }

  for (const a of admissions) {
    if (a.status !== 'active') continue;
    const patientId = ids.has(a.patientId) ? a.patientId : byHospitalNumber.get(key(a.patientId));
    if (!patientId) continue;
    const held = out.get(patientId);
    if (!held || timeOf(a.admissionDate) > timeOf(held.admissionDate)) out.set(patientId, a);
  }
  return out;
}

/** How many of `patients` are in-patients and how many out-patients. */
export function countPatientGroups(
  patients: readonly GroupablePatient[],
  active: ReadonlyMap<string, unknown>,
): { inpatients: number; outpatients: number } {
  let inpatients = 0;
  for (const p of patients) if (active.has(p.id)) inpatients += 1;
  return { inpatients, outpatients: patients.length - inpatients };
}

/** `patients` narrowed to one group; null (no group chosen) keeps everyone. */
export function filterByGroup<P extends GroupablePatient>(
  patients: readonly P[],
  active: ReadonlyMap<string, unknown>,
  group: PatientGroup | null,
): P[] {
  if (group === 'inpatients') return patients.filter((p) => active.has(p.id));
  if (group === 'outpatients') return patients.filter((p) => !active.has(p.id));
  return patients.slice();
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/** Surname, then first name, then middle name; a missing name sorts last. */
export function compareBySurname(a: GroupablePatient, b: GroupablePatient): number {
  for (const field of ['lastName', 'firstName', 'middleName'] as const) {
    const x = norm(a[field]);
    const y = norm(b[field]);
    if (x === y) continue;
    if (!x) return 1;
    if (!y) return -1;
    const c = collator.compare(x, y);
    if (c !== 0) return c;
  }
  return 0;
}

export interface WardGroup<P, A> {
  /** The ward's name as first written, or WARD_NOT_RECORDED. */
  ward: string;
  recorded: boolean;
  patients: Array<{ patient: P; admission: A; bed: string }>;
}

/**
 * In-patients grouped by ward. Ward names are matched ignoring case and extra
 * spaces ("Female surgical" and "Female  Surgical" are one ward); the heading
 * uses the first spelling with a capital letter in it, if any has one. Wards
 * A to Z, "Ward not recorded" last; names A to Z by surname within each ward.
 */
export function groupInpatientsByWard<P extends GroupablePatient, A extends GroupableAdmission>(
  patients: readonly P[],
  active: ReadonlyMap<string, A>,
): WardGroup<P, A>[] {
  const groups = new Map<string, WardGroup<P, A>>();
  for (const patient of patients) {
    const admission = active.get(patient.id);
    if (!admission) continue;
    const name = norm(admission.wardName);
    const k = name ? key(name) : '';
    let g = groups.get(k);
    if (!g) {
      g = { ward: name || WARD_NOT_RECORDED, recorded: Boolean(name), patients: [] };
      groups.set(k, g);
    } else if (name && g.ward === g.ward.toLowerCase() && name !== name.toLowerCase()) {
      g.ward = name;
    }
    g.patients.push({ patient, admission, bed: norm(admission.bedNumber) });
  }
  const list = Array.from(groups.values());
  for (const g of list) g.patients.sort((x, y) => compareBySurname(x.patient, y.patient));
  list.sort((x, y) => {
    if (x.recorded !== y.recorded) return x.recorded ? -1 : 1;
    return collator.compare(x.ward, y.ward);
  });
  return list;
}

/** The ?group= value on the Patients page, read safely. */
export function parsePatientGroup(value: string | null | undefined): PatientGroup | null {
  return value === 'inpatients' || value === 'outpatients' ? value : null;
}
