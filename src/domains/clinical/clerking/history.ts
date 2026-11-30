/**
 * History sections beyond the presenting complaints: past medical and surgical
 * history (with the comorbidities and risk factors that matter for wound
 * healing, anaesthesia and VTE), family, social, gynaecological/obstetric
 * history and the review of systems.
 */
import type { Question } from './types';

const YNU = ['Yes', 'No', 'Unknown'];

/**
 * Comorbidity checklist. Each one is answered Yes / No / Unknown — "No" is a
 * documented negative, an unanswered row is "not asked". Details appear only
 * when the answer is Yes.
 */
export const COMORBIDITIES: Array<{ id: string; label: string; details?: Question[]; riskFactor?: string }> = [
  { id: 'diabetes', label: 'Diabetes mellitus', riskFactor: 'Impaired wound healing, infection, neuropathy, peripheral arterial disease', details: [
    { id: 'type', label: 'Type', type: 'select', options: ['Type 1', 'Type 2', 'Gestational', 'Unknown'] },
    { id: 'duration', label: 'Duration', type: 'select', options: ['< 1 year', '1–5 years', '5–10 years', '> 10 years', 'Newly diagnosed', 'Unknown'] },
    { id: 'treatment', label: 'Treatment', type: 'multiselect', options: ['Diet only', 'Metformin', 'Sulfonylurea', 'Insulin', 'Other oral agent', 'None / defaulted', 'Herbal'] },
    { id: 'control', label: 'Control', type: 'select', options: ['Good', 'Fair', 'Poor', 'Unknown'] },
    { id: 'complications', label: 'Complications', type: 'multiselect', options: ['Neuropathy', 'Retinopathy', 'Nephropathy', 'Foot ulcer before', 'Amputation before', 'Heart disease', 'None known'] },
    // Specialty audit batch 4a (NICE NG28; CPOC 2021: HbA1c over 69 mmol/mol (8.5%) — optimise before elective surgery).
    { id: 'hba1c', label: 'Last HbA1c', type: 'select', options: ['Under 53 mmol/mol (7%)', '53–69 mmol/mol (7–8.5%)', 'Over 69 mmol/mol (8.5%)', 'Not known'] },
    { id: 'hypos', label: 'Hypoglycaemia', type: 'select', options: ['None', 'Occasional', 'Frequent / unaware', 'Unknown'] },
    { id: 'dka_before', label: 'Previous DKA / HHS admission', type: 'select', options: YNU },
  ] },
  { id: 'hypertension', label: 'Hypertension', riskFactor: 'Cardiovascular and anaesthetic risk', details: [
    { id: 'duration', label: 'Duration', type: 'select', options: ['< 1 year', '1–5 years', '> 5 years', 'Unknown'] },
    { id: 'control', label: 'Control', type: 'select', options: ['Good', 'Fair', 'Poor', 'Not on treatment', 'Unknown'] },
    // Specialty audit batch 4a (NICE NG136; ESH 2023): drugs and target-organ damage.
    { id: 'drugs', label: 'Antihypertensives', type: 'multiselect', options: ['Calcium-channel blocker (amlodipine, nifedipine)', 'ACE inhibitor / ARB', 'Thiazide-like diuretic', 'Beta-blocker', 'Methyldopa', 'Other', 'None / defaulted'] },
    { id: 'organ_damage', label: 'Target-organ damage', type: 'multiselect', options: ['None known', 'Left ventricular hypertrophy / heart failure', 'Kidney disease / proteinuria', 'Retinopathy', 'Previous stroke / TIA', 'Unknown'] },
  ] },
  { id: 'sickle_cell', label: 'Sickle cell disease (HbSS / HbSC)', riskFactor: 'Leg ulcers, crises, transfusion needs, anaesthetic risk', details: [
    { id: 'genotype', label: 'Genotype', type: 'select', options: ['SS', 'SC', 'Other', 'Unknown', 'S β-thalassaemia'] },
    { id: 'crises', label: 'Crises per year', type: 'select', options: ['None', '1–2', '3 or more', 'Unknown'] },
    { id: 'transfusions', label: 'Previous transfusions', type: 'select', options: YNU },
    // Specialty audit batch 4a (BSH / NICE CG143 sickle cell; TAPS trial 2013).
    { id: 'hydroxyurea', label: 'On hydroxyurea', type: 'select', options: YNU },
    { id: 'steady_hb', label: 'Steady-state haemoglobin', type: 'select', options: ['Under 6 g/dL', '6–8 g/dL', '8–10 g/dL', 'Over 10 g/dL', 'Unknown'] },
    { id: 'past_complications', label: 'Previous serious complications', type: 'multiselect', options: ['None', 'Acute chest syndrome', 'Stroke', 'Splenic sequestration', 'Avascular necrosis', 'Kidney disease', 'Pulmonary hypertension', 'Unknown'] },
  ] },
  { id: 'hiv', label: 'HIV infection', riskFactor: 'Infection risk, wound healing, Kaposi sarcoma', details: [
    { id: 'on_art', label: 'On antiretroviral therapy', type: 'select', options: YNU },
    { id: 'cd4', label: 'Last CD4 / viral load known', type: 'select', options: ['Suppressed', 'Not suppressed', 'Unknown'] },
    // Specialty audit batch 4a (WHO HIV consolidated guidelines 2021; advanced HIV disease: CD4 under 200 or WHO stage 3–4).
    { id: 'cd4_count', label: 'Last CD4 count', type: 'select', options: ['Over 350', '200–350', '100–199', 'Under 100', 'Unknown'] },
    { id: 'regimen', label: 'ART regimen', type: 'select', options: ['TLD (dolutegravir-based)', 'Efavirenz-based', 'Protease-inhibitor-based (second line)', 'Other', 'Unknown'] },
    { id: 'cotrimoxazole', label: 'On cotrimoxazole prophylaxis', type: 'select', options: YNU },
  ] },
  { id: 'tb', label: 'Tuberculosis (current or past)', details: [
    { id: 'status', label: 'Status', type: 'select', options: ['Currently on treatment', 'Completed treatment', 'Defaulted', 'Unknown'] },
    { id: 'site', label: 'Site', type: 'select', options: ['Pulmonary', 'Lymph node', 'Spine / bone', 'Abdominal', 'Meningeal', 'Other', 'Unknown'] },
    { id: 'drug_resistant', label: 'Drug-resistant TB', type: 'select', options: YNU },
  ] },
  { id: 'heart_disease', label: 'Heart disease / heart failure', riskFactor: 'Anaesthetic and fluid-management risk', details: [
    // Specialty audit batch 4a (NICE NG106; ESC 2021 heart failure; ESC 2022 non-cardiac surgery).
    { id: 'type', label: 'Type', type: 'multiselect', options: ['Heart failure', 'Ischaemic heart disease / previous MI', 'Coronary stent', 'Rheumatic / valve disease', 'Prosthetic valve', 'Atrial fibrillation', 'Cardiomyopathy (incl. peripartum)', 'Pacemaker / ICD', 'Congenital', 'Unknown'] },
    { id: 'nyha', label: 'NYHA class', type: 'select', options: ['I', 'II', 'III', 'IV', 'Unknown'] },
    { id: 'ef', label: 'Last ejection fraction', type: 'select', options: ['Reduced (40% or less)', 'Mildly reduced (41–49%)', 'Preserved (50% or more)', 'Never had an echo', 'Unknown'] },
  ] },
  { id: 'stroke', label: 'Previous stroke', details: [
    { id: 'type', label: 'Type', type: 'select', options: ['Ischaemic', 'Haemorrhagic', 'TIA only', 'Unknown'] },
    { id: 'residual', label: 'Residual deficit', type: 'select', options: ['None', 'Weakness', 'Speech / swallowing', 'Dependent for care', 'Unknown'] },
  ] },
  { id: 'asthma_copd', label: 'Asthma / COPD', details: [
    // Specialty audit batch 4a (GINA 2024; GOLD 2025).
    { id: 'type', label: 'Type', type: 'select', options: ['Asthma', 'COPD', 'Both / overlap', 'Bronchiectasis', 'Unknown'] },
    { id: 'control', label: 'Control', type: 'select', options: ['Well controlled', 'Partly controlled', 'Uncontrolled', 'Unknown'] },
    { id: 'severe_ever', label: 'Ever ICU / intubated / home oxygen', type: 'select', options: YNU },
  ] },
  { id: 'ckd', label: 'Chronic kidney disease', riskFactor: 'Drug dosing; wound healing', details: [
    // Specialty audit batch 4a (KDIGO 2024; NICE NG203).
    { id: 'stage', label: 'Stage (eGFR)', type: 'select', options: ['G1–G2', 'G3a (45–59)', 'G3b (30–44)', 'G4 (15–29)', 'G5 (under 15)', 'Dialysis', 'Transplant', 'Unknown'] },
    { id: 'cause', label: 'Cause', type: 'select', options: ['Hypertension', 'Diabetes', 'Glomerulonephritis', 'Sickle cell', 'HIV', 'Obstruction', 'Unknown'] },
  ] },
  { id: 'liver_disease', label: 'Liver disease / hepatitis B or C', details: [
    // Specialty audit batch 4a (EASL 2017 hepatitis B; Child–Pugh).
    { id: 'cause', label: 'Cause', type: 'multiselect', options: ['Hepatitis B', 'Hepatitis C', 'Alcohol', 'Fatty liver', 'Herbal / drug', 'Unknown'] },
    { id: 'cirrhosis', label: 'Cirrhosis', type: 'select', options: ['No', 'Yes — compensated', 'Yes — decompensated (ascites, bleeding, encephalopathy, jaundice)', 'Unknown'] },
    { id: 'antiviral', label: 'On tenofovir / entecavir', type: 'select', options: YNU },
  ] },
  { id: 'epilepsy', label: 'Epilepsy', details: [
    { id: 'control', label: 'Seizure control', type: 'select', options: ['Seizure-free over 1 year', 'Occasional seizures', 'Frequent seizures', 'Unknown'] },
    { id: 'drugs', label: 'Antiseizure medicine', type: 'multiselect', options: ['Carbamazepine', 'Sodium valproate', 'Phenytoin', 'Phenobarbital', 'Levetiracetam', 'Lamotrigine', 'Other', 'None / defaulted'] },
  ] },
  { id: 'cancer', label: 'Cancer (current or past)', details: [
    { id: 'type', label: 'Type', type: 'text' },
    { id: 'treatment', label: 'Treatment', type: 'multiselect', options: ['Surgery', 'Chemotherapy', 'Radiotherapy', 'Hormonal', 'None', 'Unknown'] },
  ] },
  { id: 'immunosuppression', label: 'Immunosuppression / long-term steroids', riskFactor: 'Infection and wound healing' },
  { id: 'thromboembolism', label: 'Previous DVT / pulmonary embolism', riskFactor: 'VTE risk' },
  { id: 'bleeding_disorder', label: 'Bleeding disorder', riskFactor: 'Surgical bleeding' },
  { id: 'peripheral_arterial', label: 'Peripheral arterial disease', riskFactor: 'Poor perfusion and healing' },
  { id: 'thyroid_disease', label: 'Thyroid disease', details: [
    { id: 'type', label: 'Type', type: 'select', options: ['Overactive (hyperthyroid)', 'Underactive (hypothyroid)', 'Goitre / nodule, normal function', 'After thyroid surgery / radioiodine', 'Unknown'] },
  ] },
  { id: 'psychiatric', label: 'Mental health condition' },
  { id: 'obesity', label: 'Obesity (BMI ≥ 30)', riskFactor: 'Wound complications, VTE' },
  { id: 'malnutrition', label: 'Malnutrition / recent weight loss', riskFactor: 'Poor wound healing' },
  { id: 'keloid_tendency', label: 'Known keloid tendency', riskFactor: 'Scar outcome' },
  // Specialty audit batch 4a: conditions that change anticoagulation and perioperative plans.
  { id: 'atrial_fibrillation', label: 'Atrial fibrillation / on anticoagulation', riskFactor: 'Stroke and bleeding risk; bridging decisions before surgery' },
  { id: 'autoimmune_rheum', label: 'Rheumatological / autoimmune disease (RA, lupus)', riskFactor: 'Immunosuppressive drugs, infection and wound healing' },
];

export const PSH_QUESTIONS: Question[] = [
  { id: 'previous_surgery', label: 'Previous operations', type: 'select', options: ['None', 'Yes', 'Unknown'] },
  { id: 'operations', label: 'Which operations (and when)', type: 'textarea', showIf: { q: 'previous_surgery', in: ['Yes'] } },
  { id: 'anaesthesia_problems', label: 'Problems with anaesthesia', type: 'select', options: ['None', 'Yes — patient', 'Yes — family member', 'Unknown'] },
  { id: 'transfusions', label: 'Previous blood transfusion', type: 'select', options: ['None', 'Yes — no reaction', 'Yes — with reaction', 'Unknown'] },
  { id: 'wound_complications', label: 'Previous wound complications', type: 'multiselect', options: ['None', 'Infection', 'Breakdown', 'Keloid / hypertrophic scar', 'Delayed healing', 'Unknown'] },
  { id: 'implants', label: 'Implants / prostheses', type: 'select', options: ['None', 'Yes', 'Unknown'] },
];

export const FAMILY_QUESTIONS: Question[] = [
  { id: 'family_conditions', label: 'Conditions in close relatives', type: 'multiselect', options: ['Diabetes', 'Hypertension', 'Sickle cell disease', 'Cancer', 'Keloids', 'Bleeding disorder', 'Blood clots', 'Congenital anomalies', 'Heart disease', 'Stroke', 'None known', 'Unknown'] },
  { id: 'family_details', label: 'Details (relationship, age)', type: 'text' },
];

export const SOCIAL_QUESTIONS: Question[] = [
  { id: 'occupation', label: 'Occupation', type: 'select', options: ['Student', 'Trader', 'Farmer', 'Artisan / technician', 'Driver / rider', 'Civil servant', 'Health worker', 'Teacher', 'Unemployed', 'Retired', 'Child', 'Homemaker', 'Other'] },
  { id: 'smoking', label: 'Smoking / tobacco', type: 'select', options: ['Never', 'Current smoker', 'Ex-smoker', 'Snuff / chewing tobacco', 'Unknown'] },
  { id: 'smoking_amount', label: 'Pack-years (approx.)', type: 'select', options: ['< 5', '5–20', '> 20', 'Unknown'], showIf: { q: 'smoking', in: ['Current smoker', 'Ex-smoker'] } },
  { id: 'alcohol', label: 'Alcohol', type: 'select', options: ['None', 'Occasional', 'Regular — within safe limits', 'Heavy', 'Unknown'] },
  { id: 'substances', label: 'Other substances', type: 'multiselect', options: ['None', 'Cannabis', 'Tramadol / codeine misuse', 'Other drugs', 'Unknown'] },
  { id: 'mobility', label: 'Mobility', type: 'select', options: ['Independent', 'Walks with aid', 'Wheelchair', 'Bed-bound', 'Unknown'] },
  { id: 'living', label: 'Living situation', type: 'select', options: ['With family', 'Alone', 'Institution', 'Homeless', 'Unknown'] },
  { id: 'support', label: 'Support / carer available', type: 'select', options: ['Yes', 'Limited', 'No', 'Unknown'] },
  { id: 'payment', label: 'Payment for care', type: 'select', options: ['Out of pocket', 'Health insurance (NHIS)', 'Employer', 'Charity / support', 'Unknown'] },
  { id: 'diet', label: 'Diet / nutrition', type: 'select', options: ['Adequate', 'Poor intake', 'Vegetarian', 'Special diet', 'Unknown'] },
  // Specialty audit batch 4a: the exposures a physician needs (alcohol units, biomass smoke, rural / rodent exposure for Lassa fever, herbal medicines, vaccines).
  { id: 'alcohol_units', label: 'Alcohol, units a week (1 unit = 10 mL alcohol; a bottle of beer ≈ 2.5–3 units)', type: 'number', unit: 'units/week', showIf: { q: 'alcohol', in: ['Occasional', 'Regular — within safe limits', 'Heavy'] } },
  { id: 'cooking_fuel', label: 'Cooking fuel / indoor smoke', type: 'select', options: ['Gas / electric', 'Kerosene', 'Firewood / charcoal indoors', 'Firewood / charcoal outdoors', 'Unknown'] },
  { id: 'exposures', label: 'Exposures', type: 'multiselect', options: ['None', 'Rats / rodents at home or in the food store', 'Rural / farm work', 'Fresh-water contact (rivers, ponds)', 'Recent travel (state / country)', 'Health worker', 'Animal contact', 'Prison / crowded hostel'] },
  { id: 'herbal_use', label: 'Herbal / traditional medicines', type: 'select', options: ['None', 'Occasionally', 'Regularly', 'Now, for this illness', 'Unknown'] },
  { id: 'vaccines', label: 'Adult vaccines', type: 'multiselect', options: ['Hepatitis B (full course)', 'Tetanus within 10 years', 'Yellow fever', 'Pneumococcal', 'Influenza', 'COVID-19', 'HPV', 'None', 'Unknown'] },
];

/** Shown for female patients aged 10–55 (adjustable by the clinician). */
export const GYN_QUESTIONS: Question[] = [
  { id: 'lmp', label: 'Last menstrual period (date)', type: 'text', placeholder: 'DD/MM/YYYY' },
  { id: 'pregnancy_possible', label: 'Could she be pregnant?', type: 'select', options: ['No', 'Yes', 'Pregnancy confirmed', 'Unknown'], redFlags: ['Yes', 'Pregnancy confirmed'] },
  { id: 'cycle', label: 'Menstrual cycle', type: 'select', options: ['Regular', 'Irregular', 'Amenorrhoea', 'Menopausal', 'Not yet started'] },
  { id: 'parity', label: 'Parity', type: 'select', options: ['P0', 'P1', 'P2', 'P3', 'P4', 'P5+', 'Unknown'] },
  { id: 'breastfeeding', label: 'Breastfeeding', type: 'select', options: YNU },
  { id: 'contraception', label: 'Contraception', type: 'select', options: ['None', 'Combined pill (oestrogen — VTE risk)', 'Progesterone only', 'Injectable', 'Implant', 'IUD', 'Condoms', 'Unknown'] },
  { id: 'gyn_problems', label: 'Gynaecological problems', type: 'multiselect', options: ['None', 'Heavy periods', 'Painful periods', 'Fibroids', 'Infertility', 'Abnormal discharge', 'Previous caesarean section', 'Unknown'] },
  // Specialty audit batch 4b (O&G): gestation for any pregnant woman (drugs, imaging and surgery depend on it), and cervical screening (WHO 2021: HPV test or VIA from 30, from 25 with HIV).
  { id: 'gestation_weeks', label: 'If pregnant: gestation (completed weeks, by LMP or dating scan)', type: 'number', unit: 'weeks', showIf: { q: 'pregnancy_possible', in: ['Yes', 'Pregnancy confirmed'] } },
  { id: 'cervical_screen', label: 'Last cervical screening (HPV test, VIA or smear)', type: 'select', options: ['Within 3–5 years — normal', 'Abnormal, not yet treated', 'Over 5 years ago', 'Never screened', 'Not yet eligible', 'Unknown'], redFlags: ['Abnormal, not yet treated'] },
];

/** Review of systems: each symptom present / absent / not asked. */
export const ROS: Array<{ system: string; symptoms: string[] }> = [
  // Symptoms appended in the specialty audit batch 4a (existing names unchanged: saved answers use them).
  { system: 'General', symptoms: ['Fever', 'Weight loss', 'Night sweats', 'Fatigue', 'Loss of appetite', 'Heat / cold intolerance'] },
  { system: 'Cardiovascular', symptoms: ['Chest pain', 'Palpitations', 'Leg swelling', 'Orthopnoea', 'Fainting', 'Breathless on exertion'] },
  { system: 'Respiratory', symptoms: ['Cough', 'Breathlessness', 'Wheeze', 'Coughing blood'] },
  { system: 'Gastrointestinal', symptoms: ['Abdominal pain', 'Vomiting', 'Diarrhoea', 'Constipation', 'Blood in stool', 'Jaundice', 'Heartburn'] },
  { system: 'Genitourinary', symptoms: ['Painful urination', 'Frequency', 'Blood in urine', 'Reduced urine', 'Frothy urine'] },
  { system: 'Endocrine', symptoms: ['Excessive thirst', 'Passing a lot of urine'] },
  { system: 'Neurological', symptoms: ['Headache', 'Weakness', 'Numbness', 'Fits', 'Visual disturbance', 'Neck stiffness'] },
  { system: 'Musculoskeletal', symptoms: ['Joint pain', 'Back pain', 'Stiffness', 'Joint swelling'] },
  { system: 'Skin', symptoms: ['Rash', 'Itching', 'Other wounds', 'Easy bruising', 'Bleeding gums / nose'] },
  { system: 'Psychological', symptoms: ['Low mood', 'Anxiety', 'Poor sleep'] },
];

export const DRUG_ROUTES = ['Oral', 'IV', 'IM', 'SC', 'Topical', 'Inhaled', 'Rectal', 'Sublingual', 'Other'];
export const DRUG_FREQUENCIES = ['Once daily', 'Twice daily', 'Three times daily', 'Four times daily', 'At night', 'Weekly', 'As needed', 'Stat', 'Other'];
export const DRUG_ADHERENCE = ['Taking as prescribed', 'Missing doses', 'Stopped by self', 'Not started', 'Unknown'];
/** Medicines that change surgical / wound management — prompted explicitly. */
export const HIGH_RISK_DRUG_CLASSES = ['Anticoagulant (warfarin, rivaroxaban, heparin)', 'Antiplatelet (aspirin, clopidogrel)', 'Corticosteroid', 'Immunosuppressant', 'Chemotherapy', 'Insulin', 'Herbal / traditional preparation', 'Oral contraceptive / HRT',
  // Specialty audit batch 4a: medicines that change medical and perioperative decisions.
  'NSAID taken regularly', 'SGLT2 inhibitor (dapagliflozin, empagliflozin)', 'Sulfonylurea (glibenclamide, gliclazide)', 'Antiretroviral therapy', 'Antiseizure medicine', 'Anti-TB treatment', 'Antithyroid drug / levothyroxine', 'ACE inhibitor / ARB / diuretic', 'Hydroxyurea'];
export const COMMON_ALLERGENS = ['Penicillin', 'Amoxicillin / ampicillin', 'Cephalosporin', 'Sulfonamide (sulfa)', 'Chloroquine', 'Quinine', 'Artemether / lumefantrine', 'NSAID / aspirin', 'Diclofenac', 'Ibuprofen', 'Metronidazole', 'Ciprofloxacin', 'Tramadol', 'Codeine', 'Morphine', 'Pentazocine', 'Latex', 'Iodine / povidone-iodine', 'Chlorhexidine', 'Adhesive plaster', 'Contrast media', 'Local anaesthetic', 'Egg', 'Groundnut / peanut', 'Seafood', 'Other'];
export const ALLERGY_REACTIONS = ['Rash / itching', 'Hives (urticaria)', 'Swelling of face / lips (angioedema)', 'Difficulty breathing', 'Anaphylaxis', 'Stevens–Johnson / skin peeling', 'Vomiting / diarrhoea', 'Unknown', 'Other'];
export const ALLERGY_SEVERITY = ['Mild', 'Moderate', 'Severe / life-threatening', 'Unknown'];
export const ALLERGY_CERTAINTY = ['Confirmed', 'Likely', 'Uncertain / reported only'];
