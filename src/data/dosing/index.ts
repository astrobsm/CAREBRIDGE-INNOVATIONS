/**
 * The structured dosing records, all files together, and the lookups.
 *
 * One record per medicine; each lists every category it belongs to. The
 * prescribing catalogue (../prescribingCatalogue.ts) is built from these.
 *
 * Sources for the data files: BNF 89–90 and BNFc 2025–26 (bnf.nice.org.uk),
 * the WHO Model List of Essential Medicines (2023) and WHO Model Formulary,
 * the Nigeria Standard Treatment Guidelines (FMoH, 2nd ed.) and the Nigeria
 * Essential Medicines List (2020). Anything uncertain is marked `// CHECK:`
 * in its file for the owner to confirm.
 */
import type { CatalogueCategory, DrugRecord } from './types';
import { ANALGESIC_DRUGS } from './analgesics';
import { ANTIINFECTIVE_DRUGS } from './antiinfectives';
import { SKIN_EYE_DRUGS } from './skinEye';
import { TROPICAL_DRUGS } from './tropical';
import { GI_DRUGS } from './gi';
import { RESPIRATORY_DRUGS } from './respiratory';
import { NUTRITION_DRUGS } from './nutrition';
import { CARDIOVASCULAR_DRUGS } from './cardiovascular';
import { ENDOCRINE_DRUGS } from './endocrine';
import { CNS_DRUGS } from './cns';
import { EMERGENCY_DRUGS } from './emergency';

export * from './types';
export * from './suggest';
export { ALL_PRESCRIBING_ROUTES, ROUTE_LABELS, routeGroups, routeLabel } from './routes';

export const DRUG_RECORDS: readonly DrugRecord[] = [
  ...ANALGESIC_DRUGS, ...ANTIINFECTIVE_DRUGS, ...SKIN_EYE_DRUGS, ...TROPICAL_DRUGS, ...GI_DRUGS, ...RESPIRATORY_DRUGS,
  ...NUTRITION_DRUGS, ...CARDIOVASCULAR_DRUGS, ...ENDOCRINE_DRUGS, ...CNS_DRUGS, ...EMERGENCY_DRUGS,
];

/** A name compared without case, spaces or punctuation ("Co-Amoxiclav" = "coamoxiclav"). */
export const drugKey = (s?: string | null) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Formulary lines that must not borrow another line's dosing record: the same
 * medicine for a different use with its own dosing (decided 7 Dec 2026). By
 * name; the value is the note shown instead of a dose.
 */
const UNLINKED_LINES: Record<string, string> = {
  [drugKey('Indomethacin (Tocolytic)')]: 'Obstetric dosing — prescribe per obstetric protocol.',
  [drugKey('Eplerenone (Aldosteronism)')]: 'Primary aldosteronism dosing differs from the heart-failure dose — enter the dose yourself and check it.',
};

/** The note for a formulary line that is never dosed from a shared record, if it is one. */
export const unlinkedNote = (name?: string | null): string | undefined => UNLINKED_LINES[drugKey(name)];

const BY_KEY = new Map<string, DrugRecord>();
// Names first, so an alias or generic name never shadows another medicine's own name.
for (const r of DRUG_RECORDS) if (!BY_KEY.has(drugKey(r.name))) BY_KEY.set(drugKey(r.name), r);
for (const r of DRUG_RECORDS) for (const a of r.aliases ?? []) if (!BY_KEY.has(drugKey(a))) BY_KEY.set(drugKey(a), r);
for (const r of DRUG_RECORDS) if (!BY_KEY.has(drugKey(r.genericName))) BY_KEY.set(drugKey(r.genericName), r);

/**
 * The dosing record for a drug name, generic name or alias ("Augmentin",
 * "Co-Amoxiclav"). A BNF typeahead pick resolves by its name, then its
 * generic name, then its name without a trailing strength or form.
 */
export function drugRecord(name?: string | null, genericName?: string | null): DrugRecord | undefined {
  if (unlinkedNote(name)) return undefined;
  for (const n of [name, genericName]) {
    const k = drugKey(n);
    if (k && BY_KEY.has(k)) return BY_KEY.get(k);
  }
  for (const n of [name, genericName]) {
    // "Amoxicillin 500mg capsules" → "Amoxicillin"; "Ceftriaxone Injection" → "Ceftriaxone".
    const bare = (n || '').replace(/\(.*?\)/g, ' ').replace(/\b\d[\d.,/]*\s*(mg|g|mcg|micrograms?|ml|%|iu|units?)\b.*$/i, ' ')
      .replace(/\b(tablets?|capsules?|caps?|tabs?|syrup|suspension|injection|inj|infusion|cream|ointment|gel|drops?|solution|oral|iv|im)\b/gi, ' ').trim();
    const k = drugKey(bare);
    if (k && BY_KEY.has(k)) return BY_KEY.get(k);
  }
  return undefined;
}

/** The records of one category, in file order. */
export const recordsInCategory = (c: CatalogueCategory | string): DrugRecord[] =>
  DRUG_RECORDS.filter(r => (r.categories as string[]).includes(c));
