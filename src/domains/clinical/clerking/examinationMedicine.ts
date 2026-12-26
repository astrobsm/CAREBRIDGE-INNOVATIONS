/**
 * Internal medicine examination sections (specialty audit batch 4a,
 * 30 Nov 2026): the cardiovascular system in detail (JVP, apex, murmurs,
 * oedema grade, arm BP difference, ECG and the HEART / CHA2DS2-VASc / Wells
 * scores), the respiratory system and chest X-ray (CURB-65, asthma severity,
 * tension pneumothorax), the medical abdomen (stigmata of chronic liver
 * disease, spleen, ascites, encephalopathy, Child–Pugh / MELD), neurology
 * (GCS by component, FAST / ROSIER / NIHSS, cranial nerves, plantars,
 * meningism), haematology, rheumatology (joint counts, Schober), infection and
 * tropical signs (severe malaria criteria, Lassa signs, tetanus, rabies, HIV),
 * the acutely ill patient (NEWS2, qSOFA, lactate, gas, ketones, potassium,
 * toxidromes, anaphylaxis), thyroid / adrenal signs and the medical
 * pre-operative assessment.
 *
 * Same contract as examination.ts: every finding offers "Not examined";
 * nothing is pre-filled as normal; ids are new, never renamed.
 *
 * Sources: Macleod's Clinical Examination 15th ed. (2023); RCP NEWS2 (2017);
 * Sepsis-3 / qSOFA (Singer M et al. JAMA 2016); CURB-65 (Lim WS et al. Thorax
 * 2003); BTS / SIGN asthma (2019) and GINA 2024 severity; HEART score (Six AJ
 * et al. Neth Heart J 2008); CHA2DS2-VASc (Lip GY et al. Chest 2010); Wells PE
 * (Wells PS et al. Thromb Haemost 2000) and PERC (Kline JA 2004); ROSIER
 * (Nor AM et al. Lancet Neurol 2005); NIHSS; Child–Pugh and MELD; West Haven
 * encephalopathy grades; WHO severe malaria criteria (WHO malaria guidelines
 * 2023); NCDC Lassa fever case definition; Ablett tetanus severity; DAS28;
 * modified Schober test; RCRI (Lee TH et al. Circulation 1999); STOP-BANG.
 */
import type { ExamSection, Question } from './types';
import { egfrAnswer } from '../../renal/egfr';

const NE = 'Not examined';
const sel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'select', options: [...options, NE], ...extra });
const multi = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'multiselect', options: [...options, NE], ...extra });
const num = (id: string, label: string, unit: string): Question => ({ id, label, type: 'number', unit });

export const MEDICINE_EXAM_SECTIONS: Record<string, ExamSection> = {
  cvs_med: { id: 'cvs_med', title: 'Cardiovascular — detailed examination, ECG and scores', questions: [
    sel('cvx_rhythm', 'Pulse rhythm', ['Regular', 'Irregularly irregular (AF?)', 'Regularly irregular / ectopics', 'Slow and regular (heart block?)']),
    sel('cvx_arm_bp', 'BP in both arms', ['Within 20 mmHg', 'Over 20 mmHg difference', 'Pulse absent / weak in one arm'], { redFlags: ['Over 20 mmHg difference', 'Pulse absent / weak in one arm'] }),
    sel('cvx_pulsus', 'Pulsus paradoxus / low-volume pulse with a raised JVP', ['No', 'Yes'], { redFlags: ['Yes'] }),
    num('cvx_jvp_cm', 'JVP above the sternal angle', 'cm'),
    sel('cvx_apex', 'Apex beat', ['5th intercostal space, mid-clavicular', 'Displaced laterally (dilated heart)', 'Heaving (LVH / pressure)', 'Tapping (mitral stenosis)', 'Not palpable']),
    sel('cvx_heave', 'Parasternal heave / palpable P2 (right heart strain)', ['No', 'Yes']),
    multi('cvx_sounds', 'Heart sounds', ['S1 S2 normal', 'S3 (third sound)', 'S4', 'Loud P2', 'Muffled / distant', 'Pericardial rub', 'Mechanical valve clicks'], { redFlags: ['Muffled / distant'] }),
    sel('cvx_murmur', 'Murmur', ['None', 'Ejection systolic, aortic area → carotids (aortic stenosis)', 'Pansystolic, apex → axilla (mitral regurgitation)', 'Mid-diastolic, apex (mitral stenosis)', 'Early diastolic, left sternal edge (aortic regurgitation)', 'Pansystolic, left sternal edge (TR / VSD)', 'Flow murmur (anaemia, pregnancy, fever)', 'New murmur with fever']),
    sel('cvx_murmur_grade', 'Murmur grade (Levine)', ['1–2/6', '3/6', '4/6 or more (thrill)']),
    sel('cvx_oedema_grade', 'Pitting oedema', ['None', 'Ankles', 'To mid-shin', 'To knees', 'Thighs / sacrum', 'Anasarca with ascites']),
    multi('cvx_ie_signs', 'Endocarditis signs', ['None', 'Splinter haemorrhages', 'Janeway lesions / Osler nodes', 'Roth spots', 'Clubbing', 'Splenomegaly'], { redFlags: ['Splinter haemorrhages', 'Janeway lesions / Osler nodes', 'Roth spots'] }),
    sel('cvx_ecg', 'ECG', ['Not done', 'Normal sinus rhythm', 'ST elevation / new LBBB (STEMI)', 'ST depression / T inversion (ischaemia)', 'Atrial fibrillation / flutter', 'Narrow-complex tachycardia (SVT)', 'Broad-complex tachycardia', 'Complete / second-degree heart block', 'Left ventricular hypertrophy', 'Low voltage / electrical alternans', 'Peaked T, wide QRS (hyperkalaemia)', 'Right heart strain (S1Q3T3, RBBB)', 'Long QT'],
      { redFlags: ['ST elevation / new LBBB (STEMI)', 'Broad-complex tachycardia', 'Complete / second-degree heart block', 'Low voltage / electrical alternans', 'Peaked T, wide QRS (hyperkalaemia)'] }),
    sel('cvx_troponin', 'Troponin', ['Not done', 'Normal (below the 99th centile)', 'Raised', 'Raised and rising']),
    num('cvx_heart_score', 'HEART score (0–10; 0–3 low, 4–6 moderate, 7–10 high)', ''),
    num('cvx_cha2ds2vasc', 'CHA₂DS₂-VASc (AF stroke risk)', ''),
    num('cvx_wells_pe', 'Wells PE score', ''),
    sel('cvx_perc', 'PERC rule (age under 50, HR under 100, SpO₂ 95% or more, no haemoptysis, oestrogen, previous VTE, surgery / trauma, unilateral leg swelling)', ['All 8 negative (PE excluded if pre-test probability low)', 'One or more positive']),
    sel('cvx_echo', 'Echocardiogram', ['Not done', 'Normal', 'Reduced ejection fraction (under 40%)', 'Mildly reduced (41–49%)', 'Preserved EF with diastolic dysfunction', 'Pericardial effusion', 'Tamponade physiology', 'Severe valve disease', 'Dilated right ventricle', 'Vegetation']),
    num('cvx_ef', 'Ejection fraction', '%'),
  ] },
  resp_med: { id: 'resp_med', title: 'Respiratory — detailed examination, chest X-ray and scores', questions: [
    sel('rsx_speech', 'Speech', ['Full sentences', 'Phrases', 'Words only', 'Cannot speak'], { redFlags: ['Words only', 'Cannot speak'] }),
    sel('rsx_trachea', 'Trachea', ['Central', 'Deviated away from the abnormal side (effusion / tension)', 'Pulled towards (collapse / fibrosis)']),
    sel('rsx_tension', 'Tension pneumothorax signs (hyper-resonant, absent breath sounds, tracheal shift, hypotension)', ['No', 'Yes'], { redFlags: ['Yes'] }),
    sel('rsx_vocal', 'Vocal resonance / tactile fremitus', ['Normal', 'Increased (consolidation)', 'Reduced (effusion / pneumothorax)']),
    multi('rsx_zone', 'Abnormal zone', ['Right upper', 'Right middle / lower', 'Left upper', 'Left lower', 'Bilateral bases', 'Diffuse']),
    sel('rsx_crackles', 'Crackles', ['None', 'Coarse, localised (pneumonia / bronchiectasis)', 'Fine, bibasal, end-inspiratory (oedema / fibrosis)']),
    num('rsx_pefr_pct', 'Peak flow, % of best or predicted', '%'),
    sel('rsx_asthma_severity', 'Asthma attack severity (BTS / GINA)', ['Not asthma', 'Moderate (PEF over 50%)', 'Acute severe (PEF 33–50%, RR 25 or more, HR 110 or more, cannot complete sentences)', 'Life-threatening (PEF under 33%, SpO₂ under 92%, silent chest, cyanosis, exhaustion, confusion)'],
      { redFlags: ['Acute severe (PEF 33–50%, RR 25 or more, HR 110 or more, cannot complete sentences)', 'Life-threatening (PEF under 33%, SpO₂ under 92%, silent chest, cyanosis, exhaustion, confusion)'] }),
    sel('rsx_cxr', 'Chest X-ray', ['Not done', 'Normal', 'Lobar / patchy consolidation', 'Pleural effusion', 'Pneumothorax', 'Upper-lobe cavitation / fibrosis (TB)', 'Miliary shadowing', 'Bilateral diffuse interstitial shadowing (PCP / ARDS)', 'Pulmonary oedema / cardiomegaly', 'Globular heart (effusion)', 'Mass / hilar enlargement', 'Hyperinflation (COPD)', 'New infiltrate in sickle cell disease'],
      { redFlags: ['Pneumothorax', 'Miliary shadowing', 'Mass / hilar enlargement', 'New infiltrate in sickle cell disease'] }),
    num('rsx_curb65', 'CURB-65 (0–5)', ''),
    num('rsx_pao2', 'PaO₂ on the gas (state oxygen)', 'kPa'),
    num('rsx_paco2', 'PaCO₂', 'kPa'),
    sel('rsx_desaturation', 'SpO₂ falls by 4% or more on walking (PCP / ILD)', ['No', 'Yes', 'Not tested']),
    sel('rsx_sputum_tb', 'Sputum GeneXpert / AFB', ['Not sent', 'Pending', 'MTB detected, rifampicin sensitive', 'MTB detected, rifampicin resistant', 'Negative']),
  ] },
  abdo_med: { id: 'abdo_med', title: 'Abdomen — medical signs (liver, spleen, ascites)', questions: [
    multi('abm_stigmata', 'Stigmata of chronic liver disease', ['None', 'Spider naevi', 'Palmar erythema', 'Leuconychia', 'Gynaecomastia / testicular atrophy', 'Caput medusae', 'Parotid enlargement', 'Dupuytren / clubbing']),
    sel('abm_asterixis', 'Flap (asterixis)', ['Absent', 'Present'], { redFlags: ['Present'] }),
    sel('abm_encephalopathy', 'Encephalopathy (West Haven)', ['None', 'Grade 1 (sleep reversal, mild confusion)', 'Grade 2 (drowsy, disoriented, flap)', 'Grade 3 (stuporous, rousable)', 'Grade 4 (coma)'], { redFlags: ['Grade 2 (drowsy, disoriented, flap)', 'Grade 3 (stuporous, rousable)', 'Grade 4 (coma)'] }),
    sel('abm_liver', 'Liver', ['Not palpable', 'Smooth, tender (hepatitis, congestion, abscess)', 'Smooth, non-tender', 'Hard, irregular / nodular (cirrhosis, HCC)', 'Shrunken (percussion)', 'Bruit over the liver']),
    num('abm_liver_cm', 'Liver edge below the costal margin', 'cm'),
    sel('abm_spleen', 'Spleen', ['Not palpable', 'Just palpable', 'Moderate (to the umbilicus)', 'Massive (beyond the umbilicus)', 'Rapidly enlarging with falling Hb (sequestration?)'], { redFlags: ['Rapidly enlarging with falling Hb (sequestration?)'] }),
    sel('abm_ascites', 'Ascites', ['None', 'Mild (ultrasound only)', 'Moderate (shifting dullness)', 'Tense'], { redFlags: ['Tense'] }),
    sel('abm_ascites_tap', 'Ascitic tap', ['Not done', 'Neutrophils 250/mm³ or more (SBP)', 'Neutrophils under 250', 'SAAG 11 g/L or more (portal hypertension)', 'SAAG under 11 (TB, malignancy, nephrotic)', 'Bloody / malignant cells'], { redFlags: ['Neutrophils 250/mm³ or more (SBP)'] }),
    num('abm_bilirubin', 'Bilirubin', 'µmol/L'),
    num('abm_inr', 'INR', ''),
    num('abm_albumin', 'Albumin', 'g/L'),
    sel('abm_child_pugh', 'Child–Pugh class', ['Not calculated', 'A (5–6)', 'B (7–9)', 'C (10–15)'], { redFlags: ['C (10–15)'] }),
    num('abm_meld', 'MELD score', ''),
    sel('abm_hepb', 'Hepatitis B / C tests', ['Not done', 'HBsAg negative', 'HBsAg positive', 'Anti-HCV positive', 'Both positive']),
  ] },
  neuro_med: { id: 'neuro_med', title: 'Neurology — GCS, stroke scales, cranial nerves, meningism', questions: [
    num('nmx_gcs_e', 'GCS eye (1–4)', ''),
    num('nmx_gcs_v', 'GCS verbal (1–5)', ''),
    num('nmx_gcs_m', 'GCS motor (1–6)', ''),
    sel('nmx_pupils', 'Pupils', ['Equal, reactive', 'Pinpoint (opioid / organophosphate / pontine)', 'Dilated, both', 'Unequal — one dilated (third nerve / herniation)'], { redFlags: ['Unequal — one dilated (third nerve / herniation)'] }),
    sel('nmx_fast', 'FAST positive', ['No', 'Yes'], { redFlags: ['Yes'] }),
    num('nmx_rosier', 'ROSIER score (over 0 = stroke likely)', ''),
    num('nmx_nihss', 'NIHSS', ''),
    sel('nmx_speech', 'Speech', ['Normal', 'Dysarthria (slurred)', 'Expressive dysphasia', 'Receptive dysphasia', 'Mute']),
    sel('nmx_visual_field', 'Visual fields', ['Full', 'Homonymous hemianopia', 'Monocular loss', 'Bitemporal']),
    multi('nmx_cranial', 'Cranial nerves', ['Normal', 'Third nerve palsy (ptosis, down and out, dilated pupil)', 'Sixth nerve palsy', 'Facial — upper motor neurone (forehead spared)', 'Facial — lower motor neurone', 'Bulbar (dysphagia, dysarthria, weak cough)', 'Bilateral ptosis / ophthalmoplegia (neurotoxic envenoming, myasthenia, botulism)'],
      { redFlags: ['Third nerve palsy (ptosis, down and out, dilated pupil)', 'Bulbar (dysphagia, dysarthria, weak cough)', 'Bilateral ptosis / ophthalmoplegia (neurotoxic envenoming, myasthenia, botulism)'] }),
    sel('nmx_plantars', 'Plantar responses', ['Flexor both', 'Extensor one side', 'Extensor both', 'Mute']),
    sel('nmx_reflexes', 'Reflexes', ['Normal', 'Brisk on one side', 'Brisk throughout', 'Absent / reduced (GBS, neuropathy)']),
    sel('nmx_kernig', 'Kernig / Brudzinski sign', ['Negative', 'Positive'], { redFlags: ['Positive'] }),
    sel('nmx_fundi', 'Fundi', ['Not seen', 'Normal', 'Papilloedema', 'Hypertensive retinopathy (haemorrhages / exudates)', 'Malarial retinopathy (whitening)', 'Diabetic retinopathy'], { redFlags: ['Papilloedema'] }),
    sel('nmx_seizure_now', 'Seizure activity', ['None', 'Seizure now, under 5 minutes', 'Over 5 minutes / repeated without recovery (status epilepticus)'], { redFlags: ['Over 5 minutes / repeated without recovery (status epilepticus)'] }),
    sel('nmx_ct', 'CT head', ['Not done', 'Normal', 'Infarct', 'Intracerebral haemorrhage', 'Subarachnoid blood', 'Ring-enhancing lesion(s)', 'Mass / oedema / midline shift', 'Hydrocephalus']),
    sel('nmx_csf', 'Lumbar puncture / CSF', ['Not done', 'Normal', 'Turbid, neutrophils, low glucose (bacterial)', 'Lymphocytic, low glucose, high protein (TB / fungal)', 'Lymphocytic, normal glucose (viral)', 'Cryptococcal antigen / India ink positive', 'Xanthochromia / blood (SAH)', 'High opening pressure']),
  ] },
  haem_exam: { id: 'haem_exam', title: 'Haematology — bleeding, nodes and blood results', questions: [
    multi('hmx_bleeding', 'Bleeding signs', ['None', 'Petechiae', 'Purpura / ecchymoses', 'Gum / mucosal bleeding', 'Oozing from cannula / injection sites', 'Conjunctival haemorrhage', 'Haemarthrosis'],
      { redFlags: ['Purpura / ecchymoses', 'Oozing from cannula / injection sites'] }),
    multi('hmx_nodes', 'Lymph node regions enlarged', ['None', 'Cervical', 'Supraclavicular', 'Axillary', 'Inguinal', 'Generalised (2 or more non-contiguous regions)']),
    sel('hmx_node_character', 'Nodes', ['Not palpable', 'Small, soft, mobile', 'Rubbery, painless (lymphoma)', 'Matted / fluctuant (TB)', 'Hard, fixed (metastatic)']),
    sel('hmx_bone_tender', 'Sternal / bone tenderness', ['No', 'Yes']),
    sel('hmx_sickle_signs', 'Sickle cell signs', ['None', 'Frontal bossing / maxillary hyperplasia', 'Leg ulcer', 'Priapism', 'Hip held / painful (AVN)', 'Jaundice deeper than baseline']),
    num('hmx_hb', 'Haemoglobin', 'g/dL'),
    num('hmx_platelets', 'Platelets', '×10⁹/L'),
    num('hmx_wbc', 'White cell count', '×10⁹/L'),
    sel('hmx_retic', 'Reticulocytes', ['Not done', 'Raised (haemolysis / bleeding response)', 'Normal', 'Low (aplastic crisis / marrow failure)']),
    sel('hmx_film', 'Blood film', ['Not done', 'Microcytic hypochromic', 'Macrocytic / hypersegmented', 'Sickle cells / target cells', 'Fragmented red cells (DIC, TTP)', 'Blasts', 'Malaria parasites', 'Normal']),
    sel('hmx_20wbct', '20-minute whole-blood clotting test', ['Not done', 'Clotted', 'Not clotted'], { redFlags: ['Not clotted'] }),
    sel('hmx_coag', 'Clotting screen', ['Not done', 'Normal', 'Prolonged PT / INR', 'Prolonged APTT only', 'DIC pattern (prolonged PT and APTT, low fibrinogen, low platelets)']),
  ] },
  rheum_exam: { id: 'rheum_exam', title: 'Rheumatology — joints, spine and skin', questions: [
    num('rhx_tender', 'Tender joint count (28)', ''),
    num('rhx_swollen', 'Swollen joint count (28)', ''),
    sel('rhx_pattern', 'Pattern of synovitis', ['None', 'Symmetrical small joints (MCP, PIP, wrist)', 'Asymmetrical large-joint oligoarthritis', 'Single hot joint', 'DIP joints ± nail pitting', 'Axial']),
    multi('rhx_deformity', 'Deformities', ['None', 'Ulnar deviation', 'Swan neck / boutonnière', 'Z-thumb', 'Heberden / Bouchard nodes', 'Tophi', 'Rheumatoid nodules']),
    num('rhx_schober', 'Modified Schober (increase on forward flexion; under 5 cm reduced)', 'cm'),
    sel('rhx_enthesitis', 'Enthesitis / dactylitis', ['None', 'Achilles / plantar fascia', 'Sausage digit', 'Both']),
    multi('rhx_skin', 'Skin and mucosa', ['None', 'Malar rash', 'Discoid lesions', 'Oral ulcers', 'Non-scarring alopecia', 'Psoriasis', 'Vasculitic rash / digital ulcers', 'Raynaud / digital pitting', 'Skin thickening']),
    num('rhx_das28', 'DAS28 (if ESR / CRP known)', ''),
    sel('rhx_serology', 'Serology', ['Not done', 'RF / anti-CCP positive', 'ANA positive', 'Anti-dsDNA positive / low complement', 'HLA-B27 positive', 'All negative']),
    sel('rhx_urate', 'Serum urate', ['Not done', 'Under 360 µmol/L', '360 µmol/L or more']),
    sel('rhx_aspirate', 'Joint aspirate', ['Not done', 'Negatively birefringent needles (gout)', 'Positively birefringent rhomboids (CPPD)', 'Turbid, organisms / high white cells (septic)', 'Inflammatory, no crystals or organisms']),
  ] },
  infect_exam: { id: 'infect_exam', title: 'Infection and tropical signs', questions: [
    sel('ifx_malaria_test', 'Malaria RDT / blood film', ['Not done', 'Negative', 'Positive — falciparum', 'Positive — non-falciparum', 'Positive — parasitaemia over 10%']),
    multi('ifx_severe_malaria', 'WHO severe malaria features', ['None', 'Impaired consciousness (GCS under 11)', 'Prostration', 'Multiple convulsions', 'Acidosis / deep breathing', 'Hypoglycaemia (under 2.2 mmol/L)', 'Severe anaemia (Hb under 7 g/dL adults)', 'Kidney injury (creatinine over 265 µmol/L)', 'Jaundice with parasitaemia over 100 000/µL', 'Pulmonary oedema / SpO₂ under 92%', 'Significant bleeding', 'Shock', 'Hyperparasitaemia over 10%'],
      { redFlags: ['Impaired consciousness (GCS under 11)', 'Prostration', 'Multiple convulsions', 'Acidosis / deep breathing', 'Hypoglycaemia (under 2.2 mmol/L)', 'Severe anaemia (Hb under 7 g/dL adults)', 'Kidney injury (creatinine over 265 µmol/L)', 'Jaundice with parasitaemia over 100 000/µL', 'Pulmonary oedema / SpO₂ under 92%', 'Significant bleeding', 'Shock', 'Hyperparasitaemia over 10%'] }),
    multi('ifx_vhf_signs', 'Viral haemorrhagic fever (Lassa) signs', ['None', 'Exudative pharyngitis', 'Conjunctival injection / haemorrhage', 'Facial / neck oedema', 'Mucosal bleeding', 'Bleeding from puncture sites', 'Hypotension / shock'],
      { redFlags: ['Facial / neck oedema', 'Mucosal bleeding', 'Bleeding from puncture sites', 'Hypotension / shock'] }),
    multi('ifx_rash', 'Rash on examination', ['None', 'Non-blanching petechiae / purpura', 'Maculopapular', 'Vesicular', 'Rose spots', 'Eschar', 'Urticaria']),
    multi('ifx_hiv_signs', 'HIV-associated signs', ['None', 'Oral candida', 'Oral hairy leukoplakia', 'Wasting', 'Kaposi sarcoma lesions', 'Herpes zoster scar', 'Papular pruritic eruption', 'Generalised lymphadenopathy']),
    sel('ifx_hiv_test', 'HIV test today', ['Not done', 'Negative', 'Reactive — confirmed per national algorithm', 'Reactive — awaiting confirmation', 'Declined']),
    sel('ifx_crag', 'Serum cryptococcal antigen (CD4 under 200)', ['Not done', 'Negative', 'Positive']),
    sel('ifx_tb_lam', 'Urine TB-LAM (advanced HIV)', ['Not done', 'Negative', 'Positive']),
    multi('ifx_tetanus', 'Tetanus signs', ['None', 'Trismus', 'Risus sardonicus', 'Neck / back rigidity, opisthotonus', 'Board-like abdomen', 'Generalised spasms', 'Spatula test positive (bites the spatula)', 'Autonomic instability (labile BP / HR, sweating)'],
      { redFlags: ['Trismus', 'Generalised spasms', 'Spatula test positive (bites the spatula)', 'Autonomic instability (labile BP / HR, sweating)'] }),
    multi('ifx_rabies', 'Rabies signs', ['None', 'Hydrophobia', 'Aerophobia', 'Agitation / hypersalivation', 'Ascending paralysis'], { redFlags: ['Hydrophobia', 'Aerophobia', 'Agitation / hypersalivation', 'Ascending paralysis'] }),
    sel('ifx_typhoid_test', 'Blood / stool culture for Salmonella Typhi (Widal not diagnostic)', ['Not done', 'Pending', 'Positive', 'Negative']),
    sel('ifx_lassa_pcr', 'Lassa fever PCR (NCDC reference laboratory)', ['Not sent', 'Sent — awaiting', 'Positive', 'Negative']),
  ] },
  acute_med: { id: 'acute_med', title: 'Acutely ill patient — early-warning scores, gas and toxidromes', questions: [
    num('cc_news2', 'NEWS2 score (5 or more, or 3 in one parameter = urgent review; 7 or more = emergency)', ''),
    num('cc_qsofa', 'qSOFA (RR 22 or more, altered mentation, SBP 100 or less) 0–3', ''),
    num('cc_lactate', 'Lactate', 'mmol/L'),
    sel('cc_shock', 'Shock', ['No shock', 'Hypovolaemic', 'Septic / distributive', 'Cardiogenic', 'Obstructive (PE, tamponade, tension)', 'Anaphylactic'], { redFlags: ['Hypovolaemic', 'Septic / distributive', 'Cardiogenic', 'Obstructive (PE, tamponade, tension)', 'Anaphylactic'] }),
    num('cc_urine_ml_kg_h', 'Urine output', 'mL/kg/h'),
    num('cc_ph', 'pH (venous or arterial)', ''),
    num('cc_bicarb', 'Bicarbonate', 'mmol/L'),
    num('cc_ketones', 'Capillary ketones', 'mmol/L'),
    num('cc_potassium', 'Potassium', 'mmol/L'),
    num('cc_sodium', 'Sodium', 'mmol/L'),
    num('cc_creatinine', 'Creatinine', 'µmol/L'),
    num('cc_osmolality', 'Serum osmolality (measured or 2Na + glucose + urea)', 'mOsm/kg'),
    sel('cc_kussmaul', 'Breathing', ['Normal', 'Deep, sighing (Kussmaul — acidosis)', 'Slow / shallow (opioid, exhaustion)', 'Laboured, grunting'], { redFlags: ['Deep, sighing (Kussmaul — acidosis)', 'Slow / shallow (opioid, exhaustion)'] }),
    sel('cc_toxidrome', 'Toxidrome', ['None', 'Cholinergic (salivation, sweating, small pupils, bradycardia, fasciculations, bronchorrhoea)', 'Opioid (pinpoint pupils, RR under 10, drowsy)', 'Anticholinergic (hot, dry, dilated pupils, delirium, retention)', 'Sympathomimetic (agitation, sweating, dilated pupils, tachycardia)', 'Sedative-hypnotic'],
      { redFlags: ['Cholinergic (salivation, sweating, small pupils, bradycardia, fasciculations, bronchorrhoea)', 'Opioid (pinpoint pupils, RR under 10, drowsy)', 'Anticholinergic (hot, dry, dilated pupils, delirium, retention)', 'Sympathomimetic (agitation, sweating, dilated pupils, tachycardia)'] }),
    num('cc_paracetamol_level', 'Paracetamol level (state hours after ingestion)', 'mg/L'),
    multi('cc_anaphylaxis', 'Anaphylaxis features (airway, breathing, circulation with skin / mucosal change)', ['None', 'Airway swelling / stridor', 'Wheeze / SpO₂ falling', 'Hypotension / collapse', 'Urticaria / angioedema'],
      { redFlags: ['Airway swelling / stridor', 'Wheeze / SpO₂ falling', 'Hypotension / collapse'] }),
    sel('cc_postural', 'Postural BP drop (20 systolic or symptoms on standing)', ['No', 'Yes', 'Not tested (too unwell)']),
  ] },
  endo_exam: { id: 'endo_exam', title: 'Endocrine — thyroid status, adrenal and diabetic signs', questions: [
    multi('enx_hyper_signs', 'Hyperthyroid signs', ['None', 'Fine tremor', 'Warm, sweaty palms', 'Lid lag / lid retraction', 'Exophthalmos', 'Pretibial myxoedema', 'Proximal weakness']),
    multi('enx_hypo_signs', 'Hypothyroid signs', ['None', 'Slow-relaxing reflexes', 'Dry skin / coarse hair', 'Bradycardia', 'Puffy face / non-pitting oedema', 'Hoarse voice']),
    sel('enx_tfts', 'Thyroid function', ['Not done', 'Normal', 'TSH suppressed, high free T4 / T3', 'TSH high, low free T4', 'TSH high, normal free T4 (subclinical)']),
    num('enx_burch', 'Burch–Wartofsky score (45 or more = thyroid storm likely)', ''),
    multi('enx_adrenal', 'Adrenal signs', ['None', 'Buccal / palmar-crease pigmentation', 'Postural hypotension', 'Cushingoid (moon face, striae, proximal weakness)']),
    sel('enx_acanthosis', 'Acanthosis nigricans / central obesity', ['No', 'Yes']),
    num('enx_hba1c', 'HbA1c', 'mmol/mol'),
    sel('enx_feet', 'Diabetic foot screen', ['Normal', 'Loss of protective sensation', 'Absent foot pulses', 'Deformity / callus', 'Active ulcer — see the wound examination']),
  ] },
  periop_med: { id: 'periop_med', title: 'Medical pre-operative assessment', questions: [
    sel('pmx_asa', 'ASA grade', ['I', 'II', 'III', 'IV', 'V'], { redFlags: ['IV', 'V'] }),
    num('pmx_rcri', 'RCRI (0–6)', ''),
    num('pmx_stopbang', 'STOP-BANG (0–8; 5 or more = high OSA risk)', ''),
    num('pmx_hb', 'Haemoglobin', 'g/dL'),
    num('pmx_creatinine', 'Creatinine', 'µmol/L'),
    {
      ...num('pmx_egfr', 'eGFR', 'mL/min/1.73m²'),
      hint: 'Fills in from the creatinine (CKD-EPI 2021; under 18, bedside Schwartz with the height from the vitals). Type the lab\'s eGFR to use it instead; clear it to go back to the calculated figure.',
      derive: (a, ctx) => egfrAnswer(typeof a.pmx_creatinine === 'number' ? a.pmx_creatinine : Number(a.pmx_creatinine) || null, 'umol/L', ctx),
      deriveRefill: true,
    },
    num('pmx_hba1c', 'HbA1c (mmol/mol; over 69 = optimise before elective surgery)', 'mmol/mol'),
    num('pmx_bp', 'Clinic systolic BP', 'mmHg'),
    num('pmx_bp_dia', 'Clinic diastolic BP', 'mmHg'),
    sel('pmx_ecg', 'ECG before surgery', ['Not indicated', 'Normal', 'Abnormal — reviewed', 'Not yet done']),
    sel('pmx_fitness', 'Medical fitness', ['Fit to proceed', 'Fit with specific precautions (see plan)', 'Optimise first — defer elective surgery', 'Unfit — discuss with the anaesthetist / patient']),
  ] },
};
