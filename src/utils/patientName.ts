/**
 * One way to write a patient's name everywhere: first name, middle name(s)
 * when recorded, then surname ("Maria Ezinne Nnadi"). This is the order the
 * patient list and the patient details page already use. Before this helper
 * most screens and PDFs built "first last" by hand and dropped the middle
 * name, so the same patient read differently from page to page.
 */

export interface PatientNameParts {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** "First Middle Last", the middle name only when recorded; '' (or the fallback) when there is no name. */
export function patientFullName(p: PatientNameParts | null | undefined, fallback = ''): string {
  if (!p) return fallback;
  const name = [clean(p.firstName), clean(p.middleName), clean(p.lastName)].filter(Boolean).join(' ');
  return name || fallback;
}
