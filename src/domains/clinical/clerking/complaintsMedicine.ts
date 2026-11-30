/**
 * Adult internal medicine presenting complaints (specialty audit batch 4a,
 * 30 Nov 2026). Joined to the catalogue in complaints.ts (before the
 * condition templates add their fields), searchable by the lay terms,
 * abbreviations and Nigerian usage clinicians type ("BP", "sugar", "typhoid",
 * "Lassa", "Sniper", "crisis", "SS").
 *
 * The existing general, respiratory, cardiovascular, neurological, endocrine
 * and haematological complaints ("Fever", "Chest pain", "Headache",
 * "Convulsion / fit", "Paleness", "Yellow eyes"…) are kept — saved clerkings
 * use their ids — and extended in complaints.ts; these add the presentations a
 * consultant physician triages by: the febrile patient in Nigeria (malaria
 * first, then enteric fever, meningitis, Lassa fever), sickle cell crises,
 * stroke within the thrombolysis window, the diabetic emergency, poisoning,
 * rabies and tetanus, anaphylaxis, advanced HIV, and the medical review before
 * surgery.
 */
import type { Complaint } from './types';

const c = (
  id: string, label: string, system: string, modules: string[], exams: string[],
  differentials: string[] = [], synonyms: string[] = [],
): Complaint => ({ id, label, system, modules, exams, differentials, synonyms });

const CV = 'Cardiovascular';
const RS = 'Respiratory';
const ID = 'Infection & tropical medicine';
const HM = 'Haematology';
const AC = 'Acute medicine & toxicology';

export const MEDICINE_COMPLAINTS: Complaint[] = [
  // ── Cardiovascular ────────────────────────────────────────────────────────
  c('raised_bp', 'High blood pressure found / hypertension review', CV, ['cardio_hx', 'renal_hx'], ['cvs_med', 'neuro_med', 'endo_exam'],
    ['uncontrolled_hypertension', 'hypertensive_emergency', 'ckd', 'aortic_dissection', 'stroke', 'heart_failure'],
    ['hypertension', 'high BP', 'BP', 'raised blood pressure', 'HTN', 'high blood', 'hypertensive urgency', 'malignant hypertension']),
  c('heart_failure_symptoms', 'Breathless lying flat, swollen legs or abdomen (heart failure?)', CV, ['cardio_hx', 'respiratory', 'renal_hx'], ['cvs_med', 'resp_med', 'abdo_med'],
    ['heart_failure', 'acute_pulmonary_oedema', 'rheumatic_heart_disease', 'atrial_fibrillation', 'acs', 'nephrotic', 'decompensated_cirrhosis', 'anaemia', 'cardiac_tamponade'],
    ['heart failure', 'CCF', 'congestive cardiac failure', 'cardiomyopathy', 'peripartum cardiomyopathy', 'orthopnoea', 'PND', 'swollen legs and breathless']),

  // ── Respiratory ───────────────────────────────────────────────────────────
  c('asthma_attack', 'Wheeze — asthma or COPD attack', RS, ['respiratory', 'resp_med_hx'], ['resp_med', 'acute_med'],
    ['acute_severe_asthma', 'asthma', 'copd_exacerbation', 'pneumonia', 'acute_pulmonary_oedema', 'anaphylaxis', 'tension_pneumothorax', 'upper_airway_obstruction'],
    ['asthma attack', 'wheezing', 'COPD', 'exacerbation', 'bronchospasm', 'chest tight']),
  c('chronic_cough', 'Cough for over 3 weeks (TB?)', RS, ['respiratory', 'resp_med_hx', 'hiv_tb_hx'], ['resp_med', 'infect_exam', 'lymph'],
    ['tb', 'lung_cancer', 'asthma', 'copd_exacerbation', 'bronchiectasis', 'heart_failure', 'gord', 'pcp', 'pleural_effusion'],
    ['chronic cough', 'TB', 'tuberculosis', 'Koch', 'cough for weeks', 'persistent cough']),
  c('sudden_breathlessness', 'Sudden breathlessness or sharp chest pain on breathing (PE, pneumothorax?)', RS, ['respiratory', 'resp_med_hx', 'cardio_hx'], ['resp_med', 'cvs_med', 'limb_vascular', 'acute_med'],
    ['pe', 'pneumothorax', 'tension_pneumothorax', 'pneumonia', 'acute_pulmonary_oedema', 'acs', 'pericarditis', 'anaphylaxis', 'acute_chest_syndrome'],
    ['pulmonary embolism', 'PE', 'pneumothorax', 'collapsed lung', 'pleuritic chest pain', 'sudden SOB']),
  c('chronic_breathlessness', 'Breathlessness over weeks or months', RS, ['respiratory', 'resp_med_hx', 'cardio_hx', 'haem_hx'], ['resp_med', 'cvs_med'],
    ['heart_failure', 'copd_exacerbation', 'asthma', 'anaemia', 'pleural_effusion', 'tb', 'rheumatic_heart_disease', 'pcp', 'lung_cancer'],
    ['chronic SOB', 'breathless on walking', 'exertional dyspnoea', 'COPD', 'emphysema']),

  // ── Fever (malaria first in Nigeria) ──────────────────────────────────────
  c('fever_malaria', 'Fever with chills, headache and body aches (malaria?)', ID, ['fever', 'fever_med_hx'], ['general_extra', 'infect_exam', 'abdo_med'],
    ['malaria', 'severe_malaria', 'typhoid_fever', 'uti', 'pneumonia', 'sepsis', 'viral_hepatitis', 'lassa_fever', 'meningitis'],
    ['malaria', 'fever and chills', 'feverish', 'rigors', 'jedi jedi', 'hot body and headache']),
  c('severe_febrile', 'Fever with confusion, fits, neck stiffness or collapse', ID, ['fever', 'fever_med_hx', 'neuro_med_hx'], ['general_extra', 'neuro_med', 'infect_exam', 'acute_med'],
    ['severe_malaria', 'meningitis', 'sepsis', 'septic_shock', 'lassa_fever', 'tb_meningitis', 'cryptococcal_meningitis', 'hypoglycaemia', 'dka'],
    ['cerebral malaria', 'severe malaria', 'meningitis', 'fever with convulsion', 'unconscious with fever', 'CSM']),
  c('fever_prolonged', 'Fever for over a week (enteric fever, TB, HIV, abscess?)', ID, ['fever', 'fever_med_hx', 'hiv_tb_hx', 'gastrointestinal'], ['general_extra', 'infect_exam', 'abdo_med', 'cvs_med', 'lymph'],
    ['typhoid_fever', 'malaria', 'tb', 'hiv', 'advanced_hiv_disease', 'infective_endocarditis', 'liver_abscess', 'lymphoma', 'uti', 'sle'],
    ['typhoid', 'enteric fever', 'PUO', 'pyrexia of unknown origin', 'prolonged fever', 'fever not going']),
  c('fever_bleeding', 'Fever with bleeding (Lassa fever / viral haemorrhagic fever?)', ID, ['fever', 'fever_med_hx', 'bleeding', 'haem_hx'], ['infect_exam', 'haem_exam', 'acute_med'],
    ['lassa_fever', 'severe_malaria', 'septic_shock', 'dic', 'meningitis', 'thrombocytopenia', 'leukaemia', 'acute_liver_failure'],
    ['Lassa', 'Lassa fever', 'VHF', 'haemorrhagic fever', 'Ebola', 'yellow fever', 'bleeding with fever', 'dengue']),
  c('fever_rash', 'Fever with a rash', ID, ['fever', 'fever_med_hx', 'skin_rash'], ['infect_exam', 'local_skin_lesion', 'neuro_med'],
    ['meningitis', 'sepsis', 'drug_eruption', 'sjs_ten', 'lassa_fever', 'typhoid_fever', 'sle', 'hiv'],
    ['rash and fever', 'meningococcal rash', 'measles', 'chickenpox', 'purpura and fever']),

  // ── Neurology ─────────────────────────────────────────────────────────────
  c('stroke_symptoms', 'Sudden weakness, facial droop or loss of speech (stroke?)', 'Neurological', ['neurological', 'neuro_med_hx', 'cardio_hx'], ['neuro_med', 'cvs_med', 'neuro'],
    ['stroke', 'hypoglycaemia', 'space_occupying_lesion', 'hypertensive_emergency', 'status_epilepticus', 'meningitis', 'aortic_dissection', 'sah', 'atrial_fibrillation'],
    ['stroke', 'CVA', 'TIA', 'mini stroke', 'face drooping', 'hemiplegia', 'paralysis on one side', 'cannot talk']),

  // ── Liver, GI ─────────────────────────────────────────────────────────────
  c('liver_disease', 'Liver disease, hepatitis B or a swollen abdomen with jaundice', 'Gastrointestinal', ['gastrointestinal', 'liver_gi_hx', 'jaundice_hx'], ['abdo_med', 'abdo', 'neuro_med'],
    ['decompensated_cirrhosis', 'chronic_hepatitis_b', 'viral_hepatitis', 'sbp', 'hepatic_encephalopathy', 'hepatocellular_carcinoma', 'alcoholic_hepatitis', 'drug_induced_liver_injury', 'variceal_bleed', 'acute_liver_failure'],
    ['hepatitis B', 'HBV', 'hepatitis', 'cirrhosis', 'liver cirrhosis', 'ascites', 'chronic liver disease', 'liver failure', 'HBsAg positive']),
  c('dyspepsia', 'Indigestion / heartburn / upper abdominal discomfort', 'Gastrointestinal', ['gastrointestinal', 'liver_gi_hx'], ['abdo', 'abdo_surgical'],
    ['gord', 'peptic_ulcer', 'gastric_cancer', 'acs', 'biliary_colic'],
    ['ulcer', 'heartburn', 'acid reflux', 'GERD', 'GORD', 'indigestion', 'gastritis']),

  // ── Kidney ────────────────────────────────────────────────────────────────
  c('kidney_disease', 'Raised creatinine / known kidney disease / frothy urine with swelling', 'Genitourinary', ['genitourinary', 'renal_hx'], ['general_extra', 'cvs_med', 'acute_med'],
    ['aki', 'ckd', 'hyperkalaemia', 'nephrotic', 'glomerulonephritis', 'uncontrolled_hypertension', 'urinary_retention'],
    ['CKD', 'kidney failure', 'renal failure', 'high creatinine', 'dialysis', 'nephrotic syndrome', 'glomerulonephritis', 'frothy urine']),

  // ── Diabetes and endocrine ────────────────────────────────────────────────
  c('diabetes_review', 'Known diabetes — review, poor control or complications', 'Endocrine', ['diabetes_hx'], ['endo_exam', 'limb_neuro', 'limb_vascular'],
    ['diabetes_uncontrolled', 'hypoglycaemia', 'dka', 'hhs', 'ckd', 'peripheral_neuropathy', 'diabetic_foot_ulcer'],
    ['diabetes', 'DM', 'sugar', 'sugar disease', 'diabetic review', 'type 2 diabetes', 'T2DM', 'HbA1c']),
  c('diabetic_emergency', 'Very high sugar with vomiting, deep breathing or drowsiness (DKA / HHS)', 'Endocrine', ['diabetes_hx', 'gastrointestinal'], ['acute_med', 'general_extra', 'neuro_med'],
    ['dka', 'hhs', 'sepsis', 'hypoglycaemia', 'acs', 'aki', 'hyperkalaemia'],
    ['DKA', 'diabetic ketoacidosis', 'HHS', 'HONK', 'hyperosmolar', 'very high sugar', 'sugar too high']),
  c('thyroid_function', 'Overactive or underactive thyroid symptoms', 'Endocrine', ['thyroid_fn_hx'], ['endo_exam', 'neck_thyroid', 'cvs_med'],
    ['thyrotoxicosis', 'thyroid_storm', 'hypothyroidism', 'atrial_fibrillation', 'adrenal_crisis'],
    ['hyperthyroidism', 'Graves', 'overactive thyroid', 'hypothyroidism', 'underactive thyroid', 'thyroid storm', 'toxic goitre']),

  // ── Haematology and sickle cell disease ───────────────────────────────────
  c('bleeding_bruising', 'Easy bruising, bleeding gums or spots under the skin', HM, ['bleeding', 'haem_hx'], ['haem_exam', 'abdo_med'],
    ['thrombocytopenia', 'dic', 'leukaemia', 'acute_liver_failure', 'lassa_fever', 'envenomation'],
    ['bruising', 'petechiae', 'purpura', 'bleeding gums', 'ITP', 'low platelets', 'haemophilia']),
  c('sickle_pain_crisis', 'Sickle cell painful crisis', HM, ['pain', 'sickle_hx', 'fever'], ['haem_exam', 'abdo_med', 'resp_med', 'msk'],
    ['sickle_crisis', 'acute_chest_syndrome', 'splenic_sequestration', 'aplastic_crisis', 'sickle_bone_infarct', 'acute_haematogenous_osteomyelitis', 'malaria', 'sepsis', 'avascular_necrosis_hip'],
    ['sickle cell crisis', 'SS crisis', 'bone pain crisis', 'vaso-occlusive crisis', 'VOC', 'SCD', 'sickler', 'crisis']),
  c('sickle_acute', 'Sickle cell disease — chest symptoms, big spleen, stroke signs or sudden pallor', HM, ['sickle_hx', 'fever', 'respiratory'], ['haem_exam', 'resp_med', 'abdo_med', 'neuro_med'],
    ['acute_chest_syndrome', 'splenic_sequestration', 'aplastic_crisis', 'stroke', 'sickle_crisis', 'sepsis', 'haemolytic_anaemia', 'pneumonia'],
    ['acute chest syndrome', 'splenic sequestration', 'aplastic crisis', 'sickle cell stroke', 'sickle cell chest']),
  c('lymph_nodes_general', 'Swollen glands in several places', HM, ['swelling_lump', 'haem_hx', 'hiv_tb_hx'], ['haem_exam', 'lymph', 'abdo_med', 'infect_exam'],
    ['lymphoma', 'tb_lymphadenitis', 'hiv', 'leukaemia', 'lymphadenopathy', 'sle'],
    ['generalised lymphadenopathy', 'swollen glands', 'lymph nodes everywhere']),

  // ── Infection and tropical medicine ───────────────────────────────────────
  c('hiv_unwell', 'HIV — new symptoms, not on treatment or treatment failing', ID, ['hiv_tb_hx', 'fever', 'respiratory'], ['infect_exam', 'resp_med', 'neuro_med', 'lymph'],
    ['advanced_hiv_disease', 'pcp', 'cryptococcal_meningitis', 'tb', 'tb_meningitis', 'pneumonia', 'sepsis', 'kaposi_sarcoma'],
    ['HIV', 'RVD', 'retroviral disease', 'AIDS', 'PLHIV', 'ART failure', 'defaulted ART']),
  c('rabies_exposure', 'Dog or other animal bite — rabies risk', ID, ['injury', 'rabies_hx'], ['local_wound', 'infect_exam'],
    ['rabies_exposure', 'rabies', 'infected_wound', 'tetanus'],
    ['dog bite', 'rabies', 'monkey bite', 'bat bite', 'rabid dog', 'PEP', 'anti-rabies']),
  c('tetanus_symptoms', 'Jaw stiffness or body spasms (tetanus?)', ID, ['tetanus_hx', 'neurological'], ['infect_exam', 'local_wound', 'neuro_med'],
    ['tetanus', 'dental_abscess', 'meningitis', 'status_epilepticus', 'rabies'],
    ['tetanus', 'lockjaw', 'trismus', 'spasms', 'opisthotonus']),
  c('snakebite_systemic', 'Snakebite with bleeding, drooping eyelids or spreading swelling', ID, ['injury', 'snake_systemic_hx', 'bleeding'], ['local_wound', 'haem_exam', 'neuro_med', 'limb_vascular'],
    ['envenomation', 'snakebite_neurotoxic', 'snakebite_local_necrosis', 'compartment_syndrome', 'aki', 'anaphylaxis'],
    ['snake bite', 'carpet viper', 'Echis', 'cobra', 'puff adder', 'antivenom', 'EchiTAb']),
  c('unwell_sepsis', 'Acutely unwell — possible sepsis or shock', AC, ['fever', 'fever_med_hx'], ['general_extra', 'acute_med', 'resp_med', 'abdo', 'neuro_med'],
    ['sepsis', 'septic_shock', 'severe_malaria', 'pneumonia', 'uti', 'meningitis', 'hypovolaemia', 'anaphylaxis', 'acs', 'pe'],
    ['sepsis', 'septic shock', 'shock', 'collapsed', 'very ill', 'acutely ill']),

  // ── Acute medicine and toxicology ─────────────────────────────────────────
  c('poisoning', 'Poisoning / overdose (insecticide, tablets, kerosene, herbal)', AC, ['tox_hx', 'neurological'], ['acute_med', 'neuro_med', 'resp_med', 'general_extra'],
    ['organophosphate_poisoning', 'paracetamol_overdose', 'opioid_toxicity', 'methanol_poisoning', 'hydrocarbon_aspiration', 'poisoning', 'hypoglycaemia', 'stricture'],
    ['poisoning', 'overdose', 'OD', 'Sniper', 'DDVP', 'insecticide', 'Otapiapia', 'took poison', 'tramadol overdose', 'paracetamol overdose', 'kerosene ingestion', 'suicide attempt']),
  c('anaphylaxis', 'Allergic reaction — swelling, wheeze or collapse', AC, ['anaphylaxis_hx'], ['acute_med', 'resp_med', 'airway_inhalation'],
    ['anaphylaxis', 'urticaria', 'upper_airway_obstruction', 'acute_severe_asthma'],
    ['anaphylaxis', 'allergic reaction', 'angioedema', 'drug reaction', 'swollen lips', 'anaphylactic shock']),

  // ── Rheumatology ──────────────────────────────────────────────────────────
  c('inflammatory_arthritis', 'Painful swollen joints in several places / long morning stiffness', 'Musculoskeletal', ['pain', 'musculoskeletal', 'rheum_hx'], ['rheum_exam', 'msk', 'local_hand'],
    ['rheumatoid_arthritis', 'sle', 'reactive_arthritis', 'gout', 'septic_arthritis', 'axial_spondyloarthritis', 'osteoarthritis', 'sickle_crisis'],
    ['rheumatoid arthritis', 'RA', 'lupus', 'SLE', 'polyarthritis', 'inflammatory arthritis', 'swollen fingers', 'arthritis in many joints']),

  // ── Perioperative medicine ────────────────────────────────────────────────
  c('preop_medical', 'Medical review before surgery (comorbidity optimisation)', 'Perioperative medicine', ['periop_med_hx', 'cardio_hx', 'diabetes_hx'], ['periop_med', 'cvs_med', 'resp_med', 'endo_exam'],
    ['uncontrolled_hypertension', 'diabetes_uncontrolled', 'heart_failure', 'ckd', 'anaemia', 'asthma', 'stable_angina', 'atrial_fibrillation'],
    ['pre-op assessment', 'preoperative assessment', 'fitness for surgery', 'medical clearance', 'cardiac clearance', 'optimisation before surgery', 'anaesthetic review']),
];

/**
 * Existing complaints extended with the medicine modules, examinations and
 * diagnoses (applied in complaints.ts). Additions only: nothing an existing
 * complaint already had is removed or reordered, and no id changes.
 */
export const MEDICINE_COMPLAINT_EXTENSIONS: Record<string, Partial<Pick<Complaint, 'modules' | 'exams' | 'differentials' | 'synonyms'>>> = {
  // General
  fever: { modules: ['fever_med_hx'], exams: ['infect_exam'], differentials: ['severe_malaria', 'typhoid_fever', 'meningitis', 'lassa_fever', 'septic_shock'], synonyms: ['febrile', 'febrile illness'] },
  weight_loss: { modules: ['hiv_tb_hx', 'thyroid_fn_hx', 'diabetes_hx'], exams: ['infect_exam', 'endo_exam'], differentials: ['advanced_hiv_disease', 'lymphoma'] },
  weakness: { modules: ['haem_hx'], exams: ['acute_med', 'haem_exam'], differentials: ['iron_deficiency_anaemia', 'hypothyroidism', 'ckd', 'hyperkalaemia', 'hyponatraemia', 'adrenal_crisis'] },
  pallor: { modules: ['haem_hx'], exams: ['haem_exam', 'abdo_med'], differentials: ['iron_deficiency_anaemia', 'haemolytic_anaemia', 'malaria', 'aplastic_crisis', 'leukaemia', 'ckd'] },
  jaundice: { modules: ['liver_gi_hx'], exams: ['abdo_med', 'infect_exam'], differentials: ['viral_hepatitis', 'severe_malaria', 'haemolytic_anaemia', 'decompensated_cirrhosis', 'acute_liver_failure', 'drug_induced_liver_injury', 'alcoholic_hepatitis'], synonyms: ['hepatitis', 'yellow fever'] },
  night_sweats: { modules: ['hiv_tb_hx'], exams: ['infect_exam', 'haem_exam'], differentials: ['advanced_hiv_disease'] },
  generalised_swelling: { modules: ['cardio_hx', 'renal_hx', 'liver_gi_hx'], exams: ['cvs_med', 'abdo_med'], differentials: ['decompensated_cirrhosis', 'ckd', 'glomerulonephritis', 'hypothyroidism'] },
  dehydration: { modules: ['diarrhoea_hx'], exams: ['acute_med'], differentials: ['hypovolaemia', 'aki', 'hhs', 'cholera_severe_dehydration'] },
  // Respiratory
  cough: { modules: ['resp_med_hx'], exams: ['resp_med'], differentials: ['copd_exacerbation', 'pcp', 'bronchiectasis', 'gord', 'lung_cancer'] },
  breathlessness: { modules: ['resp_med_hx', 'cardio_hx'], exams: ['resp_med', 'cvs_med', 'acute_med'], differentials: ['acute_pulmonary_oedema', 'copd_exacerbation', 'acute_severe_asthma', 'pneumothorax', 'tension_pneumothorax', 'pleural_effusion', 'acs', 'acute_chest_syndrome'] },
  haemoptysis: { modules: ['resp_med_hx'], exams: ['resp_med'], differentials: ['bronchiectasis', 'pneumonia'] },
  // Cardiovascular
  chest_pain: { modules: ['cardio_hx'], exams: ['cvs_med', 'resp_med'], differentials: ['aortic_dissection', 'pericarditis', 'cardiac_tamponade', 'tension_pneumothorax', 'pneumothorax', 'stable_angina', 'gord', 'acute_chest_syndrome'], synonyms: ['angina', 'heart attack', 'MI'] },
  palpitations: { modules: ['cardio_hx', 'thyroid_fn_hx'], exams: ['cvs_med'], differentials: ['atrial_fibrillation', 'hypoglycaemia'] },
  syncope: { modules: ['cardio_hx'], exams: ['cvs_med', 'acute_med'], differentials: ['vasovagal_syncope', 'orthostatic_hypotension', 'cardiac_syncope', 'bradyarrhythmia', 'pe', 'epilepsy'] },
  leg_swelling: { differentials: ['nephrotic'] },
  dizziness: { modules: ['cardio_hx'], exams: ['acute_med'], differentials: ['orthostatic_hypotension', 'bradyarrhythmia'] },
  // Gastrointestinal and kidney
  diarrhoea: { modules: ['diarrhoea_hx'], exams: ['acute_med'], differentials: ['cholera_severe_dehydration', 'dysentery', 'typhoid_fever', 'hypovolaemia', 'advanced_hiv_disease'] },
  abdominal_swelling: { modules: ['liver_gi_hx'], exams: ['abdo_med'], differentials: ['decompensated_cirrhosis', 'sbp'] },
  reduced_urine: { modules: ['renal_hx'], exams: ['acute_med'], differentials: ['hyperkalaemia', 'severe_malaria', 'sepsis', 'urinary_retention', 'glomerulonephritis'] },
  haematuria: { modules: ['renal_hx'], differentials: ['glomerulonephritis'] },
  // Neurology
  headache: { modules: ['neuro_med_hx'], exams: ['neuro_med'], differentials: ['space_occupying_lesion', 'giant_cell_arteritis', 'cryptococcal_meningitis', 'malaria'] },
  seizure: { modules: ['neuro_med_hx'], exams: ['neuro_med', 'acute_med'], differentials: ['status_epilepticus', 'severe_malaria', 'alcohol_withdrawal', 'space_occupying_lesion', 'stroke', 'hyponatraemia'] },
  limb_weakness: { modules: ['neuro_med_hx'], exams: ['neuro_med'], differentials: ['guillain_barre', 'space_occupying_lesion'] },
  confusion: { modules: ['neuro_med_hx'], exams: ['neuro_med', 'acute_med'], differentials: ['severe_malaria', 'delirium', 'hepatic_encephalopathy', 'hyponatraemia', 'dka', 'hhs', 'opioid_toxicity', 'alcohol_withdrawal'] },
  // Musculoskeletal (inflammatory)
  joint_pain: { modules: ['rheum_hx'], exams: ['rheum_exam'], differentials: ['reactive_arthritis', 'sle', 'sickle_crisis'] },
  // Endocrine
  high_sugar: { modules: ['diabetes_hx'], exams: ['endo_exam', 'acute_med'], differentials: ['hhs'] },
  low_sugar: { modules: ['diabetes_hx'], exams: ['acute_med'], differentials: ['adrenal_crisis'] },
  // No thyroid_fn_hx here: the surgical thyroid history (batch 3) already asks overactive / underactive symptoms (th_toxic, th_hypo), which the rules read.
  thyroid: { exams: ['endo_exam'], differentials: ['thyroid_storm', 'hypothyroidism'] },
  // Bites
  snake_bite: { modules: ['snake_systemic_hx'], exams: ['haem_exam', 'neuro_med'], differentials: ['snakebite_neurotoxic', 'aki'] },
  animal_bite: { modules: ['rabies_hx'], differentials: ['rabies_exposure', 'tetanus'] },
};

/** Adds the extensions above to the base complaints (deduplicated, order kept). */
export function withMedicineExtensions(complaints: Complaint[]): Complaint[] {
  const add = (a: string[] | undefined, b: string[] | undefined) => [...new Set([...(a ?? []), ...(b ?? [])])];
  return complaints.map(x => {
    const e = MEDICINE_COMPLAINT_EXTENSIONS[x.id];
    return e ? { ...x, modules: add(x.modules, e.modules), exams: add(x.exams, e.exams), differentials: add(x.differentials, e.differentials), synonyms: add(x.synonyms, e.synonyms) } : x;
  });
}
