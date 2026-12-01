/**
 * The prescribing catalogue: the practice's drug list by category, the
 * category labels, and the quantity calculation (doses a day x days).
 *
 * One list for every prescribing screen: the Pharmacy page and the patient's
 * Medications tab both read it. It is BUILT from the structured dosing records
 * (src/data/dosing: one record per medicine, listed in every category it
 * belongs to, with adult and children's doses, how often, the usual course and
 * how to take it), so the lists and the dose suggestions cannot drift apart.
 * The full BNF list (~1,850 drugs, searched by MedicationTypeahead) is
 * src/data/bnfMedicationDatabase.ts.
 */
import type { MedicationRoute } from '../types';
import { CATALOGUE_CATEGORIES, drugRecord, recordsInCategory, type CatalogueCategory, type DrugRecord } from './dosing';
import { ROUTE_LABELS } from './dosing/routes';
import { DOSES_PER_DAY, frequencyCode } from '../domains/mdt/medParse';

export type { CatalogueCategory } from './dosing';

/** A drug as the category pickers show it. */
export interface CatalogueDrug {
  name: string;
  genericName: string;
  doses: string[];
  routes: MedicationRoute[];
  frequency: string[];
  maxDaily: string;
  renalAdjust: boolean;
}

const uniq = (xs: Array<string | undefined>) => [...new Set(xs.filter((x): x is string => !!x && !!x.trim()))];

/** The picker's view of a dosing record. */
export function catalogueDrug(r: DrugRecord): CatalogueDrug {
  return {
    name: r.name,
    genericName: r.genericName,
    doses: uniq(r.routes.flatMap(x => [x.adult.dose, ...(x.options ?? [])])),
    routes: r.routes.map(x => x.route),
    frequency: uniq(r.routes.flatMap(x => [x.adult.frequency, ...(x.frequencies ?? [])])),
    maxDaily: r.maxDaily ?? r.routes.find(x => x.adult.maxDaily)?.adult.maxDaily ?? 'As directed',
    renalAdjust: !!r.renal,
  };
}

/** Category → its drugs (a medicine in several categories appears in each, from ONE record). */
export const medicationDatabase = Object.fromEntries(
  CATALOGUE_CATEGORIES.map(c => [c, recordsInCategory(c).map(catalogueDrug)]),
) as Record<CatalogueCategory, CatalogueDrug[]>;

// Doses a day for a frequency: the medication chart's reading first (mdt/medParse), then older wordings.
export const getFrequencyMultiplier = (frequency: string): number => {
  const code = frequencyCode(frequency);
  if (code && DOSES_PER_DAY[code]) return DOSES_PER_DAY[code] as number;
  if (code === 'weekly') return 1 / 7;
  if (code === 'stat' || code === 'prn') return 1;
  const freq = (frequency || '').toLowerCase();
  if (freq.includes('monthly')) return 0.03; // ~1/30 per day
  if (freq.includes('before meals')) return 3; // three times a day before meals
  if (freq.includes('after each')) return 4; // estimate 4 times
  // "3 times daily", "5 x a day"
  const match = freq.match(/(\d+)\s*(times|x)/i);
  if (match) return parseInt(match[1]);
  return 1; // default
};

// Helper function to parse duration into days
export const getDurationInDays = (duration: string): number => {
  const dur = duration.toLowerCase().trim();
  
  // Match patterns like "5 days", "5days", "5 day", "5day"
  const dayMatch = dur.match(/^(\d+)\s*days?$/i);
  if (dayMatch) return parseInt(dayMatch[1]);
  
  // Match patterns like "1 week", "2 weeks"
  const weekMatch = dur.match(/^(\d+)\s*weeks?$/i);
  if (weekMatch) return parseInt(weekMatch[1]) * 7;
  
  // Match patterns like "1 month", "2 months"
  const monthMatch = dur.match(/^(\d+)\s*months?$/i);
  if (monthMatch) return parseInt(monthMatch[1]) * 30;
  
  // Single words
  if (dur === 'stat' || dur === 'once' || dur === 'single dose' || dur === 'once only') return 1;
  if (dur === 'continuous' || dur === 'ongoing' || dur === 'long-term') return 30;
  
  // Try to extract just a number (assume days)
  const numMatch = dur.match(/^(\d+)$/);
  if (numMatch) return parseInt(numMatch[1]);
  
  return 0; // Return 0 if can't parse (user should enter quantity manually)
};

// Calculate quantity automatically
export const calculateQuantity = (frequency: string, duration: string): number => {
  const dosesPerDay = getFrequencyMultiplier(frequency);
  const days = getDurationInDays(duration);
  
  if (dosesPerDay === 0 || days === 0) return 0;
  
  const calculated = Math.ceil(dosesPerDay * days);
  return calculated > 0 ? calculated : 1;
};

export const medicationCategories = [
  { value: 'analgesics', label: 'Analgesics/Pain Relief' },
  { value: 'antibiotics', label: 'Antibiotics' },
  { value: 'antiinflammatories', label: 'Anti-inflammatory/Steroids' },
  { value: 'vitamins', label: 'Vitamins & Minerals' },
  { value: 'haematinics', label: 'Haematinics (Iron, Folate, B12)' },
  { value: 'antioxidants', label: 'Antioxidants' },
  { value: 'anticoagulants', label: 'Anticoagulants/Antiplatelets' },
  { value: 'antipyretics', label: 'Antipyretics' },
  { value: 'antifungals', label: 'Antifungals' },
  { value: 'antihistamines', label: 'Antihistamines/Allergy' },
  { value: 'antacids', label: 'Antacids/PPIs/H2 Blockers' },
  { value: 'antiemetics', label: 'Antiemetics' },
  { value: 'antihypertensives', label: 'Antihypertensives/Cardiac' },
  { value: 'antidiabetics', label: 'Antidiabetics/Insulin' },
  { value: 'laxatives', label: 'Laxatives' },
  { value: 'antidiarrheals', label: 'Antidiarrheals' },
  { value: 'bronchodilators', label: 'Bronchodilators/Respiratory' },
  { value: 'inhaled_steroids', label: 'Inhaled Steroids/Combinations' },
  { value: 'antimalarials', label: 'Antimalarials' },
  { value: 'antiparasitics', label: 'Antiparasitics/Anthelmintics' },
  { value: 'antiretrovirals', label: 'Antiretrovirals (ARVs)' },
  { value: 'antituberculosis', label: 'Anti-TB Drugs' },
  { value: 'sedatives', label: 'Sedatives/Anxiolytics' },
  { value: 'antipsychotics', label: 'Antipsychotics' },
  { value: 'antidepressants', label: 'Antidepressants' },
  { value: 'anticonvulsants', label: 'Anticonvulsants/Epilepsy' },
  { value: 'muscleTissue', label: 'Muscle Relaxants' },
  { value: 'eyePreparations', label: 'Eye Preparations' },
  { value: 'topicalAgents', label: 'Topical Agents/Skin' },
  { value: 'others', label: 'Others/IV Fluids/Emergency' },
];

export const isCatalogueCategory = (c: string | undefined | null): c is CatalogueCategory =>
  !!c && Object.prototype.hasOwnProperty.call(medicationDatabase, c);

/** The drugs of one category (none for an unknown category). */
export function drugsInCategory(category: string | undefined | null): CatalogueDrug[] {
  return isCatalogueCategory(category) ? [...medicationDatabase[category]] : [];
}

/** The label of a category ('Antibiotics'), or the key itself when unknown. */
export const categoryLabel = (category?: string | null) =>
  medicationCategories.find(c => c.value === category)?.label ?? (category || '');

/** The catalogue category a drug name (or alias / generic name) belongs to: its home category, if any. */
export function categoryOfDrug(name?: string | null): CatalogueCategory | undefined {
  return drugRecord(name)?.categories[0];
}

/** The routes a prescription line offers (labels shared with the dosing data). */
export const PRESCRIPTION_ROUTES: { value: MedicationRoute; label: string }[] = (
  ['oral', 'intravenous', 'intramuscular', 'subcutaneous', 'topical', 'rectal', 'inhalation', 'sublingual', 'ophthalmic', 'otic'] as MedicationRoute[]
).map(value => ({ value, label: ROUTE_LABELS[value] ?? value }));
