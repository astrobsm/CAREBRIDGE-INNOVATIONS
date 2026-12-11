/**
 * Baseline (pre-transfusion) vital signs.
 *
 * These are measured, never assumed: a box left empty stays empty, and a
 * transfusion cannot be started until all five have been entered. Nothing
 * here supplies a "normal" value in place of a missing reading.
 */

export interface BaselineVitalsDraft {
  temperature?: number;
  pulse?: number;
  bloodPressure?: { systolic?: number; diastolic?: number };
  respiratoryRate?: number;
  oxygenSaturation?: number;
}

export interface BaselineVitals {
  temperature: number;
  pulse: number;
  bloodPressure: { systolic: number; diastolic: number };
  respiratoryRate: number;
  oxygenSaturation: number;
}

/** A number typed into a box, or undefined when the box is empty or not a number. */
export function readVitalInput(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function measured(n: number | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

/** Plain-language names of the readings still missing, in form order. */
export function missingBaselineVitals(v: BaselineVitalsDraft): string[] {
  const missing: string[] = [];
  if (!measured(v.temperature)) missing.push('temperature');
  if (!measured(v.pulse)) missing.push('pulse');
  if (!measured(v.bloodPressure?.systolic) || !measured(v.bloodPressure?.diastolic)) missing.push('blood pressure');
  if (!measured(v.respiratoryRate)) missing.push('respiratory rate');
  if (!measured(v.oxygenSaturation)) missing.push('SpO2');
  return missing;
}

/** The full set when every reading was entered; otherwise null. */
export function completeBaselineVitals(v: BaselineVitalsDraft): BaselineVitals | null {
  if (missingBaselineVitals(v).length > 0) return null;
  return {
    temperature: v.temperature!,
    pulse: v.pulse!,
    bloodPressure: { systolic: v.bloodPressure!.systolic!, diastolic: v.bloodPressure!.diastolic! },
    respiratoryRate: v.respiratoryRate!,
    oxygenSaturation: v.oxygenSaturation!,
  };
}

/** "Enter the temperature, pulse and SpO2 first." */
export function missingVitalsMessage(missing: string[]): string {
  if (missing.length === 0) return '';
  const list = missing.length === 1
    ? missing[0]
    : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
  return `Enter the measured ${list} first.`;
}
