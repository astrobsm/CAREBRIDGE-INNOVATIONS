/**
 * The weight the burns fluid, nutrition and dose figures are worked from.
 * Never an assumed 70 kg: with no weight entered or taken from the record
 * the figures are not worked out and the page says "weight needed". Pure.
 */
import type { Sourced } from '../../patient-record';

/** A weight that can be calculated with (kg, finite, above zero), else null. */
export function usableWeightKg(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The record weight to put in the box: only when the box is empty, or still
 * holds the record weight put there earlier (another patient was chosen).
 * Null: leave the box as it is (the clinician typed a weight).
 */
export function recordWeightToPrefill(current: unknown, record: Sourced<number> | null | undefined, lastPrefilled: number | null): number | null {
  const rec = usableWeightKg(record?.value);
  if (rec == null) return null;
  const cur = usableWeightKg(current);
  if (cur != null && cur !== lastPrefilled) return null;
  return cur === rec ? null : rec;
}

/** "62 kg from the record (vital signs, 3 Dec 2026)". */
export function recordWeightText(record: Sourced<number>): string {
  const t = record.at ? new Date(record.at) : null;
  const when = t && Number.isFinite(t.getTime()) ? `, ${t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
  return `${record.value} kg from the record (${record.source.toLowerCase()}${when})`;
}

export const WEIGHT_NEEDED = 'Weight needed: burn fluids, nutrition and doses are worked out per kg and are not shown until a weight is entered.';
