/**
 * Review governance for the nine reviews built before it (stage 4, owner
 * request 28 Dec 2026): diabetic foot ulcer, pressure sore, tendon injury
 * (upper and lower limb), hand infection, venous leg ulcer, cellulitis /
 * abscess, burns, and keloid / hypertrophic scar.
 *
 * The reviews' own clinical content is owner-confirmed (27 Dec 2026) and is
 * not changed here. What this file adds, each review's must-review list and
 * must-not-miss list, is owner-confirmed 29 Dec 2026 (all 18 items as
 * built), as are the review-specific missed-treatment checks below (diabetic
 * foot offloading, venous ulcer compression, pressure sore surface and
 * repositioning; the burns fluid check sits in burnsReview.ts). The
 * whole-patient screen and the generic missed-treatment check are the
 * framework's own (GOVERNANCE_CONFIRMED).
 *
 * Field ids are written out (`<module>.<field>`), not imported, so this file
 * does not depend on the modules it governs.
 */
import type { MustNotMiss, ReviewGovernance, TreatmentCheckContext, TreatmentGap } from '../governance';

const ids = (moduleId: string, fields: string[]) => fields.map(x => (x.startsWith('core.') ? x : `${moduleId}.${x}`));

// ── Diabetic foot ulcer ─────────────────────────────────────────────────────

const DFU = 'diabetic_foot_ulcer_review';
const DFU_MNM: MustNotMiss[] = [
  { id: 'osteomyelitis', diagnosis: 'Osteomyelitis', ask: 'bone visible or felt on probing, a "sausage" toe, an ulcer over 2 weeks over a bony prominence, or a raised ESR/CRP?',
    ifSuspected: 'Plain X-ray (repeat in 2–3 weeks if normal), MRI if available; bone sample for culture and histology before antibiotics where possible; antibiotics for bone (6 weeks unless resected)' },
  { id: 'cli', diagnosis: 'Critical limb ischaemia', ask: 'rest pain, absent foot pulses, ankle pressure under 50 mmHg, toe pressure under 30 mmHg, or a pale, cold foot?',
    ifSuspected: 'Urgent vascular assessment (duplex or angiography) within days; no tight dressings or offloading devices that compress; revascularise before major debridement where possible' },
  { id: 'charcot', diagnosis: 'Active Charcot foot', ask: 'a red, hot, swollen foot (over 2 °C warmer than the other) in a foot with lost feeling, with or without deformity?',
    ifSuspected: 'Immobilise in a non-removable total-contact cast or knee-high device now; X-ray (MRI if the X-ray is normal); foot team review; do not treat as cellulitis alone' },
  { id: 'nsti', diagnosis: 'Necrotising infection or gas gangrene', ask: 'crepitus, gas on X-ray, rapidly spreading redness, grey or black skin, bullae, or pain out of proportion?',
    ifSuspected: 'Emergency surgical debridement today; IV broad-spectrum antibiotics now; sepsis bundle' },
  { id: 'marjolin', diagnosis: 'Malignant change (Marjolin ulcer)', ask: 'an ulcer open over 3 months with a raised, rolled or everted edge, exuberant granulation, or bleeding on touch?',
    ifSuspected: 'Biopsy the edge (several sites) before further surgery' },
];

// ── Pressure sore ───────────────────────────────────────────────────────────

const PS = 'pressure_sore_review';
const PS_MNM: MustNotMiss[] = [
  { id: 'osteomyelitis', diagnosis: 'Osteomyelitis under the sore', ask: 'bone exposed or felt on probing, a stage 4 sore that is not improving, or a raised CRP/ESR?',
    ifSuspected: 'MRI or X-ray; bone biopsy for culture and histology at debridement; antibiotics for bone guided by the culture' },
  { id: 'sepsis', diagnosis: 'Sepsis from the sore', ask: 'fever, fast heart rate, low blood pressure, new confusion, or spreading redness or pus from the sore?',
    ifSuspected: 'Sepsis bundle now (cultures, IV antibiotics, fluids, lactate); surgical review for drainage or debridement today' },
  { id: 'marjolin', diagnosis: 'Malignant change (Marjolin ulcer)', ask: 'a sore open for years, or a raised, rolled edge, a fungating growth or contact bleeding?',
    ifSuspected: 'Biopsy the edge before any flap' },
  { id: 'malnutrition', diagnosis: 'Malnutrition', ask: 'unplanned weight loss, BMI under 18.5, low albumin, or eating less than half of meals?',
    ifSuspected: 'Dietitian today; energy 30–35 kcal/kg and protein 1.25–1.5 g/kg; weekly weight' },
];

// ── Tendon injury, upper limb ───────────────────────────────────────────────

const TU = 'tendon_injury_upper_limb_review';
const TENDON_ACUTE_MNM: MustNotMiss[] = [
  { id: 'nerve', diagnosis: 'Nerve injury', ask: 'reduced feeling on either side of the finger or in a nerve territory (two-point discrimination), or weakness beyond the wound?',
    ifSuspected: 'Explore and repair the nerve at the tendon repair (microsurgical); document the deficit before surgery' },
  { id: 'vessel', diagnosis: 'Vessel injury', ask: 'a pale, cold or white digit or limb, capillary refill over 2 seconds, or pulsatile bleeding?',
    ifSuspected: 'Urgent exploration and revascularisation (emergency surgery today)' },
  { id: 'compartment', diagnosis: 'Compartment syndrome', ask: 'pain out of proportion, pain on passive stretch, a tense compartment, or a crush injury?',
    ifSuspected: 'Fasciotomy today; remove tight dressings or casts now; measure the compartment pressure if available' },
  { id: 'foreign_body', diagnosis: 'Retained foreign body', ask: 'glass, wood, metal or a tooth in the wound, or a wound made by them?',
    ifSuspected: 'X-ray (ultrasound for wood); remove at exploration' },
  { id: 'open_fracture', diagnosis: 'Open fracture or open joint', ask: 'bone or joint visible or felt in the wound, or a fracture on the X-ray under the wound?',
    ifSuspected: 'Treat as an open fracture: IV antibiotics within 1 hour; washout and stabilisation in theatre (open fracture review)' },
];

const TU_FU_MNM: MustNotMiss[] = [
  { id: 'rupture', diagnosis: 'Rupture of the repair', ask: 'a sudden loss of active movement, a snap or a new gap since the last review?',
    ifSuspected: 'Same-week hand surgeon review; re-exploration and re-repair if early' },
  { id: 'crps', diagnosis: 'Complex regional pain syndrome', ask: 'burning pain out of proportion, swelling, colour or sweating change, or stiffness beyond the injured finger?',
    ifSuspected: 'Hand therapy and analgesia urgently (Budapest criteria); pain team referral' },
];

// ── Tendon injury, lower limb ───────────────────────────────────────────────

const TL = 'tendon_injury_lower_limb_review';
const TL_MNM: MustNotMiss[] = [
  ...TENDON_ACUTE_MNM.filter(m => m.id !== 'vessel'),
  { id: 'vessel', diagnosis: 'Vessel injury', ask: 'a pale or cold foot, absent foot pulses, or pulsatile bleeding?',
    ifSuspected: 'Urgent exploration and revascularisation (emergency surgery today)' },
  { id: 'dvt', diagnosis: 'Deep vein thrombosis', ask: 'calf swelling, pain or warmth beyond the injury, especially in a cast or boot?',
    ifSuspected: 'Duplex ultrasound today; treatment-dose anticoagulation if confirmed' },
];
const TL_FU_MNM: MustNotMiss[] = [
  { id: 'rerupture', diagnosis: 'Re-rupture', ask: 'a new pop, gap or loss of push-off or straight-leg raise since the last review?',
    ifSuspected: 'Ultrasound; orthopaedic review this week' },
  { id: 'dvt', diagnosis: 'Deep vein thrombosis', ask: 'calf swelling, pain or warmth, especially in a cast or boot?',
    ifSuspected: 'Duplex ultrasound today; treatment-dose anticoagulation if confirmed' },
];

// ── Hand infection ──────────────────────────────────────────────────────────

const HI = 'hand_infection_review';
const HI_MNM: MustNotMiss[] = [
  { id: 'flexor_sheath', diagnosis: 'Flexor sheath infection', ask: 'Kanavel\'s signs: finger held flexed, swelling of the whole finger, tenderness along the sheath, pain on passive extension?',
    ifSuspected: 'Hand surgeon today: sheath washout in theatre; IV antibiotics; elevate' },
  { id: 'deep_space', diagnosis: 'Deep space or necrotising infection', ask: 'swelling of the palm or the back of the hand, loss of the palm\'s hollow, spreading redness up the forearm, or grey skin, bullae or crepitus?',
    ifSuspected: 'Theatre today for drainage or debridement; IV antibiotics now' },
  { id: 'septic_joint', diagnosis: 'Septic arthritis', ask: 'a hot, swollen joint that is painful on any movement or on axial loading?',
    ifSuspected: 'Joint washout in theatre today; aspirate for culture first if it does not delay theatre' },
  { id: 'bite', diagnosis: 'Bite or fight-bite injury', ask: 'a wound over a knuckle from a punch, or any human or animal bite?',
    ifSuspected: 'Explore and wash out in theatre (joint penetration is common); co-amoxiclav; tetanus; rabies risk for animal bites' },
];
const HI_FU_MNM: MustNotMiss[] = [
  { id: 'osteomyelitis', diagnosis: 'Osteomyelitis', ask: 'infection that keeps coming back, a sinus, or bone changes on the X-ray?',
    ifSuspected: 'X-ray (MRI if available); bone sample at debridement; antibiotics for bone' },
  HI_MNM[0],
];

// ── Venous leg ulcer ────────────────────────────────────────────────────────

const VLU = 'venous_leg_ulcer_review';
const VLU_MNM: MustNotMiss[] = [
  { id: 'arterial', diagnosis: 'Arterial disease (mixed ulcer)', ask: 'absent foot pulses, ABPI under 0.8 or over 1.3, rest pain, or a punched-out ulcer on the foot or shin?',
    ifSuspected: 'No full compression; vascular referral (duplex); reduced compression only with vascular advice' },
  { id: 'malignancy', diagnosis: 'Malignancy (Marjolin ulcer, squamous or basal cell cancer)', ask: 'a raised, rolled or everted edge, exuberant tissue, or an ulcer not healing after 12 weeks of good care?',
    ifSuspected: 'Biopsy the edge (several sites)' },
  { id: 'vasculitis', diagnosis: 'Vasculitis or pyoderma gangrenosum', ask: 'very painful ulcers with a violet, undermined edge, many small ulcers, palpable purpura, or rheumatoid arthritis or bowel disease?',
    ifSuspected: 'Do not debride sharply (pathergy); biopsy the edge; rheumatology or dermatology review; check ANCA, rheumatoid factor and complement' },
  { id: 'dvt', diagnosis: 'Deep vein thrombosis', ask: 'new calf or leg swelling, pain or warmth, or a swollen leg after recent immobility?',
    ifSuspected: 'Duplex ultrasound today; treatment-dose anticoagulation if confirmed; no compression until DVT is treated' },
];

// ── Cellulitis / abscess ────────────────────────────────────────────────────

const CEL = 'cellulitis_abscess_review';
const CEL_MNM: MustNotMiss[] = [
  { id: 'nsti', diagnosis: 'Necrotising soft tissue infection', ask: 'pain out of proportion, rapid spread, bullae, grey or black skin, crepitus, numb skin, or woody swelling?',
    ifSuspected: 'Surgical review today; IV antibiotics now; LRINEC as a guide only (a low score does not exclude it)' },
  { id: 'dvt', diagnosis: 'Deep vein thrombosis', ask: 'the whole calf or leg swollen, recent immobility or surgery, or redness without a clear skin entry point?',
    ifSuspected: 'Duplex ultrasound; treatment-dose anticoagulation if confirmed' },
  { id: 'deep_infection', diagnosis: 'Septic arthritis or osteomyelitis', ask: 'a hot, swollen joint painful on any movement, bone tenderness, or redness over a joint or a bone that does not settle?',
    ifSuspected: 'Joint aspiration or imaging today; orthopaedic review; washout in theatre for a septic joint' },
  { id: 'orbital', diagnosis: 'Orbital cellulitis (face)', ask: 'swelling around the eye with pain on eye movement, reduced vision, double vision or a bulging eye?',
    ifSuspected: 'Same-day ophthalmology and ENT; CT orbits if available; IV antibiotics' },
];
const CEL_FU_MNM: MustNotMiss[] = [
  CEL_MNM[0],
  { id: 'collection', diagnosis: 'An abscess forming', ask: 'a fluctuant swelling, a point of pus, or redness not settling after 48 hours of antibiotics?',
    ifSuspected: 'Ultrasound; incision and drainage; send pus for culture' },
];

// ── Burns ───────────────────────────────────────────────────────────────────

const BUR = 'burns_review';
const BUR_MNM: MustNotMiss[] = [
  { id: 'inhalation', diagnosis: 'Inhalation injury', ask: 'burn in an enclosed space, facial burns, singed nasal hair, soot in the mouth or sputum, hoarse voice, stridor or breathlessness?',
    ifSuspected: 'Senior airway assessment now; early intubation before swelling; 100% oxygen' },
  { id: 'compartment', diagnosis: 'Circumferential burn with compartment syndrome', ask: 'a full-thickness burn all round a limb, the chest or the neck; a cold limb, numbness, or difficulty breathing as the chest stiffens?',
    ifSuspected: 'Escharotomy now (chest or limb); hourly circulation checks' },
  { id: 'nai', diagnosis: 'Non-accidental injury (child or vulnerable adult)', ask: 'a story that does not fit the burn, a delay in seeking care, glove or stocking scalds, cigarette burns, or other injuries?',
    ifSuspected: 'Safeguarding referral today; admit for safety; document and photograph; senior paediatric or adult safeguarding review' },
  { id: 'co_cyanide', diagnosis: 'Carbon monoxide or cyanide poisoning', ask: 'headache, confusion, reduced consciousness or vomiting after a fire in an enclosed space; a raised carboxyhaemoglobin or lactate?',
    ifSuspected: '100% oxygen by non-rebreather mask; carboxyhaemoglobin and lactate; hydroxocobalamin if cyanide is suspected' },
  { id: 'electrical_cardiac', diagnosis: 'Electrical cardiac injury', ask: 'any electrical burn, especially high voltage, with palpitations, chest pain or loss of consciousness?',
    ifSuspected: 'ECG now; cardiac monitoring for 24 hours after high voltage or an abnormal ECG; CK and urine for myoglobin' },
];
const BUR_FU_MNM: MustNotMiss[] = [
  { id: 'invasive_infection', diagnosis: 'Invasive burn wound infection or sepsis', ask: 'a new dark or black discolouration of the wound, the graft lost, fever, or a sudden change in the patient?',
    ifSuspected: 'Sepsis bundle; wound biopsy or swab for culture; IV antibiotics by the antibiogram; surgical review' },
  { id: 'contracture', diagnosis: 'Contracture forming', ask: 'loss of movement of a joint near a burn, or a tight band across a joint?',
    ifSuspected: 'Splint and stretch with therapy now; plan release if it limits function' },
  { id: 'marjolin', diagnosis: 'Malignant change in a chronic burn wound (Marjolin ulcer)', ask: 'a burn wound or scar that has broken down for months, with a raised edge or a growth?',
    ifSuspected: 'Biopsy the edge' },
];

// ── Keloid / hypertrophic scar ──────────────────────────────────────────────

const KEL = 'keloid_scar_review';
const KEL_MNM: MustNotMiss[] = [
  { id: 'malignancy', diagnosis: 'Malignancy that looks like a keloid (dermatofibrosarcoma, squamous or basal cell cancer)', ask: 'a lesion with no injury before it, rapid growth, ulceration, bleeding, a nodule within it, or recurrence soon after excision?',
    ifSuspected: 'Biopsy before any steroid injection or excision' },
  { id: 'misclassification', diagnosis: 'Keloid and hypertrophic scar mixed up', ask: 'does the scar stay within the original wound (hypertrophic) or grow beyond it (keloid)?',
    ifSuspected: 'Record the type correctly: a hypertrophic scar often settles with silicone and pressure; excision of a keloid without adjuvant treatment recurs' },
];

// ── Review-specific missed-treatment checks (owner-confirmed 29 Dec 2026) ──
// Each matches the review's own treatment lines, not its goal line, so a
// declined or removed treatment line still counts as missing.

/** Diabetic foot: an offloading decision (device, cast, foam, crutches or wheelchair). */
export const OFFLOADING_LINE = /knee-high|total contact cast|felted foam|non-removable|irremovable|offloading (device|shoe|boot|footwear)|crutches|wheelchair/i;
const dfuChecks = ({ phase, any }: TreatmentCheckContext): TreatmentGap[] =>
  phase === 'wound_review' && !any(OFFLOADING_LINE)
    ? [{ id: 'offloading', label: 'Diabetic foot ulcer: the plan has no offloading decision' }] : [];

/** Venous ulcer: compression decided (full, reduced, or none with the reason). */
export const COMPRESSION_LINE = /\b(full|reduced|light|modified|no) compression\b|multilayer|two-layer/i;
const vluChecks = ({ phase, any }: TreatmentCheckContext): TreatmentGap[] =>
  phase === 'wound_review' && !any(COMPRESSION_LINE)
    ? [{ id: 'compression', label: 'Venous leg ulcer: compression is not decided (on, reduced, or off with the reason)' }] : [];

/** Pressure sore: a support surface and a repositioning plan. */
export const SURFACE_LINE = /mattress|overlay|cushion|alternating[- ]pressure|air[- ]fluidi[sz]ed/i;
export const REPOSITION_LINE = /reposition(ed)? every|turn(ed|ing)? every|turning chart|side-lying tilt/i;
const psChecks = ({ any }: TreatmentCheckContext): TreatmentGap[] => [
  ...(!any(SURFACE_LINE) ? [{ id: 'support_surface', label: 'Pressure sore: the plan has no support surface' }] : []),
  ...(!any(REPOSITION_LINE) ? [{ id: 'repositioning', label: 'Pressure sore: the plan has no repositioning plan' }] : []),
];

/** The stage 4 governance, by module id (owner-confirmed 29 Dec 2026). */
export const GOVERNANCE_NINE: Record<string, ReviewGovernance> = {
  [DFU]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, tetanus: true, treatmentChecks: dfuChecks,
    mustReview: {
      wound_review: ids(DFU, ['ulcer_depth', 'side', 'wagner', 'gangrene', 'monofilament', 'pedal_pulses', 'ankle_pressure', 'infection_grade', 'surgical_emergency', 'probe_to_bone', 'xray', 'offloading', 'care_setting', 'antibiotic_allergy', 'creatinine']),
      follow_up: ids(DFU, ['ulcer_status', 'prevention', 'fu_infection', 'fu_antibiotic', 'care_setting', 'antibiotic_allergy']),
    },
    mustNotMiss: { wound_review: DFU_MNM, follow_up: DFU_MNM.filter(m => m.id !== 'nsti') },
  },
  [PS]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, treatmentChecks: psChecks,
    mustReview: {
      wound_review: ids(PS, ['site', 'stage', 'weeks', 'immobility_cause', 'surface', 'turning', 'urine', 'faeces', 'probe_to_bone', 'care_setting', 'antibiotic_allergy']),
      follow_up: ids(PS, ['stage', 'trend', 'surface', 'turning', 'fu_infection', 'fu_antibiotic', 'care_setting']),
    },
    mustNotMiss: { wound_review: PS_MNM, follow_up: PS_MNM },
  },
  [TU]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, tetanus: true,
    mustReview: {
      wound_review: ids(TU, ['side', 'tendon', 'injury_type', 'hours', 'extent', 'findings', 'sensation', 'perfusion', 'xray', 'care_setting', 'antibiotic_allergy']),
      follow_up: ids(TU, ['weeks', 'management', 'movement', 'splint_kept', 'wound_infected', 'care_setting']),
    },
    mustNotMiss: { wound_review: TENDON_ACUTE_MNM, follow_up: TU_FU_MNM },
  },
  [TL]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, tetanus: true,
    mustReview: {
      wound_review: ids(TL, ['side', 'tendon', 'injury_type', 'days', 'extent', 'perfusion', 'sensation', 'xray', 'risk_factors', 'care_setting', 'antibiotic_allergy']),
      follow_up: ids(TL, ['weeks', 'immobilised', 'problems', 'fu_infection', 'care_setting']),
    },
    mustNotMiss: { wound_review: TL_MNM, follow_up: TL_FU_MNM },
  },
  [HI]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, tetanus: true,
    mustReview: {
      wound_review: ids(HI, ['side', 'type', 'digits', 'days', 'cause', 'kanavel', 'pus', 'joint', 'drained', 'xray', 'care_setting', 'antibiotic_allergy']),
      follow_up: ids(HI, ['trend', 'stiffness', 'fu_infection', 'fu_antibiotic', 'care_setting']),
    },
    mustNotMiss: { wound_review: HI_MNM, follow_up: HI_FU_MNM },
  },
  [VLU]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, treatmentChecks: vluChecks,
    mustReview: {
      wound_review: ids(VLU, ['side', 'site', 'weeks', 'atypical', 'abpi', 'pulses', 'rest_pain', 'neuropathy', 'compression_now', 'care_setting', 'antibiotic_allergy']),
      follow_up: ids(VLU, ['status', 'abpi', 'compression_now', 'fu_infection', 'care_setting']),
    },
    mustNotMiss: { wound_review: VLU_MNM, follow_up: VLU_MNM.filter(m => m.id === 'arterial' || m.id === 'malignancy') },
  },
  [CEL]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, tetanus: true,
    mustReview: {
      wound_review: ids(CEL, ['type', 'site', 'days', 'cause', 'eron', 'extent_cm', 'edge_marked', 'nsti_flags', 'drained', 'care_setting', 'antibiotic_allergy']),
      follow_up: ids(CEL, ['trend', 'eron', 'nsti_flags', 'fu_antibiotic', 'care_setting']),
    },
    mustNotMiss: { wound_review: CEL_MNM, follow_up: CEL_FU_MNM },
  },
  [BUR]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true, tetanus: true,
    mustReview: {
      wound_review: ids(BUR, ['burn_date', 'mechanism', 'tbsa', 'ft_pct', 'special_areas', 'inhalation', 'hours_since', 'first_aid', 'intent', 'safeguarding', 'escharotomy', 'urine_ml_kg_h', 'care_setting', 'antibiotic_allergy']),
      follow_up: ids(BUR, ['healed_pct', 'scar_type', 'garment', 'itch', 'trauma_symptoms', 'safeguarding_fu', 'wound_infection', 'care_setting']),
    },
    mustNotMiss: { wound_review: BUR_MNM, follow_up: BUR_FU_MNM },
  },
  [KEL]: {
    phases: ['wound_review', 'follow_up'], wholePatient: true,
    mustReview: {
      wound_review: ids(KEL, ['scar_kind', 'months', 'site', 'cause', 'size_cm', 'number', 'symptoms', 'previous', 'plan', 'commitment']),
      follow_up: ids(KEL, ['scar_kind', 'size_cm', 'symptoms']),
    },
    mustNotMiss: { wound_review: KEL_MNM, follow_up: KEL_MNM.filter(m => m.id === 'malignancy') },
  },
};
