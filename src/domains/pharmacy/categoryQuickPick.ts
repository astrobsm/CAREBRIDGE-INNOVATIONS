/**
 * The pharmacy's category quick-pick: pick a category, click a drug, and the
 * line fills with the drug, dose, how often, route, duration and quantity for
 * this patient. Pure.
 *
 *   bnfCategoryOptions   the categories the "Filter by Category" select shows
 *                        (src/data/bnfMedicationDatabase)
 *   drugsInBnfCategory   the drugs of one category, optionally narrowed by a
 *                        search, once each, in formulary order
 *   quickPickFill        the line for a picked drug: the dose from the shared
 *                        dosing engine (src/data/dosing suggestDose) for the
 *                        patient's age and weight, with the basis and what was
 *                        assumed when the age or weight is missing
 *   lineDoseBasis        the basis kept on the saved line (and printed on the
 *                        PDF), only when the dose is still the suggested one
 *   pdfWeightText        the weight line on the prescription PDF
 *
 * No dose is ever invented here. A child whose drug has no children's dose in
 * the formulary gets a blank dose ("enter it yourself"), never the adult dose.
 * A drug the dosing data does not cover gets no dose either: the prescriber
 * picks the strength from the listed ones. Every field stays editable.
 */
import { bnfMedicationDatabase, type BNFMedication } from '../../data/bnfMedicationDatabase';
import { CLASS_PREFIX, DRUG_CLASSES, drugClassOf, inDrugClass } from '../../data/drugClasses';
import { brandMatches } from '../../data/drugBrands';
import { ADULT_FROM_YEARS, NEONATE_DAYS, drugRecord, suggestDose, unlinkedNote, type DoseSuggestion, type PatientFacts } from '../../data/dosing';
import { calculateQuantity } from '../../data/prescribingCatalogue';
import type { MedicationRoute } from '../../types';

export interface QuickPickDrug extends BNFMedication {
  categoryId: string;
  categoryName: string;
  subcategoryId: string;
  subcategoryName: string;
}

type BnfCategory = { name: string; subcategories?: { id: string; name: string; medications: BNFMedication[] }[]; medications?: BNFMedication[] };
const CATEGORIES = bnfMedicationDatabase as unknown as Record<string, BnfCategory>;

/** The categories of the "Filter by Category" select, in formulary order. */
export function bnfCategoryOptions(): Array<{ value: string; label: string }> {
  return Object.entries(CATEGORIES).map(([value, c]) => ({ value, label: c.name }));
}

/**
 * The select's two groups: drug classes first ('class:antibiotics'), then the
 * body-system chapters ('infections'), so a prescriber can pick either.
 */
export function categoryFilterGroups(): Array<{ label: string; options: Array<{ value: string; label: string }> }> {
  return [
    { label: 'By drug class', options: DRUG_CLASSES.map(c => ({ value: CLASS_PREFIX + c.id, label: c.label })) },
    { label: 'By body system', options: bnfCategoryOptions() },
  ];
}

/** The label of a select value (class or chapter); '' when unknown. */
export function categoryFilterLabel(value: string): string {
  return drugClassOf(value)?.label ?? CATEGORIES[value]?.name ?? '';
}

const norm = (s: string) => s.toLowerCase().trim();

/**
 * The drugs of one category ('gastrointestinal'), once each by name, in
 * formulary order; with a search, only those whose name, generic name or
 * subcategory contains it. An unknown category gives none.
 */
export function drugsInBnfCategory(categoryId: string, query = ''): QuickPickDrug[] {
  const out: QuickPickDrug[] = [];
  const seen = new Set<string>();
  const add = (m: BNFMedication, catId: string, catName: string, subcategoryId: string, subcategoryName: string) => {
    const k = norm(m.name);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ ...m, categoryId: catId, categoryName: catName, subcategoryId, subcategoryName });
  };
  const cls = drugClassOf(categoryId);
  if (cls) {
    // A drug class: its subcategories across the chapters, each drug keeping its own chapter.
    for (const src of cls.from) {
      const c = CATEGORIES[src.cat];
      const s = c?.subcategories?.find(x => x.id === src.sub);
      if (!c || !s) continue;
      for (const m of s.medications) if (inDrugClass(cls, src.cat, s.id, m.name)) add(m, src.cat, c.name, s.id, s.name);
    }
  } else {
    const c = CATEGORIES[categoryId];
    if (!c) return [];
    for (const s of c.subcategories ?? []) for (const m of s.medications) add(m, categoryId, c.name, s.id, s.name);
    for (const m of c.medications ?? []) add(m, categoryId, c.name, categoryId, c.name);
  }
  const q = norm(query);
  if (!q) return out;
  return out.filter(m => norm(m.name).includes(q) || norm(m.genericName).includes(q) || norm(m.subcategoryName).includes(q) || brandMatches(m.name, q));
}

/** The drugs grouped under their subcategory, in order. */
export function groupBySubcategory(drugs: QuickPickDrug[]): Array<{ id: string; name: string; drugs: QuickPickDrug[] }> {
  const groups = new Map<string, { id: string; name: string; drugs: QuickPickDrug[] }>();
  for (const d of drugs) {
    // Keyed by chapter too: a class can hold two subcategories with one id (nasal preparations).
    const key = `${d.categoryId}/${d.subcategoryId}`;
    const g = groups.get(key) ?? { id: d.subcategoryId, name: d.subcategoryName, drugs: [] };
    g.drugs.push(d);
    groups.set(key, g);
  }
  return [...groups.values()];
}

export const NO_CHILD_DOSE = 'No child dose in the formulary — enter it yourself.';
export const NOT_IN_DOSING_LIST = 'Not in the dosing list — choose the dose from the listed strengths and check it.';

export type QuickPickStatus = DoseSuggestion['status'] | 'not_in_dosing_list';

export interface QuickPickFill {
  name: string;
  genericName: string;
  route: MedicationRoute;
  /** Blank when no dose may be suggested (no child dose, child without a weight, newborn, not in the dosing list). */
  dosage: string;
  frequency: string;
  duration: string;
  quantity: number;
  instructions: string;
  status: QuickPickStatus;
  /** How the dose was worked out, or why there is none. */
  basis: string;
  /** What was assumed because the age or weight is missing (null when both are known). */
  assumption: string | null;
  /** Kidney, liver, older-person and dosing notes. */
  notes: string[];
  maxDailyText?: string;
  /** The weight the dose used (a weight-based dose only). */
  weightKg?: number;
  /** The engine's suggestion, for the panel under the fields (null when the drug is not in the dosing data). */
  suggestion: DoseSuggestion | null;
}

const ageDaysOf = (p: PatientFacts) => (p.ageDays != null ? p.ageDays : p.ageYears != null ? p.ageYears * 365.25 : undefined);

/** The route the line starts on: the formulary's first route, if the dosing data has it; else the dosing data's preferred route. */
export function startRoute(med: Pick<BNFMedication, 'name' | 'genericName' | 'routes'>): MedicationRoute {
  const rec = drugRecord(med.name, med.genericName);
  const first = (med.routes[0] as MedicationRoute) || 'oral';
  return rec && !rec.routes.some(x => x.route === first) ? rec.routes[0].route : first;
}

/** What was assumed because the age or weight is missing. */
export function assumptionText(p: PatientFacts, status: QuickPickStatus): string | null {
  const days = ageDaysOf(p);
  const hasWeight = !!p.weightKg && p.weightKg > 0;
  if (days == null) {
    return hasWeight ? 'Age not recorded — adult dose shown, check.' : 'Age and weight not recorded — adult dose shown, check.';
  }
  if (hasWeight) return null;
  if (days >= ADULT_FROM_YEARS * 365.25) return 'Weight not recorded — adult dose shown, check.';
  if (days < NEONATE_DAYS) return 'Weight not recorded.';
  return status === 'ok'
    ? 'Weight not recorded — dose by age band, check (record a weight for a mg/kg dose).'
    : 'Weight not recorded — record a weight for the child\'s dose.';
}

/**
 * Lines dosed differently from their shared record in one formulary category
 * (decided 7 Dec 2026): `categoryId:name` → the note shown instead of a dose.
 */
const UNLINKED_IN_CATEGORY: Record<string, string> = {
  'skin:Minocycline': 'Acne dosing differs from the infection dose — enter the dose yourself and check it.',
};

/** Why a formulary line gets no dose from a shared record (a different use with its own dosing), if it does not. */
export function lineUnlinkedNote(med: { name: string; categoryId?: string }): string | undefined {
  return unlinkedNote(med.name) ?? (med.categoryId ? UNLINKED_IN_CATEGORY[`${med.categoryId}:${med.name}`] : undefined);
}

/**
 * The line for a drug picked from the category list (or the search), for this
 * patient. `facts` is what is known of the patient (age, weight, eGFR).
 */
export function quickPickFill(med: Pick<BNFMedication, 'name' | 'genericName' | 'routes' | 'specialInstructions'> & { categoryId?: string }, facts: PatientFacts, opts: { route?: MedicationRoute; now?: Date } = {}): QuickPickFill {
  const unlinked = lineUnlinkedNote(med);
  const rec = unlinked ? undefined : drugRecord(med.name, med.genericName);
  const route = opts.route ?? startRoute(med);
  const days = ageDaysOf(facts);
  const isChild = days != null && days < ADULT_FROM_YEARS * 365.25;
  const base = { name: med.name, genericName: med.genericName || med.name, route };

  if (!rec || !rec.routes.some(r => r.route === route)) {
    // The formulary lists strengths but no dosing for this patient: nothing is filled in for the dose.
    const status: QuickPickStatus = isChild && !unlinked ? 'no_child_dose' : 'not_in_dosing_list';
    return {
      ...base, dosage: '', frequency: '', duration: '', quantity: 1,
      instructions: med.specialInstructions || rec?.instructions || '',
      status, basis: unlinked ?? (isChild ? NO_CHILD_DOSE : NOT_IN_DOSING_LIST),
      assumption: assumptionText(facts, status), notes: [], suggestion: null,
    };
  }

  const sug = suggestDose(rec, route, facts, { now: opts.now });
  const ok = sug.status === 'ok' && !!sug.dose;
  const notes = [...sug.notes];
  if (rec.renal && facts.egfr == null) notes.push(`Kidneys (no eGFR on record): ${rec.renal}`);
  const frequency = ok ? sug.frequency ?? '' : '';
  const duration = ok ? sug.duration ?? '' : '';
  const q = calculateQuantity(frequency, duration);
  // A dose worked out per kg, or from a weight band ("15 mg/kg = 330 mg", "(10–15 kg band)", "4 tablets for 25–35 kg").
  const weightBased = ok && !!facts.weightKg && /\/kg|\d\s*kg band|–\d+(\.\d+)?\s*kg/.test(sug.basis);
  return {
    ...base,
    dosage: ok ? sug.dose as string : '',
    frequency, duration, quantity: q > 0 ? q : 1,
    instructions: sug.instructions || med.specialInstructions || '',
    status: sug.status,
    basis: sug.status === 'no_child_dose' ? `${NO_CHILD_DOSE} (${sug.basis})` : sug.basis,
    assumption: assumptionText(facts, sug.status),
    notes,
    ...(sug.maxDailyText ? { maxDailyText: sug.maxDailyText } : {}),
    ...(weightBased ? { weightKg: facts.weightKg } : {}),
    suggestion: sug,
  };
}

/** The short dose shown on a drug's chip: "1 g 6 hourly", "enter dose". */
export function chipDoseText(f: QuickPickFill): string {
  if (!f.dosage) return f.status === 'no_child_dose' ? 'no child dose' : f.status === 'needs_weight' ? 'needs weight' : 'enter dose';
  return [f.dosage, f.frequency].filter(Boolean).join(' ');
}

/**
 * The basis kept on the saved line: only while the dose is the one suggested
 * (a dose the prescriber changed is their own, and no basis is claimed for it).
 */
export function lineDoseBasis(fill: Pick<QuickPickFill, 'dosage' | 'basis'> | null | undefined, dosage: string): string | undefined {
  if (!fill || !fill.dosage) return undefined;
  return fill.dosage.trim() === (dosage || '').trim() ? fill.basis : undefined;
}

/** "Doses for 6 y, 20 kg (weighed 3 Dec 2026)", or what is missing. */
export function patientDosingLine(p: PatientFacts): string {
  const days = ageDaysOf(p);
  const age = days == null ? 'age not recorded' : days < 730 ? `${Math.floor(days / 30.4375)} months` : `${Math.floor(days / 365.25)} y`;
  let weight = 'weight not recorded';
  if (p.weightKg && p.weightKg > 0) {
    const at = p.weightAt ? new Date(p.weightAt) : null;
    weight = `${p.weightKg} kg${at && Number.isFinite(at.getTime()) ? ` (weighed ${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })})` : ''}`;
  }
  return `Doses for ${age}, ${weight}`;
}

/**
 * The weight line on the prescription PDF: the weight the doses used, else
 * the latest recorded weight, else "not recorded".
 */
export function pdfWeightText(lines: Array<{ dosingWeightKg?: number }>, latest?: { weightKg?: number; weightAt?: string }): string {
  const used = lines.find(l => l.dosingWeightKg && l.dosingWeightKg > 0)?.dosingWeightKg;
  if (used) return `Weight used for dosing: ${used} kg`;
  if (latest?.weightKg) {
    const at = latest.weightAt ? new Date(latest.weightAt) : null;
    const when = at && Number.isFinite(at.getTime()) ? ` (recorded ${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })})` : '';
    return `Weight: ${latest.weightKg} kg${when}`;
  }
  return 'Weight: not recorded';
}
