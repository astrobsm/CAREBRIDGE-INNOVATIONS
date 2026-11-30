/**
 * The suggested dose for one medicine, route and patient. Pure.
 *
 *   suggestDose        dose, how often, course and instructions from the
 *                      patient's age and weight, with the line explaining it
 *                      ("Suggested for 7 y, 22 kg: 15 mg/kg = 330 mg → 325 mg
 *                      (nearest practical); max 75 mg/kg/day"), kidney /
 *                      older-person notes, or why no dose is suggested
 *                      (newborn, child without a recent weight, not for this
 *                      age, no children's dose in this list)
 *   dailyDoseWarning   a typed dose × doses a day above the maximum a day
 *                      (a warning, never a block)
 *   routeChoices       the medicine's own routes first, the others after
 *
 * Adult from 16 years; newborns (under 28 days) are never auto-dosed. A
 * child's mg/kg dose needs a weight recorded recently (30 days under 2 years,
 * 90 days after); fixed BNFc age bands need only the age.
 */
import type { MedicationRoute } from '../../types';
import { DOSES_PER_DAY, frequencyCode, parseDose } from '../../domains/mdt/medParse';
import type { AdultDosing, CatalogueCategory, ChildDosing, DoseUnit, DrugRecord, RouteDosing, WeightBand, WeightDose } from './types';

export const ADULT_FROM_YEARS = 16;
export const NEONATE_DAYS = 28;

export interface PatientFacts {
  ageYears?: number;
  /** Age in days (more precise than years; used for babies). */
  ageDays?: number;
  weightKg?: number;
  /** When the weight was recorded. */
  weightAt?: string | Date;
  egfr?: number;
  hepaticConcern?: string;
}

export type SuggestStatus = 'ok' | 'neonate' | 'needs_weight' | 'avoid' | 'no_child_dose';

export interface DoseSuggestion {
  status: SuggestStatus;
  /** Filled only when status is 'ok'. */
  dose?: string;
  frequency?: string;
  duration?: string;
  /** Always filled (how to take it). */
  instructions: string;
  /** The line under the fields: how the dose was worked out, or why there is none. */
  basis: string;
  /** "Max 75 mg/kg/day (max 4 g)". */
  maxDailyText?: string;
  /** Kidney, liver, older person and dosing notes. */
  notes: string[];
}

const DAY = 86_400_000;

/** The use of a route for a category: the category's own dosing where it has one. */
export function useFor(rd: RouteDosing, category?: string | null): { adult: AdultDosing; child?: ChildDosing; instructions?: string } {
  const u = category ? rd.byCategory?.[category as CatalogueCategory] : undefined;
  return { adult: u?.adult ?? rd.adult, child: u?.child ?? rd.child, instructions: u?.instructions ?? rd.instructions };
}

export const routeDosing = (r: DrugRecord, route?: string | null): RouteDosing | undefined => r.routes.find(x => x.route === route);

/** The medicine's routes first (preferred), then every other route offered. */
export function routeChoices(r: DrugRecord | undefined, all: readonly string[]): { preferred: MedicationRoute[]; other: string[] } {
  const preferred = (r?.routes ?? []).map(x => x.route);
  return { preferred, other: all.filter(x => !preferred.includes(x as MedicationRoute)) };
}

// ── Ages and amounts ────────────────────────────────────────────────────

function ageInDays(p: PatientFacts): number | undefined {
  if (p.ageDays != null && Number.isFinite(p.ageDays)) return p.ageDays;
  if (p.ageYears != null && Number.isFinite(p.ageYears)) return p.ageYears * 365.25;
  return undefined;
}

/** "7 y", "18 months", "3 weeks". */
export function ageText(days: number): string {
  if (days < 28) return `${Math.max(0, Math.floor(days))} days`;
  const months = Math.floor(days / 30.4375);
  if (months < 24) return `${months} month${months === 1 ? '' : 's'}`;
  return `${Math.floor(days / 365.25)} y`;
}

const trim = (v: number) => {
  const r = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100;
  return r.toLocaleString('en-GB', { maximumFractionDigits: 2 });
};

/** 1000 mg → "1 g"; 0.5 mg → "0.5 mg"; 150 microgram → "150 micrograms". */
export function amountText(v: number, unit: DoseUnit): string {
  if (unit === 'mg' && v >= 1000 && Math.round(v) % 100 === 0) return `${trim(v / 1000)} g`;
  if (unit === 'microgram') return `${trim(v)} micrograms`;
  if (unit === 'units') return `${trim(v)} units`;
  return `${trim(v)} ${unit}`;
}
const perKgText = (v: number, unit: DoseUnit) => `${trim(v)} ${unit === 'microgram' ? 'micrograms' : unit}/kg`;

/** An amount in mg (or units), for comparing with a parsed dose. */
function toComparable(v: number, unit: DoseUnit): { mg?: number; units?: number } {
  if (unit === 'mg') return { mg: v };
  if (unit === 'microgram') return { mg: v / 1000 };
  if (unit === 'units') return { units: v };
  return {};
}

const tiersOf = (w?: WeightDose | WeightDose[]) => (w ? (Array.isArray(w) ? w : [w]) : []);
const tierFor = (w: WeightDose | WeightDose[] | undefined, kg: number) =>
  tiersOf(w).find(t => (t.minKg == null || kg >= t.minKg) && (t.maxKg == null || kg < t.maxKg));
const bandFor = (bands: WeightBand[] | undefined, kg: number) => (bands ?? []).find(b => kg >= b.minKg && kg < b.maxKg);

/** Doses a day for a frequency (undefined for PRN, once only, weekly, unreadable). */
export function dosesPerDay(frequency?: string): number | undefined {
  const c = frequencyCode(frequency);
  return c ? DOSES_PER_DAY[c] : undefined;
}

export interface WeightCalc { amount: number; text: string; explain: string; maxText?: string }

/** The weight-based dose: per kg, capped, rounded to the practical step (never above a cap). */
export function weightDose(w: WeightDose, kg: number, frequency: string): WeightCalc {
  const dpd = dosesPerDay(frequency) ?? 1;
  const raw = w.perKg != null ? w.perKg * kg : (w.perKgPerDay ?? 0) * kg / dpd;
  const caps: Array<[number, string]> = [];
  if (w.maxPerDose != null) caps.push([w.maxPerDose, amountText(w.maxPerDose, w.unit)]);
  if (w.maxPerDay != null) caps.push([w.maxPerDay / dpd, `${amountText(w.maxPerDay, w.unit)} a day`]);
  if (w.maxPerKgPerDay != null) caps.push([w.maxPerKgPerDay * kg / dpd, `${perKgText(w.maxPerKgPerDay, w.unit)}/day`]);
  const cap = caps.length ? Math.min(...caps.map(c => c[0])) : Infinity;
  const capped = Math.min(raw, cap);
  let amount = capped;
  if (w.round) {
    amount = Math.round(capped / w.round) * w.round;
    if (amount > cap + 1e-9) amount = Math.floor(cap / w.round) * w.round;
    if (amount <= 0) amount = Math.round(capped * 100) / 100;
  } else {
    amount = Math.round(capped * 100) / 100;
  }
  const how = w.perKg != null ? `${perKgText(w.perKg, w.unit)}` : `${perKgText(w.perKgPerDay ?? 0, w.unit)}/day ÷ ${trim(dpd)}`;
  let explain = `${how} = ${amountText(Math.round(raw * 100) / 100, w.unit)}`;
  if (raw > cap + 1e-9) explain += `, capped at ${amountText(Math.round(cap * 100) / 100, w.unit)}`;
  if (Math.abs(amount - capped) > 1e-9) explain += ` → ${amountText(amount, w.unit)} (nearest practical)`;
  const maxBits = [
    w.maxPerKgPerDay != null ? `${perKgText(w.maxPerKgPerDay, w.unit)}/day` : '',
    w.maxPerDay != null ? `${amountText(w.maxPerDay, w.unit)} a day` : '',
    w.maxPerDose != null ? `${amountText(w.maxPerDose, w.unit)} a dose` : '',
  ].filter(Boolean);
  const maxText = maxBits.length ? `max ${maxBits[0]}${maxBits.length > 1 ? ` (${maxBits.slice(1).join(', ')})` : ''}` : undefined;
  return { amount, text: amountText(amount, w.unit), explain, ...(maxText ? { maxText } : {}) };
}

function weightIsRecent(p: PatientFacts, days: number, now: Date): boolean {
  if (!p.weightKg || p.weightKg <= 0) return false;
  if (!p.weightAt) return true;
  const at = new Date(p.weightAt).getTime();
  if (!Number.isFinite(at)) return true;
  const limit = days < 730 ? 30 : 90;
  return (now.getTime() - at) / DAY <= limit;
}

function notesFor(r: DrugRecord, p: PatientFacts, ageDays: number | undefined, extra: Array<string | undefined>): string[] {
  const out: string[] = [];
  if (r.renal && p.egfr != null && p.egfr < 60) out.push(`Kidneys (eGFR ${Math.round(p.egfr)}): ${r.renal}`);
  if (r.hepatic && p.hepaticConcern) out.push(`Liver (${p.hepaticConcern}): ${r.hepatic}`);
  if (r.elderly && ageDays != null && ageDays >= 65 * 365.25) out.push(`Older person: ${r.elderly}`);
  for (const e of extra) if (e) out.push(e);
  return out;
}

// ── The suggestion ──────────────────────────────────────────────────────

export interface SuggestOptions {
  /** The category the medicine was picked from (its use there). */
  category?: string | null;
  now?: Date;
}

export function suggestDose(r: DrugRecord, route: string, p: PatientFacts, opts: SuggestOptions = {}): DoseSuggestion {
  const now = opts.now ?? new Date();
  const rd = routeDosing(r, route) ?? r.routes[0];
  const use = useFor(rd, opts.category);
  const instructions = use.instructions ?? r.instructions;
  const days = ageInDays(p);
  const kg = p.weightKg && p.weightKg > 0 ? p.weightKg : undefined;
  const who = [days != null ? ageText(days) : '', kg ? `${trim(kg)} kg` : ''].filter(Boolean).join(', ');
  const adultMax = use.adult.maxDaily ?? r.maxDaily;

  if (days != null && days < NEONATE_DAYS) {
    return { status: 'neonate', instructions, basis: 'Newborn (under 28 days): use the neonatal formulary — no dose suggested.', notes: notesFor(r, p, days, []) };
  }

  // Adults (and age not recorded).
  if (days == null || days >= ADULT_FROM_YEARS * 365.25) {
    const a = use.adult;
    const base = { frequency: a.frequency, duration: a.duration, instructions, ...(adultMax ? { maxDailyText: `Max ${adultMax} a day` } : {}) };
    const lead = days == null ? 'Adult dose (age not recorded — check)' : `Adult dose${who ? ` (${who})` : ''}`;
    const band = kg ? bandFor(a.weightBands, kg) : undefined;
    if (band) return { status: 'ok', ...base, dose: band.dose, basis: `${lead}: ${band.dose} for ${trim(band.minKg)}–${trim(band.maxKg)} kg`, notes: notesFor(r, p, days, [a.note]) };
    const tier = kg ? tierFor(a.weight, kg) : undefined;
    if (tier && kg) {
      const c = weightDose(tier, kg, a.frequency);
      return { status: 'ok', ...base, dose: c.text, basis: `${lead}: ${c.explain}${c.maxText ? `; ${c.maxText}` : ''}`, notes: notesFor(r, p, days, [a.note]) };
    }
    const needKg = !kg && (tiersOf(a.weight).length || a.weightBands?.length) ? ' — record a weight for the weight-based dose' : '';
    return { status: 'ok', ...base, dose: a.dose, basis: `${lead}${needKg}`, notes: notesFor(r, p, days, [a.note]) };
  }

  // Children (28 days to 15 years).
  const c = use.child;
  const months = days / 30.4375;
  if (!c) {
    return { status: 'no_child_dose', instructions, basis: `No children's dose in this list for this route (${ageText(days)}): check the BNFc.`, notes: notesFor(r, p, days, []) };
  }
  if (c.avoid || (c.minAgeMonths != null && months < c.minAgeMonths)) {
    return { status: 'avoid', instructions, basis: `Not suggested for ${ageText(days)}: ${c.avoidReason || 'not for this age'}`, notes: notesFor(r, p, days, [c.note]) };
  }
  const frequency = c.frequency ?? use.adult.frequency;
  const duration = c.duration ?? use.adult.duration;
  const recent = weightIsRecent(p, days, now);
  const extra = [c.note];
  if (recent && kg) {
    const band = bandFor(c.weightBands, kg);
    if (band) return { status: 'ok', dose: band.dose, frequency, duration, instructions, basis: `Suggested for ${who}: ${band.dose} (${trim(band.minKg)}–${trim(band.maxKg)} kg band)`, notes: notesFor(r, p, days, extra) };
    const tier = tierFor(c.weight, kg);
    if (tier) {
      const w = weightDose(tier, kg, frequency);
      return { status: 'ok', dose: w.text, frequency, duration, instructions, basis: `Suggested for ${who}: ${w.explain}${w.maxText ? `; ${w.maxText}` : ''}`, ...(w.maxText ? { maxDailyText: w.maxText[0].toUpperCase() + w.maxText.slice(1) } : {}), notes: notesFor(r, p, days, extra) };
    }
  }
  const ageBand = (c.bands ?? []).find(b => months >= b.minMonths && months < b.maxMonths);
  if (ageBand) {
    const byWeightToo = tiersOf(c.weight).length > 0 && !recent;
    return {
      status: 'ok', dose: ageBand.dose, frequency: ageBand.frequency ?? frequency, duration, instructions,
      basis: `Suggested for ${ageText(days)}: ${ageBand.dose} by age band (BNFc)${byWeightToo ? ' — record a weight for a mg/kg dose' : ''}`, notes: notesFor(r, p, days, extra),
    };
  }
  if (tiersOf(c.weight).length || c.weightBands?.length) {
    const stale = kg && !recent ? ` (the last weight, ${trim(kg)} kg, is not recent)` : '';
    return { status: 'needs_weight', instructions, basis: `Record a weight for a child's dose${stale}.`, notes: notesFor(r, p, days, []) };
  }
  return { status: 'no_child_dose', instructions, basis: `No children's dose in this list for ${ageText(days)}: check the BNFc.`, notes: notesFor(r, p, days, []) };
}

// ── Over the maximum a day ──────────────────────────────────────────────

/**
 * "500 mg × 4 a day = 2 g: above the maximum of 1.5 g a day." Null when
 * within the maximum, or when either side cannot be read (PRN, once only,
 * weekly, tablets, mL).
 */
export function dailyDoseWarning(dose: string, frequency: string, r: DrugRecord, route: string, p: PatientFacts, opts: SuggestOptions = {}): string | null {
  const dpd = dosesPerDay(frequency);
  if (!dpd) return null;
  const d = parseDose(dose);
  const rd = routeDosing(r, route);
  if (!rd) return null;
  const use = useFor(rd, opts.category);
  const days = ageInDays(p);
  const kg = p.weightKg && p.weightKg > 0 ? p.weightKg : undefined;
  const child = days != null && days < ADULT_FROM_YEARS * 365.25;
  const limits: Array<{ mg?: number; units?: number; text: string }> = [];
  const fromWeight = (w?: WeightDose | WeightDose[]) => {
    const t = kg ? tierFor(w, kg) : tiersOf(w)[0];
    if (!t) return;
    if (t.maxPerDay != null) limits.push({ ...toComparable(t.maxPerDay, t.unit), text: `${amountText(t.maxPerDay, t.unit)} a day` });
    if (t.maxPerKgPerDay != null && kg) limits.push({ ...toComparable(t.maxPerKgPerDay * kg, t.unit), text: `${perKgText(t.maxPerKgPerDay, t.unit)}/day (${amountText(Math.round(t.maxPerKgPerDay * kg), t.unit)} for ${trim(kg)} kg)` });
  };
  if (child) fromWeight(use.child?.weight);
  if (!child || !limits.length) {
    const m = use.adult.maxDaily ?? r.maxDaily;
    if (m && /^\s*\d/.test(m)) {
      const pm = parseDose(m);
      if (pm.mg != null || pm.units != null) limits.push({ ...pm, text: `${m} a day` });
    }
    fromWeight(use.adult.weight);
  }
  for (const l of limits) {
    if (d.mg != null && l.mg != null && d.mg * dpd > l.mg + 1e-6) {
      return `${dose.trim()} × ${dpd} a day = ${amountText(Math.round(d.mg * dpd * 100) / 100, 'mg')}: above the maximum of ${l.text}.`;
    }
    if (d.units != null && l.units != null && d.units * dpd > l.units + 1e-6) {
      return `${dose.trim()} × ${dpd} a day = ${trim(d.units * dpd)} units: above the maximum of ${l.text}.`;
    }
  }
  return null;
}
