/**
 * The shape of the structured dosing data (src/data/dosing/*.ts).
 *
 * ONE record per medicine (DrugRecord), listed in every catalogue category it
 * clinically belongs to (`categories`), never copied. The prescribing
 * catalogue (src/data/prescribingCatalogue.ts) is built from these records, so
 * the category → drug lists and the dosing suggestions cannot drift apart.
 *
 * Per route: the adult dose (a practical strength), how often (always text the
 * medication chart understands: mdt/medParse.frequencyCode), the usual course
 * where one is standard, the maximum a day; the children's dose as mg/kg per
 * dose (or per day, divided by the doses a day) with per-dose and daily caps,
 * or the BNFc's fixed age bands; and the patient's instructions.
 *
 * Every dose here is a SUGGESTION the prescriber edits before signing.
 */
import type { MedicationRoute } from '../../types';

/** The 30 catalogue categories, in the order the category picker shows them. */
export const CATALOGUE_CATEGORIES = [
  'analgesics', 'antibiotics', 'antiinflammatories', 'vitamins', 'haematinics', 'antioxidants', 'anticoagulants', 'antipyretics', 'antifungals',
  'antihistamines', 'antacids', 'antiemetics', 'antihypertensives', 'antidiabetics', 'laxatives', 'antidiarrheals',
  'bronchodilators', 'inhaled_steroids', 'antimalarials', 'antiparasitics', 'antiretrovirals', 'antituberculosis',
  'sedatives', 'antipsychotics', 'antidepressants', 'anticonvulsants', 'muscleTissue', 'eyePreparations',
  'topicalAgents', 'others',
] as const;

/** A category key ('analgesics', 'antibiotics', ...). */
export type CatalogueCategory = (typeof CATALOGUE_CATEGORIES)[number];

/** The unit a weight-based dose is worked out in. */
export type DoseUnit = 'mg' | 'microgram' | 'units' | 'mmol' | 'mL';

/** A dose worked out from the patient's weight. All amounts in `unit`. */
export interface WeightDose {
  unit: DoseUnit;
  /** Per dose, per kg. */
  perKg?: number;
  /** Per day, per kg: divided by the doses a day of the frequency. */
  perKgPerDay?: number;
  /** The most in one dose. */
  maxPerDose?: number;
  /** The most in a day. */
  maxPerDay?: number;
  /** The most per kg in a day (shown, and checked). */
  maxPerKgPerDay?: number;
  /** Round to the nearest practical amount (e.g. 25 → nearest 25 mg). Never rounds above a cap. */
  round?: number;
  /** This tier applies from this weight (kg, inclusive)... */
  minKg?: number;
  /** ...up to this weight (kg, exclusive). Give tiers as an array, lightest first. */
  maxKg?: number;
}

/** A fixed dose for a weight band (TB fixed-dose combinations, artemether-lumefantrine), kg from `minKg` up to (not including) `maxKg`. */
export interface WeightBand {
  minKg: number;
  maxKg: number;
  dose: string;
}

/** A fixed dose for an age band (BNFc), in months: from `minMonths` up to (not including) `maxMonths`. */
export interface AgeBand {
  minMonths: number;
  maxMonths: number;
  dose: string;
  /** When it differs from the route's children's frequency. */
  frequency?: string;
}

export interface AdultDosing {
  /** "1 g", "500 mg", "1 tablet", "Apply thinly". Shown and saved as typed. */
  dose: string;
  frequency: string;
  /** The usual course, when one is standard ("7 days"). */
  duration?: string;
  /** Weight-based adult dosing (gentamicin, enoxaparin treatment, vancomycin, artesunate). Used when a weight is recorded. */
  weight?: WeightDose | WeightDose[];
  /** Fixed doses by weight band. Used when a weight is recorded (before `weight`). */
  weightBands?: WeightBand[];
  /** The most a day ("4 g", "400 mg", "40 units"): parsed for the over-maximum warning. */
  maxDaily?: string;
  note?: string;
}

export interface ChildDosing {
  /** mg/kg: needs a recorded weight. Tiers (minKg / maxKg) as an array, lightest first. */
  weight?: WeightDose | WeightDose[];
  /** Fixed doses by weight band: needs a recorded weight (tried before `weight`). */
  weightBands?: WeightBand[];
  /** Fixed BNFc age bands: used when no weight-based dose applies. */
  bands?: AgeBand[];
  /** When it differs from the adult frequency. */
  frequency?: string;
  /** When it differs from the adult course. */
  duration?: string;
  /** Not under this age, in months (with the reason in `avoidReason`). */
  minAgeMonths?: number;
  /** Not for children (under 16) at all, with the reason in `avoidReason`. */
  avoid?: boolean;
  avoidReason?: string;
  note?: string;
}

export interface RouteDosing {
  route: MedicationRoute;
  adult: AdultDosing;
  /** No `child`: this list has no children's dose for this route ("check the BNFc"). */
  child?: ChildDosing;
  /** Other doses offered in the picker. */
  options?: string[];
  /** Other frequencies offered in the picker (each must be chart-readable). */
  frequencies?: string[];
  /** Route-specific instructions (replace the medicine's own). */
  instructions?: string;
  /**
   * A different use when the medicine is picked from another category
   * (aspirin 75 mg as an antiplatelet, 300 mg as an analgesic; rifampicin as
   * an anti-staphylococcal add-on vs anti-TB). Replaces adult / child /
   * instructions for that category only.
   */
  byCategory?: Partial<Record<CatalogueCategory, CategoryUse>>;
}

export interface CategoryUse {
  adult?: AdultDosing;
  child?: ChildDosing;
  instructions?: string;
}

export interface DrugRecord {
  /** The name shown and saved ("Amoxicillin"). Unique across all records. */
  name: string;
  genericName: string;
  /** Every catalogue category the medicine belongs to; the first is its home. */
  categories: CatalogueCategory[];
  /** The preferred route first. */
  routes: RouteDosing[];
  /** How the patient should take it ("Take on an empty stomach, 1 hour before food"). */
  instructions: string;
  /** Kidney: present ⇒ renalAdjust. The adjustment in plain words. */
  renal?: string;
  /** Older people (65 and over). */
  elderly?: string;
  /** Liver. */
  hepatic?: string;
  /** Other names it is prescribed or sold under (brands, older catalogue names, BNF names). */
  aliases?: string[];
  /** The "Maximum daily" line, when the routes' own maxima do not say it well. */
  maxDaily?: string;
}
