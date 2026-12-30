/**
 * The prescribing safety screen: each medicine against the patient's
 * prescribing safety check (safetyItems.ts). Pure; ONE rule table
 * (DRUG_SAFETY_RULES) for the owner to review.
 *
 *   resolveSafetyDrug   a written name → the generic key and classes. The MDT
 *                       drug lexicon (mdt/drugLexicon.ts, with the Nigerian
 *                       brands) first, plus the drugs only this screen needs
 *                       (primaquine, dapsone, SP / Fansidar, sulfasalazine,
 *                       hyoscine…). Whole-name matching only: a name never
 *                       matches inside another word.
 *   screenMedications   per medicine: clear / caution / contraindicated /
 *                       unscreened (a drug the app does not know), with the
 *                       findings (item, severity, one-line reason, basis,
 *                       suggestion); and whether the profile is complete.
 *   screenFlags         the findings as MDT SafetyFlags (kind
 *                       'prescribing_safety'), so the prescribe form's typed
 *                       reasons and SafetyOverride records carry them.
 *
 * Severity: 'contraindicated' is never an outright refusal (owner rule
 * 2026-11-30): it needs a typed reason, kept on the line with the prescriber.
 * 'caution' needs an acknowledgement tick. An uncertain answer (G6PD not
 * tested, pregnancy possible) turns the rule into a caution with its own
 * advice ("test G6PD before an oxidant drug").
 *
 * Sources: BNF 2025–26 (contraindications, cautions, Appendix 1 interactions,
 * "Pregnancy" and "Breast feeding" sections), WHO G6PD guidance on
 * primaquine / tafenoquine, the MHRA drug safety updates (fluoroquinolones,
 * NSAIDs and cardiovascular risk), the Welsh Medicines Advice Service
 * porphyria drug database. Decision support for the prescriber, not a
 * complete reference: the prescriber decides.
 */
import { cleanName, DRUGS, isSystemicRoute, type DrugClass } from '../../mdt/drugLexicon';
import { HEPATIC_RULES, RENAL_RULES, ALLERGY_CLASS_RULES } from '../../mdt/safetyRules';
import type { SafetyFlag } from '../../mdt/records';
import {
  applicableItems, ITEM_BY_ID, patientFacts, prefillFromRecord, profileComplete,
  type PatientFacts, type PrescribingSafetyProfile, type SafetyAnswer, type SafetyItemId,
} from './safetyItems';
import type { Patient } from '../../../types';

/** The lexicon's classes plus those only this screen needs. */
export type SafetyClass = DrugClass
  | 'oxidant' | 'sulfonamide_nonantibiotic' | 'bisphosphonate' | 'iron' | 'local_anaesthetic' | 'iodine'
  | 'rate_ccb' | 'glitazone' | 'magnesium' | 'anticholinergic' | 'cox2' | 'nonselective_bb' | 'retinoid'
  | 'prostaglandin' | 'antitubercular' | 'porphyrinogenic' | 'antimalarial_4ami';

interface SafetyDrug { key: string; label: string; names: string[]; classes: SafetyClass[]; exact?: string[] }

const x = (key: string, label: string, names: string[], classes: SafetyClass[], exact?: string[]): SafetyDrug =>
  ({ key, label, names: [label.toLowerCase(), ...names], classes, ...(exact ? { exact } : {}) });

/** Drugs the MDT lexicon does not have, needed by these rules. */
export const SAFETY_EXTRA_DRUGS: SafetyDrug[] = [
  x('primaquine', 'Primaquine', [], ['oxidant']),
  x('tafenoquine', 'Tafenoquine', ['krintafel', 'arakoda'], ['oxidant']),
  x('dapsone', 'Dapsone', [], ['oxidant']),
  x('rasburicase', 'Rasburicase', ['fasturtec', 'elitek'], ['oxidant']),
  x('methylene_blue', 'Methylene blue', ['methylthioninium chloride', 'methylthioninium'], ['oxidant']),
  x('chloramphenicol', 'Chloramphenicol', ['chloromycetin'], ['oxidant']),
  x('nalidixic_acid', 'Nalidixic acid', ['negram'], ['quinolone', 'oxidant']),
  x('sulfadiazine', 'Sulfadiazine', ['sulphadiazine'], ['sulfonamide']),
  x('sulfasalazine', 'Sulfasalazine', ['sulphasalazine', 'salazopyrin'], ['sulfonamide', 'oxidant']),
  x('sulfadoxine_pyrimethamine', 'Sulfadoxine-pyrimethamine', ['fansidar', 'maloxine', 'amalar', 'sulfadoxine', 'sulphadoxine', 'sulfadoxine pyrimethamine', 'sulphadoxine pyrimethamine'], ['sulfonamide'], ['sp', 'sp tablets']),
  x('acetazolamide', 'Acetazolamide', ['diamox'], ['sulfonamide_nonantibiotic']),
  x('mefenamic_acid', 'Mefenamic acid', ['ponstan'], ['nsaid']),
  x('indometacin', 'Indometacin', ['indomethacin', 'indocid'], ['nsaid']),
  x('ketoprofen', 'Ketoprofen', ['orudis', 'oruvail'], ['nsaid']),
  x('etoricoxib', 'Etoricoxib', ['arcoxia'], ['nsaid', 'cox2']),
  x('alendronate', 'Alendronic acid', ['alendronate', 'fosamax'], ['bisphosphonate']),
  x('risedronate', 'Risedronate', ['actonel', 'risedronic acid'], ['bisphosphonate']),
  x('ibandronate', 'Ibandronic acid', ['ibandronate', 'bonviva'], ['bisphosphonate']),
  x('ferrous_fumarate', 'Ferrous fumarate', ['ferrous gluconate', 'iron supplement', 'haematinic', 'hematinic', 'chemiron', 'astymin'], ['iron']),
  x('lidocaine', 'Lidocaine', ['lignocaine', 'xylocaine'], ['local_anaesthetic']),
  x('bupivacaine', 'Bupivacaine', ['marcaine', 'heavy marcaine'], ['local_anaesthetic']),
  x('ropivacaine', 'Ropivacaine', ['naropin'], ['local_anaesthetic']),
  x('prilocaine', 'Prilocaine', ['emla', 'citanest'], ['local_anaesthetic']),
  x('povidone_iodine', 'Povidone-iodine', ['betadine', 'povidone iodine', 'pvp-i', 'iodine'], ['iodine']),
  x('verapamil', 'Verapamil', ['isoptin', 'securon'], ['rate_ccb']),
  x('diltiazem', 'Diltiazem', ['tildiem', 'cardizem'], ['rate_ccb']),
  x('pioglitazone', 'Pioglitazone', ['actos'], ['glitazone']),
  x('magnesium_sulfate', 'Magnesium sulphate', ['magnesium sulfate', 'mgso4'], ['magnesium']),
  x('hyoscine', 'Hyoscine butylbromide', ['hyoscine', 'buscopan', 'hyoscine hydrobromide', 'scopolamine'], ['anticholinergic']),
  x('atropine', 'Atropine', ['atropine sulphate', 'atropine sulfate'], ['anticholinergic']),
  x('chlorphenamine', 'Chlorphenamine', ['chlorpheniramine', 'piriton'], ['anticholinergic']),
  x('promethazine', 'Promethazine', ['phenergan'], ['anticholinergic']),
  x('isotretinoin', 'Isotretinoin', ['roaccutane', 'accutane'], ['retinoid']),
  x('misoprostol', 'Misoprostol', ['cytotec', 'arthrotec'], ['prostaglandin']),
  x('tetracycline', 'Tetracycline', ['oxytetracycline', 'minocycline'], ['tetracycline']),
  x('isoniazid', 'Isoniazid', ['inh'], ['antitubercular']),
  x('ketoconazole', 'Ketoconazole', ['nizoral'], ['azole']),
  x('griseofulvin', 'Griseofulvin', ['grisovin'], ['porphyrinogenic']),
  x('labetalol', 'Labetalol', ['trandate'], ['beta_blocker', 'nonselective_bb']),
  x('sotalol', 'Sotalol', ['beta-cardone'], ['beta_blocker', 'nonselective_bb', 'qt']),
  x('timolol', 'Timolol', ['timoptol'], ['beta_blocker', 'nonselective_bb']),
  x('mefloquine', 'Mefloquine', ['lariam'], ['qt']),
  // Trimethoprim alone (co-trimoxazole is in the lexicon): raises potassium (results-aware prescribing).
  x('trimethoprim', 'Trimethoprim', ['monotrim'], []),
];

/** Classes this screen adds to lexicon drugs (the lexicon itself is left unchanged). */
const EXTRA_CLASSES_BY_KEY: Record<string, SafetyClass[]> = {
  furosemide: ['sulfonamide_nonantibiotic'], bumetanide: ['sulfonamide_nonantibiotic'], torasemide: ['sulfonamide_nonantibiotic'],
  hydrochlorothiazide: ['sulfonamide_nonantibiotic'], bendroflumethiazide: ['sulfonamide_nonantibiotic'], indapamide: ['sulfonamide_nonantibiotic'],
  glibenclamide: ['sulfonamide_nonantibiotic'], gliclazide: ['sulfonamide_nonantibiotic'], glimepiride: ['sulfonamide_nonantibiotic'],
  celecoxib: ['sulfonamide_nonantibiotic', 'cox2'],
  propranolol: ['nonselective_bb'], carvedilol: ['nonselective_bb'],
  nitrofurantoin: ['oxidant'],
  rifampicin: ['antitubercular', 'porphyrinogenic'],
  phenobarbital: ['porphyrinogenic'], carbamazepine: ['porphyrinogenic'], phenytoin: ['porphyrinogenic'], sodium_valproate: ['porphyrinogenic'],
  metoclopramide: ['porphyrinogenic'],
  amitriptyline: ['anticholinergic'], imipramine: ['anticholinergic'], nortriptyline: ['anticholinergic'],
  chloroquine: ['antimalarial_4ami'], hydroxychloroquine: ['antimalarial_4ami'],
  ferrous_sulfate: ['iron'],
};

export interface ResolvedSafetyDrug { key: string; label: string; classes: SafetyClass[]; known: boolean }

const ESC = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, m => (m === '-' || m === '/' ? '[-/ ]?' : `\\${m}`));

const INDEX: Array<{ name: string; key: string; label: string; classes: SafetyClass[]; re: RegExp }> = [
  ...DRUGS.map(dd => ({ key: dd.key, label: dd.label, names: dd.names, classes: dd.classes as SafetyClass[] })),
  ...SAFETY_EXTRA_DRUGS,
].flatMap(dd => dd.names.map(name => ({ name, key: dd.key, label: dd.label, classes: dd.classes })))
  .sort((a, b) => b.name.length - a.name.length)
  .map(e => ({ ...e, re: new RegExp(`(^|[^a-z])${ESC(e.name)}([^a-z]|$)`) }));

const EXACT = new Map(SAFETY_EXTRA_DRUGS.flatMap(dd => (dd.exact ?? []).map(n => [n, dd] as const)));

/** One written drug name → its key and classes. Whole names only ("k" never matches inside a word). */
export function resolveSafetyDrug(raw: string): ResolvedSafetyDrug {
  const lower = (raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const cleaned = cleanName(raw);
  const exact = EXACT.get(cleaned) ?? EXACT.get(lower);
  if (exact) return { key: exact.key, label: exact.label, classes: exact.classes, known: true };
  if (!lower) return { key: 'unknown:', label: '', classes: [], known: false };
  for (const n of INDEX) {
    if (n.re.test(lower) || (cleaned && n.re.test(cleaned))) {
      return { key: n.key, label: n.label, classes: [...new Set([...n.classes, ...(EXTRA_CLASSES_BY_KEY[n.key] ?? [])])], known: true };
    }
  }
  return { key: `unknown:${cleaned || lower}`, label: (raw || '').trim(), classes: [], known: false };
}

// ── The rule table ─────────────────────────────────────────────────────────

export type ScreenSeverity = 'contraindicated' | 'caution';

export interface DrugSafetyRule {
  item: SafetyItemId;
  /** Any drug with one of these classes, or one of these keys. */
  classes?: SafetyClass[];
  keys?: string[];
  /** Keys this rule never applies to (e.g. celecoxib under the NSAID rule, handled by its own). */
  exceptKeys?: string[];
  /** Only for this route (e.g. intramuscular injections). */
  route?: RegExp;
  /** The answers that fire the rule (default: Yes). */
  when?: SafetyAnswer[];
  severity: ScreenSeverity;
  reason: string;
  basis: string;
  /** A simple alternative or co-prescription. */
  suggest?: string;
  /** What an uncertain answer (Not tested / Possible) gives instead, as a caution. Absent: nothing. */
  ifUncertain?: string;
  /** Applies whatever the route (allergies, and silver sulfadiazine in G6PD). Default: allergies any route, conditions systemic only. */
  anyRoute?: boolean;
}

const BNF = 'BNF';
const NSAIDS_LABEL = 'NSAIDs';
const PEN_ALTERNATIVES = 'Non-penicillin options: clindamycin, a macrolide (azithromycin), or a quinolone if suitable; a cephalosporin only after a non-severe reaction.';
const PPI_SUGGEST = 'Prefer paracetamol. If an NSAID is essential: shortest course and add a PPI (omeprazole 20 mg daily).';

export const DRUG_SAFETY_RULES: DrugSafetyRule[] = [
  // ── Allergies ──
  { item: 'allergy_penicillin', classes: ['penicillin'], severity: 'contraindicated', reason: 'Penicillin allergy: this is a penicillin.', basis: BNF, suggest: PEN_ALTERNATIVES },
  { item: 'allergy_penicillin', classes: ['cephalosporin', 'carbapenem'], severity: 'caution',
    reason: 'Penicillin allergy: cross-reactivity with cephalosporins / carbapenems is low (about 1–2%) but avoid after anaphylaxis or a severe rash.', basis: `${BNF}, penicillin allergy` },
  { item: 'allergy_cephalosporin', classes: ['cephalosporin'], severity: 'contraindicated', reason: 'Cephalosporin allergy: this is a cephalosporin.', basis: BNF, suggest: 'Consider clindamycin, a macrolide or a quinolone.' },
  { item: 'allergy_cephalosporin', classes: ['penicillin', 'carbapenem'], severity: 'caution', reason: 'Cephalosporin allergy: possible beta-lactam cross-reactivity; ask what the reaction was.', basis: BNF },
  { item: 'allergy_sulfonamide', classes: ['sulfonamide'], severity: 'contraindicated',
    reason: 'Sulphonamide allergy: this is a sulphonamide antibiotic (or SP / sulfadiazine).', basis: BNF, suggest: 'Choose a non-sulphonamide antibiotic; for burns, use a non-sulpha dressing (e.g. honey, povidone-iodine if not allergic).', anyRoute: true },
  { item: 'allergy_sulfonamide', keys: ['dapsone'], severity: 'caution', reason: 'Sulphonamide allergy: dapsone (a sulphone) can cross-react.', basis: BNF },
  { item: 'allergy_sulfonamide', classes: ['sulfonamide_nonantibiotic'], severity: 'caution',
    reason: 'Sulphonamide allergy: a non-antibiotic sulphonamide (furosemide, thiazide, sulfonylurea, celecoxib, acetazolamide). Cross-reactivity is low; watch for rash.', basis: `${BNF}; low cross-reactivity` },
  { item: 'allergy_nsaid', classes: ['nsaid'], severity: 'contraindicated', reason: 'NSAID / aspirin allergy: this is an NSAID.', basis: BNF, suggest: 'Use paracetamol; an opioid if needed.' },
  { item: 'allergy_nsaid', keys: ['aspirin_antiplatelet'], severity: 'contraindicated', reason: 'NSAID / aspirin allergy: this is aspirin.', basis: BNF },
  { item: 'allergy_opioid', classes: ['opioid'], severity: 'contraindicated', reason: 'True opioid allergy recorded.', basis: BNF, suggest: 'Use a non-opioid; if an opioid is essential, a different chemical class (e.g. fentanyl after morphine) with monitoring.' },
  { item: 'allergy_opioid', classes: ['opioid'], when: ['intolerance'], severity: 'caution', reason: 'Opioid intolerance (nausea, itch, drowsiness — not an allergy).', basis: BNF, suggest: 'Give an antiemetic; lowest dose.' },
  { item: 'allergy_macrolide', classes: ['macrolide'], severity: 'contraindicated', reason: 'Macrolide allergy: this is a macrolide.', basis: BNF },
  { item: 'allergy_quinolone', classes: ['quinolone'], severity: 'contraindicated', reason: 'Quinolone allergy: this is a quinolone.', basis: BNF },
  { item: 'allergy_local_anaesthetic', classes: ['local_anaesthetic'], severity: 'contraindicated', reason: 'Local anaesthetic allergy: confirm which (amide or ester) before using another.', basis: BNF, anyRoute: true },
  { item: 'allergy_iodine', classes: ['contrast'], severity: 'contraindicated', reason: 'Iodine / contrast allergy: iodinated contrast.', basis: 'RCR contrast guidance', suggest: 'Discuss with radiology: non-contrast study, or premedication.' },
  { item: 'allergy_iodine', classes: ['iodine'], severity: 'caution', reason: 'Iodine / contrast allergy: povidone-iodine. Contrast allergy does not predict iodine skin reactions, but ask.', basis: BNF, anyRoute: true },

  // ── G6PD deficiency ── (Yes → as below; Not tested → caution: test first)
  { item: 'g6pd', keys: ['primaquine', 'tafenoquine', 'dapsone', 'rasburicase', 'methylene_blue', 'nitrofurantoin', 'chloramphenicol', 'sulfasalazine', 'nalidixic_acid'],
    severity: 'contraindicated', reason: 'G6PD deficiency: this oxidant drug causes haemolysis.', basis: 'BNF; WHO G6PD guidance',
    ifUncertain: 'G6PD not tested: test G6PD before an oxidant drug (haemolysis if deficient).', anyRoute: true },
  { item: 'g6pd', classes: ['sulfonamide'], exceptKeys: ['sulfasalazine'], severity: 'caution', reason: 'G6PD deficiency: sulphonamides (incl. co-trimoxazole, silver sulfadiazine on large burns) can cause haemolysis; check Hb.', basis: BNF, anyRoute: true },
  { item: 'g6pd', classes: ['quinolone'], exceptKeys: ['nalidixic_acid'], severity: 'caution', reason: 'G6PD deficiency: quinolones carry a risk of haemolysis.', basis: BNF },
  { item: 'g6pd', keys: ['aspirin_antiplatelet'], severity: 'caution', reason: 'G6PD deficiency: aspirin above low dose (75–150 mg) can cause haemolysis.', basis: BNF },

  // ── Peptic ulcer / previous GI bleed ──
  { item: 'peptic_ulcer', classes: ['nsaid'], exceptKeys: ['celecoxib', 'etoricoxib'], severity: 'contraindicated', reason: 'Peptic ulcer / GI bleed: NSAIDs cause ulceration and bleeding.', basis: BNF, suggest: PPI_SUGGEST },
  { item: 'peptic_ulcer', keys: ['aspirin_antiplatelet'], severity: 'contraindicated', reason: 'Peptic ulcer / GI bleed: aspirin causes ulceration and bleeding.', basis: BNF, suggest: 'If aspirin is essential (e.g. a stent), add a PPI.' },
  { item: 'peptic_ulcer', keys: ['celecoxib', 'etoricoxib'], severity: 'caution', reason: 'Peptic ulcer / GI bleed: COX-2 inhibitors carry a lower but real GI risk.', basis: BNF, suggest: 'Add a PPI (omeprazole 20 mg daily).' },
  { item: 'peptic_ulcer', classes: ['corticosteroid'], severity: 'caution', reason: 'Peptic ulcer / GI bleed: systemic steroids add GI risk.', basis: BNF, suggest: 'Consider a PPI while on the steroid.' },
  { item: 'peptic_ulcer', classes: ['anticoagulant', 'antiplatelet'], exceptKeys: ['aspirin_antiplatelet'], severity: 'caution', reason: 'Peptic ulcer / GI bleed: anticoagulants and antiplatelets increase bleeding.', basis: BNF, suggest: 'Add a PPI; watch for melaena.' },
  { item: 'peptic_ulcer', classes: ['bisphosphonate'], severity: 'caution', reason: 'Peptic ulcer: oral bisphosphonates irritate the upper GI tract.', basis: BNF },
  { item: 'peptic_ulcer', classes: ['iron', 'k_supplement'], route: /oral|^$/i, severity: 'caution', reason: 'Peptic ulcer: iron and potassium tablets irritate the stomach.', basis: BNF, suggest: 'Take with food; consider a liquid form.' },

  // ── Asthma ──
  { item: 'asthma', classes: ['nonselective_bb'], severity: 'contraindicated', reason: 'Asthma: non-selective beta-blockers cause bronchospasm.', basis: BNF, suggest: 'A cardioselective beta-blocker (bisoprolol) only with specialist advice.' },
  { item: 'asthma', classes: ['beta_blocker'], exceptKeys: ['propranolol', 'carvedilol', 'labetalol', 'sotalol', 'timolol'], severity: 'caution', reason: 'Asthma: even cardioselective beta-blockers can cause bronchospasm.', basis: BNF },
  { item: 'asthma', classes: ['nsaid'], severity: 'caution', reason: 'Asthma: NSAIDs can trigger bronchospasm (ask if they have before).', basis: BNF },
  { item: 'asthma', keys: ['aspirin_antiplatelet'], severity: 'caution', reason: 'Asthma: aspirin can trigger bronchospasm in aspirin-sensitive asthma.', basis: BNF },

  // ── Kidney impairment ── (the MDT renal rules, as cautions: no eGFR is known from a Yes)
  ...renalRules(),
  { item: 'renal', keys: ['pethidine'], severity: 'caution', reason: 'Kidney impairment: pethidine metabolites accumulate (seizures); prefer morphine at a lower dose.', basis: BNF },

  // ── Liver disease ── (the MDT hepatic rules, plus TB drugs and ketoconazole)
  ...hepaticRules(),
  { item: 'liver', classes: ['antitubercular'], severity: 'caution', reason: 'Liver disease: isoniazid and rifampicin are hepatotoxic; check liver tests.', basis: BNF },
  { item: 'liver', keys: ['ketoconazole'], severity: 'contraindicated', reason: 'Liver disease: oral ketoconazole is hepatotoxic.', basis: 'BNF; MHRA' },

  // ── Pregnancy ── (Possible → caution: do a pregnancy test)
  { item: 'pregnancy', classes: ['vka', 'acei', 'arb', 'statin', 'methotrexate', 'retinoid', 'tetracycline', 'prostaglandin'], keys: ['sodium_valproate'], severity: 'contraindicated',
    reason: 'Pregnancy: teratogenic or harmful to the fetus.', basis: `${BNF}, Pregnancy`, ifUncertain: 'Pregnancy possible: do a pregnancy test before this drug (harmful in pregnancy).' },
  { item: 'pregnancy', classes: ['nsaid'], severity: 'caution', reason: 'Pregnancy: avoid NSAIDs, especially from 20 weeks; contraindicated in the third trimester.', basis: `${BNF}, Pregnancy`, suggest: 'Paracetamol.', ifUncertain: 'Pregnancy possible: NSAIDs are avoided in pregnancy.' },
  { item: 'pregnancy', classes: ['quinolone'], severity: 'caution', reason: 'Pregnancy: quinolones are avoided (joint toxicity in animals); use only if no alternative.', basis: `${BNF}, Pregnancy` },
  { item: 'pregnancy', keys: ['metronidazole'], severity: 'caution', reason: 'Pregnancy: avoid high-dose metronidazole regimens, especially in the first trimester.', basis: `${BNF}, Pregnancy` },
  { item: 'pregnancy', keys: ['cotrimoxazole'], severity: 'caution', reason: 'Pregnancy: co-trimoxazole is a folate antagonist (first trimester) and risks neonatal jaundice (third trimester).', basis: `${BNF}, Pregnancy` },
  { item: 'pregnancy', classes: ['aminoglycoside'], severity: 'caution', reason: 'Pregnancy: aminoglycosides can damage the fetal ear (VIII nerve).', basis: `${BNF}, Pregnancy` },

  // ── Breastfeeding ──
  { item: 'breastfeeding', classes: ['methotrexate', 'retinoid', 'amiodarone'], severity: 'contraindicated', reason: 'Breastfeeding: present in milk and harmful to the infant.', basis: `${BNF}, Breast feeding` },
  { item: 'breastfeeding', keys: ['codeine', 'tramadol', 'dihydrocodeine'], severity: 'caution', reason: 'Breastfeeding: codeine / tramadol can sedate the infant (ultra-rapid metabolisers).', basis: `${BNF}, Breast feeding`, suggest: 'Paracetamol, ibuprofen, or short-course morphine.' },
  { item: 'breastfeeding', classes: ['quinolone', 'tetracycline'], severity: 'caution', reason: 'Breastfeeding: avoid if an alternative exists.', basis: `${BNF}, Breast feeding` },
  { item: 'breastfeeding', keys: ['cotrimoxazole'], severity: 'caution', reason: 'Breastfeeding: small risk of kernicterus in a jaundiced or G6PD-deficient infant.', basis: `${BNF}, Breast feeding` },
  { item: 'breastfeeding', keys: ['metronidazole'], severity: 'caution', reason: 'Breastfeeding: a large single dose makes milk bitter; avoid high-dose regimens.', basis: `${BNF}, Breast feeding` },

  // ── Sickle cell disease ──
  { item: 'sickle_cell', classes: ['loop', 'thiazide'], severity: 'caution', reason: 'Sickle cell disease: diuretics can dehydrate and precipitate a crisis.', basis: 'BSH sickle cell guidance' },
  { item: 'sickle_cell', keys: ['pethidine'], severity: 'caution', reason: 'Sickle cell disease: pethidine is not recommended (norpethidine seizures).', basis: 'NICE CG143', suggest: 'Morphine for crisis pain.' },
  { item: 'sickle_cell', classes: ['corticosteroid'], severity: 'caution', reason: 'Sickle cell disease: steroids are linked to rebound crises; use only with a clear indication.', basis: 'BSH sickle cell guidance' },

  // ── Bleeding disorder / anticoagulated ──
  { item: 'bleeding', classes: ['nsaid'], severity: 'caution', reason: 'Bleeding risk: NSAIDs impair platelets and cause GI bleeding.', basis: BNF, suggest: 'Paracetamol.' },
  { item: 'bleeding', classes: ['antiplatelet', 'anticoagulant'], severity: 'caution', reason: 'Bleeding risk: another anticoagulant / antiplatelet adds to it; confirm it is intended.', basis: BNF },
  { item: 'bleeding', route: /intramuscular|^im$/i, severity: 'caution', reason: 'Bleeding risk: intramuscular injection can cause a haematoma; give orally, IV or SC if possible.', basis: BNF, anyRoute: true },

  // ── Heart ──
  { item: 'heart_failure', classes: ['rate_ccb', 'glitazone'], severity: 'contraindicated', reason: 'Heart failure: verapamil / diltiazem / pioglitazone worsen heart failure.', basis: BNF },
  { item: 'heart_failure', classes: ['nsaid'], severity: 'caution', reason: 'Heart failure: NSAIDs cause fluid retention and worsen failure (avoid in severe failure).', basis: BNF, suggest: 'Paracetamol.' },
  { item: 'ihd', keys: ['diclofenac'], classes: ['cox2'], severity: 'contraindicated', reason: 'Ischaemic heart disease: diclofenac and COX-2 inhibitors increase heart attack risk.', basis: 'BNF; MHRA 2013' },
  { item: 'ihd', classes: ['nsaid'], exceptKeys: ['diclofenac', 'celecoxib', 'etoricoxib'], severity: 'caution', reason: 'Ischaemic heart disease: NSAIDs carry cardiovascular risk; naproxen or low-dose ibuprofen is lowest.', basis: BNF },
  { item: 'hypertension', keys: ['etoricoxib'], severity: 'contraindicated', reason: 'Uncontrolled hypertension: etoricoxib is contraindicated.', basis: BNF },
  { item: 'hypertension', classes: ['nsaid'], exceptKeys: ['etoricoxib'], severity: 'caution', reason: 'Uncontrolled hypertension: NSAIDs raise blood pressure.', basis: BNF },
  { item: 'hypertension', classes: ['corticosteroid'], severity: 'caution', reason: 'Uncontrolled hypertension: systemic steroids raise blood pressure.', basis: BNF },

  // ── Diabetes ──
  { item: 'diabetes', classes: ['corticosteroid'], severity: 'caution', reason: 'Diabetes: systemic steroids raise blood glucose; check it at least twice daily.', basis: BNF },
  { item: 'diabetes', classes: ['quinolone'], severity: 'caution', reason: 'Diabetes: quinolones cause hypo- and hyperglycaemia.', basis: 'BNF; MHRA' },

  // ── Neurological ──
  { item: 'epilepsy', keys: ['tramadol', 'pethidine', 'imipenem', 'mefloquine'], classes: ['quinolone', 'antimalarial_4ami'], severity: 'caution', reason: 'Epilepsy: lowers the seizure threshold.', basis: BNF },
  { item: 'myasthenia', classes: ['aminoglycoside'], severity: 'contraindicated', reason: 'Myasthenia gravis: aminoglycosides block the neuromuscular junction.', basis: BNF },
  { item: 'myasthenia', classes: ['quinolone', 'macrolide', 'magnesium'], severity: 'caution', reason: 'Myasthenia gravis: can worsen weakness (crisis).', basis: 'BNF; MHRA' },
  { item: 'long_qt', classes: ['qt'], severity: 'caution', reason: 'Long QT: this drug prolongs the QT interval; do an ECG and correct K+ / Mg2+.', basis: 'BNF; CredibleMeds' },
  { item: 'porphyria', classes: ['porphyrinogenic', 'sulfonamide'], severity: 'caution', reason: 'Acute porphyria: may precipitate an attack; check the porphyria drug database.', basis: 'Welsh Medicines Advice Service porphyria database' },
  { item: 'glaucoma', classes: ['anticholinergic', 'tca'], severity: 'caution', reason: 'Angle-closure glaucoma: anticholinergic effects can precipitate acute glaucoma.', basis: BNF },
];

function renalRules(): DrugSafetyRule[] {
  const seen = new Set<string>();
  const out: DrugSafetyRule[] = [];
  for (const r of RENAL_RULES) {
    const k = JSON.stringify(r.match);
    if (seen.has(k)) continue;
    seen.add(k);
    if (r.match.keys?.includes('pethidine')) continue;
    out.push({ item: 'renal', classes: r.match.classes as SafetyClass[] | undefined, keys: r.match.keys, severity: 'caution',
      reason: `Kidney impairment: ${r.message} Check the eGFR and adjust.`, basis: `${BNF}, renal impairment` });
  }
  return out;
}

function hepaticRules(): DrugSafetyRule[] {
  return HEPATIC_RULES.map(r => ({
    item: 'liver' as const, classes: r.match.classes as SafetyClass[] | undefined, keys: r.match.keys,
    severity: (r.severity === 'major' || r.severity === 'contraindicated' ? 'contraindicated' : 'caution') as ScreenSeverity,
    reason: `Liver disease: ${r.message}`, basis: `${BNF}, hepatic impairment`,
  }));
}

// ── Screening ──────────────────────────────────────────────────────────────

export interface ScreenMed { key: string; name: string; route?: string }

export interface Finding {
  itemId: SafetyItemId;
  severity: ScreenSeverity;
  reason: string;
  basis: string;
  suggest?: string;
  /** The answer came from the patient record and has not been confirmed. */
  fromRecord?: boolean;
  /** An uncertain answer (Not tested / Possible) turned the rule into this caution. */
  uncertain?: boolean;
}

export type MedStatus = 'clear' | 'caution' | 'contraindicated' | 'unscreened';

export interface MedScreen { key: string; name: string; drugKey: string; label: string; status: MedStatus; findings: Finding[] }

export interface ScreenResult { meds: MedScreen[]; profileComplete: boolean }

type EffectiveAnswer = { answer: SafetyAnswer; detail?: string; fromRecord?: boolean };

/** The saved answers, and for unanswered items the patient record's pre-fill (marked fromRecord). */
export function effectiveAnswers(profile: PrescribingSafetyProfile | null | undefined, patient: Partial<Patient> | null | undefined, f: PatientFacts): Partial<Record<SafetyItemId, EffectiveAnswer>> {
  const out: Partial<Record<SafetyItemId, EffectiveAnswer>> = {};
  const asked = new Set(applicableItems(f).map(i => i.id));
  const pre = prefillFromRecord(patient, f);
  for (const id of asked) {
    const a = profile?.answers?.[id];
    if (a) out[id] = { answer: a.answer, detail: a.detail };
    else if (pre[id]) out[id] = { answer: pre[id]!.answer, detail: pre[id]!.detail, fromRecord: true };
  }
  return out;
}

const ruleMatches = (r: DrugSafetyRule, d: ResolvedSafetyDrug, route?: string) => {
  if (r.exceptKeys?.includes(d.key)) return false;
  if (r.route && !r.route.test((route || '').trim())) return false;
  const named = !!(r.classes?.length || r.keys?.length);
  if (!named) return !!r.route; // a route-only rule (IM injections)
  return !!(r.classes?.some(c => d.classes.includes(c)) || r.keys?.includes(d.key));
};

/** "Other allergy: penicillin, ciprotab" → the classes and drugs it rules out, through the MDT allergy words. */
function otherAllergyFindings(detail: string, d: ResolvedSafetyDrug, fromRecord?: boolean): Finding[] {
  const text = detail.toLowerCase();
  const out: Finding[] = [];
  for (const part of text.split(/[,;/]| and /).map(s => s.trim()).filter(Boolean)) {
    const named = resolveSafetyDrug(part);
    if (named.known && named.key === d.key) {
      out.push({ itemId: 'allergy_other', severity: 'contraindicated', reason: `Allergy recorded to ${part}: this is the same drug.`, basis: 'Patient allergy', ...(fromRecord ? { fromRecord } : {}) });
      return out;
    }
  }
  for (const rule of ALLERGY_CLASS_RULES) {
    if (!rule.match.test(text)) continue;
    if (rule.avoid.some(c => d.classes.includes(c)) || rule.avoidKeys?.includes(d.key)) {
      out.push({ itemId: 'allergy_other', severity: 'contraindicated', reason: `Allergy recorded (${detail}): this is a ${rule.label}.`, basis: 'Patient allergy', ...(fromRecord ? { fromRecord } : {}) });
      return out;
    }
    if (rule.crossReact?.some(c => d.classes.includes(c))) {
      out.push({ itemId: 'allergy_other', severity: 'caution', reason: `Allergy recorded (${detail}): possible cross-reactivity (${rule.label}).`, basis: 'Patient allergy', ...(fromRecord ? { fromRecord } : {}) });
    }
  }
  return out;
}

/** One medicine against the answers. */
export function screenOne(med: ScreenMed, answers: Partial<Record<SafetyItemId, EffectiveAnswer>>): MedScreen {
  const d = resolveSafetyDrug(med.name);
  const findings: Finding[] = [];
  const systemic = isSystemicRoute(med.route);
  const seen = new Set<string>();
  for (const r of DRUG_SAFETY_RULES) {
    const a = answers[r.item];
    if (!a) continue;
    const item = ITEM_BY_ID[r.item];
    const anyRoute = r.anyRoute ?? item.group === 'allergy';
    if (!anyRoute && !systemic) continue;
    if (!ruleMatches(r, d, med.route)) continue;
    const fires = (r.when ?? ['yes']).includes(a.answer);
    const uncertain = !fires && r.ifUncertain && (a.answer === 'not_tested' || a.answer === 'possible' || (a.answer === 'unknown' && r.item === 'g6pd'));
    if (!fires && !uncertain) continue;
    const f: Finding = fires
      ? { itemId: r.item, severity: r.severity, reason: r.reason, basis: r.basis, ...(r.suggest ? { suggest: r.suggest } : {}) }
      : { itemId: r.item, severity: 'caution', reason: r.ifUncertain!, basis: r.basis, uncertain: true };
    if (a.fromRecord) f.fromRecord = true;
    // One finding per item and severity (the first, most specific rule wins).
    const k = `${f.itemId}:${f.severity}`;
    if (seen.has(k) || (f.severity === 'caution' && seen.has(`${f.itemId}:contraindicated`))) continue;
    seen.add(k);
    findings.push(f);
  }
  const other = answers.allergy_other;
  if (other?.answer === 'yes' && other.detail && d.known) {
    for (const f of otherAllergyFindings(other.detail, d, other.fromRecord)) {
      if (!findings.some(g => g.itemId !== 'allergy_other' && g.severity === 'contraindicated' && ITEM_BY_ID[g.itemId].group === 'allergy')) findings.push(f);
    }
  }
  findings.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'contraindicated' ? -1 : 1));
  const status: MedStatus = findings.some(f => f.severity === 'contraindicated') ? 'contraindicated'
    : findings.length ? 'caution' : d.known ? 'clear' : 'unscreened';
  return { key: med.key, name: med.name, drugKey: d.key, label: d.known ? d.label : med.name, status, findings };
}

/**
 * Every medicine against the patient's check. `profileComplete` says whether
 * every applicable item is answered on the saved profile (the gate).
 */
export function screenMedications(
  profile: PrescribingSafetyProfile | null | undefined,
  meds: ScreenMed[],
  patient: Partial<Patient> | null | undefined,
  now = new Date(),
): ScreenResult {
  const f = patientFacts(patient as Patient | undefined, now);
  const answers = effectiveAnswers(profile, patient, f);
  const named = meds.filter(m => (m.name || '').trim());
  const results = named.map(m => screenOne(m, answers));
  // PUD + NSAID: say whether a PPI is already on this list.
  const hasPpi = named.some(m => resolveSafetyDrug(m.name).classes.includes('ppi'));
  if (hasPpi) for (const r of results) for (const fd of r.findings) if (fd.itemId === 'peptic_ulcer' && fd.suggest) fd.suggest = `${fd.suggest} (A PPI is on this prescription.)`;
  return { meds: results, profileComplete: profileComplete(profile, f) };
}

// ── As safety flags (the prescribe form and the override records) ─────────

export const SCREEN_FLAG_PREFIX = 'rxsafety';
export const screenFlagId = (lineId: string, itemId: SafetyItemId, severity: ScreenSeverity) => `${SCREEN_FLAG_PREFIX}:${itemId}:${severity}:${lineId}`;

/** The findings as SafetyFlags on line ids `lineIdOf(med.key)`. Contraindicated → 'contraindicated' (a typed reason); caution → 'caution' (a tick). */
export function screenFlags(result: ScreenResult, lineIdOf: (key: string) => string = k => k): SafetyFlag[] {
  return result.meds.flatMap(m => m.findings.map((f): SafetyFlag => ({
    id: screenFlagId(lineIdOf(m.key), f.itemId, f.severity),
    kind: 'prescribing_safety',
    severity: f.severity,
    message: `${m.label}: ${f.reason}${f.fromRecord ? ' (from the patient record — confirm)' : ''}`,
    ...(f.suggest ? { action: f.suggest } : {}),
    lineIds: [lineIdOf(m.key)],
  })));
}

export const isScreenFlag = (f: SafetyFlag) => f.kind === 'prescribing_safety';

/**
 * The prescribe form's own flags plus the screen's, without asking twice for
 * one allergy: a screen allergy finding is dropped when the MDT checks already
 * flag an allergy / reaction on the same line (from the allergy list).
 */
export function mergeScreenFlags(existing: SafetyFlag[], screen: SafetyFlag[]): SafetyFlag[] {
  const allergyLines = new Set(existing.filter(f => f.kind === 'allergy' || f.kind === 'adverse_reaction').flatMap(f => f.lineIds));
  const kept = screen.filter(f => {
    const item = ITEM_BY_ID[f.id.split(':')[1] as SafetyItemId];
    return !(item?.group === 'allergy' && f.lineIds.some(l => allergyLines.has(l)));
  });
  return [...kept, ...existing];
}
