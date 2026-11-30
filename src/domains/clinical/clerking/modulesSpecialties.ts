/**
 * History modules for the remaining specialties (specialty audit batch 4b,
 * 30 Nov 2026): paediatrics and neonates, obstetrics and gynaecology,
 * dermatology, psychiatry, ENT, ophthalmology, urology and oncology.
 *
 * Same contract as modules.ts: dropdowns with "Unknown" where it is a real
 * answer, red-flag answers highlighted; ids are new (never renamed), so saved
 * clerkings keep their answers. Every id carries its module's prefix (pa_,
 * pr_, pg_, sz_, nu_, dv_, nn_, ob_, oa_, pn_, gy_, dm_, ps_, sr_, nt_, oy_,
 * ur_, oc_), so answers never collide with the earlier batches. The option
 * lists the differential rules read are exported, so a rule and its question
 * can never drift apart.
 *
 * The child add-on (clerkingPlan/conditions/paediatric.ts: birth, NPI
 * immunisation, growth, MUAC, development, safeguarding) is NOT repeated
 * here: the rules read it through the `paed.` key.
 *
 * Sources (short): WHO IMCI chart booklet (2014) and ETAT (2016); NICE NG143
 * fever in under 5s (2019, traffic light); WHO pocket book of hospital care
 * for children (2013); WHO guideline on wasting and nutritional oedema (2023);
 * NICE CG98 neonatal jaundice (2010, updated 2023); WHO / NICE NG195 neonatal
 * infection (2021); WHO Possible Serious Bacterial Infection (2015); NICE
 * NG133 hypertension in pregnancy (2019, updated 2023); ISSHP 2021; WHO PPH
 * recommendations (2023); RCOG Green-top 63 (APH), 52 (PPH), 69 (hyperemesis,
 * PUQE), 21 (ectopic), NICE NG126 (ectopic and miscarriage, 2023); FIGO
 * PALM-COEIN (2018); WHO cervical screening (2021); UKMEC 2016; NICE CG156
 * fertility; BAD / BASHH guidance; Nigeria NPHCDA immunisation schedule and
 * Nigeria Standard Treatment Guidelines (2022).
 */
import type { Question, QuestionModule } from './types';

const YNU = ['Yes', 'No', 'Unknown'];
const sel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question => ({ id, label, type: 'select', options, ...extra });
const multi = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question => ({ id, label, type: 'multiselect', options, ...extra });
const num = (id: string, label: string, unit: string, extra: Partial<Question> = {}): Question => ({ id, label, type: 'number', unit, ...extra });
const redExcept = (options: string[], ...ok: string[]) => options.filter(o => !ok.includes(o));

// ── Option lists the rules read ─────────────────────────────────────────────
/** WHO IMCI general danger signs. */
export const IMCI_DANGER = ['None', 'Unable to drink or breastfeed', 'Vomits everything', 'Convulsions in this illness', 'Lethargic or unconscious'];
/** NICE NG143 traffic light — activity / responsiveness. */
export const NICE_ACTIVITY = ['Responds normally, content, smiles, stays awake', 'Not responding normally, no smile, reduced activity, wakes only with prolonged stimulation', 'No response to social cues, appears ill, does not wake or stay awake, weak / high-pitched cry'];
export const CHILD_RASH = ['No rash', 'Blanching rash', 'Non-blanching (does not fade under a glass)', 'Rash with cough, runny nose and red eyes (measles?)', 'Blisters (chickenpox / hand, foot and mouth)'];
export const CHILD_BREATHING = ['None', 'Fast breathing', 'Chest drawing in (lower chest indrawing)', 'Noisy breathing when calm (stridor)', 'Wheeze', 'Grunting', 'Blue lips / tongue', 'Pauses in breathing (apnoea)'];
export const CHILD_RESP_ONSET = ['Gradual, with fever', 'Sudden choking or coughing fit while eating or playing', 'Runny nose then wheeze and poor feeding (under 2 years)', 'Barking cough, hoarse voice, worse at night', 'Recurrent wheeze / night cough / with exercise or colds', 'Unknown'];
export const RELIEVER_USE = ['Not on inhalers', 'Not needed this week', '1–2 times this week', 'Daily or more', 'Every few hours / not helping'];
export const SEIZURE_DURATION = ['Under 5 minutes', '5–15 minutes', 'Over 15 minutes', 'Still fitting / repeated fits without recovery'];
export const OEDEMA_GRADE = ['None', '+ (both feet)', '++ (feet and lower legs, hands or forearms)', '+++ (generalised, including the face)'];
export const DEV_RED_FLAGS = ['None', 'Not smiling by 8 weeks', 'Not sitting unsupported by 9 months', 'Not walking by 18 months', 'No words by 18 months', 'Loss of skills already gained', 'Hand preference before 12 months', 'Not responding to sound or own name'];
export const NN_JAUNDICE_ONSET = ['No jaundice', 'Within the first 24 hours of life', 'Day 2–7', 'Still jaundiced after 14 days (term) / 21 days (preterm)'];
/** WHO young-infant danger signs (Possible Serious Bacterial Infection, 2015) and IMCI 0–2 months. */
export const NN_DANGER = ['None', 'Not feeding well', 'Convulsions', 'Fast breathing (60 a minute or more)', 'Severe chest indrawing', 'Temperature 37.5 °C or more', 'Temperature under 35.5 °C', 'Moves only when stimulated, or not at all', 'Umbilical redness spreading to the skin', 'Many or severe skin pustules'];
export const NN_MATERNAL_RISK = ['None', 'Membranes ruptured over 18 hours before birth', 'Mother had fever in labour / chorioamnionitis', 'Mother had group B streptococcus or a UTI', 'Preterm labour', 'Twin or sibling seriously unwell'];
export const NN_HAEMOLYSIS_RISK = ['None known', 'Mother rhesus negative', 'Mother blood group O', 'Sibling needed phototherapy or exchange transfusion', 'G6PD deficiency in the family', 'Exposure to naphthalene (mothballs), camphor or mentholated products', 'Cephalhaematoma / bruising'];

export const OB_PREVIOUS = ['None', 'Previous caesarean section', 'Two or more caesareans', 'Previous postpartum haemorrhage', 'Previous pre-eclampsia / eclampsia', 'Previous stillbirth or neonatal death', 'Previous preterm birth', 'Three or more miscarriages', 'Previous ectopic pregnancy', 'Five or more births (grand multipara)'];
/** NICE NG133: high and moderate risk factors for pre-eclampsia (aspirin from 12 weeks). */
export const OB_RISK = ['None', 'Chronic hypertension', 'Diabetes (pre-existing)', 'Gestational diabetes', 'Sickle cell disease', 'HIV', 'Hepatitis B', 'Chronic kidney disease', 'SLE / antiphospholipid syndrome', 'Age 40 or more', 'BMI 35 or more', 'First pregnancy', 'Twin pregnancy', 'Under 18 years'];
export const OB_BLEEDING = ['No bleeding', 'Spotting', 'Lighter than a period', 'Heavier than a period / clots', 'Soaking a pad every hour / fainting'];
export const OB_BLEED_PAIN = ['Painless', 'With one-sided lower abdominal pain', 'With central cramping / contractions', 'With constant severe pain and a hard, tender womb', 'Pain then sudden relief, contractions stopped (after a previous caesarean)'];
export const OB_PAIN_SITE = ['None', 'One side of the lower abdomen', 'Central / cramping', 'Whole abdomen', 'Shoulder-tip pain', 'Upper abdomen / under the right ribs'];
export const PET_SYMPTOMS = ['None', 'Severe headache', 'Visual disturbance (flashing lights, blurring)', 'Epigastric / right upper abdominal pain', 'Vomiting', 'Sudden swelling of face, hands or feet', 'Convulsion (fit)', 'Breathlessness'];
export const PREG_VOMITING = ['None', 'Nausea only', 'Vomiting but keeps some fluids down', 'Cannot keep fluids down, weight loss over 5% or ketones'];
export const PN_BLOOD_LOSS = ['Normal', 'Heavy (over 500 mL)', 'Very heavy (over 1000 mL) / collapsed', 'Unknown'];
export const PN_BLEEDING_NOW = ['Normal lochia', 'Heavy fresh bleeding', 'Passing clots', 'Offensive (smelly) lochia', 'None'];
export const PN_MOOD = ['Normal', 'Tearful or low (in the first 2 weeks)', 'Low mood most days for over 2 weeks', 'Anxious, cannot sleep even when the baby sleeps', 'Confused, strange beliefs or behaviour, not sleeping at all', 'Thoughts of harming herself or the baby'];
export const GY_IRREGULAR_BLEEDING = ['None', 'Between periods (intermenstrual)', 'After sex (post-coital)', 'After the menopause (12 months or more without a period)'];
export const GY_DISCHARGE = ['None / normal', 'White, curdy, itchy (candida?)', 'Thin grey, fishy smell (bacterial vaginosis?)', 'Frothy yellow-green (trichomonas?)', 'Purulent with pelvic pain (cervicitis / PID?)', 'Blood-stained or offensive (cancer?)'];
export const GY_PRESSURE = ['None', 'Frequency / difficulty passing urine', 'Constipation', 'Persistent bloating or early fullness', 'Weight loss', 'Leg swelling'];
export const GY_FERTILITY = ['None', 'Irregular or absent periods', 'Previous pelvic infection / PID', 'Complications after an abortion or D&C', 'Previous pelvic or tubal surgery', 'Partner semen analysis abnormal', 'Partner not yet tested', 'Excess hair, acne or weight gain', 'Milky nipple discharge'];
/** UKMEC 4 (unacceptable risk) for combined hormonal contraception. */
export const UKMEC_CHC_4 = ['None', 'Migraine with aura', 'BP 160/100 or more', 'Previous VTE or stroke', 'Smoker aged 35 or more (15+ a day)', 'Breastfeeding under 6 weeks postpartum', 'Current breast cancer', 'Severe liver disease', 'On enzyme inducers (rifampicin, efavirenz, carbamazepine)'];

// Dermatology (BAD guidance; Creamer 2016 SJS/TEN; RegiSCAR for DRESS; WHO leprosy 2018; WHO onchocerciasis).
export const DERM_MORPHOLOGY = ['Flat patches (macules)', 'Bumps (papules / nodules)', 'Thick plaques with silvery scale', 'Itchy, scaly, weeping patches (eczematous)', 'Ring with a scaly active edge', 'Fine-scaled pale or dark patches on the trunk', 'Blisters', 'Pustules', 'Honey-coloured crusts', 'Wheals that come and go within 24 hours', 'Target lesions', 'Blackheads / whiteheads (comedones)', 'Milk-white patches', 'Pale or reddish numb patch', 'Purple-black nodules or plaques'];
export const DERM_DISTRIBUTION = ['Scalp', 'Face', 'Flexures (elbow and knee creases, neck)', 'Extensors (elbows, knees)', 'Hands / finger webs / wrists', 'Feet / toe webs', 'Trunk', 'Groin / genitals', 'Nails', 'Mouth, eyes or genitals (mucosa)', 'Widespread', 'Sun-exposed skin', 'Shins'];
export const DRUG_TIMING = ['No new medicine', 'Started under 4 days ago', '4–28 days before the rash', '2–8 weeks before the rash (DRESS window)', 'Unknown'];
export const DRUG_CULPRITS = ['None', 'Co-trimoxazole / other sulfonamide', 'Sulfadoxine–pyrimethamine (SP / Fansidar)', 'Nevirapine / other antiretroviral', 'Carbamazepine / phenytoin / lamotrigine / phenobarbital', 'Allopurinol', 'NSAID', 'Penicillin / cephalosporin', 'Anti-TB drugs', 'Herbal / unknown'];
export const DERM_SYSTEMIC = ['None', 'Fever', 'Skin painful / burning', 'Face swollen', 'Swollen glands', 'Yellow eyes / dark urine', 'Lip / tongue swelling or wheeze'];
export const BLEACHING = ['Never', 'Uses a lightening cream or soap now', 'Used for over a year', 'Uses strong steroid creams on the face or body', 'Uses mercury soap or whitening injections (glutathione)'];
export const HAIR_PATTERN = ['Not applicable', 'Smooth round bald patches', 'Thinning at the hairline (braids, weaves, relaxer)', 'Scaly patches with broken hairs (child)', 'Thinning at the crown with scarring', 'Diffuse shedding'];
export const ACNE_GRADE = ['Not applicable', 'Comedones and a few papules (mild)', 'Many papules / pustules (moderate)', 'Nodules, cysts or scarring (severe)', 'Acne with irregular periods or excess hair'];
// Psychiatry (NICE NG222 depression 2022, CG113 anxiety, CG178 psychosis, CG185 bipolar, NG97 dementia, NG225 self-harm, CG115 alcohol; WHO mhGAP 2.0 (2016); Mental Capacity Act 2005 principles).
export const DEPRESSION_SX = ['None', 'Low mood most days', 'Loss of interest or pleasure', 'Poor sleep', 'Appetite or weight change', 'Tired, no energy', 'Worthless or guilty', 'Poor concentration', 'Slowed down or restless'];
export const ANXIETY_SX = ['None', 'Uncontrollable worry most days for 6 months', 'Sudden attacks of fear with palpitations / breathlessness (panic)', 'Avoids places or situations', 'Flashbacks / nightmares after a trauma', 'Repeated checking or washing (obsessions)'];
export const PSYCHOSIS_SX = ['None', 'Hears voices others cannot hear', 'Fixed false beliefs (persecution, poisoning, bewitchment)', 'Disorganised speech or behaviour', 'Withdrawn, not caring for self', 'Aggression or wandering'];
export const MANIA_SX = ['None', 'Elated or irritable mood for a week or more', 'Little need for sleep', 'Talks fast, racing thoughts', 'Grandiose ideas', 'Over-spending / risky behaviour'];
export const COGNITION_SX = ['None', 'Forgets recent events (gradual, over months or years)', 'Gets lost / does not recognise people', 'Sudden confusion over hours to days (delirium?)', 'Personality change'];
export const SUBSTANCES = ['None', 'Alcohol most days or binges', 'Cannabis (igbo / "skunk")', 'Tramadol / codeine syrup', 'Methamphetamine (mkpuru mmiri / "ice")', 'Cocaine / heroin', 'Inhalants (glue, fuel)', 'Sedatives without prescription'];
export const PSYCH_MEDICAL = ['None', 'HIV / efavirenz', 'Thyroid disease', 'Steroids', 'Epilepsy', 'Recent head injury', 'Recent cerebral malaria / meningitis', 'Within a year of childbirth'];
export const SUICIDE_THOUGHTS = ['None', 'Wishes to be dead (passive)', 'Thoughts of killing themself', 'Intends to act on them'];
export const SUICIDE_PLAN = ['No plan', 'Vague plan', 'Specific plan (method, time or place)', 'Preparations made / goodbye messages'];
export const SUICIDE_MEANS = ['None', 'Insecticide / "Sniper" (dichlorvos) / rat poison at home', 'Stockpiled tablets', 'Rope / height', 'Firearm', 'Knife'];

// ENT (NICE NG84 sore throat, NG91 otitis media, ENT UK sudden SNHL 2018, NICE NG79 sinusitis, BTS / ERC foreign body, ENT UK epistaxis, NICE NG12 head and neck).
export const EAR_SX = ['None', 'Ear pain', 'Discharge under 2 weeks', 'Discharge over 2 weeks', 'Foul-smelling discharge', 'Itchy ear / pain when the ear is pulled', 'Blocked / full feeling', 'Ringing (tinnitus)'];
export const HEARING = ['Normal', 'Gradual loss', 'Sudden loss in one ear (over hours to 3 days)', 'Child not responding to sound / speech delay'];
export const VERTIGO = ['None', 'Brief spins on turning the head (seconds)', 'Constant spinning for days after a cold', 'Attacks for hours with hearing loss and tinnitus', 'With headache, weakness, double vision, slurred speech or cannot walk'];
export const EAR_DANGER = ['None', 'Swelling / tenderness behind the ear', 'Facial weakness', 'Severe headache, drowsiness or neck stiffness', 'Diabetic or immunosuppressed with severe ear pain'];
export const EPISTAXIS = ['None', 'One side, stops with pressure', 'One side, still bleeding', 'Both sides / running down the throat (posterior?)', 'Recurrent'];
export const EPISTAXIS_CAUSE = ['None known', 'Nose picking / dry harmattan air', 'Injury', 'High blood pressure', 'Anticoagulant / antiplatelet', 'Bleeding disorder / liver disease', 'Fever with bleeding elsewhere (Lassa fever?)', 'Adolescent boy with one-sided blockage (angiofibroma?)'];
export const NASAL_SX = ['None', 'Blocked both sides', 'Blocked one side', 'Clear runny nose, sneezing, itch', 'Thick discoloured discharge with facial pain', 'One-sided bloody or foul discharge', 'Loss of smell', 'Snoring / mouth breathing (child)'];
export const THROAT_SX = ['None', 'Sore throat', 'Cannot swallow saliva / drooling', 'Muffled "hot potato" voice', 'Cannot open the mouth (trismus)', 'Swelling under the jaw / floor of the mouth'];
export const HOARSE = ['None', 'Under 3 weeks (with a cold)', 'Over 3 weeks', 'With swallowing difficulty, neck lump or coughing blood'];
export const FB_TYPE = ['None', 'Bead, stone or seed in the ear or nose', 'Insect in the ear', 'Button battery', 'Magnets (two or more)', 'Coin or other object swallowed', 'Peanut / nut / seed inhaled', 'Fish or chicken bone stuck in the throat'];
export const CHOKING = ['No', 'Yes — symptoms settled', 'Yes — still coughing, wheezing or noisy breathing', 'Unknown'];
export const NECK_LUMP = ['None', 'Under 3 weeks with a sore throat or cold', 'Over 3 weeks', 'Hard, fixed or growing'];
// Ophthalmology (RCOphth / AAO Preferred Practice Patterns; NICE NG81 glaucoma; WHO trachoma / ophthalmia neonatorum).
export const EYE_SX = ['None', 'Red eye', 'Pain (more than gritty)', 'Gritty / itchy', 'Sticky / purulent discharge', 'Watery discharge', 'Light hurts (photophobia)', 'Haloes around lights', 'Headache with nausea / vomiting', 'Blurred vision', 'Flashes / floaters', 'Curtain or shadow over the vision', 'Double vision'];
export const EYE_TRAUMA = ['None', 'Blunt (fist, ball, whip, catapult)', 'Sharp / penetrating', 'Hammering metal on metal / high-speed fragment', 'Chemical — alkali (cement, lime, relaxer, drain cleaner)', 'Chemical — acid (battery acid)', 'Thermal / welding (UV)'];
export const EYELIDS = ['Normal', 'Swollen red lids, eye moves freely and painlessly', 'Swollen lids with painful or restricted eye movement, or a bulging eye', 'Lump on the lid'];

// Urology (EAU 2024 non-neurogenic male LUTS, urolithiasis, priapism, urethral strictures; NICE NG12, NG131 prostate cancer; BAUS haematuria; AUA).
export const LUTS = ['None', 'Weak stream', 'Hesitancy', 'Straining', 'Incomplete emptying', 'Dribbling at the end', 'Frequency', 'Urgency', 'Up 2 or more times at night', 'Urge incontinence', 'Spraying / split stream'];
export const HAEMATURIA = ['None', 'Visible, painless', 'Visible, with pain or burning', 'Visible, with clots or retention', 'Non-visible (dipstick) only', 'At the end of urination (terminal — schistosomiasis?)'];
export const UR_RISK = ['None', 'Smoker / ex-smoker', 'Dyes, rubber or petrochemical work', 'Swims or farms in fresh water (schistosomiasis)', 'Previous pelvic radiotherapy', 'Father or brother with prostate cancer', 'Sickle cell disease'];
export const COLIC = ['None', 'Loin-to-groin colicky pain', 'Colic with fever or rigors', 'Colic with a single kidney, both sides, or no urine'];
export const URETHRAL_HX = ['None', 'Urethral discharge (gonorrhoea) in the past', 'Previous catheter or instrumentation', 'Fall astride / pelvic fracture', 'Thin, spraying stream for years'];
export const FORESKIN = ['Not applicable', 'Cannot retract — ballooning or spraying', 'Cannot retract — white scarred ring (lichen sclerosus)', 'Stuck behind the glans with swelling (paraphimosis)', 'Red, sore glans with discharge (balanitis)'];
export const CIRCUMCISION = ['Not applicable', 'Bleeding that will not stop', 'Infection / swelling', 'Injury to the glans / part of the glans removed', 'Too much skin removed / buried penis', 'Fistula, narrow opening or poor stream', 'Plastibell ring stuck / retained'];
export const SCROTAL = ['Not applicable', 'Painless lump in the testis', 'Bag-of-worms swelling, worse standing (varicocele?)', 'Dragging ache / subfertility'];
// Oncology (NICE NG12 suspected cancer; ESMO; NICE NG234 MSCC 2023, NG151 neutropenic sepsis; UKONS triage; WHO pain ladder; ECOG).
export const NG12_FLAGS = ['None', 'Unexplained weight loss', 'A lump (breast, neck, testis, abdomen, bone)', 'Postmenopausal or post-coital bleeding', 'Visible haematuria (45 or over)', 'Rectal bleeding / change in bowel habit', 'Difficulty swallowing', 'Hoarseness over 3 weeks', 'Coughing blood / cough over 3 weeks (40 or over)', 'Non-healing ulcer or changing mole', 'Unexplained persistent bone pain', 'Unexplained iron-deficiency anaemia', 'Night sweats or fevers with lymph nodes', 'Painless jaundice with weight loss'];
export const CANCER_SITE = ['Not known / suspected only', 'Breast', 'Cervix / uterus / ovary', 'Prostate', 'Colorectal / anal', 'Stomach / oesophagus', 'Liver (HCC)', 'Head and neck', 'Lung', 'Skin (melanoma / SCC / BCC)', 'Sarcoma / bone', 'Lymphoma / leukaemia / myeloma', 'Kaposi sarcoma', 'Bladder / kidney', 'Childhood cancer (Burkitt, retinoblastoma, Wilms)', 'Other'];
export const ONC_EMERGENCY = ['None', 'New back pain with leg weakness, numbness or bladder / bowel change', 'Thirst, confusion, constipation, vomiting', 'Fever or feeling unwell within 6 weeks of chemotherapy', 'Swelling of the face, neck or arm, headache, breathless lying flat', 'Little urine, cramps or palpitations after starting treatment', 'Severe headache, vomiting, fits or new weakness'];

export const SPECIALTY_MODULES: Record<string, QuestionModule> = {
  // ══ PAEDIATRICS ══════════════════════════════════════════════════════════
  paed_acute_hx: {
    id: 'paed_acute_hx',
    title: 'Sick child — IMCI danger signs and NICE traffic light',
    questions: [
      multi('pa_danger', 'IMCI general danger signs', IMCI_DANGER, { redFlags: redExcept(IMCI_DANGER, 'None'), hint: 'Any one = urgent referral / admission (WHO IMCI)' }),
      sel('pa_fever_days', 'Fever for', ['No fever', 'Under 24 hours', '1–2 days', '3–4 days', '5 days or more'], { redFlags: ['5 days or more'], hint: 'Fever for 5 days or more: think Kawasaki disease, typhoid, TB, abscess (NICE NG143)' }),
      sel('pa_colour', 'Colour (skin, lips, tongue)', ['Normal', 'Pallor reported by the parent', 'Pale, mottled, ashen or blue'], { redFlags: ['Pale, mottled, ashen or blue'] }),
      sel('pa_activity', 'Activity and responsiveness (NICE traffic light)', NICE_ACTIVITY, { redFlags: [NICE_ACTIVITY[2]] }),
      sel('pa_rash', 'Rash', CHILD_RASH, { redFlags: ['Non-blanching (does not fade under a glass)'] }),
      sel('pa_meningism', 'Neck stiffness, bulging fontanelle or very irritable when handled', YNU, { redFlags: ['Yes'] }),
      sel('pa_urine', 'Wet nappies / urine', ['Normal', 'Reduced', 'None for over 12 hours'], { redFlags: ['None for over 12 hours'] }),
      sel('pa_limb', 'Not using a limb, or cries when it is moved', YNU, { redFlags: ['Yes'] }),
      multi('pa_contacts', 'Contacts at home / school', ['None known', 'Measles', 'Tuberculosis', 'Meningitis', 'Whooping cough', 'Diphtheria', 'Diarrhoea outbreak / cholera']),
      sel('pa_net', 'Slept under an insecticide-treated net last night', YNU),
      sel('pa_malaria_test', 'Malaria RDT / film this illness', ['Not done', 'Positive', 'Negative']),
    ],
  },
  paed_resp_hx: {
    id: 'paed_resp_hx',
    title: 'Child — cough or difficult breathing (WHO / BTS)',
    questions: [
      sel('pr_cough_days', 'Cough for', ['No cough', 'Under 14 days', '14–21 days', 'Over 21 days (TB?)'], { redFlags: ['Over 21 days (TB?)'] }),
      multi('pr_breathing', 'Breathing (what the carer sees)', CHILD_BREATHING, { redFlags: ['Chest drawing in (lower chest indrawing)', 'Noisy breathing when calm (stridor)', 'Grunting', 'Blue lips / tongue', 'Pauses in breathing (apnoea)'] }),
      sel('pr_onset', 'How it started', CHILD_RESP_ONSET, { redFlags: ['Sudden choking or coughing fit while eating or playing'] }),
      sel('pr_whoop', 'Coughing bouts with a whoop, vomiting after coughing or turning blue', YNU, { redFlags: ['Yes'] }),
      sel('pr_drooling', 'Drooling, cannot swallow, sits forward, looks toxic', YNU, { redFlags: ['Yes'] }),
      sel('pr_previous_wheeze', 'Previous wheeze', ['None', 'Once before', 'Recurrent', 'Known asthma on inhalers']),
      sel('pr_atopy', 'Eczema, hay fever or asthma in the family', YNU),
      sel('pr_reliever', 'Reliever (salbutamol) use in the last week', RELIEVER_USE, { redFlags: ['Every few hours / not helping'] }),
      sel('pr_feeding', 'Feeding with the breathing problem', ['Normal', 'Under half the usual feeds', 'Too breathless to feed / talk'], { redFlags: ['Too breathless to feed / talk'] }),
      sel('pr_smoke', 'Smoke at home (firewood, kerosene, generator, tobacco)', YNU),
    ],
  },
  paed_gi_hx: {
    id: 'paed_gi_hx',
    title: 'Child — diarrhoea and dehydration (WHO)',
    questions: [
      sel('pg_days', 'Diarrhoea for', ['No diarrhoea', 'Under 7 days', '7–13 days', '14 days or more (persistent)'], { redFlags: ['14 days or more (persistent)'] }),
      sel('pg_stool', 'Stool', ['Watery', 'Rice-water (cholera?)', 'Blood and mucus (dysentery?)', 'Redcurrant jelly (intussusception?)', 'Unknown'], { redFlags: ['Rice-water (cholera?)', 'Redcurrant jelly (intussusception?)'] }),
      num('pg_stools_day', 'Stools in the last 24 hours', 'per day'),
      sel('pg_vomit', 'Vomiting', ['None', 'Some', 'Vomits everything', 'Green (bile-stained)'], { redFlags: ['Vomits everything', 'Green (bile-stained)'] }),
      sel('pg_drinking', 'Drinking (WHO dehydration sign)', ['Drinks normally', 'Drinks eagerly, thirsty', 'Drinks poorly or not able to drink'], { redFlags: ['Drinks poorly or not able to drink'] }),
      sel('pg_urine', 'Urine', ['Normal', 'Reduced', 'None for over 12 hours'], { redFlags: ['None for over 12 hours'] }),
      sel('pg_ors_zinc', 'Given at home', ['ORS and zinc', 'ORS only', 'Neither', 'Herbal purge / enema', 'Unknown'], { redFlags: ['Herbal purge / enema'] }),
    ],
  },
  paed_seizure_hx: {
    id: 'paed_seizure_hx',
    title: 'Child — convulsion',
    questions: [
      sel('sz_duration', 'How long the fit lasted', SEIZURE_DURATION, { redFlags: ['Over 15 minutes', 'Still fitting / repeated fits without recovery'] }),
      sel('sz_type', 'Type', ['Generalised (whole body)', 'Focal (one side / one limb)', 'Unknown'], { redFlags: ['Focal (one side / one limb)'] }),
      sel('sz_count', 'Number in this illness', ['Once', 'More than once in 24 hours'], { redFlags: ['More than once in 24 hours'] }),
      sel('sz_recovery', 'Recovery', ['Back to normal within 1 hour', 'Still drowsy after 1 hour', 'Weakness after the fit', 'Unknown'], { redFlags: ['Still drowsy after 1 hour', 'Weakness after the fit'] }),
      sel('sz_fever', 'With fever', ['With fever', 'Without fever', 'Unknown']),
      sel('sz_previous', 'Before', ['First ever fit', 'Previous febrile seizures', 'Known epilepsy']),
      sel('sz_family', 'Febrile seizures or epilepsy in the family', YNU),
      sel('sz_rescue', 'Rescue medicine given (rectal diazepam / buccal midazolam)', YNU),
      sel('sz_traditional', 'Traditional treatment given (concoction, cow urine, pepper or oil in the eyes or mouth, burns)', YNU, { redFlags: ['Yes'] }),
    ],
  },
  paed_nutrition_hx: {
    id: 'paed_nutrition_hx',
    title: 'Child — wasting and nutritional oedema (WHO 2023)',
    questions: [
      sel('nu_oedema', 'Pitting oedema (press both feet 3 seconds)', OEDEMA_GRADE, { redFlags: redExcept(OEDEMA_GRADE, 'None') }),
      sel('nu_appetite', 'Appetite test (RUTF)', ['Passed — eats readily', 'Failed — eats poorly or refuses', 'Not done'], { redFlags: ['Failed — eats poorly or refuses'] }),
      sel('nu_weight', 'Weight', ['Gaining', 'Not gaining / losing weight', 'Unknown']),
      sel('nu_breastfeeding', 'Breastfeeding', ['Exclusively breastfed (under 6 months)', 'Breastfed with complementary foods', 'Not breastfed', 'Stopped early (new pregnancy / mother ill)']),
      sel('nu_diet', 'Diet in the last 24 hours', ['4 or more food groups', '1–3 food groups (poor diversity)', 'Unknown']),
      sel('nu_hiv', 'HIV-exposed or HIV-positive child', YNU),
    ],
  },
  paed_dev_hx: {
    id: 'paed_dev_hx',
    title: 'Child — development (RCPCH / NICE red flags)',
    questions: [
      multi('dv_domains', 'Domains delayed', ['None', 'Gross motor', 'Fine motor', 'Speech and language', 'Social / play', 'Vision', 'Hearing']),
      multi('dv_red_flags', 'Red flags', DEV_RED_FLAGS, { redFlags: redExcept(DEV_RED_FLAGS, 'None') }),
      multi('dv_risk', 'Risk factors', ['None', 'Did not cry at birth (birth asphyxia)', 'Severe neonatal jaundice / exchange transfusion', 'Meningitis or cerebral malaria', 'Preterm / very low birth weight', 'Family history']),
      sel('dv_hearing', 'Hearing test', ['Normal', 'Abnormal', 'Not done']),
    ],
  },
  neonatal_hx: {
    id: 'neonatal_hx',
    title: 'Newborn (first 28 days) — jaundice and danger signs',
    questions: [
      num('nn_age_hours', 'Age now', 'hours'),
      num('nn_gestation', 'Gestation at birth', 'weeks'),
      num('nn_birth_weight', 'Birth weight', 'kg'),
      sel('nn_jaundice_onset', 'Jaundice started', NN_JAUNDICE_ONSET, { redFlags: [NN_JAUNDICE_ONSET[1], NN_JAUNDICE_ONSET[3]] }),
      sel('nn_stool', 'Stool colour', ['Yellow / green', 'Pale, chalky or white', 'Unknown'], { redFlags: ['Pale, chalky or white'], hint: 'Pale stools with prolonged jaundice: biliary atresia until proven otherwise' }),
      sel('nn_urine', 'Dark urine staining the nappy', YNU, { redFlags: ['Yes'] }),
      multi('nn_danger', 'Danger signs (WHO young infant)', NN_DANGER, { redFlags: redExcept(NN_DANGER, 'None') }),
      multi('nn_maternal', 'Maternal and birth risk factors for early-onset sepsis', NN_MATERNAL_RISK),
      multi('nn_haemolysis', 'Risk of haemolysis', NN_HAEMOLYSIS_RISK),
      sel('nn_cord', 'Applied to the cord', ['Chlorhexidine', 'Nothing (dry cord care)', 'Traditional substance (ash, dung, herbs, toothpaste)', 'Unknown'], { redFlags: ['Traditional substance (ash, dung, herbs, toothpaste)'] }),
      sel('nn_spasms', 'Fed well at first, then stopped sucking, with stiffness or spasms', YNU, { redFlags: ['Yes'], hint: 'Neonatal tetanus (WHO)' }),
      sel('nn_mother_td', 'Mother immunised against tetanus in pregnancy', YNU),
    ],
  },

  // ══ OBSTETRICS AND GYNAECOLOGY ═══════════════════════════════════════════
  obstetric_hx: {
    id: 'obstetric_hx',
    title: 'Pregnancy — dating, risk and antenatal care',
    questions: [
      num('ob_gest_weeks', 'Gestation now', 'weeks', { hint: 'From a certain LMP (Naegele: EDD = LMP + 9 months + 7 days) or, better, a first-trimester scan' }),
      sel('ob_dating', 'Dated by', ['Certain LMP', 'Uncertain LMP', 'First-trimester scan', 'Later scan only', 'Unknown']),
      sel('ob_gravida', 'Pregnancies including this one', ['1 (primigravida)', '2', '3', '4', '5 or more']),
      sel('ob_booked', 'Antenatal care', ['Booked, attending', 'Booked late (after 20 weeks)', 'Unbooked'], { redFlags: ['Unbooked'] }),
      sel('ob_multiple', 'Number of babies', ['One', 'Twins or more', 'Unknown']),
      multi('ob_previous', 'Previous pregnancies', OB_PREVIOUS),
      multi('ob_risk', 'Medical and pre-eclampsia risk factors', OB_RISK),
      multi('ob_screen', 'Antenatal results', ['HIV negative', 'HIV positive', 'Hepatitis B positive', 'Syphilis positive', 'Rhesus negative', 'Hb under 10 g/dL', 'Not done / unknown'], { redFlags: ['HIV positive', 'Hepatitis B positive', 'Syphilis positive', 'Rhesus negative'] }),
      multi('ob_prevention', 'Prevention taken', ['None', 'Malaria IPTp (SP) doses', 'Sleeps under a treated net', 'Iron and folic acid', 'Tetanus–diphtheria (Td) vaccine', 'Low-dose aspirin (pre-eclampsia risk)', 'Calcium']),
      sel('ob_movements', 'Baby\'s movements', ['Normal', 'Reduced', 'None felt (over 28 weeks)', 'Not yet felt (under 24 weeks)'], { redFlags: ['Reduced', 'None felt (over 28 weeks)'] }),
      sel('ob_teratogen', 'Teratogenic, unknown or herbal medicine taken this pregnancy (e.g. isotretinoin, valproate, warfarin, ACE inhibitor, methotrexate, misoprostol, tetracycline)', YNU, { redFlags: ['Yes'] }),
    ],
  },
  ob_acute_hx: {
    id: 'ob_acute_hx',
    title: 'Pregnancy — bleeding, pain, vomiting and pre-eclampsia symptoms',
    questions: [
      sel('oa_bleeding', 'Vaginal bleeding', OB_BLEEDING, { redFlags: ['Heavier than a period / clots', 'Soaking a pad every hour / fainting'] }),
      sel('oa_bleed_pain', 'With the bleeding', OB_BLEED_PAIN, { redFlags: [OB_BLEED_PAIN[3], OB_BLEED_PAIN[4]] }),
      sel('oa_tissue', 'Passed tissue / products', YNU),
      sel('oa_pain_site', 'Abdominal pain', OB_PAIN_SITE, { redFlags: ['Shoulder-tip pain', 'Upper abdomen / under the right ribs'] }),
      multi('oa_pet', 'Pre-eclampsia symptoms', PET_SYMPTOMS, { redFlags: redExcept(PET_SYMPTOMS, 'None') }),
      sel('oa_vomiting', 'Vomiting', PREG_VOMITING, { redFlags: [PREG_VOMITING[3]] }),
      num('oa_puqe', 'PUQE score (3–15; severe 13 or more)', 'points'),
      sel('oa_liquor', 'Fluid leaking from the vagina', ['No', 'Clear', 'Green / brown (meconium)', 'Offensive'], { redFlags: ['Green / brown (meconium)', 'Offensive'] }),
      sel('oa_contractions', 'Regular painful tightenings before 37 weeks', YNU, { redFlags: ['Yes'] }),
      sel('oa_unsafe', 'Recent attempt to end the pregnancy (instrument, herbs or tablets)', ['No', 'Yes', 'Declined to say'], { redFlags: ['Yes'] }),
      sel('oa_trauma', 'Abdominal trauma in pregnancy (fall, assault, road crash)', YNU, { redFlags: ['Yes'] }),
    ],
  },
  postnatal_hx: {
    id: 'postnatal_hx',
    title: 'After delivery or miscarriage (puerperium)',
    questions: [
      num('pn_days', 'Days since delivery / miscarriage', 'days'),
      sel('pn_delivery', 'Delivery', ['Vaginal, in a facility', 'Vaginal, at home / church / with a traditional attendant', 'Assisted (vacuum / forceps)', 'Caesarean section', 'Miscarriage / abortion']),
      sel('pn_placenta', 'Placenta', ['Delivered complete', 'Incomplete or not sure', 'Manual removal', 'Unknown'], { redFlags: ['Incomplete or not sure'] }),
      sel('pn_blood_loss', 'Blood loss at delivery', PN_BLOOD_LOSS, { redFlags: ['Heavy (over 500 mL)', 'Very heavy (over 1000 mL) / collapsed'] }),
      multi('pn_bleeding_now', 'Bleeding now', PN_BLEEDING_NOW, { redFlags: ['Heavy fresh bleeding', 'Passing clots', 'Offensive (smelly) lochia'] }),
      sel('pn_oxytocin', 'Oxytocin given after the birth', YNU),
      sel('pn_fever', 'Fever', ['No fever', 'Fever', 'Fever with rigors'], { redFlags: ['Fever with rigors'] }),
      multi('pn_pain', 'Pain', ['None', 'Lower abdominal / womb tenderness', 'Perineal wound', 'Caesarean wound pain or discharge', 'Breast pain / redness', 'Calf pain or swelling', 'Chest pain / breathless']),
      sel('pn_labour', 'Prolonged labour, membranes ruptured long before delivery, or many vaginal examinations', YNU),
      sel('pn_mood', 'Mood (ask every mother)', PN_MOOD, { redFlags: [PN_MOOD[2], PN_MOOD[4], PN_MOOD[5]] }),
      sel('pn_feeding', 'Breastfeeding', ['Going well', 'Difficult', 'Not breastfeeding']),
    ],
  },
  gyn_hx: {
    id: 'gyn_hx',
    title: 'Gynaecology — bleeding, pain, discharge, fertility, contraception',
    questions: [
      sel('gy_cycle', 'Cycle', ['Regular, 21–35 days', 'Under 21 days', 'Over 35 days / irregular', 'No periods', 'Postmenopausal']),
      sel('gy_flow', 'Flow', ['Normal', 'Heavy (flooding, clots, changing pads hourly, over 7 days)', 'Light']),
      multi('gy_irregular', 'Irregular bleeding', GY_IRREGULAR_BLEEDING, { redFlags: ['After sex (post-coital)', 'After the menopause (12 months or more without a period)'] }),
      multi('gy_pain', 'Pain', ['None', 'Painful periods', 'Pelvic pain most days', 'Deep pain during sex', 'Sudden severe lower abdominal pain']),
      sel('gy_discharge', 'Vaginal discharge', GY_DISCHARGE, { redFlags: ['Blood-stained or offensive (cancer?)'] }),
      sel('gy_sti_risk', 'Sexual health', ['No risk identified', 'New or more than one partner', 'Partner has symptoms', 'Previous STI / PID', 'Unknown']),
      sel('gy_instrumentation', 'IUD inserted, abortion or uterine procedure in the last 6 weeks', YNU),
      sel('gy_mass', 'Abdominal swelling or mass', ['No', 'Yes — slowly growing over months / years', 'Yes — growing quickly', 'Unknown'], { redFlags: ['Yes — growing quickly'] }),
      multi('gy_pressure', 'With it', GY_PRESSURE, { redFlags: ['Persistent bloating or early fullness', 'Weight loss'] }),
      num('gy_menopause_age', 'Age at the last period (if postmenopausal)', 'years'),
      sel('gy_hrt_tamoxifen', 'Takes HRT or tamoxifen', YNU),
      sel('gy_cx_screen', 'Last cervical screening (HPV test, VIA or smear)', ['Within 3–5 years — normal', 'Abnormal, not yet treated', 'Over 5 years ago', 'Never screened', 'Unknown'], { redFlags: ['Abnormal, not yet treated'] }),
      sel('gy_hpv_vaccine', 'HPV vaccine', ['Received', 'Not received', 'Unknown']),
      num('gy_trying_years', 'Trying to conceive for', 'years'),
      multi('gy_fertility', 'Fertility factors', GY_FERTILITY),
      sel('gy_contraception_wish', 'Contraception', ['Not needed', 'Wants to space births', 'Wants no more children', 'Emergency contraception (unprotected sex in the last 5 days)'], { redFlags: ['Emergency contraception (unprotected sex in the last 5 days)'] }),
      multi('gy_ukmec', 'Before combined hormonal contraception (UKMEC 4)', UKMEC_CHC_4, { redFlags: redExcept(UKMEC_CHC_4, 'None') }),
    ],
  },

  // ══ DERMATOLOGY ══════════════════════════════════════════════════════════
  derm_hx: {
    id: 'derm_hx',
    title: 'Skin — morphology, distribution, drugs, bleaching, contacts (BAD)',
    questions: [
      multi('de_morphology', 'What the lesions look like', DERM_MORPHOLOGY),
      multi('de_distribution', 'Where', DERM_DISTRIBUTION, { redFlags: ['Mouth, eyes or genitals (mucosa)'] }),
      sel('de_duration', 'For how long', ['Under 2 weeks', '2–6 weeks', '6 weeks to 6 months', 'Over 6 months', 'Comes and goes']),
      sel('de_itch', 'Itch', ['None', 'Mild', 'Severe', 'Severe, worse at night']),
      sel('de_contacts', 'Others at home or school itch too', YNU),
      sel('de_atopy', 'Eczema, asthma or hay fever (self or family)', YNU),
      sel('de_drug_timing', 'New medicine before the rash', DRUG_TIMING, { redFlags: ['4–28 days before the rash', '2–8 weeks before the rash (DRESS window)'] }),
      multi('de_drug_class', 'Which medicine', DRUG_CULPRITS),
      multi('de_systemic', 'With the rash', DERM_SYSTEMIC, { redFlags: ['Skin painful / burning', 'Face swollen', 'Lip / tongue swelling or wheeze'] }),
      sel('de_bleaching', 'Skin-lightening (bleaching) products', BLEACHING, { redFlags: ['Uses mercury soap or whitening injections (glutathione)'] }),
      sel('de_otc_steroid', 'Steroid or mixed cream bought over the counter (e.g. betamethasone, clobetasol, "carrot" creams)', YNU),
      sel('de_numb', 'Numb skin patch, weak hands or feet, or painless burns / ulcers', YNU, { redFlags: ['Yes'] }),
      sel('de_river', 'Lives or farms near fast-flowing rivers (blackflies)', YNU),
      sel('de_hiv', 'HIV status', ['Negative', 'Positive, on ART', 'Positive, not on ART', 'Unknown']),
      sel('de_hair', 'Hair loss pattern', HAIR_PATTERN),
      sel('de_acne', 'Acne', ACNE_GRADE),
      num('de_dlqi', 'Dermatology Life Quality Index (0–30; over 10 very large effect)', 'points'),
    ],
  },

  // ══ PSYCHIATRY ═══════════════════════════════════════════════════════════
  psych_hx: {
    id: 'psych_hx',
    title: 'Mental health — PHQ-9, GAD-7, psychosis, mania, cognition, substances',
    questions: [
      multi('ps_depression', 'Depressive symptoms (ICD-11: most days for 2 weeks or more)', DEPRESSION_SX),
      num('ps_phq9', 'PHQ-9 (0–27: 10 moderate, 15 moderately severe, 20 severe)', 'points'),
      multi('ps_anxiety', 'Anxiety symptoms', ANXIETY_SX),
      num('ps_gad7', 'GAD-7 (0–21: 10 or more probable disorder)', 'points'),
      multi('ps_psychosis', 'Psychotic symptoms', PSYCHOSIS_SX, { redFlags: ['Aggression or wandering'] }),
      multi('ps_mania', 'Manic symptoms', MANIA_SX),
      multi('ps_cognition', 'Memory and thinking', COGNITION_SX, { redFlags: ['Sudden confusion over hours to days (delirium?)'] }),
      multi('ps_substance', 'Alcohol and drugs (last 12 months)', SUBSTANCES),
      num('ps_audit_c', 'AUDIT-C (0–12; 5 or more = hazardous drinking, do the full AUDIT)', 'points'),
      num('ps_cage', 'CAGE (0–4; 2 or more significant)', 'points'),
      sel('ps_previous', 'Past psychiatric history', ['First episode', 'Previous depression', 'Previous psychosis / mania', 'Known schizophrenia or bipolar disorder']),
      multi('ps_medical', 'Possible medical / drug cause', PSYCH_MEDICAL),
      multi('ps_stressors', 'Stressors', ['None', 'Bereavement', 'Money / job loss', 'Relationship problems / domestic violence', 'Chronic illness, disfigurement or burns', 'Infertility', 'Insecurity / displacement / kidnapping', 'Exams / school']),
      multi('ps_family', 'Family history', ['None', 'Mental illness', 'Suicide', 'Substance misuse']),
      sel('ps_care', 'Care so far', ['None', 'Prayer house / spiritual healer', 'Traditional healer', 'Chained or restrained at home or a camp', 'Psychiatric hospital / clinic'], { redFlags: ['Chained or restrained at home or a camp'] }),
      sel('ps_function', 'Daily function', ['Working / studying normally', 'Struggling', 'Stopped work or school', 'Not eating or caring for self'], { redFlags: ['Not eating or caring for self'] }),
    ],
  },
  suicide_hx: {
    id: 'suicide_hx',
    title: 'Suicide and self-harm — needs-based risk assessment (NICE NG225)',
    questions: [
      sel('sr_thoughts', 'Thoughts of death or suicide', SUICIDE_THOUGHTS, { redFlags: ['Thoughts of killing themself', 'Intends to act on them'] }),
      sel('sr_plan', 'Plan', SUICIDE_PLAN, { redFlags: ['Specific plan (method, time or place)', 'Preparations made / goodbye messages'] }),
      multi('sr_means', 'Access to means', SUICIDE_MEANS, { redFlags: redExcept(SUICIDE_MEANS, 'None') }),
      sel('sr_previous', 'Previous self-harm or attempts', ['None', 'Once', 'More than once', 'Within the last month'], { redFlags: ['Within the last month'] }),
      sel('sr_this_act', 'If self-harm now', ['Not applicable', 'Planned / hidden from others', 'Impulsive', 'Regrets surviving / would do it again'], { redFlags: ['Planned / hidden from others', 'Regrets surviving / would do it again'] }),
      sel('sr_hopeless', 'Feels hopeless about the future', YNU, { redFlags: ['Yes'] }),
      multi('sr_protective', 'Protective factors', ['None identified', 'Family / children', 'Faith', 'Plans for the future', 'Engaged with care']),
      sel('sr_dependants', 'Children or dependants who may be at risk', YNU, { redFlags: ['Yes'], hint: 'NICE NG225 (2022): do not use risk scales or tools to predict suicide or decide treatment; record a formulation of needs and a safety plan' }),
    ],
  },

  // ══ ENT ══════════════════════════════════════════════════════════════════
  ent_hx: {
    id: 'ent_hx',
    title: 'Ear, nose and throat — consultant history',
    questions: [
      multi('et_ear', 'Ear', EAR_SX),
      sel('et_hearing', 'Hearing', HEARING, { redFlags: ['Sudden loss in one ear (over hours to 3 days)'] }),
      sel('et_vertigo', 'Dizziness / vertigo', VERTIGO, { redFlags: [VERTIGO[4]] }),
      multi('et_ear_danger', 'Ear complications', EAR_DANGER, { redFlags: redExcept(EAR_DANGER, 'None') }),
      sel('et_epistaxis', 'Nosebleed', EPISTAXIS, { redFlags: ['Both sides / running down the throat (posterior?)'] }),
      multi('et_epistaxis_cause', 'Possible causes of the nosebleed', EPISTAXIS_CAUSE, { redFlags: ['Fever with bleeding elsewhere (Lassa fever?)', 'Adolescent boy with one-sided blockage (angiofibroma?)'] }),
      multi('et_nose', 'Nose', NASAL_SX, { redFlags: ['One-sided bloody or foul discharge'] }),
      sel('et_sinus_days', 'Nasal / facial symptoms for', ['Not applicable', 'Under 10 days', '10 days or more, or worse after improving', 'Over 12 weeks (chronic)']),
      multi('et_throat', 'Throat', THROAT_SX, { redFlags: ['Cannot swallow saliva / drooling', 'Muffled "hot potato" voice', 'Cannot open the mouth (trismus)', 'Swelling under the jaw / floor of the mouth'] }),
      sel('et_hoarse', 'Hoarse voice', HOARSE, { redFlags: ['Over 3 weeks', 'With swallowing difficulty, neck lump or coughing blood'] }),
      sel('et_smoke_alcohol', 'Smokes or drinks heavily', YNU),
      sel('et_fb', 'Foreign body', FB_TYPE, { redFlags: ['Button battery', 'Magnets (two or more)', 'Peanut / nut / seed inhaled', 'Fish or chicken bone stuck in the throat'] }),
      sel('et_choking', 'Witnessed choking episode (sudden cough, gagging, colour change)', CHOKING, { redFlags: ['Yes — still coughing, wheezing or noisy breathing'] }),
      num('et_fb_hours', 'Hours since the foreign body', 'hours'),
      sel('et_neck_lump', 'Neck lump', NECK_LUMP, { redFlags: ['Over 3 weeks', 'Hard, fixed or growing'] }),
    ],
  },

  // ══ OPHTHALMOLOGY ════════════════════════════════════════════════════════
  eye_hx: {
    id: 'eye_hx',
    title: 'Eye — symptoms, injury and risk (RCOphth / AAO)',
    questions: [
      multi('ey_symptoms', 'Eye symptoms', EYE_SX, { redFlags: ['Haloes around lights', 'Headache with nausea / vomiting', 'Curtain or shadow over the vision', 'Light hurts (photophobia)'] }),
      sel('ey_vision_onset', 'Vision change', ['No change', 'Sudden (seconds to hours)', 'Over days', 'Gradual over months or years'], { redFlags: ['Sudden (seconds to hours)'] }),
      sel('ey_side', 'Which eye', ['Right', 'Left', 'Both']),
      sel('ey_trauma', 'Injury', EYE_TRAUMA, { redFlags: ['Sharp / penetrating', 'Hammering metal on metal / high-speed fragment', 'Chemical — alkali (cement, lime, relaxer, drain cleaner)', 'Chemical — acid (battery acid)'] }),
      sel('ey_irrigated', 'After a chemical: irrigated', ['Not applicable', 'At once, for over 15 minutes', 'Brief rinse only', 'Not irrigated'], { redFlags: ['Brief rinse only', 'Not irrigated'] }),
      sel('ey_tem', 'Traditional eye medicine, herbs, urine or breast milk put in the eye', YNU, { redFlags: ['Yes'] }),
      sel('ey_steroid_drops', 'Steroid eye drops used without an eye examination', YNU, { redFlags: ['Yes'] }),
      sel('ey_contact_lens', 'Wears contact lenses', YNU),
      multi('ey_risk', 'Risk factors', ['None', 'Diabetes', 'Hypertension', 'Glaucoma in the family', 'Sickle cell disease', 'HIV', 'Previous eye surgery', 'Short sight (myopia)', 'Long-term steroids']),
      sel('ey_lids', 'Eyelids', EYELIDS, { redFlags: ['Swollen lids with painful or restricted eye movement, or a bulging eye'] }),
      sel('ey_newborn', 'Newborn (first 28 days) with eye discharge or swollen lids', YNU, { redFlags: ['Yes'] }),
      sel('ey_white_pupil', 'White pupil (in photos or seen) or a new squint in a young child', YNU, { redFlags: ['Yes'] }),
      sel('ey_contacts', 'Others at home or school with red eyes ("Apollo")', YNU),
    ],
  },

  // ══ UROLOGY ══════════════════════════════════════════════════════════════
  uro_hx: {
    id: 'uro_hx',
    title: 'Urology — LUTS (IPSS), haematuria, stones, stricture, penis and testis',
    questions: [
      multi('ur_luts', 'Lower urinary tract symptoms', LUTS),
      num('ur_ipss', 'IPSS (0–35: 8–19 moderate, 20 or more severe)', 'points'),
      sel('ur_retention', 'Retention', ['No', 'Episode of acute retention', 'Catheter in place', 'Dribbling with a large bladder (overflow)'], { redFlags: ['Episode of acute retention', 'Dribbling with a large bladder (overflow)'] }),
      sel('ur_haematuria', 'Blood in the urine', HAEMATURIA, { redFlags: ['Visible, painless', 'Visible, with clots or retention'] }),
      multi('ur_risk', 'Risk factors', UR_RISK),
      sel('ur_colic', 'Loin pain', COLIC, { redFlags: ['Colic with fever or rigors', 'Colic with a single kidney, both sides, or no urine'] }),
      sel('ur_stones', 'Previous kidney stones', YNU),
      multi('ur_urethral', 'Urethral history', URETHRAL_HX),
      sel('ur_child_stream', 'Boy with a poor stream, straining or wet day and night', YNU, { redFlags: ['Yes'] }),
      num('ur_priapism_hours', 'Erection has lasted', 'hours'),
      sel('ur_priapism_type', 'Erection', ['Not applicable', 'Painful, fully rigid (ischaemic)', 'Painless, partly rigid after an injury (non-ischaemic)'], { redFlags: ['Painful, fully rigid (ischaemic)'] }),
      multi('ur_priapism_cause', 'Possible cause', ['None known', 'Sickle cell disease', 'Injection into the penis', 'Sildenafil / tramadol / herbal "manpower" products', 'Antipsychotic / trazodone', 'Leukaemia / cancer']),
      sel('ur_ed', 'Erections', ['Not applicable', 'Gradual loss (vascular / diabetes)', 'Situational, morning erections present', 'After pelvic surgery or injury']),
      num('ur_iief', 'IIEF-5 / SHIM (5–25; 21 or less = erectile dysfunction)', 'points'),
      sel('ur_foreskin', 'Foreskin', FORESKIN, { redFlags: ['Stuck behind the glans with swelling (paraphimosis)'] }),
      sel('ur_circumcision', 'After circumcision', CIRCUMCISION, { redFlags: ['Bleeding that will not stop', 'Injury to the glans / part of the glans removed'] }),
      sel('ur_circ_by', 'Circumcised by', ['Not applicable', 'Doctor in a hospital / clinic', 'Nurse or unlicensed practitioner', 'Traditional circumciser']),
      num('ur_psa', 'PSA', 'ng/mL'),
      sel('ur_bone_pain', 'Bone or back pain, weight loss', YNU, { redFlags: ['Yes'] }),
      sel('ur_testis', 'Testis / scrotum', SCROTAL, { redFlags: ['Painless lump in the testis'] }),
    ],
  },

  // ══ ONCOLOGY ═════════════════════════════════════════════════════════════
  onc_hx: {
    id: 'onc_hx',
    title: 'Oncology — red flags (NICE NG12), diagnosis, treatment, emergencies, goals',
    questions: [
      multi('oc_red_flags', 'Suspected-cancer red flags (NICE NG12)', NG12_FLAGS, { redFlags: redExcept(NG12_FLAGS, 'None') }),
      sel('oc_site', 'Primary site (known or suspected)', CANCER_SITE),
      sel('oc_histology', 'Diagnosis', ['Confirmed on histology', 'Clinical / imaging only', 'Biopsy awaited']),
      multi('oc_treatment', 'Treatment so far', ['None yet', 'Surgery', 'Chemotherapy', 'Radiotherapy', 'Hormone therapy', 'Targeted / immunotherapy', 'Palliative care only', 'Traditional / herbal']),
      num('oc_last_chemo', 'Days since the last chemotherapy', 'days'),
      multi('oc_emergency', 'Oncological emergency symptoms', ONC_EMERGENCY, { redFlags: redExcept(ONC_EMERGENCY, 'None') }),
      sel('oc_board', 'Tumour board / MDT', ['Not yet discussed', 'Referred, awaiting', 'Discussed — plan agreed', 'Not needed']),
      sel('oc_goals', 'Goals of care', ['Curative', 'Life-prolonging', 'Symptom control / end of life', 'Not yet discussed']),
      sel('oc_pain', 'Cancer pain (WHO ladder step)', ['None', 'Mild — non-opioid', 'Moderate — weak opioid', 'Severe — strong opioid needed']),
      sel('oc_family', 'Family history of breast, ovarian, bowel or prostate cancer', YNU),
    ],
  },
};
