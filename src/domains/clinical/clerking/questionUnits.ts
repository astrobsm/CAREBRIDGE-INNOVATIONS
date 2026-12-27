/**
 * Which clerking number questions can be typed in another unit, and the
 * conversion of what is typed into the unit the answer has always been
 * stored in.
 *
 * A clerking number question carries one fixed unit label ("Creatinine",
 * "µmol/L"). The answer is still STORED in that unit, as a number, exactly as
 * before: a value typed in the fixed unit is stored unchanged, and a value
 * typed in another unit (from the shared table in src/utils/units) is
 * converted first. Old answers are never reinterpreted.
 *
 * The analyte is decided from the label AND the unit, conservatively: only a
 * label that names the analyte plainly, with a fixed unit that is one of that
 * analyte's units. Anything else (a synovial white cell count, a keloid
 * height in mm, HbA1c, a creatinine clearance) keeps its single unit.
 */
import { convertText, roundTo, textInUnit, unitDecimals, unitDef, type AnalyteId } from '../../../utils/units';

const RULES: Array<{ analyte: AnalyteId; label: RegExp; not?: RegExp }> = [
  { analyte: 'creatinine', label: /\bcreatinine\b/i, not: /clearance|ratio|\bacr\b|protein/i },
  { analyte: 'bilirubin', label: /\bbilirubin\b/i, not: /conjugated|direct|urine/i },
  { analyte: 'glucose', label: /\bglucose\b/i, not: /urine|csf|tolerance/i },
  // "Haemoglobin today", "Usual (steady-state) haemoglobin", "Hb" (owner 27 Dec 2026: Hb in either unit).
  { analyte: 'hb', label: /\b(haemoglobin|hemoglobin)\b|^hb\b/i, not: /a1c|carboxy|glycated|electrophoresis|\bhbs\b|mean cell|methaem|\bs \(%\)/i },
  { analyte: 'albumin', label: /^(serum )?albumin\b/i, not: /urine|creatinine|ratio/i },
  { analyte: 'urea', label: /^(blood |serum )?urea\b/i, not: /nitrogen|\bbun\b|urine/i },
  { analyte: 'lactate', label: /\blactate\b/i },
  { analyte: 'calcium', label: /\bcalcium\b/i, not: /ionised|ionized|urine|score/i },
  { analyte: 'weight', label: /\bweight\b/i, not: /bearing|gain|loss|change|percent|%/i },
  { analyte: 'height', label: /^height\b/i },
  { analyte: 'temperature', label: /^temperature\b/i },
];

/** The shared analyte a clerking number question is in, or undefined when it keeps its single unit. */
export function analyteForQuestion(label: string, unit: string | undefined | null): AnalyteId | undefined {
  if (!unit) return undefined;
  const rule = RULES.find(r => r.label.test(label) && !(r.not && r.not.test(label)));
  return rule && unitDef(rule.analyte, unit) ? rule.analyte : undefined;
}

/**
 * The number to store, from text typed in `typedUnit`, for an answer stored in
 * `storedUnit`. In the stored unit: exactly Number(text), as the box always
 * stored. In another unit: converted, kept to one more decimal than the stored
 * unit shows (68.04 kg from 150 lb, 9.99 mmol/L from 180 mg/dL). Empty or not a
 * number: undefined.
 */
export function storedFromTyped(a: AnalyteId, text: string, typedUnit: string, storedUnit: string): number | undefined {
  const t = String(text ?? '').trim();
  if (t === '') return undefined;
  if (unitDef(a, typedUnit) === unitDef(a, storedUnit)) {
    const n = Number(t);
    return Number.isFinite(n) ? n : undefined;
  }
  const n = parseFloat(textInUnit(a, t, typedUnit, storedUnit));
  return Number.isFinite(n) ? roundTo(n, unitDecimals(a, unitDef(a, storedUnit)!.id) + 1) : undefined;
}

/** A stored answer shown in `unit` (the stored text itself when the units match or it is not a plain number). */
export function storedShownIn(a: AnalyteId, stored: unknown, storedUnit: string, unit: string): string {
  if (stored === undefined || stored === null || stored === '') return '';
  const s = String(stored);
  if (unitDef(a, unit) === unitDef(a, storedUnit)) return s;
  return convertText(a, s, unitDef(a, storedUnit)!.id, unitDef(a, unit)!.id);
}
