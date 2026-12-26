/**
 * "Not available" on a vital signs set.
 *
 * A reading marked "Not available" is left out of the record (null in the
 * database) and named in VitalSigns.fieldStatus. Screens show it as
 * "Not available", charts leave a gap, and no score or alert reads it as 0 or
 * as a normal value.
 */
import type { VitalSigns, VitalReadingKey } from '../../types';

export const VITAL_READING_LABELS: Record<VitalReadingKey, string> = {
  temperature: 'Temperature',
  pulse: 'Pulse',
  respiratoryRate: 'Respiratory rate',
  bloodPressureSystolic: 'Systolic BP',
  bloodPressureDiastolic: 'Diastolic BP',
  oxygenSaturation: 'SpO2',
  painScore: 'Pain score',
  bloodGlucose: 'Blood glucose',
};

export const NOT_AVAILABLE_TEXT = 'Not available';

/** A recorded number, or undefined (blank, null, NaN). */
export function readingOf(v: Partial<VitalSigns> | null | undefined, key: VitalReadingKey): number | undefined {
  const x = v?.[key];
  return typeof x === 'number' && Number.isFinite(x) ? x : undefined;
}

export function isNotAvailable(v: Partial<VitalSigns> | null | undefined, key: VitalReadingKey): boolean {
  return v?.fieldStatus?.[key] === 'not_available';
}

/** "37.2°C", "Not available", or "—" when it simply was not recorded. */
export function vitalText(v: Partial<VitalSigns> | null | undefined, key: VitalReadingKey, unit = ''): string {
  const x = readingOf(v, key);
  if (x !== undefined) return `${x}${unit}`;
  return isNotAvailable(v, key) ? NOT_AVAILABLE_TEXT : '—';
}

/** "120/80", "Not available", or "—"; one half missing shows as "120/—". */
export function bpText(v: Partial<VitalSigns> | null | undefined): string {
  const s = readingOf(v, 'bloodPressureSystolic');
  const d = readingOf(v, 'bloodPressureDiastolic');
  if (s === undefined && d === undefined) {
    return isNotAvailable(v, 'bloodPressureSystolic') || isNotAvailable(v, 'bloodPressureDiastolic') ? NOT_AVAILABLE_TEXT : '—';
  }
  return `${s ?? '—'}/${d ?? '—'}`;
}

/** The labels of the readings marked "Not available" on this set. */
export function notAvailableLabels(v: Partial<VitalSigns> | null | undefined): string[] {
  const fs = v?.fieldStatus ?? {};
  return (Object.keys(VITAL_READING_LABELS) as VitalReadingKey[])
    .filter(k => fs[k] === 'not_available')
    .map(k => VITAL_READING_LABELS[k]);
}

/**
 * Build fieldStatus from the keys marked on a form. Keys with a value are
 * dropped (a typed reading wins); an empty result is undefined.
 */
export function buildVitalFieldStatus(
  marked: Iterable<VitalReadingKey>,
  values: Partial<Record<VitalReadingKey, number | undefined | null>>,
): VitalSigns['fieldStatus'] {
  const out: Partial<Record<VitalReadingKey, 'not_available'>> = {};
  for (const k of marked) {
    const x = values[k];
    if (typeof x === 'number' && Number.isFinite(x)) continue;
    out[k] = 'not_available';
  }
  return Object.keys(out).length ? out : undefined;
}
