/**
 * The curated safety rules the MDT medication harmonisation checks, chosen for
 * surgical and wound patients: bleeding, kidney injury, QT, serotonin
 * toxicity, respiratory depression, potassium, glucose and the common
 * antibiotic–warfarin interactions. Pure data; reconcile.ts applies it.
 *
 * Sources: BNF interaction monographs and MHRA drug safety updates (the same
 * references as src/data/bnfDrugDatabase.ts, whose 'major' pair interactions
 * are also checked, after these). This is decision support for the approving
 * doctor, not a complete interaction checker: every flag says what to do and
 * the doctor decides.
 */
import type { DrugClass } from './drugLexicon';
import type { FlagSeverity } from './records';

/** A side of a rule: any drug with one of these classes, or one of these keys. */
export interface Matcher { classes?: DrugClass[]; keys?: string[] }

export interface InteractionRule {
  id: string;
  a: Matcher;
  b: Matcher;
  /** A third drug, for three-drug combinations (the "triple whammy"). */
  c?: Matcher;
  severity: FlagSeverity;
  message: string;
  action: string;
  /** Pair rules not reported when this one fires for the same drugs. */
  supersedes?: string[];
}

const WARFARIN_POTENTIATORS = ['metronidazole', 'tinidazole', 'ciprofloxacin', 'levofloxacin', 'ofloxacin', 'moxifloxacin', 'cotrimoxazole', 'fluconazole', 'erythromycin', 'clarithromycin', 'azithromycin', 'amiodarone'];

export const INTERACTION_RULES: InteractionRule[] = [
  // Bleeding
  { id: 'anticoagulant_nsaid', a: { classes: ['anticoagulant'] }, b: { classes: ['nsaid'] }, severity: 'major',
    message: 'Bleeding risk: an anticoagulant with an NSAID.', action: 'Avoid the NSAID (paracetamol, or an opioid if needed). If it is essential, add PPI cover and watch for bleeding.' },
  { id: 'anticoagulant_antiplatelet', a: { classes: ['anticoagulant'] }, b: { classes: ['antiplatelet'] }, severity: 'major',
    message: 'Bleeding risk: an anticoagulant with an antiplatelet.', action: 'Confirm both are intended (and for how long); add PPI cover; watch the wound and drains for bleeding.' },
  { id: 'antiplatelet_nsaid', a: { classes: ['antiplatelet'] }, b: { classes: ['nsaid'] }, severity: 'caution',
    message: 'GI bleeding risk: an antiplatelet with an NSAID (ibuprofen can also blunt aspirin’s effect).', action: 'Prefer paracetamol; if an NSAID is needed, keep it short and add PPI cover.' },
  { id: 'warfarin_antimicrobial', a: { keys: ['warfarin'] }, b: { keys: WARFARIN_POTENTIATORS }, severity: 'major',
    message: 'Warfarin’s effect (INR) rises sharply with this medicine.', action: 'Check the INR within 3–5 days of starting and after stopping; consider a warfarin dose reduction or a different antibiotic.' },
  { id: 'warfarin_inducer', a: { keys: ['warfarin'] }, b: { classes: ['enzyme_inducer'] }, severity: 'caution',
    message: 'Warfarin’s effect (INR) falls with an enzyme inducer.', action: 'Check the INR weekly while the combination starts or stops.' },
  // Kidney
  { id: 'triple_whammy', a: { classes: ['nsaid'] }, b: { classes: ['acei', 'arb'] }, c: { classes: ['loop', 'thiazide', 'k_sparing'] }, severity: 'major',
    message: 'Acute kidney injury risk: NSAID + ACE inhibitor / ARB + diuretic ("triple whammy").', action: 'Avoid the NSAID; if it is essential, check creatinine and potassium within 48–72 hours and keep the patient well hydrated.',
    supersedes: ['nsaid_raas', 'nsaid_diuretic'] },
  { id: 'nsaid_raas', a: { classes: ['nsaid'] }, b: { classes: ['acei', 'arb'] }, severity: 'caution',
    message: 'NSAID with an ACE inhibitor / ARB: kidney function and blood pressure.', action: 'Keep the NSAID short; check creatinine and potassium; avoid in dehydration.' },
  { id: 'nsaid_diuretic', a: { classes: ['nsaid'] }, b: { classes: ['loop', 'thiazide'] }, severity: 'caution',
    message: 'NSAID with a diuretic: kidney function and reduced diuretic effect.', action: 'Keep the NSAID short; check creatinine; watch fluid balance.' },
  { id: 'aminoglycoside_loop', a: { classes: ['aminoglycoside'] }, b: { classes: ['loop'] }, severity: 'major',
    message: 'Ototoxicity and nephrotoxicity: aminoglycoside with a loop diuretic.', action: 'Avoid if possible; otherwise check levels, creatinine daily and hearing.' },
  { id: 'aminoglycoside_vancomycin', a: { classes: ['aminoglycoside'] }, b: { classes: ['glycopeptide'] }, severity: 'major',
    message: 'Nephrotoxicity: aminoglycoside with vancomycin.', action: 'Check both levels and creatinine daily; consider an alternative.' },
  { id: 'vancomycin_piperacillin', a: { classes: ['glycopeptide'] }, b: { keys: ['piperacillin_tazobactam'] }, severity: 'caution',
    message: 'Acute kidney injury: vancomycin with piperacillin-tazobactam.', action: 'Check creatinine daily and the vancomycin level; if kidney function falls, consider meropenem or cefepime in place of piperacillin-tazobactam.' },
  { id: 'aminoglycoside_nsaid', a: { classes: ['aminoglycoside'] }, b: { classes: ['nsaid'] }, severity: 'caution',
    message: 'Nephrotoxicity: aminoglycoside with an NSAID.', action: 'Avoid the NSAID while on the aminoglycoside; check creatinine.' },
  { id: 'dual_raas', a: { classes: ['acei'] }, b: { classes: ['arb'] }, severity: 'major',
    message: 'Dual renin–angiotensin blockade (ACE inhibitor with an ARB): hyperkalaemia, kidney injury, hypotension.', action: 'Do not combine; keep one.' },
  // Serotonin, CNS
  { id: 'serotonergic_opioid_antidepressant', a: { classes: ['serotonergic_opioid'] }, b: { classes: ['ssri', 'snri', 'tca', 'maoi'] }, severity: 'major',
    message: 'Serotonin toxicity (and, with tramadol, seizures).', action: 'Prefer a non-serotonergic analgesic (morphine, paracetamol); if continued, watch for agitation, tremor, clonus, fever.' },
  { id: 'antidepressant_maoi', a: { classes: ['ssri', 'snri', 'tca'] }, b: { classes: ['maoi'] }, severity: 'major',
    message: 'Serotonin toxicity: antidepressant with an MAO inhibitor (linezolid is one).', action: 'Avoid; seek pharmacy / psychiatry advice before combining.' },
  { id: 'opioid_benzodiazepine', a: { classes: ['opioid'] }, b: { classes: ['benzodiazepine'] }, severity: 'major',
    message: 'Respiratory depression and over-sedation: opioid with a benzodiazepine.', action: 'Avoid together, or use the lowest doses; monitor sedation and respiratory rate; naloxone at hand.' },
  { id: 'opioid_gabapentinoid', a: { classes: ['opioid'] }, b: { classes: ['gabapentinoid'] }, severity: 'caution',
    message: 'Respiratory depression: opioid with gabapentin / pregabalin.', action: 'Lowest doses; monitor sedation and respiratory rate, especially in the elderly and in kidney impairment.' },
  // Potassium
  { id: 'ksparing_raas', a: { classes: ['k_sparing'] }, b: { classes: ['acei', 'arb'] }, severity: 'major',
    message: 'Hyperkalaemia: potassium-sparing diuretic with an ACE inhibitor / ARB.', action: 'Check potassium and creatinine within a week and regularly.' },
  { id: 'ksparing_ksupplement', a: { classes: ['k_sparing'] }, b: { classes: ['k_supplement'] }, severity: 'major',
    message: 'Hyperkalaemia: potassium-sparing diuretic with a potassium supplement.', action: 'Avoid unless potassium is low and monitored.' },
  { id: 'raas_ksupplement', a: { classes: ['acei', 'arb'] }, b: { classes: ['k_supplement'] }, severity: 'caution',
    message: 'Hyperkalaemia: ACE inhibitor / ARB with a potassium supplement.', action: 'Check potassium before and after starting.' },
  { id: 'cotrimoxazole_potassium', a: { keys: ['cotrimoxazole', 'trimethoprim'] }, b: { classes: ['acei', 'arb', 'k_sparing'] }, severity: 'caution',
    message: 'Hyperkalaemia: trimethoprim (also in co-trimoxazole) with an ACE inhibitor / ARB / potassium-sparing diuretic.', action: 'Check potassium within a few days.' },
  // QT (pairs of distinct QT-prolonging drugs)
  { id: 'qt_combination', a: { classes: ['qt'] }, b: { classes: ['qt'] }, severity: 'major',
    message: 'QT prolongation: two QT-prolonging medicines together.', action: 'Do an ECG (QTc) and correct potassium and magnesium; choose an alternative if possible.' },
  // Glucose, metformin
  { id: 'metformin_contrast', a: { classes: ['metformin'] }, b: { classes: ['contrast'] }, severity: 'caution',
    message: 'Metformin with iodinated contrast: lactic acidosis if the kidneys are injured.', action: 'Withhold metformin on the day of contrast and for 48 hours; restart after creatinine is checked.' },
  { id: 'steroid_hypoglycaemic', a: { classes: ['corticosteroid'] }, b: { classes: ['insulin', 'sulfonylurea', 'metformin'] }, severity: 'caution',
    message: 'A systemic steroid raises blood glucose in a patient on diabetes treatment.', action: 'Check capillary glucose at least twice daily; the diabetes doses may need increasing (and reducing when the steroid stops).' },
  { id: 'hypoglycaemic_quinolone', a: { classes: ['insulin', 'sulfonylurea'] }, b: { classes: ['quinolone'] }, severity: 'caution',
    message: 'Dysglycaemia: fluoroquinolone with insulin / a sulfonylurea.', action: 'Check glucose more often; warn about hypoglycaemia.' },
  { id: 'sulfonylurea_cotrimoxazole', a: { classes: ['sulfonylurea'] }, b: { keys: ['cotrimoxazole', 'fluconazole', 'clarithromycin'] }, severity: 'caution',
    message: 'Hypoglycaemia: this medicine raises sulfonylurea levels.', action: 'Check glucose more often; consider a lower sulfonylurea dose.' },
  // GI
  { id: 'steroid_nsaid', a: { classes: ['corticosteroid'] }, b: { classes: ['nsaid'] }, severity: 'caution',
    message: 'Peptic ulceration and GI bleeding: systemic steroid with an NSAID.', action: 'Add PPI cover, or avoid the NSAID.' },
  { id: 'clopidogrel_ppi', a: { keys: ['clopidogrel'] }, b: { keys: ['omeprazole', 'esomeprazole'] }, severity: 'caution',
    message: 'Omeprazole / esomeprazole reduce clopidogrel’s antiplatelet effect.', action: 'Use pantoprazole or lansoprazole instead.' },
  // Others
  { id: 'methotrexate_cotrimoxazole', a: { classes: ['methotrexate'] }, b: { keys: ['cotrimoxazole', 'trimethoprim'] }, severity: 'major',
    message: 'Bone-marrow toxicity: methotrexate with co-trimoxazole (trimethoprim).', action: 'Avoid; choose another antibiotic.' },
  { id: 'methotrexate_nsaid', a: { classes: ['methotrexate'] }, b: { classes: ['nsaid'] }, severity: 'caution',
    message: 'Methotrexate toxicity: NSAIDs reduce its excretion.', action: 'Avoid regular NSAIDs; check FBC and creatinine.' },
  { id: 'digoxin_amiodarone', a: { classes: ['digoxin'] }, b: { classes: ['amiodarone'] }, severity: 'major',
    message: 'Digoxin toxicity: amiodarone raises digoxin levels.', action: 'Halve the digoxin dose and check the level.' },
  { id: 'digoxin_loop', a: { classes: ['digoxin'] }, b: { classes: ['loop', 'thiazide'] }, severity: 'caution',
    message: 'Digoxin toxicity if potassium falls on a diuretic.', action: 'Check potassium; keep it above 4 mmol/L.' },
  { id: 'quinolone_theophylline', a: { keys: ['ciprofloxacin'] }, b: { classes: ['theophylline'] }, severity: 'major',
    message: 'Theophylline toxicity (seizures): ciprofloxacin raises its level.', action: 'Avoid, or halve the theophylline dose and check the level.' },
  { id: 'simvastatin_macrolide', a: { keys: ['simvastatin'] }, b: { keys: ['clarithromycin', 'erythromycin'] }, severity: 'major',
    message: 'Myopathy / rhabdomyolysis: simvastatin with clarithromycin or erythromycin.', action: 'Withhold simvastatin for the course of the antibiotic.' },
  { id: 'atorvastatin_macrolide', a: { keys: ['atorvastatin'] }, b: { keys: ['clarithromycin', 'erythromycin'] }, severity: 'caution',
    message: 'Myopathy: clarithromycin or erythromycin raise atorvastatin levels.', action: 'Withhold atorvastatin for the course of the antibiotic, or keep it at 20 mg daily or less.' },
  // Antimicrobial combinations (owner 30 Dec 2026; DRAFT, see medications/safety/antibioticCombos.ts).
  { id: 'betalactam_overlap', a: { classes: ['penicillin'] }, b: { classes: ['cephalosporin', 'carbapenem'] }, severity: 'caution',
    message: 'Two beta-lactam antibiotics together: their cover overlaps.', action: 'Usually keep one; give the reason if both are intended.' },
  { id: 'betalactam_overlap_carbapenem', a: { classes: ['cephalosporin'] }, b: { classes: ['carbapenem'] }, severity: 'caution',
    message: 'A cephalosporin with a carbapenem: the carbapenem already covers what the cephalosporin does.', action: 'Usually keep the carbapenem only.' },
  { id: 'anaerobe_overlap', a: { classes: ['nitroimidazole', 'lincosamide'] }, b: { keys: ['amoxicillin_clavulanate', 'piperacillin_tazobactam'], classes: ['carbapenem'] }, severity: 'caution',
    message: 'Double anaerobic cover: co-amoxiclav, piperacillin-tazobactam and the carbapenems already cover anaerobes.', action: 'Usually stop the metronidazole or clindamycin, unless it has another purpose (clindamycin against toxin in a necrotising infection); give the reason.' },
  { id: 'anaerobe_overlap_pair', a: { classes: ['nitroimidazole'] }, b: { classes: ['lincosamide'] }, severity: 'caution',
    message: 'Double anaerobic cover: metronidazole and clindamycin both cover anaerobes.', action: 'Keep one, unless clindamycin is there against toxin (necrotising infection); give the reason.' },
  { id: 'rifampicin_azole', a: { keys: ['rifampicin'] }, b: { classes: ['azole'] }, severity: 'caution',
    message: 'Rifampicin lowers azole antifungal levels a great deal: the antifungal may fail.', action: 'Avoid together (voriconazole is contraindicated); discuss with microbiology.' },
  { id: 'rifampicin_contraceptive', a: { keys: ['rifampicin'] }, b: { classes: ['hormonal_contraceptive'] }, severity: 'caution',
    message: 'Contraceptive failure: rifampicin makes contraceptive pills and implants unreliable.', action: 'Use a copper coil or the progestogen injection (or add condoms) during rifampicin and for 28 days after.' },
  { id: 'rifampicin_antiretroviral', a: { keys: ['rifampicin'] }, b: { classes: ['antiretroviral'] }, severity: 'caution',
    message: 'Rifampicin lowers antiretroviral levels (dolutegravir, the protease inhibitors, nevirapine).', action: 'Agree the regimen with the HIV clinic: dolutegravir is given twice daily with rifampicin; protease inhibitors and nevirapine are avoided.' },
  { id: 'rifampicin_tb', a: { keys: ['rifampicin'] }, b: { keys: ['isoniazid', 'pyrazinamide'] }, severity: 'info',
    message: 'The usual TB combination; together they can injure the liver.', action: 'Liver tests before starting, and again with nausea, vomiting or jaundice.' },
  { id: 'simvastatin_amiodarone', a: { keys: ['simvastatin'] }, b: { classes: ['amiodarone'] }, severity: 'caution',
    message: 'Myopathy: simvastatin with amiodarone.', action: 'Do not exceed simvastatin 20 mg daily.' },
  { id: 'allopurinol_azathioprine', a: { classes: ['allopurinol'] }, b: { classes: ['thiopurine'] }, severity: 'major',
    message: 'Severe bone-marrow toxicity: allopurinol with azathioprine.', action: 'Avoid, or reduce azathioprine to a quarter with specialist advice and FBC monitoring.' },
  { id: 'nitrate_pde5', a: { classes: ['nitrate'] }, b: { classes: ['pde5'] }, severity: 'contraindicated',
    message: 'Severe hypotension: nitrate with sildenafil / tadalafil.', action: 'Do not combine.' },
  { id: 'lithium_nsaid_raas_diuretic', a: { classes: ['lithium'] }, b: { classes: ['nsaid', 'acei', 'arb', 'loop', 'thiazide'] }, severity: 'major',
    message: 'Lithium toxicity: this medicine raises lithium levels.', action: 'Avoid, or check the lithium level within a week.' },
];

/** Therapeutic duplication: two different medicines of the same class. */
export const DUPLICATE_CLASSES: Array<{ cls: DrugClass; severity: FlagSeverity; action: string }> = [
  { cls: 'nsaid', severity: 'major', action: 'Keep one NSAID only.' },
  { cls: 'ssri', severity: 'major', action: 'Keep one SSRI only.' },
  { cls: 'anticoagulant', severity: 'caution', action: 'Confirm this is intended bridging (e.g. heparin until the INR is in range) with a stop date; otherwise keep one.' },
  { cls: 'antiplatelet', severity: 'caution', action: 'Confirm dual antiplatelet therapy is intended and for how long.' },
  { cls: 'opioid', severity: 'caution', action: 'Two opioids: confirm one is for breakthrough pain only; otherwise keep one.' },
  { cls: 'benzodiazepine', severity: 'caution', action: 'Keep one benzodiazepine.' },
  { cls: 'acei', severity: 'caution', action: 'Keep one ACE inhibitor.' },
  { cls: 'arb', severity: 'caution', action: 'Keep one ARB.' },
  { cls: 'ppi', severity: 'caution', action: 'Keep one PPI.' },
  { cls: 'h2', severity: 'info', action: 'Keep one H2 blocker.' },
  { cls: 'sulfonylurea', severity: 'caution', action: 'Keep one sulfonylurea.' },
  { cls: 'statin', severity: 'caution', action: 'Keep one statin.' },
  { cls: 'beta_blocker', severity: 'caution', action: 'Keep one beta blocker.' },
  { cls: 'ccb', severity: 'caution', action: 'Two calcium channel blockers: confirm intended.' },
  { cls: 'corticosteroid', severity: 'caution', action: 'Two systemic steroids: keep one at the intended total dose.' },
  { cls: 'loop', severity: 'caution', action: 'Keep one loop diuretic.' },
  { cls: 'penicillin', severity: 'caution', action: 'Two penicillins: confirm intended; usually keep one.' },
  { cls: 'cephalosporin', severity: 'caution', action: 'Two cephalosporins: keep one.' },
  { cls: 'quinolone', severity: 'caution', action: 'Two fluoroquinolones: keep one.' },
  { cls: 'macrolide', severity: 'caution', action: 'Two macrolides: keep one.' },
  { cls: 'carbapenem', severity: 'caution', action: 'Two carbapenems: keep one.' },
  { cls: 'aminoglycoside', severity: 'major', action: 'Two aminoglycosides: keep one.' },
  { cls: 'nitroimidazole', severity: 'caution', action: 'Metronidazole and tinidazole together: keep one.' },
  { cls: 'glycopeptide', severity: 'caution', action: 'Vancomycin and teicoplanin together: keep one.' },
  { cls: 'antipsychotic', severity: 'caution', action: 'Two antipsychotics: confirm intended.' },
];

/**
 * Allergy words → the classes they rule out (contraindicated) and the classes
 * that cross-react (caution).
 */
export const ALLERGY_CLASS_RULES: Array<{ match: RegExp; avoid: DrugClass[]; avoidKeys?: string[]; crossReact?: DrugClass[]; label: string }> = [
  { match: /penicil|amoxic|ampicil|cloxacil|flucloxacil|augmentin|co-?amoxiclav|ampiclox|beta[- ]?lactam/, avoid: ['penicillin'], crossReact: ['cephalosporin', 'carbapenem'], label: 'penicillin' },
  { match: /cephalospor|ceftriax|cefurox|cefalex|cephalex|ceftazid|cefotax|cefixim|cefazol|cefepim|cefpodox/, avoid: ['cephalosporin'], crossReact: ['penicillin', 'carbapenem'], label: 'cephalosporin' },
  { match: /carbapenem|meropenem|imipenem|ertapenem/, avoid: ['carbapenem'], crossReact: ['penicillin', 'cephalosporin'], label: 'carbapenem' },
  { match: /sulf|sulph|septrin|bactrim|co-?trimoxazole/, avoid: ['sulfonamide'], label: 'sulfonamide' },
  { match: /nsaid|aspirin|ibuprofen|diclofenac|brufen|voltaren|ketorolac|naproxen|piroxicam|non[- ]?steroidal/, avoid: ['nsaid'], avoidKeys: ['aspirin_antiplatelet'], label: 'NSAID / aspirin' },
  { match: /quinolone|ciproflox|levoflox|oflox|moxiflox/, avoid: ['quinolone'], label: 'fluoroquinolone' },
  { match: /macrolide|erythromycin|clarithromycin|azithromycin/, avoid: ['macrolide'], label: 'macrolide' },
  { match: /tetracycline|doxycycline/, avoid: ['tetracycline'], label: 'tetracycline' },
  { match: /aminoglycoside|gentamicin|amikacin|streptomycin/, avoid: ['aminoglycoside'], label: 'aminoglycoside' },
  { match: /opioid|opiate|morphine|codeine|pethidine|tramadol/, avoid: [], crossReact: ['opioid'], label: 'opioid' },
  { match: /metronidazole|flagyl|tinidazole/, avoid: ['nitroimidazole'], label: 'nitroimidazole' },
  { match: /\bace inhibitor|lisinopril|enalapril|captopril|ramipril|angioedema/, avoid: ['acei'], label: 'ACE inhibitor' },
  { match: /contrast|iodine/, avoid: ['contrast'], label: 'iodinated contrast' },
];

/** Renal cautions by eGFR (mL/min/1.73 m²): the first matching band per drug or class applies. */
export const RENAL_RULES: Array<{ match: Matcher; below: number; severity: FlagSeverity; message: string }> = [
  { match: { classes: ['metformin'] }, below: 30, severity: 'contraindicated', message: 'Metformin is contraindicated below eGFR 30 (lactic acidosis).' },
  { match: { classes: ['metformin'] }, below: 45, severity: 'caution', message: 'Metformin: eGFR 30–44, maximum 1 g a day; review.' },
  { match: { classes: ['nsaid'] }, below: 30, severity: 'major', message: 'Avoid NSAIDs below eGFR 30.' },
  { match: { classes: ['nsaid'] }, below: 60, severity: 'caution', message: 'NSAID with reduced kidney function: shortest course, check creatinine.' },
  { match: { classes: ['aminoglycoside'] }, below: 60, severity: 'caution', message: 'Aminoglycoside in kidney impairment: extend the interval and dose by levels.' },
  { match: { classes: ['lmwh'] }, below: 30, severity: 'major', message: 'LMWH accumulates below eGFR 30: reduce the dose (enoxaparin treatment 1 mg/kg once daily; prophylaxis 20 mg) or use heparin.' },
  { match: { classes: ['doac'] }, below: 30, severity: 'major', message: 'DOAC below eGFR 30: dose reduction or avoid (dabigatran is contraindicated).' },
  { match: { classes: ['k_sparing'] }, below: 30, severity: 'major', message: 'Potassium-sparing diuretic below eGFR 30: hyperkalaemia; avoid.' },
  { match: { classes: ['k_supplement'] }, below: 30, severity: 'caution', message: 'Potassium supplement in kidney impairment: check potassium.' },
  { match: { keys: ['nitrofurantoin'] }, below: 45, severity: 'major', message: 'Nitrofurantoin is ineffective and toxic below eGFR 45.' },
  { match: { keys: ['cotrimoxazole'] }, below: 30, severity: 'caution', message: 'Co-trimoxazole below eGFR 30: halve the dose; check potassium.' },
  { match: { classes: ['gabapentinoid'] }, below: 60, severity: 'caution', message: 'Gabapentin / pregabalin: reduce the dose for kidney function.' },
  { match: { keys: ['pethidine'] }, below: 30, severity: 'major', message: 'Pethidine metabolites accumulate (seizures): avoid in kidney impairment.' },
  { match: { keys: ['morphine', 'tramadol', 'codeine'] }, below: 30, severity: 'caution', message: 'Opioid metabolites accumulate below eGFR 30: lower dose, longer interval.' },
  { match: { classes: ['digoxin'] }, below: 60, severity: 'caution', message: 'Digoxin in kidney impairment: lower dose; check the level.' },
  { match: { classes: ['glycopeptide'] }, below: 60, severity: 'caution', message: 'Vancomycin in kidney impairment: dose by levels.' },
  { match: { classes: ['acei', 'arb'] }, below: 30, severity: 'caution', message: 'ACE inhibitor / ARB below eGFR 30: check creatinine and potassium.' },
];

/** Hepatic cautions when liver tests suggest impairment. */
export const HEPATIC_RULES: Array<{ match: Matcher; severity: FlagSeverity; message: string }> = [
  { match: { keys: ['paracetamol'] }, severity: 'caution', message: 'Paracetamol with liver impairment: maximum 2 g a day (and lower in low body weight).' },
  { match: { classes: ['methotrexate'] }, severity: 'major', message: 'Methotrexate is hepatotoxic: avoid with abnormal liver tests.' },
  { match: { classes: ['statin'] }, severity: 'caution', message: 'Statin with abnormal liver tests: review.' },
  { match: { keys: ['metronidazole'] }, severity: 'caution', message: 'Metronidazole in severe liver disease: reduce the dose to a third.' },
  { match: { classes: ['benzodiazepine', 'opioid'] }, severity: 'caution', message: 'Sedatives / opioids can precipitate encephalopathy in liver impairment: lowest dose.' },
  { match: { keys: ['amoxicillin_clavulanate'] }, severity: 'caution', message: 'Co-amoxiclav can cause cholestatic jaundice: monitor liver tests.' },
];

/**
 * Children's weight-based doses (per dose), for the checks only — the
 * clerking plan's convention: mg/kg × weight, never above the stated maximum
 * and never above the adult dose (clinical/clerkingPlan/dosing.ts).
 */
export const CHILD_DOSES: Record<string, { perKg: { low: number; high: number }; maxDose: number; adultDose: number; note?: string }> = {
  paracetamol: { perKg: { low: 10, high: 15 }, maxDose: 1000, adultDose: 1000 },
  ibuprofen: { perKg: { low: 5, high: 10 }, maxDose: 400, adultDose: 400 },
  diclofenac: { perKg: { low: 0.3, high: 1 }, maxDose: 50, adultDose: 50 },
  amoxicillin: { perKg: { low: 15, high: 30 }, maxDose: 1000, adultDose: 1000 },
  amoxicillin_clavulanate: { perKg: { low: 15, high: 30 }, maxDose: 1000, adultDose: 1000, note: 'amoxicillin component' },
  cloxacillin: { perKg: { low: 12.5, high: 25 }, maxDose: 1000, adultDose: 1000 },
  flucloxacillin: { perKg: { low: 12.5, high: 25 }, maxDose: 1000, adultDose: 1000 },
  metronidazole: { perKg: { low: 7.5, high: 7.5 }, maxDose: 500, adultDose: 500 },
  ceftriaxone: { perKg: { low: 50, high: 80 }, maxDose: 2000, adultDose: 2000, note: 'once daily' },
  cefuroxime: { perKg: { low: 20, high: 30 }, maxDose: 1500, adultDose: 1500 },
  ciprofloxacin: { perKg: { low: 10, high: 15 }, maxDose: 750, adultDose: 750 },
  tramadol: { perKg: { low: 1, high: 2 }, maxDose: 100, adultDose: 100 },
  morphine: { perKg: { low: 0.1, high: 0.2 }, maxDose: 10, adultDose: 10 },
  diazepam: { perKg: { low: 0.1, high: 0.3 }, maxDose: 10, adultDose: 10 },
  ondansetron: { perKg: { low: 0.1, high: 0.15 }, maxDose: 4, adultDose: 8 },
  prednisolone: { perKg: { low: 1, high: 2 }, maxDose: 40, adultDose: 60 },
};
