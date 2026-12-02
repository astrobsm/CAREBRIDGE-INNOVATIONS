/**
 * Combination rules: when complaints (and answers) occur together, a focused
 * section of questions a senior clinician would add — an ulcer with fever
 * needs a sepsis screen, a burn with a hoarse voice needs the airway
 * questions, a pressure sore with spasms needs the spinal cord history.
 *
 * Pure. Each rule names the complaints and answers that bring it in, and its
 * questions. The section is shown once ("Because Leg ulcer + Fever were
 * selected"), the clinician may dismiss it, and its answers are kept on every
 * complaint of the clerking like the patient-level answers (engine:
 * setSharedAnswer), so the summary, red flags and AI payload read them.
 * Question ids start with "cx_" and never collide with a module's.
 */
import type { ComplaintEntry, QuestionModule } from './types';
import { COMPLAINT_BY_ID } from './complaints';

const YNU = ['Yes', 'No', 'Unknown'];

type Entry = Pick<ComplaintEntry, 'complaintId' | 'label' | 'answers' | 'dismissedCombos'>;

/** What the rules look at. */
export interface ComboState {
  /** Complaint id → its label in this clerking. */
  complaints: Map<string, string>;
  /** Every answer given for a question, across all the complaints. */
  values: (qid: string) => string[];
  temperature: number | null;
}

export interface CombinationRule {
  id: string;
  title: string;
  /** The parts that bring it in ("Leg ulcer", "fever"), or null when it does not apply. */
  when: (s: ComboState) => string[] | null;
  module: QuestionModule;
  /** One line telling the clinician why the section matters. */
  why: string;
}

// ── Families of complaints ─────────────────────────────────────────────────

const hasModule = (id: string, ...mods: string[]) => (COMPLAINT_BY_ID[id]?.modules ?? []).some(m => mods.includes(m));
const allIds = () => Object.keys(COMPLAINT_BY_ID);
const lazy = (f: () => string[]) => { let v: string[] | null = null; return () => (v ??= f()); };

/** Open and chronic wounds and ulcers (anything clerked with the wound modules), and soft-tissue infection. */
const WOUNDS = lazy(() => [...allIds().filter(id => hasModule(id, 'wound_ulcer', 'wound_hx')),
  'acute_wound', 'animal_bite', 'skin_loss', 'cellulitis', 'abscess', 'hand_infection', 'fight_bite', 'cond_necrotising_soft_tissue_infection', 'cond_hidradenitis']);
const CHRONIC_WOUNDS = lazy(() => allIds().filter(id => hasModule(id, 'wound_hx') || ['chronic_ulcer', 'leg_ulcer', 'foot_ulcer', 'pressure_sore', 'cond_atypical_ulcer', 'cond_venous_leg_ulcer', 'ulcer_in_scar'].includes(id)));
const LEG_ULCERS = ['leg_ulcer', 'chronic_ulcer', 'cond_venous_leg_ulcer', 'foot_ulcer'];
const DIABETIC_FOOT = ['foot_ulcer', 'hot_diabetic_foot'];
const ACUTE_BURNS = ['burn', 'flame_burn', 'child_burn', 'chemical_burn', 'electrical_burn', 'smoke_inhalation'];
const BREATHING = ['breathlessness', 'sudden_breathlessness', 'chronic_breathlessness', 'noisy_breathing', 'hoarseness', 'cough', 'smoke_inhalation', 'child_breathing', 'asthma_attack', 'choking'];
const FEVERS = ['fever', 'fever_malaria', 'severe_febrile', 'fever_prolonged', 'fever_bleeding', 'fever_rash', 'postop_fever', 'child_fever', 'unwell_sepsis', 'postpartum_fever', 'sick_newborn'];
const LUMPS = lazy(() => [...allIds().filter(id => COMPLAINT_BY_ID[id].system === 'Lumps & skin lesions'),
  'breast_lump', 'lymph_nodes_general', 'testis_lump', 'scrotal_swelling', 'bone_swelling', 'abdominal_lump', 'hand_lump', 'thyroid', 'cond_lipoma_cyst', 'cond_malignancy', 'advanced_breast', 'cancer_suspected']);
const INJURIES = ['acute_wound', 'hand_injury', 'finger_injury', 'limb_injury', 'upper_limb_injury', 'lower_limb_injury', 'animal_bite', 'fight_bite', 'skin_loss',
  'facial_injury', 'crush_injury', 'open_fracture_injury', 'gunshot', 'rta', 'major_trauma', 'self_harm'];
const NEURO_DEFICIT = ['numbness', 'limb_weakness', 'weak_grip', 'hand_numbness', 'facial_palsy'];
const ABDO_PAIN = ['abdominal_pain', 'acute_abdomen', 'rif_pain', 'ruq_pain', 'epigastric_pain', 'lif_pain', 'child_abdomen', 'postop_abdomen', 'bowel_obstruction', 'irreducible_hernia', 'abdominal_swelling'];
const SOB = ['breathlessness', 'sudden_breathlessness', 'chronic_breathlessness', 'heart_failure_symptoms', 'haemoptysis'];
const JAUNDICE = ['jaundice', 'liver_disease', 'ruq_pain', 'cond_obstructive_jaundice'];
const HEAD = ['headache', 'confusion', 'seizure', 'child_convulsion', 'severe_febrile'];
const GI_BLEEDS = ['gi_bleed', 'upper_gi_bleed', 'rectal_bleeding', 'vaginal_bleeding', 'postpartum_bleeding', 'late_pregnancy_bleeding'];
const FAINT = ['syncope', 'dizziness', 'weakness', 'pallor'];
const JOINTS = ['joint_pain', 'knee_pain', 'hip_pain', 'shoulder_pain', 'hot_joint', 'child_limp', 'inflammatory_arthritis', 'arthroplasty_problem'];
const BACK = ['back_pain', 'neck_pain'];
const URINARY = ['dysuria', 'haematuria', 'urinary_retention', 'luts', 'renal_colic', 'reduced_urine', 'poor_stream_stricture'];

// ── Helpers ────────────────────────────────────────────────────────────────

/** The label of the first chosen complaint in the list. */
function pick(s: ComboState, ids: string[]): string | null {
  for (const [id, label] of s.complaints) if (ids.includes(id)) return label;
  return null;
}
const answered = (s: ComboState, qid: string, ...vals: string[]) => s.values(qid).some(v => (vals.length ? vals.includes(v) : v !== 'Unknown' && v !== 'None' && v !== 'No'));

/** Fever: a fever complaint, a fever answer, or a temperature of 38 °C or more. */
function fever(s: ComboState): string | null {
  const c = pick(s, FEVERS);
  if (c) return c;
  if (s.temperature != null && s.temperature >= 38) return `temperature ${s.temperature} °C`;
  if (answered(s, 'fever_pattern', 'Continuous', 'Intermittent', 'Evening rises', 'With chills / rigors') || answered(s, 'fever_measured', '38.1–39.0 °C', '39.1–40.0 °C', '> 40 °C')
    || answered(s, 'wh_infection', 'Fever / chills') || answered(s, 'cm_fever', '37.5–38.4 °C', '38.5 °C or more', 'Felt hot, not measured')
    || answered(s, 'lump_constitutional_which', 'Fever')) return 'fever (from the answers)';
  return null;
}
const both = (a: string | null, b: string | null) => (a && b ? [a, b] : null);

// ── Rules ──────────────────────────────────────────────────────────────────

export const COMBINATIONS: CombinationRule[] = [
  {
    id: 'wound_sepsis', title: 'Infection and sepsis screen',
    why: 'A wound with fever: look for sepsis and necrotising infection before anything else.',
    when: s => both(pick(s, WOUNDS()), fever(s)),
    module: { id: 'cx_wound_sepsis', title: 'Infection and sepsis screen', questions: [
      { id: 'cx_ws_rigors', label: 'Rigors (shaking chills)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_ws_confusion', label: 'New confusion or drowsiness', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_ws_urine', label: 'Urine in the last 12 hours', type: 'select', options: ['Normal', 'Reduced', 'None', 'Unknown'], redFlags: ['None'] },
      { id: 'cx_ws_spread', label: 'Redness spreading', type: 'select', options: ['No', 'Slowly (over days)', 'Rapidly (over hours) — mark the edge', 'Unknown'], redFlags: ['Rapidly (over hours) — mark the edge'] },
      { id: 'cx_ws_nsti', label: 'Crackling under the skin, blisters, dusky / grey or numb skin over the infection', type: 'select', options: YNU, redFlags: ['Yes'],
        hint: 'Necrotising soft-tissue infection: urgent surgical debridement.' },
      { id: 'cx_ws_pain', label: 'Pain much worse than the wound looks', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_ws_intake', label: 'Vomiting, diarrhoea or unable to eat and drink', type: 'select', options: YNU },
      { id: 'cx_ws_antibiotics', label: 'Antibiotics in the last 2 weeks', type: 'select', options: ['None', 'Oral', 'Injection', 'Unknown'] },
    ] },
  },
  {
    id: 'burn_inhalation', title: 'Inhalation injury and airway',
    why: 'A burn with breathing symptoms or smoke exposure: the airway can close within hours.',
    when: s => {
      const burn = pick(s, ACUTE_BURNS);
      if (!burn) return null;
      const breath = pick(s, BREATHING.filter(id => !ACUTE_BURNS.includes(id) || id === 'smoke_inhalation').filter(id => s.complaints.get(id) !== burn))
        ?? (answered(s, 'burn_enclosed', 'Yes') ? 'enclosed space / smoke' : answered(s, 'burn_inhalation', 'Yes') ? 'hoarse voice / sooty sputum' : answered(s, 'burn_co_symptoms', 'Yes') ? 'carbon monoxide symptoms' : null);
      return both(burn, breath);
    },
    module: { id: 'cx_burn_inhalation', title: 'Inhalation injury and airway', questions: [
      { id: 'cx_bi_voice', label: 'Voice change / hoarseness since the fire', type: 'select', options: YNU, redFlags: ['Yes'],
        hint: 'Any of these: senior anaesthetic review now — early intubation before swelling closes the airway.' },
      { id: 'cx_bi_stridor', label: 'Noisy breathing (stridor) or drooling', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bi_swallow', label: 'Difficulty or pain on swallowing', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bi_soot', label: 'Soot in the mouth or nose, or black sputum', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bi_face', label: 'Burns to the face, lips or neck; singed nasal hair or eyebrows', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bi_trapped', label: 'Time trapped in smoke', type: 'select', options: ['Not trapped', 'Under 5 minutes', '5–15 minutes', 'Over 15 minutes', 'Unknown'], redFlags: ['Over 15 minutes'] },
      { id: 'cx_bi_cough', label: 'Cough or wheeze since the fire', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'venous_lymphatic', title: 'Venous and lymphatic assessment',
    why: 'A leg ulcer with a swollen leg: venous disease, lymphoedema or a past clot, and whether compression is safe.',
    when: s => both(pick(s, LEG_ULCERS), pick(s, ['leg_swelling', 'lymphoedema', 'varicose_veins'])
      ?? (answered(s, 'vasc_swelling', 'Pitting', 'Non-pitting', 'Firm / woody') ? 'leg swelling (from the answers)' : null)),
    module: { id: 'cx_venous_lymphatic', title: 'Venous and lymphatic assessment', questions: [
      { id: 'cx_vl_varicose', label: 'Varicose veins', type: 'select', options: ['No', 'Yes — untreated', 'Yes — treated (surgery / injection)', 'Unknown'] },
      { id: 'cx_vl_dvt', label: 'Previous DVT / leg clot, or a fracture or operation on this leg', type: 'select', options: YNU },
      { id: 'cx_vl_pattern', label: 'Swelling pattern', type: 'select', options: ['Worse by evening, better overnight', 'There all the time', 'Started in the toes / foot and spread up', 'Unknown'] },
      { id: 'cx_vl_skin', label: 'Skin of the lower leg', type: 'multiselect', options: ['Normal', 'Brown staining', 'Eczema / itch', 'Hard, tight skin (lipodermatosclerosis)', 'White scarred patches (atrophie blanche)', 'Thick warty skin, deep folds', 'Unknown'] },
      { id: 'cx_vl_compression', label: 'Compression tried', type: 'select', options: ['Never', 'Tolerated', 'Not tolerated (pain)', 'Unknown'] },
      { id: 'cx_vl_abpi', label: 'ABPI / Doppler', type: 'select', options: ['Not done', '0.8–1.3 (compression safe)', '0.5–0.8 (reduced compression only)', 'Under 0.5 (no compression — vascular review)', 'Over 1.3 (calcified — toe pressures)'],
        redFlags: ['Under 0.5 (no compression — vascular review)'], hint: 'Check the ABPI before any compression.' },
      { id: 'cx_vl_podo', label: 'Barefoot farming on red clay soil, or from a filariasis area', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'diabetic_foot_deep', title: 'Deep foot infection / osteomyelitis',
    why: 'A diabetic foot with fever or swelling: deep infection and osteomyelitis decide antibiotics and surgery.',
    when: s => both(pick(s, DIABETIC_FOOT), fever(s) ?? pick(s, ['leg_swelling', 'cellulitis', 'gangrene'])
      ?? (answered(s, 'wh_infection', 'Swelling / warmth', 'Spreading redness') ? 'swelling / spreading redness (from the answers)' : null)),
    module: { id: 'cx_diabetic_foot_deep', title: 'Deep foot infection / osteomyelitis', questions: [
      { id: 'cx_df_probe', label: 'Probe reaches bone, or bone visible', type: 'select', options: ['Yes', 'No', 'Not yet examined'], redFlags: ['Yes'], hint: 'A positive probe-to-bone test makes osteomyelitis likely.' },
      { id: 'cx_df_duration', label: 'Ulcer open over 30 days, or recurrent at the same site', type: 'select', options: YNU },
      { id: 'cx_df_swollen', label: 'Whole foot swollen, red or hot', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_df_gas', label: 'Crackling under the skin, gas or a foul smell', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_df_sugar', label: 'Blood sugars out of control since the infection', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_df_previous', label: 'Previous osteomyelitis or amputation in this foot', type: 'select', options: YNU },
      { id: 'cx_df_xray', label: 'Foot X-ray', type: 'select', options: ['Not done', 'Normal', 'Bone destruction / periosteal reaction', 'Gas in the tissues', 'Charcot changes'],
        redFlags: ['Bone destruction / periosteal reaction', 'Gas in the tissues'] },
    ] },
  },
  {
    id: 'lump_malignancy', title: 'Malignancy and constitutional symptoms',
    why: 'A lump with weight loss, night sweats or fever: lymphoma, metastasis and TB must be excluded.',
    when: s => both(pick(s, LUMPS()), pick(s, ['weight_loss', 'night_sweats', 'fever_prolonged'])
      ?? (answered(s, 'lump_constitutional', 'Yes') ? 'weight loss / night sweats (from the answers)' : answered(s, 'gi_weight', 'Loss > 5 % in 6 months') ? 'weight loss (from the answers)' : null)),
    module: { id: 'cx_lump_malignancy', title: 'Malignancy and constitutional symptoms', questions: [
      { id: 'cx_lm_weight', label: 'Weight lost', type: 'select', options: ['None', 'Under 5% (a little)', '5–10% in 6 months', 'Over 10% / clothes now loose', 'Unknown'], redFlags: ['5–10% in 6 months', 'Over 10% / clothes now loose'] },
      { id: 'cx_lm_sweats', label: 'Drenching night sweats (changing the sheets)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_lm_fever', label: 'Unexplained fevers', type: 'select', options: YNU },
      { id: 'cx_lm_itch', label: 'Itching all over', type: 'select', options: YNU },
      { id: 'cx_lm_nodes', label: 'Lumps in the neck, armpits or groins', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_lm_spread', label: 'Cough or coughing blood, bone pain, jaundice, headache or a swollen abdomen', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_lm_tb', label: 'TB contact or previous TB', type: 'select', options: YNU },
      { id: 'cx_lm_cancer', label: 'Previous cancer', type: 'select', options: ['No', 'Yes (type in the notes)', 'Unknown'] },
    ] },
  },
  {
    id: 'nerve_tendon', title: 'Nerve, tendon and circulation beyond the injury',
    why: 'An injury with numbness or weakness: a cut nerve or tendon needs exploration and repair.',
    when: s => both(pick(s, INJURIES), pick(s, NEURO_DEFICIT)
      ?? (answered(s, 'injury_numbness', 'Yes') ? 'numbness (from the answers)' : answered(s, 'injury_weakness', 'Yes') ? 'weakness (from the answers)'
        : answered(s, 'ot_nv_symptoms', 'Numbness / pins and needles', 'Weakness (cannot move fingers / toes)') ? 'numbness / weakness (from the answers)' : null)),
    module: { id: 'cx_nerve_tendon', title: 'Nerve, tendon and circulation beyond the injury', questions: [
      { id: 'cx_nt_numb', label: 'Where it is numb', type: 'multiselect', options: ['None', 'Thumb', 'Index finger', 'Middle finger', 'Ring finger', 'Little finger', 'One side of a finger only',
        'Back of the hand / thumb web', 'Foot / toes', 'Face (cheek / lip)', 'Unknown'] },
      { id: 'cx_nt_fdp', label: 'Can bend the tip of each finger and the thumb (FDP / FPL)', type: 'select', options: ['Yes — all', 'No — one or more', 'Not applicable', 'Unknown'], redFlags: ['No — one or more'] },
      { id: 'cx_nt_fds', label: 'Can bend the middle joint with the other fingers held straight (FDS)', type: 'select', options: ['Yes — all', 'No — one or more', 'Not applicable', 'Unknown'], redFlags: ['No — one or more'] },
      { id: 'cx_nt_extend', label: 'Can straighten the fingers, thumb and wrist fully', type: 'select', options: ['Yes', 'No — drooping finger / mallet / wrist drop', 'Not applicable', 'Unknown'],
        redFlags: ['No — drooping finger / mallet / wrist drop'] },
      { id: 'cx_nt_cascade', label: 'A finger lies straighter than the others at rest (lost cascade)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_nt_perfusion', label: 'Finger or limb beyond the injury pale, cold or slow to pink up', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_nt_facial', label: 'Cannot close the eye, raise the eyebrow or smile on the injured side', type: 'select', options: ['No', 'Yes', 'Not a facial injury'], redFlags: ['Yes'] },
      { id: 'cx_nt_depth', label: 'Cut by glass, knife or machete deep enough to see fat or deeper', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'wound_nutrition', title: 'Nutrition for wound healing',
    why: 'A chronic wound with weight loss or poor eating will not heal until nutrition is corrected.',
    when: s => both(pick(s, CHRONIC_WOUNDS()), pick(s, ['weight_loss', 'child_malnutrition'])
      ?? (answered(s, 'wh_nutrition', 'Eating less than half of usual', 'Weight loss over 5% in 3 months') ? 'poor eating / weight loss (from the answers)'
        : answered(s, 'aggravating', 'Poor eating') ? 'poor eating (from the answers)' : answered(s, 'gi_appetite', 'Reduced', 'Lost') ? 'poor appetite (from the answers)' : null)),
    module: { id: 'cx_wound_nutrition', title: 'Nutrition for wound healing', questions: [
      { id: 'cx_nu_weight', label: 'Weight lost in the last 3–6 months', type: 'select', options: ['None', 'Under 5%', '5–10%', 'Over 10%', 'Unknown'], redFlags: ['Over 10%'] },
      { id: 'cx_nu_meals', label: 'Meals a day', type: 'select', options: ['3 or more', '2', '1 or less', 'Unknown'], redFlags: ['1 or less'] },
      { id: 'cx_nu_protein', label: 'Protein foods (meat, fish, egg, beans, milk)', type: 'select', options: ['Every day', 'A few times a week', 'Rarely / cannot afford', 'Unknown'], redFlags: ['Rarely / cannot afford'] },
      { id: 'cx_nu_barrier', label: 'What stops eating', type: 'multiselect', options: ['Nothing', 'Poor appetite', 'Nausea / vomiting', 'Teeth, mouth or swallowing', 'Cannot afford food', 'Needs help to eat', 'Low mood', 'Unknown'] },
      { id: 'cx_nu_supplements', label: 'Oral nutritional supplements', type: 'select', options: ['None', 'Sometimes', 'Daily', 'Unknown'] },
      { id: 'cx_nu_oedema', label: 'Swelling of the feet or face (low protein)', type: 'select', options: YNU, redFlags: ['Yes'] },
    ] },
  },
  {
    id: 'spinal_neurology', title: 'Spinal cord injury / neurology',
    why: 'A pressure sore with spasms, contractures or paralysis: the cause decides whether it can heal and whether a flap will hold.',
    when: s => both(pick(s, ['pressure_sore']), pick(s, ['spinal_injury', 'limb_weakness', 'stroke_symptoms', 'numbness'])
      ?? (answered(s, 'pi_spasticity', 'Yes') ? 'spasms / contractures' : answered(s, 'pi_cause', 'Spinal cord injury', 'Stroke') ? `${s.values('pi_cause').find(v => v === 'Spinal cord injury' || v === 'Stroke')!.toLowerCase()} (from the answers)`
        : answered(s, 'aggravating', 'Spasms') ? 'spasms (from the answers)' : null)),
    module: { id: 'cx_spinal_neurology', title: 'Spinal cord injury / neurology', questions: [
      { id: 'cx_sn_cause', label: 'Neurological cause', type: 'select', options: ['Spinal cord injury', 'Stroke', 'Spina bifida', 'Transverse myelitis / multiple sclerosis', "Spinal TB (Pott's disease)", 'Other', 'Unknown'] },
      { id: 'cx_sn_level', label: 'Level of the spinal injury', type: 'select', options: ['Cervical (neck)', 'Thoracic — T6 or above', 'Thoracic — below T6', 'Lumbar', 'Unknown'],
        showIf: { q: 'cx_sn_cause', in: ['Spinal cord injury', 'Spina bifida', 'Transverse myelitis / multiple sclerosis', "Spinal TB (Pott's disease)"] } },
      { id: 'cx_sn_complete', label: 'Feeling or movement below the level', type: 'select', options: ['None (complete)', 'Some (incomplete)', 'Unknown'] },
      { id: 'cx_sn_since', label: 'Time since the injury / stroke', type: 'select', options: ['Under 3 months', '3–12 months', '1–5 years', 'Over 5 years', 'Unknown'] },
      { id: 'cx_sn_dysreflexia', label: 'Pounding headache, sweating or flushing above the injury (autonomic dysreflexia)', type: 'select', options: YNU, redFlags: ['Yes'],
        hint: 'Injury at T6 or above: sit up, find the trigger (full bladder, constipation, the sore) and treat the blood pressure.' },
      { id: 'cx_sn_bladder', label: 'Bladder', type: 'select', options: ['Passes urine normally', 'Intermittent catheter', 'Indwelling catheter', 'Suprapubic catheter', 'Incontinent, no device', 'Unknown'] },
      { id: 'cx_sn_bowel', label: 'Bowels', type: 'select', options: ['Regular programme', 'Irregular / constipated', 'Faecal incontinence', 'Unknown'], redFlags: ['Faecal incontinence'] },
      { id: 'cx_sn_spasm_drugs', label: 'Spasm treatment', type: 'multiselect', options: ['None', 'Baclofen', 'Diazepam', 'Tizanidine', 'Botulinum toxin', 'Unknown'] },
      { id: 'cx_sn_contracture', label: 'Hip or knee contractures that stop lying flat or sitting well', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_sn_seating', label: 'Wheelchair and cushion', type: 'select', options: ['Not a wheelchair user', 'Wheelchair with a pressure-relieving cushion', 'Wheelchair, no or an ordinary cushion', 'Unknown'],
        redFlags: ['Wheelchair, no or an ordinary cushion'] },
    ] },
  },
  {
    id: 'bowel_obstruction', title: 'Bowel obstruction',
    why: 'Abdominal pain with vomiting and distension: obstruction until shown otherwise — and is it strangulated?',
    when: s => {
      const pain = pick(s, ABDO_PAIN);
      const vomit = pick(s, ['vomiting']) ?? (answered(s, 'gi_vomiting', 'Food', 'Bile (green)', 'Faeculent', 'Blood / coffee grounds') || answered(s, 'ca_vomit', 'Milk / food', 'Green (bile)') ? 'vomiting (from the answers)' : null);
      const distended = pick(s, ['abdominal_swelling']) ?? (answered(s, 'gi_distension', 'Yes') || answered(s, 'gs_distension', 'Gradually over days', 'Rapidly over hours') ? 'distension (from the answers)' : null);
      if (!pain || !vomit || !distended) return null;
      return [...new Set([pain, vomit, distended])];
    },
    module: { id: 'cx_bowel_obstruction', title: 'Bowel obstruction', questions: [
      { id: 'cx_bo_flatus', label: 'Passing wind', type: 'select', options: ['Yes', 'Not for under 24 hours', 'Not for over 24 hours', 'Unknown'], redFlags: ['Not for over 24 hours'] },
      { id: 'cx_bo_stool', label: 'Bowels last opened', type: 'select', options: ['Today', '1–2 days ago', '3 or more days ago', 'Unknown'] },
      { id: 'cx_bo_vomit', label: 'Vomit', type: 'select', options: ['Food', 'Bile (green)', 'Faeculent (brown, smells of stool)', 'Unknown'], redFlags: ['Bile (green)', 'Faeculent (brown, smells of stool)'] },
      { id: 'cx_bo_constant', label: 'Colicky pain has become constant', type: 'select', options: YNU, redFlags: ['Yes'], hint: 'Constant pain, fever or tachycardia: strangulation — theatre.' },
      { id: 'cx_bo_surgery', label: 'Previous abdominal operation (adhesions)', type: 'select', options: ['None', 'Yes', 'Unknown'] },
      { id: 'cx_bo_hernia', label: 'Painful lump in the groin, at the umbilicus or in a scar', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bo_tumour', label: 'Weight loss or change in bowel habit before this', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bo_typhoid', label: 'Fever for over a week before the pain (typhoid perforation)', type: 'select', options: YNU, redFlags: ['Yes'] },
    ] },
  },
  {
    id: 'chest_pain_breathless', title: 'Chest pain with breathlessness',
    why: 'Chest pain with breathlessness: acute coronary syndrome, pulmonary embolism, pneumothorax, pneumonia and heart failure.',
    when: s => both(pick(s, ['chest_pain']), pick(s, SOB)),
    module: { id: 'cx_chest_pain_breathless', title: 'Chest pain with breathlessness', questions: [
      { id: 'cx_cr_first', label: 'Which came first', type: 'select', options: ['The pain', 'The breathlessness', 'Together', 'Unknown'] },
      { id: 'cx_cr_sudden', label: 'Came on suddenly (seconds to minutes)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_cr_pleuritic', label: 'Pain worse on breathing in', type: 'select', options: YNU },
      { id: 'cx_cr_haemoptysis', label: 'Coughing blood', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_cr_vte', label: 'Calf swelling, recent surgery, immobility or long journey, pregnancy, oestrogen pill or a previous clot', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_cr_orthopnoea', label: 'Breathless lying flat, or wakes at night breathless', type: 'select', options: YNU },
      { id: 'cx_cr_infection', label: 'Fever with a productive cough', type: 'select', options: YNU },
      { id: 'cx_cr_syncope', label: 'Fainting or near-fainting', type: 'select', options: YNU, redFlags: ['Yes'] },
    ] },
  },
  {
    id: 'fever_jaundice', title: 'Fever with jaundice',
    why: 'Fever with jaundice: cholangitis, severe malaria, viral haemorrhagic fever (Lassa) and hepatitis.',
    when: s => both(pick(s, JAUNDICE), fever(s)),
    module: { id: 'cx_fever_jaundice', title: 'Fever with jaundice', questions: [
      { id: 'cx_fj_rigors', label: 'Rigors', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_fj_ruq', label: 'Pain under the right ribs', type: 'select', options: YNU, hint: "Fever, jaundice and right upper pain (Charcot's triad): cholangitis." },
      { id: 'cx_fj_bleeding', label: 'Bleeding from the gums, nose or injection sites, or in urine or stool', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_fj_lassa', label: 'Rats at home, or contact with a Lassa fever case in the last 3 weeks', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_fj_urine', label: 'Urine', type: 'select', options: ['Dark', 'Little urine', 'Dark and little', 'Normal', 'Unknown'], redFlags: ['Little urine', 'Dark and little'] },
      { id: 'cx_fj_herbal', label: 'Herbal medicine or heavy alcohol before this', type: 'select', options: YNU },
      { id: 'cx_fj_confusion', label: 'Confusion or drowsiness', type: 'select', options: YNU, redFlags: ['Yes'] },
    ] },
  },
  {
    id: 'fever_headache', title: 'Fever with headache or altered consciousness — meningitis screen',
    why: 'Fever with headache, confusion or fits: meningitis and cerebral malaria cannot wait.',
    when: s => { const h = pick(s, HEAD); const f = fever(s); return h && f && h !== f ? [h, f] : null; },
    module: { id: 'cx_fever_headache', title: 'Meningitis screen', questions: [
      { id: 'cx_fh_neck', label: 'Neck stiffness', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_fh_light', label: 'Light hurts the eyes', type: 'select', options: YNU },
      { id: 'cx_fh_rash', label: 'Rash that does not fade when pressed (glass test)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_fh_conscious', label: 'Confusion, drowsiness or fits', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_fh_malaria', label: 'Malaria test', type: 'select', options: ['Not done', 'Positive', 'Negative'] },
      { id: 'cx_fh_contact', label: 'Contact with meningitis, or a dry-season outbreak in the area', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'dehydration', title: 'Vomiting and diarrhoea — fluid losses',
    why: 'Vomiting with diarrhoea: how dry is the patient, and is there blood or an outbreak?',
    when: s => { const v = pick(s, ['vomiting', 'pregnancy_vomiting']); const d = pick(s, ['diarrhoea', 'child_diarrhoea', 'dehydration']); return both(v, d); },
    module: { id: 'cx_dehydration', title: 'Fluid losses', questions: [
      { id: 'cx_vd_urine', label: 'Urine in the last 12 hours', type: 'select', options: ['Normal', 'Reduced', 'None', 'Unknown'], redFlags: ['None'] },
      { id: 'cx_vd_drink', label: 'Keeps fluids down', type: 'select', options: ['Yes', 'No', 'Unknown'], redFlags: ['No'] },
      { id: 'cx_vd_dizzy', label: 'Dizzy on standing, or fainting', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_vd_stools', label: 'Stools a day', type: 'select', options: ['Under 3', '3–6', 'Over 6 / rice-water', 'Unknown'], redFlags: ['Over 6 / rice-water'] },
      { id: 'cx_vd_blood', label: 'Blood in the stool', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_vd_others', label: 'Others who ate the same food are ill', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'blood_loss_shock', title: 'Blood loss and shock',
    why: 'Bleeding with fainting, dizziness or weakness: assess for shock and the need for transfusion.',
    when: s => both(pick(s, GI_BLEEDS), pick(s, FAINT)),
    module: { id: 'cx_blood_loss_shock', title: 'Blood loss and shock', questions: [
      { id: 'cx_bs_faint', label: 'Fainted or nearly fainted', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bs_breath', label: 'Breathless or chest pain', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_bs_amount', label: 'Blood lost', type: 'select', options: ['Streaks', 'About a cupful', 'More than a cupful / clots', 'Unknown'], redFlags: ['More than a cupful / clots'] },
      { id: 'cx_bs_urine', label: 'Urine output', type: 'select', options: ['Normal', 'Reduced', 'None', 'Unknown'], redFlags: ['None'] },
      { id: 'cx_bs_drugs', label: 'Blood thinners, NSAIDs or herbal remedies', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'joint_fever', title: 'Hot joint with fever — septic arthritis screen',
    why: 'A painful joint with fever is septic arthritis until aspirated.',
    when: s => both(pick(s, JOINTS), fever(s)),
    module: { id: 'cx_joint_fever', title: 'Septic arthritis screen', questions: [
      { id: 'cx_jf_weight', label: 'Uses the limb / bears weight', type: 'select', options: ['Yes', 'With pain', 'Not at all'], redFlags: ['Not at all'] },
      { id: 'cx_jf_entry', label: 'Recent injection into the joint, a skin infection or a wound nearby', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_jf_prosthesis', label: 'Joint replacement in this joint', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_jf_gono', label: 'Urethral or vaginal discharge, rash, or several joints in turn (gonococcal)', type: 'select', options: YNU },
      { id: 'cx_jf_gout', label: 'Previous gout attacks', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'back_red_flags', title: 'Back pain with fever or weight loss — infection or cancer',
    why: 'Back pain with fever, weight loss or night sweats: spinal TB, abscess or metastasis.',
    when: s => both(pick(s, BACK), fever(s) ?? pick(s, ['weight_loss', 'night_sweats'])),
    module: { id: 'cx_back_red_flags', title: 'Spinal infection / cancer screen', questions: [
      { id: 'cx_br_tb', label: 'TB contact or previous TB', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_br_cancer', label: 'Previous cancer (breast, prostate, lung, kidney, thyroid)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_br_night', label: 'Pain at night or at rest', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_br_legs', label: 'Weakness or numbness of the legs, or a bladder / bowel change', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_br_gibbus', label: 'A bony bump (gibbus) on the spine', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_br_route', label: 'Injection drug use, or a recent spinal injection or operation', type: 'select', options: YNU },
    ] },
  },
  {
    id: 'pe_screen', title: 'Leg swelling with chest symptoms — pulmonary embolism screen',
    why: 'A swollen leg with breathlessness or chest pain: deep vein thrombosis with pulmonary embolism.',
    when: s => both(pick(s, ['leg_swelling']), pick(s, [...SOB, 'chest_pain'])),
    module: { id: 'cx_pe_screen', title: 'Pulmonary embolism screen', questions: [
      { id: 'cx_pe_one_leg', label: 'One leg only', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_pe_calf', label: 'Calf pain or tenderness', type: 'select', options: YNU },
      { id: 'cx_pe_sudden', label: 'Breathlessness came on suddenly', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_pe_haemoptysis', label: 'Coughing blood', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_pe_risk', label: 'Risk factors', type: 'multiselect', options: ['None', 'Surgery in the last 4 weeks', 'Bed rest / long journey', 'Pregnancy or within 6 weeks of birth', 'Oestrogen pill / HRT', 'Previous clot', 'Active cancer', 'Unknown'] },
    ] },
  },
  {
    id: 'urosepsis', title: 'Urinary symptoms with fever — upper urinary infection / urosepsis',
    why: 'Urinary symptoms with fever: pyelonephritis, an obstructed infected kidney or urosepsis.',
    when: s => both(pick(s, URINARY), fever(s)),
    module: { id: 'cx_urosepsis', title: 'Urosepsis screen', questions: [
      { id: 'cx_us_loin', label: 'Loin pain', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_us_rigors', label: 'Rigors', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_us_vomit', label: 'Vomiting / cannot keep tablets down', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cx_us_catheter', label: 'Catheter or a recent bladder procedure', type: 'select', options: YNU },
      { id: 'cx_us_stone', label: 'Known kidney stones', type: 'select', options: YNU, hint: 'An infected obstructed kidney needs urgent drainage.' },
    ] },
  },
];

export const COMBINATION_BY_ID: Record<string, CombinationRule> = Object.fromEntries(COMBINATIONS.map(r => [r.id, r]));
/** Every combination question id (answers are kept on every complaint). */
export const COMBINATION_QUESTION_IDS = new Set(COMBINATIONS.flatMap(r => r.module.questions.map(q => q.id)));

const list = (v: unknown): string[] => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);

export function comboState(entries: Entry[], vitals?: Record<string, unknown> | null): ComboState {
  const complaints = new Map<string, string>();
  for (const e of entries) if (!complaints.has(e.complaintId)) complaints.set(e.complaintId, e.label || COMPLAINT_BY_ID[e.complaintId]?.label || e.complaintId);
  const t = vitals ? Number(vitals.temperature) : NaN;
  return {
    complaints,
    values: qid => [...new Set(entries.flatMap(e => list(e.answers?.[qid])))],
    temperature: Number.isFinite(t) && vitals?.temperature !== '' && vitals?.temperature != null ? t : null,
  };
}

export interface ActiveCombination {
  rule: CombinationRule;
  /** "Leg ulcer + Fever" — or, for a section kept for its answers only, why it is still shown. */
  because: string;
  /** The combination still applies to the chosen complaints and answers. */
  applies: boolean;
  dismissed: boolean;
  /** At least one of its questions is answered. */
  answered: boolean;
}

/** The combinations to show: those that apply now, and any with answers (answers are never dropped). */
export function activeCombinations(entries: Entry[], opts: { vitals?: Record<string, unknown> | null; dismissed?: string[] } = {}): ActiveCombination[] {
  const s = comboState(entries, opts.vitals);
  const dismissed = new Set(opts.dismissed ?? entries.flatMap(e => e.dismissedCombos ?? []));
  const out: ActiveCombination[] = [];
  for (const rule of COMBINATIONS) {
    const parts = rule.when(s);
    const answered = rule.module.questions.some(q => s.values(q.id).length > 0);
    if (!parts && !answered) continue;
    out.push({ rule, because: parts ? parts.join(' + ') : 'answered earlier', applies: !!parts, dismissed: dismissed.has(rule.id), answered });
  }
  return out;
}
