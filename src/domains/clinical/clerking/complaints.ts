/**
 * Presenting complaint catalogue.
 *
 * Grouped by system, each with lay terms, abbreviations and common
 * misspellings as synonyms so search finds what clinicians actually type
 * ("SOB", "boil", "bed sore", "keloid on ear"). Each complaint names the
 * question modules, focused examinations and candidate diagnoses it brings up.
 * Anything not listed can still be entered as free text ("Other") — the
 * general symptom analysis, history and examination still apply, and the AI
 * suggestions still run.
 */
import type { Complaint } from './types';
import { conditionComplaints, withConditionFields } from '../clerkingPlan/conditions';
import { ORTHO_COMPLAINTS } from './complaintsOrtho';
import { GENSURG_COMPLAINTS } from './complaintsGenSurg';
import { MEDICINE_COMPLAINTS, withMedicineExtensions } from './complaintsMedicine';
import { SPECIALTY_COMPLAINTS, withSpecialtyExtensions } from './complaintsSpecialties';

const c = (
  id: string, label: string, system: string, modules: string[], exams: string[],
  differentials: string[] = [], synonyms: string[] = [],
): Complaint => ({ id, label, system, modules, exams, differentials, synonyms });

const WOUND = ['wound_ulcer', 'pain'];
const LUMP = ['swelling_lump'];

const BASE_COMPLAINTS: Complaint[] = [
  // ── Wounds, ulcers and soft-tissue infection ──────────────────────────────
  // Wound complaints extended in the specialty audit (batch 3): the wound history (previous care, traditional applications, TIMERS) and the new wound diagnoses.
  c('chronic_ulcer', 'Non-healing wound / chronic ulcer', 'Wounds & skin', [...WOUND, 'wound_hx'], ['local_wound', 'limb_vascular', 'limb_neuro', 'lymph'], ['venous_ulcer', 'arterial_ulcer', 'diabetic_foot_ulcer', 'pressure_ulcer', 'marjolin_ulcer', 'sickle_ulcer', 'buruli_ulcer', 'infected_wound', 'tb_ulcer', 'scc_skin', 'pyoderma_gangrenosum', 'stalled_wound', 'tropical_ulcer', 'traditional_application_injury', 'clti'], ['ulcer', 'sore that will not heal', 'non healing ulcer', 'chronic wound', 'leg ulcer', 'hard-to-heal wound']),
  c('leg_ulcer', 'Leg ulcer', 'Wounds & skin', [...WOUND, 'wound_hx'], ['local_wound', 'limb_vascular', 'limb_neuro'], ['venous_ulcer', 'arterial_ulcer', 'sickle_ulcer', 'diabetic_foot_ulcer', 'marjolin_ulcer', 'buruli_ulcer', 'infected_wound', 'pyoderma_gangrenosum', 'tropical_ulcer', 'stalled_wound', 'clti'], ['ulcer on the leg', 'shin ulcer', 'tropical ulcer']),
  c('foot_ulcer', 'Foot ulcer / diabetic foot', 'Wounds & skin', [...WOUND, 'limb_vascular', 'wound_hx'], ['local_wound', 'limb_vascular', 'limb_neuro'], ['diabetic_foot_ulcer', 'diabetic_foot_infection', 'diabetic_foot_osteomyelitis', 'charcot_foot', 'clti', 'arterial_ulcer', 'necrotising_fasciitis', 'osteomyelitis'], ['diabetic foot', 'sole ulcer', 'gangrene of the foot', 'DFU']),
  c('pressure_sore', 'Pressure sore / bed sore', 'Wounds & skin', [...WOUND, 'wound_hx'], ['local_wound', 'pressure_area', 'limb_neuro'], ['pressure_ulcer', 'masd', 'infected_wound', 'osteomyelitis'], ['bed sore', 'decubitus ulcer', 'pressure injury', 'sacral sore']),
  c('acute_wound', 'Fresh wound / laceration', 'Wounds & skin', ['injury', 'pain'], ['local_wound', 'limb_neuro', 'local_hand'], ['simple_laceration', 'tendon_injury', 'extensor_tendon_injury', 'nerve_injury', 'vascular_injury', 'retained_fb'], ['cut', 'laceration', 'gash', 'machete cut', 'stab wound']),
  c('wound_infection', 'Wound infection / discharging wound', 'Wounds & skin', [...WOUND, 'fever', 'wound_hx'], ['local_wound', 'lymph'], ['infected_wound', 'surgical_site_infection', 'necrotising_fasciitis', 'cellulitis', 'osteomyelitis', 'retained_fb', 'traditional_application_injury', 'tetanus'], ['pus from wound', 'smelling wound', 'septic wound', 'infected wound']),
  c('wound_dehiscence', 'Wound breakdown after surgery', 'Wounds & skin', [...WOUND, 'fever', 'postop_hx'], ['local_wound', 'abdo_surgical'], ['surgical_site_infection', 'wound_dehiscence', 'burst_abdomen', 'anastomotic_leak'], ['burst wound', 'wound gaping', 'stitches opened', 'dehiscence']),
  c('cellulitis', 'Red, hot, swollen skin (cellulitis)', 'Wounds & skin', ['pain', 'fever', 'limb_vascular'], ['local_wound', 'limb_vascular', 'lymph'], ['cellulitis', 'necrotising_fasciitis', 'abscess', 'dvt', 'erysipelas'], ['cellulitis', 'skin infection', 'spreading redness', 'ascending cellulitis', 'erysipelas']),
  c('abscess', 'Boil / abscess / collection of pus', 'Wounds & skin', ['swelling_lump', 'pain', 'fever'], ['local_lump', 'lymph'], ['abscess', 'infected_cyst', 'pyomyositis', 'hidradenitis'], ['boil', 'furuncle', 'carbuncle', 'pus collection', 'abscess']),
  c('gangrene', 'Gangrene / dead or black tissue', 'Wounds & skin', [...WOUND, 'limb_vascular', 'fever'], ['local_wound', 'limb_vascular', 'limb_neuro'], ['dry_gangrene', 'wet_gangrene', 'necrotising_fasciitis', 'diabetic_foot_infection', 'clti'], ['black toe', 'black finger', 'gangrene', 'dead skin', 'necrosis']),
  c('snake_bite', 'Snake bite', 'Wounds & skin', ['injury', 'pain', 'bleeding'], ['local_wound', 'limb_vascular', 'limb_neuro'], ['envenomation', 'compartment_syndrome', 'necrotising_fasciitis', 'snakebite_local_necrosis'], ['snakebite', 'snake bite wound']),
  c('animal_bite', 'Animal / human bite', 'Wounds & skin', ['injury', 'pain'], ['local_wound', 'local_hand'], ['infected_wound', 'tendon_injury', 'septic_arthritis_hand', 'flexor_sheath_infection'], ['dog bite', 'human bite', 'fight bite', 'cat bite']),
  c('sinus_fistula', 'Discharging sinus / fistula', 'Wounds & skin', ['wound_ulcer'], ['local_wound', 'lymph'], ['osteomyelitis', 'retained_fb', 'tb_ulcer', 'hidradenitis', 'pilonidal_sinus', 'chronic_osteomyelitis'], ['sinus', 'fistula', 'draining tract', 'pilonidal']),
  c('pilonidal', 'Pilonidal sinus / discharge in the natal cleft', 'Wounds & skin', WOUND, ['local_wound'], ['pilonidal_sinus', 'hidradenitis', 'perianal_abscess', 'fistula_in_ano'], ['pilonidal sinus', 'pilonidal abscess', 'natal cleft sinus', 'jeep disease', 'hair in the bum crack']),
  c('skin_loss', 'Skin loss / degloving', 'Wounds & skin', ['injury', 'pain'], ['local_wound', 'limb_vascular'], ['degloving_injury', 'necrotising_fasciitis'], ['degloving', 'avulsion', 'skin peeled off']),

  // ── Burns ──────────────────────────────────────────────────────────────────
  // Burn complaints extended in the specialty audit (batch 3): carbon monoxide, circumferential burns, toxic shock and non-accidental burns in children, healing / scar history.
  c('burn', 'Burn injury', 'Burns', ['burn', 'pain'], ['local_burn', 'airway_inhalation'], ['burn_partial', 'burn_full', 'inhalation_injury', 'carbon_monoxide_poisoning', 'circumferential_burn', 'burn_sepsis', 'burn_nai', 'toxic_shock_burn'], ['burns', 'scald', 'flame burn', 'fire burn', 'hot water burn']),
  c('electrical_burn', 'Electrical burn', 'Burns', ['burn', 'pain'], ['local_burn', 'limb_vascular', 'limb_neuro', 'cvs'], ['electrical_injury', 'compartment_syndrome', 'rhabdomyolysis', 'circumferential_burn'], ['electrocution', 'electric shock burn']),
  c('chemical_burn', 'Chemical burn', 'Burns', ['burn', 'pain'], ['local_burn', 'eye'], ['chemical_burn', 'burn_partial', 'burn_full'], ['acid burn', 'alkali burn', 'acid attack']),
  c('burn_wound_old', 'Old burn wound not healing', 'Burns', [...WOUND, 'burn', 'burn_scar_hx', 'wound_hx'], ['local_burn', 'local_wound'], ['infected_wound', 'marjolin_ulcer', 'burn_sepsis', 'stalled_wound', 'traditional_application_injury'], ['old burn', 'burn sore', 'unhealed burn']),
  c('burn_contracture', 'Burn scar contracture', 'Burns', ['scar_keloid', 'deformity', 'burn_scar_hx'], ['local_scar', 'msk', 'local_hand'], ['burn_contracture', 'hypertrophic_scar', 'marjolin_ulcer'], ['burn contracture', 'tight burn scar', 'contracture after burn']),
  c('frostbite', 'Cold injury / frostbite', 'Burns', ['burn', 'limb_vascular'], ['local_burn', 'limb_vascular'], [], ['frostbite']),

  // ── Lumps, swellings and skin lesions ─────────────────────────────────────
  c('lump', 'Lump / swelling (skin or soft tissue)', 'Lumps & skin lesions', LUMP, ['local_lump', 'lymph'], ['lipoma', 'epidermoid_cyst', 'abscess', 'lymphadenopathy', 'soft_tissue_sarcoma', 'neurofibroma', 'haemangioma', 'ganglion', 'dfsp'], ['lump', 'swelling', 'mass', 'growth', 'tumour']),
  c('neck_lump', 'Neck lump', 'Lumps & skin lesions', [...LUMP, 'respiratory', 'neck_lump_hx'], ['local_lump', 'neck_thyroid', 'head_neck', 'lymph'], ['lymphadenopathy', 'thyroid_nodule', 'branchial_cyst', 'thyroglossal_cyst', 'tb_lymphadenitis', 'lymphoma', 'lipoma', 'metastatic_neck_node', 'thyroid_cancer', 'multinodular_goitre'], ['neck swelling', 'goitre', 'lump in the neck']),
  c('face_lump', 'Facial swelling / lump', 'Lumps & skin lesions', LUMP, ['local_lump', 'head_neck', 'oral'], ['parotid_tumour', 'dental_abscess', 'epidermoid_cyst', 'burkitt_lymphoma', 'haemangioma', 'vascular_malformation', 'lymphatic_malformation'], ['facial swelling', 'jaw swelling', 'cheek swelling']),
  c('jaw_swelling', 'Jaw / mandible swelling', 'Lumps & skin lesions', LUMP, ['local_lump', 'oral', 'head_neck'], ['ameloblastoma', 'dental_abscess', 'burkitt_lymphoma', 'osteomyelitis'], ['ameloblastoma', 'jaw mass', 'swollen jaw']),
  c('scalp_lump', 'Scalp lump', 'Lumps & skin lesions', LUMP, ['local_lump'], ['epidermoid_cyst', 'lipoma', 'dermoid_cyst', 'scc_skin'], ['pilar cyst', 'scalp swelling']),
  c('groin_lump', 'Groin lump', 'Lumps & skin lesions', [...LUMP, 'hernia_hx'], ['local_lump', 'hernia_exam', 'abdo', 'genital', 'lymph'], ['inguinal_hernia', 'lymphadenopathy', 'femoral_hernia', 'strangulated_hernia', 'abscess', 'undescended_testis'], ['inguinal swelling', 'groin swelling', 'hernia']),
  c('axillary_lump', 'Armpit lump', 'Lumps & skin lesions', LUMP, ['local_lump', 'local_breast', 'lymph'], ['lymphadenopathy', 'hidradenitis', 'abscess', 'accessory_breast'], ['axillary swelling', 'lump in the armpit']),
  c('skin_lesion', 'Skin lesion / mole / growth on the skin', 'Lumps & skin lesions', ['skin_lesion'], ['local_skin_lesion', 'lymph'], ['melanoma', 'bcc', 'scc_skin', 'naevus', 'seborrhoeic_keratosis', 'kaposi_sarcoma', 'pyogenic_granuloma', 'dfsp', 'actinic_keratosis'], ['mole', 'skin growth', 'dark spot', 'nevus', 'wart']),
  c('pigmented_lesion', 'Dark / changing mole', 'Lumps & skin lesions', ['skin_lesion'], ['local_skin_lesion', 'lymph'], ['melanoma', 'naevus', 'seborrhoeic_keratosis', 'bcc'], ['black mole', 'changing mole', 'melanoma', 'acral melanoma', 'mole on the sole']),
  c('nail_streak', 'Dark streak or spot under a nail', 'Lumps & skin lesions', ['skin_lesion', 'pain'], ['local_skin_lesion', 'local_hand', 'lymph'], ['melanoma', 'subungual_haematoma', 'naevus'], ['melanonychia', 'nail streak', 'black nail', 'subungual melanoma', 'blood under the nail', 'dark line in the nail']),
  c('vascular_lesion', 'Birthmark / vascular lesion', 'Lumps & skin lesions', ['skin_lesion', 'deformity'], ['local_skin_lesion', 'local_lump'], ['haemangioma', 'vascular_malformation', 'capillary_malformation', 'lymphatic_malformation', 'arteriovenous_malformation', 'pyogenic_granuloma'], ['birthmark', 'haemangioma', 'port wine stain', 'strawberry mark', 'AVM', 'cystic hygroma', 'lymphangioma']),
  c('neurofibromas', 'Multiple skin nodules', 'Lumps & skin lesions', LUMP, ['local_lump', 'local_skin_lesion', 'neuro'], ['neurofibroma', 'mpnst', 'lipoma', 'kaposi_sarcoma'], ['neurofibromatosis', 'multiple lumps', 'NF1', 'plexiform neurofibroma']),
  c('nail_problem', 'Nail problem', 'Lumps & skin lesions', ['pain', 'skin_lesion'], ['local_hand', 'local_skin_lesion'], ['paronychia', 'felon', 'herpetic_whitlow', 'ingrown_toenail', 'subungual_haematoma', 'melanoma'], ['paronychia', 'whitlow', 'ingrown nail', 'nail infection']),

  // ── Scars and keloids ──────────────────────────────────────────────────────
  c('keloid', 'Keloid', 'Scars', ['scar_keloid'], ['local_scar'], ['keloid', 'hypertrophic_scar'], ['keloid', 'keloid on ear', 'raised scar', 'ear lobe keloid']),
  c('hypertrophic_scar', 'Raised / thick scar', 'Scars', ['scar_keloid'], ['local_scar'], ['hypertrophic_scar', 'keloid'], ['thick scar', 'hypertrophic scar']),
  c('scar_contracture', 'Scar contracture limiting movement', 'Scars', ['scar_keloid', 'deformity'], ['local_scar', 'msk'], ['burn_contracture', 'hypertrophic_scar'], ['contracture', 'tight scar']),
  c('ugly_scar', 'Unsightly scar (cosmetic)', 'Scars', ['scar_keloid'], ['local_scar'], ['hypertrophic_scar', 'keloid'], ['scar revision', 'bad scar', 'wide scar']),
  c('ulcer_in_scar', 'Ulcer in an old scar', 'Scars', [...WOUND, 'scar_keloid'], ['local_wound', 'local_scar', 'lymph'], ['marjolin_ulcer', 'infected_wound'], ['marjolin', 'scar ulcer', 'ulcer in burn scar']),

  // ── Hand and upper limb ────────────────────────────────────────────────────
  // Injury complaints use the injury module (dominance and hand use are asked there); the
  // non-injury hand complaints use the hand module (BSSH standards for hand assessment).
  c('hand_injury', 'Hand injury', 'Hand & upper limb', ['injury', 'pain'], ['local_hand', 'limb_neuro', 'limb_vascular'],
    ['tendon_injury', 'extensor_tendon_injury', 'nerve_injury', 'hand_fracture', 'metacarpal_neck_fracture', 'bennett_rolando', 'scaphoid_fracture', 'thumb_ucl_injury', 'vascular_injury', 'compartment_syndrome', 'simple_laceration', 'fingertip_injury'],
    ['hand cut', 'crushed hand', 'finger injury', 'machine hand injury', "boxer's fracture", 'scaphoid fracture', 'Bennett fracture', "skier's thumb", "gamekeeper's thumb", 'dislocated finger']),
  c('finger_injury', 'Finger / fingertip injury or amputation', 'Hand & upper limb', ['injury', 'pain'], ['local_hand', 'limb_vascular'],
    ['fingertip_injury', 'tendon_injury', 'extensor_tendon_injury', 'nerve_injury', 'hand_fracture', 'traumatic_amputation', 'subungual_haematoma', 'mallet_finger'], ['fingertip injury', 'cut finger', 'amputated finger', 'nail bed injury', 'replantation']),
  c('closed_finger_injury', 'Finger cannot straighten or bend after a jam (mallet / jersey / boutonnière)', 'Hand & upper limb', ['injury', 'pain'], ['local_hand', 'msk'],
    ['mallet_finger', 'jersey_finger', 'boutonniere_deformity', 'swan_neck_deformity', 'hand_fracture', 'thumb_ucl_injury'],
    ['mallet finger', 'baseball finger', 'drop finger', 'droopy fingertip', 'jersey finger', 'boutonniere', 'buttonhole deformity', 'swan neck', 'jammed finger', 'cannot straighten finger']),
  c('fight_bite', 'Knuckle wound after a punch (fight bite)', 'Hand & upper limb', ['injury', 'pain'], ['local_hand', 'local_wound', 'lymph'],
    ['septic_arthritis_hand', 'extensor_tendon_injury', 'metacarpal_neck_fracture', 'flexor_sheath_infection', 'infected_wound'],
    ['fight bite', 'clenched fist injury', 'punch injury', 'tooth wound knuckle', 'human bite hand', 'knuckle cut']),
  c('high_pressure_injection', 'High-pressure injection injury', 'Hand & upper limb', ['injury', 'pain'], ['local_hand', 'limb_vascular'],
    ['high_pressure_injection', 'compartment_syndrome', 'flexor_sheath_infection'],
    ['injection injury', 'grease gun injury', 'paint gun injury', 'hydraulic injury', 'high pressure injection']),
  c('hand_infection', 'Hand infection / swollen painful finger', 'Hand & upper limb', ['pain', 'fever', 'hand'], ['local_hand', 'lymph'], ['flexor_sheath_infection', 'paronychia', 'felon', 'herpetic_whitlow', 'septic_arthritis_hand', 'deep_space_infection', 'cellulitis'], ['whitlow', 'felon', 'tenosynovitis', 'swollen finger', 'hand abscess', 'collar stud abscess', 'web space infection']),
  c('hand_numbness', 'Numb / tingling hand', 'Hand & upper limb', ['neurological', 'hand'], ['local_hand', 'limb_neuro', 'neuro'], ['carpal_tunnel', 'cubital_tunnel', 'nerve_injury', 'cervical_radiculopathy'], ['carpal tunnel', 'tingling fingers', 'numb fingers', 'cubital tunnel', 'ulnar neuropathy']),
  c('trigger_finger', 'Finger catching / locking', 'Hand & upper limb', ['pain', 'hand'], ['local_hand'], ['trigger_finger', 'dupuytren'], ['trigger finger', 'locking finger', 'trigger thumb']),
  c('wrist_thumb_pain', 'Wrist or thumb-base pain', 'Hand & upper limb', ['pain', 'hand'], ['local_hand', 'msk'],
    ['de_quervain', 'thumb_cmc_oa', 'scaphoid_fracture', 'ganglion', 'carpal_tunnel', 'rheumatoid_arthritis'],
    ["de Quervain's", 'de quervain', "mother's wrist", 'thumb base arthritis', 'basal thumb arthritis', 'CMC arthritis', 'wrist pain', 'radial wrist pain']),
  c('forearm_elbow_pain', 'Forearm / elbow pain with hand symptoms', 'Hand & upper limb', ['pain', 'hand'], ['local_hand', 'msk', 'limb_neuro'],
    ['radial_tunnel', 'lateral_epicondylitis', 'cubital_tunnel', 'cervical_radiculopathy'], ['radial tunnel', 'tennis elbow', 'forearm pain', 'elbow pain', 'PIN compression']),
  c('brachial_plexus', 'Arm paralysis after injury or at birth (brachial plexus)', 'Hand & upper limb', ['injury', 'neurological'], ['limb_neuro', 'local_hand', 'neuro', 'limb_vascular'],
    ['brachial_plexus_injury', 'obstetric_brachial_plexus', 'nerve_injury', 'cervical_radiculopathy', 'vascular_injury'],
    ['brachial plexus injury', "Erb's palsy", 'erbs palsy', 'birth palsy', 'flail arm', 'dead arm after motorcycle accident', 'Klumpke']),
  c('hand_lump', 'Lump on the hand or wrist', 'Hand & upper limb', [...LUMP, 'hand'], ['local_lump', 'local_hand'], ['ganglion', 'giant_cell_tumour_tendon', 'epidermoid_cyst', 'lipoma'], ['ganglion', 'wrist lump', 'mucous cyst']),
  c('hand_stiffness', 'Stiff / bent fingers', 'Hand & upper limb', ['deformity', 'hand'], ['local_hand', 'msk'], ['dupuytren', 'burn_contracture', 'tendon_adhesion', 'boutonniere_deformity', 'swan_neck_deformity', 'volkmann_contracture'], ['dupuytren', 'bent fingers', 'claw hand', "Volkmann's contracture"]),
  c('congenital_hand', 'Congenital hand difference', 'Hand & upper limb', ['deformity'], ['local_hand'], ['syndactyly', 'polydactyly', 'radial_longitudinal_deficiency', 'constriction_band_syndrome'], ['extra finger', 'webbed fingers', 'polydactyly', 'syndactyly', 'radial club hand', 'amniotic band', 'constriction ring']),
  c('weak_grip', 'Weak grip / hand weakness', 'Hand & upper limb', ['neurological', 'hand'], ['local_hand', 'limb_neuro', 'neuro'], ['nerve_injury', 'carpal_tunnel', 'cubital_tunnel', 'radial_tunnel', 'tendon_injury', 'brachial_plexus_injury'], ['cannot grip', 'hand weakness', 'wrist drop', 'finger drop']),

  // ── Head, face, congenital and reconstructive ─────────────────────────────
  c('cleft_lip_palate', 'Cleft lip / palate', 'Congenital & craniofacial', ['deformity'], ['oral', 'head_neck'], ['cleft_lip_palate', 'velopharyngeal_insufficiency', 'oronasal_fistula'], ['cleft', 'hare lip', 'harelip', 'cleft palate', 'nasal speech', 'palatal fistula']),
  c('skull_shape', 'Abnormal head / skull shape in a child', 'Congenital & craniofacial', ['deformity'], ['head_neck', 'neuro'], ['craniosynostosis', 'positional_plagiocephaly'], ['craniosynostosis', 'plagiocephaly', 'flat head', 'abnormal head shape', 'ridged skull']),
  c('facial_injury', 'Facial injury', 'Congenital & craniofacial', ['injury', 'pain'], ['head_neck', 'eye', 'oral', 'neuro', 'facial_nerve'], ['facial_fracture', 'orbital_floor_fracture', 'nasal_fracture', 'mandible_fracture', 'simple_laceration', 'facial_nerve_injury'], ['face cut', 'facial fracture', 'broken jaw', 'face trauma', 'broken nose', 'blow-out fracture']),
  c('ear_deformity', 'Ear deformity / missing ear', 'Congenital & craniofacial', ['deformity'], ['head_neck'], ['microtia', 'prominent_ears', 'torn_earlobe', 'keloid'], ['microtia', 'bat ear', 'prominent ears', 'torn earlobe', 'split earlobe', 'otoplasty']),
  c('facial_palsy', 'Facial weakness / drooping', 'Congenital & craniofacial', ['neurological'], ['head_neck', 'facial_nerve', 'neuro', 'eye'], ['facial_nerve_injury', 'bells_palsy', 'ramsay_hunt', 'parotid_tumour', 'established_facial_palsy', 'stroke'], ['facial palsy', 'bell palsy', 'face drooping', 'facial reanimation']),
  c('noma', 'Facial gangrene / tissue loss (noma)', 'Congenital & craniofacial', [...WOUND, 'deformity'], ['oral', 'head_neck'], ['noma'], ['noma', 'cancrum oris']),
  c('eyelid_problem', 'Eyelid problem / droopy eyelid', 'Congenital & craniofacial', ['deformity'], ['eye'], ['ptosis', 'ectropion'], ['ptosis', 'droopy eyelid', 'ectropion']),
  c('oral_ulcer', 'Mouth ulcer / oral lesion', 'Congenital & craniofacial', WOUND, ['oral', 'lymph'], ['oral_scc', 'aphthous_ulcer', 'noma'], ['mouth sore', 'tongue ulcer']),
  c('hypospadias', 'Abnormal urethral opening (hypospadias)', 'Congenital & craniofacial', ['deformity'], ['genital'], ['hypospadias', 'urethrocutaneous_fistula'], ['hypospadias', 'urethral fistula', 'fistula after hypospadias repair']),

  // ── Breast and body contour ───────────────────────────────────────────────
  c('breast_lump', 'Breast lump', 'Breast & body', ['swelling_lump', 'breast'], ['local_breast', 'local_lump', 'lymph'], ['breast_cancer', 'fibroadenoma', 'breast_abscess', 'breast_cyst', 'fibrocystic', 'phyllodes_tumour', 'inflammatory_breast_cancer'], ['lump in breast', 'breast mass', 'breast cancer']),
  c('breast_pain', 'Breast pain', 'Breast & body', ['pain', 'breast'], ['local_breast'], ['fibrocystic', 'breast_abscess', 'mastitis', 'inflammatory_breast_cancer', 'duct_ectasia'], ['mastalgia']),
  c('breast_size', 'Large / small / asymmetric breasts', 'Breast & body', ['deformity', 'breast_aesthetic'], ['local_breast', 'breast_recon'], ['macromastia', 'breast_asymmetry', 'tuberous_breast', 'gynaecomastia'], ['big breasts', 'breast reduction', 'macromastia', 'breast asymmetry', 'tuberous breast', 'small breasts', 'breast augmentation']),
  c('gynaecomastia', 'Male breast enlargement', 'Breast & body', ['breast'], ['local_breast', 'abdo'], ['gynaecomastia', 'breast_cancer'], ['gynecomastia', 'man boobs']),
  c('post_mastectomy', 'Breast reconstruction request (after mastectomy)', 'Breast & body', ['deformity', 'breast_aesthetic'], ['local_breast', 'breast_recon', 'lymph'], ['breast_reconstruction_candidate', 'breast_cancer'], ['breast reconstruction', 'after mastectomy']),
  c('breast_implant_problem', 'Problem with breast implants', 'Breast & body', ['breast_aesthetic', 'pain'], ['breast_recon', 'local_breast', 'lymph'],
    ['capsular_contracture', 'implant_rupture', 'breast_implant_infection', 'bia_alcl', 'breast_cancer'],
    ['breast implant', 'capsular contracture', 'implant rupture', 'hard breast after implants', 'BIA-ALCL', 'implant problem']),
  c('abdominal_wall', 'Excess skin / abdominal wall laxity', 'Breast & body', ['deformity', 'aesthetic'], ['abdo'], ['abdominal_laxity', 'incisional_hernia'], ['tummy tuck', 'abdominoplasty', 'apron belly']),
  c('aesthetic_request', 'Cosmetic / aesthetic surgery request', 'Breast & body', ['aesthetic'], ['general_extra', 'abdo', 'local_scar'],
    ['body_dysmorphic_disorder', 'abdominal_laxity', 'silicone_granuloma'],
    ['cosmetic surgery', 'aesthetic surgery', 'liposuction', 'BBL', 'body contouring', 'tummy tuck', 'arm lift', 'thigh lift', 'filler complication', 'silicone injection']),
  c('lymphoedema', 'Limb swelling (lymphoedema)', 'Breast & body', ['limb_vascular'], ['limb_vascular', 'lymph'], ['lymphoedema', 'podoconiosis', 'filariasis', 'dvt'], ['elephantiasis', 'swollen leg', 'podoconiosis']),

  // ── Trauma (general) ──────────────────────────────────────────────────────
  // Extended in the specialty audit (batch 2): the orthopaedic injury history, ATLS survey and the region-specific fractures.
  c('limb_injury', 'Limb injury / fracture', 'Trauma', ['injury', 'pain', 'musculoskeletal', 'ortho_trauma'], ['msk', 'limb_vascular', 'limb_neuro', 'local_wound'],
    ['fracture', 'open_fracture', 'compartment_syndrome', 'vascular_injury', 'hip_fracture', 'distal_radius_fracture', 'supracondylar_fracture', 'ankle_fracture', 'tibial_shaft_fracture', 'femoral_shaft_fracture', 'pathological_fracture', 'nai_fracture'],
    ['broken leg', 'broken arm', 'fracture', 'open fracture']),
  c('rta', 'Road traffic injury (multiple injuries)', 'Trauma', ['injury', 'ortho_trauma'], ['atls_primary', 'atls_secondary', 'airway_inhalation', 'resp', 'cvs', 'abdo', 'neuro', 'msk', 'local_wound'],
    ['polytrauma', 'head_injury', 'open_fracture', 'traumatic_haemorrhagic_shock', 'pelvic_fracture', 'cervical_spine_injury', 'femoral_shaft_fracture', 'spinal_cord_injury'], ['RTA', 'RTC', 'accident', 'motorcycle accident']),
  c('head_injury', 'Head injury', 'Trauma', ['injury', 'neurological'], ['neuro', 'head_neck'], ['head_injury'], ['head trauma', 'fell on head']),
  c('gunshot', 'Gunshot injury', 'Trauma', ['injury', 'bleeding', 'ortho_trauma'], ['atls_primary', 'local_wound', 'limb_vascular', 'limb_neuro', 'abdo', 'resp', 'msk'], ['vascular_injury', 'open_fracture', 'nerve_injury', 'traumatic_haemorrhagic_shock', 'compartment_syndrome'], ['GSW', 'gunshot wound']),
  c('crush_injury', 'Crush injury', 'Trauma', ['injury', 'pain', 'ortho_trauma'], ['local_wound', 'limb_vascular', 'limb_neuro', 'msk'], ['compartment_syndrome', 'rhabdomyolysis', 'degloving_injury', 'open_fracture'], ['crushed limb', 'crush syndrome']),

  // ── General / constitutional ──────────────────────────────────────────────
  c('fever', 'Fever', 'General', ['fever'], ['general_extra', 'lymph'], ['malaria', 'sepsis', 'surgical_site_infection', 'uti', 'pneumonia'], ['pyrexia', 'temperature', 'hot body']),
  c('weight_loss', 'Weight loss', 'General', ['gastrointestinal'], ['general_extra', 'abdo', 'lymph'], ['malignancy', 'tb', 'hiv', 'diabetes_uncontrolled', 'thyrotoxicosis'], ['losing weight', 'wasting']),
  c('weakness', 'General weakness / tiredness', 'General', [], ['general_extra'], ['anaemia', 'sepsis', 'diabetes_uncontrolled', 'malignancy'], ['fatigue', 'body weakness', 'malaise']),
  c('pallor', 'Paleness / low blood (anaemia)', 'General', ['bleeding'], ['general_extra'], ['anaemia', 'sickle_crisis'], ['anaemia', 'anemia', 'low blood', 'pale']),
  c('jaundice', 'Yellow eyes (jaundice)', 'General', ['gastrointestinal', 'jaundice_hx'], ['abdo', 'abdo_surgical'], ['malignant_biliary_obstruction', 'choledocholithiasis', 'cholangitis', 'hepatocellular_carcinoma', 'liver_abscess', 'malaria'], ['yellow eyes', 'icterus', 'obstructive jaundice']),
  c('night_sweats', 'Night sweats', 'General', ['fever'], ['lymph'], ['tb', 'lymphoma', 'hiv'], []),
  c('generalised_swelling', 'Body swelling (oedema)', 'General', ['chest_pain_cvs'], ['cvs', 'abdo'], ['heart_failure', 'nephrotic', 'hypoalbuminaemia'], ['body swelling', 'oedema', 'edema', 'puffy']),
  c('dehydration', 'Dehydration / poor intake', 'General', ['gastrointestinal'], ['general_extra'], [], ['not eating', 'poor feeding']),

  // ── Respiratory ───────────────────────────────────────────────────────────
  c('cough', 'Cough', 'Respiratory', ['respiratory'], ['resp'], ['pneumonia', 'tb', 'asthma', 'heart_failure'], ['coughing']),
  c('breathlessness', 'Difficulty in breathing', 'Respiratory', ['respiratory', 'chest_pain_cvs'], ['resp', 'cvs'], ['pneumonia', 'pe', 'heart_failure', 'asthma', 'anaemia', 'inhalation_injury'], ['SOB', 'shortness of breath', 'breathlessness', 'dyspnoea', 'dyspnea', 'DIB']),
  c('haemoptysis', 'Coughing blood', 'Respiratory', ['respiratory', 'bleeding'], ['resp'], ['tb', 'pe', 'lung_cancer'], ['hemoptysis', 'blood in sputum']),
  c('noisy_breathing', 'Noisy breathing / stridor', 'Respiratory', ['respiratory'], ['airway_inhalation', 'resp'], ['inhalation_injury', 'upper_airway_obstruction'], ['stridor', 'wheeze']),
  c('hoarseness', 'Hoarse voice', 'Respiratory', ['respiratory'], ['head_neck', 'airway_inhalation'], ['inhalation_injury', 'laryngeal_pathology'], []),

  // ── Cardiovascular ────────────────────────────────────────────────────────
  c('chest_pain', 'Chest pain', 'Cardiovascular', ['pain', 'chest_pain_cvs', 'respiratory'], ['cvs', 'resp'], ['acs', 'pe', 'pneumonia', 'musculoskeletal_chest'], ['chest discomfort', 'heart pain']),
  c('palpitations', 'Palpitations', 'Cardiovascular', ['chest_pain_cvs'], ['cvs'], ['arrhythmia', 'anaemia', 'thyrotoxicosis'], ['fast heartbeat', 'heart racing']),
  c('syncope', 'Fainting / collapse', 'Cardiovascular', ['chest_pain_cvs', 'neurological'], ['cvs', 'neuro'], ['arrhythmia', 'hypovolaemia', 'hypoglycaemia'], ['blackout', 'collapse', 'passed out']),
  c('leg_swelling', 'Leg swelling', 'Cardiovascular', ['limb_vascular', 'pain'], ['limb_vascular', 'cvs'], ['dvt', 'cellulitis', 'lymphoedema', 'heart_failure', 'venous_insufficiency'], ['swollen leg', 'swollen feet', 'pedal oedema']),
  c('cold_limb', 'Cold / painful pale limb', 'Cardiovascular', ['limb_vascular', 'pain'], ['limb_vascular', 'limb_neuro'], ['acute_limb_ischaemia', 'compartment_syndrome'], ['cold leg', 'pale limb', 'limb ischaemia']),
  c('claudication', 'Leg pain on walking', 'Cardiovascular', ['limb_vascular', 'pain'], ['limb_vascular'], ['pad', 'spinal_stenosis'], ['claudication']),
  c('varicose_veins', 'Varicose veins', 'Cardiovascular', ['limb_vascular'], ['limb_vascular'], ['venous_insufficiency', 'venous_ulcer'], ['varicose', 'swollen veins']),

  // ── Gastrointestinal ──────────────────────────────────────────────────────
  // Extended in the specialty audit (batch 3): the surgical abdominal history and examination, GI bleeding, colorectal, anorectal, dysphagia and hernia modules, and the new diagnoses.
  c('abdominal_pain', 'Abdominal pain', 'Gastrointestinal', ['pain', 'gastrointestinal', 'acute_abdo'], ['abdo', 'abdo_surgical', 'hernia_exam'], ['appendicitis', 'peptic_ulcer', 'intestinal_obstruction', 'peritonitis', 'biliary_colic', 'ectopic_pregnancy', 'uti', 'perforated_peptic_ulcer', 'typhoid_perforation', 'acute_pancreatitis', 'acute_cholecystitis', 'strangulated_hernia', 'gynaecological_pain', 'ureteric_colic', 'mesenteric_ischaemia'], ['tummy pain', 'stomach pain', 'belly pain']),
  c('vomiting', 'Vomiting', 'Gastrointestinal', ['gastrointestinal', 'acute_abdo'], ['abdo', 'abdo_surgical'], ['intestinal_obstruction', 'gastroenteritis', 'adhesional_obstruction', 'strangulated_hernia', 'gastric_cancer'], ['vomiting', 'throwing up']),
  c('diarrhoea', 'Diarrhoea', 'Gastrointestinal', ['gastrointestinal', 'fever'], ['abdo'], ['gastroenteritis', 'c_difficile'], ['diarrhea', 'loose stool', 'running stomach']),
  c('constipation', 'Constipation', 'Gastrointestinal', ['gastrointestinal', 'colorectal_hx'], ['abdo', 'abdo_surgical', 'anorectal_exam'], ['intestinal_obstruction', 'colorectal_cancer', 'obstructing_colorectal_cancer', 'sigmoid_volvulus', 'anal_fissure'], []),
  c('gi_bleed', 'Blood in vomit or stool', 'Gastrointestinal', ['gastrointestinal', 'bleeding', 'gi_bleed_hx', 'colorectal_hx'], ['abdo', 'abdo_surgical', 'anorectal_exam'], ['peptic_ulcer', 'haemorrhoids', 'colorectal_cancer', 'upper_gi_bleed', 'variceal_bleed', 'lower_gi_bleed', 'anal_fissure'], ['melaena', 'haematemesis', 'rectal bleeding']),
  c('dysphagia', 'Difficulty swallowing', 'Gastrointestinal', ['gastrointestinal', 'dysphagia_hx'], ['head_neck', 'abdo', 'neck_thyroid'], ['oesophageal_cancer', 'stricture', 'gastric_cancer', 'retrosternal_goitre'], ['dysphagia', 'caustic soda ingestion']),
  c('abdominal_swelling', 'Abdominal swelling', 'Gastrointestinal', ['gastrointestinal', 'acute_abdo'], ['abdo', 'abdo_surgical'], ['ascites', 'intestinal_obstruction', 'abdominal_mass', 'sigmoid_volvulus', 'abdominal_tb', 'hepatocellular_carcinoma'], ['distended abdomen', 'big belly']),
  c('perianal', 'Anal pain / swelling / discharge', 'Gastrointestinal', ['pain', 'swelling_lump', 'anorectal_hx'], ['genital', 'anorectal_exam'], ['perianal_abscess', 'haemorrhoids', 'fistula_in_ano', 'fournier', 'anal_fissure', 'pilonidal_sinus'], ['piles', 'perianal abscess', 'anal fistula']),
  c('hernia', 'Hernia / bulge on straining', 'Gastrointestinal', ['swelling_lump', 'hernia_hx'], ['hernia_exam', 'local_lump', 'abdo'], ['inguinal_hernia', 'incisional_hernia', 'umbilical_hernia', 'femoral_hernia', 'epigastric_hernia', 'strangulated_hernia'], ['hernia', 'rupture']),
  ...GENSURG_COMPLAINTS,

  // ── Genitourinary and gynaecological ──────────────────────────────────────
  c('dysuria', 'Painful urination', 'Genitourinary', ['genitourinary'], ['abdo', 'genital'], ['uti', 'sti'], ['burning urine', 'painful urine']),
  c('haematuria', 'Blood in urine', 'Genitourinary', ['genitourinary'], ['abdo'], ['uti', 'schistosomiasis', 'urological_cancer'], ['hematuria']),
  c('urinary_retention', 'Unable to pass urine', 'Genitourinary', ['genitourinary'], ['abdo', 'genital'], ['urinary_retention', 'cauda_equina'], ['retention']),
  c('reduced_urine', 'Reduced urine output', 'Genitourinary', ['genitourinary'], ['general_extra', 'abdo'], ['aki', 'hypovolaemia'], ['oliguria', 'little urine']),
  c('scrotal_swelling', 'Scrotal swelling / pain', 'Genitourinary', ['swelling_lump', 'pain'], ['genital', 'hernia_exam'], ['testicular_torsion', 'hydrocele', 'inguinal_hernia', 'epididymo_orchitis', 'fournier', 'strangulated_hernia'], ['scrotal swelling', 'testis pain']),
  c('genital_ulcer', 'Genital sore / ulcer', 'Genitourinary', ['wound_ulcer'], ['genital', 'lymph'], ['sti', 'fournier'], ['genital ulcer']),
  c('vaginal_bleeding', 'Abnormal vaginal bleeding', 'Gynaecological', ['bleeding'], ['abdo', 'genital'], ['ectopic_pregnancy', 'miscarriage'], ['PV bleeding', 'heavy menses']),
  c('vaginal_discharge', 'Vaginal discharge', 'Gynaecological', ['genitourinary'], ['genital'], ['sti'], []),
  c('amenorrhoea', 'Missed period', 'Gynaecological', [], ['abdo'], ['pregnancy'], ['amenorrhea', 'no period']),

  // ── Neurological ──────────────────────────────────────────────────────────
  c('headache', 'Headache', 'Neurological', ['pain', 'neurological'], ['neuro', 'head_neck'], ['tension_headache', 'migraine', 'meningitis', 'sah', 'hypertensive_emergency'], ['head pain']),
  c('seizure', 'Convulsion / fit', 'Neurological', ['neurological'], ['neuro'], ['epilepsy', 'meningitis', 'hypoglycaemia'], ['fits', 'seizures', 'convulsions']),
  c('limb_weakness', 'Weakness of limb(s)', 'Neurological', ['neurological'], ['neuro', 'limb_neuro'], ['stroke', 'nerve_injury', 'spinal_cord', 'cauda_equina', 'cervical_myelopathy'], ['paralysis', 'cannot move arm', 'cannot move leg']),
  c('numbness', 'Numbness / tingling', 'Neurological', ['neurological'], ['neuro', 'limb_neuro'], ['peripheral_neuropathy', 'nerve_injury', 'carpal_tunnel'], ['paraesthesia', 'pins and needles']),
  c('confusion', 'Confusion / reduced consciousness', 'Neurological', ['neurological', 'fever'], ['neuro', 'general_extra'], ['sepsis', 'hypoglycaemia', 'stroke', 'meningitis', 'head_injury'], ['altered sensorium', 'unconscious', 'delirium']),
  c('dizziness', 'Dizziness', 'Neurological', ['neurological', 'chest_pain_cvs'], ['neuro', 'cvs'], ['hypovolaemia', 'anaemia', 'arrhythmia'], ['vertigo', 'lightheaded']),

  // ── Musculoskeletal ───────────────────────────────────────────────────────
  // Extended in the specialty audit (batch 2): joint, spine and bone histories, special-test examinations and the orthopaedic differentials.
  c('joint_pain', 'Joint pain / swelling', 'Musculoskeletal', ['pain', 'musculoskeletal', 'joint'], ['msk'], ['septic_arthritis', 'osteoarthritis', 'gout', 'rheumatoid_arthritis', 'tb_arthritis', 'avascular_necrosis_hip'], ['arthritis', 'swollen joint']),
  c('back_pain', 'Back pain', 'Musculoskeletal', ['pain', 'musculoskeletal', 'neurological', 'spine_hx'], ['spine', 'spine_neuro', 'neuro'],
    ['mechanical_back_pain', 'spinal_cord', 'spinal_tb', 'cauda_equina', 'lumbar_disc_herniation', 'spinal_stenosis', 'osteoporotic_vertebral_fracture', 'spinal_metastasis', 'spinal_infection', 'aaa', 'axial_spondyloarthritis'],
    ['low back pain', 'waist pain', 'sciatica', 'slipped disc', 'cauda equina', 'lumbago']),
  c('limb_pain', 'Limb pain', 'Musculoskeletal', ['pain', 'limb_vascular'], ['msk', 'limb_vascular', 'limb_neuro'], ['dvt', 'osteomyelitis', 'compartment_syndrome', 'sickle_crisis', 'pad', 'sickle_bone_infarct', 'acute_haematogenous_osteomyelitis'], ['leg pain', 'arm pain']),
  c('bone_pain', 'Bone pain / bone infection', 'Musculoskeletal', ['pain', 'fever'], ['msk', 'local_wound'],
    ['osteomyelitis', 'sickle_crisis', 'bone_tumour', 'acute_haematogenous_osteomyelitis', 'chronic_osteomyelitis', 'sickle_bone_infarct', 'osteosarcoma', 'ewing_sarcoma', 'bone_metastasis_myeloma'], ['osteomyelitis', 'bone infection']),
  c('limb_deformity', 'Limb deformity', 'Musculoskeletal', ['deformity'], ['msk'], ['malunion', 'burn_contracture', 'nonunion', 'neglected_dislocation', 'volkmann_contracture', 'blount_disease', 'rickets'], ['crooked limb', 'deformed leg']),
  ...ORTHO_COMPLAINTS,

  // ── Skin (general dermatology) ────────────────────────────────────────────
  c('rash', 'Rash', 'Skin', ['skin_rash'], ['local_skin_lesion', 'oral', 'eye'], ['drug_eruption', 'sjs_ten', 'cellulitis', 'urticaria'], ['skin rash', 'eruption']),
  c('blisters', 'Blisters / skin peeling', 'Skin', ['skin_rash'], ['local_skin_lesion', 'oral', 'eye'], ['sjs_ten', 'burn_partial', 'bullous_disease'], ['bullae', 'peeling skin', 'SJS', 'TEN']),
  c('itching', 'Itching', 'Skin', ['skin_rash'], ['local_skin_lesion'], ['urticaria', 'scabies', 'eczema'], ['pruritus', 'itchy skin']),
  c('hyperhidrosis', 'Excessive sweating', 'Skin', [], ['local_skin_lesion'], [], ['sweating']),
  c('hair_loss', 'Hair loss / scalp problem', 'Skin', ['skin_lesion'], ['local_skin_lesion'], [], ['alopecia']),

  // ── Eye, ENT, dental ──────────────────────────────────────────────────────
  c('eye_problem', 'Red / painful eye or reduced vision', 'Eye & ENT', ['pain'], ['eye'], [], ['red eye', 'eye pain', 'blurred vision']),
  c('ear_problem', 'Ear pain / discharge / hearing loss', 'Eye & ENT', ['pain'], ['head_neck'], [], ['otitis', 'ear discharge', 'deafness']),
  c('nasal_problem', 'Nasal blockage / bleeding / deformity', 'Eye & ENT', ['bleeding'], ['head_neck'], [], ['epistaxis', 'blocked nose', 'nose bleed']),
  c('sore_throat', 'Sore throat', 'Eye & ENT', ['pain', 'fever'], ['head_neck', 'oral'], [], ['throat pain']),
  c('toothache', 'Toothache / dental swelling', 'Eye & ENT', ['pain'], ['oral', 'head_neck'], ['dental_abscess'], ['tooth pain', 'dental abscess']),

  // ── Endocrine / metabolic ─────────────────────────────────────────────────
  c('high_sugar', 'High blood sugar / diabetic symptoms', 'Endocrine', [], ['general_extra'], ['diabetes_uncontrolled', 'dka'], ['hyperglycaemia', 'polyuria', 'excessive thirst']),
  c('low_sugar', 'Low blood sugar episode', 'Endocrine', ['neurological'], ['general_extra', 'neuro'], ['hypoglycaemia'], ['hypoglycaemia', 'hypo']),
  c('thyroid', 'Thyroid swelling / symptoms', 'Endocrine', [...LUMP, 'thyroid_hx'], ['neck_thyroid', 'head_neck', 'local_lump'], ['thyroid_nodule', 'multinodular_goitre', 'thyroid_cancer', 'anaplastic_thyroid_cancer', 'retrosternal_goitre', 'thyrotoxicosis', 'subacute_thyroiditis', 'thyroglossal_cyst'], ['goitre', 'goiter', 'thyroid nodule', 'thyroid lump']),

  // ── Mental health / other ─────────────────────────────────────────────────
  c('low_mood', 'Low mood / anxiety', 'Psychological', [], ['general_extra'], [], ['depression', 'anxiety']),
  c('self_harm', 'Self-harm / suicidal thoughts', 'Psychological', ['injury'], ['local_wound', 'general_extra'], [], ['self harm', 'suicide attempt']),
  c('postop_review', 'Problem after an operation', 'Postoperative', ['pain', 'fever', 'wound_ulcer', 'postop_hx'], ['local_wound', 'general_extra'], ['surgical_site_infection', 'wound_dehiscence', 'haematoma', 'flap_compromise', 'graft_failure', 'dvt', 'anastomotic_leak', 'burst_abdomen', 'postop_atelectasis'], ['post-op problem', 'after surgery']),
  c('flap_problem', 'Flap colour change / flap concern', 'Postoperative', ['limb_vascular'], ['flap_monitoring', 'local_wound'], ['flap_compromise', 'haematoma'], ['flap congestion', 'flap pale', 'flap failing']),
  c('graft_problem', 'Skin graft not taking', 'Postoperative', ['wound_ulcer'], ['local_wound'], ['graft_failure', 'infected_wound', 'haematoma'], ['graft loss', 'graft failure']),
  // Treated before reaching us: the "Treatment so far" history (stagedCare/) carries the detail;
  // these link the diagnoses a consultant considers after previous treatment.
  c('previous_surgery_complication', 'Complication after previous surgery', 'Postoperative', ['pain', 'wound_ulcer'], ['local_wound', 'msk', 'limb_neuro', 'limb_vascular'],
    ['surgical_site_infection', 'fracture_related_infection', 'failed_fixation', 'nonunion', 'wound_dehiscence', 'periprosthetic_joint_infection', 'aseptic_loosening', 'pin_site_infection'],
    ['failed fixation', 'infected implant', 'implant infection', 'broken plate', 'loose implant', 'nonunion', 'non-union', 'malunion', 'periprosthetic infection',
      'infected knee replacement', 'infected hip replacement', 're-rupture', 'tendon re-rupture', 'spacer', 'cement spacer', 'exposed implant', 'exposed plate']),
  c('referred_continuing_care', 'Problem after treatment elsewhere / referred for continuing care', 'Postoperative', ['pain'], ['local_wound', 'msk'],
    [], ['treated elsewhere', 'referred', 'referral', 'second opinion', 'continuing care', 'transfer of care', 'operated elsewhere', 'bone setter', 'traditional bone setter']),
];

/**
 * The catalogue: the complaints above (the general medical ones extended in
 * the specialty audit batch 4a — complaintsMedicine.ts) and the internal
 * medicine complaints, with the condition templates' fields added
 * (clerkingPlan/conditions), then the conditions that have no complaint of
 * their own (syndactyly, carpal tunnel...), searchable like any other.
 */
// Specialty audit batch 4b: the remaining specialties' complaints (complaintsSpecialties.ts), and their extensions of the existing ones.
export const COMPLAINTS: Complaint[] = [...withConditionFields([...withSpecialtyExtensions([...withMedicineExtensions(BASE_COMPLAINTS), ...MEDICINE_COMPLAINTS]), ...SPECIALTY_COMPLAINTS]), ...conditionComplaints()];

/** Normalise text for search: lower case, strip punctuation and accents. */
export function normaliseTerm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Edit distance ≤ 1 (typo tolerance) for words of 5+ letters. */
function nearlyEqual(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a.length < 5) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * Search complaints by label, synonym or abbreviation, typo-tolerant.
 * Returns best matches first; the matched synonym is reported so the user sees
 * why "SOB" found "Difficulty in breathing".
 */
export function searchComplaints(query: string, limit = 12): Array<{ complaint: Complaint; matched?: string }> {
  const q = normaliseTerm(query);
  if (!q) return COMPLAINTS.slice(0, limit).map(complaint => ({ complaint }));
  const qWords = q.split(' ');
  const scored: Array<{ complaint: Complaint; matched?: string; score: number }> = [];
  for (const complaint of COMPLAINTS) {
    let best = 0;
    let matched: string | undefined;
    for (const term of [complaint.label, ...(complaint.synonyms || [])]) {
      const t = normaliseTerm(term);
      let score = 0;
      if (t === q) score = 100;
      else if (t.startsWith(q)) score = 80;
      else if (t.split(' ').some(w => w.startsWith(q))) score = 60;
      else if (t.includes(q)) score = 50;
      else if (qWords.every(qw => t.split(' ').some(w => w.startsWith(qw) || nearlyEqual(w, qw)))) score = 40;
      if (score > best) { best = score; matched = term === complaint.label ? undefined : term; }
    }
    if (best > 0) scored.push({ complaint, matched, score: best });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export const COMPLAINT_BY_ID: Record<string, Complaint> = Object.fromEntries(COMPLAINTS.map(c => [c.id, c]));
