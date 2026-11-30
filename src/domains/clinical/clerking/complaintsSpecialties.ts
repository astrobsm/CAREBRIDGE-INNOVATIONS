/**
 * Presenting complaints for the remaining specialties (specialty audit batch
 * 4b, 30 Nov 2026): paediatrics and the newborn, obstetrics and gynaecology,
 * dermatology, psychiatry, ENT, ophthalmology, urology and oncology. Joined to
 * the catalogue in complaints.ts, searchable by the lay terms, abbreviations
 * and Nigerian usage clinicians type ("hot body", "PV bleeding", "PET",
 * "craze", "mkpuru mmiri", "catarrh", "Apollo", "prostate").
 *
 * The existing complaints ("Rash", "Eye problem", "Ear problem", "Sore
 * throat", "Low mood / anxiety", "Self-harm", "Blood in urine", "Scrotal
 * swelling", "Abnormal vaginal bleeding"…) keep their ids — saved clerkings
 * use them — and are extended at the end of this file.
 */
import type { Complaint } from './types';

const c = (
  id: string, label: string, system: string, modules: string[], exams: string[],
  differentials: string[] = [], synonyms: string[] = [],
): Complaint => ({ id, label, system, modules, exams, differentials, synonyms });

const PD = 'Paediatrics';
const NB = 'Newborn';
const OB = 'Obstetrics';
const GY = 'Gynaecology';
const SK = 'Skin';
const MH = 'Mental health';
const ENT = 'Ear, nose and throat';
const EYE = 'Eye';
const URO = 'Urology';
const ONC = 'Oncology';

export const SPECIALTY_COMPLAINTS: Complaint[] = [
  // ── Paediatrics ───────────────────────────────────────────────────────────
  c('child_fever', 'Fever in a child (IMCI danger signs / NICE traffic light)', PD, ['fever', 'paed_acute_hx'], ['paed_exam', 'general_extra'],
    ['malaria', 'severe_malaria', 'meningococcal_sepsis', 'meningitis', 'child_pneumonia', 'uti', 'measles', 'sepsis', 'kawasaki_disease', 'typhoid_fever', 'acute_haematogenous_osteomyelitis', 'septic_arthritis'],
    ['febrile child', 'hot body', 'child fever', 'pyrexia in a child', 'IMCI', 'sick child', 'feverish baby']),
  c('child_breathing', 'Child with cough or difficult breathing (pneumonia, bronchiolitis, asthma, croup)', PD, ['paed_acute_hx', 'paed_resp_hx'], ['paed_exam', 'resp'],
    ['child_pneumonia', 'bronchiolitis', 'acute_asthma_child', 'croup', 'epiglottitis', 'pertussis', 'diphtheria', 'tb', 'acute_chest_syndrome'],
    ['fast breathing', 'chest indrawing', 'catarrh and cough', 'bronchiolitis', 'croup', 'wheezy child', 'child asthma', 'whooping cough', 'difficult breathing child']),
  c('child_diarrhoea', 'Child with diarrhoea or vomiting — dehydration (WHO plan A / B / C)', PD, ['paed_acute_hx', 'paed_gi_hx'], ['paed_exam', 'general_extra', 'abdo'],
    ['dehydration_child', 'gastroenteritis', 'cholera_severe_dehydration', 'dysentery', 'intussusception', 'malaria', 'sam', 'uti'],
    ['running stomach', 'stooling', 'watery stool', 'gastroenteritis', 'dehydrated child', 'ORS', 'cholera']),
  c('child_convulsion', 'Child with a fit (febrile seizure, cerebral malaria, meningitis?)', PD, ['paed_acute_hx', 'paed_seizure_hx'], ['paed_exam', 'neuro'],
    ['febrile_seizure', 'status_epilepticus', 'severe_malaria', 'meningitis', 'meningococcal_sepsis', 'hypoglycaemia', 'epilepsy'],
    ['febrile convulsion', 'febrile fit', 'jerking', 'child fit', 'convulsion with fever', 'cerebral malaria']),
  c('child_malnutrition', 'Child thin, not growing or with swollen feet (acute malnutrition)', PD, ['paed_nutrition_hx', 'paed_acute_hx'], ['paed_exam'],
    ['sam', 'tb', 'hiv', 'dehydration_child', 'rickets'],
    ['malnutrition', 'kwashiorkor', 'marasmus', 'wasting', 'SAM', 'MUAC', 'failure to thrive', 'not growing']),
  c('child_sickle', 'Child with sickle cell disease — fever, swollen hands or feet, pallor or big spleen', PD, ['paed_acute_hx', 'sickle_hx'], ['paed_exam', 'haem_exam'],
    ['sickle_dactylitis', 'sickle_crisis', 'splenic_sequestration', 'aplastic_crisis', 'acute_chest_syndrome', 'sepsis', 'malaria', 'acute_haematogenous_osteomyelitis', 'stroke'],
    ['SS child', 'sickler child', 'hand foot syndrome', 'dactylitis', 'sickle cell child']),
  c('child_development', 'Delayed milestones / developmental concern', PD, ['paed_dev_hx'], ['paed_exam', 'neuro'],
    ['developmental_delay'],
    ['developmental delay', 'not walking', 'not talking', 'late milestones', 'cerebral palsy', 'regression', 'autism concern']),
  c('child_well', 'Well-child check — growth, development and immunisation (NPI)', PD, ['paed_nutrition_hx', 'paed_dev_hx'], ['paed_exam'],
    ['sam', 'developmental_delay'],
    ['immunisation', 'vaccination', 'missed vaccines', 'growth check', 'well baby', 'NPI', 'catch-up immunisation']),
  c('child_injury_concern', 'Injury in a child with a safeguarding concern (non-accidental injury?)', PD, ['injury'], ['general', 'local_wound'],
    ['child_maltreatment', 'nai_fracture', 'burn_nai', 'head_injury'],
    ['child abuse', 'NAI', 'non-accidental injury', 'safeguarding', 'child protection', 'maltreatment']),
  // ── Newborn ───────────────────────────────────────────────────────────────
  c('newborn_jaundice', 'Yellow newborn (neonatal jaundice)', NB, ['neonatal_hx'], ['neonate_exam'],
    ['neonatal_jaundice', 'biliary_atresia', 'neonatal_sepsis'],
    ['neonatal jaundice', 'yellow baby', 'NNJ', 'physiological jaundice', 'phototherapy', 'exchange transfusion', 'kernicterus']),
  c('sick_newborn', 'Unwell newborn — poor feeding, fever or cold, fits, fast breathing (neonatal sepsis?)', NB, ['neonatal_hx'], ['neonate_exam', 'paed_exam'],
    ['neonatal_sepsis', 'neonatal_jaundice', 'hypoglycaemia', 'meningitis', 'tetanus'],
    ['neonatal sepsis', 'sick baby', 'newborn not sucking', 'omphalitis', 'neonatal tetanus', 'PSBI']),

  // ── Obstetrics ────────────────────────────────────────────────────────────
  c('antenatal_review', 'Pregnant — antenatal review, dating and risk', OB, ['obstetric_hx'], ['obs_exam'],
    ['pre_eclampsia', 'placenta_praevia', 'pregnancy'],
    ['antenatal', 'ANC', 'booking', 'pregnancy check', 'EDD', 'gestational age', 'dating']),
  c('early_pregnancy_problem', 'Bleeding or pain in early pregnancy (miscarriage, ectopic, molar?)', OB, ['obstetric_hx', 'ob_acute_hx'], ['obs_exam', 'gyn_exam', 'abdo'],
    ['ectopic_pregnancy', 'miscarriage', 'septic_abortion', 'molar_pregnancy', 'retained_products', 'uti', 'gynaecological_pain'],
    ['threatened miscarriage', 'abortion', 'ectopic', 'bleeding in pregnancy', 'early pregnancy bleeding', 'incomplete abortion']),
  c('pregnancy_vomiting', 'Severe vomiting in pregnancy (hyperemesis?)', OB, ['obstetric_hx', 'ob_acute_hx'], ['obs_exam', 'general_extra'],
    ['hyperemesis_gravidarum', 'molar_pregnancy', 'uti', 'malaria', 'thyrotoxicosis', 'viral_hepatitis', 'dka'],
    ['hyperemesis', 'morning sickness', 'vomiting in pregnancy', 'HG']),
  c('late_pregnancy_bleeding', 'Bleeding in later pregnancy (after 20 weeks) — praevia, abruption, rupture?', OB, ['obstetric_hx', 'ob_acute_hx'], ['obs_exam'],
    ['placenta_praevia', 'placental_abruption', 'uterine_rupture', 'pre_eclampsia', 'preterm_labour'],
    ['APH', 'antepartum haemorrhage', 'placenta praevia', 'abruption', 'bleeding in late pregnancy']),
  c('pregnancy_hypertension', 'High BP, headache, swelling or fits in pregnancy (pre-eclampsia / eclampsia?)', OB, ['obstetric_hx', 'ob_acute_hx'], ['obs_exam', 'neuro'],
    ['pre_eclampsia', 'eclampsia', 'placental_abruption', 'severe_malaria', 'meningitis', 'epilepsy'],
    ['pre-eclampsia', 'PET', 'eclampsia', 'PIH', 'pregnancy-induced hypertension', 'HELLP', 'toxaemia']),
  c('preterm_labour_concern', 'Tightenings or leaking fluid before 37 weeks (preterm labour?)', OB, ['obstetric_hx', 'ob_acute_hx'], ['obs_exam'],
    ['preterm_labour', 'placental_abruption', 'uti', 'malaria'],
    ['preterm labour', 'PPROM', 'leaking liquor', 'premature labour']),
  c('postpartum_bleeding', 'Heavy bleeding after delivery (postpartum haemorrhage)', OB, ['postnatal_hx'], ['obs_exam', 'general_extra'],
    ['pph', 'retained_products', 'puerperal_sepsis', 'dic'],
    ['PPH', 'postpartum haemorrhage', 'bleeding after delivery', 'retained placenta']),
  c('postpartum_fever', 'Fever, smelly lochia or abdominal pain after delivery or miscarriage', OB, ['postnatal_hx', 'fever'], ['obs_exam', 'general_extra'],
    ['puerperal_sepsis', 'septic_abortion', 'retained_products', 'mastitis', 'uti', 'surgical_site_infection', 'malaria', 'pe'],
    ['puerperal sepsis', 'puerperal fever', 'endometritis', 'post-abortal sepsis', 'smelly lochia']),
  c('pregnant_surgery', 'Pregnant, or might be — surgery, medicines or imaging planned', OB, ['obstetric_hx'], ['obs_exam'],
    ['pregnancy'],
    ['pregnant patient for surgery', 'surgery in pregnancy', 'drugs in pregnancy', 'X-ray in pregnancy', 'teratogen']),

  // ── Gynaecology ───────────────────────────────────────────────────────────
  c('pelvic_pain_discharge', 'Lower abdominal pain with discharge or fever (PID?)', GY, ['gyn_hx', 'pain'], ['gyn_exam', 'abdo'],
    ['pid', 'ectopic_pregnancy', 'gynaecological_pain', 'appendicitis', 'uti', 'vaginitis', 'sti'],
    ['PID', 'pelvic infection', 'pelvic pain', 'salpingitis', 'tubo-ovarian abscess', 'staph']),
  c('heavy_periods', 'Heavy, painful or irregular periods (fibroids, PALM-COEIN)', GY, ['gyn_hx'], ['gyn_exam', 'general_extra'],
    ['uterine_fibroids', 'abnormal_uterine_bleeding', 'iron_deficiency_anaemia', 'endometrial_cancer', 'pcos', 'hypothyroidism', 'pregnancy'],
    ['menorrhagia', 'HMB', 'heavy menses', 'fibroid', 'dysmenorrhoea', 'irregular menses', 'AUB']),
  c('postmenopausal_bleeding', 'Bleeding after the menopause', GY, ['gyn_hx'], ['gyn_exam'],
    ['endometrial_cancer', 'cervical_cancer', 'ovarian_cancer', 'abnormal_uterine_bleeding'],
    ['PMB', 'postmenopausal bleeding', 'bleeding after menopause']),
  c('cervical_screening', 'Cervical cancer screening / bleeding after sex', GY, ['gyn_hx'], ['gyn_exam'],
    ['cervical_cancer', 'sti', 'vaginitis'],
    ['pap smear', 'VIA', 'HPV test', 'cervical screening', 'post-coital bleeding', 'cancer of the cervix']),
  c('pelvic_mass', 'Pelvic or lower abdominal mass in a woman (fibroid, ovarian mass?)', GY, ['gyn_hx'], ['gyn_exam', 'abdo'],
    ['uterine_fibroids', 'ovarian_cancer', 'pregnancy', 'gynaecological_pain'],
    ['ovarian cyst', 'ovarian mass', 'pelvic mass', 'big fibroid']),
  c('contraception', 'Contraception / family planning', GY, ['gyn_hx'], ['gyn_exam'],
    ['pregnancy'],
    ['family planning', 'FP', 'contraceptive', 'implant', 'IUD', 'IUCD', 'injectable', 'emergency contraception', 'postinor']),
  c('infertility', 'Difficulty conceiving (subfertility)', GY, ['gyn_hx'], ['gyn_exam'],
    ['subfertility', 'pcos', 'uterine_fibroids', 'pid'],
    ['infertility', 'subfertility', 'trying to conceive', 'no baby', 'childlessness', 'TTC']),

  // ── Dermatology ───────────────────────────────────────────────────────────
  c('chronic_rash', 'Itchy or scaly rash for weeks (eczema, psoriasis, fungal?)', SK, ['skin_rash', 'derm_hx'], ['derm_exam', 'local_skin_lesion'],
    ['eczema', 'psoriasis', 'tinea', 'scabies', 'seborrhoeic_dermatitis', 'pityriasis_versicolor', 'drug_eruption'],
    ['eczema', 'psoriasis', 'dermatitis', 'scaly skin', 'chronic itch', 'atopic dermatitis']),
  c('skin_patches', 'Ring-shaped, scaly, pale or dark patches (tinea, pityriasis versicolor, vitiligo, leprosy?)', SK, ['derm_hx'], ['derm_exam'],
    ['tinea', 'pityriasis_versicolor', 'vitiligo', 'leprosy', 'seborrhoeic_dermatitis'],
    ['ringworm', 'tinea', 'eczema marginatum', 'pityriasis versicolor', 'white patches', 'vitiligo', 'skin discolouration', 'craw craw']),
  c('night_itch', 'Itch worse at night, others at home itching (scabies?)', SK, ['skin_rash', 'derm_hx'], ['derm_exam'],
    ['scabies', 'eczema', 'onchocerciasis', 'papular_pruritic_eruption', 'urticaria'],
    ['scabies', 'craw-craw', 'itching at night', 'generalised itch']),
  c('crusted_sores', 'Crusted or weeping sores (impetigo?)', SK, ['derm_hx'], ['derm_exam', 'lymph'],
    ['impetigo', 'eczema', 'scabies', 'herpes_zoster'],
    ['impetigo', 'school sores', 'ecthyma', 'weeping sores']),
  c('drug_rash', 'Rash after a new medicine (drug reaction, SJS/TEN, DRESS?)', SK, ['skin_rash', 'derm_hx'], ['derm_exam', 'oral', 'eye'],
    ['sjs_ten', 'dress', 'drug_eruption', 'fixed_drug_eruption', 'urticaria', 'anaphylaxis'],
    ['drug reaction', 'drug allergy rash', 'SJS', 'TEN', 'DRESS', 'Fansidar reaction', 'septrin reaction']),
  c('hives', 'Wheals / hives, or swelling of the lips or eyes (urticaria / angioedema)', SK, ['skin_rash', 'derm_hx'], ['derm_exam', 'airway_inhalation'],
    ['urticaria', 'anaphylaxis', 'drug_eruption'],
    ['urticaria', 'hives', 'angioedema', 'swollen lips', 'allergy rash']),
  c('skin_bleaching', 'Skin-lightening (bleaching) damage or dark patches', SK, ['derm_hx'], ['derm_exam'],
    ['bleaching_complications', 'tinea', 'acne_vulgaris'],
    ['bleaching', 'toning', 'skin lightening', 'ochronosis', 'melasma', 'dark patches']),
  c('acne', 'Acne / pimples', SK, ['derm_hx'], ['derm_exam'],
    ['acne_vulgaris', 'pcos', 'bleaching_complications'],
    ['acne', 'pimples', 'spots', 'eruptions on the face']),
  c('numb_patch', 'Numb skin patch, thickened nerves or painless injuries (leprosy?)', SK, ['derm_hx'], ['derm_exam', 'limb_neuro'],
    ['leprosy', 'vitiligo', 'peripheral_neuropathy'],
    ['leprosy', 'Hansen', 'numb patch', 'anaesthetic patch']),
  c('river_itch', 'Severe itch with thick skin, spotty depigmentation or nodules (onchocerciasis?)', SK, ['derm_hx'], ['derm_exam', 'eye'],
    ['onchocerciasis', 'scabies', 'eczema'],
    ['onchocerciasis', 'river blindness', 'leopard skin', 'lizard skin', 'oncho']),
  c('hiv_skin', 'Skin problem in a person with HIV', SK, ['derm_hx', 'hiv_tb_hx'], ['derm_exam', 'infect_exam'],
    ['kaposi_sarcoma', 'papular_pruritic_eruption', 'seborrhoeic_dermatitis', 'herpes_zoster', 'scabies', 'tinea', 'sjs_ten'],
    ['Kaposi sarcoma', 'PPE', 'HIV rash', 'shingles']),

  // ── Mental health ─────────────────────────────────────────────────────────
  c('depressed_mood', 'Low mood, loss of interest or not coping (depression?)', MH, ['psych_hx', 'suicide_hx'], ['mse_exam'],
    ['depression', 'high_suicide_risk', 'generalised_anxiety', 'alcohol_use_disorder', 'hypothyroidism', 'dementia'],
    ['depression', 'thinking too much', 'low mood', 'sadness', 'PHQ-9', 'not coping']),
  c('anxiety_panic', 'Worry, panic attacks or flashbacks (anxiety / PTSD?)', MH, ['psych_hx'], ['mse_exam', 'cvs'],
    ['generalised_anxiety', 'panic_disorder', 'ptsd', 'depression', 'thyrotoxicosis', 'arrhythmia'],
    ['anxiety', 'panic attack', 'GAD', 'PTSD', 'trauma flashbacks', 'nervousness']),
  c('strange_behaviour', 'Hearing voices, strange beliefs or behaviour (psychosis?)', MH, ['psych_hx', 'suicide_hx'], ['mse_exam', 'neuro'],
    ['acute_psychosis', 'substance_induced_psychosis', 'mania', 'delirium', 'severe_malaria', 'meningitis', 'high_suicide_risk'],
    ['psychosis', 'madness', 'craze', 'schizophrenia', 'hearing voices', 'mental illness', 'abnormal behaviour']),
  c('overactive', 'Over-active, little sleep, grandiose or irritable (mania?)', MH, ['psych_hx'], ['mse_exam'],
    ['mania', 'substance_induced_psychosis', 'thyrotoxicosis', 'acute_psychosis'],
    ['mania', 'bipolar', 'hypomania', 'not sleeping, talking too much']),
  c('memory_loss', 'Memory loss or confusion over months (dementia?)', MH, ['psych_hx'], ['mse_exam', 'neuro'],
    ['dementia', 'delirium', 'depression', 'hypothyroidism', 'space_occupying_lesion'],
    ['dementia', 'forgetfulness', 'Alzheimer', 'memory problem']),
  c('substance_problem', 'Alcohol or drug problem (tramadol, codeine, cannabis, mkpuru mmiri)', MH, ['psych_hx', 'suicide_hx'], ['mse_exam'],
    ['alcohol_use_disorder', 'substance_use_disorder', 'substance_induced_psychosis', 'alcohol_withdrawal', 'depression'],
    ['addiction', 'drug abuse', 'mkpuru mmiri', 'crystal meth', 'ice', 'tramadol', 'codeine', 'igbo', 'alcoholism', 'AUDIT', 'CAGE']),
  c('postnatal_mood', 'Low mood, anxiety or strange behaviour after childbirth', MH, ['postnatal_hx', 'psych_hx', 'suicide_hx'], ['mse_exam'],
    ['postpartum_psychosis', 'postnatal_depression', 'high_suicide_risk', 'puerperal_sepsis', 'hypothyroidism'],
    ['postnatal depression', 'puerperal psychosis', 'postpartum psychosis', 'baby blues']),
  c('capacity_question', 'Capacity assessment — refusing treatment or unable to consent', MH, ['psych_hx'], ['mse_exam'],
    ['delirium', 'dementia', 'acute_psychosis'],
    ['capacity', 'consent', 'refusing treatment', 'mental capacity', 'best interests']),

  // ── Ear, nose and throat ──────────────────────────────────────────────────
  c('nosebleed', 'Nosebleed (epistaxis)', ENT, ['ent_hx', 'bleeding'], ['ent_exam', 'general_extra'],
    ['anterior_epistaxis', 'posterior_epistaxis', 'angiofibroma', 'sinonasal_tumour', 'uncontrolled_hypertension', 'thrombocytopenia', 'lassa_fever', 'nasal_fracture'],
    ['epistaxis', 'nose bleeding', 'bleeding from the nose', 'nosebleed']),
  c('throat_pain', 'Sore throat — tonsillitis, quinsy or deep neck infection?', ENT, ['ent_hx', 'fever'], ['ent_exam', 'oral', 'lymph'],
    ['acute_tonsillitis', 'quinsy', 'deep_neck_infection', 'epiglottitis', 'diphtheria', 'dental_abscess', 'lassa_fever'],
    ['tonsillitis', 'pharyngitis', 'quinsy', 'peritonsillar abscess', 'Ludwig angina', 'throat infection', 'strep throat']),
  c('ear_pain', 'Ear pain or discharge (otitis media / externa)', ENT, ['ent_hx'], ['ent_exam', 'facial_nerve'],
    ['acute_otitis_media', 'otitis_externa', 'csom', 'mastoiditis', 'necrotising_otitis_externa', 'ear_nose_fb', 'otitis_media_effusion', 'ramsay_hunt'],
    ['otitis media', 'otitis externa', 'ear infection', 'running ear', 'CSOM', 'otorrhoea', 'earache']),
  c('sudden_hearing_loss', 'Sudden hearing loss in one ear', ENT, ['ent_hx'], ['ent_exam', 'neuro'],
    ['sudden_snhl', 'otitis_media_effusion', 'ear_nose_fb', 'stroke', 'csom'],
    ['sudden deafness', 'SSNHL', 'sudden hearing loss']),
  c('hearing_loss', 'Gradual hearing loss, or a child not hearing or talking', ENT, ['ent_hx'], ['ent_exam'],
    ['chronic_hearing_loss', 'otitis_media_effusion', 'csom', 'ear_nose_fb', 'developmental_delay'],
    ['deafness', 'hard of hearing', 'glue ear', 'hearing aid']),
  c('ent_foreign_body', 'Something in the ear or nose, or swallowed (bead, battery, coin, bone)', ENT, ['ent_hx'], ['ent_exam'],
    ['ear_nose_fb', 'button_battery', 'oesophageal_fb', 'airway_foreign_body'],
    ['foreign body', 'FB ear', 'FB nose', 'swallowed coin', 'fish bone', 'button battery', 'bead in the nose']),
  c('choking', 'Choking, or sudden cough / noisy breathing after inhaling something (airway foreign body)', ENT, ['ent_hx', 'paed_resp_hx'], ['ent_exam', 'resp', 'paed_exam'],
    ['airway_foreign_body', 'croup', 'epiglottitis', 'acute_asthma_child', 'child_pneumonia', 'anaphylaxis'],
    ['choking', 'inhaled foreign body', 'aspiration', 'groundnut aspiration', 'peanut in the airway']),
  c('blocked_nose', 'Blocked or runny nose, facial pain or loss of smell (sinusitis, rhinitis, polyps, tumour?)', ENT, ['ent_hx'], ['ent_exam'],
    ['acute_rhinosinusitis', 'allergic_rhinitis', 'nasal_polyps', 'adenoid_hypertrophy', 'sinonasal_tumour', 'ear_nose_fb', 'angiofibroma'],
    ['catarrh', 'sinusitis', 'rhinitis', 'nasal polyps', 'blocked nose', 'snoring child', 'adenoids']),
  c('vertigo', 'Spinning dizziness (vertigo)', ENT, ['ent_hx'], ['ent_exam', 'neuro'],
    ['bppv', 'vestibular_neuritis', 'stroke', 'sudden_snhl', 'csom'],
    ['vertigo', 'BPPV', 'labyrinthitis', 'room spinning']),

  // ── Eye ───────────────────────────────────────────────────────────────────
  c('red_eye', 'Red eye (conjunctivitis, glaucoma, keratitis, uveitis?)', EYE, ['eye_hx'], ['eye_exam', 'eye'],
    ['conjunctivitis', 'acute_angle_closure', 'keratitis', 'anterior_uveitis', 'corneal_abrasion_fb', 'ophthalmia_neonatorum', 'herpes_zoster'],
    ['Apollo', 'pink eye', 'conjunctivitis', 'red eye', 'glaucoma attack', 'corneal ulcer', 'iritis']),
  c('eye_injury', 'Eye injury — blunt, sharp or chemical', EYE, ['eye_hx', 'injury'], ['eye_exam', 'eye', 'head_neck'],
    ['chemical_eye_injury', 'open_globe_injury', 'hyphaema', 'corneal_abrasion_fb', 'orbital_floor_fracture', 'retinal_detachment'],
    ['chemical in the eye', 'cement in the eye', 'relaxer in the eye', 'eye trauma', 'something in the eye', 'penetrating eye injury']),
  c('sudden_vision_loss', 'Sudden loss of vision', EYE, ['eye_hx'], ['eye_exam', 'neuro'],
    ['crao', 'retinal_detachment', 'vitreous_haemorrhage', 'acute_angle_closure', 'giant_cell_arteritis', 'optic_neuritis', 'stroke', 'hypertensive_retinopathy'],
    ['sudden blindness', 'loss of vision', 'curtain over the eye', 'eye stroke']),
  c('blurred_vision', 'Gradual blurring of vision (cataract, glaucoma, diabetic eye?)', EYE, ['eye_hx'], ['eye_exam'],
    ['cataract', 'poag', 'diabetic_retinopathy', 'hypertensive_retinopathy', 'retinoblastoma'],
    ['cataract', 'glaucoma', 'poor vision', 'diabetic eye', 'eye check']),
  c('swollen_eyelids', 'Swollen red eyelids ± painful eye movements (preseptal or orbital cellulitis?)', EYE, ['eye_hx', 'fever'], ['eye_exam', 'eye'],
    ['orbital_cellulitis', 'preseptal_cellulitis', 'conjunctivitis', 'urticaria'],
    ['orbital cellulitis', 'periorbital cellulitis', 'swollen eye', 'eyelid swelling']),
  c('white_pupil', 'White pupil or new squint in a young child', EYE, ['eye_hx'], ['eye_exam'],
    ['retinoblastoma', 'cataract'],
    ['leukocoria', 'cat\'s eye reflex', 'retinoblastoma', 'squint in a child']),

  // ── Urology ───────────────────────────────────────────────────────────────
  c('luts', 'Weak stream, frequency or getting up at night (prostate / LUTS)', URO, ['genitourinary', 'uro_hx'], ['uro_exam', 'abdo'],
    ['bph', 'prostate_cancer', 'urethral_stricture', 'uti', 'urinary_retention', 'diabetes_uncontrolled', 'posterior_urethral_valves'],
    ['prostate', 'BPH', 'enlarged prostate', 'LUTS', 'nocturia', 'weak stream', 'IPSS']),
  c('renal_colic', 'Loin-to-groin colicky pain (kidney stone?)', URO, ['pain', 'uro_hx'], ['uro_exam', 'abdo'],
    ['ureteric_colic', 'obstructed_infected_kidney', 'uti', 'aaa', 'ectopic_pregnancy', 'appendicitis'],
    ['kidney stone', 'renal colic', 'ureteric colic', 'urolithiasis', 'loin pain']),
  c('poor_stream_stricture', 'Poor, spraying stream after urethritis, a catheter or a fall astride (stricture?)', URO, ['genitourinary', 'uro_hx'], ['uro_exam'],
    ['urethral_stricture', 'bph', 'urinary_retention', 'uti'],
    ['urethral stricture', 'stricture', 'spraying urine']),
  c('priapism', 'Painful erection lasting over 4 hours (priapism)', URO, ['uro_hx'], ['uro_exam', 'genital'],
    ['priapism', 'sickle_crisis'],
    ['priapism', 'prolonged erection', 'erection that will not go down']),
  c('erection_problem', 'Erection problems', URO, ['uro_hx'], ['uro_exam', 'genital', 'cvs'],
    ['erectile_dysfunction', 'diabetes_uncontrolled', 'depression'],
    ['erectile dysfunction', 'ED', 'impotence', 'weak erection']),
  c('foreskin_problem', 'Tight or stuck-back foreskin, or sore glans (phimosis / paraphimosis / balanitis)', URO, ['uro_hx'], ['uro_exam', 'genital'],
    ['phimosis', 'paraphimosis', 'balanitis', 'sti'],
    ['phimosis', 'paraphimosis', 'balanitis', 'tight foreskin']),
  c('circumcision_problem', 'Problem after circumcision (bleeding, infection, glans injury, poor stream)', URO, ['uro_hx'], ['uro_exam', 'genital', 'local_wound'],
    ['circumcision_complication', 'haematoma', 'infected_wound', 'urethrocutaneous_fistula'],
    ['circumcision complication', 'botched circumcision', 'bleeding after circumcision', 'Plastibell']),
  c('raised_psa', 'Raised PSA or prostate cancer concern', URO, ['uro_hx', 'genitourinary'], ['uro_exam', 'spine'],
    ['prostate_cancer', 'bph', 'uti', 'spinal_metastasis'],
    ['PSA', 'prostate cancer', 'prostate check']),
  c('testis_lump', 'Painless lump in the testis, or varicocele', URO, ['uro_hx', 'swelling_lump'], ['uro_exam', 'genital', 'abdo'],
    ['testicular_cancer', 'varicocele', 'hydrocele', 'epididymo_orchitis', 'inguinal_hernia'],
    ['testicular lump', 'testicular cancer', 'varicocele', 'lump in the testicle']),

  // ── Oncology ──────────────────────────────────────────────────────────────
  c('cancer_suspected', 'Possible cancer — red-flag symptoms (NICE NG12)', ONC, ['onc_hx'], ['onc_exam', 'lymph', 'abdo'],
    ['malignancy', 'lymphoma', 'colorectal_cancer', 'urological_cancer', 'prostate_cancer', 'cervical_cancer', 'endometrial_cancer', 'oesophageal_cancer', 'lung_cancer', 'gastric_cancer'],
    ['suspected cancer', 'two-week wait', '2WW', 'red flag', 'cancer scare']),
  c('cancer_known', 'Known cancer — staging, performance status, treatment and tumour board', ONC, ['onc_hx'], ['onc_exam'],
    ['neutropenic_sepsis', 'hypercalcaemia_malignancy', 'spinal_metastasis', 'svco', 'tumour_lysis', 'pe', 'malignancy'],
    ['cancer review', 'oncology', 'chemotherapy', 'staging', 'TNM', 'ECOG', 'tumour board', 'MDT']),
  c('oncology_emergency', 'Patient with cancer — new back pain or weakness, confusion, fever on chemotherapy, facial swelling (oncological emergency)', ONC, ['onc_hx'], ['onc_exam', 'neuro'],
    ['spinal_metastasis', 'hypercalcaemia_malignancy', 'neutropenic_sepsis', 'svco', 'tumour_lysis', 'space_occupying_lesion', 'pe', 'sepsis'],
    ['MSCC', 'cord compression', 'neutropenic fever', 'febrile neutropenia', 'SVCO', 'hypercalcaemia', 'tumour lysis']),
  c('palliative', 'Advanced cancer — symptom control and palliative care', ONC, ['onc_hx', 'pain'], ['onc_exam'],
    ['hypercalcaemia_malignancy', 'spinal_metastasis', 'malignancy'],
    ['palliative care', 'end of life', 'hospice', 'cancer pain']),
];

/**
 * Existing complaints extended with the batch 4b modules, examinations and
 * diagnoses (applied in complaints.ts). Additions only: nothing an existing
 * complaint already had is removed or reordered, and no id changes.
 */
export const SPECIALTY_COMPLAINT_EXTENSIONS: Record<string, Partial<Pick<Complaint, 'modules' | 'exams' | 'differentials' | 'synonyms'>>> = {
  // Paediatrics / newborn
  fever_rash: { differentials: ['measles', 'meningococcal_sepsis', 'kawasaki_disease'], synonyms: ['measles', 'chickenpox', 'non-blanching rash'] },
  seizure: { differentials: ['febrile_seizure', 'eclampsia'] },
  noisy_breathing: { modules: ['ent_hx'], exams: ['ent_exam'], differentials: ['croup', 'epiglottitis', 'diphtheria', 'airway_foreign_body', 'deep_neck_infection'], synonyms: ['croup', 'barking cough'] },
  breathlessness: { differentials: ['child_pneumonia', 'bronchiolitis', 'acute_asthma_child'] },
  diarrhoea: { differentials: ['dehydration_child'] },
  dehydration: { differentials: ['dehydration_child'] },
  jaundice: { differentials: ['neonatal_jaundice', 'biliary_atresia'] },
  child_abdomen: { differentials: ['dehydration_child'] },
  sickle_acute: { differentials: ['sickle_dactylitis'] },
  // O&G
  vaginal_bleeding: { modules: ['gyn_hx', 'ob_acute_hx'], exams: ['gyn_exam', 'obs_exam'], differentials: ['abnormal_uterine_bleeding', 'uterine_fibroids', 'endometrial_cancer', 'cervical_cancer', 'placenta_praevia', 'placental_abruption', 'molar_pregnancy', 'septic_abortion'] },
  amenorrhoea: { modules: ['gyn_hx', 'obstetric_hx'], exams: ['gyn_exam', 'obs_exam'], differentials: ['pcos', 'ectopic_pregnancy'] },
  vaginal_discharge: { modules: ['gyn_hx'], exams: ['gyn_exam'], differentials: ['vaginitis', 'pid', 'cervical_cancer'], synonyms: ['candida', 'thrush', 'staph'] },
  headache: { differentials: ['pre_eclampsia'] },
  abdominal_pain: { differentials: ['pid'] },
  acute_abdomen: { differentials: ['pid', 'ectopic_pregnancy'] },
  // Dermatology
  rash: { modules: ['derm_hx'], exams: ['derm_exam'], differentials: ['psoriasis', 'tinea', 'dress', 'impetigo'] },
  blisters: { modules: ['derm_hx'], exams: ['derm_exam'], differentials: ['dress', 'impetigo', 'herpes_zoster'] },
  itching: { modules: ['derm_hx'], exams: ['derm_exam'], differentials: ['onchocerciasis', 'papular_pruritic_eruption', 'tinea'] },
  hair_loss: { modules: ['derm_hx'], exams: ['derm_exam'], differentials: ['alopecia_areata', 'traction_alopecia', 'tinea'], synonyms: ['traction alopecia', 'alopecia areata', 'tinea capitis'] },
  hiv_unwell: { exams: ['derm_exam'], differentials: ['kaposi_sarcoma', 'herpes_zoster', 'papular_pruritic_eruption'] },
  // Mental health
  low_mood: { modules: ['psych_hx', 'suicide_hx'], exams: ['mse_exam'], differentials: ['depression', 'generalised_anxiety', 'panic_disorder', 'high_suicide_risk'] },
  self_harm: { modules: ['suicide_hx', 'psych_hx'], exams: ['mse_exam'], differentials: ['high_suicide_risk', 'depression', 'alcohol_use_disorder', 'poisoning', 'organophosphate_poisoning'], synonyms: ['suicide', 'overdose', 'drank Sniper'] },
  confusion: { exams: ['mse_exam'] },
  // ENT
  ear_problem: { modules: ['ent_hx'], exams: ['ent_exam'], differentials: ['acute_otitis_media', 'otitis_externa', 'csom', 'mastoiditis', 'sudden_snhl', 'ear_nose_fb', 'otitis_media_effusion'] },
  nasal_problem: { modules: ['ent_hx'], exams: ['ent_exam'], differentials: ['anterior_epistaxis', 'posterior_epistaxis', 'acute_rhinosinusitis', 'allergic_rhinitis', 'nasal_polyps', 'sinonasal_tumour', 'ear_nose_fb'] },
  sore_throat: { modules: ['ent_hx'], exams: ['ent_exam'], differentials: ['acute_tonsillitis', 'quinsy', 'deep_neck_infection', 'diphtheria', 'epiglottitis'] },
  hoarseness: { modules: ['ent_hx'], exams: ['ent_exam'], differentials: ['upper_airway_obstruction'] },
  neck_lump: { modules: ['ent_hx'], exams: ['ent_exam'], differentials: ['deep_neck_infection'] },
  dizziness: { modules: ['ent_hx'], exams: ['ent_exam'], differentials: ['bppv', 'vestibular_neuritis'] },
  // Eye
  eye_problem: { modules: ['eye_hx'], exams: ['eye_exam'], differentials: ['conjunctivitis', 'acute_angle_closure', 'keratitis', 'anterior_uveitis', 'corneal_abrasion_fb', 'cataract', 'retinal_detachment'] },
  eyelid_problem: { differentials: ['preseptal_cellulitis', 'orbital_cellulitis'] },
  diabetes_review: { exams: ['eye_exam'], differentials: ['diabetic_retinopathy'] },
  raised_bp: { exams: ['eye_exam'], differentials: ['hypertensive_retinopathy'] },
  // Urology
  haematuria: { modules: ['uro_hx'], exams: ['uro_exam'], differentials: ['prostate_cancer', 'ureteric_colic'], synonyms: ['visible haematuria', 'red urine'] },
  dysuria: { modules: ['uro_hx'], exams: ['uro_exam'] },
  urinary_retention: { modules: ['uro_hx'], exams: ['uro_exam'], differentials: ['bph', 'urethral_stricture', 'prostate_cancer', 'posterior_urethral_valves'] },
  scrotal_swelling: { modules: ['uro_hx'], exams: ['uro_exam'], differentials: ['testicular_cancer', 'varicocele'] },
  sickle_pain_crisis: { differentials: ['priapism'] },
};

/** Adds the extensions above to the base complaints (deduplicated, order kept). */
export function withSpecialtyExtensions(complaints: Complaint[]): Complaint[] {
  const add = (a: string[] | undefined, b: string[] | undefined) => [...new Set([...(a ?? []), ...(b ?? [])])];
  return complaints.map(x => {
    const e = SPECIALTY_COMPLAINT_EXTENSIONS[x.id];
    return e ? { ...x, modules: add(x.modules, e.modules), exams: add(x.exams, e.exams), differentials: add(x.differentials, e.differentials), synonyms: add(x.synonyms, e.synonyms) } : x;
  });
}
