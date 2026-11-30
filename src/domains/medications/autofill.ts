/**
 * Filling a prescription line from the dosing data. Pure.
 *
 *   patientFacts      the age / weight / eGFR the suggestion uses, from the
 *                     safety-check basis (mdt harmonisationBasis)
 *   suggestionFor     the suggested dose for a line's drug, route and the
 *                     category it was picked from (null when the drug or
 *                     route is not in the dosing data)
 *   applySuggestion   writes the suggestion into the line's Dose, How often,
 *                     Duration and Instructions — except a field the
 *                     prescriber has typed in (`touched`), unless "Use
 *                     suggested" forces it — and recalculates the quantity
 *   touch             marks a field as typed by the prescriber
 * Every field stays editable: the suggestion is a starting point.
 */
import type { MedicationRoute } from '../../types';
import { dailyDoseWarning, drugRecord, suggestDose, type DoseSuggestion, type DrugRecord, type PatientFacts } from '../../data/dosing';
import type { Harmonisation } from '../mdt/records';
import { draftQuantity, type DraftLine } from './prescribe';

export type AutoField = 'dosage' | 'frequency' | 'duration' | 'instructions' | 'route';

/** The facts the suggestion reads, from the safety-check basis. */
export function patientFacts(basis?: Partial<Harmonisation['basis']> & { ageDays?: number; weightAt?: string } | null): PatientFacts {
  if (!basis) return {};
  return {
    ...(basis.ageYears != null ? { ageYears: basis.ageYears } : {}),
    ...(basis.ageDays != null ? { ageDays: basis.ageDays } : {}),
    ...(basis.weightKg ? { weightKg: basis.weightKg } : {}),
    ...(basis.weightAt ? { weightAt: basis.weightAt } : {}),
    ...(basis.egfr != null ? { egfr: basis.egfr } : {}),
    ...(basis.hepaticConcern ? { hepaticConcern: basis.hepaticConcern } : {}),
  };
}

/** The dosing record of a line's drug (by name, generic name or alias), if any. */
export const recordForLine = (d: Pick<DraftLine, 'name' | 'genericName'>): DrugRecord | undefined => drugRecord(d.name, d.genericName);

export interface LineSuggestion { record: DrugRecord; route: MedicationRoute; suggestion: DoseSuggestion }

export function suggestionFor(d: Pick<DraftLine, 'name' | 'genericName' | 'route' | 'category'>, facts: PatientFacts, now = new Date()): LineSuggestion | null {
  const record = recordForLine(d);
  if (!record) return null;
  if (!record.routes.some(r => r.route === d.route)) return null;
  return { record, route: d.route, suggestion: suggestDose(record, d.route, facts, { category: d.category, now }) };
}

const FIELDS: Array<[Exclude<AutoField, 'route'>, keyof DoseSuggestion]> = [
  ['dosage', 'dose'], ['frequency', 'frequency'], ['duration', 'duration'], ['instructions', 'instructions'],
];

/**
 * The line with the suggestion written in. A field the prescriber typed in
 * is kept, unless `force` ("Use suggested"), which also clears the typed marks.
 * When no dose is suggested (newborn, child without a weight, not for this
 * age) the dose fields are left as they are; the instructions still fill.
 */
export function applySuggestion(d: DraftLine, s: DoseSuggestion, opts: { force?: boolean } = {}): DraftLine {
  const touched = new Set(opts.force ? (d.touched ?? []).filter(f => f === 'route') : d.touched ?? []);
  const next: DraftLine = { ...d };
  for (const [field, key] of FIELDS) {
    const v = s[key];
    if (typeof v !== 'string' || !v) continue;
    if (touched.has(field)) continue;
    next[field] = v;
  }
  next.touched = [...touched] as AutoField[];
  return { ...next, quantity: draftQuantity(next) };
}

/** The line with a field marked as typed by the prescriber. */
export function touch(d: DraftLine, field: AutoField): DraftLine {
  const t = new Set(d.touched ?? []);
  t.add(field);
  return { ...d, touched: [...t] as AutoField[] };
}

/** "500 mg × 4 a day = 2 g: above the maximum of 1.5 g a day." for the line as typed, or null. */
export function lineDailyWarning(d: DraftLine, facts: PatientFacts): string | null {
  const record = recordForLine(d);
  if (!record || !d.dosage || !d.frequency) return null;
  return dailyDoseWarning(d.dosage, d.frequency, record, d.route, facts, { category: d.category });
}
