/**
 * Question modules for the history of each presenting complaint.
 *
 * Every complaint gets GENERAL (onset, course, severity, timing, triggers,
 * previous episodes and treatment). Complaint-specific modules add the
 * questions that discriminate between its causes. Answers are dropdowns built
 * from standard history-taking teaching (SOCRATES for pain, the classic lump /
 * ulcer descriptions, burn and injury mechanisms), each with "Other" and
 * "Unknown" so nothing is forced.
 */
import type { QuestionModule } from './types';
import { DEPTH_STAGES } from './woundSites';
import { CONDITION_MODULES } from '../clerkingPlan/conditions';
import { ORTHO_MODULES } from './modulesOrtho';
import { GENSURG_MODULES } from './modulesGenSurg';
import { MEDICINE_MODULES } from './modulesMedicine';
// Specialty audit batch 4b: paediatrics, O&G, dermatology, psychiatry, ENT, ophthalmology, urology, oncology.
import { SPECIALTY_MODULES } from './modulesSpecialties';

const YNU = ['Yes', 'No', 'Unknown'];
const SITES_BODY = [
  'Head / scalp', 'Face', 'Eye / periorbital', 'Ear', 'Nose', 'Lip / mouth', 'Neck', 'Chest wall', 'Breast',
  'Axilla', 'Upper back', 'Lower back / sacrum', 'Abdomen (anterior)', 'Flank', 'Groin / inguinal', 'Perineum / genitalia',
  'Buttock', 'Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Wrist', 'Hand (palm)', 'Hand (dorsum)', 'Finger(s) / thumb',
  'Hip', 'Thigh', 'Knee', 'Leg (shin / calf)', 'Ankle', 'Foot (dorsum)', 'Foot (sole / heel)', 'Toe(s)', 'Generalised', 'Multiple sites', 'Other',
];
const SIDE = ['Left', 'Right', 'Bilateral', 'Midline', 'Not applicable'];

const BASE_MODULES: Record<string, QuestionModule> = {
  general: {
    id: 'general',
    title: 'Symptom analysis',
    questions: [
      { id: 'onset', label: 'Onset', type: 'select', options: ['Sudden (seconds–minutes)', 'Acute (hours)', 'Subacute (days)', 'Gradual / insidious (weeks–months)', 'Since birth', 'Unknown'] },
      { id: 'course', label: 'Course since onset', type: 'select', options: ['Progressively worsening', 'Rapidly worsening', 'Static / unchanged', 'Improving', 'Intermittent / episodic', 'Recurrent after treatment', 'Fluctuating', 'Unknown'] },
      { id: 'severity', label: 'Severity', type: 'select', options: ['Mild — no effect on activity', 'Moderate — limits some activities', 'Severe — limits most activities', 'Very severe — incapacitating', 'Unknown'] },
      { id: 'timing', label: 'Timing / pattern', type: 'select', options: ['Constant', 'Intermittent', 'Worse in the morning', 'Worse at night', 'Worse after meals', 'Related to activity', 'Related to menses', 'No pattern', 'Unknown'] },
      { id: 'precipitant', label: 'Precipitating event', type: 'select', options: ['None identified', 'Trauma / injury', 'Burn', 'Insect / animal bite', 'Surgery / procedure', 'Injection', 'Infection', 'Medication', 'Traditional / herbal treatment', 'Pressure / immobility', 'Pregnancy / childbirth', 'Unknown', 'Other'] },
      { id: 'aggravating', label: 'Aggravating factors', type: 'multiselect', options: ['Movement', 'Weight bearing', 'Pressure / touch', 'Dependency (hanging down)', 'Elevation', 'Cold', 'Heat', 'Eating', 'Coughing / straining', 'Lying flat', 'Exertion', 'Stress', 'None', 'Other'] },
      { id: 'relieving', label: 'Relieving factors', type: 'multiselect', options: ['Rest', 'Elevation', 'Dependency', 'Analgesics', 'Antibiotics', 'Dressing', 'Warmth', 'Cold', 'Sitting forward', 'Nothing relieves it', 'None', 'Other'] },
      { id: 'previous_episodes', label: 'Previous similar episodes', type: 'select', options: ['First episode', 'Once before', 'Several times before', 'Recurrent / chronic', 'Unknown'] },
      { id: 'treatment_so_far', label: 'Treatment received so far', type: 'multiselect', options: ['None', 'Self-medication', 'Over-the-counter analgesics', 'Antibiotics (oral)', 'Antibiotics (injection)', 'Herbal / traditional medicine', 'Traditional bone setter', 'Wound dressing at a clinic', 'Topical / native application', 'Surgery elsewhere', 'Admitted elsewhere', 'Unknown', 'Other'] },
      { id: 'response_to_treatment', label: 'Response to that treatment', type: 'select', options: ['Resolved', 'Improved', 'No change', 'Worsened', 'Not applicable', 'Unknown'], showIf: { q: 'treatment_so_far', notIn: ['None', 'Unknown'] } },
      { id: 'function', label: 'Effect on daily function', type: 'select', options: ['None', 'Mild limitation', 'Unable to work / school', 'Needs help with self-care', 'Bed-bound', 'Unknown'] },
      { id: 'concerns', label: "Patient's main concern / expectation", type: 'select', options: ['Pain relief', 'Healing', 'Appearance', 'Function', 'Fear of cancer', 'Fear of amputation', 'Cost of treatment', 'Return to work', 'Other', 'Not discussed'] },
    ],
  },

  pain: {
    id: 'pain',
    title: 'Pain (SOCRATES)',
    questions: [
      { id: 'pain_site', label: 'Site', type: 'select', options: SITES_BODY },
      { id: 'pain_character', label: 'Character', type: 'select', options: ['Sharp / stabbing', 'Dull / aching', 'Burning', 'Throbbing / pulsating', 'Colicky (comes in waves)', 'Tight / pressing / crushing', 'Shooting / electric (neuropathic)', 'Tearing', 'Gnawing', 'Unknown'] },
      { id: 'pain_radiation', label: 'Radiation', type: 'select', options: ['None', 'To the back', 'To the shoulder', 'To the arm', 'To the jaw / neck', 'To the groin', 'Down the leg', 'Along a nerve distribution', 'Unknown'] },
      { id: 'pain_score', label: 'Pain score (0–10)', type: 'select', options: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] },
      // Follow-ups (smart clerking): severe pain → what has been taken and whether it worked.
      { id: 'pain_analgesia', label: 'Pain relief already taken for this pain', type: 'multiselect', showIf: { q: 'pain_score', gte: 7 },
        options: ['None', 'Paracetamol', 'NSAID (diclofenac, ibuprofen)', 'Tramadol / codeine', 'Pentazocine', 'Morphine / pethidine', 'Herbal / traditional', 'Unknown'] },
      { id: 'pain_analgesia_effect', label: 'Effect of that pain relief', type: 'select', options: ['Good relief', 'Partial relief', 'No relief', 'Unknown'],
        showIf: { q: 'pain_analgesia', notIn: ['None', 'Unknown'] }, redFlags: ['No relief'] },
      { id: 'pain_out_of_proportion', label: 'Pain out of proportion to visible findings', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'pain_night', label: 'Night pain / rest pain', type: 'select', options: YNU },
      { id: 'pain_claudication', label: 'Pain on walking relieved by rest (claudication)', type: 'select', options: YNU },
    ],
  },

  wound_ulcer: {
    id: 'wound_ulcer',
    title: 'Wound / ulcer',
    questions: [
      // Several wounds (owner request 19 Dec 2026): every site, then each wound's side, stage and clinical phase.
      { id: 'wound_site', label: 'Site(s)', type: 'multiselect', options: SITES_BODY, hint: 'Choose every site with a wound.' },
      { id: 'wound_sites_detail', label: 'Each wound: side, stage and clinical phase', type: 'wound_rows', options: DEPTH_STAGES, showIf: { q: 'wound_site' } },
      // The side now goes with each wound above; asked here only on clerkings that already answered it.
      { id: 'wound_side', label: 'Side', type: 'select', options: SIDE, showIf: { q: 'wound_side' } },
      { id: 'wound_start', label: 'How it started', type: 'select', options: ['After trauma / injury', 'After a burn', 'Spontaneously as a blister', 'Spontaneously as a lump that broke down', 'As a pimple / boil', 'After an insect / snake bite', 'After an injection', 'Over a pressure area (bed sore)', 'After surgery (wound breakdown)', 'On a scar / old burn scar', 'Unknown', 'Other'] },
      { id: 'wound_size_change', label: 'Change in size', type: 'select', options: ['Increasing', 'Rapidly increasing', 'Static', 'Decreasing / healing', 'Healed and broke down again', 'Unknown'] },
      { id: 'wound_discharge', label: 'Discharge', type: 'select', options: ['None', 'Serous (clear)', 'Seropurulent', 'Purulent (pus)', 'Bloody', 'Foul-smelling', 'Greenish (Pseudomonas-like)', 'Unknown'] },
      { id: 'wound_discharge_amount', label: 'Amount of discharge', type: 'select', options: ['Scant', 'Moderate (daily change)', 'Heavy (soaks the dressing more than once a day)', 'Unknown'],
        showIf: { q: 'wound_discharge', notIn: ['None', 'Unknown'] } },
      { id: 'wound_odour', label: 'Offensive odour', type: 'select', options: YNU },
      { id: 'wound_bleeding', label: 'Contact bleeding', type: 'select', options: ['None', 'On dressing change', 'Spontaneous', 'Profuse', 'Unknown'], redFlags: ['Spontaneous', 'Profuse'] },
      { id: 'wound_pain', label: 'Pain at the wound', type: 'select', options: ['Painless', 'Mild', 'Moderate', 'Severe', 'Pain out of proportion', 'Unknown'], redFlags: ['Pain out of proportion'] },
      { id: 'wound_numbness', label: 'Numbness around the area', type: 'select', options: YNU },
      { id: 'wound_on_scar', label: 'Arising in a long-standing scar or chronic wound (>10 years)', type: 'select', options: YNU, redFlags: ['Yes'],
        hint: "If yes: biopsy the edge to exclude Marjolin's ulcer (squamous cell carcinoma)." },
      { id: 'wound_heaped_edge', label: 'Edge described as raised / rolled / everted', type: 'select', options: YNU, redFlags: ['Yes'],
        hint: 'If yes: biopsy to exclude squamous cell carcinoma / Marjolin\'s ulcer.' },
      { id: 'wound_previous_biopsy', label: 'Previous biopsy', type: 'select', options: ['No', 'Yes — benign', 'Yes — malignant', 'Yes — result unknown', 'Unknown'] },
      { id: 'wound_biopsy_detail', label: 'Biopsy: when, where and the histology as written', type: 'text',
        showIf: { q: 'wound_previous_biopsy', in: ['Yes — benign', 'Yes — malignant', 'Yes — result unknown'] } },
      { id: 'wound_marjolin_biopsy', label: "Biopsy to exclude Marjolin's ulcer / squamous cell carcinoma", type: 'select',
        options: ['To be done (edge and base, several sites)', 'Already done — benign', 'Already done — malignant', 'Declined', 'Not indicated after examination'],
        redFlags: ['Already done — malignant', 'Declined'],
        showIf: { anyOf: [{ q: 'wound_on_scar', in: ['Yes'] }, { q: 'wound_heaped_edge', in: ['Yes'] }, { q: 'wound_size_change', in: ['Rapidly increasing'] }] },
        hint: 'Red flag: an ulcer in an old scar, or with a rolled / everted edge, is cancer until a biopsy shows otherwise.' },
      { id: 'wound_dressing', label: 'Current dressing / care', type: 'select', options: ['None', 'Daily dressing at home', 'Dressing at a clinic', 'Herbal / native application', 'Honey', 'Saline and gauze', 'Antiseptic (povidone, chlorhexidine)', 'Negative-pressure dressing', 'Unknown', 'Other'] },
      { id: 'wound_contact_sickle', label: 'Sickle cell disease', type: 'select', options: YNU },
      // Sickle cell follow-ups (patient-level: asked once, shared by every complaint).
      { id: 'wound_sickle_crises', label: 'Sickle cell: painful crises needing hospital in the last year', type: 'select', options: ['None', '1–2', '3 or more', 'Unknown'], scope: 'patient',
        showIf: { q: 'wound_contact_sickle', in: ['Yes'] } },
      { id: 'wound_sickle_hydroxyurea', label: 'Sickle cell: on hydroxyurea', type: 'select', options: YNU, scope: 'patient', showIf: { q: 'wound_contact_sickle', in: ['Yes'] } },
      { id: 'wound_sickle_transfusion', label: 'Sickle cell: blood transfusions', type: 'select', options: ['Never', 'Occasional (crisis / surgery)', 'Regular transfusion programme', 'Unknown'], scope: 'patient',
        showIf: { q: 'wound_contact_sickle', in: ['Yes'] } },
      { id: 'wound_sickle_ulcers_before', label: 'Sickle cell: leg ulcers before', type: 'select', options: ['No', 'Yes — healed', 'Yes — recurrent at the same site', 'Unknown'], scope: 'patient',
        showIf: { q: 'wound_contact_sickle', in: ['Yes'] } },
    ],
  },

  swelling_lump: {
    id: 'swelling_lump',
    title: 'Swelling / lump',
    questions: [
      { id: 'lump_site', label: 'Site', type: 'select', options: SITES_BODY },
      { id: 'lump_side', label: 'Side', type: 'select', options: SIDE },
      { id: 'lump_noticed', label: 'How it was noticed', type: 'select', options: ['By the patient (seen / felt)', 'By a relative', 'Incidentally by a health worker', 'After an injury', 'Present since birth', 'Unknown'] },
      { id: 'lump_growth', label: 'Rate of growth', type: 'select', options: ['Slow (months–years)', 'Rapid (weeks)', 'Very rapid (days)', 'Static', 'Fluctuates in size', 'Reducing', 'Unknown'], redFlags: ['Rapid (weeks)', 'Very rapid (days)'] },
      { id: 'lump_painful', label: 'Painful', type: 'select', options: ['Painless', 'Painful', 'Tender only when touched', 'Became painful recently', 'Unknown'] },
      { id: 'lump_other_lumps', label: 'Other lumps elsewhere', type: 'select', options: YNU },
      { id: 'lump_discharge', label: 'Discharge from the lump', type: 'select', options: ['None', 'Pus', 'Blood', 'Cheesy material', 'Clear fluid', 'Unknown'] },
      { id: 'lump_reducible', label: 'Disappears on lying down / pressure (reducible)', type: 'select', options: YNU },
      { id: 'lump_cough_impulse', label: 'Gets bigger on coughing / straining', type: 'select', options: YNU },
      { id: 'lump_skin_change', label: 'Skin change over it', type: 'select', options: ['None', 'Redness', 'Darkening', 'Ulceration', 'Tethering / dimpling', 'Peau d’orange', 'Dilated veins', 'Unknown'], redFlags: ['Ulceration', 'Tethering / dimpling', 'Peau d’orange'] },
      { id: 'lump_constitutional', label: 'Weight loss, night sweats or fever', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'lump_constitutional_which', label: 'Which of these', type: 'multiselect', options: ['Weight loss', 'Night sweats', 'Fever', 'Loss of appetite', 'Itching', 'Cough'],
        showIf: { q: 'lump_constitutional', in: ['Yes'] } },
      { id: 'lump_discharge_detail', label: 'Discharge: how often and since when', type: 'text', showIf: { q: 'lump_discharge', notIn: ['None', 'Unknown'] } },
    ],
  },

  burn: {
    id: 'burn',
    title: 'Burn injury',
    questions: [
      { id: 'burn_mechanism', label: 'Mechanism', type: 'select', options: ['Flame', 'Scald (hot liquid)', 'Contact (hot object)', 'Electrical — low voltage', 'Electrical — high voltage', 'Lightning', 'Chemical — acid', 'Chemical — alkali', 'Petrol / kerosene explosion', 'Gas explosion', 'Friction', 'Radiation', 'Cold injury (frostbite)', 'Unknown', 'Other'] },
      { id: 'burn_time', label: 'Time since injury', type: 'select', options: ['< 1 hour', '1–8 hours', '8–24 hours', '1–3 days', '4–7 days', '> 1 week', 'Unknown'] },
      { id: 'burn_enclosed', label: 'Injured in an enclosed space / smoke exposure', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'burn_inhalation', label: 'Hoarse voice, stridor, sooty sputum, singed nasal hair', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'burn_loc', label: 'Loss of consciousness', type: 'select', options: YNU, redFlags: ['Yes'] },
      // Options added in the specialty audit (batch 3): harmful applications seen in Nigeria and late cooling (ISBI 2016: cool running water for 20 min, useful up to 3 h).
      { id: 'burn_first_aid', label: 'First aid given', type: 'multiselect', options: ['Cool running water 20 min', 'Cold water < 20 min', 'Cooled only after 3 hours', 'Ice', 'Raw egg / palm oil / native application', 'Toothpaste', 'Kerosene / petrol', 'Herbs / leaves', 'Cow dung / soil', 'Covered with cling film / clean cloth', 'None', 'Unknown'] },
      { id: 'burn_fluids_given', label: 'IV fluids already given', type: 'select', options: ['None', 'Yes — volume known', 'Yes — volume unknown', 'Unknown'] },
      { id: 'burn_associated_trauma', label: 'Associated injuries (fall, blast, fracture)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'burn_nai_concern', label: 'Story inconsistent with injury / concern for non-accidental injury', type: 'select', options: ['No', 'Yes', 'Not applicable (adult)'], redFlags: ['Yes'] },
      { id: 'burn_tetanus', label: 'Tetanus immunisation up to date', type: 'select', options: YNU },
      // Consultant burns history (specialty audit batch 3; ISBI 2016 / 2018, ABA, ATLS 10th).
      { id: 'burn_agent', label: 'Agent / setting', type: 'select',
        options: ['Kerosene / adulterated fuel (lamp, stove)', 'Gas cylinder explosion / leak', 'Petrol (fuel scooping, tanker, generator)', 'Hot water / tea / pap (scald)', 'Hot oil', 'Open fire / bush burning',
          'House fire', 'Electrical cable / transformer', 'Acid / alkali', 'Hot surface (exhaust pipe, iron)', 'Fall into a fire during a seizure', 'Other', 'Unknown'] },
      { id: 'burn_co_symptoms', label: 'Headache, confusion, vomiting or collapse after smoke (carbon monoxide)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'burn_delay', label: 'Delay before reaching care', type: 'select', options: ['Under 6 hours', '6–24 hours', '1–3 days', 'Over 3 days', 'Unknown'] },
      { id: 'burn_prior_care', label: 'Treated before arrival', type: 'multiselect', options: ['None', 'Pharmacy / chemist', 'Clinic / hospital — dressings', 'Clinic / hospital — IV fluids', 'Traditional healer', 'Unknown'] },
      { id: 'burn_electrical', label: 'Electrical injury features', type: 'multiselect',
        options: ['Not electrical', 'Loss of consciousness', 'Palpitations / chest pain', 'Entry and exit wounds', 'Thrown or fell from a height', 'Dark (cola) urine'],
        redFlags: ['Loss of consciousness', 'Palpitations / chest pain', 'Dark (cola) urine'] },
      { id: 'burn_chemical_agent', label: 'Chemical agent (name / container)', type: 'text' },
      { id: 'burn_child_illness', label: 'Child: fever, rash, vomiting / diarrhoea or irritability days after a (small) burn', type: 'select', options: ['Not applicable', 'No', 'Yes'], redFlags: ['Yes'],
        hint: 'Toxic shock syndrome: often a small scald, 2–4 days after the burn, in a child under 5.' },
    ],
  },

  injury: {
    id: 'injury',
    title: 'Injury / trauma',
    questions: [
      { id: 'injury_mechanism', label: 'Mechanism', type: 'select', options: ['Road traffic — motorcycle', 'Road traffic — car occupant', 'Road traffic — pedestrian', 'Fall from height', 'Fall on outstretched hand', 'Assault — blunt', 'Assault — machete / sharp', 'Gunshot', 'Glass cut', 'Knife / kitchen injury', 'Machine / industrial', 'Crush', 'Human bite', 'Dog bite', 'Snake bite', 'Sports', 'Blast',
        'Punch — tooth wound over a knuckle (fight bite)', 'High-pressure injection (paint / grease / hydraulic)', 'Fingertip jammed / struck end-on (closed)', 'Ring / rope avulsion',
        // Orthopaedic trauma (specialty audit batch 2): low-energy falls, tree falls, building collapse, diving.
        'Fall from standing height (low energy)', 'Fall from a tree (palm-wine tapping, fruit picking)', 'Building collapse', 'Diving into shallow water', 'Unknown', 'Other'] },
      { id: 'injury_time', label: 'Time since injury', type: 'select', options: ['< 6 hours', '6–24 hours', '1–3 days', '4–7 days', '1–4 weeks', '> 1 month', 'Unknown'] },
      { id: 'injury_contamination', label: 'Wound contamination', type: 'select', options: ['Clean', 'Soil / farm', 'Road / gravel', 'Water / sewage', 'Bite (saliva)', 'Foreign body suspected', 'Unknown'] },
      { id: 'injury_bleeding', label: 'Bleeding', type: 'select', options: ['None', 'Stopped', 'Ongoing — controlled', 'Pulsatile / uncontrolled', 'Unknown'], redFlags: ['Pulsatile / uncontrolled'] },
      { id: 'injury_numbness', label: 'Numbness / tingling beyond the injury', type: 'select', options: YNU },
      { id: 'injury_numb_where', label: 'Where the numbness is', type: 'text', showIf: { q: 'injury_numbness', in: ['Yes'] }, hint: 'Name the digits / the side of each digit: a cut digital nerve numbs one side of the finger.' },
      { id: 'injury_weakness', label: 'Cannot move fingers / toes / joint normally', type: 'select', options: YNU },
      { id: 'injury_deformity', label: 'Deformity or abnormal movement of a bone', type: 'select', options: YNU },
      { id: 'injury_head', label: 'Head injury, loss of consciousness, vomiting', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'injury_dominant', label: 'Dominant hand', type: 'select', options: ['Right', 'Left', 'Ambidextrous', 'Not applicable'] },
      { id: 'injury_occupation_hand', label: 'Hand use for work (artisan, musician, surgeon, typist…)', type: 'select', options: YNU },
      { id: 'injury_tetanus', label: 'Tetanus immunisation up to date', type: 'select', options: YNU },
    ],
  },

  skin_lesion: {
    id: 'skin_lesion',
    title: 'Skin lesion / mole',
    questions: [
      { id: 'lesion_site', label: 'Site', type: 'select', options: SITES_BODY },
      { id: 'lesion_change', label: 'Change noticed', type: 'multiselect', options: ['Increasing size', 'Change in colour', 'Irregular border', 'Itching', 'Bleeding', 'Ulceration', 'Crusting', 'New satellite lesions', 'No change', 'Unknown'], redFlags: ['Bleeding', 'Ulceration', 'Change in colour', 'New satellite lesions'] },
      { id: 'lesion_colour', label: 'Colour', type: 'select', options: ['Skin coloured', 'Pink / red', 'Brown', 'Black', 'Multiple colours', 'Pearly', 'Yellow', 'Blue', 'Unknown'] },
      { id: 'lesion_sun', label: 'Sun exposure / outdoor work', type: 'select', options: ['Minimal', 'Moderate', 'High', 'Unknown'] },
      { id: 'lesion_albinism', label: 'Albinism', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'lesion_family', label: 'Family history of skin cancer', type: 'select', options: YNU },
      { id: 'lesion_acral', label: 'On the sole, palm or under a nail', type: 'select', options: YNU, redFlags: ['Yes'] },
      // Consultant additions (NICE NG12 weighted checklist; BAD BCC 2021 / cSCC 2020 risk factors).
      { id: 'lesion_duration', label: 'How long present', type: 'select', options: ['Under 3 months', '3–12 months', '1–5 years', 'Over 5 years', 'Since birth', 'Unknown'] },
      { id: 'lesion_new_adult', label: 'New lesion appearing in adulthood (not a long-standing mole)', type: 'select', options: YNU },
      { id: 'lesion_nail_streak', label: 'Dark streak in a nail, widening or with pigment spreading onto the nail fold', type: 'select', options: ['No', 'Yes — streak only', 'Yes — widening, or pigment on the nail fold (Hutchinson sign)', 'Unknown'], redFlags: ['Yes — widening, or pigment on the nail fold (Hutchinson sign)'] },
      { id: 'lesion_immunosuppressed', label: 'Immunosuppression (HIV, transplant, long-term steroids / methotrexate)', type: 'select', options: ['No', 'HIV', 'Organ transplant', 'Immunosuppressive drugs', 'Unknown'] },
      { id: 'lesion_previous_skin_cancer', label: 'Previous skin cancer', type: 'select', options: ['No', 'Melanoma', 'BCC', 'SCC', 'Other / type unknown', 'Unknown'] },
      { id: 'lesion_previous_treatment', label: 'Previous treatment of this lesion', type: 'select', options: ['None', 'Excised — histology known', 'Excised — no histology', 'Shaved / cauterised / burnt off', 'Caustic / herbal application', 'Cryotherapy', 'Recurred after treatment', 'Unknown'], redFlags: ['Recurred after treatment'] },
      { id: 'lesion_histology', label: 'Histology of the excised lesion (as written)', type: 'text', showIf: { q: 'lesion_previous_treatment', in: ['Excised — histology known'] } },
    ],
  },

  hand: {
    id: 'hand',
    title: 'Hand history',
    questions: [
      { id: 'hand_dominance', label: 'Dominant hand', type: 'select', options: ['Right', 'Left', 'Ambidextrous', 'Not yet established (young child)'] },
      { id: 'hand_demands', label: 'Hand demands of work / daily life', type: 'select', options: ['Heavy manual / labourer', 'Artisan (mechanic, tailor, hairdresser, carpenter)', 'Fine skills (musician, surgeon, typist, artist)', 'Office / light work', 'Farmer', 'Student / child', 'Not working', 'Other'] },
      { id: 'hand_previous', label: 'Previous injury or surgery to this hand', type: 'select', options: ['None', 'Injury', 'Surgery', 'Both', 'Unknown'] },
      { id: 'hand_numb_distribution', label: 'Numbness / tingling distribution', type: 'select', options: ['None', 'Thumb, index, middle and half of ring (median)', 'Little and half of ring finger (ulnar)', 'Back of the thumb / first web (superficial radial)', 'Whole hand / glove', 'Follows a neck root (dermatomal)', 'Unknown'] },
      { id: 'hand_night', label: 'Woken at night by tingling, shakes the hand for relief', type: 'select', options: YNU },
      { id: 'hand_clumsy', label: 'Dropping things, weak pinch or grip, difficulty with buttons', type: 'select', options: YNU },
      { id: 'hand_triggering', label: 'A finger or thumb clicks, catches or locks', type: 'select', options: YNU },
      { id: 'hand_radial_wrist', label: 'Pain at the thumb side of the wrist on gripping or lifting (e.g. a baby)', type: 'select', options: YNU },
      { id: 'hand_thumb_base', label: 'Pain at the base of the thumb on pinching, opening jars or turning keys', type: 'select', options: YNU },
      { id: 'hand_elbow', label: 'Elbow / forearm symptoms', type: 'select', options: ['None', 'Tingling worse with the elbow bent (phone, sleep)', 'Aching outer forearm, worse with wrist / finger extension', 'Pain at the outer elbow on gripping', 'Unknown'] },
      { id: 'hand_penetrating', label: 'Recent puncture, thorn, splinter, bite or cut to the affected finger / hand', type: 'select', options: YNU },
      { id: 'hand_cold_colour', label: 'Fingers turn white or blue in the cold (Raynaud)', type: 'select', options: YNU },
      { id: 'hand_neck', label: 'Neck pain radiating down the arm', type: 'select', options: YNU },
    ],
  },

  aesthetic: {
    id: 'aesthetic',
    title: 'Aesthetic / body-contouring consultation',
    // Patient selection: ASPS / BAAPS consultation standards; BDD screen (Dey JK et al. JAMA Facial Plast Surg 2015;17:137-143, BDDQ-AS).
    questions: [
      { id: 'aes_area', label: 'Area of concern', type: 'multiselect', options: ['Face / eyelids', 'Nose', 'Ears', 'Breasts', 'Abdomen', 'Flanks / back', 'Arms', 'Thighs', 'Buttocks', 'Genital area', 'Skin / scars / pigmentation', 'Other'] },
      { id: 'aes_goal', label: "Patient's goal in their own terms is specific and achievable", type: 'select', options: ['Yes — specific, realistic', 'Vague / unrealistic expectations', 'Unsure'], redFlags: ['Vague / unrealistic expectations'] },
      { id: 'aes_preoccupation', label: 'Preoccupied with the feature (hours a day), avoids social situations, or distress out of proportion to what is seen', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'aes_previous', label: 'Previous cosmetic procedures', type: 'multiselect', options: ['None', 'Liposuction / BBL', 'Abdominoplasty', 'Breast surgery', 'Fillers (hyaluronic acid)', 'Injected industrial silicone / unknown substance', 'Botulinum toxin', 'Abroad / non-registered practitioner', 'Unknown'], redFlags: ['Injected industrial silicone / unknown substance'] },
      { id: 'aes_weight_stable', label: 'Weight stable for at least 6 months', type: 'select', options: ['Yes', 'No — still losing', 'No — gaining', 'After bariatric surgery / massive weight loss', 'Unknown'] },
      { id: 'aes_skin_lightening', label: 'Skin-lightening (bleaching) creams used', type: 'select', options: ['Never', 'In the past', 'Currently', 'Unknown'] },
      { id: 'aes_pregnancy_plans', label: 'Plans for future pregnancy', type: 'select', options: ['Yes', 'No', 'Undecided', 'Not applicable'] },
      { id: 'aes_vte', label: 'Previous clot, on oestrogen pill / HRT, or long flight planned around surgery', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },

  breast_aesthetic: {
    id: 'breast_aesthetic',
    title: 'Breast reconstruction / aesthetic breast history',
    questions: [
      { id: 'bra_concern', label: 'Main concern', type: 'select', options: ['Asymmetry', 'Small / underdeveloped breasts', 'Tubular / constricted breast', 'Drooping (ptosis)', 'Problem with breast implants', 'Reconstruction after mastectomy', 'Other'] },
      { id: 'bra_previous_surgery', label: 'Previous breast surgery', type: 'multiselect', options: ['None', 'Augmentation (implants)', 'Reduction / uplift', 'Lumpectomy', 'Mastectomy', 'Axillary surgery', 'Unknown'] },
      { id: 'bra_radiotherapy', label: 'Radiotherapy to the chest / breast', type: 'select', options: ['No', 'Yes — completed', 'Planned', 'Unknown'] },
      { id: 'bra_implant_years', label: 'Implant age (years since insertion)', type: 'select', options: ['Not applicable', 'Under 1', '1–10', 'Over 10', 'Unknown'] },
      { id: 'bra_implant_surface', label: 'Implant surface', type: 'select', options: ['Not applicable', 'Smooth', 'Textured', 'Unknown'] },
      { id: 'bra_implant_symptoms', label: 'Implant symptoms', type: 'multiselect', options: ['None', 'Hardening / tightness', 'Change in shape', 'Pain', 'Late swelling of the breast (over 1 year after surgery)', 'Lump in the breast or armpit', 'Implant visible / exposed', 'Redness / discharge'],
        redFlags: ['Late swelling of the breast (over 1 year after surgery)', 'Lump in the breast or armpit', 'Implant visible / exposed', 'Redness / discharge'] },
      { id: 'bra_imaging', label: 'Last breast imaging', type: 'select', options: ['Never', 'Within 12 months — normal', 'Within 12 months — abnormal', 'Over 12 months ago', 'Unknown'] },
      { id: 'bra_cancer_status', label: 'Breast cancer treatment status (if relevant)', type: 'select', options: ['Not applicable', 'On treatment', 'Treatment completed, no evidence of disease', 'Unknown'] },
    ],
  },

  scar_keloid: {
    id: 'scar_keloid',
    title: 'Scar / keloid',
    questions: [
      { id: 'scar_site', label: 'Site', type: 'multiselect', options: ['Ear lobe', 'Ear — helix / cartilage', 'Jaw line / beard area', 'Front of the chest (presternal)', 'Shoulder / upper back', 'Upper arm (vaccination site)', 'Abdomen (surgical scar)', 'Suprapubic (caesarean scar)', 'Face', 'Neck', 'Hand', 'Across a joint', 'Lower limb', 'Other'] },
      { id: 'scar_cause', label: 'Original injury', type: 'select', options: ['Ear piercing', 'Surgery', 'Burn', 'Laceration', 'Acne', 'Vaccination', 'Tribal marks / scarification', 'Spontaneous', 'Unknown', 'Other'] },
      { id: 'scar_beyond_border', label: 'Growing beyond the original wound', type: 'select', options: YNU },
      { id: 'scar_symptoms', label: 'Symptoms', type: 'multiselect', options: ['Itching', 'Pain', 'Tenderness', 'Restricted movement', 'Cosmetic concern', 'Recurrent infection', 'None'] },
      { id: 'scar_previous_treatment', label: 'Previous treatment', type: 'multiselect', options: ['None', 'Steroid injection', 'Excision', 'Excision + radiotherapy', 'Pressure therapy', 'Silicone gel / sheet', 'Cryotherapy', 'Unknown', 'Other'] },
      { id: 'scar_recurrence', label: 'Recurred after previous excision', type: 'select', options: ['Not applicable', 'No', 'Yes', 'Unknown'] },
      { id: 'scar_recurrence_after', label: 'Recurred after', type: 'select', options: ['Excision alone', 'Excision + steroid injection', 'Excision + radiotherapy', 'Unknown'], showIf: { q: 'scar_recurrence', in: ['Yes'] },
        hint: 'Recurrence after excision alone is usual (45–100%): do not excise again without adjuvant steroid or radiotherapy.' },
      { id: 'scar_family', label: 'Family history of keloids', type: 'select', options: YNU },
      { id: 'scar_contracture', label: 'Limits joint movement (contracture)', type: 'select', options: YNU },
      // Keloid consultation (international keloid consensus: Ogawa R. Int J Mol Sci 2017;18:606; Gold MH et al. Dermatol Surg 2014;40:817-824).
      { id: 'scar_steroid_courses', label: 'Number of steroid injections already had', type: 'select', options: ['None', '1–2', '3–5', 'More than 5', 'Unknown'] },
      { id: 'scar_radiotherapy', label: 'Radiotherapy to this scar before', type: 'select', options: YNU },
      { id: 'scar_multiple', label: 'Keloids at several sites', type: 'select', options: YNU },
      { id: 'scar_maturity', label: 'Scar age', type: 'select', options: ['Under 6 months (immature)', '6–18 months', 'Over 18 months (mature)', 'Unknown'] },
    ],
  },

  deformity: {
    id: 'deformity',
    title: 'Deformity / contracture / congenital anomaly',
    questions: [
      { id: 'def_onset', label: 'Present since', type: 'select', options: ['Birth', 'Childhood', 'After injury', 'After a burn', 'After surgery', 'After infection', 'Gradually in adulthood', 'Unknown'] },
      { id: 'def_progression', label: 'Progression', type: 'select', options: ['Worsening', 'Static', 'Improving', 'Unknown'] },
      { id: 'def_function', label: 'Functional problem', type: 'multiselect', options: ['Feeding', 'Speech', 'Breathing', 'Hand use / grip', 'Walking', 'Closing eyes', 'Opening mouth', 'Self-care', 'Appearance only', 'None'] },
      { id: 'def_family', label: 'Similar condition in the family', type: 'select', options: YNU },
      { id: 'def_pregnancy', label: 'Pregnancy / birth problems (for congenital)', type: 'select', options: ['None known', 'Maternal illness', 'Drugs / herbs in pregnancy', 'Prematurity', 'Birth trauma', 'Not applicable', 'Unknown'] },
    ],
  },

  fever: {
    id: 'fever',
    title: 'Fever',
    questions: [
      { id: 'fever_pattern', label: 'Pattern', type: 'select', options: ['Continuous', 'Intermittent', 'Evening rises', 'With chills / rigors', 'Unknown'], redFlags: ['With chills / rigors'] },
      { id: 'fever_measured', label: 'Highest measured temperature', type: 'select', options: ['Not measured', '37.5–38.0 °C', '38.1–39.0 °C', '39.1–40.0 °C', '> 40 °C'] },
      { id: 'fever_source', label: 'Possible source', type: 'multiselect', options: ['Wound', 'Chest (cough)', 'Urine (dysuria)', 'Abdomen', 'Throat / ear', 'IV line site', 'Malaria exposure', 'None obvious'] },
      { id: 'fever_confusion', label: 'Confusion, drowsiness or reduced urine', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },

  bleeding: {
    id: 'bleeding',
    title: 'Bleeding',
    questions: [
      { id: 'bleed_site', label: 'From where', type: 'select', options: ['Wound', 'Nose', 'Mouth / gums', 'Vomit', 'Rectum / stool', 'Urine', 'Vagina', 'Cough', 'Skin (bruises)', 'Other'] },
      { id: 'bleed_amount', label: 'Amount', type: 'select', options: ['Streaks / spots', 'Cupful', 'Large volume', 'Continuous', 'Unknown'], redFlags: ['Large volume', 'Continuous'] },
      { id: 'bleed_dizziness', label: 'Dizziness, fainting or palpitations', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'bleed_anticoag', label: 'On anticoagulant / antiplatelet', type: 'select', options: YNU },
      { id: 'bleed_anticoag_which', label: 'Which, and when the last dose was taken', type: 'text', showIf: { q: 'bleed_anticoag', in: ['Yes'] } },
      { id: 'bleed_disorder', label: 'Known bleeding disorder / easy bruising', type: 'select', options: YNU },
    ],
  },

  respiratory: {
    id: 'respiratory',
    title: 'Respiratory',
    questions: [
      { id: 'resp_sputum', label: 'Sputum', type: 'select', options: ['None', 'Clear / white', 'Yellow / green', 'Blood-stained', 'Frothy pink', 'Black / sooty', 'Unknown'], redFlags: ['Blood-stained', 'Frothy pink', 'Black / sooty'] },
      { id: 'resp_dyspnoea_grade', label: 'Breathlessness (MRC grade)', type: 'select', options: ['None', '1 — only on strenuous exercise', '2 — hurrying / slight hill', '3 — slower than peers', '4 — stops after 100 m', '5 — too breathless to leave house', 'At rest'], redFlags: ['At rest'] },
      { id: 'resp_orthopnoea', label: 'Breathless lying flat / wakes breathless at night', type: 'select', options: YNU },
      { id: 'resp_wheeze', label: 'Wheeze', type: 'select', options: YNU },
      { id: 'resp_chest_pain', label: 'Pleuritic chest pain', type: 'select', options: YNU },
      { id: 'resp_tb_contact', label: 'TB contact, night sweats or weight loss', type: 'select', options: YNU },
      { id: 'resp_calf', label: 'Recent immobility / surgery / calf swelling (VTE risk)', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },

  chest_pain_cvs: {
    id: 'chest_pain_cvs',
    title: 'Cardiovascular',
    questions: [
      { id: 'cvs_exertional', label: 'Brought on by exertion, relieved by rest', type: 'select', options: YNU },
      { id: 'cvs_sweating', label: 'Sweating, nausea or collapse with the pain', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cvs_palpitations', label: 'Palpitations', type: 'select', options: YNU },
      { id: 'cvs_syncope', label: 'Fainting', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cvs_leg_swelling', label: 'Leg swelling', type: 'select', options: ['None', 'One leg', 'Both legs', 'Unknown'] },
    ],
  },

  gastrointestinal: {
    id: 'gastrointestinal',
    title: 'Gastrointestinal',
    questions: [
      { id: 'gi_vomiting', label: 'Vomiting', type: 'select', options: ['None', 'Food', 'Bile (green)', 'Blood / coffee grounds', 'Faeculent', 'Unknown'], redFlags: ['Blood / coffee grounds', 'Faeculent', 'Bile (green)'] },
      { id: 'gi_bowels', label: 'Bowel habit', type: 'select', options: ['Normal', 'Constipation', 'Diarrhoea', 'Alternating', 'Absolute constipation (no flatus)', 'Black tarry stool', 'Blood in stool', 'Unknown'], redFlags: ['Absolute constipation (no flatus)', 'Black tarry stool'] },
      { id: 'gi_appetite', label: 'Appetite', type: 'select', options: ['Normal', 'Reduced', 'Lost', 'Increased', 'Unknown'] },
      { id: 'gi_weight', label: 'Weight change', type: 'select', options: ['None', 'Loss < 5 %', 'Loss > 5 % in 6 months', 'Gain', 'Unknown'], redFlags: ['Loss > 5 % in 6 months'] },
      { id: 'gi_jaundice', label: 'Yellow eyes / dark urine / pale stool', type: 'select', options: YNU },
      { id: 'gi_distension', label: 'Abdominal distension', type: 'select', options: YNU },
    ],
  },

  genitourinary: {
    id: 'genitourinary',
    title: 'Genitourinary',
    questions: [
      { id: 'gu_dysuria', label: 'Pain / burning on passing urine', type: 'select', options: YNU },
      { id: 'gu_frequency', label: 'Frequency / urgency / nocturia', type: 'select', options: YNU },
      { id: 'gu_haematuria', label: 'Blood in urine', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'gu_output', label: 'Urine output', type: 'select', options: ['Normal', 'Reduced', 'Very little / none', 'Increased', 'Unknown'], redFlags: ['Very little / none'] },
      { id: 'gu_retention', label: 'Difficulty / unable to pass urine', type: 'select', options: YNU },
    ],
  },

  neurological: {
    id: 'neurological',
    title: 'Neurological',
    questions: [
      { id: 'neuro_weakness_dist', label: 'Weakness distribution', type: 'select', options: ['None', 'One limb', 'One side of the body', 'Both legs', 'All four limbs', 'Face', 'In a nerve distribution', 'Unknown'], redFlags: ['One side of the body', 'Both legs', 'All four limbs', 'Face'] },
      { id: 'neuro_sensory', label: 'Numbness / pins and needles', type: 'select', options: ['None', 'Glove-and-stocking', 'In a nerve distribution (e.g. median)', 'Dermatomal', 'One side', 'Unknown'] },
      { id: 'neuro_headache_red', label: 'Worst-ever / thunderclap headache, neck stiffness, fits', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'neuro_consciousness', label: 'Altered consciousness / confusion', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'neuro_sphincter', label: 'Bladder / bowel control lost', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },

  musculoskeletal: {
    id: 'musculoskeletal',
    title: 'Musculoskeletal',
    questions: [
      { id: 'msk_joint', label: 'Joint(s) involved', type: 'select', options: ['Single joint', 'Several joints', 'Many small joints', 'Spine', 'No joint — soft tissue', 'Unknown'] },
      { id: 'msk_stiffness', label: 'Morning stiffness', type: 'select', options: ['None', '< 30 minutes', '> 30 minutes', 'Unknown'] },
      { id: 'msk_hot_joint', label: 'Hot, red, swollen joint', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'msk_cannot_bear_weight', label: 'Cannot bear weight / use the limb', type: 'select', options: YNU },
    ],
  },

  breast: {
    id: 'breast',
    title: 'Breast',
    questions: [
      { id: 'breast_side', label: 'Side', type: 'select', options: ['Left', 'Right', 'Both'] },
      { id: 'breast_quadrant', label: 'Where in the breast', type: 'select', options: ['Upper outer quadrant', 'Upper inner quadrant', 'Lower outer quadrant', 'Lower inner quadrant', 'Behind the nipple (central)', 'Axillary tail', 'Whole breast', 'Not applicable (no lump)'] },
      { id: 'breast_nipple', label: 'Nipple change / discharge', type: 'select', options: ['None', 'Retraction (new)', 'Bloody discharge', 'Milky discharge', 'Green / clear discharge', 'Eczema / crusting', 'Unknown'], redFlags: ['Retraction (new)', 'Bloody discharge', 'Eczema / crusting'] },
      { id: 'breast_cycle', label: 'Varies with the menstrual cycle', type: 'select', options: ['Yes', 'No', 'Not applicable', 'Unknown'] },
      { id: 'breast_lactating', label: 'Breastfeeding / recently delivered', type: 'select', options: ['Yes', 'No', 'Not applicable'] },
      { id: 'breast_family', label: 'Family history of breast / ovarian cancer', type: 'select', options: YNU },
      { id: 'breast_axilla', label: 'Lump in the armpit', type: 'select', options: YNU, redFlags: ['Yes'] },
      // Consultant breast history (specialty audit batch 3; NICE NG12, ABS triple assessment). In Nigeria breast cancer presents young and late.
      { id: 'breast_lump_duration', label: 'How long the lump has been there', type: 'select', options: ['Under 1 month', '1–6 months', '6–12 months', 'Over 1 year', 'Unknown'] },
      { id: 'breast_lump_growth', label: 'Growth of the lump', type: 'select', options: ['Not growing', 'Slowly growing', 'Rapidly growing', 'Unknown'], redFlags: ['Rapidly growing'] },
      { id: 'breast_skin', label: 'Skin change on the breast', type: 'select',
        options: ['None', 'Dimpling / puckering', 'Orange-peel skin (peau d’orange)', 'Redness over a third or more of the breast', 'Ulcer / wound', 'Nodules in the skin', 'Unknown'],
        redFlags: ['Dimpling / puckering', 'Orange-peel skin (peau d’orange)', 'Redness over a third or more of the breast', 'Ulcer / wound', 'Nodules in the skin'] },
      { id: 'breast_discharge_type', label: 'Nipple discharge', type: 'select',
        options: ['None', 'Blood-stained, one duct, spontaneous', 'Clear / watery, one duct', 'Milky, both sides', 'Green / multicoloured, several ducts', 'Pus', 'Unknown'],
        redFlags: ['Blood-stained, one duct, spontaneous'] },
      { id: 'breast_mets_symptoms', label: 'Bone pain, breathlessness, cough, jaundice or headache', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'breast_risk', label: 'Risk factors', type: 'multiselect',
        options: ['None known', 'Mother / sister / daughter with breast or ovarian cancer', 'Known BRCA / gene mutation', 'Previous breast cancer', 'Chest radiotherapy when young', 'First pregnancy after 30 / never pregnant', 'Did not breastfeed', 'Unknown'] },
      { id: 'breast_traditional', label: 'Treated by a native doctor (herbs, incisions, scarification) before coming', type: 'select', options: YNU },
      { id: 'breast_previous_tests', label: 'Previous breast imaging or biopsy', type: 'multiselect', options: ['None', 'Ultrasound', 'Mammogram', 'FNA cytology', 'Core biopsy', 'Excision biopsy', 'Unknown'] },
      { id: 'breast_previous_results', label: 'Results of those tests (as written, with dates)', type: 'text', showIf: { q: 'breast_previous_tests', notIn: ['None', 'Unknown'] } },
    ],
  },

  limb_vascular: {
    id: 'limb_vascular',
    title: 'Limb circulation / swelling',
    questions: [
      { id: 'vasc_colour', label: 'Colour of the limb / digit', type: 'select', options: ['Normal', 'Pale / white', 'Blue / dusky', 'Mottled', 'Black / dead tissue', 'Red', 'Unknown'], redFlags: ['Pale / white', 'Mottled', 'Black / dead tissue'] },
      { id: 'vasc_cold', label: 'Limb feels cold', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'vasc_swelling', label: 'Swelling', type: 'select', options: ['None', 'Pitting', 'Non-pitting', 'Firm / woody', 'Unknown'] },
      { id: 'vasc_varicose', label: 'Varicose veins', type: 'select', options: YNU },
      { id: 'vasc_previous_dvt', label: 'Previous DVT / leg clot', type: 'select', options: YNU },
      { id: 'vasc_smoker', label: 'Smoker', type: 'select', options: YNU },
    ],
  },

  skin_rash: {
    id: 'skin_rash',
    title: 'Rash / skin eruption',
    questions: [
      { id: 'rash_distribution', label: 'Distribution', type: 'select', options: ['Localised', 'Widespread', 'Flexures', 'Extensor surfaces', 'Sun-exposed areas', 'Mucous membranes involved', 'Unknown'], redFlags: ['Mucous membranes involved'] },
      { id: 'rash_type', label: 'Type', type: 'select', options: ['Macules / patches', 'Papules', 'Blisters / bullae', 'Pustules', 'Skin peeling / sloughing', 'Wheals (urticaria)', 'Purpura', 'Plaques / scales', 'Unknown'], redFlags: ['Skin peeling / sloughing', 'Purpura'] },
      { id: 'rash_new_drug', label: 'New drug in the last 8 weeks', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'rash_itch', label: 'Itchy', type: 'select', options: YNU },
      { id: 'rash_fever', label: 'With fever / feeling unwell', type: 'select', options: YNU },
    ],
  },
};

/** The modules above, the orthopaedic and trauma modules (modulesOrtho.ts), the general surgery / wound / burn modules (modulesGenSurg.ts), the internal medicine modules (modulesMedicine.ts), and every condition template's history module (clerkingPlan/conditions). */
export const MODULES: Record<string, QuestionModule> = { ...BASE_MODULES, ...ORTHO_MODULES, ...GENSURG_MODULES, ...MEDICINE_MODULES, ...SPECIALTY_MODULES, ...CONDITION_MODULES };
