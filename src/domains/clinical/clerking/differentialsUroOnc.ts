/**
 * Differential rules for urology and oncology (specialty audit batch 4b,
 * 30 Nov 2026).
 *
 * Urology (male-only rules carry sex: 'male'): benign prostatic enlargement,
 * prostate cancer, obstructed infected kidney, urethral stricture, priapism,
 * erectile dysfunction, phimosis, paraphimosis, balanitis, circumcision
 * complications, testicular cancer, varicocele and posterior urethral
 * valves. Urological cancer (visible haematuria), ureteric colic, UTI,
 * retention, schistosomiasis, torsion and epididymo-orchitis keep their ids
 * and are strengthened.
 *
 * Oncology: neutropenic sepsis, hypercalcaemia of malignancy, superior vena
 * cava obstruction and tumour lysis syndrome; metastatic spinal cord
 * compression (spinal_metastasis, batch 2) and occult malignancy are
 * strengthened. Suspected cancers link to the tumour board.
 *
 * Sources (short): EAU 2024 guidelines (male LUTS, urolithiasis, priapism,
 * urethral strictures, testicular cancer, sexual health); NICE NG12
 * (suspected cancer, 2015 / 2023), NG131 (prostate cancer), CG97 (LUTS), NG118
 * (renal colic); AUA priapism 2022; BAUS haematuria; NICE NG234 (MSCC, 2023),
 * NG151 (neutropenic sepsis, 2020); ESMO oncological emergencies; Cairo–Bishop
 * TLS; ECOG.
 */
import type { DifferentialRule } from './types';
import { ONC_EMERGENCY } from './modulesSpecialties';
import { grp, lab } from './labs';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[]; sex?: 'male' | 'female'; minAgeYears?: number; maxAgeYears?: number } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

const UX = 'exam.uro_exam';
const OX = 'exam.onc_exam';
const VOIDING = ['Weak stream', 'Hesitancy', 'Straining', 'Incomplete emptying', 'Dribbling at the end'];

export const UROLOGY_DIFFERENTIALS: DifferentialRule[] = [
  R('bph', 'Benign prostatic enlargement with LUTS (IPSS)', [
    s('c.ur_luts', VOIDING, 2, 'Voiding symptoms'),
    s('c.ur_luts', ['Frequency', 'Urgency', 'Up 2 or more times at night'], 1, 'Storage symptoms / nocturia'),
    s('c.ur_ipss', '>7', 2, 'IPSS 8 or more'),
    s(`${UX}.urx_dre`, 'Smooth, enlarged, rubbery (benign)', 3, 'Smooth enlarged prostate'),
    s(`${UX}.urx_qmax`, '<10', 1, 'Qmax under 10 mL/s'),
    s(`${UX}.urx_imaging`, 'Large prostate / thick-walled bladder', 2, 'Large prostate on scan'),
    d('age_over_50', 1, 'Over 50'),
  ], ['Urinalysis, U&E (creatinine), frequency–volume chart, post-void residual; PSA after counselling (NICE CG97 / NG131)', 'Ultrasound of the kidneys if creatinine raised or retention'],
  ['Lifestyle (evening fluids, caffeine, alcohol); alpha-blocker (tamsulosin) for moderate–severe symptoms; add finasteride if the prostate is large (over 30 mL / PSA over 1.5)', 'Surgery (TURP or open prostatectomy) for retention, recurrent UTI, stones, bleeding, upper-tract dilatation or failed medicines — urology', 'Chronic retention with a raised creatinine: catheterise, watch for post-obstructive diuresis'],
  { icd10: 'N40.1', sex: 'male', minAgeYears: 40 }),
  R('prostate_cancer', 'Prostate cancer (incidence and mortality are higher in Black men)', [
    s(`${UX}.urx_dre`, 'Hard, nodular or craggy (cancer?)', 5, 'Hard / craggy prostate'),
    s('c.ur_psa', '>4', 3, 'PSA over 4 ng/mL'),
    s('c.ur_bone_pain', 'Yes', 2, 'Bone pain / weight loss'),
    s('c.ur_risk', 'Father or brother with prostate cancer', 1, 'Family history'),
    s('c.ur_luts', VOIDING, 1, 'LUTS'),
    d('age_over_50', 1, 'Over 50'),
  ], ['PSA (age-specific threshold; NICE NG12: refer if above the age range or an abnormal DRE); multiparametric MRI before biopsy where available, then transrectal / transperineal biopsy (Gleason / ISUP grade)', 'Staging: bone scan / CT if high risk; ALP, U&E, FBC'],
  ['Urgent suspected cancer pathway to urology and the tumour board', 'Localised: active surveillance, radical prostatectomy or radiotherapy; metastatic: androgen deprivation (orchidectomy is effective and affordable, or LHRH analogue with anti-androgen cover) ± docetaxel / abiraterone', 'Back pain with leg weakness: metastatic cord compression pathway (dexamethasone and MRI the same day)'],
  { icd10: 'C61', dangerous: true, sex: 'male', minAgeYears: 40 }),
  R('obstructed_infected_kidney', 'Obstructed, infected kidney (stone with fever) — urological emergency', [
    s('c.ur_colic', 'Colic with fever or rigors', 5, 'Colic with fever / rigors'),
    s(`${UX}.urx_imaging`, 'Stone with hydronephrosis', 3, 'Obstructing stone'),
    s(`${UX}.urx_renal_angle`, 'Tender', 1, 'Renal angle tenderness'),
    d('fever', 2, 'Fever'), d('hypotension', 2, 'Hypotension'),
  ], ['Blood and urine cultures, FBC, U&E, lactate; ultrasound or CT KUB'],
  ['Sepsis bundle (IV antibiotics within 1 hour, fluids) and URGENT decompression — nephrostomy or ureteric stent (EAU 2024); definitive stone treatment later'],
  { icd10: 'N13.6', dangerous: true }),
  R('urethral_stricture', 'Urethral stricture (after gonorrhoea, catheters or a fall astride)', [
    s('c.ur_urethral', ['Urethral discharge (gonorrhoea) in the past', 'Previous catheter or instrumentation', 'Fall astride / pelvic fracture', 'Thin, spraying stream for years'], 3, 'Urethritis, instrumentation or straddle injury'),
    s('c.ur_luts', ['Weak stream', 'Straining', 'Spraying / split stream'], 2, 'Poor, spraying stream'),
    s(`${UX}.urx_imaging`, 'Urethral stricture on urethrogram', 5, 'Stricture on urethrogram'),
    s(`${UX}.urx_qmax`, '<10', 1, 'Low flow'),
    d('age_under_40', 1, 'Younger man with obstructive symptoms'),
  ], ['Uroflowmetry, post-void residual; retrograde and micturating urethrogram; urethroscopy'],
  ['Retention: do not force a catheter — suprapubic catheter; urology referral', 'Urethrotomy for a short bulbar stricture; urethroplasty (the definitive treatment) for long, recurrent or post-traumatic strictures (EAU)'],
  { icd10: 'N35.9', sex: 'male' }),
  R('priapism', 'Ischaemic priapism (emergency — erection over 4 hours)', [
    s('c.ur_priapism_hours', '>3.9', 4, 'Erection over 4 hours'),
    s('c.ur_priapism_type', 'Painful, fully rigid (ischaemic)', 4, 'Painful, fully rigid'),
    s(`${UX}.urx_penis`, 'Rigid shafts with a soft glans (priapism)', 3, 'Rigid shafts, soft glans'),
    s(`${UX}.urx_cavernosal_gas`, 'Dark, acidotic, hypoxic (ischaemic)', 4, 'Ischaemic corporal gas'),
    s('c.ur_priapism_cause', ['Sickle cell disease', 'Injection into the penis', 'Sildenafil / tramadol / herbal "manpower" products', 'Antipsychotic / trazodone', 'Leukaemia / cancer'], 2, 'Recognised cause'),
    s('pmh.sickle_cell', 'Yes', 1, 'Sickle cell disease'),
    s('c.sk_crisis_type', 'Painful prolonged erection', 3, 'Sickle crisis with priapism'),
  ], ['Corporal blood gas (dark, pH under 7.25, low pO₂ = ischaemic); FBC, reticulocytes, sickle test; urine drug screen'],
  ['EMERGENCY (erectile function is lost after 24–48 h): analgesia / penile block, corporal aspiration ± saline irrigation, then intracavernosal phenylephrine with BP / pulse monitoring (EAU / AUA); shunt surgery if failing', 'Sickle cell disease: hydrate, oxygen, analgesia — but do not delay aspiration for exchange transfusion; recurrent stuttering priapism: haematology and urology', 'Non-ischaemic (painless, after injury): not an emergency — observe, embolise if persistent'],
  { icd10: 'N48.3', dangerous: true, sex: 'male' }),
  R('erectile_dysfunction', 'Erectile dysfunction', [
    s('c.ur_iief', '<22', 3, 'IIEF-5 21 or less'),
    s('c.ur_ed', ['Gradual loss (vascular / diabetes)', 'After pelvic surgery or injury'], 2, 'Organic pattern'),
    s('pmh.diabetes', 'Yes', 1, 'Diabetes'), s('pmh.hypertension', 'Yes', 1, 'Hypertension'),
  ], ['Glucose / HbA1c, lipids, BP, morning testosterone, TSH, prolactin if libido low; cardiovascular risk (ED predicts heart disease)'],
  ['Treat risk factors; PDE5 inhibitor (sildenafil / tadalafil) unless on nitrates; avoid unregulated herbal "manpower" products (priapism, hidden sildenafil); psychosexual support'],
  { icd10: 'N52.9', sex: 'male', minAgeYears: 18 }),
  R('phimosis', 'Phimosis (pathological) / lichen sclerosus (BXO)', [
    s('c.ur_foreskin', ['Cannot retract — ballooning or spraying', 'Cannot retract — white scarred ring (lichen sclerosus)'], 4, 'Non-retractile foreskin'),
    s(`${UX}.urx_penis`, 'Phimosis (tight foreskin)', 3, 'Tight foreskin'),
  ], ['Urinalysis; glucose in adults (diabetic balanitis)'],
  ['Physiological non-retraction in young boys needs no treatment; topical steroid for 4–6 weeks; circumcision for a scarred ring (BXO), recurrent balanoposthitis or retention'],
  { icd10: 'N47.1', sex: 'male' }),
  R('paraphimosis', 'Paraphimosis (foreskin trapped behind the glans) — reduce now', [
    s('c.ur_foreskin', 'Stuck behind the glans with swelling (paraphimosis)', 5, 'Foreskin stuck behind the glans'),
    s(`${UX}.urx_penis`, 'Paraphimosis (swollen ring behind the glans)', 5, 'Swollen ring behind the glans'),
  ], ['Clinical'],
  ['Urgent manual reduction after a penile block / analgesia (compress the oedema, push the glans back); dorsal slit if it fails; circumcision later', 'Always replace the foreskin after catheterisation or cleaning'],
  { icd10: 'N47.2', dangerous: true, sex: 'male' }),
  R('balanitis', 'Balanitis / balanoposthitis', [
    s('c.ur_foreskin', 'Red, sore glans with discharge (balanitis)', 4, 'Red, sore glans'),
    s(`${UX}.urx_penis`, 'Balanitis', 3, 'Balanitis'),
    s('pmh.diabetes', 'Yes', 1, 'Diabetes'),
  ], ['Swab; glucose / HbA1c; STI screen in adults'],
  ['Hygiene with saline, avoid soaps; topical clotrimazole (candida) or antibiotic if bacterial; treat diabetes; circumcision if recurrent'],
  { icd10: 'N48.1', sex: 'male' }),
  R('circumcision_complication', 'Complication of circumcision (bleeding, infection, glans injury, fistula, meatal stenosis)', [
    s('c.ur_circumcision', ['Bleeding that will not stop', 'Infection / swelling', 'Injury to the glans / part of the glans removed', 'Too much skin removed / buried penis', 'Fistula, narrow opening or poor stream', 'Plastibell ring stuck / retained'], 5, 'Complication after circumcision'),
    s(`${UX}.urx_penis`, ['Glans or urethral injury after circumcision', 'Meatal stenosis'], 4, 'Glans / urethral injury or meatal stenosis'),
    s('c.ur_circ_by', ['Nurse or unlicensed practitioner', 'Traditional circumciser'], 1, 'Circumcised outside a hospital'),
  ], ['FBC and clotting if bleeding (screen for haemophilia in a bleeding baby); urinalysis; voiding observation'],
  ['Bleeding: pressure, then suture the bleeding vessel under anaesthesia; check for a bleeding disorder', 'Glans amputation: keep the amputated part cold and moist and refer at once for reattachment (plastic / paediatric urology); fistula, meatal stenosis or excess skin loss: reconstructive repair after healing', 'Retained Plastibell: remove; infection: antibiotics and wound care'],
  { icd10: 'N99.8', sex: 'male' }),
  R('testicular_cancer', 'Testicular cancer (painless testicular lump)', [
    s('c.ur_testis', 'Painless lump in the testis', 5, 'Painless testicular lump'),
    s(`${UX}.urx_testis`, 'Hard, painless mass in the testis', 5, 'Hard testicular mass'),
    s('exam.local_lump.lump_transillumination', 'Negative', 1, 'Does not transilluminate'),
    d('age_under_40', 1, 'Young man (15–45)'),
  ], ['Scrotal ultrasound urgently; AFP, β-hCG, LDH before surgery; CT chest, abdomen and pelvis for staging'],
  ['Urgent suspected cancer pathway (NICE NG12); radical inguinal orchidectomy (never a scrotal incision); sperm banking where possible; oncology and tumour board — highly curable'],
  { icd10: 'C62.9', dangerous: true, sex: 'male', minAgeYears: 12 }),
  R('varicocele', 'Varicocele', [
    s('c.ur_testis', ['Bag-of-worms swelling, worse standing (varicocele?)', 'Dragging ache / subfertility'], 4, 'Bag of worms, worse standing'),
    s(`${UX}.urx_testis`, 'Bag of worms above the testis', 4, 'Bag of worms above the testis'),
  ], ['Scrotal Doppler ultrasound; semen analysis if subfertile; a new right-sided or non-reducing varicocele: renal ultrasound (renal tumour)'],
  ['Scrotal support and analgesia; varicocelectomy or embolisation for pain, testicular atrophy in adolescents, or subfertility with abnormal semen (EAU)'],
  { icd10: 'I86.1', sex: 'male', minAgeYears: 10 }),
  R('posterior_urethral_valves', 'Posterior urethral valves (boy with a poor stream or wetting)', [
    s('c.ur_child_stream', 'Yes', 4, 'Boy with poor stream / straining / wetting'),
    s(`${UX}.urx_bladder`, 'Palpable / dull to percussion', 2, 'Palpable bladder'),
    s(`${UX}.urx_imaging`, 'Large prostate / thick-walled bladder', 1, 'Thick-walled bladder'),
  ], ['Ultrasound (bilateral hydronephrosis, thick bladder), micturating cystourethrogram; U&E'],
  ['Urinary catheter (small feeding tube) and urgent paediatric urology — endoscopic valve ablation; long-term kidney follow-up'],
  { icd10: 'Q64.2', dangerous: true, sex: 'male', maxAgeYears: 12 }),
];

export const ONCOLOGY_DIFFERENTIALS: DifferentialRule[] = [
  R('neutropenic_sepsis', 'Neutropenic sepsis (fever within 6 weeks of chemotherapy)', [
    s('c.oc_emergency', 'Fever or feeling unwell within 6 weeks of chemotherapy', 5, 'Fever / unwell after chemotherapy'),
    s('c.oc_last_chemo', '<43', 2, 'Chemotherapy in the last 6 weeks'),
    grp(s(`${OX}.ocx_neutrophils`, '<0.51', 4, 'Neutrophils 0.5 or less'), 'neut05'),
    lab('neut', '<=0.5', 4, 'Neutrophils 0.5 × 10⁹/L or less', 'neut05'),
    lab('neut', '<1', 2, 'Neutrophils under 1.0 × 10⁹/L'),
    d('fever', 2, 'Fever'), d('tachycardia', 1, 'Tachycardia'), d('hypotension', 2, 'Hypotension'),
  ], ['Do not wait for the count: blood cultures (peripheral and line), FBC, U&E, LFT, CRP, lactate; urine; chest X-ray if chest signs; malaria test'],
  ['Empirical IV piperacillin-tazobactam within 1 hour of arrival (NICE NG151) — or per local policy; fluids; reassess at 24–48 h', 'Inform the treating oncologist; delay further chemotherapy; G-CSF per oncology'],
  { icd10: 'D70.1', dangerous: true }),
  R('hypercalcaemia_malignancy', 'Hypercalcaemia of malignancy', [
    s('c.oc_emergency', 'Thirst, confusion, constipation, vomiting', 4, 'Thirst, confusion, constipation, vomiting'),
    grp(s(`${OX}.ocx_calcium`, '>2.6', 4, 'Corrected calcium over 2.6 mmol/L'), 'ca26'),
    // Corrected for albumin when an albumin is on file, else total calcium.
    lab('calcium_adj', '>2.6', 4, 'Corrected calcium over 2.6 mmol/L', 'ca26'),
    s('c.oc_site', ['Breast', 'Lung', 'Lymphoma / leukaemia / myeloma', 'Bladder / kidney', 'Head and neck'], 1, 'Cancer commonly causing hypercalcaemia'),
    d('altered_mentation', 1, 'Confusion'),
  ], ['Corrected calcium, U&E, phosphate, magnesium, ALP; PTH (low in malignancy); ECG (short QT)'],
  ['IV 0.9% saline 3–4 L over 24 hours (watch for overload), then IV zoledronic acid (dose by renal function) or pamidronate; stop thiazides, calcium and vitamin D', 'Treat the cancer; severe (over 3.5 mmol/L) or confused: HDU'],
  { icd10: 'E83.52', dangerous: true }),
  R('svco', 'Superior vena cava obstruction', [
    s('c.oc_emergency', 'Swelling of the face, neck or arm, headache, breathless lying flat', 4, 'Face / arm swelling, headache, orthopnoea'),
    s(`${OX}.ocx_svco`, ['Face / arm swelling with distended neck and chest veins', 'With stridor or confusion'], 5, 'Distended neck and chest veins'),
    s('c.oc_site', ['Lung', 'Lymphoma / leukaemia / myeloma'], 1, 'Lung cancer / lymphoma'),
  ], ['CT chest with contrast; tissue diagnosis BEFORE steroids if lymphoma is possible (steroids can spoil the biopsy)'],
  ['Sit up, oxygen; stridor or confusion: emergency — airway, dexamethasone, urgent stenting', 'Endovascular stent for rapid relief; chemotherapy / radiotherapy by histology (oncology / tumour board)'],
  { icd10: 'I87.1', dangerous: true }),
  R('tumour_lysis', 'Tumour lysis syndrome (after starting treatment for a bulky, chemosensitive cancer)', [
    s('c.oc_emergency', 'Little urine, cramps or palpitations after starting treatment', 4, 'Oliguria, cramps or palpitations after starting treatment'),
    s(`${OX}.ocx_tls`, ['Potassium raised', 'Phosphate raised', 'Urate raised', 'Calcium low', 'Creatinine rising'], 4, 'Laboratory tumour lysis'),
    s('c.oc_site', ['Lymphoma / leukaemia / myeloma', 'Childhood cancer (Burkitt, retinoblastoma, Wilms)'], 2, 'Burkitt / leukaemia / lymphoma'),
  ], ['U&E, potassium, phosphate, calcium, urate, LDH every 6–8 hours in the first days; ECG (Cairo–Bishop)'],
  ['Prevention: hydration (3 L/m²/day), allopurinol or rasburicase for high risk (Burkitt lymphoma in Nigerian children is very high risk)', 'Established: treat hyperkalaemia, avoid calcium unless symptomatic, renal team for dialysis'],
  { icd10: 'E88.3', dangerous: true }),
];

/** Batch 4b additions to existing urology / oncology rules (applied in differentialsSpecialties.ts). */
export const URO_ONC_EXTENSIONS = {
  urological_cancer: {
    supports: [
      s('c.ur_haematuria', 'Visible, painless', 5, 'Visible painless haematuria'),
      s('c.ur_haematuria', 'Visible, with clots or retention', 3, 'Clot retention'),
      s('c.ur_risk', ['Smoker / ex-smoker', 'Dyes, rubber or petrochemical work', 'Swims or farms in fresh water (schistosomiasis)'], 1, 'Smoking / occupational / schistosomiasis (squamous bladder cancer)'),
      s(`${UX}.urx_imaging`, 'Kidney or bladder mass', 4, 'Kidney or bladder mass'),
      s('c.oc_red_flags', 'Visible haematuria (45 or over)', 2, 'NICE NG12 red flag'),
      d('age_over_40', 1, 'Over 40'),
    ],
    investigations: ['Urinalysis and culture (exclude infection — but do not attribute visible haematuria to a UTI without proof), U&E, FBC; PSA (with counselling) in men', 'Ultrasound / CT urogram and flexible cystoscopy (BAUS haematuria pathway); urine for schistosome ova and cytology in endemic areas'],
    management: ['Urgent suspected cancer pathway (NICE NG12): unexplained visible haematuria at 45 or over, or visible haematuria persisting after a treated UTI — urology within 2 weeks', 'Clot retention: three-way catheter and bladder washout', 'Tumour board for any confirmed bladder, kidney or upper-tract tumour'],
  },
  ureteric_colic: { supports: [
    s('c.ur_colic', 'Loin-to-groin colicky pain', 4, 'Loin-to-groin colic'),
    s(`${UX}.urx_imaging`, ['Stone with hydronephrosis', 'Stone without obstruction'], 4, 'Stone on imaging'),
    s('c.ur_stones', 'Yes', 1, 'Previous stones'),
  ], management: ['NSAID (IM / PR diclofenac or oral ibuprofen) first line, paracetamol IV if NSAIDs are contraindicated; avoid antispasmodics (NICE NG118)', 'CT KUB within 24 hours (ultrasound in pregnancy / young people); tamsulosin for distal stones 5–10 mm (medical expulsive therapy)', 'EMERGENCY decompression if fever / sepsis, a single kidney, bilateral obstruction or AKI; ureteroscopy / shock-wave lithotripsy for stones that do not pass'] },
  uti: { supports: [
    s(`${UX}.urx_dipstick`, ['Nitrites', 'Leucocytes'], 2, 'Nitrites / leucocytes on dipstick'),
    s(`${UX}.urx_renal_angle`, 'Tender', 2, 'Renal angle tenderness (pyelonephritis)'),
  ] },
  urinary_retention: { supports: [
    s('c.ur_retention', ['Episode of acute retention', 'Dribbling with a large bladder (overflow)'], 3, 'Retention'),
    s(`${UX}.urx_bladder`, 'Palpable / dull to percussion', 3, 'Palpable bladder'),
    s(`${UX}.urx_pvr`, '>300', 2, 'Residual over 300 mL'),
  ] },
  schistosomiasis: { supports: [
    s('c.ur_haematuria', 'At the end of urination (terminal — schistosomiasis?)', 4, 'Terminal haematuria'),
    s('c.ur_risk', 'Swims or farms in fresh water (schistosomiasis)', 2, 'Fresh-water exposure'),
  ] },
  testicular_torsion: { supports: [s(`${UX}.urx_testis`, 'High-riding, horizontal lie', 4, 'High-riding, horizontal testis')] },
  epididymo_orchitis: { supports: [s(`${UX}.urx_testis`, 'Swollen, tender', 3, 'Swollen tender testis')] },
  spinal_metastasis: { supports: [
    s('c.oc_emergency', ONC_EMERGENCY[1], 5, 'Known / suspected cancer with back pain and neurology'),
    s(`${OX}.ocx_spine`, 'Spinal tenderness with weakness, sensory level or sphincter loss', 4, 'Spinal tenderness with neurological deficit'),
    s('c.ur_bone_pain', 'Yes', 1, 'Bone pain (prostate cancer)'),
  ] },
  malignancy: { supports: [
    s('c.oc_red_flags', ['Unexplained weight loss', 'A lump (breast, neck, testis, abdomen, bone)', 'Unexplained persistent bone pain', 'Night sweats or fevers with lymph nodes', 'Painless jaundice with weight loss', 'Unexplained iron-deficiency anaemia'], 3, 'NICE NG12 red flag'),
    s(`${OX}.ocx_m`, 'M1', 3, 'Distant metastasis'),
  ] },
  space_occupying_lesion: { supports: [s('c.oc_emergency', 'Severe headache, vomiting, fits or new weakness', 3, 'Cancer with raised-pressure symptoms (brain metastasis?)')] },
};
