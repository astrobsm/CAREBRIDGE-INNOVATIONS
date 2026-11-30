/**
 * Examination sections for the remaining specialties (specialty audit batch
 * 4b, 30 Nov 2026): the sick child (WHO ETAT, NICE NG143 traffic light, WHO
 * pneumonia and dehydration signs, wasting, measles and Kawasaki signs, croup
 * and asthma severity), the newborn (jaundice and danger signs), obstetric
 * and gynaecological examination, the skin, the mental state, ENT, the eye,
 * urology and oncology (ECOG, TNM, oncological emergencies).
 *
 * Same contract as examination.ts: every finding offers "Not examined";
 * nothing is pre-filled as normal. The child add-on's own examination
 * (hydration, nutrition, fontanelle, skin survey) is not repeated: the rules
 * read it as exam.addon_paediatric_exam.
 *
 * Sources (short): WHO ETAT (2016); WHO IMCI (2014); NICE NG143 (2019); WHO
 * pocket book of hospital care for children (2013); BTS/SIGN 158 asthma
 * (2019) and GINA 2024; Westley croup score; WHO wasting guideline (2023);
 * AHA Kawasaki statement (2017); NICE CG98 (2023) and Kramer's zones; NICE
 * NG133 (2023), ISSHP 2021; WHO PPH 2023; RCOG Green-top 63; WHO cervical
 * screening 2021 (VIA / HPV); RCOG Green-top 34 (RMI); NICE NG12 (2015, 2023
 * updates).
 */
import type { ExamSection, Question } from './types';

const NE = 'Not examined';
const sel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question => ({ id, label, type: 'select', options: [...options, NE], ...extra });
const multi = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question => ({ id, label, type: 'multiselect', options: [...options, NE], ...extra });
const num = (id: string, label: string, unit: string): Question => ({ id, label, type: 'number', unit });
const redExcept = (options: string[], ...ok: string[]) => options.filter(o => !ok.includes(o));

// ── Option lists the rules read ─────────────────────────────────────────────
/** WHO ETAT emergency signs. */
export const ETAT_EMERGENCY = ['None', 'Obstructed or absent breathing', 'Severe respiratory distress', 'Central cyanosis', 'Shock (cold hands, capillary refill over 3 s, weak fast pulse)', 'Coma or convulsing now', 'Severe dehydration with lethargy'];
export const ETAT_PRIORITY = ['None', 'Tiny baby (under 2 months)', 'Temperature 39.5 °C or more', 'Trauma or urgent surgical condition', 'Severe pallor', 'Poisoning', 'Severe pain', 'Restless, irritable or lethargic', 'Urgent referral', 'Visible severe wasting', 'Oedema of both feet', 'Burns'];
export const TRAFFIC_LIGHT = ['Green — low risk', 'Amber — intermediate risk', 'Red — high risk'];
export const CHILD_CHEST = ['Normal', 'Fast breathing for age', 'Lower chest wall indrawing', 'Nasal flaring', 'Grunting', 'Stridor when calm', 'Wheeze', 'Crackles', 'Bronchial breathing', 'Reduced air entry / silent chest', 'Apnoea'];
export const DEHYDRATION_SIGNS = ['Restless, irritable', 'Lethargic or unconscious', 'Sunken eyes', 'Drinks eagerly, thirsty', 'Drinks poorly or not able to drink', 'Skin pinch goes back slowly', 'Skin pinch goes back very slowly (over 2 s)'];
export const CHILD_RASH_EXAM = ['No rash', 'Blanching maculopapular', 'Non-blanching petechiae / purpura', 'Generalised maculopapular with red eyes (measles pattern)', 'Vesicular', 'Peeling of fingers / toes'];
export const MEASLES_SIGNS = ['Koplik spots', 'Red eyes (conjunctivitis)', 'Mouth ulcers', 'Clouding of the cornea', 'Pus draining from the eye', 'Pneumonia / stridor'];
export const MENINGEAL_SIGNS = ['None', 'Neck stiffness', 'Bulging fontanelle', 'Kernig / Brudzinski positive', 'Photophobia', 'Focal neurological signs', 'Reduced consciousness'];
export const KAWASAKI_SIGNS = ['None', 'Both eyes red without pus', 'Red cracked lips / strawberry tongue', 'Rash (any type)', 'Red, swollen hands and feet / peeling', 'Neck node over 1.5 cm'];
export const ASTHMA_SEVERITY_CHILD = ['Not applicable', 'Moderate (SpO₂ 92% or more, talking)', 'Severe (SpO₂ under 92%, too breathless to talk or feed, accessory muscles)', 'Life-threatening (silent chest, cyanosis, exhaustion, confusion)'];
export const KRAMER = ['None', 'Face and neck', 'Down to the umbilicus', 'Thighs and knees', 'Arms and legs below the knees', 'Palms and soles'];
export const TSB_CHART = ['Below the phototherapy threshold', 'At or above the phototherapy threshold', 'At or above the exchange transfusion threshold', 'Not plotted'];
export const ABE_SIGNS = ['None', 'Lethargy, poor feeding', 'High-pitched cry', 'Arching / neck retraction (opisthotonus, retrocollis)', 'Fever, fits or setting-sun eyes'];
export const PROTEINURIA = ['Negative / trace', '1+', '2+', '3+ or more', 'Not done'];
export const PET_LABS = ['Normal', 'Platelets under 100 × 10⁹/L', 'ALT or AST over 70 IU/L', 'Creatinine 90 µmol/L or more', 'Haemolysis (raised LDH, fragmented cells)', 'PlGF low / sFlt-1:PlGF ratio raised'];
export const OBS_ULTRASOUND = ['Viable intrauterine pregnancy', 'Intrauterine sac — no heartbeat / empty sac', 'Retained products', 'Empty uterus with an adnexal mass or free fluid', 'Snowstorm (molar) appearance', 'Low-lying placenta / placenta praevia', 'Retroplacental clot', 'Multiple pregnancy', 'Not done'];

export const LEPROSY_SIGNS = ['None', 'Pale or reddish patch with definite loss of sensation', 'Thickened peripheral nerve(s)', 'Skin smear positive', 'Claw hand, foot drop or eye cannot close (disability)'];
export const ONCHO_SIGNS = ['None', 'Itchy papular rash (acute onchodermatitis)', 'Thick, lichenified skin ("lizard skin")', 'Depigmented shins ("leopard skin")', 'Nodules over bony points', 'Eye involvement'];
export const BLEACH_SIGNS = ['None', 'Blue-black pigmentation of the cheeks / sun-exposed skin (exogenous ochronosis)', 'Thin skin, stretch marks, easy bruising', 'Steroid acne / folliculitis', 'Patchy colour, dark knuckles', 'Widespread fungal infection masked by steroid'];
export const HIV_SKIN = ['None', 'Seborrhoeic dermatitis', 'Papular pruritic eruption', 'Herpes zoster (several dermatomes / scarring)', 'Extensive molluscum or warts', 'Oral candida / hairy leukoplakia', 'Purple-black plaques / nodules or palate lesions (Kaposi sarcoma?)'];
export const MSE_THOUGHT = ['Normal', 'Delusions', 'Flight of ideas', 'Thought disorder', 'Suicidal ideation', 'Thoughts of harming others'];
export const CAPACITY = ['Understands the information', 'Retains it', 'Weighs it up', 'Communicates a decision', 'Cannot do one or more of these — lacks capacity for this decision'];

export const OTOSCOPY = ['Normal', 'Red, bulging eardrum', 'Perforation with discharge', 'Retraction pocket / white debris (cholesteatoma?)', 'Dull drum with fluid or bubbles (effusion)', 'Swollen canal with debris (otitis externa)', 'Granulation tissue in the canal floor (necrotising otitis externa?)', 'Wax', 'Foreign body seen'];
export const NOSE_EXAM = ['Normal', 'Bleeding point in Little\'s area', 'Bleeding not visible anteriorly (posterior?)', 'Deviated septum', 'Pale polyps', 'One-sided mass', 'Foreign body', 'Septal haematoma'];
export const THROAT_EXAM = ['Normal', 'Red tonsils', 'Tonsillar exudate', 'Peritonsillar bulge, uvula pushed across', 'Grey adherent membrane', 'Ulcer or mass'];
export const AIRWAY_EXAM = ['No stridor', 'Inspiratory stridor', 'Biphasic stridor', 'Drooling / tripod position', 'One-sided wheeze or reduced breath sounds (bronchial foreign body?)'];
export const ACUITY = ['6/6–6/12', '6/18–6/60', 'Counts fingers / hand movements', 'Perception of light only', 'No perception of light', 'Not testable'];
export const PUPIL = ['Normal, reactive', 'Fixed, mid-dilated, oval', 'Small, irregular', 'Relative afferent pupillary defect (RAPD)', 'Irregular / peaked (penetrating injury?)', 'White pupil (leukocoria)'];
export const CORNEA = ['Clear', 'Hazy / cloudy', 'Abrasion (stains with fluorescein)', 'Dendritic ulcer', 'Ulcer / white infiltrate', 'Foreign body / rust ring', 'Porcelain-white with limbal ischaemia (severe chemical)'];
export const FUNDUS = ['Normal', 'Absent / white red reflex', 'Cup:disc 0.7 or more / notching (glaucoma?)', 'Diabetic retinopathy — non-proliferative', 'Diabetic retinopathy — proliferative / maculopathy', 'Hypertensive retinopathy (haemorrhages, cotton-wool spots)', 'Papilloedema', 'Pale retina with a cherry-red spot', 'Retinal detachment', 'Vitreous haemorrhage (no view)', 'Not done'];
export const ORBIT = ['Normal', 'Lid swelling only, full painless movement', 'Proptosis', 'Painful or restricted eye movement', 'Reduced vision or RAPD with lid swelling'];

export const TESTIS_EXAM = ['Normal', 'Hard, painless mass in the testis', 'Swollen, tender', 'Bag of worms above the testis', 'High-riding, horizontal lie'];
export const PENIS_EXAM = ['Normal', 'Phimosis (tight foreskin)', 'Paraphimosis (swollen ring behind the glans)', 'Balanitis', 'Rigid shafts with a soft glans (priapism)', 'Glans or urethral injury after circumcision', 'Meatal stenosis'];
export const ECOG = ['0 — fully active', '1 — restricted in strenuous activity', '2 — up and about over 50% of the day, self-caring', '3 — in bed or chair over 50% of the day', '4 — completely disabled'];

export const SPECIALTY_EXAM_SECTIONS: Record<string, ExamSection> = {
  // ══ PAEDIATRICS ══════════════════════════════════════════════════════════
  paed_exam: { id: 'paed_exam', title: 'Sick child — ETAT triage, traffic light, chest, rash and growth', questions: [
    multi('px_etat_emergency', 'ETAT emergency signs (treat now)', ETAT_EMERGENCY, { redFlags: redExcept(ETAT_EMERGENCY, 'None') }),
    multi('px_etat_priority', 'ETAT priority signs (assess first)', ETAT_PRIORITY),
    sel('px_traffic_light', 'NICE NG143 traffic light (highest band of any feature)', TRAFFIC_LIGHT, { redFlags: ['Red — high risk'] }),
    multi('px_chest', 'Chest (count the breaths for a full minute, child calm)', CHILD_CHEST, { redFlags: ['Lower chest wall indrawing', 'Grunting', 'Stridor when calm', 'Reduced air entry / silent chest', 'Apnoea'] }),
    sel('px_spo2', 'SpO₂ on air', ['95% or more', '90–94%', 'Under 90%'], { redFlags: ['Under 90%'] }),
    sel('px_asthma', 'Acute asthma severity (BTS/SIGN)', ASTHMA_SEVERITY_CHILD, { redFlags: [ASTHMA_SEVERITY_CHILD[2], ASTHMA_SEVERITY_CHILD[3]] }),
    num('px_westley', 'Westley croup score (0–17; 6–11 moderate, 12 or more severe)', 'points'),
    multi('px_dehydration', 'WHO dehydration signs', DEHYDRATION_SIGNS, { redFlags: ['Lethargic or unconscious', 'Drinks poorly or not able to drink', 'Skin pinch goes back very slowly (over 2 s)'] }),
    sel('px_wfh', 'Weight-for-length / height', ['Above −2 z', '−3 to −2 z (moderate wasting)', 'Below −3 z (severe wasting)'], { redFlags: ['Below −3 z (severe wasting)'] }),
    sel('px_rash', 'Rash', CHILD_RASH_EXAM, { redFlags: ['Non-blanching petechiae / purpura'] }),
    multi('px_measles', 'Measles signs and complications', MEASLES_SIGNS, { redFlags: ['Clouding of the cornea', 'Pus draining from the eye', 'Pneumonia / stridor'] }),
    multi('px_meningeal', 'Meningeal and neurological signs', MENINGEAL_SIGNS, { redFlags: redExcept(MENINGEAL_SIGNS, 'None', 'Photophobia') }),
    multi('px_kawasaki', 'Kawasaki features (with fever for 5 days or more)', KAWASAKI_SIGNS),
    sel('px_pallor', 'Palmar pallor', ['None', 'Some pallor', 'Severe pallor'], { redFlags: ['Severe pallor'] }),
    sel('px_spleen', 'Spleen', ['Not palpable', 'Palpable', 'Large or enlarging quickly with pallor'], { redFlags: ['Large or enlarging quickly with pallor'] }),
    sel('px_dactylitis', 'Swollen, painful hands or feet (dactylitis)', ['No', 'Yes']),
    sel('px_ear_throat', 'Ears and throat', ['Normal', 'Red bulging eardrum', 'Ear discharge', 'Tonsillar exudate', 'Grey membrane on the tonsils / throat (diphtheria?)'], { redFlags: ['Grey membrane on the tonsils / throat (diphtheria?)'] }),
  ] },
  neonate_exam: { id: 'neonate_exam', title: 'Newborn — jaundice, sepsis signs and bilirubin', questions: [
    sel('nnx_kramer', 'Jaundice extent (Kramer; unreliable on dark skin — check sclera, gums, blanched skin and measure)', KRAMER, { redFlags: ['Arms and legs below the knees', 'Palms and soles'] }),
    num('nnx_tsb', 'Total serum (or transcutaneous) bilirubin', 'µmol/L'),
    sel('nnx_tsb_chart', 'Bilirubin on the NICE CG98 chart for gestation and age in hours', TSB_CHART, { redFlags: [TSB_CHART[1], TSB_CHART[2]] }),
    multi('nnx_abe', 'Acute bilirubin encephalopathy signs', ABE_SIGNS, { redFlags: redExcept(ABE_SIGNS, 'None') }),
    sel('nnx_tone', 'Tone and movement', ['Normal', 'Floppy / moves little', 'Stiff, spasms'], { redFlags: ['Floppy / moves little', 'Stiff, spasms'] }),
    multi('nnx_resp', 'Breathing', ['Normal', 'Fast breathing (60 a minute or more)', 'Severe chest indrawing', 'Grunting', 'Apnoea / cyanosis'], { redFlags: ['Severe chest indrawing', 'Grunting', 'Apnoea / cyanosis'] }),
    sel('nnx_umbilicus', 'Umbilicus', ['Clean', 'Redness at the base only', 'Redness spreading to the skin, pus or offensive'], { redFlags: ['Redness spreading to the skin, pus or offensive'] }),
    sel('nnx_skin', 'Skin', ['Normal', 'Few pustules', 'Many or severe pustules', 'Cold, mottled'], { redFlags: ['Many or severe pustules', 'Cold, mottled'] }),
    sel('nnx_scalp', 'Scalp', ['Normal', 'Cephalhaematoma / bruising', 'Boggy swelling crossing the sutures (subgaleal haemorrhage)'], { redFlags: ['Boggy swelling crossing the sutures (subgaleal haemorrhage)'] }),
    sel('nnx_dat', 'Direct antiglobulin (Coombs) test', ['Positive', 'Negative', 'Not done']),
    sel('nnx_g6pd', 'G6PD screen', ['Deficient', 'Normal', 'Not done']),
    sel('nnx_conjugated', 'Conjugated bilirubin (prolonged jaundice)', ['Over 25 µmol/L (or over 20% of total)', 'Normal', 'Not done'], { redFlags: ['Over 25 µmol/L (or over 20% of total)'] }),
  ] },

  // ══ OBSTETRICS AND GYNAECOLOGY ═══════════════════════════════════════════
  obs_exam: { id: 'obs_exam', title: 'Obstetric examination — fundus, fetus, pre-eclampsia signs, bleeding', questions: [
    num('obx_sfh', 'Symphysis–fundal height', 'cm'),
    sel('obx_fh', 'Fetal heart', ['Present, 110–160 a minute', 'Present, abnormal rate', 'Absent', 'Not yet audible (under 12–14 weeks)'], { redFlags: ['Present, abnormal rate', 'Absent'] }),
    sel('obx_uterus', 'Uterus', ['Soft, non-tender', 'Tense, tender, woody hard (abruption?)', 'Contracting regularly', 'Fetal parts easily felt, loss of contour (rupture?)'], { redFlags: ['Tense, tender, woody hard (abruption?)', 'Fetal parts easily felt, loss of contour (rupture?)'] }),
    sel('obx_lie', 'Lie and presenting part', ['Longitudinal, cephalic, engaging', 'Head high / not engaging at term (praevia?)', 'Breech', 'Transverse / oblique']),
    sel('obx_speculum', 'Speculum (NO digital examination in bleeding after 20 weeks until placenta praevia is excluded)', ['Os closed, bleeding through the os', 'Os open', 'Products in the os', 'Local cause (ectropion, polyp, cervical lesion)', 'Offensive discharge / pus from the os', 'Not done'], { redFlags: ['Products in the os', 'Offensive discharge / pus from the os'] }),
    sel('obx_protein', 'Urine protein (dipstick)', PROTEINURIA, { redFlags: ['2+', '3+ or more'] }),
    num('obx_pcr', 'Urine protein:creatinine ratio (30 or more significant)', 'mg/mmol'),
    sel('obx_reflexes', 'Reflexes', ['Normal', 'Brisk', 'Clonus (3 beats or more)'], { redFlags: ['Clonus (3 beats or more)'] }),
    sel('obx_epigastric', 'Epigastric / right upper quadrant tenderness', ['No', 'Yes'], { redFlags: ['Yes'] }),
    multi('obx_labs', 'Pre-eclampsia bloods', PET_LABS, { redFlags: redExcept(PET_LABS, 'Normal') }),
    sel('obx_uterine_tone', 'Uterus after delivery', ['Well contracted', 'Boggy / atonic', 'Not felt abdominally / mass in the vagina (inversion?)'], { redFlags: ['Boggy / atonic', 'Not felt abdominally / mass in the vagina (inversion?)'] }),
    num('obx_ebl', 'Estimated / measured blood loss', 'mL'),
    num('obx_shock_index', 'Shock index (pulse ÷ systolic BP; 1 or more = significant)', 'ratio'),
    sel('obx_placenta', 'Placenta and membranes', ['Complete', 'Incomplete / membranes missing', 'Not delivered (retained)', 'Not applicable'], { redFlags: ['Incomplete / membranes missing', 'Not delivered (retained)'] }),
    sel('obx_tears', 'Genital tract', ['Intact / repaired', 'Bleeding perineal tear', 'Cervical or vaginal laceration', 'Vulval / vaginal haematoma']),
    sel('obx_hcg', 'Pregnancy test (urine / serum hCG)', ['Positive', 'Negative', 'Not done']),
    multi('obx_scan', 'Ultrasound', OBS_ULTRASOUND, { redFlags: ['Empty uterus with an adnexal mass or free fluid', 'Retroplacental clot', 'Snowstorm (molar) appearance'] }),
  ] },
  gyn_exam: { id: 'gyn_exam', title: 'Gynaecological examination — speculum, VIA / HPV, bimanual, ultrasound', questions: [
    sel('gyx_mass', 'Abdominal / pelvic mass', ['None', 'Pelvic mass up to 12 weeks\' size', 'Mass over 12 weeks\' size', 'Irregular, firm, mobile (fibroid?)', 'Fixed, irregular, with ascites (ovarian cancer?)'], { redFlags: ['Fixed, irregular, with ascites (ovarian cancer?)'] }),
    sel('gyx_cervix', 'Cervix on speculum', ['Healthy', 'Ectropion', 'Bleeds on contact / friable', 'Ulcer or growth (cancer?)', 'Polyp', 'Not seen'], { redFlags: ['Ulcer or growth (cancer?)'] }),
    sel('gyx_via', 'Screening (WHO 2021)', ['VIA negative', 'VIA positive — eligible for ablation', 'VIA positive — lesion too large / into the canal', 'Suspicious for cancer', 'HPV test positive', 'HPV test negative', 'Not done'], { redFlags: ['Suspicious for cancer'] }),
    sel('gyx_discharge', 'Discharge', ['None', 'White, curdy', 'Grey, fishy (whiff test positive)', 'Frothy yellow-green', 'Mucopurulent from the os', 'Offensive, blood-stained']),
    multi('gyx_bimanual', 'Bimanual examination', ['Normal', 'Cervical motion tenderness', 'Adnexal tenderness', 'Adnexal mass', 'Bulky, irregular uterus', 'Fixed / frozen pelvis'], { redFlags: ['Fixed / frozen pelvis'] }),
    multi('gyx_scan', 'Pelvic ultrasound', ['Normal', 'Fibroids', 'Endometrium 4 mm or more (postmenopausal)', 'Complex or solid ovarian mass', 'Simple ovarian cyst', 'Polycystic ovaries', 'Tubo-ovarian abscess', 'Not done'], { redFlags: ['Endometrium 4 mm or more (postmenopausal)', 'Complex or solid ovarian mass', 'Tubo-ovarian abscess'] }),
    num('gyx_rmi', 'Risk of malignancy index (RMI I; over 200 refer to gynae-oncology)', 'points'),
    num('gyx_ca125', 'CA-125 (35 or more raised)', 'U/mL'),
    sel('gyx_androgen', 'Androgen signs', ['None', 'Hirsutism / acne', 'Acanthosis nigricans', 'Virilisation (deep voice, clitoromegaly)'], { redFlags: ['Virilisation (deep voice, clitoromegaly)'] }),
  ] },

  // ══ DERMATOLOGY ══════════════════════════════════════════════════════════
  derm_exam: { id: 'derm_exam', title: 'Skin examination — extent, blistering, scabies, fungal, leprosy, onchocerciasis, bleaching, HIV signs', questions: [
    num('dex_bsa', 'Body surface area affected', '%'),
    num('dex_detached', 'Epidermis detached or detachable (SJS under 10%, overlap 10–30%, TEN over 30%)', '%'),
    sel('dex_nikolsky', 'Nikolsky sign', ['Negative', 'Positive'], { redFlags: ['Positive'] }),
    sel('dex_targets', 'Target lesions', ['None', 'Typical targets (three rings — erythema multiforme)', 'Atypical flat targets / dusky macules (SJS?)'], { redFlags: ['Atypical flat targets / dusky macules (SJS?)'] }),
    num('dex_scorten', 'SCORTEN (0–7: age 40+, cancer, HR 120+, detachment over 10%, urea over 10, bicarbonate under 20, glucose over 14)', 'points'),
    sel('dex_eosinophils', 'Eosinophils / liver tests (DRESS)', ['Normal', 'Eosinophils raised', 'ALT raised', 'Both raised', 'Not done']),
    sel('dex_koh', 'Skin scraping / KOH', ['Not done', 'Fungal hyphae (dermatophyte)', 'Spaghetti and meatballs (Malassezia)', 'Negative']),
    sel('dex_scabies', 'Scabies signs', ['None', 'Burrows in finger webs / wrists', 'Itchy nodules on the genitals / axillae', 'Crusted (thick scaling on hands / feet)'], { redFlags: ['Crusted (thick scaling on hands / feet)'] }),
    multi('dex_psoriasis', 'Psoriasis signs', ['None', 'Well-demarcated plaques with silvery scale', 'Nail pitting / onycholysis', 'Swollen joints (psoriatic arthritis?)', 'Pustules or red skin all over (erythroderma)'], { redFlags: ['Pustules or red skin all over (erythroderma)'] }),
    multi('dex_leprosy', 'Leprosy signs (WHO cardinal signs)', LEPROSY_SIGNS, { redFlags: ['Claw hand, foot drop or eye cannot close (disability)'] }),
    sel('dex_leprosy_count', 'Number of skin lesions (WHO)', ['1–5 (paucibacillary)', '6 or more (multibacillary)', 'Not applicable']),
    multi('dex_oncho', 'Onchocerciasis signs', ONCHO_SIGNS, { redFlags: ['Eye involvement'] }),
    multi('dex_bleaching', 'Signs of skin bleaching', BLEACH_SIGNS),
    sel('dex_vitiligo', 'Depigmentation', ['None', 'Symmetric milk-white patches', 'Segmental (one side)', 'Bright white under a Wood\'s lamp']),
    sel('dex_impetigo', 'Superficial infection', ['None', 'Honey-coloured crusts', 'Flaccid blisters (bullous impetigo)', 'Punched-out ulcers (ecthyma)']),
    multi('dex_hiv', 'HIV-related skin signs', HIV_SKIN, { redFlags: ['Purple-black plaques / nodules or palate lesions (Kaposi sarcoma?)'] }),
    sel('dex_alopecia', 'Scalp', ['Not applicable', 'Non-scarring patches (exclamation-mark hairs)', 'Traction pattern at the hairline', 'Scarring (no follicle openings)', 'Scaly patches with broken hairs and nodes (tinea capitis)']),
  ] },

  // ══ PSYCHIATRY ═══════════════════════════════════════════════════════════
  mse_exam: { id: 'mse_exam', title: 'Mental state examination, cognition and capacity', questions: [
    sel('ms_appearance', 'Appearance', ['Well kempt', 'Unkempt / neglected', 'Bizarre', 'Signs of self-harm']),
    sel('ms_behaviour', 'Behaviour', ['Calm, cooperative', 'Agitated / restless', 'Withdrawn / slowed', 'Aggressive', 'Responding to unseen stimuli'], { redFlags: ['Aggressive'] }),
    sel('ms_speech', 'Speech', ['Normal', 'Slow / sparse', 'Pressured / rapid', 'Incoherent']),
    sel('ms_mood', 'Mood and affect', ['Euthymic', 'Depressed', 'Anxious', 'Elated', 'Irritable', 'Flat / incongruent']),
    multi('ms_thought', 'Thought', MSE_THOUGHT, { redFlags: ['Suicidal ideation', 'Thoughts of harming others'] }),
    sel('ms_perception', 'Perception', ['Normal', 'Auditory hallucinations', 'Visual hallucinations (think organic / delirium / substances)']),
    sel('ms_cognition', 'Cognition and attention', ['Orientated, attentive', 'Inattentive / fluctuating (delirium?)', 'Disorientated / memory impaired'], { redFlags: ['Inattentive / fluctuating (delirium?)'] }),
    num('ms_4at', '4AT (4 or more: possible delirium)', 'points'),
    num('ms_cog_score', 'MMSE / MoCA (out of 30; under 24 / 26 abnormal — adjust for education)', 'points'),
    sel('ms_insight', 'Insight', ['Full', 'Partial', 'None']),
    multi('ms_capacity', 'Capacity for THIS decision (understand, retain, weigh, communicate)', CAPACITY, { redFlags: ['Cannot do one or more of these — lacks capacity for this decision'] }),
    sel('ms_risk', 'Overall clinical judgement of immediate risk (a formulation, not a score — NICE NG225)', ['Low', 'Moderate', 'High — constant observation needed'], { redFlags: ['High — constant observation needed'] }),
  ] },

  // ══ ENT ══════════════════════════════════════════════════════════════════
  ent_exam: { id: 'ent_exam', title: 'ENT examination — otoscopy, tuning forks, nose, throat scores, airway, vertigo', questions: [
    sel('etx_otoscopy', 'Otoscopy', OTOSCOPY, { redFlags: ['Retraction pocket / white debris (cholesteatoma?)', 'Granulation tissue in the canal floor (necrotising otitis externa?)'] }),
    sel('etx_tuning', 'Tuning forks (512 Hz)', ['Not done', 'Rinne positive both sides, Weber central', 'Weber to the deaf ear (conductive)', 'Weber away from the deaf ear (sensorineural)']),
    sel('etx_mastoid', 'Mastoid', ['Normal', 'Tender, swollen, ear pushed forward'], { redFlags: ['Tender, swollen, ear pushed forward'] }),
    sel('etx_nose', 'Anterior rhinoscopy', NOSE_EXAM, { redFlags: ['Septal haematoma', 'One-sided mass'] }),
    sel('etx_throat', 'Throat', THROAT_EXAM, { redFlags: ['Peritonsillar bulge, uvula pushed across', 'Grey adherent membrane', 'Ulcer or mass'] }),
    num('etx_centor', 'Centor score (0–4: fever, exudate, tender nodes, no cough)', 'points'),
    num('etx_feverpain', 'FeverPAIN (0–5: fever, purulence, attend within 3 days, inflamed tonsils, no cough / coryza)', 'points'),
    sel('etx_neck', 'Neck', ['Normal', 'Tender anterior cervical nodes', 'Floor-of-mouth / submandibular swelling', 'Hard, fixed node or mass', 'Bull neck'], { redFlags: ['Floor-of-mouth / submandibular swelling', 'Hard, fixed node or mass', 'Bull neck'] }),
    sel('etx_airway', 'Airway', AIRWAY_EXAM, { redFlags: ['Inspiratory stridor', 'Biphasic stridor', 'Drooling / tripod position'] }),
    sel('etx_xray', 'Chest / neck X-ray', ['Not done', 'Normal', 'Radio-opaque foreign body', 'One side hyperinflated (air trapping)', 'One side collapsed / consolidated', 'Double-ring disc (button battery)'], { redFlags: ['Double-ring disc (button battery)'] }),
    sel('etx_dix_hallpike', 'Dix–Hallpike', ['Not done', 'Positive (BPPV)', 'Negative']),
    sel('etx_hints', 'HINTS (continuous vertigo)', ['Not done', 'Peripheral (abnormal head impulse, one-way nystagmus, no skew)', 'Central (normal head impulse, direction-changing nystagmus or skew) — stroke?'], { redFlags: ['Central (normal head impulse, direction-changing nystagmus or skew) — stroke?'] }),
  ] },

  // ══ OPHTHALMOLOGY ════════════════════════════════════════════════════════
  eye_exam: { id: 'eye_exam', title: 'Eye examination — acuity, pupils, cornea, pressure, fundus, orbit', questions: [
    sel('eyx_va_right', 'Visual acuity — right (with glasses / pinhole)', ACUITY, { redFlags: ['Counts fingers / hand movements', 'Perception of light only', 'No perception of light'] }),
    sel('eyx_va_left', 'Visual acuity — left (with glasses / pinhole)', ACUITY, { redFlags: ['Counts fingers / hand movements', 'Perception of light only', 'No perception of light'] }),
    sel('eyx_redness', 'Redness', ['None', 'Diffuse conjunctival', 'Around the cornea (ciliary flush)', 'Sectoral', 'Subconjunctival haemorrhage']),
    sel('eyx_pupil', 'Pupil', PUPIL, { redFlags: ['Fixed, mid-dilated, oval', 'Relative afferent pupillary defect (RAPD)', 'Irregular / peaked (penetrating injury?)', 'White pupil (leukocoria)'] }),
    sel('eyx_cornea', 'Cornea (with fluorescein)', CORNEA, { redFlags: ['Ulcer / white infiltrate', 'Dendritic ulcer', 'Porcelain-white with limbal ischaemia (severe chemical)'] }),
    sel('eyx_ac', 'Anterior chamber', ['Normal depth, clear', 'Shallow', 'Cells / flare', 'Hypopyon', 'Hyphaema'], { redFlags: ['Hypopyon', 'Hyphaema'] }),
    num('eyx_iop', 'Intraocular pressure (normal 10–21)', 'mmHg'),
    sel('eyx_iop_digital', 'Eye feels on gentle palpation', ['Normal', 'Rock hard']),
    multi('eyx_fundus', 'Red reflex and fundus', FUNDUS, { redFlags: ['Absent / white red reflex', 'Papilloedema', 'Pale retina with a cherry-red spot', 'Retinal detachment', 'Diabetic retinopathy — proliferative / maculopathy'] }),
    sel('eyx_lens', 'Lens', ['Clear', 'Cataract', 'Not seen']),
    sel('eyx_orbit', 'Orbit and eye movements', ORBIT, { redFlags: ['Proptosis', 'Painful or restricted eye movement', 'Reduced vision or RAPD with lid swelling'] }),
    num('eyx_ph', 'Tear-film pH after a chemical injury (target 7–7.5)', 'pH'),
    sel('eyx_open_globe', 'Open globe signs (irregular pupil, prolapsed tissue, shallow chamber, Seidel positive)', ['No', 'Possible'], { redFlags: ['Possible'] }),
    sel('eyx_fields', 'Visual fields to confrontation', ['Normal', 'Defect', 'Not done']),
  ] },

  // ══ UROLOGY ══════════════════════════════════════════════════════════════
  uro_exam: { id: 'uro_exam', title: 'Urological examination — DRE, bladder, penis, testis, urine and imaging', questions: [
    sel('urx_dre', 'Digital rectal examination of the prostate', ['Normal', 'Smooth, enlarged, rubbery (benign)', 'Hard, nodular or craggy (cancer?)', 'Tender, boggy (prostatitis)', 'Not done'], { redFlags: ['Hard, nodular or craggy (cancer?)'] }),
    sel('urx_bladder', 'Bladder', ['Not palpable', 'Palpable / dull to percussion']),
    sel('urx_renal_angle', 'Renal angle', ['Non-tender', 'Tender']),
    sel('urx_testis', 'Testes', TESTIS_EXAM, { redFlags: ['Hard, painless mass in the testis', 'High-riding, horizontal lie'] }),
    sel('urx_penis', 'Penis', PENIS_EXAM, { redFlags: ['Paraphimosis (swollen ring behind the glans)', 'Rigid shafts with a soft glans (priapism)', 'Glans or urethral injury after circumcision'] }),
    multi('urx_dipstick', 'Urine dipstick', ['Normal', 'Blood', 'Leucocytes', 'Nitrites', 'Protein', 'Glucose']),
    num('urx_pvr', 'Post-void residual (bladder scan)', 'mL'),
    num('urx_qmax', 'Peak urine flow (Qmax; under 10 suggests obstruction)', 'mL/s'),
    sel('urx_imaging', 'Ultrasound / CT KUB / CT urogram', ['Not done', 'Normal', 'Stone with hydronephrosis', 'Stone without obstruction', 'Kidney or bladder mass', 'Large prostate / thick-walled bladder', 'Urethral stricture on urethrogram']),
    sel('urx_cavernosal_gas', 'Corporal blood gas (priapism)', ['Not done', 'Dark, acidotic, hypoxic (ischaemic)', 'Bright red, normal (non-ischaemic)']),
  ] },

  // ══ ONCOLOGY ═════════════════════════════════════════════════════════════
  onc_exam: { id: 'onc_exam', title: 'Oncology — ECOG, clinical TNM, emergencies', questions: [
    sel('ocx_ecog', 'ECOG performance status', ECOG, { redFlags: ['3 — in bed or chair over 50% of the day', '4 — completely disabled'] }),
    sel('ocx_t', 'Clinical T (primary tumour, AJCC / UICC 8th)', ['TX', 'T0 / Tis', 'T1', 'T2', 'T3', 'T4', 'Not staged']),
    sel('ocx_n', 'Clinical N (regional nodes)', ['NX', 'N0', 'N1', 'N2', 'N3', 'Not staged']),
    sel('ocx_m', 'Clinical M (distant metastasis)', ['M0', 'M1', 'Not staged']),
    num('ocx_neutrophils', 'Neutrophil count (0.5 or less = neutropenic)', '×10⁹/L'),
    num('ocx_calcium', 'Corrected calcium (over 2.6 raised; over 3.0 severe)', 'mmol/L'),
    sel('ocx_spine', 'Spine and legs', ['Normal', 'Spinal tenderness', 'Spinal tenderness with weakness, sensory level or sphincter loss'], { redFlags: ['Spinal tenderness with weakness, sensory level or sphincter loss'] }),
    sel('ocx_svco', 'Superior vena cava', ['Normal', 'Face / arm swelling with distended neck and chest veins', 'With stridor or confusion'], { redFlags: ['Face / arm swelling with distended neck and chest veins', 'With stridor or confusion'] }),
    multi('ocx_tls', 'Tumour lysis bloods', ['Normal', 'Potassium raised', 'Phosphate raised', 'Urate raised', 'Calcium low', 'Creatinine rising'], { redFlags: ['Potassium raised', 'Creatinine rising'] }),
    sel('ocx_nodes', 'Lymph nodes', ['None', 'Localised', 'Generalised']),
  ] },
};
