/**
 * Prescribing from a teleconsultation (the call page opens the pharmacy with
 * ?from=teleconsult): controlled drugs (opioids, benzodiazepines and the
 * others flagged in the formulary) are not prescribed without seeing the
 * patient in person (plan assumption A9). The pharmacy refuses to save them.
 */

import { searchMedications } from '../../../data/bnfMedicationDatabase';

const norm = (s: string | undefined | null) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Is this medicine flagged as controlled in the formulary (matched by brand or generic name)? */
export function isControlledMedicine(name: string, genericName?: string): boolean {
  const n = norm(name);
  const g = norm(genericName);
  const terms = [n, g].filter(t => t.length >= 3);
  for (const t of terms) {
    for (const m of searchMedications(t)) {
      if (!m.controlledDrug) continue;
      const mn = norm(m.name);
      const mg = norm(m.genericName);
      if (mn === n || mg === n || (g && (mg === g || mn === g)) || n.startsWith(`${mg} `) || n.startsWith(`${mn} `)) return true;
    }
  }
  return false;
}

/** The controlled medicines in a prescription, by name (empty: none). */
export function controlledInPrescription(meds: Array<{ name: string; genericName?: string }>): string[] {
  return meds.filter(m => isControlledMedicine(m.name, m.genericName)).map(m => m.name);
}

/** The pharmacy's refusal, in words. */
export function teleconsultControlledRefusal(names: string[]): string {
  return `${names.join(', ')} ${names.length === 1 ? 'is a controlled drug' : 'are controlled drugs'}: not prescribed from a teleconsultation. See the patient in person, or choose another medicine.`;
}

/** The link from the call page to the pharmacy. */
export function teleconsultPharmacyLink(patientId: string, encounterId: string): string {
  const q = new URLSearchParams({ patientId, from: 'teleconsult', encounter: encounterId });
  return `/pharmacy?${q}`;
}
