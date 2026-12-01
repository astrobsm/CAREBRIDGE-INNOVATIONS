/**
 * Where a medicine is got: the in-hospital pharmacy (every prescription goes
 * there) or bought by the patient outside, from the purchase list a doctor
 * exported. Pure. Stored on the line in the prescription's medications JSONB
 * (no new column).
 *
 * Rules (owner 2026-12-01):
 *   - only a doctor (canSign) marks a medicine "patient to buy outside";
 *   - a line already dispensed, or withdrawn, is left as it is;
 *   - the in-hospital pharmacy sees an outside line flagged and does not
 *     count it as to dispense.
 */
import type { Medication, Prescription } from '../../types';
import { canSign, type Actor } from '../clinical/clerking/lifecycle';
import { findLine, isWithdrawn } from './withdrawal';

export class SourcingError extends Error {}

export const isBuyingOutside = (m?: Pick<Medication, 'sourcing'> | null) => m?.sourcing === 'outside';

/** The line reference findLine() reads: the line id, or name:<name> for a line without one. */
export const lineRefOf = (m: Pick<Medication, 'id' | 'name'>) => m.id || `name:${(m.name || '').trim().toLowerCase()}`;

/** Still for the in-hospital pharmacy to dispense: not withdrawn, not dispensed, not bought outside. */
export const toDispenseLines = (p: Pick<Prescription, 'medications'>) =>
  (p.medications ?? []).filter(m => !isWithdrawn(m) && !m.isDispensed && !isBuyingOutside(m));

/**
 * The prescription with these lines marked as bought outside (or back to the
 * in-hospital pharmacy). Lines already dispensed or withdrawn are unchanged.
 * Returns the same object when nothing changed.
 */
export function setMedicineSourcing(
  p: Prescription, lineRefs: string[], sourcing: 'in_hospital' | 'outside', by: Actor, now: Date,
): Prescription {
  if (!canSign(by)) throw new SourcingError('Only a doctor can mark a medicine as bought outside.');
  const targets = new Set(lineRefs.map(r => findLine(p, r)).filter((m): m is Medication => !!m));
  let changed = false;
  const medications = (p.medications ?? []).map(m => {
    if (!targets.has(m) || isWithdrawn(m) || m.isDispensed) return m;
    if ((m.sourcing ?? 'in_hospital') === sourcing) return m;
    changed = true;
    return { ...m, sourcing, sourcingMarkedAt: now.toISOString(), sourcingMarkedBy: by.id, sourcingMarkedByName: by.name || undefined };
  });
  return changed ? { ...p, medications } : p;
}
