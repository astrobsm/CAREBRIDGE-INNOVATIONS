/**
 * History modules for orthopaedics and trauma (specialty audit batch 2,
 * 30 Nov 2026): the orthopaedic injury history, back and neck pain with red
 * flags, the joint history (including sports injuries and joint
 * replacements), the child with a limp or deformity, and bone health (FRAX).
 *
 * Same contract as modules.ts: dropdowns with "Unknown" where it is a real
 * answer, red-flag answers highlighted. Question ids are new (never renamed),
 * so saved clerkings keep their answers.
 *
 * Sources:
 *  - ATLS Advanced Trauma Life Support, 10th ed. (ACS 2018): mechanism, AMPLE.
 *  - Ottawa ankle and knee rules (Stiell IG et al. JAMA 1993;269:1127; JAMA 1997;278:2075).
 *  - NICE NG59 Low back pain and sciatica (2016, updated 2020); GIRFT National
 *    suspected cauda equina pathway (2023); NICE CKS Back pain — red flags.
 *  - Kocher MS et al. J Bone Joint Surg Am 1999;81:1662 (septic hip);
 *    Caird MS et al. J Bone Joint Surg Am 2006;88:1251 (CRP added).
 *  - FRAX (University of Sheffield) risk factors; NICE CG146 Osteoporosis:
 *    assessing the risk of fragility fracture (2012, updated 2017); NICE CG161 Falls.
 *  - BOA / BSCOS: the limping child; DDH risk factors (NIPE screening standards).
 */
import type { QuestionModule } from './types';

const YNU = ['Yes', 'No', 'Unknown'];

export const ORTHO_MODULES: Record<string, QuestionModule> = {
  ortho_trauma: {
    id: 'ortho_trauma',
    title: 'Orthopaedic injury history',
    questions: [
      { id: 'ot_energy', label: 'Energy of the injury', type: 'select',
        options: ['Low energy (fall from standing, twist, minor knock)', 'High energy (road crash, fall over 3 m / 2 storeys, crush, gunshot, blast, ejection)', 'Minimal or no trauma', 'Unknown'],
        redFlags: ['High energy (road crash, fall over 3 m / 2 storeys, crush, gunshot, blast, ejection)'],
        hint: 'High energy: think ATLS primary survey and other injuries. Minimal trauma: think pathological or fragility fracture.' },
      { id: 'ot_region', label: 'Region injured', type: 'multiselect',
        options: ['Shoulder / clavicle', 'Upper arm (humerus)', 'Elbow', 'Forearm', 'Wrist', 'Hip', 'Thigh (femur)', 'Knee', 'Leg (tibia / fibula)', 'Ankle', 'Foot', 'Pelvis', 'Neck (cervical spine)', 'Back (thoracic / lumbar spine)', 'Multiple regions'] },
      { id: 'ot_position', label: 'Position the limb was found in / mechanism detail', type: 'select',
        options: ['Fall on outstretched hand', 'Direct blow', 'Twisting on a planted foot', 'Knee struck against the dashboard', 'Landing on the heels from a height', 'Axial load on the head (diving, fall)', 'Sudden push-off (running, jumping)', 'Arm forced up and back (abduction–external rotation)', 'Other', 'Unknown'] },
      { id: 'ot_first_aid', label: 'Treatment before arrival', type: 'multiselect',
        options: ['None', 'Splinted by bystanders / ambulance', 'Tourniquet applied', 'Traditional bone-setter (splint / bandage / manipulation)', 'Treated at another hospital (POP / traction)', 'Herbal / native application to the skin', 'Unknown'],
        redFlags: ['Tourniquet applied', 'Traditional bone-setter (splint / bandage / manipulation)'] },
      { id: 'ot_bonesetter', label: 'Bone-setter treatment: what was done', type: 'multiselect',
        options: ['Tight circumferential splints (sticks / bamboo / cloth)', 'Repeated manipulation / massage', 'Incisions, scarification or herbal paste on the skin', 'Splint still on now', 'Splint removed', 'Treatment lasted over 2 weeks'],
        showIf: { q: 'ot_first_aid', in: ['Traditional bone-setter (splint / bandage / manipulation)'] },
        redFlags: ['Tight circumferential splints (sticks / bamboo / cloth)', 'Splint still on now', 'Incisions, scarification or herbal paste on the skin'] },
      { id: 'ot_tourniquet_time', label: 'Tourniquet time', type: 'number', unit: 'min', showIf: { q: 'ot_first_aid', in: ['Tourniquet applied'] } },
      { id: 'ot_weight_bear', label: 'Weight bearing', type: 'select',
        options: ['Walked 4 steps immediately and now', 'Unable to take 4 steps immediately and now (Ottawa)', 'Has not tried', 'Not applicable (upper limb / spine)', 'Unknown'] },
      { id: 'ot_nv_symptoms', label: 'Symptoms beyond the injury', type: 'multiselect',
        options: ['None', 'Numbness / pins and needles', 'Weakness (cannot move fingers / toes)', 'Limb cold or pale', 'Pain increasing, not relieved by analgesia or splint'],
        redFlags: ['Weakness (cannot move fingers / toes)', 'Limb cold or pale', 'Pain increasing, not relieved by analgesia or splint'] },
      { id: 'ot_deformity_now', label: 'Deformity or abnormal movement now', type: 'select', options: ['None', 'Visible deformity', 'Joint looks out of place', 'Bone through the skin / wound over the injury', 'Unknown'],
        redFlags: ['Bone through the skin / wound over the injury'] },
      { id: 'ot_previous_limb', label: 'Previous injury, surgery or implant in this limb', type: 'select', options: ['None', 'Old fracture', 'Previous surgery / implant', 'Joint replacement', 'Unknown'] },
      // Hand dominance is asked once, in the injury module (injury_dominant), which every injury complaint carries.
      { id: 'ot_demand', label: 'Functional demand', type: 'select',
        options: ['Heavy manual / farmer / labourer', 'Driver / motorcycle (okada) or tricycle (keke) rider', 'Trader / office / light work', 'Athlete / sport at a high level', 'Student / child', 'Older adult, limited outdoor mobility', 'Other'] },
      { id: 'ot_premorbid_mobility', label: 'Mobility before the injury', type: 'select',
        options: ['Independent outdoors', 'Independent indoors only', 'Walking aid (stick / frame)', 'Wheelchair / bed-bound', 'Unknown'] },
      { id: 'ot_last_meal', label: 'Hours since last food or drink (for theatre)', type: 'number', unit: 'h' },
    ],
  },

  spine_hx: {
    id: 'spine_hx',
    title: 'Back / neck pain and red flags',
    questions: [
      { id: 'sp_region', label: 'Region', type: 'select', options: ['Neck (cervical)', 'Upper / mid back (thoracic)', 'Low back (lumbar)', 'Buttock / sacrum / coccyx', 'More than one region'] },
      { id: 'sp_pattern', label: 'Pain pattern', type: 'select',
        options: ['Back / neck pain only', 'Leg pain below the knee worse than the back (sciatica)', 'Pain in both legs', 'Arm pain in a root distribution (cervical radiculopathy)', 'Leg pain on walking, eased by sitting or bending forward (neurogenic claudication)', 'Unknown'] },
      { id: 'sp_saddle', label: 'Numbness of the saddle area (buttocks, perineum, genitals) or reduced feeling wiping', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sp_bladder', label: 'Bladder', type: 'select',
        options: ['Normal', 'New difficulty starting / poor stream / reduced sensation of filling', 'Painless retention (cannot pass urine)', 'Incontinence (overflow)', 'Unknown'],
        redFlags: ['New difficulty starting / poor stream / reduced sensation of filling', 'Painless retention (cannot pass urine)', 'Incontinence (overflow)'] },
      { id: 'sp_bowel', label: 'Bowel', type: 'select', options: ['Normal', 'New faecal incontinence or loss of sensation of passage', 'Unknown'], redFlags: ['New faecal incontinence or loss of sensation of passage'] },
      { id: 'sp_sexual', label: 'New loss of genital sensation or erectile / sexual dysfunction', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sp_bilateral', label: 'Symptoms or weakness in both legs', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sp_progressive_weakness', label: 'Progressive weakness (foot drop, cannot rise on toes / heels)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sp_malignancy', label: 'Malignancy red flags', type: 'multiselect',
        options: ['None', 'Previous cancer (breast, prostate, lung, kidney, thyroid, myeloma)', 'Unexplained weight loss', 'Constant night pain / pain at rest', 'New thoracic pain', 'Age over 50 with new back pain'],
        redFlags: ['Previous cancer (breast, prostate, lung, kidney, thyroid, myeloma)', 'Unexplained weight loss', 'Constant night pain / pain at rest', 'New thoracic pain'] },
      { id: 'sp_infection', label: 'Infection red flags', type: 'multiselect',
        options: ['None', 'Fever / rigors', 'Night sweats', 'Previous or current TB / TB contact', 'HIV / immunosuppression / long-term steroids', 'Injecting drug use', 'Recent spinal procedure or bacteraemia', 'Diabetes'],
        redFlags: ['Fever / rigors', 'Previous or current TB / TB contact', 'Injecting drug use', 'Recent spinal procedure or bacteraemia'] },
      { id: 'sp_trauma', label: 'Trauma', type: 'select', options: ['None', 'Minor trauma (osteoporosis possible)', 'Significant trauma', 'Unknown'], redFlags: ['Significant trauma'] },
      { id: 'sp_inflammatory', label: 'Inflammatory pattern: under 45, morning stiffness over 30 min, better with exercise, wakes in the second half of the night', type: 'select', options: YNU },
      { id: 'sp_myelopathy', label: 'Clumsy hands, dropping things, unsteady gait, electric shocks down the spine on neck flexion', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sp_aaa', label: 'Tearing pain through to the back, collapse or a pulsatile abdomen (aneurysm mimic)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sp_startback', label: 'STarT Back risk group (NICE NG59)', type: 'select', options: ['Low risk', 'Medium risk', 'High risk (psychosocial factors)', 'Not done'] },
    ],
  },

  joint: {
    id: 'joint',
    title: 'Joint history',
    questions: [
      { id: 'jt_joint', label: 'Joint', type: 'select', options: ['Shoulder', 'Elbow', 'Wrist', 'Hip', 'Knee', 'Ankle', 'Foot', 'Several joints', 'Unknown'] },
      { id: 'jt_side', label: 'Side', type: 'select', options: ['Left', 'Right', 'Both'] },
      { id: 'jt_mechanism', label: 'How it started', type: 'select',
        options: ['No injury', 'Twisting on a planted foot', 'Direct blow', 'Landing from a jump / sudden deceleration', 'Sudden push-off (running, jumping)', 'Fall on the outstretched arm / arm forced up and back', 'Lifting / overhead activity', 'Unknown'] },
      { id: 'jt_pop', label: 'Felt or heard a pop / snap at the injury', type: 'select', options: YNU },
      { id: 'jt_swelling_onset', label: 'Swelling', type: 'select',
        options: ['None', 'Within 2 hours of injury (haemarthrosis)', 'Over the next day (effusion)', 'Without injury', 'Unknown'] },
      { id: 'jt_locking', label: 'Locking / catching', type: 'select', options: ['None', 'True locking (cannot fully straighten)', 'Catching / clicking only', 'Unknown'] },
      { id: 'jt_giving_way', label: 'Giving way / instability', type: 'select', options: ['None', 'On turning / pivoting', 'Shoulder slips out (subluxation)', 'Has dislocated before', 'Unknown'] },
      { id: 'jt_dislocations', label: 'Number of previous dislocations of this joint', type: 'select', options: ['None', 'One', '2–5', 'More than 5', 'Unknown'] },
      { id: 'jt_night_pain', label: 'Night pain (lying on it / waking at night)', type: 'select', options: YNU },
      { id: 'jt_stiff', label: 'Stiffness pattern', type: 'select', options: ['None', 'Global loss of movement, both active and passive (frozen)', 'Morning stiffness under 30 min', 'Morning stiffness over 30 min', 'Unknown'] },
      { id: 'jt_septic_risk', label: 'Septic arthritis risk factors', type: 'multiselect',
        options: ['None', 'Joint replacement in this joint', 'Recent joint injection or surgery', 'Diabetes / immunosuppression / HIV', 'Sickle cell disease', 'Skin wound or infection over the joint', 'Recent urethritis / sexually transmitted infection', 'Injecting drug use'],
        redFlags: ['Joint replacement in this joint', 'Recent joint injection or surgery'] },
      { id: 'jt_crystal', label: 'Previous gout or pseudogout attacks', type: 'select', options: YNU },
      { id: 'jt_prosthesis', label: 'Joint replacement in this joint', type: 'select', options: ['No', 'Yes — under 3 months ago', 'Yes — 3 months to 2 years ago', 'Yes — over 2 years ago', 'Unknown'] },
      { id: 'jt_walking', label: 'Walking distance', type: 'select', options: ['Unlimited', 'Over 1 km', '100 m to 1 km', 'Around the house only', 'Unable to walk', 'Not applicable'] },
      { id: 'jt_activity', label: 'Activity / sport level', type: 'select', options: ['Pivoting / contact sport (football)', 'Running / non-pivoting sport', 'Heavy manual work', 'Daily activities only', 'Sedentary'] },
      { id: 'jt_steroid_alcohol', label: 'Long-term steroids, heavy alcohol, sickle cell or HIV (avascular necrosis risk)', type: 'select', options: YNU },
    ],
  },

  child_msk: {
    id: 'child_msk',
    title: 'Child with a limp or limb problem',
    questions: [
      { id: 'cm_presentation', label: 'Presentation', type: 'select',
        options: ['Refuses to bear weight', 'Limping', 'Not using an arm (pseudoparalysis)', 'Deformity noticed', 'Pain at night', 'Walks normally'] },
      { id: 'cm_limp_duration', label: 'Limp duration', type: 'select', options: ['Under 48 hours', '2–7 days', '1–6 weeks', 'Over 6 weeks', 'Not applicable'] },
      { id: 'cm_fever', label: 'Fever: highest temperature', type: 'select', options: ['No fever', '37.5–38.4 °C', '38.5 °C or more', 'Felt hot, not measured'] },
      { id: 'cm_recent_illness', label: 'Recent illness', type: 'select', options: ['None', 'Cold / sore throat / viral illness in the last 2 weeks', 'Diarrhoea', 'Skin infection / boil', 'Unknown'] },
      { id: 'cm_kocher_labs', label: 'Inflammatory markers (if done)', type: 'multiselect',
        options: ['ESR over 40 mm/h', 'WBC over 12 × 10⁹/L', 'CRP over 20 mg/L', 'All normal', 'Not done'],
        hint: 'Kocher criteria: non-weight-bearing, fever ≥ 38.5 °C, ESR > 40, WBC > 12 (Caird: CRP > 20 mg/L).' },
      { id: 'cm_pain_site', label: 'Where the child points to the pain', type: 'select', options: ['Hip / groin', 'Thigh or knee (may be referred from the hip)', 'Leg / shin', 'Ankle / foot', 'Back', 'Arm', 'Cannot localise'] },
      { id: 'cm_trauma', label: 'Injury', type: 'select', options: ['None', 'Witnessed minor injury', 'Witnessed significant injury', 'Unwitnessed / unexplained'] },
      { id: 'cm_nai', label: 'Safeguarding concern: story inconsistent or changing, delay in presenting, injuries of different ages, a fracture in a child not yet walking', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cm_ddh_risk', label: 'DDH risk factors', type: 'multiselect', options: ['None', 'Breech presentation', 'First-born girl', 'Family history of hip problems in infancy', 'Oligohydramnios / tight swaddling', 'Clubfoot or other packaging deformity'] },
      { id: 'cm_walking_age', label: 'Age at walking', type: 'select', options: ['Not yet walking', 'Under 18 months', 'After 18 months (late)', 'Unknown'] },
      { id: 'cm_deformity', label: 'Deformity', type: 'select',
        options: ['None', 'Bow legs (genu varum)', 'Knock knees (genu valgum)', 'Windswept knees', 'In-toeing', 'Flat feet', 'Clubfoot', 'Curved spine', 'Leg-length difference'] },
      { id: 'cm_deformity_course', label: 'Deformity course', type: 'select',
        options: ['Improving with age', 'Static', 'Worsening after age 2', 'One-sided or asymmetric', 'Not applicable'], redFlags: ['Worsening after age 2', 'One-sided or asymmetric'] },
      { id: 'cm_rickets_risk', label: 'Rickets risk: low calcium diet (cereal / pap), little sunlight, prolonged breastfeeding without vitamin D, wrist swelling, delayed teeth', type: 'select', options: YNU },
      { id: 'cm_early_walker_obese', label: 'Early walker and above-average weight (Blount)', type: 'select', options: YNU },
      { id: 'cm_endocrine', label: 'Obesity, hypothyroidism or other endocrine problem (slipped upper femoral epiphysis risk)', type: 'select', options: YNU },
      { id: 'cm_sickle', label: 'Sickle cell disease', type: 'select', options: ['No', 'Yes — HbSS / HbSC', 'Trait (AS)', 'Unknown'] },
    ],
  },

  cast_fixator: {
    id: 'cast_fixator',
    title: 'Cast, splint, traction or external fixator',
    // Cast care (BOA / Royal College of Nursing casting standards); pin sites (Checketts–Otterburn classification, 2000).
    questions: [
      { id: 'cf_device', label: 'Device', type: 'select', options: ['Plaster / fibreglass cast', 'Backslab / splint', 'Brace / boot', 'External fixator (monolateral)', 'Ring (Ilizarov-type) fixator', 'Skeletal traction pin', 'K-wires through the skin', 'Traditional splint'] },
      { id: 'cf_days', label: 'Days since it was applied', type: 'number', unit: 'days' },
      { id: 'cf_problem', label: 'Problem', type: 'multiselect',
        options: ['Pain under the cast, worse than before', 'Fingers / toes swollen, pale, blue or numb', 'Cannot move the fingers / toes', 'Smell or discharge through the cast', 'Cast loose, soft or broken', 'Skin sore at the edge of the cast', 'Redness or pus around pins / wires', 'Pin or wire loose', 'Fever', 'Itch only'],
        redFlags: ['Pain under the cast, worse than before', 'Fingers / toes swollen, pale, blue or numb', 'Cannot move the fingers / toes', 'Smell or discharge through the cast'] },
      { id: 'cf_pin_grade', label: 'Worst pin site (Checketts–Otterburn)', type: 'select',
        options: ['Clean', 'Grade 1–3: minor (redness, discharge) — oral antibiotics and pin care', 'Grade 4–6: major (loose pin, bone involvement) — remove / re-site, consider frame removal', 'Not applicable'],
        redFlags: ['Grade 4–6: major (loose pin, bone involvement) — remove / re-site, consider frame removal'] },
    ],
  },

  bone_health: {
    id: 'bone_health',
    title: 'Bone health and falls (FRAX)',
    questions: [
      { id: 'bone_prev_fracture', label: 'Previous fracture after a fall from standing height in adult life', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'bone_parent_hip', label: 'Parent had a hip fracture', type: 'select', options: YNU },
      { id: 'bone_glucocorticoids', label: 'Oral steroids for 3 months or more (prednisolone 5 mg a day or more), now or in the past', type: 'select', options: YNU },
      { id: 'bone_secondary', label: 'Causes of secondary osteoporosis', type: 'multiselect',
        options: ['None', 'Rheumatoid arthritis', 'Type 1 diabetes', 'Untreated hyperthyroidism', 'Early menopause (before 45) / hypogonadism', 'Chronic liver disease', 'Malabsorption', 'Chronic kidney disease', 'HIV on long-term treatment', 'Long-term anticonvulsants / heparin / aromatase inhibitors'] },
      { id: 'bone_alcohol', label: 'Alcohol 3 or more units a day', type: 'select', options: YNU },
      { id: 'bone_falls', label: 'Falls in the last 12 months', type: 'select', options: ['None', 'One', 'Two or more', 'Unknown'], redFlags: ['Two or more'] },
      { id: 'bone_fall_cause', label: 'Cause of the fall', type: 'select', options: ['Trip / slip', 'Dizziness / blackout (syncope)', 'Legs gave way', 'Poor vision', 'Not known', 'Not applicable'], redFlags: ['Dizziness / blackout (syncope)'] },
      { id: 'bone_frax_major', label: 'FRAX 10-year major osteoporotic fracture probability', type: 'number', unit: '%' },
      { id: 'bone_frax_hip', label: 'FRAX 10-year hip fracture probability', type: 'number', unit: '%' },
      { id: 'bone_dexa_t', label: 'DXA T-score (lowest of spine / hip), if done', type: 'number', unit: '' },
      { id: 'bone_treatment', label: 'Bone protection already taken', type: 'select', options: ['None', 'Calcium / vitamin D only', 'Bisphosphonate', 'Denosumab / other', 'Unknown'] },
    ],
  },
};
