/**
 * Orthopaedic and trauma examination sections (specialty audit batch 2,
 * 30 Nov 2026): the ATLS primary and secondary survey, the joint
 * examinations with their special tests (shoulder, hip, knee, ankle / foot)
 * and the spinal neurological examination (myotomes, reflexes, perianal
 * sensation, anal tone, ASIA grade).
 *
 * Same contract as examination.ts: every finding offers "Not examined";
 * nothing is pre-filled as normal. Ids are new, never renamed.
 *
 * Sources:
 *  - ATLS 10th ed. (ACS 2018): primary survey with C-spine protection (xABCDE),
 *    shock classes, secondary survey, log roll.
 *  - Canadian C-spine rule (Stiell IG et al. JAMA 2001;286:1841); NICE NG41
 *    Spinal injury: assessment and initial management (2016).
 *  - ASIA / ISNCSCI International Standards (revised 2019).
 *  - Ottawa ankle / knee rules; Simmonds–Thompson test (Thompson TC, Doherty JH 1962).
 *  - Lachman (Torg 1976), pivot shift (Galway 1972), McMurray (1942),
 *    Thessaly (Karachalios 2005), Hawkins–Kennedy (1980), Neer (1972),
 *    Jobe empty can (1982), Ortolani (1937), Barlow (1962), Galeazzi;
 *    Drehmann sign (SCFE); Pirani clubfoot score (Pirani S 2008).
 *  - Knee dislocation: ABPI < 0.9 needs CT angiography (Mills WJ et al.
 *    J Trauma 2004;56:1261).
 */
import type { ExamSection, Question } from './types';

const NE = 'Not examined';
const sel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'select', options: [...options, NE], ...extra });
const multi = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'multiselect', options: [...options, NE], ...extra });
const num = (id: string, label: string, unit: string): Question => ({ id, label, type: 'number', unit });

const MRC = ['5 — normal', '4 — against resistance', '3 — against gravity', '2 — gravity eliminated', '1 — flicker', '0 — none'];
const REFLEX = ['Normal', 'Reduced / absent left', 'Reduced / absent right', 'Reduced / absent both', 'Brisk'];

export const ORTHO_EXAM_SECTIONS: Record<string, ExamSection> = {
  atls_primary: { id: 'atls_primary', title: 'ATLS primary survey (xABCDE)', questions: [
    sel('atls_x', 'x — catastrophic external haemorrhage', ['None', 'Controlled with pressure / packing', 'Tourniquet applied', 'Uncontrolled'], { redFlags: ['Tourniquet applied', 'Uncontrolled'] }),
    sel('atls_airway', 'A — airway (with cervical spine protection)', ['Patent, talking', 'At risk (facial / neck injury, burns, GCS ≤ 8)', 'Obstructed — needs intervention', 'Definitive airway in place'], { redFlags: ['At risk (facial / neck injury, burns, GCS ≤ 8)', 'Obstructed — needs intervention'] }),
    sel('atls_cspine', 'Cervical spine protection', ['Manual in-line stabilisation / collar and blocks', 'Cleared clinically (Canadian C-spine rule)', 'Not protected']),
    multi('atls_breathing', 'B — breathing', ['Normal', 'Tension pneumothorax signs (tracheal shift, absent breath sounds, distended neck veins, shock)', 'Open chest wound', 'Flail segment', 'Massive haemothorax (dull, absent sounds)', 'Low SpO₂ despite oxygen'],
      { redFlags: ['Tension pneumothorax signs (tracheal shift, absent breath sounds, distended neck veins, shock)', 'Open chest wound', 'Flail segment', 'Massive haemothorax (dull, absent sounds)', 'Low SpO₂ despite oxygen'] }),
    sel('atls_shock_class', 'C — circulation: haemorrhage class (ATLS)', ['I — no shock (blood loss under 15%)', 'II — tachycardia, normal BP (15–30%)', 'III — hypotension, tachycardia, confused (30–40%)', 'IV — profound shock (over 40%)'],
      { redFlags: ['III — hypotension, tachycardia, confused (30–40%)', 'IV — profound shock (over 40%)'] }),
    multi('atls_bleeding_source', 'C — source of bleeding', ['None found', 'Chest', 'Abdomen (FAST positive / peritonism)', 'Pelvis (unstable / binder needed)', 'Long bones (femur)', 'External (scalp / wounds)', 'Retroperitoneum']),
    sel('atls_pelvic_binder', 'Pelvic binder', ['Not needed', 'Applied at the level of the greater trochanters', 'Needed, not applied'], { redFlags: ['Needed, not applied'] }),
    sel('atls_fast', 'FAST / eFAST', ['Not done / not available', 'Negative', 'Free fluid in the abdomen', 'Pericardial fluid', 'Pneumothorax / haemothorax'], { redFlags: ['Free fluid in the abdomen', 'Pericardial fluid', 'Pneumothorax / haemothorax'] }),
    num('atls_gcs', 'D — GCS', '/15'),
    sel('atls_pupils', 'D — pupils', ['Equal and reactive', 'Unequal', 'Fixed and dilated'], { redFlags: ['Unequal', 'Fixed and dilated'] }),
    sel('atls_lateralising', 'D — lateralising signs / limb movement', ['Moves all four limbs', 'Weak on one side', 'Not moving the legs (spinal cord?)', 'Not moving any limb'], { redFlags: ['Weak on one side', 'Not moving the legs (spinal cord?)', 'Not moving any limb'] }),
    sel('atls_glucose_checked', 'D — glucose checked', ['Yes', 'No']),
    sel('atls_exposure', 'E — exposure, log roll and temperature', ['Fully exposed, log-rolled, kept warm', 'Hypothermic (under 35 °C)', 'Not yet log-rolled'], { redFlags: ['Hypothermic (under 35 °C)'] }),
  ] },
  atls_secondary: { id: 'atls_secondary', title: 'Secondary survey (head to toe)', questions: [
    multi('ss_head_face', 'Head / face', ['Normal', 'Scalp laceration', 'Skull fracture signs (Battle sign, raccoon eyes, CSF leak)', 'Facial fracture', 'Eye injury']),
    multi('ss_neck', 'Neck', ['Normal', 'Midline cervical tenderness', 'Penetrating wound through platysma', 'Expanding haematoma', 'Surgical emphysema'], { redFlags: ['Midline cervical tenderness', 'Penetrating wound through platysma', 'Expanding haematoma'] }),
    multi('ss_chest', 'Chest', ['Normal', 'Rib tenderness / fractures', 'Surgical emphysema', 'Reduced breath sounds']),
    multi('ss_abdomen', 'Abdomen', ['Normal', 'Tender', 'Distended', 'Seat-belt sign', 'Peritonism'], { redFlags: ['Seat-belt sign', 'Peritonism'] }),
    multi('ss_pelvis', 'Pelvis / perineum (do NOT spring the pelvis)', ['Normal', 'Leg-length difference / rotated leg', 'Perineal or scrotal bruising', 'Blood at the urethral meatus', 'Open wound in the perineum / rectum / vagina'],
      { redFlags: ['Blood at the urethral meatus', 'Open wound in the perineum / rectum / vagina'] }),
    multi('ss_limbs', 'Limbs', ['Normal', 'Deformity of a long bone', 'Open fracture', 'Dislocated joint', 'Pulse deficit', 'Tense compartment']),
    multi('ss_back', 'Back (log roll)', ['Normal', 'Midline tenderness', 'Step / gap between spinous processes', 'Wound', 'Bruising']),
    sel('ss_tertiary', 'Tertiary survey within 24 h (missed injuries)', ['Planned', 'Done — no new injury', 'Done — new injury found']),
  ] },
  shoulder_exam: { id: 'shoulder_exam', title: 'Shoulder examination', questions: [
    sel('sh_look', 'Look', ['Normal', 'Squared-off shoulder (anterior dislocation)', 'Step at the AC joint', 'Clavicle deformity / tented skin', 'Wasting (supraspinatus / infraspinatus / deltoid)', 'Swelling / bruising'], { redFlags: ['Clavicle deformity / tented skin'] }),
    sel('sh_rom', 'Range of movement', ['Full', 'Painful arc (60–120°)', 'Active reduced, passive full (cuff tear)', 'Active and passive reduced, external rotation lost (frozen shoulder / arthritis)', 'Locked in internal rotation (posterior dislocation)', 'Too painful to test']),
    sel('sh_impingement', 'Hawkins–Kennedy / Neer', ['Negative', 'Positive']),
    sel('sh_cuff', 'Cuff strength (empty can, external rotation lag, lift-off / belly press)', ['Normal', 'Weak supraspinatus (empty can)', 'External rotation lag / drop arm (cuff tear)', 'Subscapularis weak (lift-off / belly press)', 'Weak in several tests']),
    sel('sh_instability', 'Apprehension / relocation; sulcus sign', ['Negative', 'Anterior apprehension positive, relieved by relocation', 'Sulcus sign (inferior / multidirectional laxity)', 'Posterior instability']),
    sel('sh_acj', 'AC joint (cross-body adduction, tenderness)', ['Normal', 'Tender / painful cross-body']),
    sel('sh_axillary_nerve', 'Axillary nerve (regimental badge sensation, deltoid)', ['Intact', 'Reduced / absent'], { redFlags: ['Reduced / absent'] }),
    sel('sh_distal_nv', 'Distal pulses and neurology', ['Intact', 'Deficit'], { redFlags: ['Deficit'] }),
  ] },
  hip_exam: { id: 'hip_exam', title: 'Hip and pelvis examination', questions: [
    sel('hip_posture', 'Posture of the leg', ['Normal', 'Shortened and externally rotated (hip fracture)', 'Shortened, flexed, adducted and internally rotated (posterior dislocation)', 'Abducted and externally rotated (anterior dislocation)', 'Held flexed and externally rotated (effusion — septic hip / synovitis)'],
      { redFlags: ['Shortened and externally rotated (hip fracture)', 'Shortened, flexed, adducted and internally rotated (posterior dislocation)'] }),
    sel('hip_gait', 'Gait', ['Normal', 'Antalgic', 'Trendelenburg (lurching / waddling)', 'Short-leg gait', 'Unable to bear weight']),
    sel('hip_trendelenburg', 'Trendelenburg test', ['Negative', 'Positive']),
    sel('hip_thomas', 'Thomas test (fixed flexion deformity)', ['No fixed flexion', 'Fixed flexion deformity present']),
    num('hip_ffd', 'Fixed flexion deformity', '°'),
    sel('hip_rotation', 'Rotation', ['Full, painless', 'Internal rotation reduced and painful', 'Leg rolls into external rotation on flexion (Drehmann sign)', 'All movement painful / refused (irritable hip)'],
      { redFlags: ['Leg rolls into external rotation on flexion (Drehmann sign)', 'All movement painful / refused (irritable hip)'] }),
    sel('hip_faber_fadir', 'FABER / FADIR', ['Negative', 'FABER positive (hip or sacroiliac)', 'FADIR positive (impingement / labrum)']),
    num('hip_true_lld', 'True leg-length difference (ASIS to medial malleolus)', 'cm'),
    num('hip_apparent_lld', 'Apparent leg-length difference (umbilicus to medial malleolus)', 'cm'),
    sel('hip_infant', 'Infant hip (Ortolani / Barlow; abduction; Galeazzi)', ['Not applicable', 'Stable, full abduction', 'Ortolani positive (reduces a dislocated hip)', 'Barlow positive (dislocatable)', 'Limited abduction', 'Galeazzi positive (one knee lower)'],
      { redFlags: ['Ortolani positive (reduces a dislocated hip)', 'Barlow positive (dislocatable)', 'Limited abduction', 'Galeazzi positive (one knee lower)'] }),
    sel('hip_sciatic', 'Sciatic nerve (foot drop, sole sensation)', ['Intact', 'Deficit'], { redFlags: ['Deficit'] }),
    sel('hip_pelvic_stability', 'Pelvis (one gentle compression only; never spring repeatedly)', ['Stable', 'Unstable / painful', 'Not tested (binder on)'], { redFlags: ['Unstable / painful'] }),
  ] },
  knee_exam: { id: 'knee_exam', title: 'Knee examination', questions: [
    sel('kn_effusion', 'Effusion (sweep / patellar tap)', ['None', 'Small (sweep test)', 'Moderate (patellar tap)', 'Tense']),
    sel('kn_alignment', 'Alignment', ['Normal', 'Varus (bow-legged)', 'Valgus (knock-kneed)', 'Gross deformity']),
    num('kn_icd', 'Intercondylar distance (standing, ankles together)', 'cm'),
    num('kn_imd', 'Intermalleolar distance (standing, knees together)', 'cm'),
    sel('kn_rom', 'Range of movement', ['Full', 'Lacks full extension (block — locked)', 'Fixed flexion', 'Reduced flexion', 'Too painful to test']),
    sel('kn_extensor', 'Straight-leg raise / extensor mechanism', ['Can lift the straight leg', 'Cannot lift the straight leg (extensor mechanism disrupted)', 'Palpable gap above / below the patella'],
      { redFlags: ['Cannot lift the straight leg (extensor mechanism disrupted)', 'Palpable gap above / below the patella'] }),
    sel('kn_joint_line', 'Joint-line tenderness', ['None', 'Medial', 'Lateral', 'Both']),
    sel('kn_lachman', 'Lachman / anterior drawer', ['Firm end point', 'Increased translation, soft end point (ACL)', 'Unable (guarding)']),
    sel('kn_pivot', 'Pivot shift', ['Negative', 'Positive', 'Not tolerated']),
    sel('kn_posterior', 'Posterior sag / posterior drawer', ['Negative', 'Positive (PCL)']),
    sel('kn_meniscal', 'McMurray / Thessaly', ['Negative', 'Positive medial', 'Positive lateral']),
    sel('kn_collateral', 'Valgus / varus stress at 0° and 30°', ['Stable', 'Medial opening at 30° only (MCL)', 'Lateral opening (LCL / posterolateral corner)', 'Opens in full extension (multiligament / cruciate)']),
    sel('kn_patella', 'Patella', ['Normal', 'Apprehension positive', 'Laterally dislocated', 'Tender (fracture?)']),
    sel('kn_ottawa', 'Ottawa knee rule', ['Negative', 'Positive (55 or over, isolated patellar or fibular-head tenderness, cannot flex to 90°, or cannot weight-bear 4 steps)']),
    sel('kn_distal_pulses', 'Dorsalis pedis and posterior tibial pulses', ['Present and equal', 'Reduced', 'Absent'], { redFlags: ['Reduced', 'Absent'] }),
    num('kn_abpi', 'Ankle–brachial pressure index of the injured leg (after any knee dislocation)', ''),
    sel('kn_peroneal', 'Common peroneal nerve (ankle / toe dorsiflexion, first web sensation)', ['Intact', 'Foot drop / numb first web'], { redFlags: ['Foot drop / numb first web'] }),
  ] },
  ankle_foot_exam: { id: 'ankle_foot_exam', title: 'Ankle and foot examination', questions: [
    multi('af_ottawa', 'Ottawa ankle / foot rule: bony tenderness', ['None', 'Posterior edge or tip of the lateral malleolus', 'Posterior edge or tip of the medial malleolus', 'Base of the fifth metatarsal', 'Navicular', 'Cannot weight-bear 4 steps']),
    sel('af_thompson', 'Simmonds–Thompson calf squeeze', ['Foot plantarflexes (normal)', 'No plantarflexion (Achilles rupture)'], { redFlags: ['No plantarflexion (Achilles rupture)'] }),
    sel('af_achilles_gap', 'Palpable gap in the Achilles tendon / Matles test', ['No', 'Yes']),
    sel('af_syndesmosis', 'Squeeze test / external rotation stress (syndesmosis)', ['Negative', 'Positive']),
    sel('af_midfoot', 'Midfoot (plantar bruising, piano-key test, tender TMT joints)', ['Normal', 'Plantar ecchymosis / tender tarsometatarsal joints (Lisfranc)'], { redFlags: ['Plantar ecchymosis / tender tarsometatarsal joints (Lisfranc)'] }),
    sel('af_heel', 'Heel', ['Normal', 'Broad, bruised, tender heel (calcaneal fracture)']),
    sel('af_skin', 'Skin', ['Normal', 'Wrinkles present (swelling settled)', 'No skin wrinkles (still too swollen for open surgery)', 'Fracture blisters', 'Tented / blanched skin over the malleolus'], { redFlags: ['Tented / blanched skin over the malleolus'] }),
    sel('af_deformity', 'Foot deformity', ['None', 'Clubfoot (equinus, varus, adductus, cavus)', 'Flat foot', 'Cavus foot', 'Charcot (rocker-bottom)', 'Gross dislocation']),
    num('af_pirani', 'Pirani score (clubfoot, 0–6)', ''),
    sel('af_clubfoot_type', 'Clubfoot type', ['Not applicable', 'Idiopathic, flexible', 'Idiopathic, rigid', 'Syndromic / neuromuscular (spina bifida, arthrogryposis)', 'Neglected (walking age)', 'Recurrent after treatment']),
  ] },
  spine_neuro: { id: 'spine_neuro', title: 'Spinal neurological examination (myotomes, reflexes, sacral roots)', questions: [
    sel('sn_myo_c5', 'C5 — shoulder abduction / elbow flexion', MRC),
    sel('sn_myo_c6', 'C6 — wrist extension', MRC),
    sel('sn_myo_c7', 'C7 — elbow / finger extension', MRC),
    sel('sn_myo_c8', 'C8 — finger flexion', MRC),
    sel('sn_myo_t1', 'T1 — finger abduction', MRC),
    sel('sn_myo_l2', 'L2 — hip flexion', MRC),
    sel('sn_myo_l3', 'L3 — knee extension', MRC),
    sel('sn_myo_l4', 'L4 — ankle dorsiflexion', MRC),
    sel('sn_myo_l5', 'L5 — great toe extension', MRC),
    sel('sn_myo_s1', 'S1 — ankle plantarflexion', MRC),
    sel('sn_reflex_knee', 'Knee reflex (L3–4)', REFLEX),
    sel('sn_reflex_ankle', 'Ankle reflex (S1)', REFLEX),
    sel('sn_upper_motor', 'Upper motor neurone signs', ['None', 'Up-going plantar(s)', 'Clonus', 'Hoffmann sign positive', 'Several of these'], { redFlags: ['Up-going plantar(s)', 'Clonus', 'Hoffmann sign positive', 'Several of these'] }),
    sel('sn_sensory_level', 'Sensory level / dermatomal loss', ['None', 'Dermatomal loss in one root', 'Sensory level on the trunk', 'Patchy / non-dermatomal']),
    sel('sn_perianal', 'Perianal (S2–S5) sensation to pinprick and light touch', ['Normal', 'Reduced', 'Absent'], { redFlags: ['Reduced', 'Absent'] }),
    sel('sn_anal_tone', 'Anal tone and voluntary squeeze (DRE)', ['Normal', 'Reduced', 'Absent'], { redFlags: ['Reduced', 'Absent'] }),
    num('sn_pvr', 'Post-void residual (bladder scan)', 'mL'),
    sel('sn_slr', 'Straight-leg raise / crossed SLR', ['Negative', 'Positive (sciatic pain below 60°)', 'Crossed SLR positive (disc herniation likely)']),
    sel('sn_femoral_stretch', 'Femoral stretch test (L2–4)', ['Negative', 'Positive']),
    sel('sn_spurling', 'Spurling test (neck)', ['Negative', 'Positive (reproduces arm pain)']),
    sel('sn_asia', 'ASIA impairment scale', ['E — normal', 'D — motor incomplete, most key muscles grade 3 or more', 'C — motor incomplete, most key muscles below grade 3', 'B — sensory incomplete (sacral sensation spared)', 'A — complete (no sacral sensation or motor)'],
      { redFlags: ['D — motor incomplete, most key muscles grade 3 or more', 'C — motor incomplete, most key muscles below grade 3', 'B — sensory incomplete (sacral sensation spared)', 'A — complete (no sacral sensation or motor)'] }),
    sel('sn_neuro_level', 'Neurological level of injury', ['Not applicable', 'Cervical', 'Thoracic', 'Lumbar / conus', 'Cauda equina']),
    sel('sn_neurogenic_shock', 'Neurogenic shock (hypotension with bradycardia, warm peripheries) / priapism', ['No', 'Yes'], { redFlags: ['Yes'] }),
  ] },
};
