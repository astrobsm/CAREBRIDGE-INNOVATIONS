/**
 * Rule-based differential diagnosis support.
 *
 * Each rule lists the documented findings that SUPPORT or argue AGAINST a
 * diagnosis, with the reason shown to the clinician. The engine adds up the
 * matched weights to RANK suggestions; the number is an ordering aid, not a
 * probability, and is never shown as one. Dangerous ("can't miss") diagnoses
 * are flagged whenever they are considered.
 *
 * Keys: c.<question>            any presenting-complaint answer
 *       exam.<section>.<question>
 *       pmh.<comorbidity>       'Yes' / 'No' / 'Unknown'
 *       social.<question>, gyn.<question>
 *       d.<flag>                derived from vitals / demographics (see
 *                               derivedFlags in engine.ts)
 *       complaint.<id>, ros.<symptom>, hx.drug_high_risk  (see differentialsMore.ts)
 *       lab.<analyteKey>        the patient's entered results, latest within
 *                               the analyte's window, canonical units
 *                               (labs.ts); numeric (>=N, <N…) or flag (high,
 *                               low, critical_high, critical_low)
 *
 * A support's optional `group` makes the same fact from two sources (the
 * history answer and the entered result) count once.
 *
 * Content reflects standard surgical teaching (e.g. Bailey & Love, ATLS,
 * IWGDF diabetic-foot, NPIAP pressure-injury, ISBI burns guidance). It is
 * decision SUPPORT: investigations and management are listed for the
 * clinician to consider, without patient-specific drug doses.
 */
import type { DifferentialRule } from './types';
import { MORE_DIFFERENTIALS } from './differentialsMore';
import { PRIOR_DIFFERENTIALS } from './differentialsPrior';
import { PLASTIC_HAND_DIFFERENTIALS } from './differentialsPlastic';
import { ORTHO_TRAUMA_DIFFERENTIALS } from './differentialsOrtho';
import { GENSURG_DIFFERENTIALS } from './differentialsGenSurg';
import { MEDICINE_DIFFERENTIALS } from './differentialsMedicine';
import { SPECIALTY_DIFFERENTIALS, withSpecialtyRuleExtensions } from './differentialsSpecialties';
import { lab } from './labs';

const r = (rule: DifferentialRule) => rule;

// Specialty audit batch 4b: the remaining specialties' rules, and the existing rules they strengthen (differentialsSpecialties.ts).
export const DIFFERENTIALS: Record<string, DifferentialRule> = withSpecialtyRuleExtensions(Object.fromEntries([
  // ── Ulcers and wounds ─────────────────────────────────────────────────────
  r({ id: 'venous_ulcer', label: 'Venous leg ulcer', icd10: 'I83.0',
    supports: [
      { key: 'c.wound_site', any: ['Leg (shin / calf)', 'Ankle'], weight: 2, reason: 'Gaiter-area site (leg / ankle)' },
      { key: 'exam.limb_vascular.lv_venous', any: ['Varicose veins', 'Haemosiderin staining', 'Lipodermatosclerosis', 'Venous eczema'], weight: 3, reason: 'Venous skin changes' },
      { key: 'c.vasc_varicose', any: ['Yes'], weight: 2, reason: 'Varicose veins' },
      { key: 'c.vasc_previous_dvt', any: ['Yes'], weight: 2, reason: 'Previous DVT' },
      { key: 'exam.local_wound.wound_edge', any: ['Sloping (healing)'], weight: 1, reason: 'Sloping edge' },
      { key: 'exam.limb_vascular.lv_pulses', any: ['All palpable'], weight: 1, reason: 'Pulses palpable' },
    ],
    against: [{ key: 'exam.limb_vascular.lv_pulses', any: ['Absent — no Doppler signal', 'Absent — Doppler signal present'], weight: 2, reason: 'Absent pulses suggest arterial disease' }],
    investigations: ['ABPI before compression (toe pressure if ABPI over 1.3 or diabetes / CKD)', 'Venous duplex scan', 'FBC, glucose / HbA1c', 'Wound swab only if clinically infected'],
    // ESVS 2022 venous guideline; NICE CG168; EVRA (Gohel MS et al. N Engl J Med 2018;378:2105): early endovenous ablation speeds healing.
    management: ['Full compression (about 40 mmHg, multilayer / short-stretch) when ABPI is 0.8–1.3; reduced compression under specialist supervision at 0.5–0.8; none under 0.5', 'Leg elevation, calf-muscle exercise', 'Wound bed preparation and moisture-balanced dressing', 'Treat infection if present', 'Refer for early endovenous ablation of superficial reflux (EVRA, NICE CG168)', 'Biopsy if not healing after 3 months of good care or atypical'] }),
  r({ id: 'arterial_ulcer', label: 'Arterial (ischaemic) ulcer', icd10: 'I70.23',
    supports: [
      { key: 'exam.local_wound.wound_edge', any: ['Punched-out'], weight: 2, reason: 'Punched-out edge' },
      { key: 'exam.limb_vascular.lv_pulses', any: ['Reduced', 'Absent — Doppler signal present', 'Absent — no Doppler signal'], weight: 3, reason: 'Reduced or absent distal pulses' },
      { key: 'c.pain_claudication', any: ['Yes'], weight: 2, reason: 'Claudication' },
      { key: 'c.pain_night', any: ['Yes'], weight: 2, reason: 'Rest / night pain' },
      { key: 'social.smoking', any: ['Current smoker', 'Ex-smoker'], weight: 1, reason: 'Smoking' },
      { key: 'pmh.diabetes', any: ['Yes'], weight: 1, reason: 'Diabetes' },
      { key: 'exam.limb_vascular.lv_temp', any: ['Cool', 'Cold'], weight: 1, reason: 'Cool limb' },
      { key: 'exam.limb_vascular.lv_abpi', any: ['<0.8'], weight: 2, reason: 'ABPI under 0.8' },
      { key: 'exam.local_wound.wound_aetiology', any: ['Arterial', 'Mixed arterial–venous'], weight: 2, reason: 'Arterial / mixed aetiology' },
    ],
    investigations: ['ABPI / toe pressures', 'Arterial duplex or angiography', 'Lipids, glucose, renal function'],
    management: ['Urgent vascular surgery referral', 'No compression', 'Analgesia', 'Risk-factor control (smoking cessation, statin, antiplatelet per physician)'] }),
  r({ id: 'diabetic_foot_ulcer', label: 'Diabetic foot ulcer', icd10: 'E11.621',
    supports: [
      { key: 'pmh.diabetes', any: ['Yes'], weight: 4, reason: 'Diabetes' },
      { key: 'c.wound_site', any: ['Foot (sole / heel)', 'Foot (dorsum)', 'Toe(s)'], weight: 2, reason: 'Foot location' },
      { key: 'exam.limb_neuro.ln_sensation', any: ['Monofilament not felt (protective sensation lost)', 'Reduced', 'Absent'], weight: 3, reason: 'Loss of protective sensation' },
      { key: 'd.hyperglycaemia', any: ['yes'], weight: 1, reason: 'Raised blood glucose' },
      { key: 'exam.local_wound.wound_aetiology', any: ['Diabetic neuropathic', 'Diabetic neuro-ischaemic'], weight: 2, reason: 'Diabetic neuropathic / neuro-ischaemic ulcer' },
    ],
    // IWGDF 2023 practical guidelines; NICE NG19 (2015, updated 2019): refer to the multidisciplinary foot service within 1 working day.
    investigations: ['HbA1c, glucose, renal function, FBC, CRP', 'Foot X-ray (osteomyelitis, gas, foreign body)', 'ABPI with toe pressures / TBI (ABPI falsely high in diabetes); WIfI and SINBAD', 'Probe-to-bone test; deep tissue specimen (not a swab) for culture if infected'],
    management: ['Off-loading: non-removable knee-high device for a plantar forefoot ulcer (IWGDF 2023)', 'Debridement of callus and non-viable tissue', 'Glycaemic control with the medical team', 'Treat infection per IWGDF / IDSA grade; no antibiotics for an uninfected ulcer', 'Multidisciplinary foot service within 1 working day (NICE NG19); vascular assessment and revascularisation if ischaemic'] }),
  r({ id: 'diabetic_foot_infection', label: 'Diabetic foot infection', dangerous: true,
    supports: [
      { key: 'pmh.diabetes', any: ['Yes'], weight: 3, reason: 'Diabetes' },
      { key: 'exam.local_wound.wound_infection', any: ['Local (redness, warmth, pus)', 'Spreading', 'Systemic (fever, tachycardia)'], weight: 3, reason: 'Clinical signs of infection' },
      { key: 'd.fever', any: ['yes'], weight: 2, reason: 'Fever' },
      { key: 'exam.local_wound.wound_base', any: ['Bone palpable (probe-to-bone)'], weight: 2, reason: 'Probe-to-bone positive' },
      { key: 'exam.local_wound.wound_ptb', any: ['Positive'], weight: 2, reason: 'Probe-to-bone positive' },
      { key: 'exam.local_wound.wound_iwii', any: ['Local overt (erythema, warmth, swelling, pus, new pain, odour)', 'Spreading (extending erythema, lymphangitis, crepitus)', 'Systemic (sepsis)'], weight: 3, reason: 'Clinical infection (IWII)' },
      { key: 'exam.cond_diabetic_foot_exam.df_ex_iwgdf', any: ['2 — mild (skin / subcutaneous, erythema 0.5–2 cm)', '3 — moderate (erythema over 2 cm or deeper tissue)', '3(O) — with osteomyelitis', '4 — severe (systemic features / SIRS)'], weight: 3, reason: 'IWGDF / IDSA infection grade 2–4' },
    ],
    investigations: ['FBC, CRP, glucose, renal function, blood cultures if systemic', 'X-ray / MRI for osteomyelitis', 'Deep tissue culture (curettage or biopsy after debridement — not a superficial swab)'],
    management: ['Severity grading (IWGDF / IDSA 2023)', 'Urgent drainage / debridement if abscess, necrosis or gas', 'Empirical antibiotics per local guideline, then culture-directed: 1–2 weeks for soft tissue', 'Admit if moderate with complicating features, or severe'] }),
  r({ id: 'pressure_ulcer', label: 'Pressure ulcer', icd10: 'L89',
    supports: [
      { key: 'c.wound_start', any: ['Over a pressure area (bed sore)'], weight: 4, reason: 'Over a pressure area' },
      { key: 'c.wound_site', any: ['Lower back / sacrum', 'Buttock', 'Hip', 'Foot (sole / heel)'], weight: 2, reason: 'Pressure-bearing site' },
      { key: 'social.mobility', any: ['Bed-bound', 'Wheelchair'], weight: 3, reason: 'Immobility' },
      { key: 'exam.pressure_area.pa_stage', any: ['Stage 2 — partial thickness', 'Stage 3 — full thickness skin', 'Stage 4 — exposed bone / tendon', 'Unstageable', 'Deep tissue injury'], weight: 3, reason: 'Pressure injury on examination' },
      { key: 'exam.pressure_area.pa_braden', any: ['<19'], weight: 1, reason: 'Braden score 18 or under (at risk)' },
      { key: 'exam.pressure_area.pa_device', any: ['Cast / splint', 'Catheter / tubing', 'Oxygen mask / nasogastric tube', 'Other device'], weight: 2, reason: 'Medical device-related pressure' },
    ],
    against: [{ key: 'exam.pressure_area.pa_moisture', any: ['Yes'], weight: 2, reason: 'Diffuse damage in skin folds, not over a bony point — moisture-associated skin damage' }],
    investigations: ['FBC, albumin, glucose', 'X-ray / MRI if bone exposed (osteomyelitis); bone biopsy for stage 4 not healing', 'Nutrition screening (MUST)'],
    // EPUAP / NPIAP / PPPIA 2019; NICE CG179 (2014).
    management: ['Pressure redistribution mattress and repositioning — at least every 6 h if at risk and every 4 h if at high risk (NICE CG179), more often on a standard mattress or once the skin is damaged; heels free of the bed', 'Debridement of slough / necrosis, except stable dry eschar on an ischaemic heel; moisture-balanced dressings', 'Nutrition: 30–35 kcal/kg and 1.25–1.5 g/kg protein a day; arginine, zinc and antioxidants for stage 2 or worse with malnutrition (NPIAP 2019)', 'Continence care', 'Consider flap reconstruction for stage 3–4 when nutrition, spasticity, continence and pressure relief are controlled'] }),
  r({ id: 'marjolin_ulcer', label: "Marjolin's ulcer (SCC in a chronic wound / scar)", icd10: 'C44.9', dangerous: true,
    supports: [
      { key: 'c.wound_on_scar', any: ['Yes'], weight: 4, reason: 'Arising in a long-standing scar or wound' },
      { key: 'c.wound_start', any: ['On a scar / old burn scar'], weight: 3, reason: 'Started on an old scar' },
      { key: 'c.wound_heaped_edge', any: ['Yes'], weight: 3, reason: 'Raised / everted edge' },
      { key: 'exam.local_wound.wound_edge', any: ['Everted', 'Rolled / raised (pearly)'], weight: 3, reason: 'Everted / rolled edge' },
      { key: 'exam.local_wound.wound_floor', any: ['Fungating / cauliflower'], weight: 3, reason: 'Fungating floor' },
      { key: 'c.wound_bleeding', any: ['Spontaneous', 'On dressing change'], weight: 1, reason: 'Contact bleeding' },
      { key: 'exam.lymph.nodes_finding', any: ['Palpable — hard, fixed', 'Palpable — firm, matted'], weight: 2, reason: 'Firm / fixed regional nodes' },
      { key: 'c.bs_breakdown', any: ['Yes'], weight: 3, reason: 'Burn scar keeps breaking down / sore will not heal' },
      { key: 'c.wh_duration', any: ['1–10 years', 'Over 10 years'], weight: 2, reason: 'Wound open for years' },
      { key: 'exam.local_wound.wound_aetiology', any: ['Malignant'], weight: 3, reason: 'Malignancy suspected on examination' },
    ],
    investigations: ['Wedge / incisional biopsy from the edge (several sites)', 'Regional node assessment (ultrasound ± FNA)', 'Imaging for depth / bone involvement and staging'],
    // Marjolin cSCC is very-high-risk (BAD cSCC 2020): ≥ 10 mm clinical margin; deeper excision / amputation if bone or joint involved.
    management: ['Do not treat as a simple chronic ulcer until biopsy result', 'Wide local excision with at least 10 mm clinical margin (very-high-risk cSCC, BAD 2020) and reconstruction; amputation if bone / joint involved', 'Regional node management (therapeutic dissection for proven nodes)', 'Tumour board discussion'] }),
  r({ id: 'scc_skin', label: 'Cutaneous squamous cell carcinoma', dangerous: true,
    supports: [
      { key: 'c.lesion_change', any: ['Ulceration', 'Bleeding', 'Increasing size'], weight: 2, reason: 'Growing / ulcerating lesion' },
      { key: 'c.lesion_albinism', any: ['Yes'], weight: 4, reason: 'Albinism' },
      { key: 'c.lesion_sun', any: ['High'], weight: 1, reason: 'High sun exposure' },
      { key: 'exam.local_wound.wound_edge', any: ['Everted'], weight: 2, reason: 'Everted edge' },
      { key: 'exam.local_skin_lesion.lesion_surface', any: ['Scaly', 'Crusted', 'Ulcerated'], weight: 2, reason: 'Keratotic / crusted / ulcerated lesion' },
      { key: 'exam.cond_pigmented_lesion_exam.pig_ex_morphology', any: ['Keratotic / crusted (SCC-like)'], weight: 2, reason: 'Keratotic, SCC-like morphology' },
      { key: 'c.lesion_immunosuppressed', any: ['HIV', 'Organ transplant', 'Immunosuppressive drugs'], weight: 1, reason: 'Immunosuppression' },
      { key: 'c.wound_on_scar', any: ['Yes'], weight: 2, reason: 'In a chronic scar / wound' },
    ],
    investigations: ['Biopsy (incisional / punch from the edge, or excision biopsy)', 'Regional node examination ± ultrasound / FNA'],
    // BAD cSCC 2020 (Keohane SG et al. Br J Dermatol 2021;184:401-414): margins by risk group.
    management: ['Excision with clinical margins by risk (BAD 2020): low risk 4 mm, high risk 6 mm, very high risk 10 mm; histology of margins', 'Node management per staging; adjuvant radiotherapy for perineural / incomplete excision (MDT)', 'Albinism: lifelong 6–12-monthly skin surveillance, photoprotection, early excision of new lesions'] }),
  r({ id: 'sickle_ulcer', label: 'Sickle cell leg ulcer',
    supports: [
      { key: 'pmh.sickle_cell', any: ['Yes'], weight: 4, reason: 'Sickle cell disease' },
      { key: 'c.wound_contact_sickle', any: ['Yes'], weight: 3, reason: 'Sickle cell disease' },
      { key: 'c.wound_site', any: ['Ankle', 'Leg (shin / calf)'], weight: 2, reason: 'Malleolar / leg site' },
    ],
    investigations: ['FBC, reticulocytes, haemoglobin electrophoresis if not known', 'Wound swab only if infected'],
    management: ['Haematology co-management (consider transfusion support)', 'Leg elevation, compression if arterial supply adequate', 'Dressings; grafting when bed ready'] }),
  r({ id: 'buruli_ulcer', label: 'Buruli ulcer (Mycobacterium ulcerans)',
    supports: [
      { key: 'exam.local_wound.wound_undermining', any: ['Present'], weight: 3, reason: 'Undermined edges' },
      { key: 'exam.local_wound.wound_edge', any: ['Undermined'], weight: 3, reason: 'Undermined edge' },
      { key: 'c.wound_pain', any: ['Painless', 'Mild'], weight: 2, reason: 'Relatively painless' },
      { key: 'c.wound_start', any: ['Spontaneously as a lump that broke down'], weight: 2, reason: 'Began as a nodule that ulcerated' },
    ],
    investigations: ['Swab / biopsy for IS2404 PCR and ZN stain', 'HIV test'],
    // WHO Buruli ulcer treatment guide (2012) and 2017 update: rifampicin + clarithromycin for 8 weeks.
    management: ['WHO regimen: rifampicin with clarithromycin for 8 weeks (with physician); notify', 'Wound care and physiotherapy to prevent contractures; debridement / grafting after the antibiotic phase if not healing'] }),
  r({ id: 'tb_ulcer', label: 'Tuberculous ulcer / sinus',
    supports: [
      { key: 'pmh.tb', any: ['Yes'], weight: 3, reason: 'TB history' },
      { key: 'exam.local_wound.wound_edge', any: ['Undermined'], weight: 2, reason: 'Undermined edge' },
      { key: 'c.lump_constitutional', any: ['Yes'], weight: 2, reason: 'Constitutional symptoms' },
      { key: 'exam.lymph.nodes_finding', any: ['Palpable — firm, matted'], weight: 2, reason: 'Matted nodes' },
    ],
    investigations: ['Biopsy for histology, ZN stain, GeneXpert / culture', 'Chest X-ray', 'HIV test'],
    management: ['Anti-TB therapy with physicians', 'Surgery for residual disease'] }),
  r({ id: 'infected_wound', label: 'Infected wound',
    supports: [
      { key: 'c.wound_discharge', any: ['Purulent (pus)', 'Seropurulent', 'Foul-smelling', 'Greenish (Pseudomonas-like)'], weight: 3, reason: 'Purulent / offensive discharge' },
      { key: 'exam.local_wound.wound_infection', any: ['Local (redness, warmth, pus)', 'Spreading', 'Systemic (fever, tachycardia)'], weight: 3, reason: 'Signs of infection on examination' },
      { key: 'd.fever', any: ['yes'], weight: 2, reason: 'Fever' },
      { key: 'c.wound_odour', any: ['Yes'], weight: 1, reason: 'Offensive odour' },
      { key: 'exam.local_wound.wound_iwii', any: ['Local overt (erythema, warmth, swelling, pus, new pain, odour)', 'Spreading (extending erythema, lymphangitis, crepitus)', 'Systemic (sepsis)'], weight: 3, reason: 'Overt / spreading / systemic infection (IWII)' },
      { key: 'exam.local_wound.wound_iwii', any: ['Local covert (delayed healing, friable or hypergranulation, pocketing)'], weight: 2, reason: 'Covert local infection (IWII)' },
      { key: 'c.wh_infection', any: ['Increasing pain', 'Spreading redness', 'Pus', 'Bad smell', 'Fever / chills', 'Wound getting bigger'], weight: 2, reason: 'Infection signs noticed by the patient' },
    ],
    investigations: ['Wound swab (Levine technique) or tissue culture after cleansing and debridement', 'FBC, CRP, glucose', 'Blood cultures if systemically unwell'],
    // IWII 2022 infection continuum: local infection — antiseptic / antimicrobial dressing; spreading or systemic — systemic antibiotics as well.
    management: ['Therapeutic cleansing and debridement of non-viable tissue', 'Local (covert or overt) infection: topical antiseptic / antimicrobial dressing for 2 weeks, then review (IWII 2022)', 'Spreading or systemic infection: systemic antibiotics per local guideline, then culture-directed', 'Regular dressing review; look for the cause of a stalled wound'] }),
  r({ id: 'pyoderma_gangrenosum', label: 'Pyoderma gangrenosum',
    supports: [
      { key: 'exam.local_wound.wound_edge', any: ['Undermined'], weight: 2, reason: 'Undermined violaceous edge' },
      { key: 'c.wound_size_change', any: ['Rapidly increasing'], weight: 2, reason: 'Rapid enlargement' },
      { key: 'c.wound_pain', any: ['Severe', 'Pain out of proportion'], weight: 2, reason: 'Very painful' },
    ],
    investigations: ['Biopsy of the edge (exclude other causes)', 'Screen for IBD, arthritis, haematological disease'],
    management: ['Avoid aggressive debridement (pathergy)', 'Dermatology / medical management'] }),

  // ── Soft-tissue infection ─────────────────────────────────────────────────
  r({ id: 'necrotising_fasciitis', label: 'Necrotising soft-tissue infection (necrotising fasciitis)', icd10: 'M72.6', dangerous: true,
    supports: [
      { key: 'c.pain_out_of_proportion', any: ['Yes'], weight: 4, reason: 'Pain out of proportion to the visible findings' },
      { key: 'c.wound_pain', any: ['Pain out of proportion'], weight: 4, reason: 'Pain out of proportion' },
      { key: 'exam.local_wound.wound_tenderness', any: ['Exquisitely tender / out of proportion'], weight: 3, reason: 'Exquisite tenderness' },
      { key: 'exam.local_wound.wound_surrounding', any: ['Crepitus', 'Dusky / necrotic patches'], weight: 4, reason: 'Crepitus / dusky skin' },
      { key: 'exam.local_wound.wound_infection', any: ['Spreading', 'Systemic (fever, tachycardia)'], weight: 2, reason: 'Rapidly spreading / systemic infection' },
      { key: 'd.tachycardia', any: ['yes'], weight: 1, reason: 'Tachycardia' },
      { key: 'd.hypotension', any: ['yes'], weight: 2, reason: 'Hypotension' },
      { key: 'pmh.diabetes', any: ['Yes'], weight: 1, reason: 'Diabetes' },
      { key: 'exam.local_wound.wound_iwii', any: ['Spreading (extending erythema, lymphangitis, crepitus)', 'Systemic (sepsis)'], weight: 2, reason: 'Spreading / systemic infection' },
      { key: 'c.wh_traditional', any: ['Hot water / hot compress', 'Scarification / native incisions', 'Palm oil / cow dung / soil'], weight: 1, reason: 'Traditional incisions / applications' },
    ],
    investigations: ['FBC, CRP, U&E, creatinine, glucose, sodium (LRINEC as an aid only)', 'Blood cultures, lactate', 'Do not delay surgery for imaging'],
    // WSES / SIS-E NSTI guideline (Sartelli M et al. World J Emerg Surg 2018;13:58).
    management: ['SURGICAL EMERGENCY — urgent senior review and theatre for radical debridement to bleeding, viable tissue (WSES 2018)', 'Resuscitation (sepsis bundle)', 'Broad-spectrum IV antibiotics per local guideline including clindamycin (toxin suppression)', 'Re-look surgery within 24–48 h, then NPWT and grafting'] }),
  r({ id: 'cellulitis', label: 'Cellulitis / erysipelas', icd10: 'L03',
    supports: [
      { key: 'exam.local_wound.wound_surrounding', any: ['Erythema > 2 cm (cellulitis)', 'Induration'], weight: 3, reason: 'Spreading erythema / induration' },
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
      { key: 'c.precipitant', any: ['Trauma / injury', 'Insect / animal bite', 'Injection'], weight: 1, reason: 'Portal of entry' },
    ],
    against: [{ key: 'c.pain_out_of_proportion', any: ['Yes'], weight: 3, reason: 'Pain out of proportion — consider necrotising infection' }],
    investigations: ['FBC, CRP', 'Glucose', 'Blood cultures if systemically unwell', 'Mark the margin and photograph'],
    management: ['Antibiotics per local guideline', 'Elevation', 'Treat portal of entry (tinea, wound)', 'Reassess spread within 24–48 h'] }),
  r({ id: 'abscess', label: 'Abscess',
    supports: [
      { key: 'exam.local_lump.lump_fluctuation', any: ['Present'], weight: 4, reason: 'Fluctuant' },
      { key: 'exam.local_lump.lump_warm', any: ['Warm'], weight: 1, reason: 'Warm' },
      { key: 'exam.local_lump.lump_tender', any: ['Tender'], weight: 1, reason: 'Tender' },
      { key: 'c.lump_painful', any: ['Painful'], weight: 1, reason: 'Painful' },
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
    ],
    investigations: ['Ultrasound if depth / collection uncertain', 'Glucose (recurrent abscesses)', 'Pus for culture at drainage'],
    management: ['Incision and drainage', 'Antibiotics only if cellulitis or systemic features, per guideline'] }),
  r({ id: 'osteomyelitis', label: 'Osteomyelitis',
    supports: [
      { key: 'exam.local_wound.wound_floor', any: ['Exposed bone'], weight: 3, reason: 'Exposed bone' },
      { key: 'exam.local_wound.wound_base', any: ['Bone palpable (probe-to-bone)'], weight: 3, reason: 'Probe-to-bone positive' },
      { key: 'c.previous_episodes', any: ['Recurrent / chronic'], weight: 1, reason: 'Chronic, recurrent discharge' },
      { key: 'exam.msk.msk_skin_over', any: ['Sinus discharging over bone'], weight: 3, reason: 'Sinus discharging over bone' },
      { key: 'exam.local_wound.wound_ptb', any: ['Positive'], weight: 3, reason: 'Probe-to-bone positive' },
    ],
    investigations: ['X-ray; MRI if X-ray normal', 'ESR / CRP', 'Bone biopsy / culture'],
    management: ['Surgical debridement of dead bone', 'Prolonged culture-directed antibiotics', 'Soft-tissue cover'] }),
  r({ id: 'surgical_site_infection', label: 'Surgical site infection',
    supports: [
      { key: 'c.precipitant', any: ['Surgery / procedure'], weight: 2, reason: 'Recent surgery' },
      { key: 'c.wound_start', any: ['After surgery (wound breakdown)'], weight: 3, reason: 'Arose in a surgical wound' },
      { key: 'c.wound_discharge', any: ['Purulent (pus)', 'Seropurulent'], weight: 3, reason: 'Purulent discharge' },
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
      { key: 'prior.outcome', any: ['Infection — superficial'], weight: 3, reason: 'Wound infection after the previous operation' },
      { key: 'c.po_symptoms', any: ['Wound pain / redness / discharge'], weight: 3, reason: 'Wound pain, redness or discharge after the operation' },
      { key: 'c.po_drain', any: ['Pus'], weight: 2, reason: 'Pus from the wound / drain' },
      { key: 'c.po_day', any: ['>2'], weight: 1, reason: 'Day 3 or later (typical days 4–7)' },
    ],
    // CDC / NICE NG125 (2019): superficial incisional, deep incisional, organ / space.
    investigations: ['Wound swab / pus culture', 'FBC, CRP', 'Ultrasound / CT for a deep or organ-space collection (anastomotic leak after bowel surgery)'],
    management: ['Open the wound and drain the collection; dressings / NPWT', 'Antibiotics if cellulitis or systemic features, per guideline (NICE NG125)', 'Organ / space infection: drainage (image-guided or surgical) and source control'] }),
  r({ id: 'wound_dehiscence', label: 'Wound dehiscence',
    supports: [
      { key: 'c.wound_start', any: ['After surgery (wound breakdown)'], weight: 3, reason: 'Breakdown of a surgical wound' },
      { key: 'prior.outcome', any: ['Wound dehiscence'], weight: 4, reason: 'Dehiscence after the previous operation' },
      { key: 'c.po_drain', any: ['Salmon-pink fluid from the wound'], weight: 3, reason: 'Salmon-pink discharge (fascial dehiscence?)' },
    ],
    investigations: ['FBC, albumin, glucose', 'Swab if infected'],
    management: ['Assess depth (fascial dehiscence is an emergency)', 'Treat infection, optimise nutrition', 'Secondary closure / NPWT'] }),

  // ── Burns ──────────────────────────────────────────────────────────────────
  // Burn rules strengthened in the specialty audit (batch 3): ISBI 2016 / 2018, ATLS 10th, ABA sepsis criteria (Greenhalgh DG et al. J Burn Care Res 2007;28:776).
  // Fluid wording is the ONE rule of burns/services/atlsBurnFluids.ts (owner decision 2026-11-29).
  r({ id: 'burn_partial', label: 'Partial-thickness burn',
    supports: [
      { key: 'exam.local_burn.burn_depth', any: ['Superficial partial thickness', 'Deep partial thickness', 'Mixed'], weight: 4, reason: 'Partial-thickness depth on examination' },
      { key: 'exam.local_burn.burn_depth_signs', any: ['Blisters, pink moist base, brisk refill, painful (superficial partial)', 'Dry, blotchy red / white, sluggish or absent refill, reduced sensation (deep partial)'], weight: 3, reason: 'Partial-thickness depth signs' },
    ],
    investigations: ['Weight; TBSA (Lund–Browder chart — the rule of nines is inaccurate in children)', 'FBC, U&E if TBSA > 10–15 %'],
    management: ['Cool with running water for 20 min if within 3 h (not ice); remove native applications; cover with cling film', 'Fluid resuscitation if TBSA ≥ 15 % adults / ≥ 10 % children (ATLS 10th: children under 14: 3 mL/kg/%TBSA; 14 and over: 2 mL/kg/%TBSA; maintenance added if ≤ 30 kg; high-voltage electrical 4 mL/kg/%TBSA, from the time of the burn; titrate to urine output)', 'Analgesia, tetanus', 'Dressings; reassess depth at 48–72 h; a burn not healed by 2–3 weeks needs excision and grafting and scar prevention'] }),
  r({ id: 'burn_full', label: 'Full-thickness burn',
    supports: [
      { key: 'exam.local_burn.burn_depth', any: ['Full thickness', 'Deep partial thickness'], weight: 4, reason: 'Deep / full-thickness depth' },
      { key: 'exam.local_burn.burn_depth_signs', any: ['White / brown / black leathery, no refill, insensate (full thickness)'], weight: 4, reason: 'Leathery, insensate, no capillary refill' },
    ],
    investigations: ['TBSA (Lund–Browder)', 'FBC, U&E, group and save'],
    management: ['Resuscitation as indicated', 'Escharotomy if circumferential with compromised perfusion or breathing', 'Early tangential / fascial excision and split-skin grafting once resuscitated (ideally within the first week)', 'Nutrition, infection surveillance, VTE prophylaxis'] }),
  r({ id: 'inhalation_injury', label: 'Inhalation injury / airway burn', dangerous: true,
    supports: [
      { key: 'c.burn_enclosed', any: ['Yes'], weight: 3, reason: 'Enclosed-space fire' },
      { key: 'c.burn_inhalation', any: ['Yes'], weight: 4, reason: 'Hoarseness, stridor, soot or singed hair' },
      { key: 'exam.airway_inhalation.inhalation_signs', any: ['Carbonaceous sputum', 'Hoarse voice', 'Stridor', 'Oropharyngeal oedema', 'Soot in mouth / nose', 'Singed nasal hair / eyebrows'], weight: 4, reason: 'Signs of inhalation injury' },
      { key: 'd.hypoxia', any: ['yes'], weight: 2, reason: 'Low oxygen saturation' },
      { key: 'exam.airway_inhalation.airway_voice_change', any: ['Progressive hoarseness'], weight: 3, reason: 'Progressive hoarseness' },
      { key: 'exam.airway_inhalation.airway_nasendoscopy', any: ['Soot / oedema above the cords', 'Soot / oedema at or below the cords'], weight: 4, reason: 'Soot / oedema on nasendoscopy' },
      { key: 'c.burn_agent', any: ['House fire', 'Gas cylinder explosion / leak', 'Kerosene / adulterated fuel (lamp, stove)'], weight: 1, reason: 'House fire / indoor explosion' },
    ],
    investigations: ['Blood gas with carboxyhaemoglobin and lactate (pulse oximetry is falsely normal with carbon monoxide)', 'Chest X-ray (often normal early)', 'Airway assessment by an anaesthetist; nasendoscopy where available'],
    management: ['URGENT airway assessment — intubate early with an uncut tube if stridor, hoarseness progressing, deep facial / neck burns or a falling GCS (ATLS 10th)', '100% oxygen by non-rebreathing mask', 'Do not wait for stridor to worsen; transfer only with a secured airway', 'Inhalation injury raises fluid needs — titrate to urine output; do not increase the formula in advance'] }),
  r({ id: 'burn_sepsis', label: 'Burn wound infection / sepsis', dangerous: true,
    supports: [
      { key: 'exam.local_burn.burn_wound_state', any: ['Infected'], weight: 3, reason: 'Infected burn wound' },
      { key: 'exam.local_burn.burn_infection_signs', any: ['Conversion to a deeper burn', 'Green / foul exudate', 'Cellulitis around the burn', 'Early eschar separation', 'Black / violaceous spots in the wound'], weight: 3, reason: 'Burn wound infection signs' },
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
      { key: 'd.tachycardia', any: ['yes'], weight: 1, reason: 'Tachycardia' },
      { key: 'd.tachypnoea', any: ['yes'], weight: 1, reason: 'Raised respiratory rate' },
      { key: 'd.hyperglycaemia', any: ['yes'], weight: 1, reason: 'New hyperglycaemia / feed intolerance (ABA sepsis criteria)' },
    ],
    investigations: ['Blood cultures, quantitative wound biopsy / swab, FBC (platelets falling), CRP, glucose, lactate', 'ABA sepsis criteria (temperature over 39 or under 36.5 °C, progressive tachycardia and tachypnoea, falling platelets, hyperglycaemia, feed intolerance)'],
    management: ['Sepsis bundle', 'Excise infected eschar; topical antimicrobial (silver, mafenide where available)', 'Culture-directed systemic antibiotics (Pseudomonas, Acinetobacter, MRSA common in burn units) — CHECK local antibiogram'] }),
  r({ id: 'electrical_injury', label: 'Electrical injury (deep tissue damage)', dangerous: true,
    supports: [
      { key: 'c.burn_mechanism', any: ['Electrical — high voltage', 'Electrical — low voltage', 'Lightning'], weight: 4, reason: 'Electrical mechanism' },
      { key: 'c.burn_electrical', any: ['Loss of consciousness', 'Palpitations / chest pain', 'Entry and exit wounds', 'Dark (cola) urine'], weight: 2, reason: 'LOC / palpitations / entry and exit wounds / dark urine' },
    ],
    investigations: ['12-lead ECG; cardiac monitoring for 24 h after high voltage, or if LOC, an abnormal ECG or arrhythmia', 'CK, urine myoglobin, U&E', 'Compartment assessment; look for fractures and spinal injury (thrown / fall)'],
    management: ['Cardiac monitoring', 'Fluids: high-voltage 4 mL/kg/%TBSA as a start (ATLS 10th); urine 1–1.5 mL/kg/h until the urine clears (myoglobinuria)', 'Early exploration, fasciotomy and debridement of dead muscle; second look at 48 h — the skin wound underestimates the damage'] }),
  r({ id: 'chemical_burn', label: 'Chemical burn',
    supports: [
      { key: 'c.burn_mechanism', any: ['Chemical — acid', 'Chemical — alkali'], weight: 4, reason: 'Chemical mechanism' },
      { key: 'c.burn_agent', any: ['Acid / alkali'], weight: 2, reason: 'Acid / alkali agent' },
    ],
    investigations: ['Identify the agent (container, safety data)', 'Eye examination with fluorescein', 'pH of the wound / eye before and after irrigation'],
    management: ['Remove contaminated clothing; brush off powders; copious running-water irrigation for at least 30–60 min (longer for alkali) until the pH is neutral — do not try to neutralise', 'Eyes: irrigate at once and refer to ophthalmology', 'Hydrofluoric acid: calcium gluconate gel; monitor calcium and ECG'] }),
  r({ id: 'burn_contracture', label: 'Burn scar contracture',
    supports: [
      { key: 'c.scar_cause', any: ['Burn'], weight: 3, reason: 'Burn scar' },
      { key: 'c.scar_contracture', any: ['Yes'], weight: 3, reason: 'Limits joint movement' },
      { key: 'exam.local_scar.scar_range', any: ['Yes'], weight: 3, reason: 'Restricted range on examination' },
      { key: 'c.bs_function', any: ['Joint movement limited', 'Hand use limited', 'Walking limited', 'Neck / mouth / eyelid tight'], weight: 2, reason: 'Function limited by the scar' },
    ],
    investigations: ['Range of motion measurement', 'Biopsy of any ulcer within the scar'],
    management: ['Physiotherapy and splinting', 'Contracture release with graft / flap / Z-plasty'] }),

  // ── Scars ──────────────────────────────────────────────────────────────────
  r({ id: 'keloid', label: 'Keloid', icd10: 'L91.0',
    supports: [
      { key: 'c.scar_beyond_border', any: ['Yes'], weight: 4, reason: 'Extends beyond the original wound' },
      { key: 'exam.local_scar.scar_border', any: ['Yes'], weight: 4, reason: 'Beyond the original wound on examination' },
      { key: 'c.scar_cause', any: ['Ear piercing', 'Acne', 'Vaccination'], weight: 1, reason: 'Typical trigger' },
      { key: 'c.scar_family', any: ['Yes'], weight: 1, reason: 'Family history' },
      { key: 'c.scar_recurrence', any: ['Yes'], weight: 2, reason: 'Recurred after excision' },
    ],
    investigations: ['Clinical diagnosis; biopsy if atypical or ulcerated'],
    // International keloid consensus (Ogawa R 2017; Gold MH et al. 2014): excision alone recurs in 45–100%.
    management: ['Intralesional triamcinolone every 4–6 weeks (± 5-fluorouracil for resistant keloids)', 'Excision only with adjuvant: post-operative steroid injections, pressure (earlobe: pressure earring 12 h a day for 6–12 months) or radiotherapy within 24–72 h where available', 'Silicone gel / sheet and pressure; never excise alone (recurrence 45–100%)'] }),
  r({ id: 'hypertrophic_scar', label: 'Hypertrophic scar',
    supports: [
      { key: 'c.scar_beyond_border', any: ['No'], weight: 3, reason: 'Within the original wound' },
      { key: 'exam.local_scar.scar_border', any: ['No'], weight: 3, reason: 'Confined to the wound on examination' },
      { key: 'c.scar_cause', any: ['Burn', 'Surgery', 'Laceration'], weight: 1, reason: 'After burn / surgery / laceration' },
      { key: 'c.bs_healing', any: ['Took over 3 weeks to heal', 'Skin grafted'], weight: 2, reason: 'Burn took over 3 weeks to heal / was grafted' },
      { key: 'c.bs_itch', any: ['Mild', 'Disturbs sleep'], weight: 1, reason: 'Itchy scar' },
    ],
    investigations: ['Scar assessment (VSS / POSAS)'],
    // International scar management recommendations (Meaume S et al. 2014; Gold MH et al. Dermatol Surg 2014;40:817): pressure for burns healing over 2–3 weeks.
    management: ['Pressure garments (about 20–30 mmHg, 23 h a day, for 12–18 months or until mature) for burns that took over 2–3 weeks to heal or were grafted', 'Silicone gel / sheet, massage, moisturiser, sun protection', 'Intralesional steroid; laser where available', 'Revision once mature if needed'] }),

  // ── Lumps and skin lesions ────────────────────────────────────────────────
  r({ id: 'lipoma', label: 'Lipoma',
    supports: [
      { key: 'exam.local_lump.lump_consistency', any: ['Soft'], weight: 3, reason: 'Soft' },
      { key: 'exam.local_lump.lump_surface', any: ['Lobulated'], weight: 2, reason: 'Lobulated' },
      { key: 'exam.local_lump.lump_slip', any: ['Positive'], weight: 3, reason: 'Slip sign positive' },
      { key: 'c.lump_growth', any: ['Slow (months–years)', 'Static'], weight: 2, reason: 'Slow growth' },
      { key: 'c.lump_painful', any: ['Painless'], weight: 1, reason: 'Painless' },
    ],
    against: [
      { key: 'c.lump_growth', any: ['Rapid (weeks)', 'Very rapid (days)'], weight: 3, reason: 'Rapid growth — exclude sarcoma' },
      { key: 'exam.local_lump.lump_size_l', any: ['>5'], weight: 2, reason: '> 5 cm — exclude sarcoma' },
    ],
    investigations: ['Ultrasound if deep or > 5 cm', 'MRI ± biopsy if sarcoma features'],
    management: ['Reassurance or excision'] }),
  r({ id: 'soft_tissue_sarcoma', label: 'Soft-tissue sarcoma', dangerous: true,
    supports: [
      { key: 'c.lump_growth', any: ['Rapid (weeks)', 'Very rapid (days)'], weight: 3, reason: 'Increasing in size' },
      { key: 'exam.local_lump.lump_size_l', any: ['>5'], weight: 3, reason: 'Larger than 5 cm' },
      { key: 'exam.local_lump.lump_mobility', any: ['Fixed to deep structures'], weight: 3, reason: 'Deep to fascia / fixed' },
      { key: 'c.lump_painful', any: ['Painful', 'Became painful recently'], weight: 1, reason: 'Painful' },
      { key: 'exam.local_lump.lump_consistency', any: ['Hard'], weight: 1, reason: 'Hard' },
    ],
    // NICE NG12: urgent direct-access ultrasound within 2 weeks for an unexplained lump that is increasing in size; BSG / BSS 2016 soft-tissue sarcoma guideline.
    investigations: ['Ultrasound within 2 weeks for an unexplained lump that is growing (NICE NG12); MRI before any biopsy', 'Core biopsy planned along the excision line (sarcoma unit)', 'Chest CT for staging'],
    management: ['Do NOT shell out — refer to sarcoma MDT', 'Wide excision ± radiotherapy'] }),
  r({ id: 'epidermoid_cyst', label: 'Epidermoid (sebaceous) cyst',
    supports: [
      { key: 'exam.local_lump.lump_skin', any: ['Punctum present'], weight: 4, reason: 'Punctum' },
      { key: 'exam.local_lump.lump_mobility', any: ['Fixed to skin'], weight: 2, reason: 'Attached to skin' },
      { key: 'c.lump_discharge', any: ['Cheesy material'], weight: 3, reason: 'Cheesy discharge' },
    ],
    investigations: ['Clinical'],
    management: ['Excision when not inflamed; drain if infected'] }),
  r({ id: 'lymphadenopathy', label: 'Lymphadenopathy (reactive vs malignant)',
    supports: [
      { key: 'exam.lymph.nodes_finding', any: ['Palpable — soft, mobile', 'Palpable — firm, matted', 'Palpable — hard, fixed'], weight: 3, reason: 'Palpable nodes' },
      { key: 'c.lump_constitutional', any: ['Yes'], weight: 2, reason: 'Constitutional symptoms' },
    ],
    investigations: ['Look for a primary in the drainage area', 'FBC, HIV test', 'Ultrasound ± FNA / excision biopsy'],
    management: ['Treat cause; biopsy persistent (> 6 weeks) or hard / fixed nodes'] }),
  r({ id: 'melanoma', label: 'Melanoma', icd10: 'C43', dangerous: true,
    supports: [
      { key: 'exam.local_skin_lesion.lesion_asymmetry', any: ['Asymmetrical'], weight: 2, reason: 'Asymmetry' },
      { key: 'exam.local_skin_lesion.lesion_border', any: ['Irregular / notched'], weight: 2, reason: 'Irregular border' },
      { key: 'exam.local_skin_lesion.lesion_colour_var', any: ['Variegated (several colours)'], weight: 2, reason: 'Colour variation' },
      { key: 'c.lesion_change', any: ['Increasing size', 'Change in colour', 'Bleeding', 'Ulceration'], weight: 2, reason: 'Evolving lesion' },
      { key: 'c.lesion_acral', any: ['Yes'], weight: 3, reason: 'Acral site (acral lentiginous melanoma: the commonest type in Black African patients)' },
      { key: 'exam.local_skin_lesion.lesion_satellites', any: ['Present'], weight: 2, reason: 'Satellite lesions' },
      // Acral and nodular melanoma: EFG and nail signs (NICE NG12 weighted checklist; Levit EK et al. 2000 for nail signs).
      { key: 'exam.local_skin_lesion.lesion_efg', any: ['Yes'], weight: 3, reason: 'Elevated, firm and growing (nodular melanoma)' },
      { key: 'exam.local_skin_lesion.lesion_site_type', any: ['Sole / palm (acral)', 'Nail unit (subungual)'], weight: 2, reason: 'Acral / subungual site' },
      { key: 'exam.local_skin_lesion.lesion_nail_signs', any: ['Streak over 3 mm, irregular or widening', 'Pigment on the nail fold (Hutchinson sign)', 'Nail destruction / mass'], weight: 4, reason: 'Widening nail streak / Hutchinson sign / nail destruction' },
      { key: 'c.lesion_nail_streak', any: ['Yes — widening, or pigment on the nail fold (Hutchinson sign)'], weight: 3, reason: 'Widening nail streak or Hutchinson sign' },
      { key: 'exam.local_skin_lesion.lesion_dermoscopy', any: ['Parallel ridge pattern (acral — suspicious)', 'Atypical network / blue-white veil / irregular dots'], weight: 3, reason: 'Suspicious dermoscopy' },
      { key: 'c.pig_change', any: ['Size', 'Shape', 'Colour', 'Bleeding', 'Ulceration'], weight: 2, reason: 'Evolving lesion' },
      { key: 'c.pig_site_type', any: ['Sole of foot', 'Palm', 'Under a nail'], weight: 2, reason: 'Acral / subungual site' },
      { key: 'exam.cond_pigmented_lesion_exam.pig_ex_morphology', any: ['Nodular pigmented', 'Nail streak / Hutchinson sign', 'Ulcerated / fungating'], weight: 2, reason: 'Nodular / ulcerated pigmented lesion or nail signs' },
      { key: 'exam.cond_pigmented_lesion_exam.pig_ex_nodes', any: ['Palpable, firm'], weight: 2, reason: 'Firm regional node' },
    ],
    against: [{ key: 'exam.local_skin_lesion.lesion_dermoscopy', any: ['Benign pattern'], weight: 1, reason: 'Benign dermoscopy pattern (not reassuring alone in acral lesions)' }],
    investigations: ['Excision biopsy with 2 mm clinical margin and a cuff of fat (no shave biopsy); full-thickness nail-matrix biopsy for a nail lesion', 'Regional node examination ± ultrasound / FNA', 'Staging (CT / PET-CT) for stage IIC and above, per NICE NG14'],
    // NICE NG14 (2015, updated 2022): wide local excision margins; SLNB for pT1b or thicker.
    management: ['Wide local excision by Breslow thickness (NICE NG14): in situ 0.5 cm; up to 1 mm 1 cm; 1.01–2 mm 1–2 cm; 2.01–4 mm 2 cm; over 4 mm 2–3 cm', 'Discuss sentinel lymph node biopsy for pT1b or thicker (Breslow over 0.8 mm or ulcerated); refer where it is not available', 'Subungual: amputation at the DIP / IP joint level (or functional nail-unit excision for in situ)', 'Skin cancer MDT; follow-up per stage'] }),
  r({ id: 'bcc', label: 'Basal cell carcinoma',
    supports: [
      { key: 'exam.local_skin_lesion.lesion_surface', any: ['Pearly with telangiectasia'], weight: 4, reason: 'Pearly lesion with telangiectasia' },
      { key: 'c.lesion_sun', any: ['High'], weight: 1, reason: 'Sun exposure' },
      { key: 'c.lesion_albinism', any: ['Yes'], weight: 2, reason: 'Albinism' },
      { key: 'exam.cond_pigmented_lesion_exam.pig_ex_morphology', any: ['Pearly with telangiectasia (BCC-like)'], weight: 3, reason: 'Pearly, BCC-like morphology (often pigmented in dark skin)' },
      { key: 'exam.local_skin_lesion.lesion_dermoscopy', any: ['Arborising vessels (BCC)'], weight: 3, reason: 'Arborising vessels on dermoscopy' },
      { key: 'c.lesion_site', any: ['Face', 'Nose', 'Eye / periorbital', 'Ear', 'Head / scalp'], weight: 1, reason: 'Head and neck site' },
    ],
    investigations: ['Biopsy if the diagnosis is uncertain or before major surgery'],
    // BAD BCC guideline 2021 (Nasr I et al. Br J Dermatol 2021;185:899-920).
    management: ['Low-risk, well-defined BCC under 2 cm: excision with 4 mm clinical margin (BAD 2021)', 'High-risk (central face, recurrent, morphoeic, ill-defined): Mohs surgery or wider margins with margin control before flap reconstruction', 'Radiotherapy or topical / destructive treatment for selected superficial or unfit patients'] }),
  r({ id: 'kaposi_sarcoma', label: 'Kaposi sarcoma',
    supports: [
      { key: 'pmh.hiv', any: ['Yes'], weight: 3, reason: 'HIV infection' },
      { key: 'c.lesion_colour', any: ['Blue', 'Brown', 'Black'], weight: 1, reason: 'Violaceous colour' },
      { key: 'c.lesion_immunosuppressed', any: ['HIV', 'Organ transplant', 'Immunosuppressive drugs'], weight: 2, reason: 'Immunosuppression' },
      { key: 'c.lesion_site', any: ['Foot (sole / heel)', 'Foot (dorsum)', 'Leg (shin / calf)', 'Lip / mouth'], weight: 1, reason: 'Feet / legs / palate — typical sites' },
      { key: 'c.lump_other_lumps', any: ['Yes'], weight: 1, reason: 'Multiple lesions' },
    ],
    investigations: ['Biopsy', 'HIV status, CD4 / viral load', 'Look in the mouth (palate) and for lymphoedema'],
    management: ['ART optimisation; oncology referral (chemotherapy for advanced / visceral disease)', 'Endemic (HIV-negative) African Kaposi also occurs: biopsy any violaceous nodule on the feet'] }),
  // ISSVA 2018: infantile haemangioma is a vascular TUMOUR (appears after birth, proliferates, involutes), not a malformation.
  r({ id: 'haemangioma', label: 'Infantile haemangioma (vascular tumour, ISSVA)',
    supports: [
      { key: 'c.def_onset', any: ['Birth'], weight: 1, reason: 'Present early in life' },
      { key: 'exam.local_lump.lump_compressibility', any: ['Compressible'], weight: 2, reason: 'Compressible' },
      { key: 'd.age_under_16', any: ['yes'], weight: 1, reason: 'Child' },
      { key: 'c.va_onset', any: ['In the first weeks of life, then grew'], weight: 3, reason: 'Appeared in the first weeks of life, then grew' },
      { key: 'c.va_course', any: ['Grew quickly in the first months', 'Shrinking'], weight: 2, reason: 'Rapid early growth then involution' },
      { key: 'exam.cond_vascular_anomaly_exam.va_ex_type', any: ['Infantile haemangioma — superficial (bright red)', 'Infantile haemangioma — deep (bluish swelling)', 'Infantile haemangioma — mixed'], weight: 4, reason: 'Clinical infantile haemangioma' },
    ],
    against: [{ key: 'c.va_onset', any: ['At birth (fully formed)', 'Adulthood'], weight: 2, reason: 'Fully formed at birth or adult onset — think malformation / congenital haemangioma' }],
    investigations: ['Ultrasound Doppler if deep or uncertain; MRI for extensive / segmental lesions', 'Segmental facial: PHACE screen (echocardiogram, MRI / MRA brain, eye)', 'Five or more cutaneous haemangiomas: liver ultrasound'],
    // AAP 2019 (Krowchuk DP et al.) — treat high-risk haemangiomas early (ideally by 5 weeks to refer, start propranolol by about 5 months).
    management: ['Low-risk: observe with photographs (most involute by 4–5 years)', 'High-risk (periocular, airway / beard area, ulcerated, segmental, nasal tip / lip): refer early and start oral propranolol with paediatrics', 'Residual fibrofatty tissue after involution: excision / laser later'] }),
  r({ id: 'ganglion', label: 'Ganglion',
    supports: [
      { key: 'exam.local_lump.lump_transillumination', any: ['Positive'], weight: 3, reason: 'Transilluminates' },
      { key: 'c.lump_site', any: ['Wrist', 'Hand (dorsum)', 'Foot (dorsum)'], weight: 2, reason: 'Typical site' },
    ],
    investigations: ['Ultrasound if uncertain'],
    management: ['Reassurance, aspiration or excision'] }),
  r({ id: 'breast_cancer', label: 'Breast cancer', dangerous: true,
    supports: [
      { key: 'exam.local_breast.breast_mass_character', any: ['Hard, irregular', 'Fixed to skin', 'Fixed to chest wall'], weight: 4, reason: 'Hard, irregular or fixed mass' },
      { key: 'exam.local_breast.breast_inspection', any: ['Skin dimpling', 'Peau d’orange', 'Nipple retraction', 'Ulceration'], weight: 3, reason: 'Skin / nipple changes' },
      { key: 'c.breast_axilla', any: ['Yes'], weight: 2, reason: 'Axillary lump' },
      { key: 'c.breast_family', any: ['Yes'], weight: 1, reason: 'Family history' },
      { key: 'd.age_over_40', any: ['yes'], weight: 1, reason: 'Age over 40' },
      // Specialty audit (batch 3): triple assessment results, T4 features and history (NICE NG12; ABS; AJCC 8th).
      { key: 'exam.local_breast.breast_p_score', any: ['P4 — suspicious', 'P5 — malignant'], weight: 3, reason: 'Clinically suspicious / malignant (P4–P5)' },
      { key: 'exam.local_breast.breast_skin_involvement', any: ['Peau d’orange over part of the breast', 'Ulceration', 'Satellite skin nodules', 'Inflammatory (erythema over a third or more)', 'Fixed to the chest wall'], weight: 3, reason: 'Skin / chest-wall involvement (T4)' },
      { key: 'exam.local_breast.breast_imaging', any: ['4 (suspicious)', '5 (highly suspicious)'], weight: 4, reason: 'Suspicious imaging (grade 4–5)' },
      { key: 'exam.local_breast.breast_core', any: ['B4 (suspicious)', 'B5 (malignant)'], weight: 5, reason: 'Suspicious / malignant core biopsy (B4–B5)' },
      { key: 'exam.local_breast.breast_axilla', any: ['Fixed / matted'], weight: 2, reason: 'Fixed / matted axillary nodes' },
      { key: 'c.breast_skin', any: ['Dimpling / puckering', 'Orange-peel skin (peau d’orange)', 'Ulcer / wound', 'Nodules in the skin'], weight: 2, reason: 'Skin change reported' },
      { key: 'c.breast_discharge_type', any: ['Blood-stained, one duct, spontaneous'], weight: 1, reason: 'Blood-stained single-duct discharge' },
      { key: 'c.breast_lump_growth', any: ['Slowly growing', 'Rapidly growing'], weight: 1, reason: 'Growing lump' },
      { key: 'c.breast_risk', any: ['Mother / sister / daughter with breast or ovarian cancer', 'Known BRCA / gene mutation', 'Previous breast cancer'], weight: 1, reason: 'Family history / gene / previous cancer' },
    ],
    investigations: ['Triple assessment at one visit: clinical examination, imaging (ultrasound under 40; mammography and ultrasound from 40) and ultrasound-guided core biopsy — not FNA alone — with ER / PR / HER2', 'Staging (CT chest / abdomen / pelvis, bone scan) for locally advanced (T3–T4, N2) disease or symptoms of spread', 'FBC, LFT, calcium'],
    // NICE NG12: suspected cancer pathway (2-week wait) for 30 and over with an unexplained breast lump, 50 and over with nipple discharge / retraction; consider for skin changes or an axillary lump at 30 and over.
    management: ['Urgent suspected-cancer referral (NICE NG12 2-week wait): 30 or over with an unexplained breast lump; 50 or over with discharge, retraction or other concerning nipple change', 'Breast MDT: surgery (wide local excision or mastectomy with sentinel node biopsy / axillary clearance), neoadjuvant chemotherapy for locally advanced or HER2-positive / triple-negative disease, radiotherapy, endocrine therapy', 'In Nigeria most women present young and with advanced disease: no excision biopsy of a suspicious lump before imaging and core biopsy; address cost, fear and traditional treatment early', 'Discuss reconstruction options early'] }),
  r({ id: 'fibroadenoma', label: 'Fibroadenoma',
    supports: [
      { key: 'exam.local_breast.breast_mass_character', any: ['Mobile, smooth, rubbery'], weight: 4, reason: 'Mobile, smooth, rubbery' },
      { key: 'd.female_reproductive', any: ['yes'], weight: 1, reason: 'Young woman' },
      { key: 'exam.local_breast.breast_imaging', any: ['1–2 (normal / benign)', '3 (probably benign / indeterminate)'], weight: 1, reason: 'Benign / probably benign imaging' },
      { key: 'exam.local_breast.breast_core', any: ['B1–B2 (normal / benign)'], weight: 3, reason: 'Benign core biopsy' },
    ],
    against: [{ key: 'c.breast_lump_growth', any: ['Rapidly growing'], weight: 2, reason: 'Rapid growth — exclude phyllodes tumour' }],
    investigations: ['Ultrasound; core biopsy if 25 or over, growing or atypical (ABS)'],
    management: ['Reassurance (most stop growing or shrink); excision if over 3–4 cm, growing, symptomatic or patient preference'] }),
  r({ id: 'breast_abscess', label: 'Breast abscess / mastitis',
    supports: [
      { key: 'exam.local_breast.breast_mass_character', any: ['Fluctuant / tender'], weight: 3, reason: 'Tender, fluctuant' },
      { key: 'c.breast_lactating', any: ['Yes'], weight: 2, reason: 'Lactating' },
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
      { key: 'c.breast_discharge_type', any: ['Pus'], weight: 2, reason: 'Pus from the nipple' },
    ],
    investigations: ['Ultrasound', 'Aspirate for culture; in a woman who is not breastfeeding, image and biopsy the wall (exclude inflammatory / necrotic cancer, TB)'],
    management: ['Ultrasound-guided needle aspiration (repeated every 2–3 days) first; incision and drainage if the skin is thin / necrotic or aspiration fails', 'Antibiotics per guideline (flucloxacillin; add metronidazole for non-lactational abscess); continue breastfeeding / expressing', 'Non-lactational recurrent periareolar sepsis: stop smoking; total duct excision when settled'] }),

  // ── Hand ──────────────────────────────────────────────────────────────────
  // Split in the specialty audit: flexor divisions here (FDP / FDS / FPL), extensor divisions in differentialsPlastic.ts.
  r({ id: 'tendon_injury', label: 'Flexor tendon division (FDP / FDS / FPL)',
    supports: [
      { key: 'exam.local_hand.hand_cascade', any: ['Finger held extended (flexor tendon cut)'], weight: 4, reason: 'Finger held extended out of the cascade' },
      { key: 'exam.local_hand.hand_fdp', any: ['Absent in a finger'], weight: 4, reason: 'FDP absent (no active DIP flexion)' },
      { key: 'exam.local_hand.hand_fds', any: ['Absent in a finger'], weight: 3, reason: 'FDS absent' },
      { key: 'exam.local_hand.hand_fpl', any: ['Absent'], weight: 4, reason: 'FPL absent (no active thumb IP flexion)' },
      { key: 'exam.cond_hand_trauma_exam.ht_ex_tendon', any: ['FDP absent', 'FDS absent'], weight: 3, reason: 'Flexor tendon absent on the hand injury examination' },
      { key: 'exam.cond_hand_trauma_exam.ht_ex_cascade', any: ['Digit held extended (flexor tendon injury suspected)'], weight: 3, reason: 'Digit held extended at rest' },
      { key: 'c.injury_mechanism', any: ['Glass cut', 'Knife / kitchen injury', 'Assault — machete / sharp'], weight: 1, reason: 'Sharp injury' },
      { key: 'c.ht_mechanism', any: ['Sharp cut (knife / glass)'], weight: 1, reason: 'Sharp injury' },
    ],
    against: [{ key: 'exam.local_hand.hand_fdp', any: ['Intact all fingers'], weight: 2, reason: 'FDP intact in all fingers (partial division still possible — explore if weak or painful)' }],
    investigations: ['X-ray (foreign body, fracture)', 'Document the zone (I–V; thumb T1–T3) and the digital nerves on both sides before anaesthetic'],
    // BSSH / BOAST hand standards: repair by a hand surgeon, ideally within 3 days; early active motion protocols.
    management: ['Primary repair by a hand surgeon, ideally within 3 days (BSSH): multistrand core and epitendinous repair; zone I avulsion — reinsertion', 'Dorsal blocking splint, early active motion therapy from days 3–5; 12 weeks before heavy use', 'Tetanus; antibiotics only for contaminated wounds or open fractures'] }),
  r({ id: 'nerve_injury', label: 'Peripheral / digital nerve injury',
    supports: [
      { key: 'exam.local_hand.hand_digital_nerves', any: ['Reduced on one side of a digit', 'Absent'], weight: 4, reason: 'Digital sensory loss' },
      { key: 'exam.local_hand.hand_2pd', any: ['>6'], weight: 2, reason: 'Static two-point discrimination over 6 mm' },
      { key: 'exam.cond_hand_trauma_exam.ht_ex_sensation', any: ['Reduced — digital nerve injury suspected'], weight: 3, reason: 'Reduced digital sensation on the hand injury examination' },
      { key: 'exam.local_hand.hand_median', any: ['Sensory loss', 'Motor loss', 'Both'], weight: 3, reason: 'Median deficit' },
      { key: 'exam.local_hand.hand_ulnar', any: ['Sensory loss', 'Motor loss', 'Both'], weight: 3, reason: 'Ulnar deficit' },
      { key: 'exam.local_hand.hand_radial', any: ['Sensory loss', 'Motor loss', 'Both'], weight: 3, reason: 'Radial deficit' },
      { key: 'c.injury_numbness', any: ['Yes'], weight: 2, reason: 'Numbness after injury' },
    ],
    investigations: ['Exploration; nerve conduction studies for late presentations'],
    management: ['Microsurgical repair', 'Hand therapy'] }),
  r({ id: 'vascular_injury', label: 'Vascular injury / devascularised digit or limb', dangerous: true,
    supports: [
      { key: 'exam.local_hand.hand_perfusion', any: ['One or more digits poorly perfused', 'Avascular digit'], weight: 4, reason: 'Poor digital perfusion' },
      { key: 'c.injury_bleeding', any: ['Pulsatile / uncontrolled'], weight: 4, reason: 'Pulsatile bleeding' },
      { key: 'exam.limb_vascular.lv_pulses', any: ['Absent — no Doppler signal'], weight: 3, reason: 'Absent pulse' },
      // Fracture / dislocation with a pulse deficit (specialty audit batch 2: knee dislocation → popliteal artery; supracondylar → brachial artery).
      { key: 'exam.knee_exam.kn_abpi', any: ['<0.9'], weight: 4, reason: 'ABPI under 0.9 after a knee injury' },
      { key: 'exam.knee_exam.kn_distal_pulses', any: ['Reduced', 'Absent'], weight: 3, reason: 'Reduced / absent foot pulses after a knee injury' },
      { key: 'exam.msk.msk_limb_viability', any: ['Threatened (cold, pale, no pulse)'], weight: 3, reason: 'Threatened limb (cold, pale, pulseless)' },
      { key: 'exam.cond_fracture_exam.fx_ex_nv', any: ['Pulse reduced / absent', 'Both'], weight: 3, reason: 'Pulse deficit beyond a fracture' },
    ],
    investigations: ['Doppler / ABPI; CT angiography only if it does not delay revascularisation (hard signs — pulsatile bleeding, expanding haematoma, absent pulse, bruit / thrill — go straight to theatre)'],
    management: ['Direct pressure; urgent theatre for revascularisation', 'Fracture / dislocation: realign and splint first, recheck the pulse; then vascular shunt before skeletal fixation and fasciotomy after reperfusion', 'Warm ischaemia time matters (limb: within 3–6 hours)'] }),
  r({ id: 'flexor_sheath_infection', label: 'Flexor sheath infection (pyogenic tenosynovitis)', dangerous: true,
    supports: [
      { key: 'exam.local_hand.hand_kanavel', any: ['Some present', 'All four present'], weight: 5, reason: 'Kanavel signs' },
      { key: 'exam.local_hand.hand_kanavel_signs', any: ['Fusiform (sausage) swelling', 'Finger held flexed', 'Pain on passive extension', 'Tenderness along the flexor sheath'], weight: 4, reason: 'Kanavel signs (fusiform swelling, flexed posture, pain on passive extension, sheath tenderness)' },
      { key: 'exam.local_hand.hand_infection_site', any: ['Flexor sheath'], weight: 3, reason: 'Infection along the flexor sheath' },
      { key: 'c.precipitant', any: ['Trauma / injury', 'Insect / animal bite'], weight: 1, reason: 'Penetrating injury' },
      { key: 'c.hand_penetrating', any: ['Yes'], weight: 2, reason: 'Recent puncture / bite / thorn to the finger' },
    ],
    investigations: ['FBC, CRP, glucose (undiagnosed diabetes)', 'X-ray for foreign body / tooth fragment'],
    // BSSH: early (< 24–48 h, partial signs) may trial IV antibiotics, splint and elevation with review at 12–24 h; otherwise drain.
    management: ['URGENT hand surgery review: established Kanavel signs — surgical drainage and sheath irrigation the same day', 'Very early / partial signs: IV antibiotics per guideline, splint in the safe position, elevation; reassess within 12–24 h and drain if not clearly better', 'Early hand therapy after drainage'] }),
  r({ id: 'carpal_tunnel', label: 'Carpal tunnel syndrome',
    supports: [
      { key: 'c.neuro_sensory', any: ['In a nerve distribution (e.g. median)'], weight: 3, reason: 'Median-distribution symptoms' },
      { key: 'exam.local_hand.hand_median', any: ['Sensory loss', 'Motor loss', 'Both'], weight: 3, reason: 'Median deficit' },
      { key: 'c.timing', any: ['Worse at night'], weight: 2, reason: 'Night symptoms' },
      { key: 'pmh.diabetes', any: ['Yes'], weight: 1, reason: 'Diabetes' },
      { key: 'c.hand_numb_distribution', any: ['Thumb, index, middle and half of ring (median)'], weight: 3, reason: 'Median-distribution numbness' },
      { key: 'c.hand_night', any: ['Yes'], weight: 2, reason: 'Woken at night, shakes the hand' },
      { key: 'exam.local_hand.hand_cts_provocation', any: ['Positive'], weight: 2, reason: 'Positive Tinel / Phalen / Durkan' },
    ],
    investigations: ['Nerve conduction studies if uncertain', 'Thyroid function, glucose'],
    management: ['Night splint, steroid injection, or carpal tunnel release'] }),

  // ── Limb emergencies ──────────────────────────────────────────────────────
  r({ id: 'compartment_syndrome', label: 'Compartment syndrome', dangerous: true,
    supports: [
      { key: 'c.pain_out_of_proportion', any: ['Yes'], weight: 4, reason: 'Pain out of proportion' },
      { key: 'exam.limb_vascular.lv_compartments', any: ['Tense', 'Pain on passive stretch'], weight: 5, reason: 'Tense compartment / pain on passive stretch' },
      { key: 'exam.local_hand.hand_compartments', any: ['Tense', 'Pain on passive stretch (intrinsics / finger extension)'], weight: 5, reason: 'Tense hand / pain on passive stretch of the intrinsics' },
      { key: 'c.injury_mechanism', any: ['High-pressure injection (paint / grease / hydraulic)'], weight: 1, reason: 'High-pressure injection' },
      { key: 'c.injury_mechanism', any: ['Crush', 'Snake bite', 'Road traffic — motorcycle', 'Road traffic — pedestrian'], weight: 1, reason: 'High-risk mechanism' },
      // Orthopaedic findings (specialty audit batch 2; BOAST 10).
      { key: 'c.ot_nv_symptoms', any: ['Pain increasing, not relieved by analgesia or splint'], weight: 3, reason: 'Pain increasing despite analgesia and splintage' },
      { key: 'c.cf_problem', any: ['Pain under the cast, worse than before'], weight: 2, reason: 'Increasing pain under a cast' },
      { key: 'exam.cond_fracture_exam.fx_ex_compartment', any: ['Pain on passive stretch', 'Tense, swollen compartment', 'Pain out of proportion'], weight: 4, reason: 'Compartment syndrome features on the fracture examination' },
      { key: 'exam.cond_fracture_exam.fx_ex_delta_p', any: ['<30'], weight: 4, reason: 'Delta pressure (diastolic minus compartment) under 30 mmHg' },
      { key: 'c.ot_bonesetter', any: ['Tight circumferential splints (sticks / bamboo / cloth)', 'Splint still on now'], weight: 2, reason: 'Tight traditional splint' },
      { key: 'exam.atls_secondary.ss_limbs', any: ['Tense compartment'], weight: 4, reason: 'Tense compartment on the secondary survey' },
      // Burns (specialty audit batch 3): electrical injury and circumferential burns.
      { key: 'exam.local_burn.burn_compartment', any: ['Tense / pain on passive stretch'], weight: 4, reason: 'Tense compartment under a burn' },
    ],
    investigations: ['Clinical diagnosis: pain out of proportion and pain on passive stretch; compartment pressure where available (delta pressure — diastolic minus compartment — under 30 mmHg supports it; BOAST 10)', 'CK, U&E, urine for myoglobin'],
    management: ['SURGICAL EMERGENCY — split the cast and padding to skin, keep the limb at heart level, correct hypotension', 'Not settling within 30–60 minutes: fasciotomy of all compartments within 1 hour of the decision (leg: two-incision four-compartment); do not wait for loss of pulses', 'Wounds left open; second look at 48 h; delayed closure or skin graft'] }),
  r({ id: 'acute_limb_ischaemia', label: 'Acute limb ischaemia', dangerous: true,
    supports: [
      { key: 'c.vasc_colour', any: ['Pale / white', 'Mottled'], weight: 3, reason: 'Pale / mottled limb' },
      { key: 'c.vasc_cold', any: ['Yes'], weight: 2, reason: 'Cold limb' },
      { key: 'exam.limb_vascular.lv_pulses', any: ['Absent — no Doppler signal'], weight: 4, reason: 'No Doppler signal' },
      { key: 'exam.limb_neuro.ln_motor', any: ['Weak', 'Paralysed'], weight: 2, reason: 'Motor deficit (threatened limb)' },
    ],
    investigations: ['ECG (AF), CT angiography'],
    management: ['URGENT vascular surgery', 'Heparin per vascular team'] }),
  r({ id: 'dvt', label: 'Deep vein thrombosis', dangerous: true,
    supports: [
      { key: 'exam.limb_vascular.lv_swelling', any: ['Calf swelling / tenderness'], weight: 3, reason: 'Unilateral calf swelling / tenderness' },
      { key: 'c.vasc_previous_dvt', any: ['Yes'], weight: 2, reason: 'Previous DVT' },
      { key: 'c.resp_calf', any: ['Yes'], weight: 2, reason: 'Immobility / recent surgery' },
      { key: 'gyn.contraception', any: ['Combined pill (oestrogen — VTE risk)'], weight: 1, reason: 'Oestrogen contraception' },
      { key: 'gyn.pregnancy_possible', any: ['Pregnancy confirmed'], weight: 1, reason: 'Pregnancy' },
      // Specialty audit batch 4a (NICE NG158 2020): Wells items from the respiratory history.
      { key: 'c.rs_vte_risk', any: ['Previous DVT / PE', 'Surgery or bed-bound in the last 4 weeks', 'Active cancer', 'One leg swollen'], weight: 2, reason: 'Wells risk factor' },
      { key: 'c.cvs_leg_swelling', any: ['One leg'], weight: 2, reason: 'One leg swollen' },
    ],
    investigations: ['Two-level DVT Wells score (NICE NG158); likely: proximal leg ultrasound within 4 h (else interim anticoagulation and scan within 24 h); unlikely: D-dimer, scan if positive'],
    management: ['Anticoagulate once confirmed — a DOAC (apixaban / rivaroxaban) for most, LMWH then warfarin in severe kidney disease or antiphospholipid syndrome; at least 3 months (provoked) (NICE NG158); check bleeding risk and renal function'] }),
  // Sepsis strengthened in the specialty audit (batch 4a): NICE NG51 (2024, NEWS2-based), Surviving Sepsis Campaign 2021; septic shock has its own rule (differentialsMedicine.ts).
  r({ id: 'sepsis', label: 'Sepsis', dangerous: true,
    supports: [
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
      { key: 'd.tachycardia', any: ['yes'], weight: 1, reason: 'Tachycardia' },
      { key: 'd.hypotension', any: ['yes'], weight: 3, reason: 'Hypotension' },
      { key: 'd.tachypnoea', any: ['yes'], weight: 2, reason: 'Raised respiratory rate (≥ 22, or fast breathing for age in a child)' },
      { key: 'd.altered_mentation', any: ['yes'], weight: 2, reason: 'Altered mentation' },
      { key: 'exam.acute_med.cc_news2', any: ['>4'], weight: 2, reason: 'NEWS2 5 or more' },
      { key: 'exam.acute_med.cc_qsofa', any: ['>1'], weight: 2, reason: 'qSOFA 2 or more' },
      { key: 'exam.acute_med.cc_lactate', any: ['>1.9'], weight: 2, reason: 'Lactate 2 mmol/L or more', group: 'sepsis_lactate' },
      lab('lactate', '>=2', 2, 'Lactate 2 mmol/L or more', 'sepsis_lactate'),
      lab('lactate', '>=4', 1, 'Lactate 4 mmol/L or more (high risk)'),
      { key: 'c.fv_focus', any: ['Chest', 'Urine', 'Abdomen', 'Skin / wound', 'Bone / joint', 'Line / catheter', 'Recent procedure / delivery / abortion'], weight: 1, reason: 'Source of infection on history' },
      { key: 'c.fv_immune', any: ['HIV', 'Diabetes', 'Sickle cell disease / no spleen', 'Steroids / chemotherapy'], weight: 1, reason: 'Immunocompromise / asplenia' },
    ],
    investigations: ['Blood cultures before antibiotics (without delaying them), lactate, FBC, U&E, LFT, clotting, glucose, CRP', 'Malaria RDT / film in every febrile patient in Nigeria; urinalysis; chest X-ray; source imaging', 'NEWS2: 5 or more (or 3 in one parameter) → urgent review; 7 or more → emergency response (NICE NG51 2024)'],
    management: ['High risk (NEWS2 7 or more, or lactate 4 or more, or hypotension): IV antibiotics within 1 hour; moderate risk: within 3 hours (NICE NG51 2024)', 'IV fluids: 500 mL crystalloid bolus over 15 minutes and reassess (30 mL/kg for septic shock); oxygen to target; catheter and hourly urine output', 'Source control', 'Escalate to senior / critical care (vasopressors if hypotensive after fluids)'] }),
  // Malaria strengthened in the specialty audit (batch 4a): WHO guidelines for malaria (2023), Nigeria national malaria treatment guidelines; severe malaria has its own rule.
  r({ id: 'malaria', label: 'Malaria (uncomplicated)', icd10: 'B54',
    supports: [
      { key: 'c.fever_pattern', any: ['With chills / rigors', 'Intermittent'], weight: 2, reason: 'Fever with chills' },
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
      { key: 'c.fv_malaria_test', any: ['Positive'], weight: 4, reason: 'Malaria test positive', group: 'malaria_pos' },
      { key: 'exam.infect_exam.ifx_malaria_test', any: ['Positive — falciparum', 'Positive — non-falciparum'], weight: 4, reason: 'Malaria RDT / film positive', group: 'malaria_pos' },
      lab('malaria', 'positive', 4, 'Malaria RDT / film positive', 'malaria_pos'),
      { key: 'c.fv_duration', any: ['Under 3 days', '3–7 days'], weight: 1, reason: 'Short febrile illness' },
      { key: 'c.fever_source', any: ['Malaria exposure'], weight: 1, reason: 'Malaria exposure' },
      { key: 'c.fv_antimalarial', any: ['Chloroquine / SP / herbal only', 'ACT — incomplete'], weight: 1, reason: 'Inadequate antimalarial treatment so far' },
    ],
    against: [
      { key: 'exam.infect_exam.ifx_malaria_test', any: ['Negative'], weight: 3, reason: 'Malaria test negative — look for another cause (do not treat without a test)', group: 'malaria_neg' },
      lab('malaria', 'negative', 3, 'Malaria test negative — look for another cause (do not treat without a test)', 'malaria_neg'),
      { key: 'c.fv_malaria_test', any: ['Negative'], weight: 2, reason: 'Malaria test negative', group: 'malaria_neg' },
    ],
    investigations: ['Malaria RDT or microscopy BEFORE treatment (test, treat, track); repeat if negative and suspicion persists', 'If any danger sign: FBC, glucose, U&E, creatinine — treat as severe malaria'],
    management: ['Artemisinin-based combination therapy: artemether–lumefantrine twice daily for 3 days (6 doses) with fatty food, or artesunate–amodiaquine (WHO 2023; Nigeria national guideline)', 'Any WHO danger sign (prostration, impaired consciousness, convulsions, vomiting everything, deep breathing, dark urine, jaundice, bleeding, shock): IV artesunate — see severe malaria', 'Paracetamol for fever; return at once if worse or not improving in 48 hours; insecticide-treated nets'] }),
  // Anaemia strengthened in the specialty audit (batch 4a): the causes seen in Nigeria and when to transfuse (NICE NG24 restrictive thresholds).
  r({ id: 'anaemia', label: 'Anaemia', labDiagnostic: true,
    supports: [
      { key: 'exam.general.pallor', any: ['Moderate', 'Severe'], weight: 4, reason: 'Pallor' },
      { key: 'exam.haem_exam.hmx_hb', any: ['<10'], weight: 3, reason: 'Hb under 10 g/dL', group: 'hb10' },
      lab('hb', '<10', 3, 'Hb under 10 g/dL', 'hb10'),
      // Below the WHO threshold for age and sex (13 men, 12 women, 11 in pregnancy and under 5…).
      lab('hb_who', 'yes', 2, 'Hb below the WHO anaemia threshold for age and sex'),
      { key: 'c.hm_anaemia_sx', any: ['Tiredness', 'Breathless on exertion', 'Palpitations', 'Dizziness / fainting', 'Chest pain on exertion'], weight: 1, reason: 'Anaemia symptoms' },
    ],
    investigations: ['FBC with MCV and reticulocytes, blood film, ferritin, haemoglobin genotype, malaria test; stool for ova / occult blood; B12 / folate if macrocytic; renal function'],
    management: ['Treat the cause (iron deficiency and hookworm, malaria, sickle cell disease, blood loss, CKD, HIV)', 'Transfuse by symptoms and Hb — usually below 7 g/dL (8 with cardiovascular disease) when stable (NICE NG24); never transfuse a well patient to a number'] }),
  // Strengthened in the specialty audit (batch 3): Alvarado / AIR items and WSES Jerusalem guidelines 2020 (Di Saverio S et al. World J Emerg Surg 2020;15:27).
  r({ id: 'appendicitis', label: 'Acute appendicitis', icd10: 'K35.8', dangerous: true,
    supports: [
      { key: 'c.pain_site', any: ['Abdomen (anterior)'], weight: 1, reason: 'Abdominal pain' },
      { key: 'exam.abdo.abdo_tenderness', any: ['Localised tenderness', 'Guarding', 'Rebound / peritonism'], weight: 3, reason: 'Localised tenderness / peritonism' },
      { key: 'd.fever', any: ['yes'], weight: 1, reason: 'Fever' },
      { key: 'c.gs_migration', any: ['Yes'], weight: 2, reason: 'Pain migrated from the umbilicus to the right iliac fossa' },
      { key: 'c.gs_pain_now', any: ['Right lower abdomen'], weight: 2, reason: 'Right lower abdominal pain' },
      { key: 'c.gs_anorexia', any: ['Yes'], weight: 1, reason: 'Anorexia' },
      { key: 'c.gs_vomit_order', any: ['Pain first, then vomiting'], weight: 1, reason: 'Pain before vomiting' },
      { key: 'exam.abdo_surgical.as_max_tender', any: ['Right iliac fossa'], weight: 3, reason: 'Right iliac fossa tenderness' },
      { key: 'exam.abdo_surgical.as_mcburney', any: ['Yes'], weight: 2, reason: "Tenderness at McBurney's point" },
      { key: 'exam.abdo_surgical.as_rovsing', any: ['Positive'], weight: 2, reason: 'Rovsing sign' },
      { key: 'exam.abdo_surgical.as_psoas_obturator', any: ['Psoas positive (retrocaecal)', 'Obturator positive (pelvic)'], weight: 1, reason: 'Psoas / obturator sign' },
      { key: 'exam.abdo_surgical.as_cough_test', any: ['Yes'], weight: 1, reason: 'Pain on coughing / percussion tenderness' },
      { key: 'exam.abdo_surgical.as_dre', any: ['Tender on the right (pelvic appendix)'], weight: 1, reason: 'Right-sided rectal tenderness' },
      { key: 'exam.abdo_surgical.as_alvarado', any: ['>6'], weight: 3, reason: 'Alvarado score 7 or more' },
      { key: 'exam.abdo_surgical.as_ultrasound', any: ['Inflamed appendix / right iliac fossa collection'], weight: 4, reason: 'Inflamed appendix on ultrasound' },
    ],
    against: [
      { key: 'c.gs_urinary', any: ['Colicky loin-to-groin pain'], weight: 2, reason: 'Loin-to-groin colic — consider a ureteric stone' },
      { key: 'c.gs_gynae', any: ['Missed / late period', 'Vaginal bleeding'], weight: 1, reason: 'Missed period / vaginal bleeding — exclude ectopic pregnancy first' },
    ],
    investigations: ['FBC (WCC, neutrophils), CRP, urinalysis; pregnancy test in every woman of reproductive age', 'Alvarado or AIR score to stratify (WSES 2020)', 'Ultrasound first (children, young women, pregnancy); CT in adults when the diagnosis is uncertain — do not image to delay surgery in a high-score patient'],
    management: ['Analgesia (do not withhold it), nil by mouth, IV fluids', 'Appendicectomy (laparoscopic where available) within 24 h of diagnosis; one pre-operative dose of antibiotic; no post-operative antibiotics for uncomplicated appendicitis, 3–5 days for complicated (WSES 2020)', 'Antibiotics-first is an option only for uncomplicated, image-confirmed appendicitis in an adult who accepts a 25–40% recurrence risk (not with an appendicolith)', 'Appendix mass / abscess: antibiotics ± image-guided drainage; over 40, exclude caecal cancer'] }),
  r({ sex: 'female', minAgeYears: 10, maxAgeYears: 55, id: 'ectopic_pregnancy', label: 'Ectopic pregnancy', dangerous: true,
    supports: [
      { key: 'd.female_reproductive', any: ['yes'], weight: 1, reason: 'Woman of reproductive age' },
      { key: 'gyn.pregnancy_possible', any: ['Yes', 'Pregnancy confirmed'], weight: 3, reason: 'Possible pregnancy' },
      { key: 'd.hypotension', any: ['yes'], weight: 2, reason: 'Hypotension' },
    ],
    investigations: ['Urine / serum β-hCG', 'Pelvic ultrasound'],
    management: ['Urgent gynaecology referral; resuscitate if unstable'] }),
  r({ id: 'sjs_ten', label: 'Stevens–Johnson syndrome / TEN', dangerous: true,
    supports: [
      { key: 'c.rash_type', any: ['Skin peeling / sloughing', 'Blisters / bullae'], weight: 3, reason: 'Blistering / sloughing' },
      { key: 'c.rash_distribution', any: ['Mucous membranes involved'], weight: 4, reason: 'Mucosal involvement' },
      { key: 'c.rash_new_drug', any: ['Yes'], weight: 3, reason: 'New drug in last 8 weeks' },
    ],
    investigations: ['SCORTEN parameters (U&E, glucose, bicarbonate)', 'Skin biopsy'],
    management: ['Stop the culprit drug', 'Burns-unit style supportive care, eye care, fluids, nutrition'] }),
  r({ id: 'head_injury', label: 'Head injury', dangerous: true,
    supports: [
      { key: 'c.injury_head', any: ['Yes'], weight: 4, reason: 'Head injury with LOC / vomiting' },
      { key: 'exam.neuro.gcs', any: ['13–14', '9–12', '≤ 8'], weight: 3, reason: 'Reduced GCS' },
    ],
    investigations: ['CT head per guideline', 'C-spine assessment'],
    management: ['Neurosurgical referral per findings; neuro observations'] }),
  r({ id: 'flap_compromise', label: 'Flap compromise (arterial / venous)', dangerous: true,
    supports: [
      { key: 'c.vasc_colour', any: ['Pale / white', 'Blue / dusky', 'Mottled'], weight: 4, reason: 'Flap colour change' },
      { key: 'exam.limb_vascular.lv_cap_refill', any: ['> 3 s'], weight: 2, reason: 'Abnormal refill' },
      { key: 'exam.flap_monitoring.flap_colour', any: ['Pale / white', 'Blue / purple (congested)', 'Mottled', 'Dark / black'], weight: 4, reason: 'Flap colour change' },
      { key: 'exam.flap_monitoring.flap_refill', any: ['Brisk under 1 s (venous congestion)', 'Sluggish over 3 s / absent (arterial)'], weight: 3, reason: 'Abnormal capillary refill (brisk = venous, sluggish = arterial)' },
      { key: 'exam.flap_monitoring.flap_turgor', any: ['Tense / swollen (venous)', 'Flat / prune-like (arterial)'], weight: 2, reason: 'Abnormal turgor' },
      { key: 'exam.flap_monitoring.flap_doppler', any: ['Arterial only, no venous', 'No signal'], weight: 3, reason: 'Loss of Doppler signal' },
      { key: 'exam.flap_monitoring.flap_pinprick', any: ['Rapid dark blood (venous congestion)', 'No bleeding (arterial)'], weight: 3, reason: 'Abnormal pinprick bleeding' },
    ],
    investigations: ['Hand-held Doppler', 'Check for haematoma, tight dressings, pedicle kinking, hypotension, hypothermia'],
    management: ['URGENT surgeon review — return to theatre for salvage (success falls with every hour; most free-flap failures occur in the first 24–48 h)', 'Bedside first: release tight sutures / dressings, reposition to relieve the pedicle, warm, fluid-resuscitate', 'Venous congestion of a pedicled flap with no theatre option: leech therapy / pinprick bleeding with antibiotic cover per guideline'] }),
  r({ id: 'graft_failure', label: 'Skin graft failure',
    supports: [
      { key: 'c.wound_discharge', any: ['Purulent (pus)', 'Foul-smelling'], weight: 2, reason: 'Infection under the graft' },
      { key: 'prior.outcome', any: ['Graft loss'], weight: 4, reason: 'Graft loss after previous grafting' },
    ],
    investigations: ['Swab', 'Assess bed for haematoma / seroma / shear'],
    management: ['Treat cause; regraft when bed healthy'] }),
  ...MORE_DIFFERENTIALS,
  ...PRIOR_DIFFERENTIALS,
  ...PLASTIC_HAND_DIFFERENTIALS,
  ...ORTHO_TRAUMA_DIFFERENTIALS,
  ...GENSURG_DIFFERENTIALS,
  ...MEDICINE_DIFFERENTIALS,
  ...SPECIALTY_DIFFERENTIALS,
].map(rule => [rule.id, rule])));
