/**
 * Physical examination, from general examination to the focused examination
 * each presenting complaint needs (standard surgical examination order:
 * inspection, palpation, percussion, auscultation, then special tests).
 *
 * Every finding offers "Not examined"; nothing is pre-filled as normal. A
 * section the clinician never opens is reported as not examined.
 */
import type { ExamSection, Question } from './types';
import { CONDITION_EXAMS, PAEDIATRIC_ADDON } from '../clerkingPlan/conditions';
import { ORTHO_EXAM_SECTIONS } from './examinationOrtho';
import { GENSURG_EXAM_SECTIONS } from './examinationGenSurg';
import { MEDICINE_EXAM_SECTIONS } from './examinationMedicine';
import { SPECIALTY_EXAM_SECTIONS } from './examinationSpecialties';
import { WOUND_CHRONICITIES } from '../../../data/woundClassification';
import { ULCER_PHASE_OPTIONS } from './woundSites';

const NE = 'Not examined';
const sel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'select', options: [...options, NE], ...extra });
const multi = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'multiselect', options: [...options, NE], ...extra });
const num = (id: string, label: string, unit: string): Question => ({ id, label, type: 'number', unit });

/** Working wound aetiologies offered for an acute wound. */
export const ACUTE_AETIOLOGIES = ['Traumatic', 'Bite or sting', 'Burn', 'Surgical', 'Acute infection (abscess, necrotising infection)'];
/** Working wound aetiologies offered for a chronic wound. */
export const CHRONIC_AETIOLOGIES = [
  'Venous', 'Arterial', 'Mixed arterial–venous', 'Diabetic neuropathic', 'Diabetic neuro-ischaemic',
  'Neuropathic, not diabetic (leprosy, spinal cord injury)', 'Pressure', 'Sickle cell',
  'Infective (Buruli / tropical / TB)', 'Malignant', 'Inflammatory (pyoderma, vasculitis)',
  'Non-healing traumatic or surgical wound',
];
/**
 * Every working aetiology, in the original order (labels older answers and the
 * differentials already use), then the ones added with the acute / chronic split.
 */
const WOUND_AETIOLOGY_OPTIONS = [
  'Venous', 'Arterial', 'Mixed arterial–venous', 'Diabetic neuropathic', 'Diabetic neuro-ischaemic', 'Pressure', 'Traumatic', 'Surgical', 'Burn',
  'Sickle cell', 'Infective (Buruli / tropical / TB)', 'Malignant', 'Inflammatory (pyoderma, vasculitis)',
  'Bite or sting', 'Acute infection (abscess, necrotising infection)',
  'Neuropathic, not diabetic (leprosy, spinal cord injury)', 'Non-healing traumatic or surgical wound',
  'Unknown',
];

export const VITALS: Array<{ id: string; label: string; unit: string; min: number; max: number; plausibleMin: number; plausibleMax: number }> = [
  // plausible = accepted with a confirmation; outside min/max = rejected as impossible
  { id: 'temperature', label: 'Temperature', unit: '°C', min: 25, max: 45, plausibleMin: 34, plausibleMax: 41.5 },
  { id: 'pulse', label: 'Pulse', unit: '/min', min: 10, max: 300, plausibleMin: 30, plausibleMax: 200 },
  { id: 'bp_systolic', label: 'BP systolic', unit: 'mmHg', min: 30, max: 300, plausibleMin: 60, plausibleMax: 250 },
  { id: 'bp_diastolic', label: 'BP diastolic', unit: 'mmHg', min: 10, max: 200, plausibleMin: 30, plausibleMax: 150 },
  { id: 'respiratory_rate', label: 'Respiratory rate', unit: '/min', min: 2, max: 80, plausibleMin: 6, plausibleMax: 50 },
  { id: 'spo2', label: 'SpO₂', unit: '%', min: 30, max: 100, plausibleMin: 70, plausibleMax: 100 },
  { id: 'weight', label: 'Weight', unit: 'kg', min: 0.3, max: 400, plausibleMin: 1, plausibleMax: 250 },
  { id: 'height', label: 'Height', unit: 'cm', min: 20, max: 250, plausibleMin: 40, plausibleMax: 220 },
  { id: 'glucose', label: 'Random blood glucose', unit: 'mmol/L', min: 0.5, max: 60, plausibleMin: 2, plausibleMax: 33 },
  { id: 'pain_score', label: 'Pain score', unit: '/10', min: 0, max: 10, plausibleMin: 0, plausibleMax: 10 },
];
export const VITALS_CONTEXT: Question[] = [
  { id: 'o2_device', label: 'Oxygen', type: 'select', options: ['Room air', 'Nasal cannula', 'Face mask', 'Non-rebreather', 'Ventilated'] },
  { id: 'consciousness', label: 'Consciousness (ACVPU)', type: 'select', options: ['Alert', 'New confusion', 'Responds to voice', 'Responds to pain', 'Unresponsive'], redFlags: ['New confusion', 'Responds to voice', 'Responds to pain', 'Unresponsive'] },
];

const BASE_EXAM_SECTIONS: Record<string, ExamSection> = {
  general: { id: 'general', title: 'General examination', questions: [
    sel('appearance', 'General appearance', ['Well', 'Unwell', 'Ill-looking', 'Toxic / septic-looking', 'In obvious pain', 'Distressed']),
    sel('consciousness', 'Conscious level', ['Alert and oriented', 'Confused', 'Drowsy', 'Responds to pain only', 'Unresponsive']),
    sel('pallor', 'Pallor', ['None', 'Mild', 'Moderate', 'Severe']),
    sel('jaundice', 'Jaundice', ['Anicteric', 'Icteric']),
    sel('cyanosis', 'Cyanosis', ['None', 'Peripheral', 'Central']),
    sel('clubbing', 'Finger clubbing', ['Absent', 'Present']),
    sel('hydration', 'Hydration', ['Well hydrated', 'Mild dehydration', 'Moderate dehydration', 'Severe dehydration']),
    sel('oedema', 'Peripheral oedema', ['None', 'Pitting — ankle', 'Pitting — to knee', 'Sacral', 'Generalised (anasarca)']),
    sel('lymph_general', 'Lymphadenopathy', ['None', 'Localised', 'Generalised']),
    sel('nutrition', 'Nutritional state', ['Well nourished', 'Overweight / obese', 'Underweight', 'Wasted / cachectic']),
    sel('habitus', 'Other general findings', ['None', 'Dysmorphic features', 'Albinism', 'Sickle cell stigmata', 'Cushingoid', 'Other']),
  ] },
  general_extra: { id: 'general_extra', title: 'Additional assessment', questions: [
    sel('capillary_refill_central', 'Central capillary refill', ['< 2 s', '2–3 s', '> 3 s'], { redFlags: ['> 3 s'] }),
    sel('peripheries', 'Peripheries', ['Warm', 'Cool', 'Cold and clammy'], { redFlags: ['Cold and clammy'] }),
    sel('mucosa', 'Mucous membranes', ['Moist', 'Dry']),
    sel('skin_turgor', 'Skin turgor', ['Normal', 'Reduced']),
  ] },
  cvs: { id: 'cvs', title: 'Cardiovascular', questions: [
    sel('pulse_character', 'Pulse character', ['Regular, normal volume', 'Irregularly irregular', 'Weak / thready', 'Bounding']),
    sel('jvp', 'JVP', ['Not raised', 'Raised']),
    sel('apex', 'Apex beat', ['Normal position', 'Displaced', 'Heaving', 'Not palpable']),
    sel('heart_sounds', 'Heart sounds', ['S1 S2 only', 'Murmur present', 'Gallop (S3/S4)', 'Muffled']),
    sel('peripheral_pulses', 'Peripheral pulses', ['All present', 'Reduced', 'Absent in a limb']),
  ] },
  resp: { id: 'resp', title: 'Respiratory', questions: [
    sel('resp_effort', 'Work of breathing', ['Normal', 'Increased', 'Using accessory muscles', 'Unable to speak in sentences'], { redFlags: ['Using accessory muscles', 'Unable to speak in sentences'] }),
    sel('trachea', 'Trachea', ['Central', 'Deviated']),
    sel('chest_expansion', 'Chest expansion', ['Normal and equal', 'Reduced left', 'Reduced right', 'Reduced both']),
    sel('percussion', 'Percussion note', ['Resonant', 'Dull', 'Stony dull', 'Hyper-resonant']),
    sel('breath_sounds', 'Breath sounds', ['Vesicular', 'Bronchial', 'Reduced', 'Absent']),
    multi('added_sounds', 'Added sounds', ['None', 'Crackles', 'Wheeze', 'Pleural rub', 'Stridor']),
  ] },
  abdo: { id: 'abdo', title: 'Abdomen', questions: [
    sel('abdo_inspection', 'Inspection', ['Normal', 'Distended', 'Visible peristalsis', 'Scars', 'Mass visible', 'Hernia visible']),
    sel('abdo_tenderness', 'Tenderness', ['Non-tender', 'Localised tenderness', 'Generalised tenderness', 'Guarding', 'Rebound / peritonism', 'Board-like rigidity'], { redFlags: ['Guarding', 'Rebound / peritonism', 'Board-like rigidity'] }),
    sel('abdo_organs', 'Organs', ['No organomegaly', 'Hepatomegaly', 'Splenomegaly', 'Palpable kidney', 'Palpable bladder']),
    sel('abdo_mass', 'Mass', ['None', 'Present']),
    sel('abdo_percussion', 'Percussion', ['Normal', 'Shifting dullness', 'Tympanitic']),
    sel('bowel_sounds', 'Bowel sounds', ['Normal', 'Increased', 'Reduced', 'Absent'], { redFlags: ['Absent'] }),
    sel('hernial_orifices', 'Hernial orifices', ['Intact', 'Hernia present']),
    sel('dre', 'Digital rectal examination', ['Not indicated', 'Normal', 'Abnormal']),
  ] },
  neuro: { id: 'neuro', title: 'Neurological', questions: [
    sel('gcs', 'GCS', ['15', '13–14', '9–12', '≤ 8'], { redFlags: ['9–12', '≤ 8'] }),
    sel('pupils', 'Pupils', ['Equal and reactive', 'Unequal', 'Fixed']),
    sel('cranial_nerves', 'Cranial nerves', ['Intact', 'Facial nerve palsy', 'Other deficit']),
    sel('power', 'Power', ['5/5 all limbs', 'Reduced in one limb', 'Hemiparesis', 'Paraparesis', 'Quadriparesis']),
    sel('tone_reflexes', 'Tone / reflexes', ['Normal', 'Increased', 'Reduced']),
    sel('sensation', 'Sensation', ['Intact', 'Glove-and-stocking loss', 'Dermatomal loss', 'Nerve-distribution loss', 'Sensory level']),
    sel('meningism', 'Neck stiffness / meningism', ['Absent', 'Present'], { redFlags: ['Present'] }),
  ] },
  msk: { id: 'msk', title: 'Musculoskeletal', questions: [
    sel('msk_look', 'Look', ['Normal', 'Swelling', 'Deformity', 'Wasting', 'Scar', 'Wound over bone']),
    sel('msk_feel', 'Feel', ['Normal', 'Warm', 'Tender', 'Crepitus', 'Effusion']),
    sel('msk_move', 'Move (range)', ['Full range', 'Reduced active', 'Reduced passive', 'Painful movement', 'Fixed contracture']),
    sel('msk_neurovascular', 'Distal neurovascular status', ['Intact', 'Compromised']),
    // Consultant orthopaedic additions (specialty audit batch 2): site, bone signs, skin over bone, limb length, gait.
    sel('msk_site', 'Bone / joint examined', ['Clavicle / shoulder', 'Humerus', 'Elbow', 'Forearm', 'Wrist', 'Hand', 'Pelvis', 'Hip', 'Femur', 'Knee', 'Tibia / fibula', 'Ankle', 'Foot', 'Spine', 'Several']),
    sel('msk_bone_signs', 'Bone', ['Normal', 'Bony tenderness at one point', 'Abnormal mobility / crepitus at a fracture', 'Hard bony swelling', 'Thickened, irregular bone with a sinus (chronic osteomyelitis)', 'Exposed bone / sequestrum in the wound'],
      { redFlags: ['Thickened, irregular bone with a sinus (chronic osteomyelitis)', 'Exposed bone / sequestrum in the wound'] }),
    sel('msk_skin_over', 'Skin over the injury / bone', ['Intact', 'Wound communicating with the fracture (open)', 'Tented / blanched skin', 'Fracture blisters', 'Scarification / herbal application (bone-setter)', 'Pressure sores from a splint', 'Sinus discharging over bone'],
      { redFlags: ['Wound communicating with the fracture (open)', 'Tented / blanched skin', 'Pressure sores from a splint'] }),
    sel('msk_effusion', 'Joint effusion', ['None', 'Small', 'Moderate', 'Tense']),
    sel('msk_joint_warmth', 'Joint warm, red, held still, all movement painful', ['No', 'Yes'], { redFlags: ['Yes'] }),
    num('msk_lld', 'Leg-length difference (true)', 'cm'),
    sel('msk_gait', 'Gait', ['Normal', 'Antalgic', 'Trendelenburg', 'Short-leg', 'High-stepping (foot drop)', 'Waddling', 'Unable to walk', 'Not applicable']),
    sel('msk_deformity_type', 'Deformity', ['None', 'Angulation', 'Rotation', 'Shortening', 'Joint dislocated', 'Fixed flexion contracture', 'Claw hand / fixed wrist flexion (Volkmann)', 'Varus', 'Valgus'],
      { redFlags: ['Joint dislocated'] }),
    sel('msk_limb_viability', 'Limb viability', ['Viable', 'Threatened (cold, pale, no pulse)', 'Dead (gangrene / mummified)'], { redFlags: ['Threatened (cold, pale, no pulse)', 'Dead (gangrene / mummified)'] }),
  ] },
  spine: { id: 'spine', title: 'Spine', questions: [
    sel('spine_inspection', 'Inspection', ['Normal', 'Kyphosis / gibbus', 'Scoliosis', 'Swelling', 'Sinus']),
    sel('spine_tenderness', 'Tenderness', ['None', 'Localised', 'Diffuse']),
    sel('slr', 'Straight-leg raise', ['Negative', 'Positive left', 'Positive right']),
    // Consultant spinal examination additions (specialty audit batch 2; NICE NG41 / NG59; Adams forward bend).
    sel('spine_midline', 'Midline bony tenderness / palpable step', ['None', 'Midline tenderness', 'Palpable step or gap', 'Paraspinal (muscular) tenderness only'], { redFlags: ['Palpable step or gap'] }),
    sel('spine_rom', 'Movement', ['Full', 'Reduced by pain', 'Rigid (reduced in all directions)', 'Not tested (spinal precautions)']),
    sel('spine_adams', 'Adams forward-bend test', ['No rib hump', 'Rib / lumbar hump (structural scoliosis)', 'Curve corrects on bending (postural)']),
    num('spine_scoliometer', 'Scoliometer (angle of trunk rotation)', '°'),
    sel('spine_cold_abscess', 'Cold abscess (paraspinal, psoas, groin)', ['None', 'Present'], { redFlags: ['Present'] }),
  ] },
  lymph: { id: 'lymph', title: 'Regional lymph nodes', questions: [
    sel('nodes_region', 'Region examined', ['Cervical', 'Axillary', 'Inguinal', 'Epitrochlear', 'Popliteal', 'All regions']),
    sel('nodes_finding', 'Nodes', ['Not palpable', 'Palpable — soft, mobile', 'Palpable — firm, matted', 'Palpable — hard, fixed', 'Fluctuant']),
    sel('nodes_tender', 'Tenderness', ['Non-tender', 'Tender']),
  ] },
  head_neck: { id: 'head_neck', title: 'Head and neck', questions: [
    sel('hn_face', 'Face', ['Normal', 'Asymmetry', 'Swelling', 'Laceration', 'Deformity']),
    sel('hn_facial_nerve', 'Facial nerve function', ['Normal', 'Partial weakness', 'Complete palsy']),
    sel('hn_ears', 'Ears', ['Normal', 'Deformity', 'Discharge', 'Keloid', 'Prominent (bat) ear(s)', 'Microtia / anotia', 'Torn / split earlobe']),
    sel('hn_nose', 'Nose', ['Normal', 'Deformity', 'Bleeding', 'Septal haematoma']),
    sel('hn_neck', 'Neck', ['Normal', 'Mass', 'Thyroid enlarged', 'Lymph nodes']),
    sel('hn_facial_bones', 'Facial bones', ['Stable', 'Step / tenderness', 'Malocclusion', 'Mobile maxilla']),
    // Facial fracture screen (BOAST / BAOMS: orbital floor entrapment is an emergency in children).
    sel('hn_eye_movement', 'Eye movements', ['Full, no diplopia', 'Diplopia on upgaze / restricted upgaze', 'Restricted with pain, nausea or bradycardia (entrapment)', 'Not testable'], { redFlags: ['Restricted with pain, nausea or bradycardia (entrapment)'] }),
    sel('hn_infraorbital', 'Cheek / upper lip sensation (infraorbital nerve)', ['Normal', 'Reduced']),
    sel('hn_mouth_opening', 'Mouth opening', ['Normal (3 fingers)', 'Reduced / trismus', 'Not testable']),
  ] },
  eye: { id: 'eye', title: 'Eyes', questions: [
    sel('eye_lids', 'Eyelids', ['Normal', 'Ptosis', 'Ectropion', 'Lagophthalmos (cannot close)', 'Laceration', 'Burn']),
    sel('eye_conj', 'Conjunctiva / cornea', ['Normal', 'Red', 'Chemosis', 'Corneal injury']),
    sel('eye_vision', 'Vision (gross)', ['Normal', 'Reduced', 'Not testable']),
    // Ptosis and lid assessment (Frueh BR. Ophthalmology 1980; standard oculoplastic measures).
    num('eye_mrd1', 'Margin–reflex distance 1 (MRD1)', 'mm'),
    num('eye_levator', 'Levator function (lid excursion, brow fixed)', 'mm'),
    sel('eye_pupils_ptosis', 'Pupil / fatigue with ptosis', ['Not applicable', 'Pupils equal, no fatigue', 'Small pupil same side (Horner)', 'Large pupil / eye down and out (third nerve)', 'Ptosis worse on sustained upgaze (fatiguable)'], { redFlags: ['Large pupil / eye down and out (third nerve)'] }),
    sel('eye_bell', "Bell's phenomenon", ['Present', 'Absent']),
    sel('eye_lid_laxity', 'Lower-lid laxity (snap-back / distraction)', ['Normal', 'Lax']),
  ] },
  facial_nerve: { id: 'facial_nerve', title: 'Facial nerve examination', questions: [
    // House JW, Brackmann DE. Facial nerve grading system. Otolaryngol Head Neck Surg 1985;93:146-147.
    sel('fn_hb_grade', 'House–Brackmann grade', ['I — normal', 'II — mild dysfunction', 'III — moderate (complete eye closure with effort)', 'IV — moderately severe (incomplete eye closure)', 'V — severe (barely perceptible movement)', 'VI — total paralysis'], { redFlags: ['IV — moderately severe (incomplete eye closure)', 'V — severe (barely perceptible movement)', 'VI — total paralysis'] }),
    multi('fn_branches', 'Branches weak', ['None', 'Frontal (temporal)', 'Zygomatic (eye closure)', 'Buccal (smile, upper lip)', 'Marginal mandibular (lower lip)', 'Cervical (platysma)']),
    sel('fn_forehead', 'Forehead', ['Moves normally (forehead spared — think central / stroke)', 'Weak with the rest of the face (lower motor neurone)', 'Not assessed']),
    sel('fn_eye_closure', 'Eye closure and cornea', ['Complete closure', 'Incomplete closure, cornea clear', 'Incomplete closure, corneal exposure / ulcer'], { redFlags: ['Incomplete closure, corneal exposure / ulcer'] }),
    sel('fn_synkinesis', 'Synkinesis / contracture (long-standing palsy)', ['None', 'Present']),
    sel('fn_cause_signs', 'Signs pointing to a cause', ['None', 'Laceration over the course of the nerve', 'Parotid mass', 'Vesicles in the ear / palate (Ramsay Hunt)', 'Ear discharge / cholesteatoma', 'Temporal bone fracture signs (Battle sign, haemotympanum)']),
  ] },
  flap_monitoring: { id: 'flap_monitoring', title: 'Flap monitoring', questions: [
    // Standard free / pedicled flap observation (colour, refill, temperature, turgor, Doppler, pinprick).
    sel('flap_colour', 'Colour', ['Pink (same as donor)', 'Pale / white', 'Blue / purple (congested)', 'Mottled', 'Dark / black'], { redFlags: ['Pale / white', 'Blue / purple (congested)', 'Mottled', 'Dark / black'] }),
    sel('flap_refill', 'Capillary refill', ['1–2 s (normal)', 'Brisk under 1 s (venous congestion)', 'Sluggish over 3 s / absent (arterial)'], { redFlags: ['Brisk under 1 s (venous congestion)', 'Sluggish over 3 s / absent (arterial)'] }),
    sel('flap_temperature', 'Temperature', ['Warm', 'Cool compared with surrounding skin']),
    sel('flap_turgor', 'Turgor', ['Soft, normal', 'Tense / swollen (venous)', 'Flat / prune-like (arterial)'], { redFlags: ['Tense / swollen (venous)', 'Flat / prune-like (arterial)'] }),
    sel('flap_doppler', 'Hand-held Doppler over the perforator / pedicle', ['Arterial and venous signal', 'Arterial only, no venous', 'No signal', 'Not available'], { redFlags: ['No signal'] }),
    sel('flap_pinprick', 'Pinprick (25G needle)', ['Bright red blood in 2–3 s', 'Rapid dark blood (venous congestion)', 'No bleeding (arterial)', 'Not done'], { redFlags: ['Rapid dark blood (venous congestion)', 'No bleeding (arterial)'] }),
    sel('flap_haematoma', 'Swelling under or around the flap', ['None', 'Haematoma suspected']),
    sel('flap_pedicle', 'Pedicle / dressing', ['Not compressed', 'Tight dressing / kinked or compressed pedicle']),
  ] },
  breast_recon: { id: 'breast_recon', title: 'Breast reconstruction / aesthetic examination', questions: [
    num('brx_snn_left', 'Sternal notch to nipple (left)', 'cm'),
    num('brx_snn_right', 'Sternal notch to nipple (right)', 'cm'),
    num('brx_base_left', 'Breast base width (left)', 'cm'),
    num('brx_base_right', 'Breast base width (right)', 'cm'),
    sel('brx_ptosis', 'Ptosis (Regnault)', ['None', 'Grade I — nipple at the fold', 'Grade II — below the fold, above the lower pole', 'Grade III — at the lowest point', 'Pseudoptosis']),
    sel('brx_shape', 'Shape', ['Normal', 'Asymmetry of volume', 'Tuberous / constricted base', 'Post-mastectomy chest wall', 'Post-lumpectomy contour defect']),
    // Baker grade (Spear SL, Baker JL. Plast Reconstr Surg 1995;96:1119-1123).
    sel('brx_baker', 'Capsular contracture (Baker)', ['Not applicable', 'I — soft, natural', 'II — firm, looks normal', 'III — firm, looks abnormal', 'IV — hard, painful, distorted']),
    sel('brx_implant_signs', 'Implant signs', ['Not applicable', 'None', 'Rippling / palpable edge', 'Malposition', 'Fluid collection (seroma)', 'Mass / lump', 'Exposed / threatened implant', 'Red, warm (infection)'], { redFlags: ['Fluid collection (seroma)', 'Mass / lump', 'Exposed / threatened implant', 'Red, warm (infection)'] }),
    sel('brx_skin', 'Skin envelope', ['Good quality', 'Thin / striae', 'Irradiated (tight, pigmented)', 'Scarred']),
    sel('brx_donor', 'Donor sites (abdomen for DIEP / TRAM, back for latissimus)', ['Adequate abdominal tissue', 'Insufficient abdominal tissue / abdominal scars', 'Latissimus intact', 'Not assessed']),
  ] },
  oral: { id: 'oral', title: 'Oral cavity', questions: [
    sel('oral_mucosa', 'Mucosa', ['Normal', 'Ulcer', 'Mass', 'Erosions', 'Necrotic tissue']),
    sel('oral_palate', 'Palate', ['Intact', 'Cleft', 'Fistula']),
    sel('oral_dentition', 'Teeth / gums', ['Normal', 'Carious', 'Dental abscess', 'Loose teeth', 'Trismus']),
    sel('oral_tongue', 'Tongue', ['Normal', 'Ulcer', 'Mass', 'Tied']),
  ] },
  airway_inhalation: { id: 'airway_inhalation', title: 'Airway / inhalation injury', questions: [
    sel('airway_patent', 'Airway', ['Patent', 'At risk', 'Obstructed'], { redFlags: ['At risk', 'Obstructed'] }),
    multi('inhalation_signs', 'Signs of inhalation injury', ['None', 'Facial burns', 'Singed nasal hair / eyebrows', 'Soot in mouth / nose', 'Carbonaceous sputum', 'Hoarse voice', 'Stridor', 'Oropharyngeal oedema'], { redFlags: ['Carbonaceous sputum', 'Hoarse voice', 'Stridor', 'Oropharyngeal oedema'] }),
    // Specialty audit batch 3 (ISBI 2016; ATLS 10th): carbon monoxide (pulse oximetry reads falsely normal), progression and nasendoscopy.
    sel('airway_voice_change', 'Voice since arrival', ['Unchanged', 'Progressive hoarseness'], { redFlags: ['Progressive hoarseness'] }),
    num('airway_cohb', 'Carboxyhaemoglobin (blood gas), if measured', '%'),
    sel('airway_co_signs', 'Carbon monoxide features', ['None', 'Headache / nausea', 'Confusion / reduced GCS', 'Cherry-red colour (late, unreliable)'], { redFlags: ['Confusion / reduced GCS'] }),
    sel('airway_nasendoscopy', 'Nasendoscopy / laryngoscopy', ['Not done', 'Normal', 'Soot / oedema above the cords', 'Soot / oedema at or below the cords'], { redFlags: ['Soot / oedema above the cords', 'Soot / oedema at or below the cords'] }),
  ] },
  local_wound: { id: 'local_wound', title: 'Wound / ulcer examination', questions: [
    num('wound_length', 'Length', 'cm'), num('wound_width', 'Width', 'cm'), num('wound_depth', 'Depth', 'cm'),
    sel('wound_shape', 'Shape', ['Round', 'Oval', 'Irregular', 'Linear', 'Punched-out', 'Serpiginous']),
    sel('wound_edge', 'Edge', ['Sloping (healing)', 'Punched-out', 'Undermined', 'Rolled / raised (pearly)', 'Everted', 'Macerated', 'Epithelialising']),
    sel('wound_floor', 'Floor / bed', ['Healthy granulation', 'Pale / unhealthy granulation', 'Slough', 'Necrotic / eschar', 'Exposed tendon', 'Exposed bone', 'Exposed implant', 'Fungating / cauliflower', 'Epithelialised']),
    sel('wound_bed_pct', 'Bed composition', ['> 75 % granulation', '50–75 % granulation', '< 50 % granulation', 'Mostly slough', 'Mostly necrotic']),
    sel('wound_phase', 'Clinical phase', ULCER_PHASE_OPTIONS),
    sel('wound_base', 'Base (palpation)', ['Soft', 'Indurated', 'Fixed to deep structures', 'Bone palpable (probe-to-bone)']),
    sel('wound_exudate', 'Exudate amount', ['None', 'Low', 'Moderate', 'Heavy']),
    sel('wound_exudate_type', 'Exudate type', ['Serous', 'Haemoserous', 'Purulent', 'Green', 'Foul-smelling']),
    sel('wound_surrounding', 'Surrounding skin', ['Normal', 'Erythema < 2 cm', 'Erythema > 2 cm (cellulitis)', 'Induration', 'Maceration', 'Lipodermatosclerosis', 'Hyperpigmentation', 'Crepitus', 'Dusky / necrotic patches'], { redFlags: ['Crepitus', 'Dusky / necrotic patches', 'Erythema > 2 cm (cellulitis)'] }),
    sel('wound_undermining', 'Undermining / tunnelling', ['None', 'Present']),
    sel('wound_tenderness', 'Tenderness', ['Non-tender', 'Tender', 'Exquisitely tender / out of proportion'], { redFlags: ['Exquisitely tender / out of proportion'] }),
    sel('wound_infection', 'Infection signs', ['None', 'Local (redness, warmth, pus)', 'Spreading', 'Systemic (fever, tachycardia)'], { redFlags: ['Spreading', 'Systemic (fever, tachycardia)'] }),
    sel('wound_photo', 'Clinical photograph taken', ['Yes', 'No']),
    // Specialty audit batch 3: TIMERS (Atkin 2019), the IWII 2022 infection continuum, probe-to-bone and the 4-week healing check.
    // Acute or chronic first (src/data/woundClassification.ts); the aetiology list then offers that kind's causes.
    // The aetiology labels are matched by differentials.ts and differentialsGenSurg.ts: keep them as they are.
    sel('wound_chronicity', 'Classification', WOUND_CHRONICITIES.map(c => c.label),
      { hint: 'Acute: injury, burn, surgical or acute infective wound. Chronic: failing to heal in about 4–6 weeks, usually from an underlying disease.' }),
    sel('wound_aetiology', 'Working aetiology', WOUND_AETIOLOGY_OPTIONS, {
      optionsIf: { q: 'wound_chronicity', options: { Acute: [...ACUTE_AETIOLOGIES, 'Unknown', NE], Chronic: [...CHRONIC_AETIOLOGIES, 'Unknown', NE] } },
    }),
    num('wound_granulation_pct', 'Granulation tissue', '%'),
    num('wound_slough_pct', 'Slough', '%'),
    num('wound_necrotic_pct', 'Necrotic tissue / eschar', '%'),
    num('wound_epithelial_pct', 'Epithelium', '%'),
    sel('wound_iwii', 'Infection continuum (IWII 2022)', ['No infection / contamination only', 'Local covert (delayed healing, friable or hypergranulation, pocketing)', 'Local overt (erythema, warmth, swelling, pus, new pain, odour)',
      'Spreading (extending erythema, lymphangitis, crepitus)', 'Systemic (sepsis)'], { redFlags: ['Spreading (extending erythema, lymphangitis, crepitus)', 'Systemic (sepsis)'] }),
    sel('wound_ptb', 'Probe-to-bone (sterile metal probe)', ['Negative', 'Positive'], { redFlags: ['Positive'] }),
    num('wound_tunnel_cm', 'Deepest undermining / tunnel', 'cm'),
    sel('wound_moisture', 'Moisture balance', ['Dry / desiccated', 'Balanced', 'Wet / macerated edges']),
    sel('wound_edge_advancing', 'Edge', ['Advancing (new epithelium)', 'Static / rolled, not advancing']),
    sel('wound_biofilm', 'Biofilm suspected (slimy film that reforms within 24–48 h; stalled despite good care)', ['No', 'Yes']),
    sel('wound_area_change', 'Area change over the last 4 weeks', ['Not known (first visit)', 'Reduced by 40% or more', 'Reduced by under 40%', 'Same or larger']),
  ] },
  local_lump: { id: 'local_lump', title: 'Lump / swelling examination', questions: [
    num('lump_size_l', 'Size (length)', 'cm'), num('lump_size_w', 'Size (width)', 'cm'),
    sel('lump_shape', 'Shape', ['Round', 'Oval', 'Lobulated', 'Irregular']),
    sel('lump_surface', 'Surface', ['Smooth', 'Lobulated', 'Nodular', 'Irregular']),
    sel('lump_edge', 'Edge', ['Well defined', 'Ill defined']),
    sel('lump_consistency', 'Consistency', ['Soft', 'Firm', 'Rubbery', 'Hard', 'Cystic', 'Bony hard', 'Variable']),
    sel('lump_tender', 'Tenderness', ['Non-tender', 'Tender']),
    sel('lump_warm', 'Temperature', ['Normal', 'Warm']),
    sel('lump_fluctuation', 'Fluctuation', ['Absent', 'Present']),
    sel('lump_transillumination', 'Transillumination', ['Negative', 'Positive', 'Not applicable']),
    sel('lump_pulsation', 'Pulsatility', ['None', 'Transmitted', 'Expansile'], { redFlags: ['Expansile'] }),
    sel('lump_compressibility', 'Compressible / reducible', ['No', 'Compressible', 'Reducible', 'Cough impulse']),
    sel('lump_mobility', 'Mobility / fixity', ['Mobile', 'Fixed to skin', 'Fixed to deep structures', 'Mobile in one plane only']),
    sel('lump_skin', 'Overlying skin', ['Normal', 'Punctum present', 'Red', 'Tethered', 'Ulcerated', 'Dilated veins'], { redFlags: ['Ulcerated', 'Tethered'] }),
    sel('lump_slip', 'Slip sign', ['Positive', 'Negative', 'Not applicable']),
  ] },
  local_skin_lesion: { id: 'local_skin_lesion', title: 'Skin lesion (ABCDE)', questions: [
    num('lesion_diameter', 'Diameter', 'mm'),
    sel('lesion_asymmetry', 'Asymmetry', ['Symmetrical', 'Asymmetrical'], { redFlags: ['Asymmetrical'] }),
    sel('lesion_border', 'Border', ['Regular', 'Irregular / notched'], { redFlags: ['Irregular / notched'] }),
    sel('lesion_colour_var', 'Colour', ['Uniform', 'Variegated (several colours)'], { redFlags: ['Variegated (several colours)'] }),
    sel('lesion_surface', 'Surface', ['Smooth', 'Scaly', 'Crusted', 'Ulcerated', 'Pearly with telangiectasia', 'Verrucous', 'Bleeding']),
    sel('lesion_satellites', 'Satellite lesions', ['None', 'Present'], { redFlags: ['Present'] }),
    // Acral / nodular melanoma do not follow ABCDE: EFG (elevated, firm, growing) and the nail signs.
    sel('lesion_efg', 'Elevated, firm and growing (EFG)', ['No', 'Yes'], { redFlags: ['Yes'] }),
    sel('lesion_site_type', 'Site type', ['Sun-exposed skin', 'Sole / palm (acral)', 'Nail unit (subungual)', 'Mucosa', 'In a scar or chronic wound', 'Other skin']),
    sel('lesion_nail_signs', 'Nail unit', ['Not applicable', 'Longitudinal streak under 3 mm, uniform', 'Streak over 3 mm, irregular or widening', 'Pigment on the nail fold (Hutchinson sign)', 'Nail destruction / mass'], { redFlags: ['Streak over 3 mm, irregular or widening', 'Pigment on the nail fold (Hutchinson sign)', 'Nail destruction / mass'] }),
    sel('lesion_margins', 'Clinical margins', ['Well defined', 'Ill defined']),
    sel('lesion_depth_feel', 'Depth / fixity', ['Superficial, mobile', 'Indurated plaque', 'Fixed to deep tissue']),
    sel('lesion_cafe_au_lait', 'Café-au-lait macules (6 or more over 15 mm in an adult, 5 mm in a child) / axillary freckling', ['No', 'Yes']),
    sel('lesion_dermoscopy', 'Dermoscopy', ['Not available / not done', 'Benign pattern', 'Parallel ridge pattern (acral — suspicious)', 'Atypical network / blue-white veil / irregular dots', 'Arborising vessels (BCC)', 'Uncertain']),
  ] },
  local_burn: { id: 'local_burn', title: 'Burn examination', questions: [
    num('tbsa_percent', 'TBSA burned (Lund–Browder or rule of nines)', '%'),
    sel('burn_depth', 'Predominant depth', ['Superficial (epidermal)', 'Superficial partial thickness', 'Deep partial thickness', 'Full thickness', 'Mixed']),
    multi('burn_areas', 'Special areas involved', ['Face', 'Hands', 'Feet', 'Perineum / genitalia', 'Major joints', 'Circumferential limb', 'Circumferential chest', 'None']),
    sel('burn_circumferential_perfusion', 'Distal perfusion beyond circumferential burn', ['Not applicable', 'Good', 'Compromised'], { redFlags: ['Compromised'] }),
    sel('burn_wound_state', 'Wound state', ['Clean', 'Blisters intact', 'Sloughy', 'Infected', 'Eschar', 'Granulating', 'Healed']),
    sel('burn_entry_exit', 'Electrical entry / exit wounds', ['Not applicable', 'Present', 'None found']),
    // Specialty audit batch 3 (ISBI 2016 / 2018; ABA; ATLS 10th): bedside depth signs, eyes, compartments, abdominal compartment, escharotomy, burn wound infection.
    sel('burn_depth_signs', 'Depth signs (worst area)', ['Red, blanches, painful (superficial)', 'Blisters, pink moist base, brisk refill, painful (superficial partial)',
      'Dry, blotchy red / white, sluggish or absent refill, reduced sensation (deep partial)', 'White / brown / black leathery, no refill, insensate (full thickness)']),
    sel('burn_eye', 'Eyes / eyelids', ['Not involved', 'Eyelid burn', 'Corneal injury suspected (fluorescein)'], { redFlags: ['Corneal injury suspected (fluorescein)'] }),
    sel('burn_compartment', 'Compartments of burned limbs', ['Soft', 'Tense / pain on passive stretch'], { redFlags: ['Tense / pain on passive stretch'] }),
    sel('burn_abdomen', 'Abdomen (major burn)', ['Soft', 'Tense, with rising airway pressures or falling urine output'], { redFlags: ['Tense, with rising airway pressures or falling urine output'] }),
    sel('burn_escharotomy', 'Escharotomy', ['Not needed', 'Needed — not yet done', 'Done'], { redFlags: ['Needed — not yet done'] }),
    multi('burn_infection_signs', 'Burn wound infection signs', ['None', 'Conversion to a deeper burn', 'Green / foul exudate', 'Cellulitis around the burn', 'Early eschar separation', 'Black / violaceous spots in the wound'],
      { redFlags: ['Conversion to a deeper burn', 'Cellulitis around the burn', 'Black / violaceous spots in the wound'] }),
  ] },
  local_hand: { id: 'local_hand', title: 'Hand examination', questions: [
    sel('hand_cascade', 'Resting posture / finger cascade', ['Normal cascade', 'Finger held extended (flexor tendon cut)', 'Finger held flexed', 'Claw', 'Mallet finger', 'Boutonnière (PIP flexed, DIP hyperextended)', 'Swan-neck (PIP hyperextended, DIP flexed)', 'Scissoring on making a fist (rotational malalignment)']),
    sel('hand_fdp', 'FDP (bend fingertip, middle joint held)', ['Intact all fingers', 'Absent in a finger', 'Not testable']),
    sel('hand_fds', 'FDS (bend middle joint, others held)', ['Intact all fingers', 'Absent in a finger', 'Not testable']),
    sel('hand_extensors', 'Extensors', ['Intact', 'Extensor lag', 'Not testable']),
    sel('hand_median', 'Median nerve (thumb opposition, index sensation)', ['Intact', 'Sensory loss', 'Motor loss', 'Both']),
    sel('hand_ulnar', 'Ulnar nerve (finger spread, little finger sensation)', ['Intact', 'Sensory loss', 'Motor loss', 'Both']),
    sel('hand_radial', 'Radial nerve (wrist / finger extension, first web sensation)', ['Intact', 'Sensory loss', 'Motor loss', 'Both']),
    sel('hand_digital_nerves', 'Digital nerves (2-point discrimination)', ['Intact', 'Reduced on one side of a digit', 'Absent']),
    sel('hand_perfusion', 'Digital perfusion (refill, colour, turgor)', ['All digits perfused', 'One or more digits poorly perfused', 'Avascular digit'], { redFlags: ['One or more digits poorly perfused', 'Avascular digit'] }),
    sel('hand_kanavel', 'Kanavel signs (flexor sheath infection)', ['None', 'Some present', 'All four present'], { redFlags: ['Some present', 'All four present'] }),
    sel('hand_bones', 'Bones / joints', ['Stable', 'Tender', 'Deformity', 'Rotational malalignment', 'Open fracture']),
    // Consultant hand examination (BSSH / BOAST hand standards; Elson, Bouvier, Froment, Finkelstein, Allen).
    multi('hand_deficit_digits', 'Digit(s) with a tendon or nerve deficit', ['Thumb', 'Index', 'Middle', 'Ring', 'Little']),
    sel('hand_fpl', 'FPL (bend the thumb tip, MCP held)', ['Intact', 'Absent', 'Not testable']),
    sel('hand_epl', 'EPL (lift the thumb off the table — retropulsion)', ['Intact', 'Absent', 'Not testable']),
    sel('hand_elson', 'Elson test (central slip: PIP flexed 90° over the table edge, resisted extension)', ['Negative — DIP stays floppy', 'Positive — DIP rigid (central slip divided)', 'Not testable'], { redFlags: ['Positive — DIP rigid (central slip divided)'] }),
    num('hand_2pd', 'Static two-point discrimination (worst digit)', 'mm'),
    sel('hand_allen', 'Allen test (wrist) / digital Allen', ['Normal — refills from both arteries', 'Radial-dependent (ulnar artery not filling)', 'Ulnar-dependent (radial artery not filling)', 'Digital artery not filling', 'Not done']),
    multi('hand_kanavel_signs', 'Kanavel signs present', ['Fusiform (sausage) swelling', 'Finger held flexed', 'Pain on passive extension', 'Tenderness along the flexor sheath', 'None']),
    sel('hand_infection_site', 'Site of infection', ['Not applicable', 'Nail fold (paronychia)', 'Pulp (felon)', 'Flexor sheath', 'Web space (collar-stud)', 'Thenar space', 'Midpalmar space', 'Dorsum of hand', 'Over a joint (septic joint)', 'Cellulitis only']),
    sel('hand_knuckle_wound', 'Wound over an MCP joint (knuckle)', ['No', 'Yes — skin only', 'Yes — into the joint / tendon (seen at exploration or on flexion)'], { redFlags: ['Yes — into the joint / tendon (seen at exploration or on flexion)'] }),
    sel('hand_injection_wound', 'Pinhole wound with swelling after a high-pressure injection', ['No', 'Yes'], { redFlags: ['Yes'] }),
    sel('hand_finkelstein', 'Finkelstein / Eichhoff test (first dorsal compartment)', ['Negative', 'Positive']),
    sel('hand_cmc_grind', 'Thumb CMC grind test', ['Negative', 'Positive']),
    sel('hand_snuffbox', 'Anatomical snuffbox / scaphoid tubercle tenderness', ['None', 'Tender']),
    sel('hand_cts_provocation', 'Carpal tunnel provocation (Tinel / Phalen / Durkan)', ['Negative', 'Positive']),
    sel('hand_ulnar_signs', 'Ulnar nerve signs', ['None', 'Froment sign', 'Wartenberg sign (little finger abducted)', 'Tinel at the cubital tunnel', 'Interosseous wasting', 'Several of these']),
    sel('hand_bouvier', 'Bouvier manoeuvre (claw hand)', ['Not applicable', 'Positive — claw corrects with MCP blocked', 'Negative — claw does not correct']),
    sel('hand_tabletop', 'Hueston tabletop test', ['Hand flat on the table', 'Cannot put the hand flat']),
    sel('hand_joint_stability', 'Joint stability', ['Stable', 'Collateral ligament laxity (e.g. thumb UCL)', 'Volar plate injury / hyperextension', 'Dislocated', 'Not testable']),
    sel('hand_compartments', 'Hand / forearm compartments', ['Soft', 'Tense', 'Pain on passive stretch (intrinsics / finger extension)'], { redFlags: ['Tense', 'Pain on passive stretch (intrinsics / finger extension)'] }),
  ] },
  local_scar: { id: 'local_scar', title: 'Scar / keloid examination', questions: [
    num('scar_length', 'Length', 'cm'), num('scar_height', 'Height', 'mm'),
    sel('scar_vascularity', 'Vascularity (VSS)', ['0 Normal', '1 Pink', '2 Red', '3 Purple']),
    sel('scar_pigmentation', 'Pigmentation (VSS)', ['0 Normal', '1 Hypopigmented', '2 Hyperpigmented']),
    sel('scar_pliability', 'Pliability (VSS)', ['0 Normal', '1 Supple', '2 Yielding', '3 Firm', '4 Banding', '5 Contracture']),
    sel('scar_vss_height', 'Height (VSS)', ['0 Flat', '1 < 2 mm', '2 2–5 mm', '3 > 5 mm']),
    sel('scar_border', 'Extends beyond the original wound', ['No', 'Yes']),
    sel('scar_range', 'Joint range limited', ['No', 'Yes', 'Not applicable']),
    sel('scar_ulcer', 'Ulceration within the scar', ['None', 'Present'], { redFlags: ['Present'] }),
    // POSAS 2.0 (Draaijers LJ et al. Plast Reconstr Surg 2004;113:1960-1965): totals of the six 1–10 items.
    num('scar_posas_observer', 'POSAS observer total (6–60)', ''),
    num('scar_posas_patient', 'POSAS patient total (6–60)', ''),
    sel('scar_itch_pain', 'Itch / pain in the scar', ['None', 'Itch', 'Pain', 'Both']),
    sel('scar_surface_features', 'Surface', ['Smooth', 'Shiny, tense, ridged (keloid)', 'Nodular', 'Infected sinus / cysts within']),
  ] },
  local_breast: { id: 'local_breast', title: 'Breast examination', questions: [
    sel('breast_inspection', 'Inspection', ['Symmetrical, normal', 'Asymmetry', 'Skin dimpling', 'Peau d’orange', 'Nipple retraction', 'Ulceration', 'Visible mass'], { redFlags: ['Skin dimpling', 'Peau d’orange', 'Nipple retraction', 'Ulceration'] }),
    sel('breast_quadrant', 'Mass location', ['No mass', 'Upper outer', 'Upper inner', 'Lower outer', 'Lower inner', 'Retroareolar', 'Axillary tail']),
    num('breast_mass_size', 'Mass size', 'cm'),
    sel('breast_mass_character', 'Mass character', ['Not applicable', 'Mobile, smooth, rubbery', 'Hard, irregular', 'Fixed to skin', 'Fixed to chest wall', 'Fluctuant / tender'], { redFlags: ['Hard, irregular', 'Fixed to skin', 'Fixed to chest wall'] }),
    sel('breast_axilla', 'Axillary nodes', ['Not palpable', 'Mobile', 'Fixed / matted']),
    // Triple assessment (specialty audit batch 3; ABS / NICE NG12; RCR breast imaging and B-code reporting; AJCC 8th T4 features).
    sel('breast_p_score', 'Clinical examination grade', ['P1 — normal', 'P2 — benign', 'P3 — uncertain', 'P4 — suspicious', 'P5 — malignant'], { redFlags: ['P4 — suspicious', 'P5 — malignant'] }),
    sel('breast_skin_involvement', 'Skin / chest wall', ['None', 'Peau d’orange over part of the breast', 'Ulceration', 'Satellite skin nodules', 'Inflammatory (erythema over a third or more)', 'Fixed to the chest wall'],
      { redFlags: ['Peau d’orange over part of the breast', 'Ulceration', 'Satellite skin nodules', 'Inflammatory (erythema over a third or more)', 'Fixed to the chest wall'] }),
    sel('breast_discharge_exam', 'Nipple discharge on examination', ['None', 'Single duct, blood-stained', 'Single duct, clear', 'Multiple ducts']),
    sel('breast_supraclavicular', 'Supraclavicular nodes', ['Not palpable', 'Palpable'], { redFlags: ['Palpable'] }),
    sel('breast_other_side', 'Other breast and axilla', ['Normal', 'Abnormal']),
    multi('breast_mets_signs', 'Signs of spread', ['None', 'Hepatomegaly', 'Bone tenderness', 'Pleural effusion', 'Jaundice', 'Neurological signs'],
      { redFlags: ['Hepatomegaly', 'Bone tenderness', 'Pleural effusion', 'Jaundice', 'Neurological signs'] }),
    sel('breast_imaging', 'Imaging grade (U / M / BI-RADS)', ['Not done', '1–2 (normal / benign)', '3 (probably benign / indeterminate)', '4 (suspicious)', '5 (highly suspicious)'], { redFlags: ['4 (suspicious)', '5 (highly suspicious)'] }),
    sel('breast_core', 'Core biopsy (B code)', ['Not done', 'B1–B2 (normal / benign)', 'B3 (uncertain malignant potential)', 'B4 (suspicious)', 'B5 (malignant)'], { redFlags: ['B4 (suspicious)', 'B5 (malignant)'] }),
    sel('breast_receptors', 'Receptor status', ['Not known', 'ER / PR positive, HER2 negative', 'HER2 positive', 'Triple negative']),
  ] },
  limb_vascular: { id: 'limb_vascular', title: 'Limb vascular examination', questions: [
    sel('lv_colour', 'Colour', ['Normal', 'Pale', 'Cyanosed / dusky', 'Mottled', 'Black (gangrene)', 'Red'], { redFlags: ['Pale', 'Mottled', 'Black (gangrene)'] }),
    sel('lv_temp', 'Temperature', ['Warm', 'Cool', 'Cold']),
    sel('lv_cap_refill', 'Capillary refill', ['< 2 s', '2–3 s', '> 3 s']),
    sel('lv_pulses', 'Distal pulses', ['All palpable', 'Reduced', 'Absent — Doppler signal present', 'Absent — no Doppler signal'], { redFlags: ['Absent — no Doppler signal'] }),
    num('lv_abpi', 'ABPI (if measured)', ''),
    sel('lv_venous', 'Venous signs', ['None', 'Varicose veins', 'Haemosiderin staining', 'Lipodermatosclerosis', 'Venous eczema']),
    sel('lv_swelling', 'Swelling', ['None', 'Pitting oedema', 'Non-pitting (lymphoedema)', 'Calf swelling / tenderness']),
    sel('lv_compartments', 'Compartments', ['Soft', 'Tense', 'Pain on passive stretch'], { redFlags: ['Tense', 'Pain on passive stretch'] }),
  ] },
  limb_neuro: { id: 'limb_neuro', title: 'Limb neurological examination', questions: [
    sel('ln_sensation', 'Sensation', ['Intact', 'Reduced', 'Absent', 'Monofilament not felt (protective sensation lost)']),
    sel('ln_motor', 'Motor', ['Intact', 'Weak', 'Paralysed']),
    sel('ln_reflexes', 'Reflexes', ['Normal', 'Reduced', 'Absent']),
    sel('ln_foot_deformity', 'Foot deformity (Charcot, claw toes)', ['None', 'Present', 'Not applicable']),
    // Named nerve deficits that go with fractures and dislocations (specialty audit batch 2).
    multi('ln_named_nerve', 'Named nerve deficit', ['None', 'Axillary (deltoid, regimental badge)', 'Radial (wrist drop)', 'Anterior interosseous (cannot make an "OK" sign)', 'Median', 'Ulnar', 'Sciatic', 'Common peroneal (foot drop)', 'Tibial (sole numb)'],
      { redFlags: ['Axillary (deltoid, regimental badge)', 'Radial (wrist drop)', 'Anterior interosseous (cannot make an "OK" sign)', 'Median', 'Ulnar', 'Sciatic', 'Common peroneal (foot drop)', 'Tibial (sole numb)'] }),
  ] },
  pressure_area: { id: 'pressure_area', title: 'Pressure areas', questions: [
    sel('pa_stage', 'Pressure injury stage (NPIAP)', ['No pressure injury', 'Stage 1 — non-blanching erythema', 'Stage 2 — partial thickness', 'Stage 3 — full thickness skin', 'Stage 4 — exposed bone / tendon', 'Unstageable', 'Deep tissue injury']),
    multi('pa_sites', 'Sites', ['Sacrum', 'Ischium', 'Trochanter', 'Heels', 'Occiput', 'Elbows', 'Other']),
    sel('pa_continence', 'Continence', ['Continent', 'Urinary incontinence', 'Faecal incontinence', 'Both', 'Catheterised']),
    // Specialty audit batch 3 (EPUAP / NPIAP / PPPIA 2019; NICE CG179): risk score, device-related injury, and moisture damage told apart from pressure.
    num('pa_braden', 'Braden score (6–23; 18 or under = at risk)', ''),
    sel('pa_device', 'Medical device-related pressure injury', ['None', 'Cast / splint', 'Catheter / tubing', 'Oxygen mask / nasogastric tube', 'Other device']),
    sel('pa_moisture', 'Moisture-associated skin damage (diffuse, shiny, in skin folds or the perianal area, not over a bony point)', ['No', 'Yes']),
    sel('pa_heels', 'Heels', ['Intact', 'Non-blanching redness', 'Blister / deep tissue injury', 'Stable dry eschar']),
  ] },
  genital: { id: 'genital', title: 'Genitalia / perineum', questions: [
    sel('gen_inspection', 'Inspection', ['Normal', 'Swelling', 'Ulcer', 'Discharge', 'Necrosis / crepitus', 'Hypospadias', 'Other anomaly'], { redFlags: ['Necrosis / crepitus'] }),
    sel('gen_testes', 'Testes (if male)', ['Not applicable', 'Both normal', 'Swollen / tender', 'High-riding / horizontal lie', 'Undescended'], { redFlags: ['High-riding / horizontal lie'] }),
  ] },
};

/**
 * The sections above plus every condition template's examination section
 * (clerkingPlan/conditions) and the paediatric add-on's (shown for a child
 * under 16 only: engine.examSectionsFor).
 */
export const EXAM_SECTIONS: Record<string, ExamSection> = { ...BASE_EXAM_SECTIONS, ...ORTHO_EXAM_SECTIONS, ...GENSURG_EXAM_SECTIONS, ...MEDICINE_EXAM_SECTIONS, ...SPECIALTY_EXAM_SECTIONS, ...CONDITION_EXAMS, [PAEDIATRIC_ADDON.exam.id]: PAEDIATRIC_ADDON.exam };
