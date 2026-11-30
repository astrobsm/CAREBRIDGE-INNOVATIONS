/**
 * ─────────────────────────────────────────────────────────────────────────
 *  CLINICAL TABLES FOR THE PRE-DOSE REACTION SCREEN — FOR THE OWNER'S SIGN-OFF
 * ─────────────────────────────────────────────────────────────────────────
 * Everything clinical that the reaction screen (reactionScreen.ts) reads is in
 * this one file, so it can be reviewed and signed off in one place:
 *
 *   1. UNIVERSAL_SCREEN       the short red-flag list asked before every dose
 *   2. ANAPHYLAXIS / SERIOUS  the words that make a positive answer an
 *                             anaphylaxis, or a serious reaction
 *   3. ANAPHYLAXIS_EMERGENCY  the emergency box (Resuscitation Council UK 2021)
 *   4. ALTERNATIVES           suggested alternatives by drug class and reaction
 *   5. REMEDIES               treatment for the reaction already present
 *
 * Doses are ADULT doses. For a child (under 16) the app shows "child dose by
 * weight — check the BNFc" instead. Every alternative and remedy is shown as
 * "Suggestion — the prescriber decides"; nothing here is given automatically.
 * Alternatives are also passed through the MDT safety checks (allergies,
 * interactions, kidney / liver, children's doses) before they are shown.
 *
 * Sources: BNF (2026) monographs; NICE CKS drug allergy (2022: a non-severe,
 * non-blistering rash with a penicillin does not exclude a cephalosporin);
 * Resuscitation Council UK, Emergency treatment of anaphylaxis (2021).
 * Plain wording, British English.
 */
import type { MedicationRoute } from '../../types';
import type { DrugClass } from '../mdt/drugLexicon';

// ── 1. Asked before every dose, besides the medicine's own side effects ────

export const UNIVERSAL_SCREEN: string[] = [
  'Rash or hives',
  'Itching',
  'Swelling of the face, lips or tongue',
  'Difficulty breathing or wheeze',
  'Dizziness or feeling faint',
  'Nausea or vomiting',
  'Diarrhoea',
];

/**
 * Side effects in the drug database that a patient cannot report at the
 * bedside — blood-test or monitoring findings, and diagnosis names whose
 * symptoms the universal list already asks about (anaphylaxis → swelling /
 * breathing; C. difficile colitis → diarrhoea). Left out of the questions;
 * they belong to the doctor's monitoring, not the nurse's screen.
 */
export const NOT_PATIENT_REPORTABLE: RegExp =
  /a?emia\b|penia\b|philia\b|cytosis\b|\b(raised|elevated|increased|decreased|reduced|abnormal|deranged)\b|\b(LFTs?|liver enzymes?|transaminase|bilirubin|creatinine|urea|potassium|sodium|INR|QT|ECG|platelets?|neutrophils?|eosinophils?|white cell|blood count|levels?)\b|hyper(kalaemia|natraemia|uricaemia|lipid)|hypo(kalaemia|natraemia|magnesaemia|calcaemia)|nephrotox|ototox|hepatotox|myelosuppression|bone marrow|sludge|gallstones?|anaphyla|colitis|syndrome|\bSJS\b|\bTEN\b|DRESS|interstitial|pancreatitis|hepatitis|nephritis|crystalluria|teratogen|resistance|superinfection/i;

// ── 2. Classifying what the patient reports ────────────────────────────────

/** Any of these alone is anaphylaxis until proven otherwise (airway / breathing). */
export const ANAPHYLAXIS_SIGNS: RegExp[] = [
  /swelling of (the )?(face|lips?|tongue|throat)|(face|facial|lip|tongue|throat|laryngeal)[\w\s,]*swell|angio-?o?edema/i,
  /difficult(y)? breathing|breathless|shortness of breath|wheez|stridor|bronchospasm|throat tight/i,
];
/** Collapse / low blood pressure: anaphylaxis WITH any allergic sign below. */
export const CIRCULATORY_SIGNS: RegExp[] = [/collaps|hypotens|low blood pressure|unrespons|loss of consciousness|shock/i];
export const ALLERGIC_SIGNS: RegExp[] = [/rash|hives|urticari|itch|prurit|swell|flush|angio/i];

/** A serious reaction (red flag): stop is recommended. */
export const SERIOUS_SIGNS: Array<{ re: RegExp; label: string }> = [
  { re: /collaps|hypotens|low blood pressure|faint(ed|ing)? and|shock/i, label: 'collapse or low blood pressure' },
  { re: /blister|peel|widespread rash|mucos|mouth ulcer|sore (mouth|eyes)|stevens|toxic epiderm|target lesion/i, label: 'blistering or widespread rash, or mouth / eye involvement' },
  { re: /respiratory depression|slow breathing|over-?sedat|unrousable|hard to wake|pinpoint/i, label: 'over-sedation or slow breathing' },
  { re: /seizure|fit(s|ting)?\b|convuls/i, label: 'seizure' },
  { re: /chest pain|palpitation|irregular heart|arrhythm/i, label: 'chest pain or palpitations' },
  { re: /bleed|haemorrhag|hemorrhag|black stool|melaena|vomiting blood|haematuria|blood in (the )?urine/i, label: 'significant bleeding' },
  { re: /jaundice|yellow(ing)? (of )?(the )?(skin|eyes)/i, label: 'jaundice' },
  { re: /tendon|achilles/i, label: 'tendon pain' },
];
/** Diarrhoea on an antibiotic counts as serious only when it is severe or bloody (C. difficile). */
export const SEVERE_DIARRHOEA = /severe diarrh|bloody diarrh|profuse|c\.? ?diff|colitis/i;

export const ANTIBIOTIC_CLASSES: DrugClass[] = [
  'penicillin', 'cephalosporin', 'carbapenem', 'macrolide', 'quinolone', 'nitroimidazole', 'tetracycline', 'lincosamide',
  'aminoglycoside', 'glycopeptide', 'sulfonamide',
];

// ── 3. Anaphylaxis: Resuscitation Council UK 2021 ──────────────────────────

/** IM adrenaline 1 mg/mL (1:1000), anterolateral thigh. Ages are whole years: 12 years counts as 6–12. */
export const ADRENALINE_IM: Array<{ who: string; fromYears?: number; belowYears?: number; dose: string }> = [
  { who: 'Adult and child over 12 years', fromYears: 13, dose: '500 micrograms IM (0.5 mL of 1 mg/mL)' },
  { who: 'Child 6–12 years', fromYears: 6, belowYears: 13, dose: '300 micrograms IM (0.3 mL of 1 mg/mL)' },
  { who: 'Child under 6 years', belowYears: 6, dose: '150 micrograms IM (0.15 mL of 1 mg/mL); under 6 months 100–150 micrograms' },
];

export const ANAPHYLAXIS_EMERGENCY: string[] = [
  'Call for help now and stop the medicine. Do not give this dose.',
  'Give IM adrenaline (1 mg/mL, 1:1000) into the anterolateral thigh — dose by age below. Repeat after 5 minutes if there is no improvement.',
  'Airway; high-flow oxygen; lie the patient flat with the legs raised (let them sit up if breathing is difficult).',
  'IV fluid bolus: adult 500–1000 mL crystalloid; child 10 mL/kg crystalloid.',
  'Monitor pulse, blood pressure, SpO2 and ECG. No improvement after 2 doses of IM adrenaline: refractory anaphylaxis — senior / critical care help (adrenaline infusion).',
  'Antihistamines and steroids are NOT first-line: consider an oral antihistamine for skin symptoms only after the patient is stable.',
];

// ── 4. Alternatives ────────────────────────────────────────────────────────

export type ReactionClass = 'none' | 'mild' | 'serious' | 'anaphylaxis';

export interface SuggestedDrug {
  drug: string;
  dosage: string;
  route: MedicationRoute;
  frequency: string;
  /** Why this one, in a line. */
  note: string;
}

export interface AlternativeRule {
  id: string;
  /** The reacting medicine is in one of these classes, or has one of these lexicon keys. */
  classes?: DrugClass[];
  keys?: string[];
  /** Applies to these reaction classes. */
  when: ReactionClass[];
  /** Only when a reported effect matches. */
  effect?: RegExp;
  /** Classes (and cross-reactive classes) an alternative must not be in. */
  avoid: DrugClass[];
  suggestions: SuggestedDrug[];
  /** No automatic alternative: say this instead. */
  noAuto?: string;
}

const cefuroxime: SuggestedDrug = { drug: 'Cefuroxime', dosage: '500mg', route: 'oral', frequency: '12 hourly', note: 'Non-severe, non-blistering rash with a penicillin: a cephalosporin is acceptable (NICE).' };
const clarithromycin: SuggestedDrug = { drug: 'Clarithromycin', dosage: '500mg', route: 'oral', frequency: '12 hourly', note: 'A macrolide: no beta-lactam cross-reaction. Check the QT and interactions.' };
const clindamycin: SuggestedDrug = { drug: 'Clindamycin', dosage: '300mg', route: 'oral', frequency: '6 hourly', note: 'Skin and soft-tissue cover without a beta-lactam. Stop if diarrhoea develops.' };
const paracetamol: SuggestedDrug = { drug: 'Paracetamol', dosage: '1g', route: 'oral', frequency: '6 hourly', note: 'Maximum 4 g a day (lower if under 50 kg or liver disease).' };
const ondansetron: SuggestedDrug = { drug: 'Ondansetron', dosage: '4mg', route: 'oral', frequency: '8 hourly', note: 'No dystonia; check the QT.' };

export const ALTERNATIVES: AlternativeRule[] = [
  // Penicillins
  { id: 'penicillin_mild', classes: ['penicillin'], when: ['mild'], avoid: ['penicillin'], suggestions: [cefuroxime, clarithromycin, clindamycin] },
  { id: 'penicillin_severe', classes: ['penicillin'], when: ['serious', 'anaphylaxis'], avoid: ['penicillin', 'cephalosporin', 'carbapenem'],
    suggestions: [clindamycin, clarithromycin], noAuto: 'Severe penicillin reaction: avoid all beta-lactams; choose by the indication with senior review.' },
  // Cephalosporins
  { id: 'cephalosporin', classes: ['cephalosporin'], when: ['mild', 'serious', 'anaphylaxis'], avoid: ['cephalosporin', 'penicillin', 'carbapenem'], suggestions: [clarithromycin, clindamycin] },
  // NSAIDs
  { id: 'nsaid', classes: ['nsaid'], when: ['mild', 'serious', 'anaphylaxis'], avoid: ['nsaid'], suggestions: [paracetamol] },
  // Opioids
  { id: 'opioid_sedation', classes: ['opioid'], when: ['mild', 'serious', 'anaphylaxis'], effect: /respiratory depression|slow breathing|over-?sedat|unrousable|hard to wake|pinpoint/i,
    avoid: ['opioid'], suggestions: [], noAuto: 'Over-sedation or slow breathing on an opioid: stop it, give naloxone, and decide any further opioid with senior review.' },
  { id: 'tramadol_nausea', keys: ['tramadol'], when: ['mild'], effect: /nause|vomit/i, avoid: [],
    suggestions: [{ drug: 'Morphine', dosage: '5mg', route: 'oral', frequency: '4 hourly when needed', note: 'Switch opioid for nausea; give with an antiemetic.' },
      { drug: 'Co-codamol 30/500', dosage: '2 tablets', route: 'oral', frequency: '6 hourly', note: 'Codeine with paracetamol; do not add other paracetamol.' }] },
  { id: 'morphine_nausea', keys: ['morphine'], when: ['mild'], effect: /nause|vomit/i, avoid: [],
    suggestions: [{ drug: 'Tramadol', dosage: '50mg', route: 'oral', frequency: '6 hourly', note: 'Switch opioid for nausea; avoid with SSRIs or a seizure history.' },
      { drug: 'Co-codamol 30/500', dosage: '2 tablets', route: 'oral', frequency: '6 hourly', note: 'Codeine with paracetamol; do not add other paracetamol.' }] },
  { id: 'opioid_other', classes: ['opioid'], when: ['mild', 'serious', 'anaphylaxis'], avoid: [], suggestions: [paracetamol] },
  // Metronidazole
  { id: 'metronidazole', classes: ['nitroimidazole'], when: ['mild', 'serious', 'anaphylaxis'], avoid: ['nitroimidazole'],
    suggestions: [{ ...clindamycin, note: 'Anaerobic cover without a nitroimidazole.' },
      { drug: 'Co-amoxiclav', dosage: '625mg', route: 'oral', frequency: '8 hourly', note: 'Includes anaerobic cover; not with a penicillin allergy.' }] },
  // Fluoroquinolones
  { id: 'quinolone', classes: ['quinolone'], when: ['mild', 'serious', 'anaphylaxis'], avoid: ['quinolone'],
    suggestions: [{ drug: 'Co-amoxiclav', dosage: '625mg', route: 'oral', frequency: '8 hourly', note: 'By the indication and culture; not with a penicillin allergy.' },
      { drug: 'Ceftriaxone', dosage: '1g', route: 'intravenous', frequency: 'once daily', note: 'By the indication and culture; not with a severe beta-lactam allergy.' }],
    noAuto: 'Choose the replacement by the indication and the culture result.' },
  // ACE inhibitors
  { id: 'acei_cough', classes: ['acei'], when: ['mild'], effect: /cough/i, avoid: ['acei'],
    suggestions: [{ drug: 'Losartan', dosage: '50mg', route: 'oral', frequency: 'once daily', note: 'An ARB does not cause the ACE-inhibitor cough. Check potassium and creatinine.' }] },
  { id: 'acei_swelling', classes: ['acei'], when: ['serious', 'anaphylaxis'], avoid: ['acei', 'arb'], suggestions: [],
    noAuto: 'Angioedema on an ACE inhibitor: an ARB can also cause it — choose with senior review.' },
  // Antiemetics
  { id: 'metoclopramide', keys: ['metoclopramide'], when: ['mild', 'serious', 'anaphylaxis'], avoid: [], suggestions: [ondansetron] },
  // Heparins
  { id: 'heparin', keys: ['heparin', 'enoxaparin', 'dalteparin', 'tinzaparin'], classes: ['lmwh'], when: ['mild', 'serious', 'anaphylaxis'], avoid: [], suggestions: [],
    noAuto: 'Bleeding or a falling platelet count (HIT) on a heparin: senior review; no automatic alternative.' },
];

export const NO_ALTERNATIVE = 'No automatic alternative — choose with senior review.';

// ── 5. Remedies for the reaction already present ──────────────────────────

export interface Remedy {
  id: string;
  /** A reported effect that this treats. */
  effect: RegExp;
  /** Only for the reacting medicine in these classes (e.g. diarrhoea on an antibiotic). */
  onClasses?: DrugClass[];
  /** Only when the reaction is (not) in these classes. */
  when?: ReactionClass[];
  title: string;
  /** Adult advice in words. */
  text: string;
  /** A medicine the doctor can prescribe from the sheet (adult dose). */
  drug?: SuggestedDrug;
}

export const REMEDIES: Remedy[] = [
  { id: 'anaphylaxis', effect: /.*/, when: ['anaphylaxis'], title: 'Anaphylaxis', text: 'Follow the emergency box: IM adrenaline first.' },
  { id: 'nausea', effect: /nause|vomit/i, title: 'Nausea or vomiting',
    text: 'Ondansetron 4 mg oral or IV 8 hourly when needed; or metoclopramide 10 mg 8 hourly if no contraindication (not with bowel obstruction or Parkinson\'s disease; not in under 20s).',
    drug: { drug: 'Ondansetron', dosage: '4mg', route: 'oral', frequency: '8 hourly when needed', note: 'For nausea or vomiting.' } },
  { id: 'itch', effect: /itch|prurit|urticari|hives|rash/i, when: ['mild'], title: 'Itching, hives or a mild rash',
    text: 'Cetirizine 10 mg oral once daily (non-sedating), or chlorphenamine 4 mg oral 4–6 hourly (maximum 24 mg a day).',
    drug: { drug: 'Cetirizine', dosage: '10mg', route: 'oral', frequency: 'once daily', note: 'For itching or hives.' } },
  { id: 'dyspepsia', effect: /dyspeps|indigestion|heartburn|epigastr|stomach (upset|pain)|abdominal pain/i, title: 'Indigestion or epigastric pain',
    text: 'Omeprazole 20 mg oral once daily.',
    drug: { drug: 'Omeprazole', dosage: '20mg', route: 'oral', frequency: 'once daily', note: 'Stomach protection.' } },
  { id: 'constipation', effect: /constipat/i, title: 'Constipation',
    text: 'Lactulose 15 mL oral twice daily.',
    drug: { drug: 'Lactulose', dosage: '15mL', route: 'oral', frequency: 'twice daily', note: 'For constipation.' } },
  { id: 'diarrhoea_antibiotic', effect: /diarrh/i, onClasses: ANTIBIOTIC_CLASSES, title: 'Diarrhoea on an antibiotic',
    text: 'Send a stool sample for C. difficile toxin; oral or IV fluids; senior review of the antibiotic. Do NOT give loperamide or other antimotility drugs.' },
  { id: 'diarrhoea', effect: /diarrh/i, title: 'Diarrhoea', text: 'Oral fluids or oral rehydration salts; review if it continues or is bloody.' },
  { id: 'opioid_sedation', effect: /respiratory depression|slow breathing|over-?sedat|unrousable|hard to wake|pinpoint/i, title: 'Over-sedation or slow breathing',
    text: 'Stop the opioid. Naloxone 100–200 micrograms IV, repeated every 2–3 minutes to effect (400 micrograms IV or IM if breathing has stopped or there is no IV access). It wears off before most opioids: watch for re-sedation. Oxygen; senior review.',
    drug: { drug: 'Naloxone', dosage: '100–200 micrograms', route: 'intravenous', frequency: 'stat, repeat every 2–3 minutes to effect', note: 'Opioid reversal.' } },
  { id: 'dystonia', effect: /dystoni|extrapyramid|abnormal movement|oculogyr|stiff neck|jaw spasm/i, title: 'Acute dystonia',
    text: 'Procyclidine 5–10 mg IM or IV; stop the cause (metoclopramide, an antipsychotic).',
    drug: { drug: 'Procyclidine', dosage: '5mg', route: 'intramuscular', frequency: 'stat', note: 'For acute dystonia.' } },
  { id: 'hypoglycaemia', effect: /hypoglyc|low (blood )?(sugar|glucose)/i, title: 'Low blood glucose',
    text: '15–20 g fast-acting glucose by mouth; if unable to swallow, 75–80 mL of 20% glucose (or 150–160 mL of 10%) IV over 10–15 minutes (JBDS); or glucagon 1 mg IM. Recheck in 15 minutes.' },
  { id: 'hypotension', effect: /hypotens|low blood pressure|collaps|faint/i, when: ['serious', 'anaphylaxis'], title: 'Low blood pressure',
    text: 'Lie flat with the legs raised; IV fluids; senior review now.' },
  { id: 'bleeding', effect: /bleed|haemorrhag|hemorrhag|black stool|melaena|vomiting blood|haematuria|blood in (the )?urine/i, title: 'Bleeding',
    text: 'Hold the anticoagulant or antiplatelet; urgent senior review; full blood count and clotting.' },
];

/** Under this age the adult dose is not shown. */
export const CHILD_BELOW_YEARS = 16;
export const CHILD_DOSE_TEXT = 'Child dose by weight — check the BNFc.';
