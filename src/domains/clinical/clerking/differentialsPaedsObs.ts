/**
 * Differential rules for paediatrics (including the newborn) and obstetrics
 * and gynaecology (specialty audit batch 4b, 30 Nov 2026).
 *
 * Paediatrics: meningococcal disease, febrile seizure, childhood pneumonia
 * (WHO), bronchiolitis, croup, epiglottitis, acute asthma in a child,
 * dehydration (WHO plans A / B / C), severe acute malnutrition (WHO 2023),
 * neonatal jaundice and biliary atresia, neonatal sepsis, measles, Kawasaki
 * disease, pertussis, diphtheria, sickle cell dactylitis, child maltreatment
 * and developmental delay. Existing rules (malaria, severe malaria,
 * meningitis, intussusception, tetanus, NAI fracture / burn…) are extended
 * for children in differentialsSpecialties.ts, not repeated.
 *
 * O&G (every pregnancy rule female 10–55, so it never fires for a man or a
 * child): pre-eclampsia, eclampsia, placenta praevia, abruption, uterine
 * rupture, preterm labour, hyperemesis, molar pregnancy, septic abortion,
 * PPH, retained products, puerperal sepsis; gynaecology: PID, vaginitis,
 * fibroids, abnormal uterine bleeding, endometrial, cervical and ovarian
 * cancer, PCOS, subfertility. Ectopic pregnancy and miscarriage keep their
 * ids and are strengthened in differentialsSpecialties.ts.
 *
 * Same contract as differentials.ts: weights only RANK suggestions (never a
 * probability); every support carries the reason shown; doses appear only
 * where the guideline fixes them (e.g. oxytocin 10 IU, tranexamic acid 1 g,
 * magnesium sulfate loading 4 g) or as mg/kg; children are dosed by weight in
 * the dosing engine. CHECK marks owner decisions.
 *
 * Sources (short): WHO IMCI (2014), ETAT (2016), pocket book (2013); WHO
 * pneumonia (2014); NICE NG143 (fever under 5), NG240 (meningitis and
 * meningococcal disease, 2024), CG160 / AAP 2011 (febrile seizure), NG9
 * (bronchiolitis, 2021), BTS/SIGN 158 (asthma, 2019), NICE NG195 (neonatal
 * infection, 2021), CG98 (neonatal jaundice, 2023), CG89 (maltreatment); WHO
 * wasting and nutritional oedema (2023); WHO measles / vitamin A; AHA
 * Kawasaki (2017); NCDC diphtheria guidance (2023); NICE NG133 (2023), ISSHP
 * 2021; RCOG Green-top 27a (praevia), 63 (APH), 52 (PPH), 64b (sepsis), 69
 * (hyperemesis, 2024); WHO PPH (2023, E-MOTIVE); WHO abortion care (2022);
 * WHO antenatal corticosteroids (2022); NICE NG126 (2023), NG88 (HMB), NG12,
 * CG122; FIGO PALM-COEIN (2018), FIGO cervical staging (2018); WHO cervical
 * screening (2021); BASHH PID (2019); International PCOS guideline (2023);
 * NICE CG156 (fertility); Nigeria STG (2022).
 */
import type { DifferentialRule } from './types';
import {
  CHILD_RASH, CHILD_RESP_ONSET, DEV_RED_FLAGS, IMCI_DANGER, NICE_ACTIVITY, NN_DANGER, NN_HAEMOLYSIS_RISK, NN_JAUNDICE_ONSET, NN_MATERNAL_RISK,
  OB_BLEED_PAIN, OEDEMA_GRADE, PREG_VOMITING,
} from './modulesSpecialties';
import { ABE_SIGNS, KAWASAKI_SIGNS, PET_LABS, TSB_CHART } from './examinationSpecialties';
import { grp, lab } from './labs';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[]; sex?: 'male' | 'female'; minAgeYears?: number; maxAgeYears?: number } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

const PX = 'exam.paed_exam';
const NNX = 'exam.neonate_exam';
const ADX = 'exam.addon_paediatric_exam';
const OBX = 'exam.obs_exam';
const GYX = 'exam.gyn_exam';
/** Pregnancy rules: female, 10–55 (never a man or a child). */
const OBG = { sex: 'female' as const, minAgeYears: 10, maxAgeYears: 55 };
const DANGER = IMCI_DANGER.slice(1);
const UNIMMUNISED = ['Never immunised', 'Incomplete / missed doses'];
const MENINGEAL = ['Neck stiffness', 'Bulging fontanelle', 'Kernig / Brudzinski positive'];
const SG_ACCOUNT = ['No: mechanism does not explain the injury', 'No: not possible at this developmental stage', 'Account changed, or differs between carers'];
const SG_PATTERNS = ['Bruises in a baby who is not yet mobile', 'Bruises on the ears, neck, torso or buttocks', 'Patterned marks (hand, loop, bite, cigarette)', 'Immersion scald (glove / stocking, sharp tide-line, spared flexures)', 'Several injuries of different ages', 'Genital / perineal injury'];
const SICKLE_GENOTYPES = ['HbSS', 'HbSC', 'HbS β-thalassaemia'];
const BLEEDING_ANY = ['Lighter than a period', 'Heavier than a period / clots', 'Soaking a pad every hour / fainting'];
const PREVIOUS_CS = ['Previous caesarean section', 'Two or more caesareans'];

export const PAEDIATRIC_DIFFERENTIALS: DifferentialRule[] = [
  // ── Fever and the very sick child ─────────────────────────────────────────
  R('meningococcal_sepsis', 'Meningococcal disease / septicaemia (fever with a non-blanching rash)', [
    s('c.pa_rash', 'Non-blanching (does not fade under a glass)', 5, 'Non-blanching rash with fever'),
    s(`${PX}.px_rash`, 'Non-blanching petechiae / purpura', 5, 'Petechiae / purpura on examination'),
    s('c.fv_rash', 'Non-blanching (petechiae / purpura)', 4, 'Non-blanching rash'),
    s('exam.infect_exam.ifx_rash', 'Non-blanching petechiae / purpura', 4, 'Non-blanching rash on examination'),
    s('c.rash_type', 'Purpura', 3, 'Purpuric rash'),
    d('fever', 2, 'Fever'), d('tachycardia', 1, 'Tachycardia'), d('hypotension', 3, 'Hypotension (a late sign in children)'),
    s('c.pa_colour', 'Pale, mottled, ashen or blue', 2, 'Pale / mottled skin'),
    s('c.pa_activity', NICE_ACTIVITY[2], 2, 'Appears ill, hard to rouse'),
    s('exam.general_extra.capillary_refill_central', '> 3 s', 2, 'Capillary refill over 3 s'),
    s(`${PX}.px_meningeal`, MENINGEAL, 2, 'Meningeal signs'),
    s('c.pa_contacts', 'Meningitis', 1, 'Meningitis contact'),
  ], ['Do NOT delay antibiotics for tests: blood cultures, meningococcal PCR (EDTA), FBC, CRP, clotting, blood gas with lactate and glucose, U&E', 'Lumbar puncture only once stable and without contraindications (shock, coagulopathy, raised ICP signs, spreading purpura)', 'Malaria test (co-infection is common in Nigeria)'],
  ['Give IV / IO ceftriaxone AT ONCE (IM if no access; benzylpenicillin IM / IV before transfer if seen outside hospital) — NICE NG240 (2024)', 'Shock: 10 mL/kg crystalloid boluses in a child (reassess after each), oxygen, early inotropes and critical care', 'Notify the LGA / NCDC; chemoprophylaxis (single-dose ciprofloxacin) for household and kissing contacts', 'With meningeal signs also manage as bacterial meningitis (dexamethasone per guideline)'],
  { icd10: 'A39.4', dangerous: true }),
  R('febrile_seizure', 'Febrile seizure (simple or complex)', [
    s('c.sz_fever', 'With fever', 3, 'Fit with fever'), d('fever', 2, 'Fever'),
    s('c.sz_duration', ['Under 5 minutes', '5–15 minutes'], 1, 'Under 15 minutes'),
    s('c.sz_type', 'Generalised (whole body)', 1, 'Generalised'),
    s('c.sz_recovery', 'Back to normal within 1 hour', 2, 'Back to normal within an hour'),
    s('c.sz_previous', 'Previous febrile seizures', 2, 'Previous febrile seizures'),
    s('c.sz_family', 'Yes', 1, 'Family history'),
  ], ['Glucose at once; find the fever source — malaria RDT / film (cerebral malaria in Nigeria), urinalysis, FBC', 'LP if meningism, under 12 months with incomplete Penta (Hib) / PCV immunisation, pre-treated with antibiotics, or not fully recovered (NICE CG160, AAP 2011)', 'EEG and brain imaging are not needed after a simple febrile seizure'],
  ['Fit over 5 minutes: buccal midazolam or rectal diazepam by weight, then the status epilepticus pathway', 'Treat the cause (antimalarial, antibiotic); paracetamol or ibuprofen for distress only — antipyretics do not prevent recurrence (NICE NG143)', 'Teach first aid: recovery position, time the fit, nothing in the mouth, no concoctions or burns; about 1 in 3 children have another', 'Complex (focal, over 15 minutes, repeated within 24 h) or not back to normal within 1 hour: admit and look for meningitis, encephalitis or cerebral malaria'],
  { icd10: 'R56.0', maxAgeYears: 6, against: [
    s('c.pa_meningism', 'Yes', 3, 'Meningism — exclude meningitis'),
    s(`${PX}.px_meningeal`, MENINGEAL, 3, 'Meningeal signs — exclude meningitis'),
    s('c.sz_recovery', ['Still drowsy after 1 hour', 'Weakness after the fit'], 2, 'Not back to normal within an hour — complex, or a CNS cause'),
    s('c.sz_duration', ['Over 15 minutes', 'Still fitting / repeated fits without recovery'], 2, 'Prolonged — complex febrile seizure or status epilepticus'),
  ] }),
  R('kawasaki_disease', 'Kawasaki disease (fever for 5 days or more — coronary aneurysm risk)', [
    s('c.pa_fever_days', '5 days or more', 3, 'Fever for 5 days or more'),
    s(`${PX}.px_kawasaki`, KAWASAKI_SIGNS.slice(1), 3, 'Kawasaki feature (eyes, lips, rash, hands / feet, neck node)'),
    s(`${PX}.px_rash`, 'Peeling of fingers / toes', 2, 'Peeling of fingers and toes'),
    s('c.pa_activity', NICE_ACTIVITY[1], 1, 'Irritable, unwell'),
  ], ['FBC (platelets rise in week 2), CRP / ESR, albumin, ALT, urinalysis (sterile pyuria)', 'Echocardiogram at diagnosis and at 2 and 6 weeks (AHA 2017)'],
  ['IV immunoglobulin 2 g/kg as one infusion within 10 days of the fever, with aspirin as directed by paediatric cardiology (one of the few uses of aspirin in children)', 'Same-day paediatric referral; incomplete Kawasaki is common in infants'],
  { icd10: 'M30.3', dangerous: true, maxAgeYears: 15 }),

  // ── Breathing ─────────────────────────────────────────────────────────────
  R('child_pneumonia', 'Pneumonia in a child (WHO: fast breathing or chest indrawing; severe with a danger sign, SpO₂ under 90% or grunting)', [
    s('c.pr_breathing', 'Fast breathing', 2, 'Fast breathing reported'),
    s('c.pr_breathing', 'Chest drawing in (lower chest indrawing)', 3, 'Chest indrawing reported'),
    d('tachypnoea', 2, 'Fast breathing for age (WHO threshold)'),
    s(`${PX}.px_chest`, 'Fast breathing for age', 2, 'Fast breathing counted'),
    s(`${PX}.px_chest`, 'Lower chest wall indrawing', 3, 'Lower chest wall indrawing'),
    s(`${PX}.px_chest`, ['Crackles', 'Bronchial breathing'], 3, 'Crackles / bronchial breathing'),
    s(`${PX}.px_chest`, 'Grunting', 2, 'Grunting (severe)'),
    s(`${PX}.px_spo2`, 'Under 90%', 3, 'SpO₂ under 90% (severe)'),
    s('exam.resp.added_sounds', 'Crackles', 2, 'Crackles'),
    s('c.pr_onset', 'Gradual, with fever', 1, 'Gradual onset with fever'),
    s('c.pa_danger', DANGER, 2, 'IMCI danger sign (severe pneumonia)'),
    d('fever', 1, 'Fever'),
  ], ['Count the breaths for a full minute with the child calm; SpO₂ in every child with cough or difficult breathing (WHO 2014)', 'Malaria test if febrile; chest X-ray only if severe, not improving or a complication is suspected (effusion, empyema)', 'Severe, HIV-exposed or not improving: FBC, blood culture, HIV test; think of TB (contact, cough over 14 days) and PCP in an HIV-exposed infant'],
  ['Fast breathing or chest indrawing without a danger sign: oral amoxicillin (dispersible) by weight for 5 days at home, review in 2–3 days (WHO 2014)', 'Severe pneumonia (danger sign, SpO₂ under 90%, grunting, cyanosis): admit, oxygen to SpO₂ 90% or more, IV ampicillin (or benzylpenicillin) with gentamicin by weight; ceftriaxone if failing', 'Feeds and fluids (avoid overload), paracetamol for distress; return signs for the carer', 'Catch up PCV, Penta and measles vaccines; advise on smoke at home'],
  { icd10: 'J18.9', dangerous: true, maxAgeYears: 15, against: [
    s('c.pr_onset', 'Sudden choking or coughing fit while eating or playing', 3, 'Sudden choking onset — inhaled foreign body'),
  ] }),
  R('bronchiolitis', 'Bronchiolitis (under 2 years)', [
    s('c.pr_onset', CHILD_RESP_ONSET[2], 4, 'Runny nose, then wheeze / crackles and poor feeding in an infant'),
    s(`${PX}.px_chest`, ['Wheeze', 'Crackles'], 2, 'Wheeze / crackles'),
    d('age_under_1', 1, 'Under 1 year'),
    s('c.pr_feeding', 'Under half the usual feeds', 2, 'Feeding under half the usual'),
    s('c.pr_breathing', 'Pauses in breathing (apnoea)', 2, 'Apnoea'),
    s(`${PX}.px_spo2`, ['90–94%', 'Under 90%'], 1, 'Low SpO₂'),
  ], ['Clinical diagnosis (NICE NG9): SpO₂, feeding and hydration; no routine chest X-ray, bloods or antibiotics', 'Blood gas if severe or tiring; malaria test if febrile'],
  ['Supportive: nasal suction, small frequent or nasogastric feeds, oxygen if SpO₂ under 92% (90% WHO)', 'No salbutamol, steroids, antibiotics or adrenaline nebulisers (NICE NG9)', 'Admit if apnoea, SpO₂ under 92%, RR over 70, feeds under 50–75% or severe distress; higher risk under 3 months, preterm or congenital heart disease'],
  { icd10: 'J21.9', maxAgeYears: 2, against: [s('c.pr_previous_wheeze', ['Recurrent', 'Known asthma on inhalers'], 2, 'Recurrent wheeze — asthma / viral-induced wheeze more likely')] }),
  R('croup', 'Croup (laryngotracheobronchitis)', [
    s('c.pr_onset', CHILD_RESP_ONSET[3], 4, 'Barking cough, hoarse voice, worse at night'),
    s(`${PX}.px_chest`, 'Stridor when calm', 2, 'Stridor at rest'),
    s('exam.resp.added_sounds', 'Stridor', 2, 'Stridor'),
    s(`${PX}.px_westley`, '>2', 2, 'Westley score 3 or more'),
    d('fever', 1, 'Low-grade fever'),
  ], ['Clinical diagnosis: do not examine the throat or upset the child; SpO₂ and Westley score; no X-ray needed'],
  ['Oral dexamethasone 0.15 mg/kg once for every severity (0.6 mg/kg if severe), or prednisolone', 'Moderate–severe (stridor at rest, Westley 6 or more): nebulised adrenaline 1:1000 0.5 mL/kg (max 5 mL) with oxygen; observe at least 3 hours afterwards', 'Severe, tiring or SpO₂ falling: senior airway help (anaesthesia / ENT); keep the child calm on the carer\'s lap'],
  { icd10: 'J05.0', maxAgeYears: 10, against: [
    s('c.pr_drooling', 'Yes', 4, 'Drooling and toxic — think epiglottitis or bacterial tracheitis'),
    s('c.pr_onset', 'Sudden choking or coughing fit while eating or playing', 3, 'Sudden choking — inhaled foreign body'),
  ] }),
  R('epiglottitis', 'Acute epiglottitis / bacterial tracheitis (airway emergency)', [
    s('c.pr_drooling', 'Yes', 5, 'Drooling, cannot swallow, sits forward, toxic'),
    s('c.pr_breathing', 'Noisy breathing when calm (stridor)', 2, 'Stridor'),
    s(`${PX}.px_chest`, 'Stridor when calm', 2, 'Stridor at rest'),
    d('fever', 2, 'High fever'),
    s('paed.paed_imm_status', UNIMMUNISED, 1, 'Incomplete Hib (Penta) immunisation'),
  ], ['DO NOT examine the throat, lie the child down, cannulate or send for X-ray before the airway is secure', 'Once the airway is safe: blood cultures, epiglottic swab'],
  ['AIRWAY EMERGENCY: keep the child upright and calm with the carer, oxygen without distress, call the most senior anaesthetist and ENT surgeon — intubation in theatre with a surgical airway ready', 'IV ceftriaxone once the airway is secure', 'Rifampicin prophylaxis for household contacts (Hib); complete Hib immunisation'],
  { icd10: 'J05.1', dangerous: true, against: [s('c.pr_onset', CHILD_RESP_ONSET[3], 2, 'Barking cough — croup more likely')] }),
  R('acute_asthma_child', 'Acute asthma / preschool wheeze in a child (BTS/SIGN 158, GINA 2024)', [
    s('c.pr_onset', CHILD_RESP_ONSET[4], 3, 'Recurrent wheeze, night cough or triggers'),
    s('c.pr_previous_wheeze', ['Recurrent', 'Known asthma on inhalers'], 3, 'Previous wheeze / known asthma'),
    s('c.pr_atopy', 'Yes', 1, 'Atopy'),
    s(`${PX}.px_chest`, 'Wheeze', 2, 'Wheeze'),
    s('exam.resp.added_sounds', 'Wheeze', 1, 'Wheeze'),
    s(`${PX}.px_asthma`, ['Severe (SpO₂ under 92%, too breathless to talk or feed, accessory muscles)', 'Life-threatening (silent chest, cyanosis, exhaustion, confusion)'], 4, 'Severe / life-threatening features'),
    s(`${PX}.px_chest`, 'Reduced air entry / silent chest', 3, 'Silent chest'),
    s('c.pr_reliever', 'Every few hours / not helping', 2, 'Reliever not helping'),
  ], ['SpO₂, heart and breathing rate, ability to talk or feed (BTS/SIGN severity); PEF if 5 years or over and able', 'Blood gas / chest X-ray only if life-threatening, not responding, or pneumothorax / pneumonia suspected'],
  ['Salbutamol via spacer (2–10 puffs, one at a time) or nebulised with oxygen if SpO₂ under 92%; add ipratropium if poor response', 'Oral prednisolone by weight for 3 days', 'Life-threatening or not responding: IV magnesium sulfate, senior / HDU review', 'Before discharge: inhaler technique, written asthma action plan, preventer if needed, review within 2 working days'],
  { icd10: 'J45.901', dangerous: true, maxAgeYears: 15 }),
  R('pertussis', 'Whooping cough (pertussis)', [
    s('c.pr_whoop', 'Yes', 5, 'Coughing bouts with whoop, vomiting or cyanosis'),
    s('c.pr_cough_days', ['14–21 days', 'Over 21 days (TB?)'], 1, 'Cough over 2 weeks'),
    s('c.pa_contacts', 'Whooping cough', 2, 'Whooping cough contact'),
    s('paed.paed_imm_status', UNIMMUNISED, 1, 'Not / incompletely immunised'),
    s('c.pr_breathing', 'Pauses in breathing (apnoea)', 2, 'Apnoea (young infant)'),
  ], ['Nasopharyngeal swab PCR (first 3 weeks); FBC (lymphocytosis)', 'SpO₂ and observe a coughing bout'],
  ['Azithromycin (or clarithromycin) by weight within 21 days of onset; the same for household contacts if there is an infant or pregnant woman at home', 'Admit infants under 6 months or with apnoea, cyanosis or feeding difficulty', 'Notify; complete Penta (DTP) for the child and contacts'],
  { icd10: 'A37.9' }),
  R('diphtheria', 'Diphtheria (grey throat membrane, bull neck) — outbreaks in Nigeria since 2023', [
    s(`${PX}.px_ear_throat`, 'Grey membrane on the tonsils / throat (diphtheria?)', 5, 'Grey adherent membrane'),
    s('c.pa_contacts', 'Diphtheria', 3, 'Diphtheria contact'),
    s('paed.paed_imm_status', UNIMMUNISED, 2, 'Unimmunised / incomplete Penta'),
    s('c.pr_breathing', 'Noisy breathing when calm (stridor)', 2, 'Stridor'),
    d('fever', 1, 'Fever'),
  ], ['Throat and membrane swab for culture and toxin testing before antibiotics (never delay treatment for it); ECG (myocarditis)'],
  ['Isolate (droplet) and notify the LGA / NCDC at once', 'Diphtheria antitoxin as early as possible on clinical suspicion (via NCDC), plus penicillin or erythromycin / azithromycin for 14 days', 'Watch the airway and the heart; contacts get antibiotic prophylaxis and vaccination'],
  { icd10: 'A36.9', dangerous: true }),

  // ── Fluids and nutrition ──────────────────────────────────────────────────
  R('dehydration_child', 'Dehydration with diarrhoea in a child (WHO: none / some / severe — Plan A / B / C)', [
    s(`${ADX}.paed_ex_hydration`, 'Severe dehydration', 4, 'Severe dehydration'),
    s(`${ADX}.paed_ex_hydration`, 'Some dehydration', 2, 'Some dehydration'),
    s(`${PX}.px_dehydration`, ['Lethargic or unconscious', 'Drinks poorly or not able to drink', 'Skin pinch goes back very slowly (over 2 s)'], 3, 'WHO sign of severe dehydration'),
    s(`${PX}.px_dehydration`, ['Restless, irritable', 'Sunken eyes', 'Drinks eagerly, thirsty', 'Skin pinch goes back slowly'], 2, 'WHO sign of some dehydration'),
    s('c.pg_drinking', 'Drinks poorly or not able to drink', 2, 'Drinks poorly'),
    s('c.pg_drinking', 'Drinks eagerly, thirsty', 1, 'Thirsty'),
    s('c.pg_urine', ['Reduced', 'None for over 12 hours'], 1, 'Reduced urine'),
    s('exam.general.hydration', ['Moderate dehydration', 'Severe dehydration'], 2, 'Dehydrated'),
    s('exam.general_extra.capillary_refill_central', '> 3 s', 2, 'Capillary refill over 3 s'),
    d('hypotension', 2, 'Hypotension'),
  ], ['Weigh the child (fluids by weight); glucose; U&E if severe or on IV fluids; malaria test if febrile; stool microscopy if bloody', 'Check for severe acute malnutrition (MUAC, oedema) BEFORE giving IV fluid — it changes the plan'],
  ['No dehydration (Plan A): extra fluids, ORS after each stool, zinc for 10 days (10 mg a day under 6 months, 20 mg from 6 months), keep feeding', 'Some dehydration (Plan B): ORS 75 mL/kg over 4 hours under observation, then reassess', 'Severe dehydration (Plan C): IV Ringer lactate (or 0.9% saline) 100 mL/kg — under 12 months 30 mL/kg in 1 hour then 70 mL/kg in 5 hours; 12 months or over 30 mL/kg in 30 minutes then 70 mL/kg in 2½ hours; reassess every 1–2 hours (WHO)', 'Severe acute malnutrition: NOT Plan C — ReSoMal by mouth; IV only for shock per the WHO protocol', 'No antibiotics for watery diarrhoea unless cholera is suspected; bloody diarrhoea (dysentery): ciprofloxacin per WHO'],
  { icd10: 'E86.0', dangerous: true, maxAgeYears: 15 }),
  R('sam', 'Severe acute malnutrition, 6–59 months (WHO 2023: MUAC under 11.5 cm, weight-for-height under −3 z, or bilateral oedema)', [
    s('paed.paed_muac', '<11.5', 5, 'MUAC under 11.5 cm'),
    s('c.nu_oedema', OEDEMA_GRADE.slice(1), 5, 'Bilateral pitting oedema'),
    s(`${PX}.px_wfh`, 'Below −3 z (severe wasting)', 5, 'Weight-for-height under −3 z'),
    s(`${ADX}.paed_ex_nutrition`, 'Severe acute malnutrition (MUAC under 11.5 cm or oedema)', 5, 'Severe acute malnutrition on examination'),
    s(`${PX}.px_etat_priority`, ['Visible severe wasting', 'Oedema of both feet'], 3, 'Visible severe wasting / oedema'),
    s('c.nu_appetite', 'Failed — eats poorly or refuses', 2, 'Failed appetite test (complicated)'),
    s('c.nu_weight', 'Not gaining / losing weight', 1, 'Not gaining weight'),
  ], ['MUAC, weight, length / height (z-score), oedema grade, appetite test; older children: BMI-for-age', 'Glucose, Hb, malaria test, HIV test, urinalysis / culture, TB screen; electrolytes if available'],
  ['Complicated (oedema +++, failed appetite test, a danger sign or medical complication) or under 6 months: inpatient stabilisation — F-75, treat hypoglycaemia, hypothermia and infection (amoxicillin; ampicillin + gentamicin if complicated), no iron in the first phase, cautious fluids (WHO 2023)', 'Uncomplicated: outpatient RUTF by weight with oral amoxicillin, weekly review (CMAM)', 'Dehydration in SAM: ReSoMal by mouth, not standard IV fluid; IV only for shock', 'Vitamin A, measles vaccine and deworming per protocol; nutrition counselling and follow-up to recovery'],
  { icd10: 'E43', dangerous: true, maxAgeYears: 5 }),

  // ── Newborn ───────────────────────────────────────────────────────────────
  R('neonatal_jaundice', 'Neonatal jaundice needing treatment (in the first 24 hours, above the NICE threshold, or with encephalopathy)', [
    s('c.nn_jaundice_onset', NN_JAUNDICE_ONSET[1], 5, 'Jaundice in the first 24 hours (always pathological)'),
    s(`${NNX}.nnx_tsb_chart`, [TSB_CHART[1], TSB_CHART[2]], 5, 'Bilirubin at or above the treatment threshold'),
    s(`${NNX}.nnx_abe`, ABE_SIGNS.slice(1), 5, 'Signs of acute bilirubin encephalopathy'),
    s(`${NNX}.nnx_kramer`, ['Arms and legs below the knees', 'Palms and soles'], 3, 'Jaundice to the legs / palms and soles'),
    grp(s(`${NNX}.nnx_tsb`, '>249', 2, 'Bilirubin 250 µmol/L or more'), 'nn_tsb'),
    // An entered serum bilirubin (µmol/L only); the NICE CG98 threshold itself depends on the age in hours — plot it.
    lab('bilirubin', '>249', 2, 'Bilirubin 250 µmol/L or more', 'nn_tsb'),
    s('c.nn_haemolysis', NN_HAEMOLYSIS_RISK.slice(1), 2, 'Haemolysis risk (rhesus / ABO, G6PD, naphthalene, bruising)'),
    s(`${NNX}.nnx_dat`, 'Positive', 2, 'DAT (Coombs) positive'),
    s(`${NNX}.nnx_g6pd`, 'Deficient', 2, 'G6PD deficient'),
    s('c.nn_gestation', '<38', 1, 'Born before 38 weeks'),
    s('c.nn_danger', 'Not feeding well', 1, 'Poor feeding'),
  ], ['Measure the bilirubin (serum or transcutaneous) — never rely on the eye, especially on dark skin; within 2 hours if jaundiced in the first 24 hours (NICE CG98)', 'Plot on the NICE chart for gestation and age in hours; repeat as the chart directs', 'Blood group and DAT, FBC and film, G6PD screen (common in Nigeria); sepsis screen if unwell; conjugated bilirubin if still jaundiced after 14 days'],
  ['Phototherapy at the threshold for gestation and age (multiple / intensified if rising fast or within 50 µmol/L of the exchange line); keep breastfeeding', 'Exchange transfusion at the exchange threshold or with ANY sign of bilirubin encephalopathy — refer at once to a unit that can do it, with intensive phototherapy on the way', 'IV immunoglobulin for rhesus / ABO haemolysis rising despite phototherapy (NICE CG98)', 'Avoid naphthalene (mothballs), camphor, menthol and herbal remedies (G6PD haemolysis); sunlight is not a treatment'],
  { icd10: 'P59.9', dangerous: true, maxAgeYears: 0 }),
  R('biliary_atresia', 'Prolonged jaundice with pale stools — biliary atresia until proven otherwise', [
    s('c.nn_jaundice_onset', NN_JAUNDICE_ONSET[3], 3, 'Jaundice beyond 14 days (term) / 21 days (preterm)'),
    s('c.nn_stool', 'Pale, chalky or white', 5, 'Pale stools'),
    s('c.nn_urine', 'Yes', 3, 'Dark urine'),
    s(`${NNX}.nnx_conjugated`, 'Over 25 µmol/L (or over 20% of total)', 5, 'Conjugated hyperbilirubinaemia'),
  ], ['Conjugated (split) bilirubin, LFT, clotting; fasting ultrasound (absent gallbladder, triangular cord sign)', 'Stool colour card at every visit'],
  ['Urgent paediatric surgery / hepatology referral: the Kasai operation works best before 60 days of age', 'Vitamin K now (coagulopathy)'],
  { icd10: 'Q44.2', dangerous: true, maxAgeYears: 0 }),
  R('neonatal_sepsis', 'Neonatal sepsis / possible serious bacterial infection (first 28 days)', [
    s('c.nn_danger', NN_DANGER.slice(1), 3, 'Young-infant danger sign (WHO)'),
    s('c.nn_maternal', NN_MATERNAL_RISK.slice(1), 2, 'Maternal / birth risk factor for early-onset sepsis'),
    d('fever', 2, 'Temperature 38 °C or more (any fever in a newborn is serious)'),
    s(`${NNX}.nnx_tone`, 'Floppy / moves little', 2, 'Floppy, moves little'),
    s(`${NNX}.nnx_resp`, ['Severe chest indrawing', 'Grunting', 'Apnoea / cyanosis'], 2, 'Respiratory distress'),
    s(`${NNX}.nnx_umbilicus`, 'Redness spreading to the skin, pus or offensive', 3, 'Omphalitis'),
    s(`${NNX}.nnx_skin`, ['Many or severe pustules', 'Cold, mottled'], 2, 'Severe pustules / mottled skin'),
    s('c.nn_cord', 'Traditional substance (ash, dung, herbs, toothpaste)', 1, 'Traditional cord application'),
    s(`${ADX}.paed_ex_fontanelle`, 'Bulging', 2, 'Bulging fontanelle (meningitis)'),
    d('hypoglycaemia', 1, 'Low glucose'),
  ], ['Blood culture BEFORE the first antibiotic (never delay it), glucose, FBC, CRP at presentation and at 18–24 h', 'LP if the blood culture is positive, meningitis is suspected, or CRP 50 mg/L or more (NICE NG195) — once stable', 'Malaria test (congenital malaria occurs); bilirubin if jaundiced'],
  ['Antibiotics within 1 hour, by weight and postnatal age: early-onset (first 72 h) — benzylpenicillin with gentamicin (NICE NG195) or ampicillin with gentamicin (WHO); late-onset — per local resistance (cefotaxime with ampicillin / gentamicin)', 'Keep warm (skin-to-skin / incubator), treat glucose under 2.6 mmol/L, expressed breast milk by tube if not sucking, oxygen if SpO₂ under 90–92%', 'Neonatal unit if apnoea, convulsions, shock, unable to feed or under 1.5 kg; avoid ceftriaxone in jaundiced neonates or with calcium infusions (use cefotaxime)'],
  { icd10: 'P36.9', dangerous: true, maxAgeYears: 0 }),

  // ── Infection with rash, sickle cell, safeguarding, development ──────────
  R('measles', 'Measles', [
    s('c.pa_rash', CHILD_RASH[3], 4, 'Rash with cough, runny nose and red eyes'),
    s(`${PX}.px_rash`, 'Generalised maculopapular with red eyes (measles pattern)', 4, 'Measles-pattern rash'),
    s(`${PX}.px_measles`, 'Koplik spots', 4, 'Koplik spots'),
    s(`${PX}.px_measles`, ['Red eyes (conjunctivitis)', 'Mouth ulcers'], 1, 'Conjunctivitis / mouth ulcers'),
    s('c.fv_rash', 'Maculopapular (measles-like)', 3, 'Maculopapular rash with fever'),
    s('c.pa_contacts', 'Measles', 2, 'Measles contact'),
    s('paed.paed_imm_status', UNIMMUNISED, 1, 'Not / incompletely immunised'),
    d('fever', 1, 'Fever'),
  ], ['Notify the LGA disease surveillance officer / NCDC; measles IgM (serum or dried blood spot) per the case definition', 'Look for complications: pneumonia (SpO₂), diarrhoea and dehydration, stridor, corneal clouding, malnutrition (MUAC), encephalitis'],
  ['Vitamin A on day 1 and day 2 (under 6 months 50 000 IU; 6–11 months 100 000 IU; 12 months or over 200 000 IU), a third dose 2–4 weeks later if there are eye signs (WHO)', 'Airborne isolation until 4 days after the rash appears; check and vaccinate contacts', 'Treat complications: pneumonia per WHO, ORS, tetracycline eye ointment for pus or clouding, nutrition support; admit with complications or malnutrition'],
  { icd10: 'B05.9' }),
  R('sickle_dactylitis', 'Hand–foot syndrome (sickle cell dactylitis)', [
    s(`${PX}.px_dactylitis`, 'Yes', 5, 'Painful swelling of the hands / feet'),
    s('pmh.sickle_cell', 'Yes', 2, 'Sickle cell disease'),
    s('c.sk_genotype', SICKLE_GENOTYPES, 2, 'Sickle cell genotype'),
    d('fever', 1, 'Fever'),
  ], ['FBC, reticulocytes, malaria test; blood culture if febrile; X-ray only if osteomyelitis is suspected (not settling)'],
  ['Analgesia by weight (paracetamol, ibuprofen; oral morphine if severe), fluids, warmth', 'Fever with sickle cell disease: treat as sepsis (hyposplenism) — IV ceftriaxone after cultures', 'Often the first sign of sickle cell disease: confirm the genotype; penicillin prophylaxis, folic acid, malaria prevention, PCV / Hib; refer to the sickle cell clinic'],
  { icd10: 'D57.0', maxAgeYears: 6 }),
  R('child_maltreatment', 'Child maltreatment / non-accidental injury (NICE CG89; TEN-4-FACESp bruising)', [
    s('paed.paed_sg_pattern', SG_PATTERNS, 4, 'Injury pattern of concern'),
    s('paed.paed_sg_consistent', SG_ACCOUNT, 4, 'The account does not explain the injury'),
    s('paed.paed_sg_delay', 'Yes, unexplained', 2, 'Unexplained delay in seeking care'),
    s('paed.paed_sg_previous', 'Yes', 2, 'Previous injuries / known to social welfare'),
    s(`${ADX}.paed_ex_skin_survey`, 'Done: other unexplained injuries', 4, 'Other unexplained injuries on the skin survey'),
    s(`${ADX}.paed_ex_demeanour`, 'Withdrawn / frozen watchfulness', 2, 'Frozen watchfulness'),
  ], ['Document verbatim (who, when, how), with a body map and photographs; full skin survey with a chaperone', 'Under 2 years with a suspicious injury: skeletal survey and CT head; FBC and clotting (exclude a bleeding disorder); eye examination for retinal haemorrhages', 'Check the siblings'],
  ['Consultant review the same day; do not discharge until the child is safe', 'Follow the local child-protection procedure (paediatrics, social welfare, Child Rights Act structures); share concerns, not accusations, with the family', 'Treat the injuries; follow up the safeguarding plan'],
  { icd10: 'T74.9', dangerous: true, maxAgeYears: 17 }),
  R('developmental_delay', 'Global developmental delay / regression', [
    s('c.dv_red_flags', DEV_RED_FLAGS.slice(1), 3, 'Developmental red flag'),
    s('paed.paed_milestones', ['Delayed', 'Loss of skills (regression)'], 3, 'Delayed milestones / regression'),
    s('c.dv_domains', ['Gross motor', 'Fine motor', 'Speech and language', 'Social / play'], 2, 'Delayed domain'),
    s('c.dv_risk', ['Did not cry at birth (birth asphyxia)', 'Severe neonatal jaundice / exchange transfusion', 'Meningitis or cerebral malaria', 'Preterm / very low birth weight'], 1, 'Risk factor (cerebral palsy, kernicterus)'),
    s('c.dv_hearing', 'Abnormal', 2, 'Abnormal hearing test'),
  ], ['Formal developmental assessment, hearing and vision tests, growth and head circumference', 'Targeted: thyroid function; CK in a boy not walking by 18 months (Duchenne); genetic / metabolic tests and MRI per paediatric neurology'],
  ['Developmental paediatrics / paediatric neurology referral (loss of skills is urgent)', 'Early physiotherapy, occupational and speech therapy; hearing aids if needed', 'Support the family and school; complete immunisation and nutrition'],
  { icd10: 'F88', maxAgeYears: 15 }),
];

export const OBGYN_DIFFERENTIALS: DifferentialRule[] = [
  // ── Hypertension in pregnancy ─────────────────────────────────────────────
  R('pre_eclampsia', 'Pre-eclampsia (NICE NG133, ISSHP 2021)', [
    d('bp_140_90', 1, 'BP 140/90 or more'),
    d('bp_160_110', 3, 'BP 160/110 or more (severe hypertension)'),
    s('c.ob_gest_weeks', '>19', 2, '20 weeks or more'),
    s('gyn.gestation_weeks', '>19', 2, '20 weeks or more'),
    s(`${OBX}.obx_protein`, ['2+', '3+ or more'], 3, 'Proteinuria 2+ or more'),
    s(`${OBX}.obx_protein`, '1+', 1, 'Proteinuria 1+'),
    s(`${OBX}.obx_pcr`, '>29', 3, 'Protein:creatinine ratio 30 mg/mmol or more'),
    s('c.oa_pet', ['Severe headache', 'Visual disturbance (flashing lights, blurring)', 'Epigastric / right upper abdominal pain'], 3, 'Headache, visual or epigastric symptoms'),
    s('c.oa_pet', 'Sudden swelling of face, hands or feet', 1, 'Sudden swelling'),
    s(`${OBX}.obx_reflexes`, 'Clonus (3 beats or more)', 2, 'Clonus'),
    s(`${OBX}.obx_epigastric`, 'Yes', 2, 'Epigastric / RUQ tenderness'),
    grp(s(`${OBX}.obx_labs`, PET_LABS.slice(1), 3, 'Low platelets, raised liver enzymes or creatinine, haemolysis or low PlGF'), 'pet_labs'),
    // The same maternal organ-dysfunction criteria from entered results (NICE NG133 thresholds), counted once with the answer.
    lab('plt', '<150', 3, 'Platelets under 150 × 10⁹/L', 'pet_labs'),
    lab('alt', '>70', 3, 'ALT over 70 IU/L', 'pet_labs'),
    lab('creatinine', '>=90', 3, 'Creatinine 90 µmol/L or more', 'pet_labs'),
    lab('plt', '<100', 1, 'Platelets under 100 × 10⁹/L (severe features / HELLP)'),
    s('c.ob_risk', ['Chronic hypertension', 'Chronic kidney disease', 'SLE / antiphospholipid syndrome', 'Diabetes (pre-existing)', 'Twin pregnancy'], 1, 'High-risk factor'),
    s('c.ob_previous', 'Previous pre-eclampsia / eclampsia', 1, 'Previous pre-eclampsia'),
  ], ['Repeat BP; urine PCR (or dipstick); FBC (platelets), ALT / AST, creatinine, LDH / film; PlGF-based test at 20–35 weeks where available', 'Fetal assessment: growth scan, liquor, umbilical artery Doppler, CTG', 'Severe features (BP 160/110, symptoms, clonus, platelets under 100, rising creatinine or ALT, HELLP): admit'],
  ['Antihypertensive to keep BP at or under 135/85: labetalol first line (nifedipine if asthmatic; methyldopa an alternative); severe BP 160/110 — oral nifedipine / labetalol or IV labetalol / hydralazine now, recheck in 15–30 minutes (NICE NG133)', 'Magnesium sulfate for severe pre-eclampsia or eclampsia: 4 g IV over 15–20 minutes then 1 g an hour for 24 hours (Zuspan), or the Pritchard IM regimen — as in the dosing guide; check reflexes, breathing and urine output; calcium gluconate antidote ready', 'Delivery is the cure: offer at 37 weeks, earlier for severe or uncontrolled disease after antenatal steroids (24–34+6 weeks) — senior obstetric decision', 'Fluid restriction (about 80 mL/h unless bleeding); BP checks after delivery; aspirin 75–150 mg from 12 weeks in the next pregnancy'],
  { icd10: 'O14.9', dangerous: true, ...OBG }),
  R('eclampsia', 'Eclampsia (fits in pregnancy or after delivery)', [
    s('c.oa_pet', 'Convulsion (fit)', 5, 'Fit in pregnancy / after delivery'),
    d('bp_140_90', 1, 'BP 140/90 or more'),
    d('bp_160_110', 2, 'Severe hypertension'),
    s('c.ob_gest_weeks', '>19', 1, '20 weeks or more'),
    s('gyn.gestation_weeks', '>19', 1, '20 weeks or more'),
    s(`${OBX}.obx_protein`, ['2+', '3+ or more'], 1, 'Proteinuria'),
    s('c.pn_days', '<43', 1, 'Within 6 weeks of delivery'),
  ], ['As for pre-eclampsia, plus glucose and a malaria test; CT / MRI if focal signs, fits despite magnesium or atypical features (cerebral venous thrombosis, haemorrhage, cerebral malaria, meningitis)'],
  ['ABC, left lateral position, oxygen; call the senior obstetrician and anaesthetist', 'Magnesium sulfate now (4 g IV over 15–20 minutes then maintenance; a further fit: 2 g IV) — Zuspan or Pritchard as in the dosing guide; diazepam only if there is no magnesium', 'Control the BP (labetalol / hydralazine / nifedipine); deliver once stable, whatever the gestation', 'Watch for magnesium toxicity, pulmonary oedema, HELLP, abruption and DIC'],
  { icd10: 'O15.9', dangerous: true, ...OBG }),

  // ── Bleeding in later pregnancy and labour ────────────────────────────────
  R('placenta_praevia', 'Placenta praevia (painless bleeding after 20 weeks)', [
    s('c.oa_bleed_pain', 'Painless', 3, 'Painless bleeding'),
    s('c.oa_bleeding', BLEEDING_ANY, 1, 'Vaginal bleeding'),
    s('c.ob_gest_weeks', '>19', 2, '20 weeks or more'),
    s('gyn.gestation_weeks', '>19', 1, '20 weeks or more'),
    s(`${OBX}.obx_lie`, ['Head high / not engaging at term (praevia?)', 'Breech', 'Transverse / oblique'], 2, 'High head / malpresentation'),
    s(`${OBX}.obx_uterus`, 'Soft, non-tender', 2, 'Soft, non-tender uterus'),
    s(`${OBX}.obx_scan`, 'Low-lying placenta / placenta praevia', 5, 'Low-lying placenta on scan'),
    s('c.ob_previous', PREVIOUS_CS, 1, 'Previous caesarean (accreta risk too)'),
  ], ['NO DIGITAL VAGINAL EXAMINATION until the placental site is known — speculum only', 'Ultrasound (transvaginal is safe) for the placental site; FBC, group and crossmatch 4 units, clotting; Kleihauer and anti-D if rhesus negative', 'CTG / fetal heart'],
  ['Resuscitate (two large cannulae, fluids, blood); admit where there is theatre and blood', 'Steroids if 24–34+6 weeks and delivery likely; caesarean section — planned at 36–37 weeks, emergency for heavy bleeding or fetal distress (RCOG Green-top 27a)', 'Previous caesarean with an anterior praevia: assume placenta accreta spectrum — senior team, blood bank, possible hysterectomy'],
  { icd10: 'O44.1', dangerous: true, ...OBG, against: [s(`${OBX}.obx_uterus`, 'Tense, tender, woody hard (abruption?)', 3, 'Hard, tender uterus — abruption')] }),
  R('placental_abruption', 'Placental abruption (painful bleeding, hard tender uterus)', [
    s('c.oa_bleed_pain', OB_BLEED_PAIN[3], 5, 'Constant severe pain with a hard, tender uterus'),
    s(`${OBX}.obx_uterus`, 'Tense, tender, woody hard (abruption?)', 4, 'Woody hard, tender uterus'),
    s(`${OBX}.obx_fh`, ['Present, abnormal rate', 'Absent'], 2, 'Fetal distress / no fetal heart'),
    d('hypotension', 2, 'Shock out of proportion to the visible bleeding'),
    d('bp_140_90', 1, 'Hypertension / pre-eclampsia'),
    s('c.oa_trauma', 'Yes', 2, 'Abdominal trauma'),
    s(`${OBX}.obx_scan`, 'Retroplacental clot', 3, 'Retroplacental clot'),
    s('c.ob_gest_weeks', '>19', 1, '20 weeks or more'),
  ], ['FBC, group and crossmatch 4–6 units, clotting and fibrinogen (DIC), U&E; Kleihauer and anti-D if rhesus negative; bedside clotting test if no laboratory', 'CTG; a normal scan does not exclude abruption'],
  ['Resuscitate (blood loss is often concealed); hourly urine output', 'Live baby in distress: emergency caesarean section; fetal death: vaginal delivery is usually preferred once DIC is corrected (RCOG Green-top 63)', 'Treat DIC with blood products; expect PPH (atony, Couvelaire uterus)'],
  { icd10: 'O45.9', dangerous: true, ...OBG }),
  R('uterine_rupture', 'Uterine rupture (labour after a caesarean, obstructed labour, herbal oxytocics)', [
    s('c.oa_bleed_pain', OB_BLEED_PAIN[4], 5, 'Pain then sudden relief, contractions stopped'),
    s(`${OBX}.obx_uterus`, 'Fetal parts easily felt, loss of contour (rupture?)', 5, 'Fetal parts easily felt'),
    s('c.ob_previous', PREVIOUS_CS, 2, 'Previous caesarean'),
    s('c.ob_previous', 'Five or more births (grand multipara)', 1, 'Grand multipara'),
    d('hypotension', 2, 'Shock'),
    s(`${OBX}.obx_fh`, ['Present, abnormal rate', 'Absent'], 2, 'Fetal distress / loss of the fetal heart'),
  ], ['Clinical diagnosis — do not wait for imaging; FBC, crossmatch 4–6 units, clotting'],
  ['EMERGENCY: resuscitate and call the obstetric and anaesthetic team — immediate laparotomy (repair or hysterectomy)', 'Avoid oxytocin and herbal uterotonics ("agbo") in labour after a caesarean or in obstructed labour'],
  { icd10: 'O71.1', dangerous: true, ...OBG }),
  R('preterm_labour', 'Threatened preterm labour / preterm rupture of membranes (before 37 weeks)', [
    s('c.oa_contractions', 'Yes', 4, 'Regular painful tightenings before 37 weeks'),
    s('c.oa_liquor', ['Clear', 'Green / brown (meconium)', 'Offensive'], 2, 'Membranes ruptured'),
    s('c.ob_previous', 'Previous preterm birth', 1, 'Previous preterm birth'),
    s('c.ob_multiple', 'Twins or more', 1, 'Multiple pregnancy'),
  ], ['Speculum (pooling of liquor, cervical dilatation), high vaginal swab, urinalysis and culture, malaria test; fetal fibronectin or cervical length where available', 'CTG'],
  ['Antenatal corticosteroids at 24–34+6 weeks (WHO 2022); magnesium sulfate for neuroprotection under 32 weeks; tocolysis (nifedipine) only to allow steroids / transfer', 'Preterm prelabour rupture of membranes: erythromycin for 10 days; not co-amoxiclav (necrotising enterocolitis)', 'Deliver where there is neonatal care (in-utero transfer is safest)'],
  { icd10: 'O60.0', ...OBG }),

  // ── Early pregnancy ───────────────────────────────────────────────────────
  R('hyperemesis_gravidarum', 'Hyperemesis gravidarum (RCOG Green-top 69)', [
    s('c.oa_vomiting', PREG_VOMITING[3], 5, 'Cannot keep fluids down, weight loss or ketones'),
    s('c.oa_vomiting', 'Vomiting but keeps some fluids down', 2, 'Vomiting in pregnancy'),
    s('c.oa_puqe', '>12', 3, 'PUQE 13 or more (severe)'),
    s('c.ob_multiple', 'Twins or more', 1, 'Multiple pregnancy'),
    s('exam.general.hydration', ['Moderate dehydration', 'Severe dehydration'], 2, 'Dehydrated'),
  ], ['Urine ketones, U&E (potassium, sodium), glucose, FBC, LFT; TFT if persistent; urinalysis and culture; malaria test if febrile', 'Ultrasound: viability, twins, molar pregnancy'],
  ['IV 0.9% saline with potassium as needed (not dextrose alone); thiamine before any glucose (Wernicke)', 'Antiemetics: cyclizine or promethazine first, then metoclopramide or ondansetron (RCOG 2024 — discuss the small first-trimester risk of ondansetron)', 'Thromboprophylaxis while admitted; day-case rehydration where suitable'],
  { icd10: 'O21.1', ...OBG, against: [
    s('c.oa_pain_site', ['Whole abdomen', 'Upper abdomen / under the right ribs'], 2, 'Abdominal pain — look for another cause'),
    d('fever', 2, 'Fever — look for infection (UTI, malaria, hepatitis)'),
  ] }),
  R('molar_pregnancy', 'Molar pregnancy (gestational trophoblastic disease)', [
    s(`${OBX}.obx_scan`, 'Snowstorm (molar) appearance', 5, 'Molar appearance on ultrasound'),
    s('c.oa_vomiting', PREG_VOMITING[3], 1, 'Severe vomiting'),
    s('c.oa_bleeding', BLEEDING_ANY, 1, 'Bleeding in early pregnancy'),
    s('c.oa_tissue', 'Yes', 1, 'Passed tissue (grape-like vesicles)'),
  ], ['Serum β-hCG (very high), ultrasound; histology of the products; chest X-ray if the hCG persists', 'TFT (hyperthyroidism), FBC, group and save'],
  ['Suction evacuation (not medical) with histology; register for hCG follow-up until normal', 'Rising or plateauing hCG: refer for gestational trophoblastic neoplasia treatment (methotrexate) — highly curable', 'Reliable contraception until follow-up is complete'],
  { icd10: 'O01.9', ...OBG }),
  R('septic_abortion', 'Septic miscarriage / complication of unsafe abortion', [
    s('c.oa_unsafe', 'Yes', 5, 'Recent attempt to end the pregnancy'),
    s(`${OBX}.obx_speculum`, 'Offensive discharge / pus from the os', 3, 'Offensive discharge from the os'),
    s('c.pn_bleeding_now', 'Offensive (smelly) lochia', 3, 'Offensive loss'),
    s('c.pn_delivery', 'Miscarriage / abortion', 1, 'After a miscarriage / abortion'),
    s(`${OBX}.obx_scan`, 'Retained products', 2, 'Retained products'),
    d('fever', 2, 'Fever'), d('tachycardia', 1, 'Tachycardia'), d('hypotension', 2, 'Hypotension'),
  ], ['Blood cultures, FBC, U&E, lactate, clotting, malaria test; group and crossmatch; ultrasound for retained products', 'Erect chest X-ray / ultrasound if uterine or bowel perforation is suspected (instrumentation)'],
  ['Sepsis pathway: IV antibiotics within 1 hour — ceftriaxone + metronidazole (± gentamicin) or per local guideline; fluids', 'Evacuate retained products (MVA) once antibiotics are running; laparotomy for perforation, abscess or no improvement', 'Tetanus prophylaxis if instrumented; anti-D if rhesus negative; non-judgemental care and post-abortion contraception (WHO 2022)'],
  { icd10: 'O08.0', dangerous: true, ...OBG }),

  // ── After delivery ────────────────────────────────────────────────────────
  R('pph', 'Postpartum haemorrhage (WHO 2023 — 500 mL or more, or any loss with shock)', [
    s('c.pn_blood_loss', ['Heavy (over 500 mL)', 'Very heavy (over 1000 mL) / collapsed'], 4, 'Heavy blood loss at delivery'),
    s('c.pn_bleeding_now', ['Heavy fresh bleeding', 'Passing clots'], 3, 'Ongoing heavy bleeding'),
    s(`${OBX}.obx_ebl`, '>499', 4, 'Blood loss 500 mL or more'),
    s(`${OBX}.obx_uterine_tone`, 'Boggy / atonic', 4, 'Atonic uterus (Tone)'),
    s(`${OBX}.obx_placenta`, ['Incomplete / membranes missing', 'Not delivered (retained)'], 3, 'Retained placenta / tissue (Tissue)'),
    s(`${OBX}.obx_tears`, ['Bleeding perineal tear', 'Cervical or vaginal laceration', 'Vulval / vaginal haematoma'], 2, 'Genital tract trauma (Trauma)'),
    s(`${OBX}.obx_shock_index`, '>0.99', 3, 'Shock index 1 or more'),
    d('hypotension', 2, 'Hypotension'), d('tachycardia', 1, 'Tachycardia'),
    s('c.pn_oxytocin', 'No', 1, 'No uterotonic after the birth'),
    s('c.ob_previous', 'Previous postpartum haemorrhage', 1, 'Previous PPH'),
  ], ['Measure the blood loss (calibrated drape / weigh) — estimates under-read; FBC, crossmatch 4–6 units, clotting and fibrinogen, bedside clotting test', 'Find the cause — the 4 Ts: Tone, Trauma, Tissue, Thrombin'],
  ['Call for help; E-MOTIVE bundle at once (WHO 2023): uterine Massage, Oxytocic (oxytocin 10 IU IV / IM then an infusion; ergometrine if not hypertensive; misoprostol if no injectables), Tranexamic acid 1 g IV within 3 hours of birth (repeat once after 30 minutes if still bleeding), IV fluids and blood, Examination of the genital tract', 'Empty the bladder; bimanual compression; retained placenta: manual removal under anaesthesia', 'Refractory: balloon tamponade, non-pneumatic anti-shock garment for transfer, then surgery (B-Lynch, uterine artery ligation, hysterectomy) — senior obstetrician'],
  { icd10: 'O72.1', dangerous: true, ...OBG }),
  R('retained_products', 'Retained products of conception / retained placenta', [
    s(`${OBX}.obx_scan`, 'Retained products', 4, 'Retained products on scan'),
    s(`${OBX}.obx_placenta`, ['Incomplete / membranes missing', 'Not delivered (retained)'], 3, 'Placenta incomplete / retained'),
    s('c.pn_placenta', 'Incomplete or not sure', 3, 'Placenta incomplete or not sure'),
    s(`${OBX}.obx_speculum`, ['Os open', 'Products in the os'], 3, 'Open os / products in the os'),
    s('c.oa_tissue', 'Yes', 1, 'Passed tissue'),
    s('c.pn_bleeding_now', ['Heavy fresh bleeding', 'Passing clots'], 1, 'Heavy bleeding'),
  ], ['Ultrasound; FBC, group and save; β-hCG after a miscarriage'],
  ['Remove products in the os with sponge forceps (relieves cervical shock)', 'Incomplete miscarriage: manual vacuum aspiration (MVA) or misoprostol (WHO 2022); retained placenta: manual removal under anaesthesia', 'Antibiotics if infected; anti-D if rhesus negative'],
  { icd10: 'O03.4', ...OBG }),
  R('puerperal_sepsis', 'Puerperal (maternal) sepsis — endometritis, wound, breast or urine', [
    s('c.pn_fever', ['Fever', 'Fever with rigors'], 2, 'Fever after delivery'),
    d('fever', 2, 'Temperature 38 °C or more'),
    s('c.pn_bleeding_now', 'Offensive (smelly) lochia', 3, 'Offensive lochia'),
    s('c.pn_pain', 'Lower abdominal / womb tenderness', 3, 'Uterine tenderness'),
    s('c.pn_pain', 'Caesarean wound pain or discharge', 2, 'Caesarean wound infection'),
    s('c.pn_labour', 'Yes', 1, 'Prolonged labour / early rupture of membranes / many examinations'),
    s('c.pn_delivery', 'Vaginal, at home / church / with a traditional attendant', 1, 'Delivery without a skilled attendant'),
    d('tachycardia', 1, 'Tachycardia'), d('hypotension', 2, 'Hypotension'),
  ], ['Blood cultures, FBC, CRP, lactate, U&E, malaria test; high vaginal and wound swabs, urine culture; ultrasound for retained products or a collection'],
  ['Sepsis bundle within 1 hour: IV broad-spectrum antibiotics (e.g. co-amoxiclav, or ceftriaxone + metronidazole ± gentamicin; clindamycin if penicillin-allergic — RCOG Green-top 64b), fluids, oxygen', 'Source control: evacuate retained products, drain an abscess or wound, laparotomy for peritonitis or necrotising (group A streptococcal) infection', 'Keep breastfeeding where possible; thromboprophylaxis'],
  { icd10: 'O85', dangerous: true, ...OBG }),

  // ── Gynaecology ───────────────────────────────────────────────────────────
  R('pid', 'Pelvic inflammatory disease (BASHH 2019)', [
    s('c.gy_pain', ['Pelvic pain most days', 'Deep pain during sex', 'Sudden severe lower abdominal pain'], 2, 'Pelvic pain / deep dyspareunia'),
    s('c.gy_discharge', 'Purulent with pelvic pain (cervicitis / PID?)', 3, 'Purulent discharge with pelvic pain'),
    s(`${GYX}.gyx_bimanual`, ['Cervical motion tenderness', 'Adnexal tenderness'], 4, 'Cervical motion / adnexal tenderness'),
    s(`${GYX}.gyx_discharge`, 'Mucopurulent from the os', 2, 'Mucopurulent cervical discharge'),
    s('c.gy_sti_risk', ['New or more than one partner', 'Partner has symptoms', 'Previous STI / PID'], 1, 'STI risk'),
    s('c.gy_instrumentation', 'Yes', 2, 'Recent IUD insertion / instrumentation / abortion'),
    s(`${GYX}.gyx_scan`, 'Tubo-ovarian abscess', 3, 'Tubo-ovarian abscess'),
    d('fever', 1, 'Fever'),
  ], ['Pregnancy test FIRST (ectopic); NAAT for gonorrhoea and chlamydia, HIV and syphilis tests; FBC, CRP', 'Ultrasound if a mass or severe (tubo-ovarian abscess)'],
  ['Treat on clinical suspicion (low threshold): ceftriaxone 1 g IM once + doxycycline 100 mg twice daily + metronidazole 400 mg twice daily for 14 days (BASHH 2019)', 'Admit if severe, pregnant, a tubo-ovarian abscess or no improvement in 72 hours (IV antibiotics; drain an abscess)', 'Treat partners; no sex until both are treated; remove an IUD only if not improving'],
  { icd10: 'N73.9', sex: 'female', minAgeYears: 10, against: [s('gyn.pregnancy_possible', ['Yes', 'Pregnancy confirmed'], 2, 'Possibly pregnant — exclude ectopic pregnancy first')] }),
  R('vaginitis', 'Vaginal discharge — candida, bacterial vaginosis or trichomonas', [
    s('c.gy_discharge', ['White, curdy, itchy (candida?)', 'Thin grey, fishy smell (bacterial vaginosis?)', 'Frothy yellow-green (trichomonas?)'], 4, 'Typical discharge'),
    s(`${GYX}.gyx_discharge`, ['White, curdy', 'Grey, fishy (whiff test positive)', 'Frothy yellow-green'], 3, 'Typical discharge on speculum'),
  ], ['pH, wet mount / Gram stain where available; NAAT for trichomonas, gonorrhoea and chlamydia if at risk; offer HIV and syphilis tests; glucose if candida recurs'],
  ['Candida: clotrimazole pessary / cream, or fluconazole 150 mg by mouth once (not in pregnancy)', 'Bacterial vaginosis: metronidazole 400 mg twice daily for 7 days', 'Trichomonas: metronidazole and treat the partner (BASHH); syndromic management per the Nigeria STI guideline where testing is unavailable'],
  { icd10: 'N76.0', sex: 'female', minAgeYears: 10 }),
  R('uterine_fibroids', 'Uterine fibroids (leiomyomas)', [
    s('c.gy_flow', 'Heavy (flooding, clots, changing pads hourly, over 7 days)', 2, 'Heavy menstrual bleeding'),
    s(`${GYX}.gyx_mass`, 'Irregular, firm, mobile (fibroid?)', 4, 'Irregular, firm, mobile mass'),
    s(`${GYX}.gyx_bimanual`, 'Bulky, irregular uterus', 3, 'Bulky, irregular uterus'),
    s(`${GYX}.gyx_scan`, 'Fibroids', 5, 'Fibroids on ultrasound'),
    s('c.gy_mass', 'Yes — slowly growing over months / years', 2, 'Slowly growing mass'),
    s('c.gy_pressure', ['Frequency / difficulty passing urine', 'Constipation'], 1, 'Pressure symptoms'),
    s('gyn.gyn_problems', 'Fibroids', 2, 'Known fibroids'),
  ], ['Pelvic ultrasound (number, size, FIGO position); FBC and ferritin; pregnancy test', 'Endometrial assessment if 45 or over with heavy bleeding or treatment failure'],
  ['Correct anaemia (iron); tranexamic acid or an NSAID during periods; LNG-IUS if the cavity is not distorted (NICE NG88)', 'GnRH analogue short term before surgery to control bleeding and shrink fibroids', 'Myomectomy (fertility wish — a very common indication in Nigeria) or hysterectomy; uterine artery embolisation where available; blood and cell salvage ready for large fibroids'],
  { icd10: 'D25.9', sex: 'female', minAgeYears: 18, against: [
    s('c.gy_mass', 'Yes — growing quickly', 2, 'Rapid growth — consider sarcoma or an ovarian mass'),
    s('c.gy_irregular', 'After the menopause (12 months or more without a period)', 2, 'Postmenopausal bleeding / growth — exclude malignancy'),
  ] }),
  R('abnormal_uterine_bleeding', 'Abnormal uterine bleeding (FIGO PALM-COEIN)', [
    s('c.gy_flow', 'Heavy (flooding, clots, changing pads hourly, over 7 days)', 3, 'Heavy menstrual bleeding'),
    s('c.gy_cycle', ['Under 21 days', 'Over 35 days / irregular'], 2, 'Irregular cycle (ovulatory dysfunction)'),
    s('c.gy_irregular', 'Between periods (intermenstrual)', 2, 'Intermenstrual bleeding'),
    s('c.bleed_disorder', 'Yes', 1, 'Bleeding disorder / easy bruising'),
  ], ['Pregnancy test, FBC and ferritin; TFT / prolactin if indicated; coagulation screen (von Willebrand) if heavy since the first period', 'Pelvic ultrasound; endometrial biopsy if 45 or over, persistent intermenstrual bleeding, or risk factors (obesity, PCOS, tamoxifen)', 'Speculum and cervical screening'],
  ['Treat by cause (PALM-COEIN): LNG-IUS, tranexamic acid, NSAID, combined pill or progestogen (NICE NG88)', 'Iron; transfuse only for symptomatic severe anaemia', 'Refer for a structural cause, failed medical treatment or concern for malignancy'],
  { icd10: 'N93.9', sex: 'female', minAgeYears: 10 }),
  R('endometrial_cancer', 'Endometrial cancer (postmenopausal bleeding — urgent suspected cancer pathway)', [
    s('c.gy_irregular', 'After the menopause (12 months or more without a period)', 5, 'Postmenopausal bleeding'),
    s('c.gy_cycle', 'Postmenopausal', 1, 'Postmenopausal'),
    s(`${GYX}.gyx_scan`, 'Endometrium 4 mm or more (postmenopausal)', 4, 'Endometrium 4 mm or more'),
    s('c.gy_hrt_tamoxifen', 'Yes', 1, 'HRT / tamoxifen'),
    d('age_over_50', 1, 'Over 50'),
    s('pmh.diabetes', 'Yes', 1, 'Diabetes'),
  ], ['Transvaginal ultrasound (endometrial thickness); endometrial (pipelle) or hysteroscopic biopsy if 4 mm or more or bleeding recurs', 'Speculum examination of the cervix; FBC'],
  ['Urgent suspected cancer pathway — postmenopausal bleeding at 55 or over (NICE NG12): seen within 2 weeks', 'Confirmed cancer: staging MRI / CT and the gynae-oncology tumour board; total hysterectomy with bilateral salpingo-oophorectomy ± nodes'],
  { icd10: 'C54.1', dangerous: true, sex: 'female', minAgeYears: 35 }),
  R('cervical_cancer', 'Cervical cancer', [
    s('c.gy_irregular', ['After sex (post-coital)', 'Between periods (intermenstrual)'], 3, 'Post-coital / intermenstrual bleeding'),
    s('c.gy_irregular', 'After the menopause (12 months or more without a period)', 2, 'Postmenopausal bleeding'),
    s('c.gy_discharge', 'Blood-stained or offensive (cancer?)', 3, 'Blood-stained, offensive discharge'),
    s(`${GYX}.gyx_cervix`, 'Ulcer or growth (cancer?)', 5, 'Cervical ulcer / growth'),
    s(`${GYX}.gyx_cervix`, 'Bleeds on contact / friable', 2, 'Contact bleeding'),
    s(`${GYX}.gyx_via`, 'Suspicious for cancer', 5, 'Suspicious for cancer on screening'),
    s('c.gy_cx_screen', ['Never screened', 'Over 5 years ago'], 1, 'Not screened'),
    s('gyn.cervical_screen', ['Never screened', 'Over 5 years ago'], 1, 'Not screened'),
    s('pmh.hiv', 'Yes', 1, 'HIV (higher risk)'),
    s(`${GYX}.gyx_bimanual`, 'Fixed / frozen pelvis', 2, 'Fixed pelvis'),
  ], ['Speculum and punch biopsy of any visible lesion (do not wait for a screening test)', 'Staging (FIGO 2018): examination, MRI pelvis / CT, chest X-ray, U&E (ureteric obstruction); HIV test'],
  ['Urgent gynae-oncology referral (NICE NG12) and tumour board', 'Early stage: radical hysterectomy or chemoradiation; locally advanced: chemoradiation; palliative care for advanced disease', 'Prevention: screen-and-treat with an HPV test or VIA from 30 (25 with HIV), ablation / LEEP (WHO 2021); HPV vaccine for girls 9–14'],
  { icd10: 'C53.9', dangerous: true, sex: 'female', minAgeYears: 18 }),
  R('ovarian_cancer', 'Ovarian cancer (bloating, pelvic mass, raised CA-125)', [
    s('c.gy_pressure', 'Persistent bloating or early fullness', 3, 'Persistent bloating / early fullness'),
    s('c.gy_pressure', 'Weight loss', 1, 'Weight loss'),
    s(`${GYX}.gyx_mass`, 'Fixed, irregular, with ascites (ovarian cancer?)', 5, 'Fixed irregular mass with ascites'),
    s(`${GYX}.gyx_scan`, 'Complex or solid ovarian mass', 4, 'Complex / solid ovarian mass'),
    s(`${GYX}.gyx_ca125`, '>34', 3, 'CA-125 35 U/mL or more'),
    s(`${GYX}.gyx_rmi`, '>200', 4, 'RMI over 200'),
    d('age_over_50', 1, 'Over 50'),
  ], ['CA-125 and pelvic / abdominal ultrasound (NICE CG122); RMI; CT chest, abdomen and pelvis if RMI over 200', 'Under 40 with a complex mass: AFP and β-hCG (germ cell tumour)'],
  ['Urgent suspected cancer pathway; gynae-oncology tumour board — do not aspirate or biopsy a suspicious ovarian mass through the skin', 'Surgical staging and cytoreduction ± neoadjuvant chemotherapy (carboplatin-based); BRCA testing where available'],
  { icd10: 'C56.9', dangerous: true, sex: 'female', minAgeYears: 18 }),
  R('pcos', 'Polycystic ovary syndrome (Rotterdam criteria)', [
    s('c.gy_cycle', 'Over 35 days / irregular', 2, 'Infrequent / irregular periods'),
    s('c.gy_fertility', 'Excess hair, acne or weight gain', 2, 'Hyperandrogenism'),
    s(`${GYX}.gyx_androgen`, ['Hirsutism / acne', 'Acanthosis nigricans'], 2, 'Hirsutism / acne / acanthosis'),
    s(`${GYX}.gyx_scan`, 'Polycystic ovaries', 2, 'Polycystic ovaries on scan'),
    s('c.gy_fertility', 'Irregular or absent periods', 1, 'Irregular periods'),
  ], ['Pregnancy test; testosterone and SHBG; TSH, prolactin, FSH / LH; 17-OH progesterone if early onset', 'HbA1c / glucose, lipids, BP (metabolic risk); ultrasound is not needed in adolescents'],
  ['Weight management and exercise; combined pill for cycle control and hirsutism (check UKMEC)', 'Fertility: letrozole first line for ovulation induction (International PCOS guideline 2023); metformin if glucose is impaired', 'Protect the endometrium if fewer than 4 periods a year'],
  { icd10: 'E28.2', sex: 'female', minAgeYears: 12, maxAgeYears: 55, against: [s(`${GYX}.gyx_androgen`, 'Virilisation (deep voice, clitoromegaly)', 3, 'Virilisation — exclude an androgen-secreting tumour')] }),
  R('subfertility', 'Subfertility (no pregnancy after 1 year of regular unprotected sex) — assess the couple', [
    s('c.gy_trying_years', '>0.9', 3, 'Trying for a year or more'),
    s('c.gy_fertility', ['Irregular or absent periods', 'Previous pelvic infection / PID', 'Complications after an abortion or D&C', 'Previous pelvic or tubal surgery', 'Partner semen analysis abnormal'], 2, 'Fertility factor'),
    s('gyn.gyn_problems', 'Infertility', 2, 'Infertility reported'),
  ], ['Both partners together: semen analysis (male factor in about half of couples in Nigeria); mid-luteal progesterone, FSH / LH, prolactin, TSH; rubella, HIV, hepatitis B / C and syphilis', 'Tubal patency (HSG or HyCoSy) — tubal damage after infection or unsafe abortion is common; pelvic ultrasound'],
  ['Lifestyle (weight, smoking, alcohol), folic acid; intercourse every 2–3 days', 'Treat the cause: ovulation induction (letrozole / clomifene with monitoring), tubal surgery or IVF; male-factor referral (urology / andrology)', 'Psychological support; avoid costly unproven herbal or "spiritual" treatments'],
  { icd10: 'N97.9' }),
];
