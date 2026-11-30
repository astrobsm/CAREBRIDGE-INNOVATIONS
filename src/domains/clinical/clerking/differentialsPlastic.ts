/**
 * Differential rules, part 4: plastic, reconstructive and hand surgery
 * (specialty audit batch 1, 30 Nov 2026).
 *
 * Same contract as differentials.ts: weights only RANK suggestions; every
 * support carries the reason the clinician sees; investigations and
 * management are for the clinician to consider, without patient-specific
 * doses. Rules lean on site-specific findings (hand examination, condition
 * template answers) so none of them can come in on general answers alone
 * (engine.ts unlinked threshold).
 *
 * Sources (cited per rule where not obvious):
 *  - Hand: BSSH Standards of Care in Hand Trauma; BOAST Hand and wrist
 *    injuries; Green's Operative Hand Surgery 8th ed.; Kanavel AB 1912.
 *  - High-pressure injection: Hogan CJ, Ruland RT. J Am Acad Orthop Surg
 *    2006;14:144-151 (organic solvents and delay > 6 h raise amputation risk).
 *  - Skin cancer: NICE NG12 (2015, updated 2023), NICE NG14 melanoma (2015,
 *    updated 2022), BAD BCC guideline 2021, BAD cSCC guideline 2020, NCCN DFSP.
 *  - Vascular anomalies: ISSVA classification 2018.
 *  - Breast implants: FDA / MHRA BIA-ALCL guidance (NCCN 2019 consensus).
 *  - Craniofacial: BAOMS / BOAST facial injuries; Craniofacial Society of
 *    Great Britain and Ireland.
 *  - Snakebite: WHO Guidelines for the management of snakebites, 2nd ed. 2016.
 */
import type { DifferentialRule } from './types';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const cx = (id: string, weight: number, reason: string) => s(`complaint.${id}`, 'yes', weight, reason);
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[]; sex?: 'male' | 'female'; minAgeYears?: number; maxAgeYears?: number } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

const HAND = 'exam.local_hand';
const HT = 'exam.cond_hand_trauma_exam';
const SHARP = ['Glass cut', 'Knife / kitchen injury', 'Assault — machete / sharp'];

export const PLASTIC_HAND_DIFFERENTIALS: DifferentialRule[] = [
  // ── Hand: tendons ─────────────────────────────────────────────────────────
  R('extensor_tendon_injury', 'Extensor tendon division (open, by zone)', [
    s(`${HAND}.hand_extensors`, 'Extensor lag', 4, 'Extensor lag'),
    s(`${HAND}.hand_epl`, 'Absent', 4, 'EPL absent (cannot lift the thumb off the table)'),
    s(`${HAND}.hand_elson`, 'Positive — DIP rigid (central slip divided)', 4, 'Positive Elson test (central slip)'),
    s(`${HT}.ht_ex_tendon`, 'Extensor lag / mallet', 3, 'Extensor lag on the hand injury examination'),
    s(`${HT}.ht_ex_extensor_zone`, ['Zones I–II — DIP / middle phalanx (mallet)', 'Zones III–IV — PIP / proximal phalanx (central slip)', 'Zones V–VI — knuckle / back of the hand', 'Zones VII–IX — wrist / forearm', 'Thumb TI–TV'], 3, 'Extensor zone of the divided tendon recorded'),
    s('c.injury_mechanism', [...SHARP, 'Punch — tooth wound over a knuckle (fight bite)'], 1, 'Sharp wound or tooth wound on the dorsum'),
  ], ['X-ray (fracture, foreign body, tooth fragment)', 'Explore any dorsal wound over a joint: partial divisions are missed on examination'],
  ['Repair in theatre within days (zones V–VII: core suture; zones I–II: running / splint)', 'Zone V over the MCP joint: treat as a fight bite until proven otherwise (washout, leave open, co-amoxiclav)', 'Relative motion extension splint or static splint per zone; hand therapy (BSSH)']),
  R('mallet_finger', 'Mallet finger (terminal extensor disruption, zone I)', [
    s(`${HAND}.hand_cascade`, 'Mallet finger', 4, 'Drooping fingertip, cannot actively straighten the DIP'),
    s(`${HT}.ht_ex_tendon`, 'Extensor lag / mallet', 3, 'Extensor lag at the DIP'),
    s('c.injury_mechanism', 'Fingertip jammed / struck end-on (closed)', 2, 'Fingertip jammed (forced flexion)'),
  ], ['Lateral X-ray of the finger (bony mallet: fragment size; volar subluxation of the distal phalanx)'],
  ['Closed tendinous / small bony mallet: continuous extension splint of the DIP only for 6–8 weeks (then 2–4 weeks at night); never let the tip drop during skin care', 'Volar subluxation or a fragment over a third of the joint: surgical fixation (e.g. extension-block K-wire)', 'Open mallet: repair of tendon and skin; chronic mallet with swan-neck: consider reconstruction'],
  { icd10: 'M20.01' }),
  R('jersey_finger', 'Jersey finger (closed FDP avulsion)', [
    s(`${HAND}.hand_fdp`, 'Absent in a finger', 4, 'Cannot bend the fingertip (FDP absent)'),
    s('c.injury_mechanism', ['Fingertip jammed / struck end-on (closed)', 'Sports'], 2, 'Forced extension of a flexed finger (gripping a jersey)'),
    s(`${HAND}.hand_deficit_digits`, 'Ring', 1, 'Ring finger (commonest)'),
  ], ['X-ray of the finger (bony avulsion; Leddy–Packer type)', 'Ultrasound if the level of the retracted tendon is uncertain'],
  ['URGENT hand surgery: reinsertion within 7–10 days (type I retracts into the palm and loses its blood supply — repair within days)', 'Late presentation: tenodesis / DIP fusion or two-stage graft'],
  { icd10: 'S66.0' }),
  R('boutonniere_deformity', 'Boutonnière deformity / central slip injury', [
    s(`${HAND}.hand_cascade`, 'Boutonnière (PIP flexed, DIP hyperextended)', 4, 'PIP flexion with DIP hyperextension'),
    s(`${HAND}.hand_elson`, 'Positive — DIP rigid (central slip divided)', 4, 'Positive Elson test'),
    s(`${HT}.ht_ex_extensor_zone`, 'Zones III–IV — PIP / proximal phalanx (central slip)', 3, 'Zone III–IV injury'),
    s('c.injury_mechanism', 'Fingertip jammed / struck end-on (closed)', 1, 'Jammed finger over the PIP joint'),
  ], ['X-ray of the finger (avulsion fracture of the middle phalanx base, PIP volar dislocation)'],
  ['Acute closed: PIP extension splint for 6 weeks with active DIP flexion exercises; open: repair the central slip', 'Established deformity: therapy (serial casting) first; reconstruction only if passively correctable and therapy fails'],
  { icd10: 'M20.02' }),
  R('swan_neck_deformity', 'Swan-neck deformity', [
    s(`${HAND}.hand_cascade`, 'Swan-neck (PIP hyperextended, DIP flexed)', 4, 'PIP hyperextension with DIP flexion'),
    s(`${HAND}.hand_joint_stability`, 'Volar plate injury / hyperextension', 2, 'Lax volar plate'),
    s('c.hand_previous', ['Injury', 'Both'], 1, 'Previous injury (untreated mallet)'),
  ], ['X-ray (joint surfaces); screen for rheumatoid arthritis (RF / anti-CCP) if several digits'],
  ['Silver-ring or figure-of-eight splint; treat the cause (mallet, volar plate, intrinsic tightness)', 'Surgery (spiral oblique retinacular ligament reconstruction, FDS tenodesis, fusion) per joint stiffness (Nalebuff type)'],
  { icd10: 'M20.03' }),

  // ── Hand: emergencies and infection ──────────────────────────────────────
  R('high_pressure_injection', 'High-pressure injection injury', [
    s('c.injury_mechanism', 'High-pressure injection (paint / grease / hydraulic)', 5, 'High-pressure injection mechanism'),
    s(`${HAND}.hand_injection_wound`, 'Yes', 5, 'Pinhole wound with swelling after an injection'),
    cx('high_pressure_injection', 3, 'High-pressure injection injury'),
    s(`${HAND}.hand_compartments`, ['Tense', 'Pain on passive stretch (intrinsics / finger extension)'], 2, 'Tense hand / pain on passive stretch'),
  ], ['X-ray (lead-based paint and grease outline the spread; subcutaneous air)', 'Do not wait for imaging or swelling to declare itself'],
  ['SURGICAL EMERGENCY — the innocent-looking pinhole hides extensive tissue damage: emergency exploration, decompression and debridement of all injected material (amputation risk rises with organic solvents and delay over 6 hours)', 'Elevation, tetanus, broad-spectrum antibiotics per local guideline; no digital block', 'Return to theatre for second-look debridement; early hand therapy'],
  { dangerous: true, icd10: 'S69.9' }),
  R('herpetic_whitlow', 'Herpetic whitlow (do not incise)', [
    s(`${HAND}.hand_infection_site`, 'Pulp (felon)', 1, 'Fingertip involved'),
    s('exam.local_skin_lesion.lesion_surface', ['Crusted', 'Ulcerated'], 2, 'Vesicles / crusting on the finger'),
    s('c.rash_type', 'Blisters / bullae', 3, 'Clustered vesicles'),
    s('c.hand_penetrating', 'No', 1, 'No penetrating injury'),
  ], ['Clinical; viral swab (HSV PCR) of a vesicle if uncertain'],
  ['Do NOT incise (risk of secondary infection and spread); oral aciclovir if within 48 h, analgesia, cover the lesion', 'Look for orolabial / genital source; HIV test if recurrent or severe'],
  { icd10: 'B00.8' }),
  R('de_quervain', "De Quervain's tenosynovitis", [
    s(`${HAND}.hand_finkelstein`, 'Positive', 4, 'Positive Finkelstein / Eichhoff test'),
    s('c.hand_radial_wrist', 'Yes', 3, 'Radial wrist pain on gripping / lifting'),
    s(`${HAND}.hand_cmc_grind`, 'Negative', 1, 'CMC grind negative'),
  ], ['Clinical; X-ray if CMC arthritis or scaphoid pathology is possible'],
  ['Thumb spica splint and activity change; NSAID if suitable', 'Corticosteroid injection into the first dorsal compartment (about 70–80% respond; may need a second)', 'Surgical release of the first dorsal compartment (release the EPB sub-compartment; protect the superficial radial nerve)'],
  { icd10: 'M65.4' }),
  R('thumb_cmc_oa', 'Thumb carpometacarpal (basal joint) osteoarthritis', [
    s(`${HAND}.hand_cmc_grind`, 'Positive', 4, 'Positive CMC grind test'),
    s('c.hand_thumb_base', 'Yes', 3, 'Thumb-base pain on pinch / opening jars'),
    d('age_over_50', 1, 'Older age'),
  ], ['X-ray of the thumb (Eaton–Littler stage; Robert view)'],
  ['Thumb splint (hand-based), analgesia, hand therapy (joint protection)', 'Intra-articular steroid injection for short-term relief', 'Trapeziectomy (± ligament reconstruction) or arthrodesis when conservative care fails'],
  { icd10: 'M18.9' }),
  R('scaphoid_fracture', 'Scaphoid fracture (do not miss)', [
    s(`${HAND}.hand_snuffbox`, 'Tender', 4, 'Snuffbox / scaphoid tubercle tenderness'),
    s('c.injury_mechanism', 'Fall on outstretched hand', 2, 'Fall on the outstretched hand'),
  ], ['Scaphoid series X-rays (4 views); if normal but clinically suspected: MRI (or CT) — repeat X-ray at 10–14 days only if MRI is unavailable (BOAST / NICE NG38)'],
  ['Immobilise in a below-elbow cast / splint until excluded', 'Displaced, proximal pole or delayed union: screw fixation', 'Missed fracture risks nonunion and avascular necrosis'],
  { dangerous: true, icd10: 'S62.0' }),
  R('metacarpal_neck_fracture', "Metacarpal neck fracture (boxer's fracture)", [
    s('c.injury_mechanism', ['Punch — tooth wound over a knuckle (fight bite)', 'Assault — blunt'], 2, 'Punch injury'),
    s(`${HAND}.hand_bones`, ['Tender', 'Deformity'], 2, 'Tender / depressed knuckle'),
    s(`${HAND}.hand_cascade`, 'Scissoring on making a fist (rotational malalignment)', 3, 'Rotational malalignment'),
    s(`${HAND}.hand_knuckle_wound`, ['Yes — skin only', 'Yes — into the joint / tendon (seen at exploration or on flexion)'], 2, 'Wound over the knuckle (fight bite)'),
  ], ['X-ray of the hand (AP, oblique, lateral)', 'Check rotation clinically with the fingers flexed'],
  ['Fifth metacarpal neck: most are treated functionally (buddy strapping, early movement) even with angulation up to about 70°', 'Rotational malalignment or marked shortening: reduction and K-wire / fixation', 'Any wound over the knuckle: manage as a fight bite'],
  { icd10: 'S62.3' }),
  R('bennett_rolando', 'Thumb metacarpal base fracture (Bennett / Rolando)', [
    s(`${HAND}.hand_bones`, ['Tender', 'Deformity'], 1, 'Tender base of thumb'),
    s(`${HAND}.hand_deficit_digits`, 'Thumb', 1, 'Thumb affected'),
    s('c.injury_mechanism', ['Punch — tooth wound over a knuckle (fight bite)', 'Fall on outstretched hand', 'Sports', 'Assault — blunt'], 1, 'Axial load on the flexed thumb'),
    s(`${HAND}.hand_snuffbox`, 'Tender', 1, 'Radial wrist / thumb base tenderness'),
  ], ['X-ray of the thumb (true AP — Robert view — and lateral)'],
  ['Intra-articular: reduction and fixation (K-wire or screws), as the APL pulls the shaft into subluxation', 'Thumb spica protection; hand therapy'],
  { icd10: 'S62.2' }),
  R('thumb_ucl_injury', "Thumb ulnar collateral ligament injury (skier's / gamekeeper's thumb)", [
    s(`${HAND}.hand_joint_stability`, 'Collateral ligament laxity (e.g. thumb UCL)', 4, 'Laxity of the thumb MCP ulnar collateral ligament'),
    s(`${HAND}.hand_deficit_digits`, 'Thumb', 1, 'Thumb'),
    s('c.injury_mechanism', ['Sports', 'Fall on outstretched hand'], 1, 'Forced abduction of the thumb'),
  ], ['X-ray before stress testing (avulsion fracture)', 'Stress test at 30° flexion and in extension (> 30° or > 15° more than the other side = complete); ultrasound / MRI for a Stener lesion'],
  ['Partial: thumb spica splint 4–6 weeks', 'Complete rupture or Stener lesion: surgical repair within 3 weeks'],
  { icd10: 'S63.6' }),

  // ── Hand: nerves and brachial plexus ─────────────────────────────────────
  R('radial_tunnel', 'Radial tunnel syndrome / posterior interosseous nerve compression', [
    s('c.hand_elbow', 'Aching outer forearm, worse with wrist / finger extension', 3, 'Aching extensor forearm pain'),
    s(`${HAND}.hand_radial`, 'Motor loss', 3, 'Finger-drop with wrist extension spared (PIN palsy)'),
    s('exam.msk.msk_feel', 'Tender', 1, 'Tender over the radial tunnel'),
  ], ['Nerve conduction / EMG (often normal in radial tunnel syndrome; abnormal in PIN palsy)', 'Ultrasound / MRI if a mass (lipoma, ganglion) or progressive palsy'],
  ['Activity change, splint, therapy; steroid injection for diagnosis', 'Decompression for progressive motor loss (PIN palsy) or failed conservative care'],
  { icd10: 'G56.3' }),
  R('lateral_epicondylitis', 'Lateral elbow tendinopathy (tennis elbow)', [
    s('c.hand_elbow', 'Pain at the outer elbow on gripping', 4, 'Lateral elbow pain on gripping'),
    s('exam.msk.msk_feel', 'Tender', 1, 'Tender lateral epicondyle'),
  ], ['Clinical'], ['Activity modification, eccentric exercises, physiotherapy; most settle within a year', 'Steroid injection gives short-term relief only (worse at 1 year)']),
  R('brachial_plexus_injury', 'Traumatic brachial plexus injury', [
    cx('brachial_plexus', 2, 'Arm paralysis after injury'),
    s('c.injury_mechanism', ['Road traffic — motorcycle', 'Fall from height'], 2, 'High-energy traction injury (motorcycle)'),
    s('exam.limb_neuro.ln_motor', ['Weak', 'Paralysed'], 2, 'Upper-limb weakness / paralysis'),
    s(`${HAND}.hand_median`, ['Motor loss', 'Both'], 1, 'Median deficit'),
    s(`${HAND}.hand_ulnar`, ['Motor loss', 'Both'], 1, 'Ulnar deficit'),
    s('exam.neuro.pupils', 'Unequal', 2, 'Horner syndrome (lower root avulsion)'),
  ], ['Document every muscle (MRC grade) and dermatome; Horner sign, Tinel over the supraclavicular fossa', 'X-ray clavicle / shoulder / cervical spine; CT myelography or MRI at 3–4 weeks for root avulsion', 'Check radial and subclavian pulses (associated vascular injury)', 'Nerve conduction / EMG at 3–4 weeks as a baseline'],
  ['Open injury or vascular injury: early exploration', 'Closed: physiotherapy to keep joints supple; explore if no recovery by about 3 months (nerve grafts / transfers before 6 months for best results)', 'Pain management; refer to a brachial plexus surgeon']),
  R('obstetric_brachial_plexus', "Brachial plexus birth injury (Erb / total palsy)", [
    cx('brachial_plexus', 1, 'Arm weakness'),
    s('c.def_onset', 'Birth', 3, 'Present since birth'),
    s('c.def_pregnancy', 'Birth trauma', 3, 'Difficult delivery (shoulder dystocia)'),
    s('exam.limb_neuro.ln_motor', ['Weak', 'Paralysed'], 1, 'Arm weakness'),
  ], ['Record the active movements (Toronto / Active Movement Scale) at each visit', 'X-ray clavicle / humerus (fracture); shoulder ultrasound for posterior subluxation'],
  ['Daily passive range-of-motion exercises by the parents from 2–3 weeks', 'No biceps recovery by about 3 months (or total palsy with Horner sign): refer for nerve reconstruction', 'Watch for shoulder internal-rotation contracture / dislocation'],
  { maxAgeYears: 18 }),

  // ── Hand: congenital ─────────────────────────────────────────────────────
  R('radial_longitudinal_deficiency', 'Radial longitudinal deficiency / thumb hypoplasia', [
    cx('congenital_hand', 1, 'Congenital hand difference'),
    s('exam.cond_congenital_hand_exam.chd_ex_forearm', ['Radial deviation of the wrist', 'Short forearm'], 4, 'Radially deviated wrist / short forearm'),
    s('exam.cond_congenital_hand_exam.chd_ex_thumb', ['Small but stable', 'Unstable CMC / absent', 'Absent'], 3, 'Hypoplastic or absent thumb'),
    s('c.chd_type', ['Thumb hypoplasia / absent thumb', 'Radial longitudinal deficiency (radial club hand)'], 3, 'Radial-sided difference'),
  ], ['X-rays of both upper limbs', 'FBC and film (TAR, Fanconi anaemia: chromosome breakage test), echocardiogram (Holt–Oram), renal ultrasound and spine X-ray (VACTERL)'],
  ['Stretching and splinting from birth', 'Centralisation / radialisation; pollicisation for an absent or unstable (Blauth IIIB–V) thumb, usually at 1–2 years'],
  { icd10: 'Q71.4' }),
  R('constriction_band_syndrome', 'Constriction band (amniotic band) syndrome', [
    cx('congenital_hand', 1, 'Congenital hand difference'),
    s('c.syn_assoc', 'Rings or missing fingertips (possible amniotic band)', 4, 'Constriction rings / fingertip loss'),
    s('exam.cond_syndactyly_exam.syn_ex_screen', 'Constriction rings / fingertip loss (amniotic band)', 4, 'Constriction rings on examination'),
    s('c.chd_type', 'Constriction band', 4, 'Constriction band'),
  ], ['Assess distal perfusion and lymphoedema beyond the ring', 'X-rays'],
  ['URGENT release if the band threatens distal circulation (neonate)', 'Staged Z-plasty release of rings; release of acrosyndactyly', 'Toe-to-hand / distraction for missing digits in selected children'],
  { icd10: 'Q79.8' }),

  // ── Skin tumours ─────────────────────────────────────────────────────────
  R('dfsp', 'Dermatofibrosarcoma protuberans (DFSP)', [
    s('exam.local_skin_lesion.lesion_depth_feel', 'Indurated plaque', 3, 'Firm indurated plaque'),
    s('exam.local_lump.lump_surface', 'Nodular', 2, 'Nodular, protuberant surface'),
    s('exam.local_lump.lump_mobility', 'Fixed to skin', 1, 'Attached to the skin'),
    s('c.lump_growth', 'Slow (months–years)', 1, 'Slow growth over years'),
    s('c.lesion_previous_treatment', 'Recurred after treatment', 2, 'Recurred after excision'),
    s('c.lesion_site', ['Chest wall', 'Upper back', 'Shoulder', 'Upper arm', 'Thigh'], 1, 'Trunk / proximal limb'),
  ], ['Incisional / punch biopsy (CD34 positive); MRI for extent before excision', 'Chest imaging only for fibrosarcomatous change'],
  ['Margin-controlled excision (Mohs / slow Mohs) or wide excision with 2–3 cm margins including deep fascia; delayed reconstruction until margins are clear (NCCN DFSP)', 'Imatinib for unresectable or metastatic disease (oncology)', 'Tumour board; long-term follow-up for local recurrence'],
  { dangerous: true, icd10: 'C44.9' }),
  R('actinic_keratosis', 'Actinic keratosis (premalignant)', [
    s('c.lesion_albinism', 'Yes', 3, 'Albinism'),
    s('exam.local_skin_lesion.lesion_surface', ['Scaly', 'Crusted'], 2, 'Rough scaly lesion'),
    s('c.lesion_sun', 'High', 1, 'High sun exposure'),
  ], ['Biopsy any lesion that is thick, tender, bleeding or growing (SCC)'],
  ['Cryotherapy, 5-fluorouracil cream or curettage; strict photoprotection (wide-brimmed hat, long sleeves, sunscreen SPF 30+)', 'Albinism: 6–12-monthly skin surveillance (cSCC is the main cause of death)']),
  R('subungual_haematoma', 'Subungual haematoma', [
    s('c.injury_mechanism', ['Crush', 'Fingertip jammed / struck end-on (closed)'], 3, 'Crush to the nail'),
    s('c.onset', ['Sudden (seconds–minutes)', 'Acute (hours)'], 1, 'Sudden onset after injury'),
    s('exam.local_skin_lesion.lesion_nail_signs', 'Longitudinal streak under 3 mm, uniform', 1, 'Pigment within the nail plate'),
  ], ['X-ray (tuft fracture)', 'If no clear injury, or the mark does not grow out with the nail in 2–3 months: biopsy to exclude subungual melanoma'],
  ['Trephine if painful and acute; nail-bed repair only if the nail is disrupted', 'Photograph and review until it grows out'],
  { against: [s('exam.local_skin_lesion.lesion_nail_signs', ['Pigment on the nail fold (Hutchinson sign)', 'Streak over 3 mm, irregular or widening', 'Nail destruction / mass'], 4, 'Hutchinson sign / widening streak — melanoma until proven otherwise')] }),
  R('mpnst', 'Malignant peripheral nerve sheath tumour (in NF1)', [
    s('c.lump_growth', ['Rapid (weeks)', 'Very rapid (days)'], 3, 'Rapid growth of a neurofibroma'),
    s('c.lump_painful', ['Became painful recently', 'Painful'], 2, 'New, persistent pain'),
    s('exam.local_lump.lump_consistency', 'Hard', 2, 'Change to a hard consistency'),
    s('exam.local_skin_lesion.lesion_cafe_au_lait', 'Yes', 1, 'NF1 features'),
  ], ['MRI ± PET-CT where available; core biopsy at a sarcoma unit'],
  ['Sarcoma MDT; wide excision ± radiotherapy'], { dangerous: true, icd10: 'C47.9' }),

  // ── Vascular anomalies (ISSVA 2018) ──────────────────────────────────────
  R('capillary_malformation', 'Capillary malformation (port-wine stain)', [
    s('exam.cond_vascular_anomaly_exam.va_ex_type', 'Capillary malformation (flat, port-wine)', 4, 'Flat, port-wine stain'),
    s('c.va_onset', 'At birth (fully formed)', 2, 'Present at birth, grows with the child'),
  ], ['Facial V1 (forehead / upper lid) distribution: ophthalmology (glaucoma) and neurology / MRI (Sturge–Weber)', 'Limb overgrowth: leg-length check'],
  ['Pulsed-dye laser where available; camouflage', 'Lifelong — does not involute (unlike infantile haemangioma)']),
  R('lymphatic_malformation', 'Lymphatic malformation (incl. cystic hygroma)', [
    s('exam.cond_vascular_anomaly_exam.va_ex_type', 'Lymphatic malformation (cystic)', 4, 'Cystic, transilluminating mass'),
    s('exam.local_lump.lump_transillumination', 'Positive', 2, 'Transilluminates'),
    s('c.lump_noticed', 'Present since birth', 1, 'Present since birth'),
    s('exam.local_lump.lump_consistency', ['Cystic', 'Soft'], 1, 'Soft / cystic'),
  ], ['Ultrasound; MRI for extent (neck: airway)'],
  ['Neck / tongue with airway compromise: URGENT airway assessment', 'Sclerotherapy (macrocystic) or excision; sirolimus for complex disease (vascular anomalies MDT)']),
  R('arteriovenous_malformation', 'Arteriovenous malformation (high-flow)', [
    s('exam.cond_vascular_anomaly_exam.va_ex_type', 'Arteriovenous malformation (warm, pulsatile, thrill)', 4, 'Warm, pulsatile lesion with a thrill'),
    s('exam.cond_vascular_anomaly_exam.va_ex_thrill', 'Present', 3, 'Thrill / bruit'),
    s('exam.local_lump.lump_pulsation', ['Transmitted', 'Expansile'], 2, 'Pulsatile'),
    s('exam.local_lump.lump_warm', 'Warm', 1, 'Warm'),
  ], ['Duplex ultrasound, MRI / MRA or CT angiography', 'Do not biopsy or partially excise (torrential bleeding, worsening)'],
  ['Vascular anomalies MDT: embolisation ± complete excision and reconstruction', 'Bleeding or ulceration: URGENT review'],
  { dangerous: true, icd10: 'Q27.3' }),

  // ── Head and face ────────────────────────────────────────────────────────
  R('orbital_floor_fracture', 'Orbital floor (blow-out) fracture', [
    s('exam.head_neck.hn_eye_movement', ['Diplopia on upgaze / restricted upgaze', 'Restricted with pain, nausea or bradycardia (entrapment)'], 4, 'Restricted upgaze / diplopia'),
    s('exam.head_neck.hn_infraorbital', 'Reduced', 3, 'Infraorbital numbness'),
    s('exam.head_neck.hn_facial_bones', 'Step / tenderness', 1, 'Orbital rim step / tenderness'),
  ], ['CT face / orbits (coronal)', 'Visual acuity and ophthalmology review (globe injury, retrobulbar haematoma)'],
  ['Entrapment with nausea / bradycardia (white-eyed blow-out, especially children): EMERGENCY release', 'Otherwise repair within 2 weeks for persistent diplopia, enophthalmos over 2 mm or a large floor defect', 'No nose blowing; maxillofacial / oculoplastic referral'],
  { dangerous: true, icd10: 'S02.3' }),
  R('nasal_fracture', 'Nasal fracture ± septal haematoma', [
    s('exam.head_neck.hn_nose', ['Deformity', 'Septal haematoma'], 3, 'Nasal deformity / septal swelling'),
    s('exam.head_neck.hn_nose', 'Septal haematoma', 2, 'Septal haematoma (must drain)'),
    s('c.injury_mechanism', ['Assault — blunt', 'Sports'], 1, 'Blow to the nose'),
  ], ['Clinical (X-ray not needed for an isolated nasal fracture); look for CSF rhinorrhoea'],
  ['Septal haematoma: drain the same day (septal necrosis, saddle nose, abscess)', 'Closed reduction at 5–10 days once swelling settles (within 2–3 weeks); ENT / plastic review'],
  { icd10: 'S02.2' }),
  R('mandible_fracture', 'Mandible fracture', [
    s('exam.head_neck.hn_facial_bones', ['Malocclusion', 'Step / tenderness'], 3, 'Malocclusion / step'),
    s('exam.head_neck.hn_mouth_opening', 'Reduced / trismus', 2, 'Trismus'),
    s('exam.oral.oral_mucosa', 'Ulcer', 1, 'Intra-oral laceration (open fracture)'),
  ], ['OPG and PA mandible (or CT face)', 'Airway assessment (bilateral parasymphyseal: tongue falls back)'],
  ['Airway first; antibiotics for open (tooth-bearing) fractures per local guideline', 'ORIF / intermaxillary fixation by maxillofacial surgery'], { icd10: 'S02.6' }),
  R('ramsay_hunt', 'Ramsay Hunt syndrome (herpes zoster oticus)', [
    s('exam.facial_nerve.fn_cause_signs', 'Vesicles in the ear / palate (Ramsay Hunt)', 5, 'Vesicles in the ear or palate'),
    s('exam.facial_nerve.fn_forehead', 'Weak with the rest of the face (lower motor neurone)', 1, 'Lower motor neurone palsy'),
  ], ['Hearing assessment'], ['Oral steroid and antiviral within 72 h per guideline; eye protection; ENT review']),
  R('established_facial_palsy', 'Long-standing facial palsy (reanimation candidate)', [
    s('exam.facial_nerve.fn_synkinesis', 'Present', 3, 'Synkinesis / contracture'),
    s('exam.facial_nerve.fn_hb_grade', ['IV — moderately severe (incomplete eye closure)', 'V — severe (barely perceptible movement)', 'VI — total paralysis'], 2, 'Severe dysfunction'),
    s('c.course', 'Static / unchanged', 1, 'No further recovery'),
  ], ['Duration since onset (under 12–18 months: nerve transfer still possible; later: free functional muscle transfer)', 'EMG for residual innervation'],
  ['Eye first: lubricants, taping, upper-lid loading (gold / platinum weight), lower-lid tightening', 'Dynamic reanimation (masseteric / hypoglossal nerve transfer, cross-facial nerve graft, free gracilis) or static sling', 'Botulinum toxin and therapy for synkinesis']),
  R('prominent_ears', 'Prominent ears', [
    s('exam.head_neck.hn_ears', 'Prominent (bat) ear(s)', 4, 'Prominent ear(s)'),
    s('c.def_onset', 'Birth', 1, 'Since birth'),
  ], ['Clinical (antihelical fold, conchal excess)'],
  ['Neonate (first weeks): ear moulding splints', 'Otoplasty from about 5–6 years when the child wishes it'], { icd10: 'Q17.5' }),
  R('torn_earlobe', 'Torn / split earlobe', [
    s('exam.head_neck.hn_ears', 'Torn / split earlobe', 4, 'Split earlobe'),
    s('c.scar_cause', 'Ear piercing', 1, 'Earring / piercing'),
  ], ['Check for keloid tendency (previous keloids, family history)'],
  ['Repair with a Z-plasty or notch-preserving closure; re-pierce away from the scar after 6 weeks', 'Keloid-prone: post-operative steroid / pressure earring']),
  R('craniosynostosis', 'Craniosynostosis', [
    cx('skull_shape', 2, 'Abnormal head shape'),
    s('c.def_onset', 'Birth', 2, 'Present from birth'),
    s('exam.head_neck.hn_face', ['Asymmetry', 'Deformity'], 2, 'Skull / face asymmetry'),
    s('exam.neuro.pupils', ['Unequal', 'Fixed'], 1, 'Neurological signs'),
  ], ['Skull X-ray or low-dose 3D CT; fundoscopy (raised intracranial pressure)', 'Genetics if syndromic (Apert, Crouzon, Pfeiffer — look at hands and feet)'],
  ['Refer to a craniofacial unit: surgery usually in the first year (strip craniectomy / spring-assisted early, cranial vault remodelling later)', 'Raised intracranial pressure or airway / eye exposure: urgent'], { maxAgeYears: 18 }),
  R('positional_plagiocephaly', 'Positional (deformational) plagiocephaly', [
    cx('skull_shape', 2, 'Abnormal head shape'),
    s('exam.head_neck.hn_face', 'Asymmetry', 1, 'Parallelogram head shape, ear forward on the flat side'),
    s('c.def_onset', 'Childhood', 1, 'Noticed after birth'),
  ], ['Clinical (vertex view: parallelogram vs trapezoid shape); torticollis check'],
  ['Repositioning, tummy time, physiotherapy for torticollis', 'Helmet therapy only for severe cases where available'], { maxAgeYears: 5 }),
  R('velopharyngeal_insufficiency', 'Velopharyngeal insufficiency (after cleft palate repair)', [
    s('c.def_function', 'Speech', 3, 'Speech problem'),
    s('c.cleft_speech', ['Nasal-sounding speech', 'Air escapes through the nose / nasal regurgitation'], 4, 'Hypernasal speech / nasal emission'),
  ], ['Speech and language therapy assessment; nasendoscopy / videofluoroscopy'],
  ['Speech therapy; palate re-repair (e.g. Furlow) or pharyngoplasty / pharyngeal flap by the cleft team']),
  R('oronasal_fistula', 'Oronasal (palatal) fistula', [
    s('exam.oral.oral_palate', 'Fistula', 5, 'Palatal fistula'),
    s('c.cleft_speech', 'Air escapes through the nose / nasal regurgitation', 2, 'Nasal regurgitation of fluids'),
  ], ['Examine the palate with good light; speech assessment'],
  ['Symptomatic fistula: repair (local / tongue / FAMM flap), often with alveolar bone grafting at 8–11 years', 'Obturator if surgery is not yet possible']),

  // ── Breast and aesthetic ─────────────────────────────────────────────────
  R('breast_asymmetry', 'Breast asymmetry', [
    s('exam.breast_recon.brx_shape', 'Asymmetry of volume', 4, 'Asymmetry of volume'),
    s('c.bra_concern', 'Asymmetry', 2, 'Concern about asymmetry'),
    s('exam.cond_breast_hypertrophy_exam.bh_ex_asymmetry', 'Asymmetric', 2, 'Asymmetry on examination'),
  ], ['Check the chest wall (Poland syndrome: absent pectoralis)', 'Breast ultrasound / mammography (age-appropriate) before surgery'],
  ['Wait for breast development to finish (stable for a year)', 'Reduction, mastopexy or augmentation of one or both sides; fat grafting']),
  R('tuberous_breast', 'Tuberous (constricted) breast', [
    s('exam.breast_recon.brx_shape', 'Tuberous / constricted base', 5, 'Narrow base, high fold, herniated areola'),
    s('c.bra_concern', 'Tubular / constricted breast', 3, 'Tubular breast concern'),
  ], ['Classify (Grolleau); breast ultrasound if a lump'],
  ['Release of the constricted base (radial scoring), lowering of the fold, areolar reduction ± implant or fat grafting, after development is complete'],
  { sex: 'female' }),
  R('capsular_contracture', 'Capsular contracture', [
    s('exam.breast_recon.brx_baker', ['III — firm, looks abnormal', 'IV — hard, painful, distorted'], 4, 'Baker III–IV'),
    s('c.bra_implant_symptoms', ['Hardening / tightness', 'Change in shape', 'Pain'], 2, 'Hardening, shape change or pain'),
  ], ['Ultrasound / MRI of the implants (rupture)'],
  ['Baker III–IV: capsulectomy and implant exchange (consider a new pocket); no closed capsulotomy']),
  R('implant_rupture', 'Breast implant rupture', [
    s('c.bra_implant_years', 'Over 10', 2, 'Implant over 10 years old'),
    s('c.bra_implant_symptoms', ['Change in shape', 'Lump in the breast or armpit'], 2, 'Shape change / silicone lump'),
    s('exam.breast_recon.brx_implant_signs', ['Malposition', 'Mass / lump'], 2, 'Malposition / lump'),
  ], ['Ultrasound; MRI is the most sensitive for silicone rupture'],
  ['Removal or exchange of the ruptured implant with capsulectomy as needed']),
  R('breast_implant_infection', 'Breast implant infection / threatened implant', [
    s('exam.breast_recon.brx_implant_signs', ['Red, warm (infection)', 'Exposed / threatened implant'], 5, 'Red, warm breast or exposed implant'),
    s('c.bra_implant_symptoms', ['Redness / discharge', 'Implant visible / exposed'], 3, 'Redness, discharge or exposure'),
    d('fever', 1, 'Fever'),
  ], ['FBC, CRP, blood cultures if febrile; ultrasound for a collection', 'Culture of any fluid'],
  ['Early mild cellulitis: antibiotics per guideline with close review', 'Exposed implant, abscess or failure to settle: removal of the implant (delayed replacement after 3–6 months)'],
  { dangerous: true }),
  R('bia_alcl', 'Breast implant-associated anaplastic large-cell lymphoma (BIA-ALCL)', [
    s('c.bra_implant_symptoms', 'Late swelling of the breast (over 1 year after surgery)', 4, 'Late seroma (over 1 year after implantation)'),
    s('c.bra_implant_surface', 'Textured', 2, 'Textured implant'),
    s('exam.breast_recon.brx_implant_signs', ['Fluid collection (seroma)', 'Mass / lump'], 3, 'Periprosthetic fluid or mass'),
  ], ['Ultrasound-guided aspiration of the fluid: cytology, CD30 immunohistochemistry and flow cytometry (state the BIA-ALCL query)', 'PET-CT if confirmed'],
  ['Refer to the breast / lymphoma MDT; total capsulectomy with implant removal (and contralateral) is the usual treatment', 'Report to the regulator / implant registry'],
  { dangerous: true, icd10: 'C84.7' }),
  R('breast_reconstruction_candidate', 'Post-mastectomy defect — reconstruction planning', [
    cx('post_mastectomy', 2, 'Reconstruction request after mastectomy'),
    s('c.bra_previous_surgery', 'Mastectomy', 2, 'Previous mastectomy'),
    s('exam.breast_recon.brx_shape', 'Post-mastectomy chest wall', 2, 'Post-mastectomy chest wall'),
  ], ['Oncology status and timing of adjuvant radiotherapy', 'BMI, smoking, diabetes; donor-site assessment (abdomen, back)', 'Breast imaging of the other side (age-appropriate)'],
  ['Discuss options: implant-based (expander), latissimus dorsi, abdominal free flap (DIEP / TRAM) or no reconstruction (prosthesis) — radiotherapy favours autologous tissue', 'Stop smoking 4–6 weeks before surgery; nipple reconstruction later']),
  R('body_dysmorphic_disorder', 'Body dysmorphic disorder (screen before aesthetic surgery)', [
    s('c.aes_preoccupation', 'Yes', 4, 'Preoccupation / distress out of proportion'),
    s('c.aes_goal', 'Vague / unrealistic expectations', 2, 'Vague or unrealistic goal'),
    s('c.aes_previous', ['Liposuction / BBL', 'Abdominoplasty', 'Breast surgery', 'Fillers (hyaluronic acid)', 'Botulinum toxin'], 1, 'Repeated cosmetic procedures'),
  ], ['Structured screen (e.g. BDDQ / Dysmorphic Concern Questionnaire)'],
  ['Defer aesthetic surgery; refer for psychological assessment — surgery rarely helps and dissatisfaction is common']),
  R('silicone_granuloma', 'Foreign-body granuloma / complication after injected silicone or filler', [
    s('c.aes_previous', 'Injected industrial silicone / unknown substance', 5, 'Injected industrial silicone / unknown substance'),
    s('exam.local_lump.lump_consistency', ['Firm', 'Hard'], 1, 'Firm nodules'),
  ], ['Ultrasound / MRI for extent; biopsy if uncertain'],
  ['Avoid incision of inflamed nodules where possible; antibiotics only for infection', 'Excision of discrete granulomas; extensive disease may need staged excision and reconstruction']),

  // ── Wounds and soft tissue ───────────────────────────────────────────────
  R('pilonidal_sinus', 'Pilonidal sinus disease', [
    cx('pilonidal', 3, 'Natal cleft sinus / discharge'),
    s('c.wound_site', ['Lower back / sacrum', 'Buttock'], 2, 'Natal cleft'),
    s('c.previous_episodes', ['Once before', 'Several times before', 'Recurrent / chronic'], 1, 'Recurrent discharge / abscess'),
  ], ['Clinical (midline pits); exclude fistula-in-ano, hidradenitis'],
  ['Acute abscess: off-midline incision and drainage', 'Chronic: pit picking / minimally invasive; off-midline closure (Karydakis / Bascom cleft lift / Limberg flap) for extensive or recurrent disease', 'Hair removal and hygiene']),
  R('snakebite_local_necrosis', 'Local tissue necrosis after cytotoxic snakebite', [
    cx('snake_bite', 2, 'Snake bite'),
    s('exam.local_wound.wound_surrounding', 'Dusky / necrotic patches', 3, 'Necrosis around the bite'),
    s('exam.local_wound.wound_floor', 'Necrotic / eschar', 2, 'Necrotic wound bed'),
    s('c.wound_start', 'After an insect / snake bite', 1, 'Began at the bite'),
  ], ['20WBCT and FBC (coagulopathy before any surgery)', 'Mark and photograph the edge of necrosis'],
  ['Antivenom per national protocol (cytotoxic carpet viper / spitting cobra envenoming in Nigeria)', 'Debride only demarcated dead tissue once coagulopathy is corrected; NPWT and grafting / flap', 'Fasciotomy only with proven raised compartment pressure (WHO)']),
  R('urethrocutaneous_fistula', 'Urethrocutaneous fistula (after hypospadias repair)', [
    s('c.def_onset', 'After surgery', 2, 'After previous repair'),
    s('exam.genital.gen_inspection', 'Other anomaly', 1, 'Second opening on the penis'),
    s('prior.outcome', 'Wound dehiscence', 2, 'Breakdown after the previous repair'),
  ], ['Examine during voiding (stream from the fistula); exclude distal stricture / meatal stenosis'],
  ['Wait at least 6 months after the last operation; layered fistula closure, correcting any distal obstruction'],
  { sex: 'male' }),
];
