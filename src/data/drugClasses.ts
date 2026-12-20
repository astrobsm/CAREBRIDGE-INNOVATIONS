/**
 * Drug classes for the "Filter by Category" select (owner request 20 Dec
 * 2026: analgesics, antibiotics, anticoagulants, antiplatelets, antifungals,
 * antivirals, vitamins and minerals, antiemetics, etc).
 *
 * The formulary (bnfMedicationDatabase) is arranged by body system, with the
 * drug classes as its subcategories, so each class here is a list of those
 * subcategories. Where a subcategory mixes classes (the cardiovascular
 * "Anticoagulants" list also holds the antiplatelets and the reversal agents),
 * the drugs are named. Nothing here changes a drug, its doses or the chapter
 * it is saved under: the classes only filter what the prescriber sees.
 * Every subcategory belongs to at least one class (drugClasses.test.ts).
 */

export interface DrugClassSource {
  /** Key of the chapter in bnfMedicationDatabase ('infections'). */
  cat: string;
  /** Subcategory id ('penicillins'). */
  sub: string;
  /** Only these drugs of the subcategory (exact names). */
  only?: readonly string[];
  /** All the subcategory except these drugs (exact names). */
  except?: readonly string[];
}

export interface DrugClass { id: string; label: string; from: readonly DrugClassSource[] }

/** The antiplatelets filed in the cardiovascular "Anticoagulants" list. */
const CV_ANTIPLATELETS = ['Aspirin', 'Clopidogrel', 'Ticagrelor', 'Prasugrel', 'Dipyridamole', 'Cilostazol'];
/** The reversal agents filed with the anticoagulants. */
const CV_REVERSAL = ['Protamine Sulphate', 'Vitamin K (Phytomenadione)', 'Idarucizumab', 'Andexanet Alfa'];
const BLOOD_REVERSAL = ['Protamine Sulfate', 'Idarucizumab', 'Andexanet Alfa', 'Vitamin K1', 'Prothrombin Complex Concentrate'];
/** The antibiotics in the urology "Urinary tract infections" list (the rest are not antibiotics). */
const UTI_ANTIBIOTICS = ['Nitrofurantoin (UTI)', 'Trimethoprim (UTI)', 'Fosfomycin (UTI)', 'Pivmecillinam', 'Nitrofurantoin Prophylaxis', 'Trimethoprim Prophylaxis', 'Cefalexin Prophylaxis', 'Methenamine Hippurate'];

const subs = (cat: string, ...ids: string[]): DrugClassSource[] => ids.map(sub => ({ cat, sub }));

/** In the order the select shows them (alphabetical). */
export const DRUG_CLASSES: readonly DrugClass[] = [
  { id: 'anaesthetics', label: 'Anaesthetics & sedation', from: subs('anaesthesia', 'general_anaesthetics_iv', 'general_anaesthetics_inhalation', 'local_anaesthetics', 'sedation_procedural', 'neuromuscular_blockers', 'perioperative_drugs') },
  { id: 'analgesics', label: 'Analgesics (pain relief)', from: [...subs('cns', 'analgesics_nonopioid', 'opioid_analgesics', 'neuropathic_pain'), ...subs('musculoskeletal', 'nsaids', 'topical_musculoskeletal')] },
  { id: 'anaemia', label: 'Anaemia & sickle cell (iron, folic acid, B12)', from: subs('nutritionBlood', 'iron_deficiency', 'megaloblastic_anaemia', 'haemolytic_aplastic', 'sickle_cell') },
  { id: 'antacids', label: 'Antacids & ulcer healing (PPIs, H2 blockers)', from: subs('gastrointestinal', 'antacids_antisecretory') },
  { id: 'antibiotics', label: 'Antibiotics', from: [
    ...subs('infections', 'penicillins', 'cephalosporins', 'carbapenems_monobactams', 'aminoglycosides', 'macrolides', 'fluoroquinolones', 'tetracyclines', 'glycopeptides_lipopeptides', 'oxazolidinones_others'),
    { cat: 'obstetricsUrology', sub: 'urinary_tract_infections', only: UTI_ANTIBIOTICS },
  ] },
  { id: 'anticoagulants', label: 'Anticoagulants', from: [
    { cat: 'cardiovascular', sub: 'anticoagulants', except: [...CV_ANTIPLATELETS, ...CV_REVERSAL] },
    { cat: 'nutritionBlood', sub: 'anticoagulants_antithrombotics', except: BLOOD_REVERSAL },
  ] },
  { id: 'anticonvulsants', label: 'Anticonvulsants (epilepsy)', from: subs('cns', 'anticonvulsants') },
  { id: 'antidepressants', label: 'Antidepressants', from: subs('cns', 'antidepressants') },
  { id: 'antidiabetics', label: 'Antidiabetics & insulins', from: subs('endocrine', 'diabetes_insulins', 'diabetes_oral', 'diabetes_dpp4', 'diabetes_sglt2', 'diabetes_glp1', 'diabetes_other') },
  { id: 'antidiarrhoeals', label: 'Antidiarrhoeals', from: subs('gastrointestinal', 'antidiarrheals') },
  { id: 'antidotes', label: 'Antidotes & reversal agents', from: [
    ...subs('anaesthesia', 'reversal_agents', 'antidotes_emergency'), ...subs('cns', 'opioid_antagonists'),
    { cat: 'cardiovascular', sub: 'anticoagulants', only: CV_REVERSAL },
    { cat: 'nutritionBlood', sub: 'anticoagulants_antithrombotics', only: BLOOD_REVERSAL },
  ] },
  { id: 'antiemetics', label: 'Antiemetics', from: subs('gastrointestinal', 'antiemetics') },
  { id: 'antifungals', label: 'Antifungals', from: subs('infections', 'antifungals') },
  { id: 'antihistamines', label: 'Antihistamines & allergy', from: subs('respiratory', 'antihistamines_allergic') },
  { id: 'antihypertensives', label: 'Antihypertensives & diuretics', from: subs('cardiovascular', 'antihypertensives', 'beta_blockers', 'diuretics') },
  { id: 'antimalarials', label: 'Antimalarials', from: subs('infections', 'antimalarials') },
  { id: 'antiparasitics', label: 'Antiparasitics & dewormers', from: subs('infections', 'antiparasitics') },
  { id: 'antiplatelets', label: 'Antiplatelets', from: [
    ...subs('nutritionBlood', 'antiplatelets'),
    { cat: 'cardiovascular', sub: 'anticoagulants', only: CV_ANTIPLATELETS },
  ] },
  { id: 'antipsychotics', label: 'Antipsychotics', from: subs('cns', 'antipsychotics') },
  { id: 'antituberculous', label: 'Anti-TB drugs', from: subs('infections', 'antituberculous') },
  { id: 'antivirals', label: 'Antivirals (incl. HIV, hepatitis)', from: subs('infections', 'antivirals', 'antiretrovirals') },
  { id: 'respiratory', label: 'Asthma & COPD (inhalers)', from: subs('respiratory', 'bronchodilators', 'inhaled_corticosteroids', 'combination_inhalers', 'leukotriene_antagonists', 'respiratory_stimulants') },
  { id: 'bone_joint', label: 'Bone & joint (osteoporosis, joint injections)', from: subs('musculoskeletal', 'osteoporosis', 'local_joint_injections') },
  { id: 'cancer', label: 'Cancer drugs (chemotherapy, targeted, supportive)', from: subs('malignantImmuno', 'alkylating_agents', 'antimetabolites', 'cytotoxic_antibiotics', 'vinca_taxanes', 'topoisomerase_inhibitors', 'platinum_compounds', 'targeted_therapy', 'immunotherapy', 'monoclonal_antibodies', 'supportive_oncology') },
  { id: 'corticosteroids', label: 'Corticosteroids (steroids)', from: subs('endocrine', 'corticosteroids') },
  { id: 'cough_cold', label: 'Cough & cold', from: subs('respiratory', 'mucolytics_expectorants', 'cough_suppressants', 'nasal_preparations') },
  { id: 'ent', label: 'Ear, nose & throat', from: subs('ent', 'ear_preparations', 'nasal_preparations', 'oropharynx_preparations') },
  { id: 'eye', label: 'Eye drops & ointments', from: subs('eye', 'eye_anti_infective', 'eye_antiinflammatory', 'eye_antiallergic', 'eye_glaucoma', 'eye_lubricants', 'eye_mydriatics_cycloplegics', 'eye_other') },
  { id: 'gout', label: 'Gout', from: subs('musculoskeletal', 'gout_hyperuricaemia') },
  { id: 'gut_other', label: 'Gut: antispasmodics, IBD, liver & pancreas', from: subs('gastrointestinal', 'antispasmodics', 'ibd_drugs', 'hepatobiliary', 'pancreatic') },
  { id: 'haemostatics', label: 'Haemostatics (bleeding control) & blood products', from: subs('nutritionBlood', 'haemostatics') },
  { id: 'heart', label: 'Heart: angina, rhythm, heart failure, cholesterol', from: subs('cardiovascular', 'antianginals', 'antiarrhythmics', 'heart_failure', 'lipid_lowering') },
  { id: 'hormones', label: 'Hormones (thyroid, sex hormones, pituitary, adrenal)', from: subs('endocrine', 'thyroid', 'sex_hormones_male', 'sex_hormones_female', 'pituitary_hypothalamic', 'bone_metabolism', 'adrenal') },
  { id: 'immunosuppressants', label: 'Immunosuppressants, DMARDs & biologics', from: [...subs('malignantImmuno', 'immunosuppressants'), ...subs('musculoskeletal', 'dmards_conventional', 'dmards_targeted', 'biologics_tnf', 'biologics_other')] },
  { id: 'fluids', label: 'IV fluids, electrolytes & feeds', from: subs('nutritionBlood', 'fluids_volume', 'electrolytes', 'parenteral_nutrition') },
  { id: 'inotropes', label: 'Inotropes & vasopressors', from: subs('cardiovascular', 'vasopressors') },
  { id: 'laxatives', label: 'Laxatives', from: subs('gastrointestinal', 'laxatives') },
  { id: 'muscle_relaxants', label: 'Muscle relaxants', from: subs('musculoskeletal', 'muscle_relaxants') },
  { id: 'nervous_other', label: 'Nervous system: migraine, Parkinson\'s, dementia, ADHD', from: subs('cns', 'migraine', 'parkinsons', 'dementia', 'adhd_narcolepsy') },
  { id: 'obstetric', label: 'Obstetrics, gynaecology & contraception', from: subs('obstetricsUrology', 'obstetric_drugs', 'gynaecological_drugs', 'contraceptives') },
  { id: 'sedatives', label: 'Sedatives, sleep & anxiety', from: subs('cns', 'anxiolytics_hypnotics') },
  { id: 'skin', label: 'Skin creams, ointments & wound care', from: subs('skin', 'emollients', 'topical_corticosteroids', 'topical_anti_infective', 'acne_rosacea', 'psoriasis_eczema', 'wound_ulcer_skin', 'antiperspirants_hyperhidrosis') },
  { id: 'urology', label: 'Urology (prostate, bladder, stones, urine)', from: [
    ...subs('obstetricsUrology', 'urinary_incontinence', 'bph_prostate', 'kidney_stones'),
    { cat: 'obstetricsUrology', sub: 'urinary_tract_infections', except: UTI_ANTIBIOTICS },
  ] },
  { id: 'vaccines', label: 'Vaccines, immunoglobulins & antivenoms', from: subs('vaccines', 'immunoglobulins', 'vaccines_childhood', 'vaccines_adult', 'antivenoms') },
  { id: 'vitamins', label: 'Vitamins & minerals', from: subs('nutritionBlood', 'vitamins_minerals') },
];

/** The select value of a class ('class:antibiotics'); a chapter keeps its plain key ('infections'). */
export const CLASS_PREFIX = 'class:';
export const isClassValue = (v: string) => v.startsWith(CLASS_PREFIX);
export const drugClassOf = (v: string): DrugClass | undefined =>
  isClassValue(v) ? DRUG_CLASSES.find(c => c.id === v.slice(CLASS_PREFIX.length)) : undefined;

/** Is this drug (chapter, subcategory, name) in the class? */
export function inDrugClass(c: DrugClass, cat: string, sub: string, name: string): boolean {
  return c.from.some(s => s.cat === cat && s.sub === sub && (!s.only || s.only.includes(name)) && !(s.except?.includes(name)));
}
