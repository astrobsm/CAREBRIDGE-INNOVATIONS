/**
 * "Fill from the record": what the patient's record already says, offered
 * to the plan. Pure; only fills what is empty, never overwrites the
 * coordinator's text.
 *
 *  - problems: the clerking problems still open (not resolved / ruled out /
 *    withdrawn), else the chronic conditions;
 *  - allergies;
 *  - medicines: the current prescriptions (not cancelled, not superseded,
 *    lines not withdrawn), de-duplicated by name;
 *  - emergency contact: the next of kin;
 *  - address: the registered address and state;
 *  - sickle cell: switched on when the genotype is SS or SC;
 *  - diet: the latest nutrition plan's summary (the nutrition module's own
 *    record: nothing is recalculated here).
 */

import { isSickleGenotype } from './conditions';
import type { DietPlanLink, HomeAddress, HomeMedication, ManagementPlan } from './types';

export interface RecordFacts {
  patient: {
    address?: string;
    city?: string;
    state?: string;
    allergies?: string[];
    chronicConditions?: string[];
    genotype?: string;
    nextOfKin?: { name?: string; relationship?: string; phone?: string };
  };
  problems?: { label: string; status: string }[];
  prescriptions?: {
    status: string;
    supersededAt?: unknown;
    medications: { name: string; dosage?: string; frequency?: string; route?: string; withdrawnAt?: string }[];
  }[];
}

const CLOSED = new Set(['resolved', 'ruled_out', 'withdrawn']);
const uniq = (xs: string[]) => [...new Set(xs.map(x => x.trim()).filter(Boolean))];

export function recordMedications(f: RecordFacts): HomeMedication[] {
  const seen = new Set<string>();
  const out: HomeMedication[] = [];
  for (const rx of f.prescriptions ?? []) {
    if (rx.status === 'cancelled' || rx.supersededAt) continue;
    for (const m of rx.medications ?? []) {
      const key = (m.name || '').trim().toLowerCase();
      if (!key || m.withdrawnAt || seen.has(key)) continue;
      seen.add(key);
      out.push({ name: m.name.trim(), dose: m.dosage || undefined, frequency: m.frequency || undefined, route: m.route || undefined });
    }
  }
  return out;
}

export function prefillPlan(plan: ManagementPlan, f: RecordFacts): ManagementPlan {
  const open = uniq((f.problems ?? []).filter(p => !CLOSED.has(p.status)).map(p => p.label));
  const problems = open.length ? open : uniq(f.patient.chronicConditions ?? []);
  const nok = f.patient.nextOfKin;
  const next: ManagementPlan = { ...plan };
  if (!next.problems?.length && problems.length) next.problems = problems;
  if (!next.allergies?.length && f.patient.allergies?.length) next.allergies = uniq(f.patient.allergies);
  if (!next.medications?.length) {
    const meds = recordMedications(f);
    if (meds.length) next.medications = meds;
  }
  if (!next.emergencyContacts?.length && nok?.name?.trim() && nok.phone?.trim()) {
    next.emergencyContacts = [{ name: nok.name.trim(), relationship: nok.relationship?.trim() || undefined, phone: nok.phone.trim() }];
  }
  if (isSickleGenotype(f.patient.genotype) && !next.conditions?.sickleCell) {
    next.conditions = { ...next.conditions, sickleCell: { enabled: true, genotype: f.patient.genotype } };
  }
  return next;
}

export function prefillAddress(a: HomeAddress, f: RecordFacts): HomeAddress {
  return {
    ...a,
    houseAddress: a.houseAddress || f.patient.address || undefined,
    state: a.state || f.patient.state || undefined,
  };
}

/** A one-glance summary of a nutrition plan for the home-care plan (the nutrition module's figures, as saved). */
export function dietSummary(np: {
  planType?: string; calorieTarget?: number; proteinTarget?: number; fluidTarget?: number; dietaryRestrictions?: string[];
  foodAllergies?: string[]; status?: string; startDate?: unknown; version?: number;
}): DietPlanLink['summary'] {
  return uniq([
    np.planType ? `Plan: ${np.planType.replace(/_/g, ' ')}${np.version ? ` (version ${np.version})` : ''}${np.status ? `, ${np.status}` : ''}` : '',
    np.calorieTarget ? `Energy: about ${Math.round(np.calorieTarget)} kcal a day` : '',
    np.proteinTarget ? `Protein: at least ${Math.round(np.proteinTarget)} g a day` : '',
    np.fluidTarget ? `Fluids: about ${Math.round(np.fluidTarget)} ml a day` : '',
    np.dietaryRestrictions?.length ? `Restrictions: ${np.dietaryRestrictions.join(', ')}` : '',
    np.foodAllergies?.length ? `Food allergies: ${np.foodAllergies.join(', ')}` : '',
  ]);
}
