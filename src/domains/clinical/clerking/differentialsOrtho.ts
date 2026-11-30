/**
 * Differential rules, part 5: orthopaedics and trauma (specialty audit
 * batch 2, 30 Nov 2026).
 *
 * Same contract as differentials.ts: weights only RANK suggestions (never a
 * probability); every support carries the reason the clinician sees;
 * investigations and management are for the clinician to consider, without
 * patient-specific doses. Rules lean on site-specific findings (the joint
 * examinations, the spinal neurological examination, the orthopaedic injury,
 * spine, joint and child histories) so none can come in on general answers
 * alone (engine.ts unlinked threshold). Vital-sign supports are kept small so
 * a trauma diagnosis never appears for a non-trauma complaint on vitals alone.
 *
 * Sources (cited per rule where not obvious):
 *  - ATLS 10th ed. (ACS 2018); CRASH-2 (Lancet 2010;376:23-32) tranexamic acid within 3 h.
 *  - BOA Standards for Trauma (BOASTs): open fractures (BOAST 4 / BOA–BAPRAS
 *    2020 standards), compartment syndrome (BOAST 10), supracondylar
 *    fractures in children (BOAST 11, 2020), ankle fractures (BOAST 12),
 *    distal radius fractures (2017), knee dislocation (vascular assessment),
 *    fragility hip fracture (BOAST 1; NICE CG124 2011, updated 2023).
 *  - NICE NG41 Spinal injury (2016); NICE NG38 Fractures (non-complex) (2016);
 *    NICE NG37 Fractures (complex) (2016); NICE NG59 Low back pain and sciatica
 *    (2016, updated 2020); NICE NG234 Spinal metastases and metastatic spinal
 *    cord compression (2023); GIRFT National suspected cauda equina pathway (2023);
 *    NICE NG12 (urgent X-ray for unexplained bone pain / swelling in young people).
 *  - Kocher MS et al. JBJS Am 1999;81:1662 and Caird MS et al. JBJS Am
 *    2006;88:1251 (septic hip vs transient synovitis); BSCOS / BOA limping child.
 *  - Ponseti IV. Congenital Clubfoot (1996); Global Clubfoot Initiative; Pirani S 2008.
 *  - Munns CF et al. Global consensus on nutritional rickets. J Clin Endocrinol
 *    Metab 2016;101:394-415; Thacher TD et al. NEJM 1999;341:563 (calcium-deficiency
 *    rickets in Nigerian children).
 *  - NOGG 2021 (UK osteoporosis guideline); FRAX.
 *  - Nigerian practice: traditional bone-setter gangrene and Volkmann's
 *    ischaemic contracture (Onuminya JE. ANZ J Surg 2004;74:400; Dada AA et al.
 *    Niger J Med 2009); late-presenting DDH and clubfoot; sickle-cell bone
 *    disease (Salmonella osteomyelitis).
 */
import type { DifferentialRule } from './types';
import { lab } from './labs';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const cx = (id: string, weight: number, reason: string) => s(`complaint.${id}`, 'yes', weight, reason);
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);
const ros = (symptom: string, weight: number, reason = symptom) => s(`ros.${symptom}`, 'present', weight, reason);
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[]; sex?: 'male' | 'female'; minAgeYears?: number; maxAgeYears?: number } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

// CHECK: age gates (SCFE 8–17, Perthes 3–12, supracondylar 15 or under, pulled elbow 6 or under, transient synovitis 12 or under,
// DDH 10 or under, physiological bowing 8 or under, osteosarcoma 5–35, Ewing 3–30, metastasis / myeloma 35 or over, AAA 50 or over).
// Answer strings shared with modulesOrtho.ts / examinationOrtho.ts (the integrity test checks every one).
const HIGH = 'High energy (road crash, fall over 3 m / 2 storeys, crush, gunshot, blast, ejection)';
const LOW = 'Low energy (fall from standing, twist, minor knock)';
const MINIMAL = 'Minimal or no trauma';
const NOT_WB = 'Unable to take 4 steps immediately and now (Ottawa)';
const FALL_STANDING = 'Fall from standing height (low energy)';
const TREE = 'Fall from a tree (palm-wine tapping, fruit picking)';
const BONESETTER_TIGHT = 'Tight circumferential splints (sticks / bamboo / cloth)';
const MSK = 'exam.msk';
const SH = 'exam.shoulder_exam';
const HIP = 'exam.hip_exam';
const KN = 'exam.knee_exam';
const AF = 'exam.ankle_foot_exam';
const SN = 'exam.spine_neuro';
const ATLS = 'exam.atls_primary';
const SS = 'exam.atls_secondary';
const PROSTHESIS = ['Yes — under 3 months ago', 'Yes — 3 months to 2 years ago', 'Yes — over 2 years ago'];
const KOCHER_LABS = ['ESR over 40 mm/h', 'WBC over 12 × 10⁹/L', 'CRP over 20 mg/L'];
const ASIA_DEFICIT = ['D — motor incomplete, most key muscles grade 3 or more', 'C — motor incomplete, most key muscles below grade 3', 'B — sensory incomplete (sacral sensation spared)', 'A — complete (no sacral sensation or motor)'];
const UMN = ['Up-going plantar(s)', 'Clonus', 'Hoffmann sign positive', 'Several of these'];
const PREV_CANCER = 'Previous cancer (breast, prostate, lung, kidney, thyroid, myeloma)';
const FRAGILITY_FLS = 'Fragility fracture: bone health assessment (FRAX, DXA where available, calcium, vitamin D, renal function) and a Fracture Liaison Service / falls review (NOGG 2021)';

export const ORTHO_TRAUMA_DIFFERENTIALS: DifferentialRule[] = [
  // ── Upper limb trauma ────────────────────────────────────────────────────
  R('clavicle_fracture', 'Clavicle fracture', [
    s(`${SH}.sh_look`, 'Clavicle deformity / tented skin', 4, 'Clavicle deformity / tented skin'),
    s('c.ot_region', 'Shoulder / clavicle', 2, 'Injury to the shoulder / clavicle'),
    s('c.injury_mechanism', ['Fall on outstretched hand', 'Sports', 'Road traffic — motorcycle'], 1, 'Fall on the shoulder / outstretched hand'),
  ], ['X-ray clavicle (AP and 15–30° cephalic tilt); chest X-ray after high-energy injury (pneumothorax, rib / scapula fractures)', 'Check the skin, brachial plexus and radial pulse'],
  ['Broad-arm sling and early range of movement; most heal in 6–12 weeks', 'Fixation to discuss: open or skin tented and threatened, floating shoulder, neurovascular injury, or a completely displaced / shortened (over 2 cm) midshaft fracture in an active adult (lower nonunion rate; COTS 2007)'],
  { icd10: 'S42.0' }),
  R('shoulder_dislocation', 'Shoulder dislocation (anterior / posterior) ± fracture', [
    s(`${SH}.sh_look`, 'Squared-off shoulder (anterior dislocation)', 4, 'Squared-off shoulder'),
    s(`${SH}.sh_rom`, 'Locked in internal rotation (posterior dislocation)', 4, 'Locked in internal rotation (posterior dislocation — after a fit or electric shock)'),
    s('c.ot_position', 'Arm forced up and back (abduction–external rotation)', 2, 'Arm forced into abduction and external rotation'),
    s('c.jt_dislocations', ['One', '2–5', 'More than 5'], 1, 'Previous dislocation'),
    s(`${SH}.sh_axillary_nerve`, 'Reduced / absent', 1, 'Axillary nerve deficit (document before and after reduction)'),
  ], ['X-ray AP and axillary / scapular Y view BEFORE reduction (exclude a fracture-dislocation) and after', 'Axillary nerve (regimental badge, deltoid) and pulses documented before and after reduction'],
  ['Reduce promptly with analgesia / sedation (e.g. external rotation, FARES, traction–countertraction); a fracture-dislocation of the humeral neck is reduced in theatre', 'Sling 1–3 weeks then physiotherapy', 'Under 25 / contact sport / recurrent: refer for stabilisation (Bankart / Latarjet); over 40: assess the rotator cuff at 2–3 weeks (tears are common)', 'Posterior dislocation is easily missed: insist on an axillary view'],
  { icd10: 'S43.0' }),
  R('proximal_humerus_fracture', 'Proximal humerus fracture', [
    s('c.ot_region', ['Shoulder / clavicle', 'Upper arm (humerus)'], 2, 'Shoulder / upper-arm injury'),
    s('c.injury_mechanism', FALL_STANDING, 2, 'Fall from standing height (fragility pattern)'),
    s(`${SH}.sh_axillary_nerve`, 'Reduced / absent', 1, 'Axillary nerve deficit'),
    s(`${MSK}.msk_site`, 'Humerus', 1, 'Humeral tenderness'),
  ], ['X-ray AP, scapular Y and axillary views; CT for fracture-dislocation or head-split', FRAGILITY_FLS],
  ['Most are treated in a sling / collar and cuff with pendulum exercises from about 2 weeks (PROFHER trial: surgery no better for most displaced fractures)', 'Fixation or arthroplasty: fracture-dislocation, head-split, young patient with a displaced fracture'],
  { icd10: 'S42.2' }),
  R('humeral_shaft_fracture', 'Humeral shaft fracture (± radial nerve palsy)', [
    s('c.ot_region', 'Upper arm (humerus)', 2, 'Upper-arm injury'),
    s(`${MSK}.msk_site`, 'Humerus', 2, 'Humeral shaft tenderness / deformity'),
    s('exam.limb_neuro.ln_named_nerve', 'Radial (wrist drop)', 3, 'Wrist drop (radial nerve)'),
  ], ['X-ray of the whole humerus with shoulder and elbow', 'Radial nerve function documented before and after any manipulation'],
  ['U-slab / hanging cast then functional brace (Sarmiento); fixation for open fractures, vascular injury, floating elbow, polytrauma, pathological fractures', 'Radial nerve palsy at presentation is usually neurapraxia: wrist splint and observe (most recover in 3–4 months); nerve conduction at about 6 weeks if no recovery; explore if open or the palsy follows manipulation'],
  { icd10: 'S42.3' }),
  R('supracondylar_fracture', 'Supracondylar humerus fracture (child) — check the radial pulse, hand perfusion and AIN', [
    s('c.ot_region', 'Elbow', 2, 'Elbow injury'),
    s('c.injury_mechanism', ['Fall on outstretched hand', TREE, 'Fall from height'], 1, 'Fall on the outstretched hand'),
    s(`${MSK}.msk_site`, 'Elbow', 1, 'Elbow swelling / deformity'),
    s('exam.limb_neuro.ln_named_nerve', ['Anterior interosseous (cannot make an "OK" sign)', 'Radial (wrist drop)', 'Median', 'Ulnar'], 2, 'Nerve deficit (AIN, radial, median, ulnar)'),
    s('exam.limb_vascular.lv_pulses', ['Reduced', 'Absent — Doppler signal present', 'Absent — no Doppler signal'], 3, 'Radial pulse reduced / absent'),
  ], ['X-ray elbow AP and lateral (anterior humeral line, Gartland type)', 'Document the radial pulse, hand perfusion and AIN / median / radial / ulnar nerves BEFORE treatment (BOAST 11)'],
  ['Gartland I: above-elbow backslab / collar and cuff for about 3 weeks', 'Displaced (Gartland II with deformity, III): closed reduction and K-wire fixation in theatre (lateral or crossed wires protecting the ulnar nerve); do not flex the elbow beyond 90° in a cast', 'WHITE pulseless hand: EMERGENCY reduction and vascular exploration if perfusion does not return; pink pulseless hand after reduction: observe closely in hospital', 'Elevate; hourly compartment checks — missed forearm compartment syndrome causes Volkmann\'s contracture'],
  { icd10: 'S42.4', dangerous: true, maxAgeYears: 15 }),
  R('elbow_dislocation', 'Elbow dislocation (± terrible triad)', [
    s('c.ot_region', 'Elbow', 2, 'Elbow injury'),
    s(`${MSK}.msk_deformity_type`, 'Joint dislocated', 3, 'Dislocated joint'),
    s('c.ot_position', 'Fall on outstretched hand', 1, 'Fall on the outstretched hand'),
  ], ['X-ray before and after reduction (radial head, coronoid; medial epicondyle in a child)', 'Ulnar nerve and brachial artery before and after reduction'],
  ['Reduce urgently under sedation; test stability through the arc of movement', 'Backslab at 90° for up to 1–2 weeks, then early active movement (stiffness is the commonest problem)', 'Unstable / terrible triad (radial head and coronoid fractures): surgical repair; child: an entrapped medial epicondyle needs open reduction'],
  { icd10: 'S53.1' }),
  R('forearm_fracture', 'Forearm shaft fracture (both bones / Monteggia / Galeazzi)', [
    s('c.ot_region', 'Forearm', 2, 'Forearm injury'),
    s(`${MSK}.msk_site`, 'Forearm', 2, 'Forearm deformity / tenderness'),
    s(`${MSK}.msk_deformity_type`, ['Angulation', 'Rotation'], 1, 'Angulated / rotated forearm'),
    s('exam.limb_vascular.lv_compartments', ['Tense', 'Pain on passive stretch'], 2, 'Tense forearm compartments'),
  ], ['X-ray of the whole forearm including the wrist and elbow (radiocapitellar line, DRUJ)'],
  ['Adult: open reduction and plate fixation (both bones, Monteggia, Galeazzi)', 'Child: manipulation and above-elbow cast; elastic nails if unstable', 'Hourly compartment checks'],
  { icd10: 'S52.9' }),
  R('distal_radius_fracture', 'Distal radius fracture', [
    s('c.ot_region', 'Wrist', 2, 'Wrist injury'),
    s('c.injury_mechanism', ['Fall on outstretched hand', FALL_STANDING], 2, 'Fall on the outstretched hand'),
    s(`${MSK}.msk_site`, 'Wrist', 2, 'Wrist deformity / tenderness'),
    s('exam.local_hand.hand_median', ['Sensory loss', 'Both'], 1, 'Median nerve symptoms (acute carpal tunnel)'),
  ], ['X-ray wrist PA and lateral; CT for intra-articular fractures', FRAGILITY_FLS],
  ['Displaced: manipulation under anaesthesia (haematoma / Bier block) and cast; K-wires or volar locking plate if unstable, intra-articular or redisplaced (BOAST 2017; DRAFFT / DRAFFT2)', 'Acute carpal tunnel syndrome: urgent decompression', 'Older, low-demand patients tolerate more displacement: shared decision'],
  { icd10: 'S52.5' }),
  R('radial_head_subluxation', 'Pulled elbow (radial head subluxation)', [
    s('c.cm_presentation', 'Not using an arm (pseudoparalysis)', 3, 'Child not using the arm'),
    s('c.ot_region', 'Elbow', 1, 'Elbow'),
    s('c.cm_trauma', 'Witnessed minor injury', 1, 'Minor pull / lift by the arm'),
  ], ['No X-ray when the story is typical (pulled by the hand) with no swelling or bruising; X-ray after a fall, or with swelling or bony tenderness'],
  ['Reduce by hyperpronation (or supination–flexion); the child uses the arm within 15–30 minutes', 'Not using it after reduction, or swelling: X-ray to exclude a fracture'],
  { icd10: 'S53.0', maxAgeYears: 6 }),
  R('acj_injury', 'Acromioclavicular joint injury', [
    s(`${SH}.sh_look`, 'Step at the AC joint', 4, 'Step at the AC joint'),
    s(`${SH}.sh_acj`, 'Tender / painful cross-body', 2, 'AC joint tender, painful cross-body adduction'),
    s('c.ot_position', 'Direct blow', 1, 'Fall onto the point of the shoulder'),
  ], ['X-ray AC joint (Zanca view); compare both sides'],
  ['Rockwood I–III: sling and early movement', 'Rockwood IV–VI, or III in overhead workers not settling: surgical stabilisation'],
  { icd10: 'S43.1' }),

  // ── Pelvis, hip and lower limb trauma ────────────────────────────────────
  R('pelvic_fracture', 'Pelvic ring injury — bleeding risk', [
    s('c.ot_region', 'Pelvis', 2, 'Pelvic injury'),
    s(`${HIP}.hip_pelvic_stability`, 'Unstable / painful', 4, 'Pelvis unstable / painful on gentle compression'),
    s(`${ATLS}.atls_bleeding_source`, 'Pelvis (unstable / binder needed)', 4, 'Pelvis identified as the source of bleeding'),
    s(`${SS}.ss_pelvis`, ['Perineal or scrotal bruising', 'Blood at the urethral meatus', 'Leg-length difference / rotated leg'], 2, 'Perineal bruising, blood at the meatus or rotated leg'),
    s('c.ot_energy', HIGH, 1, 'High-energy mechanism'),
    d('hypotension', 1, 'Hypotension'),
  ], ['AP pelvis X-ray in resuscitation; CT with contrast when stable enough', 'Group and cross-match, Hb, lactate, ABG', 'Retrograde urethrogram before a catheter if there is blood at the meatus'],
  ['ATLS: pelvic binder centred on the greater trochanters; do not spring the pelvis repeatedly', 'Tranexamic acid within 3 h of injury (CRASH-2); early blood and blood products; permissive hypotension unless head injury', 'Persistent shock: pelvic packing, external fixation or angioembolisation where available', 'Definitive fixation by a pelvic surgeon; open pelvic fracture: consider diverting colostomy; VTE prophylaxis once bleeding controlled'],
  { icd10: 'S32.8', dangerous: true }),
  R('hip_dislocation', 'Traumatic hip dislocation (posterior) — reduce within 6 h', [
    s(`${HIP}.hip_posture`, 'Shortened, flexed, adducted and internally rotated (posterior dislocation)', 5, 'Leg shortened, flexed, adducted, internally rotated'),
    s('c.ot_position', 'Knee struck against the dashboard', 3, 'Dashboard injury'),
    s(`${HIP}.hip_sciatic`, 'Deficit', 2, 'Sciatic nerve deficit'),
    s('c.ot_energy', HIGH, 1, 'High-energy mechanism'),
  ], ['AP pelvis and lateral hip X-ray; CT after reduction (acetabular or femoral-head fracture, trapped fragments)', 'Examine the knee (patella, PCL) and sciatic nerve before and after reduction'],
  ['EMERGENCY closed reduction under anaesthesia, ideally within 6 hours (avascular necrosis risk rises with delay)', 'Irreducible or unstable / associated acetabular fracture: open reduction / skeletal traction and fixation', 'Protected weight bearing; MRI at 3–6 months for avascular necrosis where available'],
  { icd10: 'S73.0', dangerous: true }),
  R('hip_fracture', 'Hip (proximal femoral) fracture — surgery on the day of, or the day after, admission', [
    s(`${HIP}.hip_posture`, 'Shortened and externally rotated (hip fracture)', 5, 'Leg shortened and externally rotated'),
    s('c.injury_mechanism', FALL_STANDING, 2, 'Fall from standing height'),
    s('c.ot_region', 'Hip', 2, 'Hip injury'),
    s('c.ot_weight_bear', NOT_WB, 1, 'Unable to bear weight'),
    s('c.bone_prev_fracture', 'Yes', 1, 'Previous fragility fracture'),
    d('age_over_60', 1, 'Older adult'),
  ], ['AP pelvis and lateral hip X-ray; if normal but suspicion persists: MRI (or CT if MRI is not available within 24 h) (NICE CG124)', 'FBC, U&E, glucose, group and save, ECG; why did they fall (lying / standing BP, ECG, delirium screen)'],
  ['Analgesia on arrival: paracetamol and opioid, with a fascia iliaca / femoral nerve block', 'Surgery on the day of, or the day after, admission (NICE CG124 / BOAST); do not delay for non-essential tests', 'Displaced intracapsular: cemented hemiarthroplasty, or total hip replacement if walking independently outdoors, not cognitively impaired and fit (NICE); extracapsular: sliding hip screw (stable trochanteric) or intramedullary nail (subtrochanteric / reverse oblique)', 'Mobilise the day after surgery; orthogeriatric care; delirium, pressure-area and VTE prophylaxis', FRAGILITY_FLS],
  { icd10: 'S72.0', dangerous: true }),
  R('femoral_shaft_fracture', 'Femoral shaft fracture (blood loss 1–1.5 L; fat embolism)', [
    s('c.ot_region', 'Thigh (femur)', 3, 'Thigh injury'),
    s(`${MSK}.msk_site`, 'Femur', 2, 'Femoral deformity / tenderness'),
    s(`${MSK}.msk_deformity_type`, ['Angulation', 'Shortening', 'Rotation'], 1, 'Shortened / angulated thigh'),
    s(`${ATLS}.atls_bleeding_source`, 'Long bones (femur)', 2, 'Femur as a source of blood loss'),
  ], ['X-ray of the whole femur with hip and knee; dedicated femoral-neck views / CT (ipsilateral neck fracture in 3–9%)', 'Hb, group and cross-match'],
  ['Traction splint and femoral nerve / fascia iliaca block; resuscitate', 'Adult: reamed intramedullary nail within 24 h (damage-control external fixation if physiologically unstable)', 'Child by age: Pavlik / spica (under 5), elastic nails (5–11), nail or plate (adolescent)', 'Skeletal traction only where fixation is not possible: pressure-area, VTE and pneumonia risks with long bed rest'],
  { icd10: 'S72.3' }),
  R('knee_dislocation', 'Knee dislocation — popliteal artery injury until proven otherwise', [
    s(`${KN}.kn_collateral`, 'Opens in full extension (multiligament / cruciate)', 4, 'Multiligament instability (a spontaneously reduced dislocation)'),
    s(`${MSK}.msk_deformity_type`, 'Joint dislocated', 2, 'Dislocated joint'),
    s(`${KN}.kn_distal_pulses`, ['Reduced', 'Absent'], 4, 'Reduced / absent foot pulses'),
    s(`${KN}.kn_abpi`, '<0.9', 4, 'ABPI under 0.9'),
    s(`${KN}.kn_peroneal`, 'Foot drop / numb first web', 2, 'Common peroneal nerve palsy'),
    s('c.ot_region', 'Knee', 1, 'Knee injury'),
    s('c.ot_energy', HIGH, 1, 'High-energy mechanism'),
  ], ['Reduce, then ankle–brachial pressure index: ABPI under 0.9 or any pulse asymmetry → CT angiography / vascular surgery', 'Serial pulses and ABPI for 24–48 h even when pulses are normal (intimal tear, late thrombosis)', 'X-ray; MRI of the ligaments when stable'],
  ['EMERGENCY reduction and splint; absent pulse after reduction → immediate vascular exploration / shunt (amputation risk rises sharply after 6–8 h of ischaemia) with prophylactic four-compartment fasciotomy after revascularisation', 'Spanning external fixator if unstable; staged multiligament reconstruction', 'Treat a self-reduced knee with multiligament laxity as a dislocation'],
  { icd10: 'S83.1', dangerous: true }),
  R('patellar_dislocation', 'Patellar dislocation', [
    s(`${KN}.kn_patella`, 'Laterally dislocated', 5, 'Patella laterally dislocated'),
    s(`${KN}.kn_patella`, 'Apprehension positive', 2, 'Patellar apprehension'),
    s('c.jt_mechanism', 'Twisting on a planted foot', 1, 'Twisting injury'),
    s('c.jt_swelling_onset', 'Within 2 hours of injury (haemarthrosis)', 1, 'Rapid swelling (haemarthrosis)'),
  ], ['X-ray AP, lateral and skyline after reduction (osteochondral fragment)'],
  ['Reduce by straightening the knee with gentle medial pressure', 'Brace and physiotherapy; MRI and arthroscopic fixation / removal for an osteochondral fragment; recurrent: MPFL reconstruction'],
  { icd10: 'S83.0' }),
  R('extensor_mechanism_rupture', 'Knee extensor mechanism disruption (quadriceps / patellar tendon rupture or patella fracture)', [
    s(`${KN}.kn_extensor`, ['Cannot lift the straight leg (extensor mechanism disrupted)', 'Palpable gap above / below the patella'], 5, 'Cannot straight-leg raise / palpable gap'),
    s(`${KN}.kn_patella`, 'Tender (fracture?)', 2, 'Tender patella'),
  ], ['X-ray knee (patella alta / baja, patella fracture); ultrasound of the tendon if uncertain'],
  ['Tendon rupture: surgical repair within days', 'Displaced patella fracture (step or gap over 2–3 mm): tension-band wiring / fixation; undisplaced with an intact straight-leg raise: cylinder cast / brace'],
  { icd10: 'S76.1' }),
  R('tibial_plateau_fracture', 'Tibial plateau fracture', [
    s(`${KN}.kn_effusion`, 'Tense', 2, 'Tense haemarthrosis'),
    s(`${KN}.kn_ottawa`, 'Positive (55 or over, isolated patellar or fibular-head tenderness, cannot flex to 90°, or cannot weight-bear 4 steps)', 2, 'Ottawa knee rule positive'),
    s('c.injury_mechanism', 'Road traffic — pedestrian', 1, 'Pedestrian struck (bumper injury)'),
    s('c.ot_region', 'Knee', 1, 'Knee injury'),
  ], ['X-ray AP and lateral; CT for planning (Schatzker)', 'Compartment monitoring (Schatzker IV–VI, high energy)'],
  ['Undisplaced: hinged brace, non-weight-bearing 6–8 weeks', 'Displaced / depressed: spanning external fixator while swollen, then ORIF when the skin allows', 'Watch for compartment syndrome and popliteal artery injury'],
  { icd10: 'S82.1' }),
  R('tibial_shaft_fracture', 'Tibial shaft fracture (compartment syndrome risk)', [
    s('c.ot_region', 'Leg (tibia / fibula)', 3, 'Leg injury'),
    s(`${MSK}.msk_site`, 'Tibia / fibula', 2, 'Tibial deformity / tenderness'),
    s('exam.limb_vascular.lv_compartments', ['Tense', 'Pain on passive stretch'], 2, 'Tense leg compartments'),
  ], ['X-ray of the whole tibia with knee and ankle', 'Compartment checks for 24–48 h'],
  ['Adult displaced: reamed intramedullary nail', 'Child / stable undisplaced: long-leg cast', 'Open: BOAST 4 (antibiotics within 1 h, debridement, fix and cover within 72 h)'],
  { icd10: 'S82.2' }),
  R('ankle_fracture', 'Ankle fracture (± dislocation)', [
    s(`${AF}.af_ottawa`, ['Posterior edge or tip of the lateral malleolus', 'Posterior edge or tip of the medial malleolus', 'Cannot weight-bear 4 steps'], 3, 'Ottawa ankle rule positive'),
    s(`${AF}.af_skin`, 'Tented / blanched skin over the malleolus', 3, 'Skin tented over the malleolus (fracture-dislocation)'),
    s(`${AF}.af_syndesmosis`, 'Positive', 1, 'Syndesmosis tests positive'),
    s('c.ot_region', 'Ankle', 2, 'Ankle injury'),
  ], ['X-ray AP, mortise and lateral (Ottawa rules); stress / weight-bearing views for an isolated lateral malleolus fracture'],
  ['Fracture-dislocation or tented skin: reduce IMMEDIATELY in the emergency department and backslab, before X-ray if the foot is threatened (BOAST 12)', 'Stable (Weber A / isolated Weber B without talar shift): weight-bearing boot or cast for 6 weeks', 'Unstable (bimalleolar, trimalleolar, talar shift, syndesmotic): ORIF within 24–48 h or once the skin wrinkles; close-contact casting for older low-demand patients (AIM trial)', 'Diabetes / neuropathy: high complication risk — senior plan; VTE assessment'],
  { icd10: 'S82.8' }),
  R('ankle_sprain', 'Ankle sprain (lateral ligament)', [
    s(`${AF}.af_ottawa`, 'None', 2, 'Ottawa ankle rule negative'),
    s('c.jt_mechanism', 'Twisting on a planted foot', 2, 'Inversion / twisting injury'),
    s('c.ot_weight_bear', 'Walked 4 steps immediately and now', 2, 'Able to weight-bear'),
  ], ['No X-ray when the Ottawa rules are negative'],
  ['Protection, elevation, early weight bearing, functional support and exercises', 'Not better at 6 weeks: reassess (syndesmosis, osteochondral lesion, peroneal tendons)'],
  { icd10: 'S93.4' }),
  R('achilles_rupture', 'Achilles tendon rupture', [
    s(`${AF}.af_thompson`, 'No plantarflexion (Achilles rupture)', 5, 'Simmonds–Thompson test positive'),
    s(`${AF}.af_achilles_gap`, 'Yes', 3, 'Palpable gap / Matles test'),
    s('c.jt_mechanism', 'Sudden push-off (running, jumping)', 2, 'Sudden push-off'),
    s('c.ot_position', 'Sudden push-off (running, jumping)', 2, 'Sudden push-off'),
    s('c.jt_pop', 'Yes', 1, 'Felt a snap ("kicked in the calf")'),
  ], ['Clinical diagnosis; ultrasound if uncertain'],
  ['Within 48 h: equinus cast or boot with heel wedges', 'Functional rehabilitation without surgery gives similar results to repair for most (UKSTAR 2020); surgery to discuss for athletes, late presentation or a large gap', 'VTE prophylaxis while immobilised (high risk)', 'Late (over 4 weeks): reconstruction'],
  { icd10: 'S86.0' }),
  R('calcaneal_fracture', 'Calcaneal fracture (check the spine)', [
    s(`${AF}.af_heel`, 'Broad, bruised, tender heel (calcaneal fracture)', 4, 'Broad, bruised heel'),
    s('c.ot_position', 'Landing on the heels from a height', 3, 'Fall onto the heels'),
    s('c.injury_mechanism', ['Fall from height', TREE], 1, 'Fall from height'),
  ], ['X-ray lateral and axial (Böhler angle); CT', 'X-ray of the thoracolumbar spine (associated spinal fractures in about 10%); both heels'],
  ['Elevate; watch for foot compartment syndrome and fracture blisters', 'Non-operative or ORIF once swelling settles (smokers and diabetics do badly with open surgery)'],
  { icd10: 'S92.0' }),
  R('lisfranc_injury', 'Lisfranc (tarsometatarsal) injury', [
    s(`${AF}.af_midfoot`, 'Plantar ecchymosis / tender tarsometatarsal joints (Lisfranc)', 5, 'Plantar bruising / tender tarsometatarsal joints'),
    s('c.ot_region', 'Foot', 1, 'Foot injury'),
  ], ['Weight-bearing AP foot X-ray (compare sides); CT'],
  ['Unstable: ORIF or primary fusion', 'Missed injuries cause chronic midfoot pain and collapse'],
  { icd10: 'S93.3' }),

  // ── Spine trauma, shock and systemic complications ──────────────────────
  R('cervical_spine_injury', 'Cervical spine injury', [
    s(`${SS}.ss_neck`, 'Midline cervical tenderness', 4, 'Midline cervical tenderness'),
    s('c.ot_region', 'Neck (cervical spine)', 2, 'Neck injury'),
    s('c.injury_mechanism', 'Diving into shallow water', 3, 'Diving injury'),
    s('c.ot_position', 'Axial load on the head (diving, fall)', 2, 'Axial load on the head'),
    s(`${SN}.sn_neuro_level`, 'Cervical', 3, 'Cervical neurological level'),
    s(`${ATLS}.atls_lateralising`, 'Not moving any limb', 2, 'Not moving any limb'),
    s('c.injury_head', 'Yes', 1, 'Head injury'),
  ], ['Canadian C-spine rule; CT cervical spine within 1 h for high-risk patients (GCS under 13, intubated, focal deficit, age 65+ with a dangerous mechanism, other areas being scanned) (NICE NG41)', 'Where CT is unavailable: lateral (to C7–T1), AP and peg X-rays; MRI for any neurological deficit'],
  ['Full in-line immobilisation and log roll until cleared clinically or by imaging', 'Spinal surgeon referral; airway with in-line stabilisation'],
  { icd10: 'S12.9', dangerous: true }),
  R('thoracolumbar_fracture', 'Thoracolumbar spine fracture', [
    s(`${SS}.ss_back`, ['Midline tenderness', 'Step / gap between spinous processes'], 3, 'Midline back tenderness / step'),
    s('exam.spine.spine_midline', ['Midline tenderness', 'Palpable step or gap'], 3, 'Midline tenderness / palpable step'),
    s('c.ot_region', 'Back (thoracic / lumbar spine)', 2, 'Back injury'),
    s('c.ot_position', 'Landing on the heels from a height', 1, 'Fall onto the heels (axial load)'),
    s('c.ot_energy', HIGH, 1, 'High-energy mechanism'),
  ], ['X-ray AP and lateral of the whole spine (non-contiguous fractures in 10–15%); CT; MRI for a deficit or posterior ligament injury'],
  ['Log roll and spinal precautions until assessed', 'Stable (intact posterior ligaments, neurologically intact; TLICS under 4): brace / early mobilisation', 'Unstable or neurological deficit: spinal surgery', 'Pressure-area care and VTE prophylaxis'],
  { icd10: 'T08', dangerous: true }),
  R('spinal_cord_injury', 'Spinal cord injury (ASIA grade)', [
    s(`${SN}.sn_asia`, ASIA_DEFICIT, 5, 'Neurological deficit on the ASIA examination'),
    s(`${SN}.sn_neurogenic_shock`, 'Yes', 4, 'Neurogenic shock / priapism'),
    s(`${ATLS}.atls_lateralising`, 'Not moving the legs (spinal cord?)', 4, 'Not moving the legs'),
    s(`${SN}.sn_sensory_level`, 'Sensory level on the trunk', 3, 'Sensory level'),
    s('c.neuro_weakness_dist', ['Both legs', 'All four limbs'], 2, 'Weakness of both legs / all four limbs'),
  ], ['Urgent MRI of the whole spine; CT', 'Full ISNCSCI (ASIA) chart; bladder scan'],
  ['Immobilise, log roll; avoid hypotension (neurogenic shock: fluids, then vasopressors / atropine for bradycardia)', 'High-dose methylprednisolone is not routinely recommended', 'Early decompression (within 24 h) for incomplete injuries where available; transfer to a spinal unit', 'Catheter, 2-hourly turns, bowel care, VTE prophylaxis, stress-ulcer prophylaxis'],
  { icd10: 'T09.3', dangerous: true }),
  R('traumatic_haemorrhagic_shock', 'Haemorrhagic shock after trauma (ATLS class III–IV)', [
    s(`${ATLS}.atls_shock_class`, ['III — hypotension, tachycardia, confused (30–40%)', 'IV — profound shock (over 40%)'], 5, 'ATLS class III–IV haemorrhage'),
    s(`${ATLS}.atls_x`, ['Uncontrolled', 'Tourniquet applied'], 3, 'Catastrophic external haemorrhage'),
    s(`${ATLS}.atls_fast`, 'Free fluid in the abdomen', 3, 'FAST positive'),
    s('c.ot_energy', HIGH, 1, 'High-energy mechanism'),
    d('hypotension', 1, 'Hypotension'), d('tachycardia', 1, 'Tachycardia'),
  ], ['Group and cross-match, Hb, lactate / base deficit, coagulation', 'FAST / eFAST, chest and pelvis X-ray'],
  ['Stop the bleeding: pressure, tourniquet, pelvic binder, traction splint; damage-control surgery', 'Two large-bore cannulas; warmed blood early (1:1:1 or whole blood), limit crystalloid to about 1 L; tranexamic acid 1 g within 3 h then 1 g over 8 h (CRASH-2)', 'Permissive hypotension until bleeding is controlled (not with head injury); prevent hypothermia, acidosis and coagulopathy'],
  { icd10: 'T79.4', dangerous: true }),
  R('fat_embolism', 'Fat embolism syndrome', [
    s(`${SS}.ss_limbs`, 'Deformity of a long bone', 2, 'Long-bone fracture'),
    s('c.ot_region', ['Thigh (femur)', 'Leg (tibia / fibula)', 'Multiple regions'], 2, 'Femoral / tibial / multiple fractures'),
    d('hypoxia', 2, 'Hypoxia'), d('altered_mentation', 1, 'Confusion'),
  ], ['ABG, chest X-ray, FBC (thrombocytopenia), urine fat; look for petechiae (axillae, conjunctivae) — Gurd criteria'],
  ['Oxygen and respiratory support (may need ventilation)', 'Early stabilisation of long-bone fractures reduces the risk', 'Usually 24–72 h after injury'],
  { icd10: 'T79.1', dangerous: true }),
  R('gas_gangrene', 'Gas gangrene (clostridial myonecrosis) after a contaminated wound', [
    s('exam.local_wound.wound_surrounding', 'Crepitus', 4, 'Crepitus'),
    s('c.wound_odour', 'Yes', 1, 'Offensive (sweetish) odour'),
    s('c.injury_contamination', ['Soil / farm', 'Road / gravel'], 1, 'Soil contamination'),
    s('c.ot_first_aid', 'Traditional bone-setter (splint / bandage / manipulation)', 1, 'Bone-setter / native treatment of a wound'),
    d('tachycardia', 1, 'Tachycardia'),
  ], ['X-ray (gas in the tissues); Gram stain of exudate', 'FBC, U&E, CK, lactate, blood cultures'],
  ['SURGICAL EMERGENCY: radical debridement / amputation without waiting for imaging', 'IV benzylpenicillin plus clindamycin per guideline; resuscitation; hyperbaric oxygen only if it does not delay surgery'],
  { icd10: 'A48.0', dangerous: true }),
  R('bonesetter_gangrene', 'Limb gangrene / ischaemia after traditional bone-setter splinting', [
    s('c.ot_bonesetter', [BONESETTER_TIGHT, 'Splint still on now'], 3, 'Tight circumferential bone-setter splints'),
    s(`${MSK}.msk_limb_viability`, ['Threatened (cold, pale, no pulse)', 'Dead (gangrene / mummified)'], 4, 'Limb threatened / dead'),
    s('exam.limb_vascular.lv_colour', ['Black (gangrene)', 'Mottled'], 3, 'Black / mottled limb'),
    s('c.treatment_so_far', 'Traditional bone setter', 1, 'Treated by a traditional bone-setter'),
  ], ['FBC, U&E, glucose, blood cultures, CK; X-ray of the fracture', 'Doppler for the level of viable tissue'],
  ['Remove all splints at once; resuscitate; tetanus prophylaxis; IV antibiotics if wet gangrene / sepsis', 'Amputation at a viable level: guillotine first for wet gangrene / sepsis, then definitive stump (prosthetic level planning)', 'Counsel the family; document (a leading cause of limb loss in Nigerian series)'],
  { dangerous: true }),
  R('volkmann_contracture', "Volkmann's ischaemic contracture (established)", [
    s(`${MSK}.msk_deformity_type`, 'Claw hand / fixed wrist flexion (Volkmann)', 5, 'Fixed wrist and finger flexion (Volkmann sign)'),
    s('c.ot_bonesetter', BONESETTER_TIGHT, 2, 'Tight bone-setter splint after an injury'),
    s('exam.local_hand.hand_cascade', 'Claw', 1, 'Clawed fingers'),
    s('c.def_onset', 'After injury', 1, 'Deformity after an injury'),
  ], ['X-ray elbow / forearm (old supracondylar or forearm fracture)', 'Nerve conduction (median / ulnar)'],
  ['Grade by Tsuge (mild / moderate / severe): therapy and dynamic splinting for mild', 'Muscle slide (Max Page), tendon lengthening and neurolysis for moderate; excision of necrotic muscle and free functioning muscle transfer / tendon transfers for severe', 'Prevention is the treatment: recognise and decompress compartment syndrome early'],
  { icd10: 'T79.6' }),
  R('neglected_dislocation', 'Neglected (old, unreduced) dislocation', [
    cx('neglected_injury', 2, 'Old injury presenting late'),
    s('c.injury_time', '> 1 month', 2, 'More than a month since injury'),
    s(`${MSK}.msk_deformity_type`, 'Joint dislocated', 3, 'Joint still dislocated'),
    s('c.ot_first_aid', 'Traditional bone-setter (splint / bandage / manipulation)', 1, 'Bone-setter treatment'),
  ], ['X-ray two views; CT for articular damage and heterotopic bone'],
  ['Open reduction (with shortening / osteotomy as needed) — closed reduction rarely succeeds after about 3 weeks', 'Hip / elbow / shoulder in adults: excision, arthroplasty or arthrodesis may give a better result; set expectations'],
  {}),
  R('pathological_fracture', 'Pathological fracture (tumour, infection or metabolic bone disease)', [
    s('c.ot_energy', MINIMAL, 4, 'Fracture after minimal or no trauma'),
    s('c.sp_malignancy', PREV_CANCER, 2, 'Previous cancer'),
    s('c.pain_night', 'Yes', 2, 'Night / rest pain before the fracture'),
    s('pmh.cancer', 'Yes', 1, 'Known cancer'),
  ], ['Calcium, ALP, phosphate, FBC, ESR, myeloma screen (serum electrophoresis, free light chains), PSA in men; vitamin D', 'X-ray of the whole bone; CT chest / abdomen / pelvis and bone scan for staging'],
  ['Do NOT fix until the diagnosis is known if a primary bone tumour is possible: biopsy at the treating sarcoma centre first', 'Metastasis / myeloma: fix the whole bone (long nail / arthroplasty), then radiotherapy; Mirels score for impending fractures', 'Treat hypercalcaemia'],
  { icd10: 'M84.4', dangerous: true }),
  R('nai_fracture', 'Non-accidental injury (child) — safeguarding', [
    s('c.cm_nai', 'Yes', 5, 'Story inconsistent / delay / injuries of different ages / fracture in a non-walking child'),
    s('c.cm_trauma', 'Unwitnessed / unexplained', 2, 'Unexplained injury'),
  ], ['Skeletal survey (under 2), CT head (under 1), ophthalmology (retinal haemorrhages), clotting and bone profile (exclude osteogenesis imperfecta and rickets)'],
  ['Admit to a place of safety; senior paediatric review; follow the local child-protection procedure', 'Document the history verbatim with times and who gave it'],
  { icd10: 'T74.1', dangerous: true, maxAgeYears: 16 }),
  R('cast_complication', 'Cast / splint complication (tight cast, pressure sore, loss of position)', [
    s('c.cf_problem', 'Pain under the cast, worse than before', 2, 'Increasing pain under the cast'),
    s('c.cf_problem', ['Fingers / toes swollen, pale, blue or numb', 'Cannot move the fingers / toes'], 3, 'Swollen, pale or numb digits'),
    s('c.cf_problem', ['Smell or discharge through the cast', 'Skin sore at the edge of the cast'], 2, 'Smell / discharge / sore skin (pressure sore)'),
    s('c.cf_problem', 'Cast loose, soft or broken', 2, 'Loose / broken cast'),
  ], ['Remove or window the cast to inspect the skin; X-ray for position after re-casting'],
  ['Tight cast: split to skin (all layers, including padding), elevate, recheck in 30–60 min — compartment syndrome if not settling', 'Pressure sore: window / reapply with padding; dress the sore', 'Loose / broken cast: replace and check the position'],
  {}),
  R('pin_site_infection', 'Pin-site infection (external fixator / wires)', [
    s('c.cf_problem', 'Redness or pus around pins / wires', 4, 'Redness / pus at the pin sites'),
    s('c.cf_problem', 'Pin or wire loose', 2, 'Loose pin'),
    s('c.cf_pin_grade', ['Grade 1–3: minor (redness, discharge) — oral antibiotics and pin care', 'Grade 4–6: major (loose pin, bone involvement) — remove / re-site, consider frame removal'], 2, 'Checketts–Otterburn grade recorded'),
    s('c.cf_device', ['External fixator (monolateral)', 'Ring (Ilizarov-type) fixator', 'Skeletal traction pin', 'K-wires through the skin'], 1, 'Pins / wires through the skin'),
  ], ['Swab the discharge; X-ray (ring sequestrum, loosening)'],
  ['Minor (grades 1–3): pin-site care and an oral anti-staphylococcal antibiotic per guideline', 'Major (grades 4–6) or a loose pin: remove / re-site the pin; consider removing the frame; curette a ring sequestrum'],
  { icd10: 'T84.6' }),

  // ── Spine (non-trauma) ───────────────────────────────────────────────────
  R('cauda_equina', 'Cauda equina syndrome — EMERGENCY MRI', [
    s('c.sp_saddle', 'Yes', 5, 'Saddle anaesthesia'),
    s('c.sp_bladder', ['New difficulty starting / poor stream / reduced sensation of filling', 'Painless retention (cannot pass urine)', 'Incontinence (overflow)'], 4, 'New bladder disturbance / retention'),
    s('c.sp_bowel', 'New faecal incontinence or loss of sensation of passage', 3, 'New bowel disturbance'),
    s('c.sp_sexual', 'Yes', 2, 'New sexual dysfunction / genital numbness'),
    s('c.sp_bilateral', 'Yes', 2, 'Bilateral leg symptoms'),
    s('c.sp_pattern', 'Pain in both legs', 2, 'Bilateral sciatica'),
    s(`${SN}.sn_perianal`, ['Reduced', 'Absent'], 5, 'Reduced perianal sensation'),
    s(`${SN}.sn_anal_tone`, ['Reduced', 'Absent'], 4, 'Reduced anal tone'),
    s(`${SN}.sn_pvr`, '>200', 3, 'Post-void residual over 200 mL'),
    s('c.gu_retention', 'Yes', 2, 'Difficulty passing urine'),
  ], ['EMERGENCY MRI of the lumbosacral spine, the same day / within 4 h, 24/7 (GIRFT 2023)', 'Bladder scan (post-void residual); perianal sensation and anal tone documented'],
  ['Immediate discussion with the on-call spinal surgeon; decompression as soon as possible, ideally before retention (CES-I)', 'Catheterise for retention; analgesia', 'Safety-net every patient with sciatica about cauda equina symptoms, in writing'],
  { icd10: 'G83.4', dangerous: true }),
  R('lumbar_disc_herniation', 'Lumbar disc herniation with sciatica (radiculopathy)', [
    s('c.sp_pattern', 'Leg pain below the knee worse than the back (sciatica)', 4, 'Leg pain worse than back pain (sciatica)'),
    s(`${SN}.sn_slr`, ['Positive (sciatic pain below 60°)', 'Crossed SLR positive (disc herniation likely)'], 3, 'Positive straight-leg raise'),
    s('exam.spine.slr', ['Positive left', 'Positive right'], 2, 'Positive straight-leg raise'),
    s('c.pain_radiation', 'Down the leg', 2, 'Pain radiating down the leg'),
    s(`${SN}.sn_reflex_ankle`, ['Reduced / absent left', 'Reduced / absent right'], 1, 'Reduced ankle reflex (S1)'),
  ], ['No imaging unless red flags, or when injection / surgery is being considered (NICE NG59); MRI for persistent (over 6 weeks) or progressive symptoms'],
  ['Stay active; NSAID at the lowest dose for the shortest time; exercise / physiotherapy', 'Do not offer gabapentinoids, other antiepileptics, oral steroids, benzodiazepines or long-term opioids for sciatica (NICE NG59)', 'Epidural steroid for acute severe sciatica; discectomy for persistent radicular pain with a concordant MRI; urgent referral for progressive motor deficit'],
  { icd10: 'M51.1' }),
  R('osteoporotic_vertebral_fracture', 'Osteoporotic vertebral fracture', [
    s('c.sp_trauma', 'Minor trauma (osteoporosis possible)', 3, 'Back pain after minor trauma'),
    s('exam.spine.spine_midline', 'Midline tenderness', 2, 'Midline bony tenderness'),
    s('c.bone_glucocorticoids', 'Yes', 2, 'Long-term steroids'),
    s('c.bone_prev_fracture', 'Yes', 1, 'Previous fragility fracture'),
    s('c.sp_malignancy', 'Age over 50 with new back pain', 1, 'New back pain over 50'),
  ], ['X-ray thoracolumbar spine; MRI if atypical (exclude metastasis / myeloma: myeloma screen, calcium)', FRAGILITY_FLS],
  ['Analgesia, early mobilisation, physiotherapy', 'Bone protection (bisphosphonate) after excluding contraindications; vertebroplasty not routinely'],
  { icd10: 'M80.0' }),
  R('spinal_metastasis', 'Spinal metastasis / metastatic spinal cord compression', [
    s('c.sp_malignancy', PREV_CANCER, 3, 'Previous cancer'),
    s('c.sp_malignancy', 'Constant night pain / pain at rest', 2, 'Night / rest pain'),
    s('c.sp_malignancy', ['Unexplained weight loss', 'New thoracic pain'], 1, 'Weight loss / thoracic pain'),
    s(`${SN}.sn_upper_motor`, UMN, 1, 'Upper motor neurone signs'),
    s('pmh.cancer', 'Yes', 1, 'Known cancer'),
  ], ['MRI whole spine: within 24 h (immediately if deteriorating) with neurological symptoms or signs; within 1 week for pain suggestive of spinal metastases without neurology (NICE NG234 2023)', 'Calcium, myeloma screen, PSA; CT staging'],
  ['Neurological deficit: dexamethasone (16 mg / day per NICE NG234 with gastroprotection) and same-day spinal / oncology referral for surgery or radiotherapy', 'Spinal precautions if mechanical pain or instability (SINS)'],
  { icd10: 'C79.5', dangerous: true }),
  R('spinal_infection', 'Discitis / vertebral osteomyelitis / spinal epidural abscess', [
    s('c.sp_infection', 'Fever / rigors', 3, 'Fever with back pain'),
    s('c.sp_infection', ['Injecting drug use', 'Recent spinal procedure or bacteraemia'], 2, 'Injecting drug use / recent bacteraemia or procedure'),
    s('c.sp_infection', ['HIV / immunosuppression / long-term steroids', 'Diabetes'], 1, 'Immunosuppression / diabetes'),
    d('fever', 2, 'Fever'),
    s('exam.spine.spine_tenderness', 'Localised', 1, 'Localised spinal tenderness'),
  ], ['MRI with contrast of the whole spine', 'Blood cultures × 2 BEFORE antibiotics; CRP, ESR; CT-guided biopsy if cultures negative and stable; TB (GeneXpert) and Brucella'],
  ['Epidural abscess with neurological deficit: emergency decompression', 'Neurologically intact and stable: hold antibiotics until cultures / biopsy, then targeted antibiotics for at least 6 weeks; spinal referral'],
  { icd10: 'M46.2', dangerous: true }),
  R('aaa', 'Abdominal aortic aneurysm (back pain mimic)', [
    s('c.sp_aaa', 'Yes', 5, 'Tearing pain, collapse or pulsatile abdomen'),
    s('exam.local_lump.lump_pulsation', 'Expansile', 2, 'Expansile pulsation'),
    d('hypotension', 1, 'Hypotension'),
    // Acute abdomen mimic (specialty audit batch 3): a leaking aneurysm presents as "renal colic" or abdominal pain with collapse.
    s('exam.abdo_surgical.as_mass_features', 'Pulsatile and expansile', 4, 'Pulsatile, expansile abdominal mass'),
    s('c.gs_back_radiation', 'Yes', 1, 'Abdominal pain through to the back'),
  ], ['Bedside ultrasound of the aorta; CT angiography if stable'],
  ['EMERGENCY vascular surgery referral; permissive hypotension; do not send for a spinal MRI'],
  { icd10: 'I71.4', dangerous: true, minAgeYears: 50 }),
  R('cervical_myelopathy', 'Degenerative cervical myelopathy', [
    s('c.sp_myelopathy', 'Yes', 4, 'Clumsy hands, unsteady gait, Lhermitte symptoms'),
    s(`${SN}.sn_upper_motor`, UMN, 3, 'Upper motor neurone signs (Hoffmann, clonus, up-going plantars)'),
    s('c.hand_clumsy', 'Yes', 1, 'Dropping things / difficulty with buttons'),
  ], ['MRI cervical spine; modified JOA score'],
  ['Spinal surgical referral: decompression for moderate / severe or progressive myelopathy (AO Spine guideline 2017)', 'No neck manipulation'],
  { icd10: 'M47.1' }),
  R('axial_spondyloarthritis', 'Axial spondyloarthritis (inflammatory back pain)', [
    s('c.sp_inflammatory', 'Yes', 4, 'Inflammatory back pain pattern'),
  ], ['CRP, HLA-B27; X-ray / MRI of the sacroiliac joints'],
  ['NSAID, exercise / physiotherapy; rheumatology referral (biologics)'],
  { icd10: 'M45' }),
  R('scoliosis', 'Scoliosis (idiopathic, congenital or neuromuscular)', [
    s('exam.spine.spine_adams', 'Rib / lumbar hump (structural scoliosis)', 4, 'Rib hump on forward bending'),
    s('exam.spine.spine_inspection', 'Scoliosis', 2, 'Visible curve'),
    s('c.cm_deformity', 'Curved spine', 2, 'Curved spine noticed'),
    s('exam.spine.spine_scoliometer', '>6', 2, 'Angle of trunk rotation 7° or more'),
  ], ['Standing whole-spine PA and lateral X-ray (Cobb angle, Risser)', 'MRI if atypical: left thoracic curve, pain, neurological signs, rapid progression, onset under 10'],
  ['Cobb under 25°: observe with X-rays every 4–6 months while growing', '25–40° with growth remaining: brace (BrAIST)', 'Over 45–50°: spinal fusion referral; congenital: renal and cardiac screening'],
  { icd10: 'M41' }),

  // ── Joints, sport and arthroplasty ───────────────────────────────────────
  R('acl_tear', 'Anterior cruciate ligament tear', [
    s(`${KN}.kn_lachman`, 'Increased translation, soft end point (ACL)', 5, 'Positive Lachman'),
    s(`${KN}.kn_pivot`, 'Positive', 4, 'Positive pivot shift'),
    s('c.jt_pop', 'Yes', 2, 'Pop at injury'),
    s('c.jt_swelling_onset', 'Within 2 hours of injury (haemarthrosis)', 2, 'Swelling within 2 hours (haemarthrosis)'),
    s('c.jt_giving_way', 'On turning / pivoting', 2, 'Giving way on pivoting'),
    s('c.jt_mechanism', 'Twisting on a planted foot', 1, 'Non-contact twisting injury'),
  ], ['X-ray (Segond fracture; tibial spine avulsion in a child); MRI'],
  ['Physiotherapy / prehabilitation; reconstruction for pivoting sport or recurrent instability (rehabilitation with optional delayed reconstruction is acceptable — KANON)', 'Locked knee (bucket-handle meniscal tear): urgent arthroscopy', 'Skeletally immature: physeal-sparing techniques'],
  { icd10: 'S83.5' }),
  R('meniscal_tear', 'Meniscal tear', [
    s(`${KN}.kn_meniscal`, ['Positive medial', 'Positive lateral'], 4, 'Positive McMurray / Thessaly'),
    s(`${KN}.kn_joint_line`, ['Medial', 'Lateral', 'Both'], 2, 'Joint-line tenderness'),
    s('c.jt_locking', 'True locking (cannot fully straighten)', 3, 'True locking'),
    s(`${KN}.kn_rom`, 'Lacks full extension (block — locked)', 3, 'Mechanical block to extension'),
    s('c.jt_swelling_onset', 'Over the next day (effusion)', 2, 'Swelling over the next day'),
    s('c.jt_mechanism', 'Twisting on a planted foot', 1, 'Twisting injury'),
  ], ['MRI; X-ray (exclude osteoarthritis in older patients)'],
  ['Locked knee: urgent arthroscopy (repair a bucket-handle tear)', 'Degenerative tears in middle-aged / older knees: physiotherapy; arthroscopic partial meniscectomy is not recommended for degenerative knee disease (BMJ Rapid Recommendation 2017)'],
  { icd10: 'S83.2' }),
  R('knee_collateral_injury', 'Knee collateral ligament injury (MCL / LCL–posterolateral corner)', [
    s(`${KN}.kn_collateral`, ['Medial opening at 30° only (MCL)', 'Lateral opening (LCL / posterolateral corner)'], 4, 'Collateral laxity on stress testing'),
    s('c.jt_mechanism', 'Direct blow', 1, 'Blow to the side of the knee'),
  ], ['X-ray; MRI for lateral / posterolateral corner injury'],
  ['MCL: hinged brace and early movement (heals without surgery)', 'LCL / posterolateral corner: early surgical referral (within 2–3 weeks); check the common peroneal nerve'],
  { icd10: 'S83.4' }),
  R('rotator_cuff_disease', 'Rotator cuff tendinopathy / tear (subacromial shoulder pain)', [
    s(`${SH}.sh_cuff`, ['Weak supraspinatus (empty can)', 'External rotation lag / drop arm (cuff tear)', 'Subscapularis weak (lift-off / belly press)', 'Weak in several tests'], 4, 'Cuff weakness on testing'),
    s(`${SH}.sh_impingement`, 'Positive', 3, 'Hawkins–Kennedy / Neer positive'),
    s(`${SH}.sh_rom`, 'Painful arc (60–120°)', 2, 'Painful arc'),
    s(`${SH}.sh_rom`, 'Active reduced, passive full (cuff tear)', 3, 'Active movement lost, passive preserved'),
    s('c.jt_night_pain', 'Yes', 1, 'Night pain lying on the shoulder'),
  ], ['X-ray (exclude arthritis, calcific tendinopathy); ultrasound / MRI if a tear is suspected', 'Acute traumatic tear (e.g. after a dislocation over 40): urgent ultrasound'],
  ['Physiotherapy, analgesia, subacromial steroid injection (BESS / BOA subacromial pain guideline 2021)', 'Acute traumatic tear in an active patient: repair within weeks', 'Massive irreparable tear with arthropathy in older patients: reverse shoulder replacement'],
  { icd10: 'M75.1' }),
  R('frozen_shoulder', 'Frozen shoulder (adhesive capsulitis)', [
    s(`${SH}.sh_rom`, 'Active and passive reduced, external rotation lost (frozen shoulder / arthritis)', 5, 'Global loss of active and passive movement, external rotation lost'),
    s('c.jt_stiff', 'Global loss of movement, both active and passive (frozen)', 3, 'Global stiffness'),
    s('pmh.diabetes', 'Yes', 1, 'Diabetes'),
  ], ['X-ray (exclude arthritis and a missed posterior dislocation); HbA1c'],
  ['Analgesia, early intra-articular steroid injection, physiotherapy', 'Refractory: hydrodilatation, manipulation under anaesthesia or arthroscopic capsular release (UK FROST)'],
  { icd10: 'M75.0' }),
  R('shoulder_instability', 'Recurrent shoulder instability', [
    s('c.jt_dislocations', ['2–5', 'More than 5'], 4, 'Recurrent dislocations'),
    s(`${SH}.sh_instability`, ['Anterior apprehension positive, relieved by relocation', 'Sulcus sign (inferior / multidirectional laxity)', 'Posterior instability'], 3, 'Positive instability tests'),
    s('c.jt_giving_way', 'Shoulder slips out (subluxation)', 2, 'Shoulder slips out'),
  ], ['X-ray (Hill–Sachs, bony Bankart); MR arthrogram / CT for bone loss'],
  ['Traumatic recurrent: stabilisation (arthroscopic Bankart or Latarjet for bone loss)', 'Atraumatic / multidirectional: specialist physiotherapy first'],
  { icd10: 'M24.4' }),
  R('aseptic_loosening', 'Aseptic loosening of a joint replacement', [
    s('c.jt_prosthesis', 'Yes — over 2 years ago', 3, 'Joint replacement over 2 years old'),
    s('c.jt_mechanism', 'No injury', 1, 'Pain without injury'),
    s('c.jt_walking', ['100 m to 1 km', 'Around the house only'], 1, 'Reduced walking distance'),
  ], ['Serial X-rays (radiolucent lines, subsidence, osteolysis)', 'ALWAYS exclude infection before revision: CRP, ESR and joint aspiration (cell count, culture)'],
  ['Revision arthroplasty referral'],
  { icd10: 'T84.0' }),
  R('prosthetic_dislocation', 'Dislocated hip replacement', [
    s('c.jt_prosthesis', PROSTHESIS, 2, 'Joint replacement in situ'),
    s(`${HIP}.hip_posture`, 'Shortened, flexed, adducted and internally rotated (posterior dislocation)', 4, 'Leg shortened, flexed, adducted, internally rotated'),
    s('c.jt_giving_way', 'Has dislocated before', 2, 'Previous dislocation'),
  ], ['X-ray AP pelvis and lateral (component position)'],
  ['Closed reduction under sedation / anaesthesia; hip precautions or abduction brace', 'Recurrent: revision (component malposition, abductor deficiency, dual mobility)'],
  { icd10: 'T84.0' }),
  R('periprosthetic_fracture', 'Periprosthetic fracture', [
    s('c.ot_previous_limb', 'Joint replacement', 3, 'Joint replacement in this limb'),
    s('c.jt_prosthesis', PROSTHESIS, 2, 'Joint replacement in situ'),
    s('c.ot_energy', LOW, 2, 'Low-energy fall'),
    s(`${MSK}.msk_bone_signs`, 'Abnormal mobility / crepitus at a fracture', 2, 'Abnormal mobility at the fracture'),
  ], ['X-ray of the whole implant and bone (Vancouver classification: is the stem loose?)', 'Exclude infection (CRP, ESR)'],
  ['Stable stem (Vancouver B1): ORIF; loose stem (B2 / B3): revision — arthroplasty surgeon', FRAGILITY_FLS],
  { icd10: 'M96.6' }),

  // ── Paediatric orthopaedics ─────────────────────────────────────────────
  R('transient_synovitis', 'Transient synovitis of the hip (diagnosis of exclusion)', [
    s('c.cm_recent_illness', 'Cold / sore throat / viral illness in the last 2 weeks', 2, 'Recent viral illness'),
    s('c.cm_fever', ['No fever', '37.5–38.4 °C'], 2, 'No high fever'),
    s('c.cm_kocher_labs', 'All normal', 3, 'Normal inflammatory markers'),
    s('c.cm_presentation', 'Limping', 1, 'Limping but weight-bearing'),
  ], ['FBC, CRP, ESR; hip ultrasound (effusion); aspirate if two or more Kocher criteria'],
  ['NSAID and rest; review within 24–48 h with clear safety-net advice (fever, refusing to walk)', 'Limp beyond 2 weeks: X-ray (Perthes)'],
  { icd10: 'M67.3', maxAgeYears: 12, against: [
    s('c.cm_fever', '38.5 °C or more', 2, 'Fever 38.5 °C or more (septic arthritis)'),
    s('c.cm_presentation', 'Refuses to bear weight', 2, 'Refuses to bear weight'),
    { ...s('c.cm_kocher_labs', KOCHER_LABS, 3, 'Raised inflammatory markers'), group: 'ts_kocher' },
    lab('wbc', '>12', 3, 'WBC over 12 × 10⁹/L (Kocher)', 'ts_kocher'),
    lab('esr', '>40', 3, 'ESR over 40 mm/h (Kocher)', 'ts_kocher'),
    lab('crp', '>20', 3, 'CRP over 20 mg/L (Caird)', 'ts_kocher'),
  ] }),
  R('perthes', 'Perthes disease', [
    s('c.cm_limp_duration', ['1–6 weeks', 'Over 6 weeks'], 2, 'Limp for weeks'),
    s(`${HIP}.hip_rotation`, 'Internal rotation reduced and painful', 3, 'Reduced internal rotation / abduction'),
    s('c.cm_fever', 'No fever', 1, 'No fever'),
    s('c.cm_pain_site', ['Hip / groin', 'Thigh or knee (may be referred from the hip)'], 1, 'Hip / thigh / knee pain'),
    s(`${HIP}.hip_trendelenburg`, 'Positive', 1, 'Trendelenburg positive'),
  ], ['AP and frog-lateral pelvis X-ray; genotype (sickle-cell avascular necrosis mimics Perthes)'],
  ['Paediatric orthopaedic referral; keep the range (physiotherapy, NSAID)', 'Containment surgery for older children (over 6–8) with lateral pillar B / C involvement'],
  { icd10: 'M91.1', minAgeYears: 3, maxAgeYears: 12 }),
  R('scfe', 'Slipped capital femoral epiphysis (SCFE) — stop weight bearing', [
    s(`${HIP}.hip_rotation`, 'Leg rolls into external rotation on flexion (Drehmann sign)', 5, 'Drehmann sign (obligatory external rotation on hip flexion)'),
    s('c.cm_endocrine', 'Yes', 2, 'Obesity / endocrine risk'),
    s('c.cm_pain_site', ['Thigh or knee (may be referred from the hip)', 'Hip / groin'], 2, 'Knee / thigh pain (referred from the hip)'),
    s('c.cm_presentation', ['Limping', 'Refuses to bear weight'], 1, 'Limp'),
    s('exam.general.nutrition', 'Overweight / obese', 1, 'Overweight'),
    s('pmh.obesity', 'Yes', 1, 'Obesity'),
  ], ['AP and frog-lateral X-ray of BOTH hips (Klein line) — a knee X-ray alone misses it', 'Thyroid function / endocrine screen if under 10 or atypical'],
  ['Stop weight bearing now (crutches / wheelchair); same-day orthopaedic referral', 'In situ screw fixation; unstable slip (cannot weight-bear) is urgent (avascular necrosis risk); do not manipulate', 'Consider the other hip (bilateral in up to a third)'],
  { icd10: 'M93.0', dangerous: true, minAgeYears: 8, maxAgeYears: 17 }),
  R('ddh', 'Developmental dysplasia of the hip', [
    s(`${HIP}.hip_infant`, ['Ortolani positive (reduces a dislocated hip)', 'Barlow positive (dislocatable)', 'Limited abduction', 'Galeazzi positive (one knee lower)'], 4, 'Abnormal infant hip examination'),
    s('c.cm_ddh_risk', ['Breech presentation', 'First-born girl', 'Family history of hip problems in infancy', 'Oligohydramnios / tight swaddling', 'Clubfoot or other packaging deformity'], 2, 'DDH risk factor'),
    s('c.cm_walking_age', 'After 18 months (late)', 1, 'Late walking'),
    s(`${HIP}.hip_gait`, 'Trendelenburg (lurching / waddling)', 2, 'Trendelenburg / waddling gait'),
    s(`${HIP}.hip_true_lld`, '>1', 1, 'Leg-length difference'),
  ], ['Hip ultrasound (Graf) under 4–6 months; AP pelvis X-ray after 4–6 months'],
  ['Under 6 months: Pavlik harness with ultrasound every 2–4 weeks (stop if not reduced by 3–4 weeks)', '6–18 months: closed reduction and spica; older: open reduction ± femoral / pelvic osteotomy (late presentation is common — refer early)', 'Advise against tight swaddling with the legs straight'],
  { icd10: 'Q65', maxAgeYears: 10 }),
  R('clubfoot', 'Clubfoot (congenital talipes equinovarus)', [
    s(`${AF}.af_deformity`, 'Clubfoot (equinus, varus, adductus, cavus)', 5, 'Clubfoot deformity'),
    s('c.cm_deformity', 'Clubfoot', 3, 'Clubfoot noticed'),
    s(`${AF}.af_pirani`, '>0', 1, 'Pirani score recorded'),
  ], ['Pirani score at every visit; examine the hips (DDH) and spine (spina bifida); no X-ray needed for idiopathic clubfoot'],
  ['Ponseti method: weekly long-leg casts (usually 5–7), percutaneous Achilles tenotomy in about 90%, then a 3-week cast', 'Foot abduction brace 23 h / day for 3 months, then nights and naps until about 4 years — recurrence follows brace non-adherence', 'Ponseti still works in walking-age (neglected) children; resistant / syndromic feet: posteromedial release, osteotomies or gradual correction'],
  { icd10: 'Q66.0' }),
  R('blount_disease', "Blount's disease (tibia vara)", [
    s('c.cm_deformity', 'Bow legs (genu varum)', 2, 'Bow legs'),
    s('c.cm_deformity_course', ['Worsening after age 2', 'One-sided or asymmetric'], 3, 'Bowing worsening after 2 / asymmetric'),
    s('c.cm_early_walker_obese', 'Yes', 2, 'Early walker, heavy child'),
    s(`${KN}.kn_icd`, '>6', 1, 'Intercondylar distance over 6 cm'),
  ], ['Standing long-leg AP X-ray (metaphyseal–diaphyseal angle over 16°, Langenskiöld stage)', 'Calcium, phosphate, ALP, vitamin D (exclude rickets)'],
  ['Under 3 years, Langenskiöld I–II: knee–ankle–foot orthosis', 'Over 4 years or stage III and above: proximal tibial osteotomy; adolescent: guided growth or osteotomy'],
  { icd10: 'M92.5' }),
  R('rickets', 'Nutritional rickets (child) / osteomalacia (adult)', [
    s('c.cm_rickets_risk', 'Yes', 4, 'Low calcium / vitamin D intake, wrist swelling, delayed teeth'),
    s('c.cm_deformity', ['Bow legs (genu varum)', 'Knock knees (genu valgum)', 'Windswept knees'], 2, 'Bowing / knock knees / windswept knees'),
    s('c.cm_walking_age', 'After 18 months (late)', 1, 'Late walking'),
    s('c.bone_secondary', 'Malabsorption', 1, 'Malabsorption'),
  ], ['Calcium, phosphate, ALP (raised), 25-OH vitamin D, PTH, creatinine (renal rickets)', 'Wrist / knee X-ray (cupping, fraying, widened physis)'],
  ['Calcium (dietary or supplement) with vitamin D for at least 3 months (global consensus 2016) — calcium-deficiency rickets is common in Nigeria even with normal vitamin D', 'Recheck ALP and X-ray at 3 months; deformity correction (guided growth / osteotomy) only after biochemical healing'],
  { icd10: 'E55.0' }),
  R('physiological_genu', 'Physiological bow legs / knock knees', [
    s('c.cm_deformity_course', 'Improving with age', 3, 'Improving with age'),
    s('c.cm_deformity', ['Bow legs (genu varum)', 'Knock knees (genu valgum)'], 1, 'Symmetrical bowing / knock knees'),
  ], ['Measure intercondylar / intermalleolar distance and photograph every 6 months'],
  ['Reassure: bowing is normal under 2, knock knees at 3–7 years', 'Refer if intercondylar distance over 6 cm, intermalleolar over 8 cm, asymmetric, short stature or worsening'],
  { maxAgeYears: 8, against: [
    s('c.cm_deformity_course', ['Worsening after age 2', 'One-sided or asymmetric'], 3, 'Worsening or asymmetric'),
    s('c.cm_rickets_risk', 'Yes', 2, 'Rickets risk'),
  ] }),

  // ── Bone and joint infection, sickle cell, tumours ──────────────────────
  R('acute_haematogenous_osteomyelitis', 'Acute haematogenous osteomyelitis', [
    s(`${MSK}.msk_bone_signs`, 'Bony tenderness at one point', 3, 'Point bony tenderness'),
    // Raised inflammatory markers support (never diagnose) bone infection; one group so CRP and ESR count once.
    lab('crp', '>20', 1, 'CRP raised', 'aho_inflam'),
    lab('esr', '>40', 1, 'ESR raised', 'aho_inflam'),
    s('c.cm_presentation', ['Refuses to bear weight', 'Not using an arm (pseudoparalysis)'], 2, 'Refuses to use the limb'),
    s('c.cm_fever', '38.5 °C or more', 2, 'Fever 38.5 °C or more'),
    d('fever', 1, 'Fever'),
    s('c.cm_sickle', 'Yes — HbSS / HbSC', 1, 'Sickle cell disease (Salmonella)'),
    s('pmh.sickle_cell', 'Yes', 1, 'Sickle cell disease'),
  ], ['Blood cultures BEFORE antibiotics; FBC, CRP, ESR', 'X-ray (normal for the first 10–14 days); ultrasound for a subperiosteal collection; MRI where available', 'Aspirate subperiosteal pus for culture'],
  ['IV antibiotics after cultures, per guideline (anti-staphylococcal; Kingella cover under 4; Salmonella cover in sickle cell disease)', 'Drain a subperiosteal abscess', 'Switch to oral once clinically better with a falling CRP; about 3–4 weeks total in uncomplicated childhood disease, 6 weeks in adults'],
  { icd10: 'M86.0', dangerous: true }),
  R('chronic_osteomyelitis', 'Chronic osteomyelitis (sequestrum, sinus)', [
    s(`${MSK}.msk_bone_signs`, ['Thickened, irregular bone with a sinus (chronic osteomyelitis)', 'Exposed bone / sequestrum in the wound'], 5, 'Thickened bone with sinus / exposed sequestrum'),
    s(`${MSK}.msk_skin_over`, 'Sinus discharging over bone', 4, 'Sinus discharging over bone'),
    s('exam.local_wound.wound_base', 'Bone palpable (probe-to-bone)', 2, 'Probe-to-bone positive'),
    s('c.previous_episodes', 'Recurrent / chronic', 1, 'Recurrent discharge'),
  ], ['X-ray (sequestrum, involucrum, cloaca); CT for surgical planning', 'Deep bone samples for culture and histology at surgery (not sinus swabs); biopsy a long-standing sinus (Marjolin)', 'Hb, CRP, ESR, albumin, glucose, HIV, genotype'],
  ['Stage (Cierny–Mader) and optimise the host', 'Sequestrectomy and saucerisation once the involucrum is strong enough (children: wait for it, or the bone fractures / is lost)', 'Dead-space management (antibiotic beads / cement), stabilisation and soft-tissue cover; culture-directed antibiotics about 6 weeks'],
  { icd10: 'M86.4' }),
  R('sickle_bone_infarct', 'Sickle cell vaso-occlusive bone crisis / bone infarct (vs osteomyelitis)', [
    s('c.cm_sickle', 'Yes — HbSS / HbSC', 3, 'Sickle cell disease'),
    s('pmh.sickle_cell', 'Yes', 2, 'Sickle cell disease'),
    s(`${MSK}.msk_site`, 'Several', 1, 'Several bones involved'),
    s('c.cm_fever', ['No fever', '37.5–38.4 °C'], 1, 'Low-grade or no fever'),
  ], ['FBC, reticulocytes, CRP, blood cultures if febrile', 'Ultrasound for a subperiosteal collection if one site stays tender and febrile'],
  ['Analgesia within 30 minutes, fluids, oxygen if hypoxic; haematology', 'Think osteomyelitis (often Salmonella) if fever persists beyond 24–48 h, one site, rising CRP or a collection'],
  { icd10: 'D57.0', against: [s('c.cm_fever', '38.5 °C or more', 1, 'High fever (osteomyelitis?)')] }),
  R('avascular_necrosis_hip', 'Avascular necrosis of the femoral head', [
    s('c.jt_steroid_alcohol', 'Yes', 3, 'Steroids / heavy alcohol / sickle cell / HIV'),
    s(`${HIP}.hip_rotation`, 'Internal rotation reduced and painful', 2, 'Painful reduced internal rotation'),
    s('c.cm_sickle', 'Yes — HbSS / HbSC', 2, 'Sickle cell disease'),
    s('pmh.sickle_cell', 'Yes', 2, 'Sickle cell disease'),
    s('c.jt_joint', 'Hip', 1, 'Hip pain'),
  ], ['X-ray AP and frog-lateral; MRI for early (pre-collapse) disease (Ficat–Arlet)'],
  ['Pre-collapse: protected weight bearing, core decompression', 'Collapse: total hip replacement (sickle cell: haematology, transfusion plan, higher infection and bleeding risk)'],
  { icd10: 'M87' }),
  R('tb_arthritis', 'Tuberculous arthritis (hip, knee)', [
    s('c.jt_joint', ['Hip', 'Knee'], 1, 'Large weight-bearing joint'),
    s(`${MSK}.msk_effusion`, ['Small', 'Moderate'], 1, 'Effusion / boggy synovium'),
    ros('Night sweats', 1), ros('Weight loss', 1),
    s('pmh.tb', 'Yes', 1, 'TB'), s('pmh.hiv', 'Yes', 1, 'HIV'),
  ], ['X-ray (juxta-articular osteopenia, peripheral erosions, joint space kept until late — Phemister); chest X-ray', 'Synovial fluid / biopsy for GeneXpert, AFB and histology; HIV test'],
  ['Anti-TB treatment for 9–12 months (WHO osteoarticular TB)', 'Splint in the functional position and physiotherapy; arthrodesis / arthroplasty later for a destroyed joint'],
  { icd10: 'A18.0' }),
  R('osteosarcoma', 'Osteosarcoma — urgent sarcoma referral', [
    s(`${MSK}.msk_bone_signs`, 'Hard bony swelling', 3, 'Hard bony swelling'),
    s('c.pain_night', 'Yes', 2, 'Night pain'),
    s('c.lump_growth', ['Rapid (weeks)', 'Very rapid (days)'], 2, 'Rapidly growing'),
    s(`${MSK}.msk_site`, ['Knee', 'Femur', 'Tibia / fibula', 'Humerus'], 1, 'Around the knee / proximal humerus'),
    s('c.lump_site', ['Knee', 'Thigh', 'Leg (shin / calf)', 'Upper arm', 'Shoulder'], 1, 'Metaphyseal site'),
  ], ['Urgent X-ray (NICE NG12: within 48 h for unexplained bone swelling or pain in a young person) — Codman triangle, sunburst', 'MRI of the whole bone, CT chest, ALP, LDH; biopsy ONLY at the treating sarcoma centre, along the line of the definitive incision'],
  ['Urgent sarcoma MDT referral: neoadjuvant chemotherapy, limb salvage or amputation, adjuvant chemotherapy', 'Never open-biopsy or fix a suspected tumour fracture outside the treating centre'],
  { dangerous: true, minAgeYears: 5, maxAgeYears: 35 }),
  R('ewing_sarcoma', 'Ewing sarcoma (mimics osteomyelitis)', [
    s(`${MSK}.msk_bone_signs`, 'Hard bony swelling', 2, 'Bony swelling'),
    s('c.pain_night', 'Yes', 2, 'Night pain'),
    s(`${MSK}.msk_site`, ['Pelvis', 'Femur', 'Tibia / fibula', 'Humerus'], 1, 'Pelvis / diaphysis'),
    s('c.lump_constitutional', 'Yes', 1, 'Fever / weight loss'),
  ], ['X-ray (onion-skin periosteal reaction, permeative lesion); MRI, CT chest, bone marrow; biopsy at the sarcoma centre'],
  ['Urgent sarcoma MDT: chemotherapy, surgery and / or radiotherapy'],
  { dangerous: true, minAgeYears: 3, maxAgeYears: 30 }),
  R('bone_metastasis_myeloma', 'Bone metastasis / myeloma', [
    s('c.sp_malignancy', PREV_CANCER, 3, 'Previous cancer'),
    s('c.ot_energy', MINIMAL, 2, 'Fracture / pain without trauma'),
    s('c.pain_night', 'Yes', 1, 'Night pain'),
    s('pmh.cancer', 'Yes', 2, 'Known cancer'),
  ], ['Calcium, ALP, FBC, renal function; myeloma screen (serum electrophoresis, free light chains, urine Bence Jones); PSA in men', 'CT chest / abdomen / pelvis, bone scan'],
  ['Oncology referral; radiotherapy for pain', 'Impending fracture (Mirels score 9 or more): prophylactic fixation of the whole bone', 'Treat hypercalcaemia'],
  { icd10: 'C79.5', dangerous: true, minAgeYears: 35 }),
  R('osteochondroma', 'Osteochondroma (benign; watch for malignant change)', [
    s(`${MSK}.msk_bone_signs`, 'Hard bony swelling', 3, 'Hard bony swelling'),
    s('c.lump_growth', ['Slow (months–years)', 'Static'], 2, 'Slow-growing / static'),
    s('c.lump_painful', 'Painless', 1, 'Painless'),
  ], ['X-ray (cortex and medulla continuous with the host bone); MRI if growing after skeletal maturity (cartilage cap over 2 cm suggests chondrosarcoma)'],
  ['Excise if symptomatic (pressure on nerves / vessels, bursitis, cosmetic)', 'Growth or pain after skeletal maturity: refer to a sarcoma centre'],
  { icd10: 'D16', against: [s('c.lump_growth', ['Rapid (weeks)', 'Very rapid (days)'], 2, 'Rapid growth'), s('c.pain_night', 'Yes', 2, 'Night pain')] }),
  R('osteoporotic_fragility_fracture', 'Fragility (osteoporotic) fracture — bone health assessment', [
    s('c.ot_energy', LOW, 2, 'Low-energy injury'),
    s('c.injury_mechanism', FALL_STANDING, 2, 'Fall from standing height'),
    s('c.bone_prev_fracture', 'Yes', 2, 'Previous fragility fracture'),
    s('c.bone_glucocorticoids', 'Yes', 1, 'Long-term steroids'),
    s('c.bone_frax_major', '>20', 2, 'FRAX major osteoporotic probability over 20%'),
    d('age_over_50', 1, 'Over 50'),
  ], ['FRAX; DXA where available (treat without DXA if very high risk — NOGG 2021)', 'Calcium, phosphate, ALP, 25-OH vitamin D, renal and liver function, TFT; myeloma screen for vertebral fractures; testosterone in men'],
  ['Fracture Liaison Service: bone protection (oral bisphosphonate, or IV zoledronate after hip fracture once vitamin D replete), calcium and vitamin D', 'Falls assessment (NICE CG161)'],
  { icd10: 'M80' }),
];
