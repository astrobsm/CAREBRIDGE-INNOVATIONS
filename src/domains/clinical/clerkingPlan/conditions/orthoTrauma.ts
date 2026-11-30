/**
 * Orthopaedic and trauma condition templates added in the specialty audit
 * (batch 2, 30 Nov 2026): major trauma (ATLS), hip fracture, spinal injury,
 * low back pain / sciatica, septic arthritis, osteomyelitis (acute and
 * chronic), clubfoot (Ponseti), developmental dysplasia of the hip, joint
 * replacement problems, knee ligament / meniscal injury, suspected bone
 * tumour, complications of traditional bone-setter treatment, and limb
 * deformity in a child (Blount's disease, rickets).
 *
 * The fracture template (acute.ts) was extended for union (RUST), pin sites,
 * definitive plans by bone, growth-plate and closed soft-tissue injury.
 *
 * Templates read the orthopaedic history modules and examinations
 * (clerking/modulesOrtho.ts, examinationOrtho.ts) by question id rather than
 * asking again. Timings and thresholds follow the cited guidance; items the
 * owner must confirm are marked CHECK and listed in the audit report.
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { comp, counsel, counselAll, CX, exMulti, exSel, FAT_EMBOLISM, followUp, FU, fuAsk, fuCheck, fuMeasure, fuScore, inv, list, med, monitor, multi, numQ, P, problem, proc, refer, sel, WEIGHT_BEARING, YNU } from './kit';

const FBC = (id: string, why: string): TemplateLine => inv(id, 'Full blood count', why, { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'] });
const ESR_CRP = (id: string, why: string): TemplateLine => inv(id, 'CRP and ESR', why, { testId: 'esr_crp', analytes: ['crp', 'esr'] });
const XRAY = (id: string, text: string, why: string, urgency: TemplateLine['urgency'] = 'soon'): TemplateLine => inv(id, text, why, { testId: 'xray', urgency });
const MRI = (id: string, text: string, why: string, urgency: TemplateLine['urgency'] = 'soon'): TemplateLine => inv(id, text, why, { testId: 'mri', urgency });

const DELIRIUM = comp('delirium', 'Delirium', 'urgent', 'days 1–5 after injury or surgery', ['New confusion, drowsiness or agitation', 'Pulling at lines, not eating'], '4AT; look for pain, retention, constipation, infection, hypoxia, drugs; orthogeriatric review');
const PRESSURE = comp('pressure_ulcer_risk', 'Pressure ulcer (immobile patient)', 'urgent', 'any time in bed or traction', ['Non-blanching redness over the sacrum or heels', 'Skin breakdown under a splint'], '2-hourly turns, pressure-relieving mattress, heel protection, nutrition');
const PJI = comp('pji', 'Periprosthetic joint infection', 'urgent', 'early (weeks) or late (months–years)', ['Wound discharge or a sinus', 'New pain at rest, swelling, fever', 'Rising CRP'], 'Do not start antibiotics blindly; aspirate / DAIR within weeks of onset; chronic — two-stage revision');
const CAST_SORE = comp('cast_pressure_sore', 'Pressure sore under a cast', 'urgent', 'weeks 1–6', ['Burning pain at one spot under the cast', 'Smell or staining through the cast'], 'Window or change the cast; dress the sore; pad bony points');

/** Kocher criteria count (child septic hip), from the child history and the vitals' fever flag. */
function kocherCount(c: ConditionContext): number {
  let n = 0;
  if (c.is('cm_presentation', 'Refuses to bear weight')) n++;
  if (c.is('cm_fever', '38.5 °C or more') || c.facts.febrile) n++;
  if (c.is('cm_kocher_labs', 'ESR over 40 mm/h')) n++;
  if (c.is('cm_kocher_labs', 'WBC over 12 × 10⁹/L')) n++;
  return n;
}

// ── Major trauma (ATLS) ────────────────────────────────────────────────────
export const MAJOR_TRAUMA: ConditionTemplate = {
  id: 'major_trauma', label: 'Major trauma (ATLS primary and secondary survey)', group: 'Trauma', prefix: 'mt_',
  synonyms: ['major trauma', 'polytrauma', 'multiple injuries', 'trauma call', 'ATLS'],
  complaintIds: ['major_trauma'],
  suggestFor: ['rta', 'gunshot', 'pelvic_injury', 'spinal_injury', 'crush_injury'],
  history: {
    id: 'cond_major_trauma', title: 'Major trauma details (AMPLE)',
    questions: [
      numQ('mt_hours', 'Hours since injury', 'h', { hint: 'Tranexamic acid only within 3 hours (CRASH-2).' }),
      multi('mt_prehospital', 'Pre-hospital care', ['None', 'Pelvic binder', 'Tourniquet', 'Splints', 'IV fluids', 'Blood', 'Cervical collar / blocks', 'Unknown']),
      sel('mt_ample', 'AMPLE documented (allergies, medicines, past history, last meal, events)', YNU),
      sel('mt_anticoagulant', 'Anticoagulant / antiplatelet', ['None', 'Warfarin', 'DOAC', 'Antiplatelet', 'Unknown'], { redFlags: ['Warfarin', 'DOAC'] }),
      sel('mt_pregnancy', 'Pregnancy (women of child-bearing age)', ['Not applicable', 'Not pregnant', 'Possible', 'Pregnant'], { redFlags: ['Possible', 'Pregnant'] }),
    ],
  },
  exam: {
    id: 'cond_major_trauma_exam', title: 'Major trauma summary',
    questions: [
      exSel('mt_ex_response', 'Response to initial fluid / blood', ['No shock', 'Rapid responder', 'Transient responder', 'Non-responder'], { redFlags: ['Transient responder', 'Non-responder'] }),
      exMulti('mt_ex_injuries', 'Injuries identified', ['Head', 'Face', 'Neck / cervical spine', 'Chest', 'Abdomen', 'Pelvis', 'Thoracolumbar spine', 'Long-bone fracture', 'Open fracture', 'Vascular injury', 'Burns', 'None']),
      numQ('mt_ex_iss', 'Injury Severity Score (if calculated)', ''),
      exSel('mt_ex_tertiary', 'Tertiary survey', ['Planned within 24 h', 'Done — no new injury', 'Done — new injury found']),
    ],
  },
  classification: { name: 'ATLS haemorrhage classes; Injury Severity Score', source: 'American College of Surgeons. ATLS Advanced Trauma Life Support, 10th edition (2018). Baker SP et al. J Trauma 1974;14:187-196 (ISS).' },
  sources: [
    'American College of Surgeons. ATLS, 10th edition (2018).',
    'CRASH-2 collaborators. Lancet 2010;376:23-32; Lancet 2011;377:1096-1101 (tranexamic acid within 3 h).',
    'NICE NG39 Major trauma: assessment and initial management (2016); NICE NG40 Major trauma: service delivery (2016).',
    'BOA. BOAST: Pelvic and acetabular fracture management (2018).',
  ],
  hardRules: () => [
    'Treat life-threats in ATLS order (catastrophic haemorrhage, airway with C-spine protection, breathing, circulation, disability, exposure) before limb injuries.',
    'Pelvic binder at the level of the greater trochanters; never spring the pelvis repeatedly.',
    'Tranexamic acid only within 3 hours of injury (CRASH-2); after 3 hours it increases death from bleeding.',
  ],
  plan: c => {
    const L = P.conditions.major_trauma;
    const hours = c.num('mt_hours');
    const shock = c.is('atls_shock_class', 'II — tachycardia, normal BP (15–30%)', 'III — hypotension, tachycardia, confused (30–40%)', 'IV — profound shock (over 40%)') || c.is('mt_ex_response', 'Transient responder', 'Non-responder') || c.is('atls_x', 'Uncontrolled', 'Tourniquet applied');
    const pelvis = c.is('atls_bleeding_source', 'Pelvis (unstable / binder needed)') || c.is('mt_ex_injuries', 'Pelvis');
    const injuries = list(c.a('mt_ex_injuries')).filter(x => x !== 'None' && x !== 'Not examined');
    const out: TemplateLine[] = [
      problem('mt', `Major trauma${injuries.length ? `: ${injuries.join(', ')}` : ''}${shock ? ' — HAEMORRHAGIC SHOCK' : ''}`, { patient: L.name, urgency: 'urgent' }),
      proc('mt_atls', 'ATLS primary survey (xABCDE) with simultaneous resuscitation; activate the trauma team / senior surgeon and anaesthetist', 'Major trauma', { urgency: 'urgent', patient: L.options.resuscitation }),
      inv('mt_bloods', 'FBC, group and cross-match (at least 4 units), U&E, glucose, ABG / lactate, clotting; pregnancy test in women of child-bearing age', 'Shock, transfusion and baseline', { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'], urgency: 'urgent' }),
      XRAY('mt_imaging', 'Chest and pelvis X-ray in resuscitation; FAST / eFAST; CT head-to-pelvis when stable enough and available', 'Find bleeding sources and injuries', 'urgent'),
      monitor('mt_obs', 'Continuous observations (pulse, BP, SpO₂, GCS, urine output via catheter unless blood at the meatus); keep warm', { urgency: 'urgent' }),
      monitor('mt_tertiary', 'Tertiary survey within 24 h (missed injuries); VTE prophylaxis once bleeding is controlled'),
      ...counselAll('mt', L.counselling),
    ];
    if (shock) {
      out.push(proc('mt_haemorrhage', 'Damage-control resuscitation: stop the bleeding (pressure, tourniquet, binder, splint), warmed blood and products early (1:1:1), crystalloid about 1 L at most, permissive hypotension unless head injury; damage-control surgery / angioembolisation', 'Haemorrhagic shock', { urgency: 'urgent' }));
      // CHECK: child TXA dose (RCPCH 2012) and local TXA stock; adult dose per CRASH-2.
      if (hours == null || hours <= 3) out.push(med('mt_txa', { drug: 'Tranexamic acid', dose: c.facts.isChild ? '15 mg/kg (maximum 1 g), then 2 mg/kg/h for 8 h (RCPCH)' : '1 g over 10 min, then 1 g over 8 h', route: 'IV', frequency: 'loading dose then infusion', duration: '8 hours', cautions: ['Only within 3 hours of injury (CRASH-2).', ...(hours == null ? ['Time of injury not documented: confirm it is under 3 hours before giving.'] : [])] }, { why: 'Bleeding trauma patient within 3 h (CRASH-2)', urgency: 'urgent' }));
    }
    if (pelvis) out.push(proc('mt_pelvis', 'Pelvic binder at the greater trochanters; retrograde urethrogram before catheterising if blood at the meatus; pelvic packing / external fixation / angioembolisation for ongoing bleeding', 'Pelvic injury', { urgency: 'urgent' }));
    if (c.is('mt_anticoagulant', 'Warfarin', 'DOAC')) out.push(proc('mt_reverse', 'Reverse anticoagulation for active bleeding or head injury (vitamin K and prothrombin complex for warfarin; specific reversal / PCC for DOACs) per guideline', 'Anticoagulated trauma patient', { urgency: 'urgent' }));
    if (c.is('mt_ex_injuries', 'Head')) out.push(refer('mt_neuro', 'Neurosurgical discussion; CT head per NICE NG232 criteria', 'Head injury', { urgency: 'urgent' }));
    if (c.is('mt_ex_injuries', 'Abdomen', 'Chest')) out.push(refer('mt_gensurg', 'General / cardiothoracic surgery: chest drain for haemothorax / pneumothorax; laparotomy for an unstable patient with a positive FAST', 'Torso injury', { urgency: 'urgent' }));
    if (c.is('mt_ex_injuries', 'Open fracture')) out.push(proc('mt_open', 'Open fracture: IV antibiotics within 1 h, photograph, saline dressing and splint; debridement and fixation once the patient is stable (fracture template)', 'Open fracture (BOAST 4)', { urgency: 'urgent' }));
    out.push(followUp('mt_review', 'Every few hours until stable, then daily', 'Trauma ward round: injuries, transfusion, tertiary survey', 1, { patient: 'Regular checks by the trauma team' }));
    return out;
  },
  anticipatedComplications: [
    comp('mt_missed_injury', 'Missed injury', 'urgent', 'first 24–72 h', ['New pain or swelling found on the tertiary survey', 'Falling Hb without an obvious source'], 'Repeat the full secondary survey; image new areas'),
    FAT_EMBOLISM,
    CX.compartment,
    CX.vte,
    comp('mt_coagulopathy', 'Trauma-induced coagulopathy / hypothermia', 'emergency', 'first 24 h', ['Oozing from lines and wounds', 'Temperature under 35 °C', 'Rising lactate'], 'Warm, blood products by ratio or viscoelastic testing, calcium; damage control'),
    CX.sepsis,
  ],
  followUp: {
    items: [FU.neurovascular, fuMeasure('mt_hb', 'Haemoglobin', 'g/dL'), fuMeasure('urine_output', 'Urine output', 'mL/kg/h'), fuCheck('mt_tertiary_done', 'Tertiary survey', ['Done — no new injury', 'Done — new injury', 'Not done']), FU.pain],
    reviewIntervalDays: 1,
    dischargeCriteria: ['All injuries identified and treated or planned; physiologically stable; rehabilitation plan in place'],
  },
};

// ── Hip fracture ───────────────────────────────────────────────────────────
const HF_TYPES = ['Intracapsular, undisplaced (Garden I–II)', 'Intracapsular, displaced (Garden III–IV)', 'Trochanteric, stable', 'Trochanteric, unstable / reverse oblique', 'Subtrochanteric', 'Occult (X-ray normal)'];
export const HIP_FRACTURE: ConditionTemplate = {
  id: 'hip_fracture', label: 'Hip fracture (older adult)', group: 'Orthopaedics', prefix: 'hf_',
  synonyms: ['hip fracture', 'neck of femur fracture', 'NOF', 'fractured neck of femur', 'intertrochanteric fracture', 'broken hip'],
  complaintIds: ['hip_fracture_older'],
  suggestFor: ['fragility_fracture', 'lower_limb_injury', 'limb_injury'],
  history: {
    id: 'cond_hip_fracture', title: 'Hip fracture details',
    questions: [
      numQ('hf_floor_hours', 'Hours on the floor before help', 'h', { hint: 'Long lie: check CK, U&E (rhabdomyolysis), pressure areas, hypothermia.' }),
      sel('hf_residence', 'Lives', ['Own home, independent', 'With family', 'Care home', 'Unknown']),
      numQ('hf_amts', 'Abbreviated Mental Test Score (AMTS, 0–10)', '/10'),
      sel('hf_anticoagulant', 'Anticoagulant / antiplatelet', ['None', 'Warfarin', 'DOAC', 'Aspirin / clopidogrel', 'Unknown']),
      sel('hf_fall_cause', 'Why did they fall', ['Trip / slip', 'Dizziness / blackout', 'Legs gave way', 'Unknown'], { redFlags: ['Dizziness / blackout'] }),
    ],
  },
  exam: {
    id: 'cond_hip_fracture_exam', title: 'Hip fracture examination',
    questions: [
      exSel('hf_ex_type', 'Fracture type (X-ray)', HF_TYPES),
      exSel('hf_ex_delirium', 'Delirium (4AT 4 or more)', ['No', 'Yes'], { redFlags: ['Yes'] }),
      exSel('hf_ex_pressure', 'Pressure areas', ['Intact', 'Redness / grade 1', 'Broken skin (grade 2 or more)'], { redFlags: ['Broken skin (grade 2 or more)'] }),
      exSel('hf_ex_fit', 'Fitness for theatre', ['Fit today / tomorrow', 'Correctable problem (fluids, Hb, anticoagulation, potassium)', 'Senior anaesthetic review needed']),
    ],
  },
  classification: { name: 'Garden classification (intracapsular); stable / unstable trochanteric', source: 'Garden RS. J Bone Joint Surg Br 1961;43:647-663. NICE CG124 Hip fracture: management (2011, updated 2023).' },
  sources: [
    'NICE CG124. Hip fracture: management (2011, updated 2023).',
    'BOA / BGS. The care of patients with fragility fracture ("Blue Book"); BOAST 1 Patients sustaining a fragility hip fracture.',
    'Royal College of Physicians. National Hip Fracture Database standards.',
    'NOGG 2021: clinical guideline for the prevention and treatment of osteoporosis.',
  ],
  // CHECK: the NICE target assumes implants and theatre are available; the owner to confirm how payment / implant delays are recorded.
  hardRules: () => [
    'Hip fracture: surgery on the day of, or the day after, admission (NICE CG124); correct only what can be corrected quickly — do not delay for non-essential tests.',
    'Analgesia on arrival, including a fascia iliaca / femoral nerve block.',
  ],
  plan: c => {
    const L = P.conditions.hip_fracture;
    const type = String(c.a('hf_ex_type') ?? '');
    // NICE CG124: THR only for those not cognitively impaired — an undocumented AMTS does not qualify.
    const amts = c.num('hf_amts');
    const independent = c.is('ot_premorbid_mobility', 'Independent outdoors') && amts != null && amts >= 8;
    const op: Record<string, string> = {
      'Intracapsular, undisplaced (Garden I–II)': 'Undisplaced intracapsular: cannulated screws / sliding hip screw (hemiarthroplasty in the frail older patient — consultant decision)',
      'Intracapsular, displaced (Garden III–IV)': independent
        ? 'Displaced intracapsular, walks independently outdoors and not cognitively impaired: total hip replacement (NICE CG124)'
        : 'Displaced intracapsular: cemented hemiarthroplasty (NICE CG124)',
      'Trochanteric, stable': 'Stable trochanteric: sliding hip screw',
      'Trochanteric, unstable / reverse oblique': 'Unstable / reverse-oblique trochanteric: intramedullary nail',
      'Subtrochanteric': 'Subtrochanteric: intramedullary nail',
      'Occult (X-ray normal)': 'Occult fracture: MRI (or CT if MRI not available within 24 h) before deciding',
    };
    const out: TemplateLine[] = [
      problem('hf', `Hip fracture: ${type || 'type not yet imaged'}`, { patient: L.name, urgency: 'urgent' }),
      XRAY('hf_xray', 'AP pelvis and lateral hip X-ray; chest X-ray if indicated', 'Fracture type decides the operation', 'urgent'),
      inv('hf_bloods', 'FBC, U&E, glucose, group and save; CK if a long lie; ECG', 'Fitness for theatre the same / next day', { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'], urgency: 'urgent' }),
      med('hf_paracetamol', { drug: 'Paracetamol', dose: c.facts.weightKg != null && c.facts.weightKg < 50 ? '15 mg/kg' : '1 g', route: 'oral / IV', frequency: 'every 6 hours', duration: 'regular', cautions: ['Under 50 kg or liver impairment: 15 mg/kg per dose.'] }, { why: 'Regular analgesia (NICE CG124)', patient: P.medicines.paracetamol({ child: false }) }),
      proc('hf_block', 'Fascia iliaca / femoral nerve block in the emergency department, then regular paracetamol with opioid as needed', 'Analgesia on arrival (NICE CG124)', { urgency: 'urgent', patient: L.options.block }),
      proc('hf_surgery', op[type] ?? 'Hip fracture surgery on the day of, or the day after, admission: implant by fracture type (hemiarthroplasty / total hip replacement / sliding hip screw / nail)', 'NICE CG124', { urgency: 'urgent', patient: L.options.surgery }),
      monitor('hf_delirium', 'Delirium screen (4AT) daily; pressure areas 2-hourly; fluids and nutrition; VTE prophylaxis (Caprini: hip fracture is high risk)'),
      refer('hf_orthogeriatric', 'Orthogeriatric assessment within 72 h; physiotherapy to mobilise the day after surgery', 'NICE CG124 / NHFD standards', { urgency: 'soon' }),
      refer('hf_bone', 'Bone health and falls: FRAX / DXA where available, vitamin D and calcium, bisphosphonate (IV zoledronate once vitamin D replete) — Fracture Liaison Service', 'Secondary fracture prevention (NOGG 2021)'),
      followUp('hf_6w', 'At 6 weeks', 'Wound, mobility, X-ray, bone protection started', 42, { patient: 'A check of the hip, walking and bone-strengthening treatment' }),
      ...counselAll('hf', L.counselling),
    ];
    if (c.is('hf_anticoagulant', 'Warfarin')) out.push(proc('hf_warfarin', 'Warfarin: reverse with vitamin K (INR 1.5 or less for surgery) — do not delay surgery beyond the next day', 'Anticoagulated', { urgency: 'urgent' }));
    if (c.is('hf_anticoagulant', 'DOAC')) out.push(proc('hf_doac', 'DOAC: time surgery by the last dose and renal function per local guideline (spinal anaesthesia timing); do not cancel', 'Anticoagulated', { urgency: 'urgent' }));
    if (c.is('hf_fall_cause', 'Dizziness / blackout')) out.push(inv('hf_syncope', 'Lying and standing BP, ECG, glucose; echocardiogram if a murmur', 'Fall from syncope', { testId: 'ecg' }));
    if ((c.num('hf_floor_hours') ?? 0) >= 6) out.push(inv('hf_ck', 'CK and U&E (long lie: rhabdomyolysis, AKI)', 'Long lie on the floor', { testId: 'eucr', urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [
    DELIRIUM, PRESSURE, CX.vte,
    comp('hf_dislocation', 'Dislocation of a hip replacement', 'urgent', 'weeks 0–12', ['Sudden pain, leg shortened and rotated, cannot walk'], 'X-ray; closed reduction; review component position'),
    comp('hf_cutout', 'Fixation failure / cut-out', 'urgent', 'weeks 2–12', ['Increasing groin pain on walking', 'Shortening'], 'X-ray; revision / conversion to arthroplasty'),
    PJI,
    comp('hf_pneumonia', 'Chest infection', 'urgent', 'days 1–10', ['Fever, cough, rising respiratory rate, low SpO₂'], 'Chest physiotherapy, sit out, antibiotics per guideline'),
  ],
  followUp: {
    items: [fuCheck('hf_mobility', 'Mobility', ['Independent outdoors', 'Indoors with an aid', 'Transfers only', 'Bed-bound']), fuScore('hf_amts', 'AMTS', '/10'), FU.sutures, FU.pain, WEIGHT_BEARING, fuCheck('bone_protection_started', 'Bone protection started', ['Yes', 'No', 'Planned']), fuCheck('falls_review_done', 'Falls assessment done', ['Yes', 'No'])],
    reviewIntervalDays: 42,
    dischargeCriteria: ['Healed wound, walking at (or near) the previous level, bone protection and falls plan in place'],
  },
};

// ── Spinal injury ──────────────────────────────────────────────────────────
export const SPINAL_INJURY: ConditionTemplate = {
  id: 'spinal_injury', label: 'Spinal injury (cervical / thoracolumbar)', group: 'Spine', prefix: 'si_',
  synonyms: ['spinal injury', 'neck injury', 'spine fracture', 'cord injury', 'paraplegia', 'quadriplegia'],
  complaintIds: ['spinal_injury'],
  history: {
    id: 'cond_spinal_injury', title: 'Spinal injury details (Canadian C-spine rule)',
    questions: [
      sel('si_high_risk', 'Canadian C-spine high-risk factor (age 65 or over, dangerous mechanism, paraesthesia in the limbs)', YNU, { redFlags: ['Yes'] }),
      multi('si_low_risk', 'Low-risk factors present', ['Simple rear-end collision', 'Sitting up in the emergency department', 'Walking at any time since the injury', 'Delayed onset of neck pain', 'No midline cervical tenderness', 'None']),
      sel('si_rotate', 'Can actively rotate the neck 45° left and right', ['Yes', 'No', 'Not assessed (high risk)']),
      sel('si_ankylosed', 'Ankylosing spondylitis / DISH (stiff spine — fractures are easily missed and unstable)', YNU, { redFlags: ['Yes'] }),
    ],
  },
  exam: {
    id: 'cond_spinal_injury_exam', title: 'Spinal injury examination',
    questions: [
      exSel('si_ex_level', 'Level of injury', ['Cervical', 'Thoracic', 'Thoracolumbar junction', 'Lumbar', 'Sacral', 'Several levels']),
      exSel('si_ex_stability', 'Stability (TLICS / SLIC)', ['Stable', 'Possibly unstable', 'Unstable']),
      numQ('si_ex_tlics', 'TLICS / SLIC score (if calculated)', ''),
    ],
  },
  classification: { name: 'ASIA impairment scale; TLICS / SLIC', source: 'ASIA ISNCSCI (revised 2019). Vaccaro AR et al. Spine 2005;30:2325-2333 (TLICS); Spine 2007;32:2365-2374 (SLIC).' },
  sources: [
    'NICE NG41. Spinal injury: assessment and initial management (2016).',
    'Stiell IG et al. The Canadian C-spine rule for radiography in alert and stable trauma patients. JAMA 2001;286:1841-1848.',
    'American Spinal Injury Association. International Standards for Neurological Classification of SCI (2019).',
    'Fehlings MG et al. AO Spine guideline for acute spinal cord injury. Global Spine J 2017;7(3S):84S-94S.',
  ],
  hardRules: () => ['Keep full spinal precautions (in-line immobilisation, log roll) until the spine is cleared clinically (Canadian C-spine rule) or by imaging (NICE NG41).'],
  plan: c => {
    const L = P.conditions.spinal_injury;
    const deficit = c.is('sn_asia', 'A — complete (no sacral sensation or motor)', 'B — sensory incomplete (sacral sensation spared)', 'C — motor incomplete, most key muscles below grade 3', 'D — motor incomplete, most key muscles grade 3 or more');
    const cervical = c.is('si_ex_level', 'Cervical') || c.is('ot_region', 'Neck (cervical spine)');
    const out: TemplateLine[] = [
      problem('si', `Spinal injury${c.a('si_ex_level') ? `: ${c.a('si_ex_level')}` : ''}${c.a('sn_asia') ? ` · ASIA ${String(c.a('sn_asia')).split(' —')[0]}` : ''}`, { patient: L.name, urgency: deficit ? 'urgent' : 'soon' }),
      monitor('si_precautions', 'Spinal precautions: in-line immobilisation, log roll, firm mattress, 2-hourly turns with pressure-area checks', { urgency: 'urgent' }),
      inv('si_ct', cervical ? 'CT cervical spine within 1 hour for high-risk patients (NICE NG41); 3-view X-ray if CT is not available' : 'CT (or AP and lateral X-ray) of the thoracolumbar spine; image the whole spine (non-contiguous injuries)', 'Define the injury', { testId: 'ct', urgency: 'urgent' }),
      ...counselAll('si', L.counselling),
    ];
    if (deficit) {
      out.push(MRI('si_mri', 'MRI of the whole spine (cord, disc, ligaments)', 'Neurological deficit', 'urgent'));
      out.push(refer('si_spinal', 'Spinal surgeon now: early decompression and stabilisation (within 24 h for incomplete injuries where available); transfer to a spinal unit', 'Spinal cord injury', { urgency: 'urgent' }));
      out.push(monitor('si_cord_care', 'Avoid hypotension (neurogenic shock: fluids then vasopressors; atropine for bradycardia); urinary catheter; bowel care; VTE and stress-ulcer prophylaxis; no high-dose methylprednisolone routinely', { urgency: 'urgent' }));
    } else if (c.is('si_ex_stability', 'Unstable', 'Possibly unstable')) {
      out.push(refer('si_spinal_unstable', 'Spinal surgeon: possibly unstable injury, neurologically intact — fixation versus bracing', 'Unstable spine', { urgency: 'urgent' }));
    } else {
      out.push(proc('si_brace', 'Stable injury, neurologically intact: analgesia, brace if needed, early mobilisation; repeat neurological examination', 'Stable spinal fracture', { patient: L.options.brace }));
    }
    if (c.is('si_ankylosed', 'Yes')) out.push(inv('si_as_imaging', 'Ankylosed spine: CT of the whole spine (and MRI) even after minor trauma', 'Unstable fractures are easily missed in a stiff spine', { testId: 'ct', urgency: 'urgent' }));
    out.push(followUp('si_review', 'Daily while admitted, then at 6 weeks', 'Neurology, brace, X-ray alignment', 42, { patient: 'Regular checks of strength and feeling, and X-rays' }));
    return out;
  },
  anticipatedComplications: [
    comp('si_neuro_deterioration', 'Neurological deterioration', 'emergency', 'first 72 h', ['New weakness or numbness', 'Rising sensory level', 'New bladder retention'], 'Emergency MRI and spinal surgical review'),
    PRESSURE, CX.vte,
    comp('si_autonomic', 'Autonomic dysreflexia (injury at T6 or above)', 'emergency', 'weeks onwards', ['Sudden high BP, pounding headache, sweating above the injury', 'Full bladder or bowel'], 'Sit up, loosen clothing, empty the bladder / bowel; antihypertensive if persisting'),
    comp('si_retention', 'Urinary retention / UTI', 'urgent', 'any time', ['Distended bladder, overflow', 'Fever, cloudy urine'], 'Catheter / intermittent catheterisation; urine culture'),
  ],
  followUp: {
    items: [fuCheck('si_asia', 'ASIA grade', ['A', 'B', 'C', 'D', 'E']), fuCheck('si_bladder', 'Bladder', ['Voiding normally', 'Intermittent catheter', 'Indwelling catheter']), fuCheck('si_skin', 'Pressure areas', ['Intact', 'Damaged']), FU.pain, FU.returnToFunction],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Stable spine (united / fused), neurology static or recovered, rehabilitation plan in place'],
  },
};

// ── Low back pain and sciatica ─────────────────────────────────────────────
export const LOW_BACK_PAIN: ConditionTemplate = {
  id: 'low_back_pain', label: 'Low back pain and sciatica (red flags, NICE NG59)', group: 'Spine', prefix: 'lbp_',
  synonyms: ['low back pain', 'sciatica', 'lumbar disc prolapse', 'slipped disc', 'lumbago', 'radiculopathy'],
  complaintIds: ['back_pain'],
  history: {
    id: 'cond_low_back_pain', title: 'Back pain details',
    questions: [
      sel('lbp_duration', 'Duration', ['Under 6 weeks (acute)', '6–12 weeks (subacute)', 'Over 12 weeks (chronic)']),
      multi('lbp_tried', 'Treatment so far', ['None', 'NSAID', 'Paracetamol alone', 'Opioids', 'Gabapentin / pregabalin', 'Physiotherapy / exercise', 'Massage / bone-setter', 'Injection', 'Surgery']),
      sel('lbp_work', 'Work', ['Working normally', 'Working with changes', 'Off work', 'Not working']),
      sel('lbp_safety_net', 'Written cauda equina safety-net advice given', ['Yes', 'No']),
    ],
  },
  exam: {
    id: 'cond_low_back_pain_exam', title: 'Back pain examination summary',
    questions: [
      exSel('lbp_ex_root', 'Root involved', ['No root signs', 'L4 (knee reflex, medial shin)', 'L5 (big toe extension, dorsum of foot)', 'S1 (ankle reflex, sole, plantarflexion)', 'Several roots']),
      exSel('lbp_ex_sacral_checked', 'Perianal sensation and anal tone examined', ['Yes — normal', 'Yes — abnormal', 'Not indicated'], { redFlags: ['Yes — abnormal'] }),
    ],
  },
  classification: { name: 'STarT Back risk stratification', source: 'Hill JC et al. Lancet 2011;378:1560-1571. NICE NG59 Low back pain and sciatica in over 16s (2016, updated 2020).' },
  sources: [
    'NICE NG59. Low back pain and sciatica in over 16s: assessment and management (2016, updated 2020).',
    'GIRFT. National suspected cauda equina syndrome pathway (2023).',
    'NICE NG234. Spinal metastases and metastatic spinal cord compression (2023).',
  ],
  hardRules: c => (c.is('sp_saddle', 'Yes') || c.is('sp_bladder', 'New difficulty starting / poor stream / reduced sensation of filling', 'Painless retention (cannot pass urine)', 'Incontinence (overflow)') || c.is('sp_bowel', 'New faecal incontinence or loss of sensation of passage') || c.is('sn_perianal', 'Reduced', 'Absent') || c.is('sn_anal_tone', 'Reduced', 'Absent')
    ? ['Suspected cauda equina syndrome: emergency MRI the same day and immediate spinal surgical referral (GIRFT 2023).'] : []),
  plan: c => {
    const L = P.conditions.low_back_pain;
    const ces = c.is('sp_saddle', 'Yes') || c.is('sp_bladder', 'New difficulty starting / poor stream / reduced sensation of filling', 'Painless retention (cannot pass urine)', 'Incontinence (overflow)') || c.is('sp_bowel', 'New faecal incontinence or loss of sensation of passage') || c.is('sn_perianal', 'Reduced', 'Absent') || c.is('sn_anal_tone', 'Reduced', 'Absent');
    const cancer = c.is('sp_malignancy', 'Previous cancer (breast, prostate, lung, kidney, thyroid, myeloma)', 'Unexplained weight loss', 'Constant night pain / pain at rest', 'New thoracic pain');
    const infection = c.is('sp_infection', 'Fever / rigors', 'Previous or current TB / TB contact', 'Injecting drug use', 'Recent spinal procedure or bacteraemia');
    const sciatica = c.is('sp_pattern', 'Leg pain below the knee worse than the back (sciatica)', 'Pain in both legs');
    const fracture = c.is('sp_trauma', 'Minor trauma (osteoporosis possible)', 'Significant trauma');
    const chronic = c.is('lbp_duration', 'Over 12 weeks (chronic)');
    const out: TemplateLine[] = [
      problem('lbp', `${ces ? 'SUSPECTED CAUDA EQUINA SYNDROME — ' : ''}${sciatica ? 'Sciatica' : 'Low back pain'}${cancer ? ' with malignancy red flags' : ''}${infection ? ' with infection red flags' : ''}`, { patient: L.name, urgency: ces || cancer || infection ? 'urgent' : 'routine' }),
      counsel('lbp_safety', 'Safety-net in writing: numbness between the legs, new bladder or bowel problems, or weakness in both legs — attend the emergency department at once', { patient: L.warning[0] }),
      ...counselAll('lbp', L.counselling),
    ];
    if (ces) {
      // CHECK: where MRI is not available the same day, the owner's transfer / CT-myelogram route.
      out.push(MRI('lbp_mri_ces', 'EMERGENCY MRI of the lumbosacral spine, the same day (within 4 h where possible)', 'Suspected cauda equina syndrome (GIRFT 2023)', 'urgent'));
      out.push(inv('lbp_pvr', 'Bladder scan for post-void residual', 'Retention in cauda equina syndrome', { testId: 'ultrasound', urgency: 'urgent' }));
      out.push(refer('lbp_spinal_now', 'Spinal surgeon now: decompression as soon as possible', 'Cauda equina syndrome', { urgency: 'urgent' }));
    } else if (cancer || infection) {
      out.push(MRI('lbp_mri_flags', 'MRI of the whole spine (contrast if infection suspected)', cancer ? 'Malignancy red flags (NICE NG234)' : 'Infection red flags', 'urgent'));
      out.push(ESR_CRP('lbp_crp', 'Infection / malignancy'));
      out.push(FBC('lbp_fbc', 'Infection / malignancy'));
      if (infection) out.push(inv('lbp_bc', 'Blood cultures × 2 before any antibiotic; TB tests (GeneXpert on biopsy), HIV', 'Spinal infection', { testId: 'blood_culture', urgency: 'urgent' }));
      if (cancer) out.push(inv('lbp_myeloma', 'Calcium, ALP, myeloma screen; PSA in men', 'Metastasis / myeloma', { testId: 'fbc' }));
    } else {
      out.push(proc('lbp_ng59', 'NICE NG59: no imaging for non-specific low back pain; stay active; NSAID at the lowest effective dose for the shortest time (with gastroprotection where needed); group exercise / physiotherapy; manual therapy only alongside exercise', 'Non-specific low back pain', { patient: L.options.selfCare }));
      out.push(monitor('lbp_avoid', 'Do not offer: paracetamol alone, opioids for chronic pain, gabapentinoids / antiepileptics / oral steroids / benzodiazepines for sciatica, traction, belts, or spinal injections for non-specific back pain (NICE NG59)'));
    }
    if (fracture) out.push(XRAY('lbp_xray_fracture', 'X-ray thoracolumbar spine (osteoporotic or traumatic fracture)', 'Back pain after trauma / minor trauma in osteoporosis'));
    if (sciatica && !ces) out.push(proc('lbp_sciatica', 'Sciatica: as above; MRI if not improving after about 6 weeks, or earlier with progressive weakness; epidural steroid for acute severe sciatica; discectomy for persistent radicular pain with a concordant MRI', 'Radicular pain (NICE NG59)', { patient: L.options.sciatica }));
    if (c.is('sp_pattern', 'Leg pain on walking, eased by sitting or bending forward (neurogenic claudication)')) out.push(MRI('lbp_stenosis', 'MRI lumbar spine (spinal stenosis); check foot pulses to exclude vascular claudication', 'Neurogenic claudication'));
    if (c.is('sp_inflammatory', 'Yes')) out.push(refer('lbp_rheum', 'Rheumatology: suspected axial spondyloarthritis (CRP, HLA-B27, MRI sacroiliac joints)', 'Inflammatory back pain'));
    if (c.is('sp_aaa', 'Yes')) out.push(refer('lbp_aaa', 'EMERGENCY vascular surgery: possible aortic aneurysm (bedside ultrasound / CT angiography)', 'Aneurysm mimic', { urgency: 'urgent' }));
    if (c.is('sp_startback', 'High risk (psychosocial factors)') || chronic) out.push(refer('lbp_combined', 'Combined physical and psychological programme (cognitive behavioural approach) for high-risk / persistent back pain', 'STarT Back high risk / chronic (NICE NG59)'));
    out.push(followUp('lbp_review', ces ? 'After surgery / MRI' : 'In 4–6 weeks', 'Pain, function, neurology and red flags', ces ? 1 : 42, { patient: 'A check of your back and legs' }));
    return out;
  },
  anticipatedComplications: [
    comp('lbp_ces', 'Cauda equina syndrome developing', 'emergency', 'any time with a disc prolapse', ['Numbness between the legs', 'New bladder or bowel disturbance', 'Weakness of both legs'], 'Emergency MRI the same day and spinal surgery'),
    comp('lbp_motor', 'Progressive motor deficit (foot drop)', 'urgent', 'days–weeks', ['New weakness lifting the foot or toes'], 'Urgent MRI and spinal referral'),
    comp('lbp_chronic', 'Persistent pain and disability', 'routine', 'over 12 weeks', ['Off work, reduced activity'], 'Combined physical and psychological programme; review the diagnosis'),
  ],
  followUp: {
    items: [FU.pain, fuCheck('lbp_neuro', 'Leg weakness / numbness', ['None', 'Unchanged', 'Worse']), fuCheck('lbp_sphincter', 'Bladder / bowel / saddle sensation', ['Normal', 'Changed — emergency']), FU.returnToFunction],
    reviewIntervalDays: 42,
    dischargeCriteria: ['Pain controlled and functioning; no red flags; self-management plan agreed'],
  },
};

// ── Septic arthritis ───────────────────────────────────────────────────────
export const SEPTIC_ARTHRITIS: ConditionTemplate = {
  id: 'septic_arthritis', label: 'Septic arthritis (hot swollen joint; Kocher criteria in a child)', group: 'Orthopaedics', prefix: 'sa_',
  synonyms: ['septic arthritis', 'septic joint', 'pyogenic arthritis', 'infected joint', 'septic hip', 'hot joint'],
  complaintIds: ['hot_joint'],
  suggestFor: ['joint_pain', 'child_limp', 'knee_pain', 'hip_pain'],
  history: {
    id: 'cond_septic_arthritis', title: 'Hot joint details',
    questions: [
      sel('sa_joint', 'Joint', ['Hip', 'Knee', 'Ankle', 'Shoulder', 'Elbow', 'Wrist', 'Small joint of hand / foot', 'Joint replacement']),
      numQ('sa_hours', 'Hours since symptoms began', 'h'),
      sel('sa_abx_before', 'Antibiotics already given', ['None', 'Oral antibiotics', 'IV / IM antibiotics'], { hint: 'Prior antibiotics can make cultures negative.' }),
    ],
  },
  exam: {
    id: 'cond_septic_arthritis_exam', title: 'Joint aspirate',
    questions: [
      exSel('sa_ex_fluid', 'Aspirate appearance', ['Not aspirated', 'Turbid / purulent', 'Blood-stained', 'Clear / straw']),
      exSel('sa_ex_gram', 'Gram stain', ['Not done', 'Organisms seen', 'No organisms seen']),
      numQ('sa_ex_wcc', 'Synovial white cell count', 'cells/µL'),
      exSel('sa_ex_crystals', 'Crystals', ['Not done', 'None', 'Urate (gout)', 'Calcium pyrophosphate (pseudogout)']),
    ],
  },
  classification: { name: 'Kocher criteria (septic hip in a child); synovial WBC', source: 'Kocher MS et al. J Bone Joint Surg Am 1999;81:1662-1670; Caird MS et al. J Bone Joint Surg Am 2006;88:1251-1257.' },
  sources: [
    'Coakley G et al. BSR & BHPR, BOA, RCGP and BSAC guidelines for management of the hot swollen joint in adults. Rheumatology 2006;45:1039-1041.',
    'Kocher MS et al. J Bone Joint Surg Am 1999;81:1662-1670; Caird MS et al. J Bone Joint Surg Am 2006;88:1251-1257.',
    'BSCOS / BOA. The management of the limping child; Paediatric bone and joint infection guidance.',
    'Peltola H et al. Short- versus long-term antimicrobial treatment for acute haematogenous osteomyelitis / septic arthritis of childhood. Pediatr Infect Dis J 2009 / Clin Infect Dis 2009;48:1201.',
  ],
  hardRules: c => [
    'Aspirate the joint (and take blood cultures) BEFORE the first dose of antibiotic, unless the patient is septic — then cultures and antibiotics without delay.',
    ...(c.is('sa_joint', 'Joint replacement') || c.is('jt_prosthesis', 'Yes — under 3 months ago', 'Yes — 3 months to 2 years ago', 'Yes — over 2 years ago') ? ['Joint replacement: aspirate in theatre / under aseptic conditions; arthroplasty surgeon decides DAIR versus revision.'] : []),
  ],
  plan: c => {
    const L = P.conditions.septic_arthritis;
    const child = c.facts.isChild;
    const kocher = kocherCount(c);
    const prosthesis = c.is('sa_joint', 'Joint replacement') || c.is('jt_prosthesis', 'Yes — under 3 months ago', 'Yes — 3 months to 2 years ago', 'Yes — over 2 years ago');
    const pus = c.is('sa_ex_fluid', 'Turbid / purulent') || c.is('sa_ex_gram', 'Organisms seen') || (c.num('sa_ex_wcc') ?? 0) >= 50000;
    const crystals = c.is('sa_ex_crystals', 'Urate (gout)', 'Calcium pyrophosphate (pseudogout)');
    const out: TemplateLine[] = [
      problem('sa', `Hot swollen joint${c.a('sa_joint') ? ` (${c.a('sa_joint')})` : ''}: septic arthritis until proven otherwise${child ? ` · Kocher ${kocher}/4` : ''}${pus ? ' — PURULENT ASPIRATE' : ''}`, { patient: L.name, urgency: 'urgent' }),
      inv('sa_aspirate', `Joint aspiration before antibiotics${c.is('sa_joint', 'Hip') ? ' (ultrasound-guided)' : ''}: Gram stain, culture, cell count, crystals`, 'Confirms infection and the organism', { testId: 'culture', urgency: 'urgent' }),
      inv('sa_bc', 'Blood cultures', 'Bacteraemia; organism when the aspirate is negative', { testId: 'blood_culture', urgency: 'urgent' }),
      FBC('sa_fbc', 'Infection'),
      ESR_CRP('sa_crp', 'Infection; CRP trend guides the switch to oral antibiotics'),
      XRAY('sa_xray', 'X-ray of the joint (baseline, osteomyelitis, fracture)', 'Baseline and differential'),
      ...counselAll('sa', L.counselling),
    ];
    if (child && c.is('sa_joint', 'Hip')) out.push(inv('sa_us', 'Hip ultrasound (effusion)', 'Child with an irritable hip', { testId: 'ultrasound', urgency: 'urgent' }));
    if (prosthesis) {
      out.push(refer('sa_pji', 'Arthroplasty surgeon: periprosthetic joint infection — DAIR (debridement, antibiotics, implant retention) if under about 4 weeks of symptoms with a well-fixed implant, otherwise staged revision', 'Joint replacement in the joint (ICM 2018)', { urgency: 'urgent' }));
    } else if (pus || (child && kocher >= 3)) {
      out.push(proc('sa_washout', child && c.is('sa_joint', 'Hip') ? 'Urgent arthrotomy and washout of the hip (the same day)' : 'Urgent washout of the joint (arthroscopic or open), repeated if not settling', pus ? 'Purulent aspirate / organisms seen' : `Kocher ${kocher}/4`, { urgency: 'urgent', patient: L.options.washout }));
    } else if (child && kocher === 2) {
      out.push(monitor('sa_kocher2', 'Kocher 2/4: aspirate the hip under ultrasound now; washout if purulent; admit and reassess within 12–24 h', { urgency: 'urgent' }));
    }
    if (!prosthesis) {
      // CHECK: empirical choice against the local antibiogram (community MRSA is common in Nigerian series — clindamycin / vancomycin may be needed).
      const pen = c.facts.penicillinAllergy;
      out.push(med('sa_abx', {
        drug: pen ? 'Clindamycin (penicillin allergy) — or as microbiology advises' : child && (c.facts.ageYears ?? 99) < 4 ? 'Cefuroxime / ceftriaxone (covers Kingella and Staphylococcus under 4) — per local guideline' : 'Flucloxacillin',
        dose: child ? 'per BNFc by weight, never above the adult dose' : pen ? '600 mg–900 mg' : '2 g',
        route: 'IV', frequency: pen ? 'every 6–8 hours' : child ? 'per BNFc' : 'every 6 hours',
        duration: child ? 'switch to oral when better and CRP falling (often 2–4 days); about 3 weeks in total' : 'IV about 2 weeks then oral; 4–6 weeks in total (per microbiology)',
        cautions: ['Give after the joint aspirate and blood cultures (unless septic).', 'Sickle cell disease: add Salmonella cover (e.g. ceftriaxone) per guideline.', 'Sexually active young adult: gonococcal cover per guideline.', ...(pen ? ['Penicillin allergy recorded.'] : [])],
      }, { why: 'Septic arthritis (empirical, adjust to culture)', urgency: 'urgent', patient: pen ? undefined : P.medicines.flucloxacillin({ child, duration: 'as your doctor directs', drip: true }) }));
    }
    if (crystals) out.push(monitor('sa_crystals', 'Crystals do not exclude infection: if the aspirate is turbid or the Gram stain positive, treat as septic arthritis as well'));
    out.push(refer('sa_physio', 'Physiotherapy once the infection settles: range of movement', 'Prevent stiffness'));
    out.push(followUp('sa_review', 'Daily while admitted; clinic at 2 and 6 weeks', 'Temperature, joint, CRP trend, culture and antibiotic plan', 1, { patient: 'Daily checks of the joint and blood tests' }));
    return out;
  },
  anticipatedComplications: [
    CX.sepsis,
    comp('sa_persistent', 'Persistent / recurrent joint infection', 'urgent', 'days 2–7', ['Fever and joint swelling not settling after 48 h', 'CRP not falling'], 'Repeat washout; review the culture and antibiotic; look for adjacent osteomyelitis (MRI)'),
    comp('sa_destruction', 'Joint destruction / growth disturbance / avascular necrosis (child hip)', 'routine', 'months', ['Stiff, painful joint', 'Leg-length difference', 'Collapse of the femoral head on X-ray'], 'Follow children to skeletal maturity; reconstruction / arthroplasty later'),
    CX.stiffness,
  ],
  followUp: {
    items: [FU.temperature, fuMeasure('sa_crp', 'CRP', 'mg/L'), FU.rom, FU.pain, fuCheck('sa_culture', 'Culture result reviewed and antibiotic matched', ['Yes', 'Awaited', 'Culture negative'])],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Afebrile, CRP normal, full (or functional) range, antibiotic course completed'],
  },
};

// ── Osteomyelitis (acute and chronic) ──────────────────────────────────────
export const OSTEOMYELITIS: ConditionTemplate = {
  id: 'osteomyelitis', label: 'Osteomyelitis (acute haematogenous and chronic)', group: 'Orthopaedics', prefix: 'om_',
  synonyms: ['osteomyelitis', 'chronic osteomyelitis', 'bone infection', 'sequestrum', 'Brodie abscess', 'sickle cell osteomyelitis'],
  complaintIds: ['chronic_bone_sinus', 'bone_pain'],
  history: {
    id: 'cond_osteomyelitis', title: 'Bone infection details',
    questions: [
      sel('om_type', 'Type', ['Acute (under 2 weeks)', 'Subacute (2–6 weeks)', 'Chronic (over 6 weeks, sinus or sequestrum)']),
      sel('om_cause', 'Route', ['Haematogenous (child / sickle cell)', 'After an open fracture', 'After fixation (implant)', 'Spread from an ulcer / diabetic foot', 'Unknown']),
      sel('om_previous', 'Previous operations for it', ['None', 'Drainage', 'Sequestrectomy', 'Several operations']),
      multi('om_host', 'Host factors', ['Sickle cell disease', 'Diabetes', 'HIV', 'Malnutrition', 'Smoker', 'Steroids / immunosuppression', 'None']),
      sel('om_sinus_years', 'Sinus present for', ['No sinus', 'Under 1 year', '1–10 years', 'Over 10 years'], { redFlags: ['Over 10 years'] }),
    ],
  },
  exam: {
    id: 'cond_osteomyelitis_exam', title: 'Osteomyelitis examination and imaging',
    questions: [
      exSel('om_ex_xray', 'X-ray', ['Not done', 'Normal (early)', 'Periosteal reaction / lysis', 'Sequestrum', 'Sequestrum with an adequate involucrum', 'Sequestrum, involucrum inadequate', 'Pathological fracture'], { redFlags: ['Pathological fracture'] }),
      exSel('om_ex_collection', 'Subperiosteal / soft-tissue collection', ['None', 'Present (ultrasound / clinical)']),
      exSel('om_ex_cierny', 'Cierny–Mader anatomical type', ['1 — medullary', '2 — superficial', '3 — localised (full-thickness, stable)', '4 — diffuse (unstable)']),
      exSel('om_ex_host', 'Cierny–Mader host', ['A — normal', 'B — compromised (local or systemic)', 'C — treatment worse than the disease']),
    ],
  },
  classification: { name: 'Cierny–Mader staging of osteomyelitis', source: 'Cierny G 3rd, Mader JT, Penninck JJ. A clinical staging system for adult osteomyelitis. Clin Orthop Relat Res 2003;(414):7-24.' },
  sources: [
    'Cierny G, Mader JT, Penninck JJ. Clin Orthop Relat Res 2003;(414):7-24.',
    'Peltola H, Pääkkönen M. Acute osteomyelitis in children. N Engl J Med 2014;370:352-360.',
    'Lew DP, Waldvogel FA. Osteomyelitis. Lancet 2004;364:369-379.',
    'Onuminya JE / Nigerian series on chronic osteomyelitis in children (sickle cell disease, Salmonella).',
  ],
  plan: c => {
    const L = P.conditions.osteomyelitis;
    const chronic = c.is('om_type', 'Chronic (over 6 weeks, sinus or sequestrum)') || c.is('om_ex_xray', 'Sequestrum', 'Sequestrum with an adequate involucrum', 'Sequestrum, involucrum inadequate');
    const sickle = c.is('om_host', 'Sickle cell disease') || c.facts.sickleCell;
    const out: TemplateLine[] = [
      problem('om', `${chronic ? 'Chronic' : 'Acute'} osteomyelitis${c.a('om_ex_cierny') ? ` · Cierny–Mader ${String(c.a('om_ex_cierny')).split(' —')[0]}${String(c.a('om_ex_host') ?? '').split(' —')[0]}` : ''}`, { patient: L.name, urgency: chronic ? 'soon' : 'urgent' }),
      XRAY('om_xray', 'X-ray of the whole bone (sequestrum, involucrum, fracture)', 'Stage the infection'),
      FBC('om_fbc', 'Infection, anaemia'),
      ESR_CRP('om_crp', 'Baseline and trend'),
      inv('om_genotype', 'Genotype, glucose, HIV (with consent), albumin', 'Host factors', { testId: 'genotype' }),
      ...counselAll('om', L.counselling),
    ];
    if (!chronic) {
      out.push(inv('om_bc', 'Blood cultures before antibiotics; aspirate any subperiosteal pus for culture', 'Organism', { testId: 'blood_culture', urgency: 'urgent' }));
      if (c.is('om_ex_collection', 'Present (ultrasound / clinical)')) out.push(proc('om_drain', 'Drain the subperiosteal abscess / drill the cortex', 'Collection', { urgency: 'urgent', patient: L.options.drainage }));
      out.push(med('om_abx', {
        drug: sickle ? 'Ceftriaxone (Salmonella and Staphylococcus cover in sickle cell disease) — per local guideline' : 'Flucloxacillin (add Kingella cover under 4 per guideline)',
        dose: c.facts.isChild ? 'per BNFc by weight, never above the adult dose' : sickle ? '2 g' : '2 g',
        route: 'IV', frequency: sickle ? 'once daily' : c.facts.isChild ? 'per BNFc' : 'every 6 hours',
        duration: c.facts.isChild ? 'switch to oral when better and CRP falling; about 3–4 weeks in total' : 'about 6 weeks in total (per microbiology)',
        cautions: ['After blood cultures / aspirate.', ...(c.facts.penicillinAllergy ? ['Penicillin allergy recorded: use an alternative per microbiology.'] : [])],
      }, { why: 'Acute osteomyelitis (empirical, adjust to culture)', urgency: 'urgent', withheld: c.facts.penicillinAllergy && !sickle ? 'Penicillin allergy recorded: choose an alternative' : undefined }));
    } else {
      out.push(inv('om_ct', 'CT (sequestrum and involucrum); MRI where available', 'Surgical planning', { testId: 'ct' }));
      out.push(proc('om_host', 'Optimise the host first: nutrition, Hb, glucose, sickle cell care, stop smoking', 'Cierny–Mader host B', { patient: L.options.prepare }));
      if (c.is('om_ex_xray', 'Sequestrum, involucrum inadequate')) out.push(monitor('om_wait', 'Involucrum not yet strong enough: suppress, drain acute collections, splint, and wait (sequestrectomy now risks fracture or loss of the bone segment)'));
      else out.push(proc('om_sequestrectomy', 'Sequestrectomy and saucerisation; deep bone samples (5) for culture and histology; dead-space management (antibiotic beads / cement); stabilise if needed; soft-tissue cover', 'Chronic osteomyelitis with a sequestrum', { urgency: 'soon', patient: L.options.surgery }));
      out.push(monitor('om_culture', 'Culture-directed antibiotics for about 6 weeks after debridement (no antibiotics based on sinus swabs)'));
      if (c.is('om_sinus_years', 'Over 10 years')) out.push(inv('om_biopsy', 'Biopsy the sinus edge (Marjolin squamous cell carcinoma in a long-standing sinus)', 'Sinus over 10 years', { testId: 'biopsy' }));
    }
    if (c.is('om_ex_xray', 'Pathological fracture')) out.push(proc('om_fracture', 'Pathological fracture through infected bone: stabilise (external fixator / cast), staged reconstruction (bone transport / graft) after infection control', 'Pathological fracture', { urgency: 'soon' }));
    out.push(followUp('om_review', chronic ? 'At 2 weeks after surgery, then monthly' : 'Every 2–3 days while admitted', 'Wound, CRP trend, culture, antibiotic plan', chronic ? 14 : 2, { patient: 'Checks of the wound and blood tests' }));
    return out;
  },
  anticipatedComplications: [
    CX.sepsis,
    comp('om_recurrence', 'Recurrence of infection', 'urgent', 'months–years', ['Sinus reopens, pain, swelling', 'Rising CRP'], 'Re-image; further debridement'),
    comp('om_path_fracture', 'Pathological fracture', 'urgent', 'during treatment', ['New pain and deformity', 'Abnormal movement'], 'Splint; stabilise'),
    comp('om_growth', 'Growth disturbance / limb-length difference (child)', 'routine', 'months–years', ['Shortening or angulation'], 'Follow to skeletal maturity'),
    CX.marjolin,
  ],
  followUp: {
    items: [FU.temperature, fuMeasure('om_crp', 'CRP', 'mg/L'), fuCheck('om_sinus', 'Sinus', ['Healed', 'Still discharging', 'Reopened']), fuCheck('om_xray_fu', 'X-ray', ['Improving', 'Unchanged', 'New sequestrum / fracture']), FU.pain],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Healed for at least 12 months with normal CRP and no sinus (infection is "arrested", not cured)'],
  },
};

// ── Clubfoot (Ponseti) ─────────────────────────────────────────────────────
export const CLUBFOOT: ConditionTemplate = {
  id: 'clubfoot', label: 'Clubfoot (CTEV) — Ponseti method', group: 'Paediatric orthopaedics', prefix: 'ctev_',
  synonyms: ['clubfoot', 'club foot', 'CTEV', 'talipes equinovarus', 'Ponseti'],
  complaintIds: ['clubfoot'],
  history: {
    id: 'cond_clubfoot', title: 'Clubfoot details',
    questions: [
      sel('ctev_side', 'Side', ['Right', 'Left', 'Both']),
      sel('ctev_previous', 'Previous treatment', ['None', 'Ponseti casting — completed', 'Ponseti casting — not completed', 'Surgery', 'Massage / traditional treatment']),
      sel('ctev_brace', 'Foot abduction brace', ['Not yet started', 'Worn 23 h a day', 'Worn at night and naps', 'Worn less than advised', 'Stopped / lost'], { redFlags: ['Worn less than advised', 'Stopped / lost'] }),
      numQ('ctev_casts', 'Number of casts so far', ''),
      sel('ctev_tenotomy', 'Achilles tenotomy', ['Not yet', 'Done', 'Not needed']),
    ],
  },
  exam: {
    id: 'cond_clubfoot_exam', title: 'Clubfoot examination (Pirani)',
    questions: [
      numQ('ctev_ex_pirani_hind', 'Pirani hindfoot score (0–3)', ''),
      numQ('ctev_ex_pirani_mid', 'Pirani midfoot score (0–3)', ''),
      numQ('ctev_ex_dorsiflexion', 'Ankle dorsiflexion (knee straight)', '°'),
      numQ('ctev_ex_abduction', 'Foot abduction (thigh–foot)', '°'),
      exSel('ctev_ex_type', 'Type', ['Idiopathic', 'Postural (fully correctable)', 'Syndromic / neuromuscular (spina bifida, arthrogryposis)', 'Recurrent after treatment', 'Walking-age (late presentation)']),
    ],
  },
  classification: { name: 'Pirani score (0–6)', source: 'Pirani S et al. J Pediatr Orthop 2008;28:510-514. Ponseti IV. Congenital Clubfoot: Fundamentals of Treatment. Oxford University Press, 1996.' },
  sources: [
    'Ponseti IV. Congenital Clubfoot: Fundamentals of Treatment (1996); Global Clubfoot Initiative / Africa Clubfoot Training (2017).',
    'Pirani S et al. J Pediatr Orthop 2008;28:510-514.',
    'Morcuende JA et al. Radical reduction in the rate of extensive corrective surgery for clubfoot using the Ponseti method. Pediatrics 2004;113:376-380.',
  ],
  plan: c => {
    const L = P.conditions.clubfoot;
    const hind = c.num('ctev_ex_pirani_hind'), mid = c.num('ctev_ex_pirani_mid'), df = c.num('ctev_ex_dorsiflexion'), abd = c.num('ctev_ex_abduction');
    const postural = c.is('ctev_ex_type', 'Postural (fully correctable)');
    const syndromic = c.is('ctev_ex_type', 'Syndromic / neuromuscular (spina bifida, arthrogryposis)');
    const tenotomyDue = c.is('ctev_tenotomy', 'Not yet') && ((abd != null && abd >= 60 && df != null && df < 15) || (mid != null && mid <= 1 && hind != null && hind >= 1));
    const out: TemplateLine[] = [
      problem('ctev', `Clubfoot${c.a('ctev_side') ? ` (${c.a('ctev_side')})` : ''}${hind != null && mid != null ? ` · Pirani ${hind + mid}/6` : ''}${syndromic ? ' · syndromic' : ''}`, { patient: L.name }),
      ...counselAll('ctev', L.counselling),
    ];
    if (postural) out.push(proc('ctev_stretch', 'Postural foot: stretching exercises by the parents; review in 6 weeks', 'Fully correctable deformity', { patient: L.options.stretching }));
    else {
      out.push(proc('ctev_casts', 'Ponseti casting: gentle manipulation and a long-leg plaster every week (usually 5–7 casts); correct cavus, adductus and varus together, never pronate', 'Ponseti method', { patient: L.options.casting }));
      if (tenotomyDue) out.push(proc('ctev_tenotomy', 'Percutaneous Achilles tenotomy under local anaesthetic, then a cast for 3 weeks in 60–70° abduction and 15° dorsiflexion', 'Midfoot corrected, equinus remains (dorsiflexion under 15°)', { urgency: 'soon', patient: L.options.tenotomy }));
      out.push(proc('ctev_brace', 'Foot abduction brace (boots and bar, 70° abduction on the clubfoot side, 40° on a normal side) 23 hours a day for 3 months, then nights and naps until about 4 years', 'Prevent recurrence', { patient: L.options.brace }));
    }
    if (syndromic) out.push(refer('ctev_syndromic', 'Paediatric orthopaedics / neurology: syndromic or neuromuscular clubfoot (more casts, higher recurrence, often surgery)', 'Not idiopathic'));
    if (c.is('ctev_ex_type', 'Walking-age (late presentation)')) out.push(proc('ctev_late', 'Walking-age child: Ponseti casting still works in many (more casts); resistant feet — posteromedial release, osteotomies or gradual correction with a frame', 'Late presentation'));
    if (c.is('ctev_brace', 'Worn less than advised', 'Stopped / lost') || c.is('ctev_ex_type', 'Recurrent after treatment')) out.push(proc('ctev_recur', 'Recurrence: repeat casting (± repeat tenotomy); tibialis anterior tendon transfer after age 3 for dynamic supination; restart the brace', 'Brace not worn / recurrence', { urgency: 'soon' }));
    out.push(monitor('ctev_screen', 'Examine the hips (DDH) and spine (spina bifida) at the first visit'));
    out.push(followUp('ctev_weekly', 'Every week', 'Cast change and Pirani score', 7, { patient: 'A new plaster every week' }));
    return out;
  },
  anticipatedComplications: [
    CAST_SORE,
    comp('ctev_rocker', 'Rocker-bottom foot (forced dorsiflexion before tenotomy)', 'routine', 'during casting', ['Convex sole, midfoot breaks'], 'Stop dorsiflexing through the midfoot; recast; tenotomy for equinus'),
    comp('ctev_recurrence', 'Recurrence', 'urgent', 'up to age 4–5 (mostly brace non-adherence)', ['Foot turning in again, tight heel cord', 'Brace not worn'], 'Recast; repeat tenotomy; tibialis anterior transfer after 3; brace'),
    comp('ctev_slip', 'Cast slipping / toes swollen', 'urgent', 'any cast', ['Toes disappearing into the cast', 'Toes blue or swollen'], 'Remove and reapply the cast'),
  ],
  followUp: {
    items: [fuScore('ctev_pirani', 'Pirani score (0–6)', '/6'), fuMeasure('ctev_df', 'Ankle dorsiflexion', '°'), fuCheck('ctev_brace_use', 'Brace worn as advised', ['Yes', 'Partly', 'No']), fuCheck('ctev_skin', 'Skin under the cast / brace', ['Intact', 'Sore', 'Broken'])],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Plantigrade, flexible foot at about age 4–5 with the brace completed (review into school age for late recurrence)'],
  },
};

// ── Developmental dysplasia of the hip ─────────────────────────────────────
export const DDH: ConditionTemplate = {
  id: 'ddh', label: 'Developmental dysplasia of the hip (DDH)', group: 'Paediatric orthopaedics', prefix: 'ddh_',
  synonyms: ['DDH', 'hip dysplasia', 'congenital dislocation of the hip', 'CDH', 'clicky hip', 'Pavlik harness'],
  complaintIds: ['infant_hip'],
  history: {
    id: 'cond_ddh', title: 'DDH details',
    questions: [
      sel('ddh_side', 'Side', ['Right', 'Left', 'Both']),
      sel('ddh_swaddling', 'Swaddled with the legs straight and together', YNU),
      sel('ddh_previous', 'Previous treatment', ['None', 'Pavlik harness', 'Closed reduction and spica', 'Open reduction', 'Traditional treatment']),
    ],
  },
  exam: {
    id: 'cond_ddh_exam', title: 'DDH imaging',
    questions: [
      exSel('ddh_ex_graf', 'Hip ultrasound (Graf)', ['Not done', 'Type I (normal)', 'Type IIa (immature, under 3 months)', 'Type IIb–IID (dysplastic)', 'Type III–IV (dislocated)'], { redFlags: ['Type III–IV (dislocated)'] }),
      exSel('ddh_ex_xray', 'Pelvic X-ray (over 4–6 months)', ['Not done', 'Normal', 'Dysplastic acetabulum', 'Subluxed', 'Dislocated', 'False acetabulum (late)']),
    ],
  },
  classification: { name: 'Graf ultrasound classification', source: 'Graf R. The diagnosis of congenital hip-joint dislocation by the ultrasonic Combound treatment. Arch Orthop Trauma Surg 1980;97:117-133.' },
  sources: [
    'Graf R. Arch Orthop Trauma Surg 1980;97:117-133.',
    'BSCOS / BOA consensus on DDH (2019); Newborn and infant physical examination (NIPE) screening standards.',
    'Mubarak S et al. Pitfalls in the use of the Pavlik harness. J Bone Joint Surg Am 1981;63:1239-1248.',
  ],
  plan: c => {
    const L = P.conditions.ddh;
    const months = c.facts.ageMonths ?? (c.facts.ageYears != null ? c.facts.ageYears * 12 : null);
    const unstable = c.is('hip_infant', 'Ortolani positive (reduces a dislocated hip)', 'Barlow positive (dislocatable)') || c.is('ddh_ex_graf', 'Type IIb–IID (dysplastic)', 'Type III–IV (dislocated)');
    const out: TemplateLine[] = [
      problem('ddh', `DDH${c.a('ddh_side') ? ` (${c.a('ddh_side')})` : ''}${c.a('ddh_ex_graf') && !c.is('ddh_ex_graf', 'Not done') ? ` · Graf ${String(c.a('ddh_ex_graf')).replace('Type ', '').split(' (')[0]}` : ''}`, { patient: L.name }),
      ...counselAll('ddh', L.counselling),
    ];
    if (months == null || months < 6) {
      out.push(inv('ddh_us', 'Hip ultrasound (Graf)', 'Under 6 months: ultrasound, not X-ray', { testId: 'ultrasound', urgency: unstable ? 'urgent' : 'soon' }));
      if (unstable) out.push(proc('ddh_pavlik', 'Pavlik harness worn full time; ultrasound every 2–4 weeks; stop if the hip is not reduced by 3–4 weeks (avoid Pavlik disease); check the femoral nerve (knee extension)', 'Unstable / dysplastic hip under 6 months', { urgency: 'soon', patient: L.options.harness }));
    } else {
      out.push(XRAY('ddh_xray', 'AP pelvis X-ray', 'Over 4–6 months the femoral head ossifies'));
      out.push(proc('ddh_reduction', months < 18 ? 'Closed (or open) reduction under anaesthesia with arthrogram, adductor tenotomy and hip spica for about 12 weeks' : 'Open reduction ± femoral shortening / pelvic osteotomy (late presentation)', 'DDH beyond the harness age', { urgency: 'soon', patient: L.options.surgery }));
    }
    out.push(refer('ddh_paeds_ortho', 'Paediatric orthopaedics', 'DDH treatment and follow-up to skeletal maturity'));
    out.push(followUp('ddh_review', 'In 2–4 weeks', 'Harness / cast check and imaging', 21, { patient: 'A check of the hips and the harness or cast' }));
    return out;
  },
  anticipatedComplications: [
    comp('ddh_avn', 'Avascular necrosis of the femoral head', 'routine', 'months after reduction', ['Irregular or absent growth of the femoral head on X-ray'], 'Follow to maturity; avoid forced abduction'),
    comp('ddh_femoral_nerve', 'Femoral nerve palsy in the harness', 'urgent', 'first weeks', ['Baby not kicking / straightening the knee'], 'Loosen the harness (reduce flexion); review'),
    comp('ddh_redislocation', 'Redislocation', 'urgent', 'during treatment', ['Hip clunks out again; uneven leg creases'], 'Re-image; closed / open reduction'),
    CAST_SORE,
  ],
  followUp: {
    items: [fuCheck('ddh_reduced', 'Hip reduced on ultrasound / X-ray', ['Reduced', 'Not reduced', 'Not imaged']), fuCheck('ddh_harness_fit', 'Harness / spica fit', ['Correct', 'Needs adjustment']), fuCheck('ddh_knee_kick', 'Baby straightens the knees (femoral nerve)', ['Yes', 'No'])],
    reviewIntervalDays: 21,
    dischargeCriteria: ['Normal hip on imaging, followed to walking age and beyond (dysplasia can recur until maturity)'],
  },
};

// ── Joint replacement problem ──────────────────────────────────────────────
export const ARTHROPLASTY_PROBLEM: ConditionTemplate = {
  id: 'arthroplasty_problem', label: 'Joint replacement problem (pain, infection, loosening, dislocation)', group: 'Orthopaedics', prefix: 'arth_',
  synonyms: ['painful hip replacement', 'painful knee replacement', 'infected joint replacement', 'loose prosthesis', 'dislocated hip replacement', 'periprosthetic infection'],
  complaintIds: ['arthroplasty_problem'],
  suggestFor: ['previous_surgery_complication'],
  history: {
    id: 'cond_arthroplasty', title: 'Joint replacement details',
    questions: [
      sel('arth_joint', 'Joint', ['Hip', 'Knee', 'Shoulder', 'Elbow']),
      sel('arth_type', 'Implant', ['Total joint replacement', 'Hemiarthroplasty', 'Revision', 'Unknown']),
      numQ('arth_years', 'Years since the operation', 'years'),
      sel('arth_where', 'Operated', ['Here', 'Elsewhere in Nigeria', 'Abroad', 'Unknown']),
      multi('arth_symptoms', 'Symptoms', ['Pain at rest / at night', 'Pain on starting to walk (start-up pain)', 'Wound discharge / sinus', 'Fever', 'Swelling', 'Instability / dislocation', 'Squeaking / clicking', 'Leg-length change', 'After a fall'],
        { redFlags: ['Wound discharge / sinus', 'Fever'] }),
    ],
  },
  exam: {
    id: 'cond_arthroplasty_exam', title: 'Joint replacement examination',
    questions: [
      exSel('arth_ex_wound', 'Wound', ['Healed', 'Red / warm', 'Discharging', 'Sinus communicating with the joint'], { redFlags: ['Discharging', 'Sinus communicating with the joint'] }),
      exSel('arth_ex_xray', 'X-ray', ['Not done', 'Well fixed', 'Lucent lines / subsidence (loosening)', 'Osteolysis', 'Periprosthetic fracture', 'Dislocated']),
    ],
  },
  classification: { name: 'ICM 2018 definition of periprosthetic joint infection; Vancouver (periprosthetic fracture)', source: 'Parvizi J et al. The 2018 definition of periprosthetic hip and knee infection. J Arthroplasty 2018;33:1309-1314. Duncan CP, Masri BA. Instr Course Lect 1995;44:293-304.' },
  sources: [
    'Parvizi J et al. J Arthroplasty 2018;33:1309-1314 (ICM 2018).',
    'BOA / BHS / BASK. Revision arthroplasty networks and PJI guidance.',
    'Duncan CP, Masri BA. Instr Course Lect 1995;44:293-304 (Vancouver classification).',
  ],
  hardRules: () => ['Do not start antibiotics for a painful or discharging joint replacement before joint aspiration / deep samples, unless the patient is septic.'],
  plan: c => {
    const L = P.conditions.arthroplasty_problem;
    const sinus = c.is('arth_ex_wound', 'Sinus communicating with the joint');
    const infected = sinus || c.is('arth_ex_wound', 'Discharging', 'Red / warm') || c.is('arth_symptoms', 'Wound discharge / sinus', 'Fever');
    const years = c.num('arth_years');
    const out: TemplateLine[] = [
      problem('arth', `Joint replacement problem${c.a('arth_joint') ? ` (${c.a('arth_joint')})` : ''}${sinus ? ' — SINUS: periprosthetic infection (ICM major criterion)' : infected ? ' — possible infection' : ''}`, { patient: L.name, urgency: infected ? 'urgent' : 'soon' }),
      XRAY('arth_xray', 'X-ray of the whole implant (compare with old films): loosening, osteolysis, fracture, dislocation', 'Mechanical cause'),
      ESR_CRP('arth_crp', 'Screen for infection in every painful joint replacement (ICM 2018)'),
      FBC('arth_fbc', 'Infection'),
      inv('arth_aspirate', 'Joint aspiration (aseptic, off antibiotics for 2 weeks if possible): cell count, differential, culture (and alpha-defensin where available)', 'Infection versus aseptic loosening', { testId: 'culture', urgency: infected ? 'urgent' : 'soon' }),
      refer('arth_surgeon', 'Arthroplasty / revision surgeon', 'Revision decision', { urgency: infected ? 'urgent' : 'soon' }),
      ...counselAll('arth', L.counselling),
    ];
    if (infected) out.push(proc('arth_pji', (years != null && years * 52 < 4) || c.is('arth_symptoms', 'Fever') ? 'Acute periprosthetic infection (under about 4 weeks of symptoms, implant well fixed): DAIR — debridement, antibiotics, exchange of modular parts, implant retention' : 'Chronic periprosthetic infection: staged revision (FRI / PJI two-stage pathway) — removal, spacer, antibiotics, reimplantation', 'Periprosthetic joint infection', { urgency: 'urgent', patient: L.options.infection }));
    if (c.is('arth_ex_xray', 'Dislocated') || c.is('arth_symptoms', 'Instability / dislocation')) out.push(proc('arth_reduce', 'Closed reduction under sedation / anaesthesia; hip precautions or brace; recurrent — revision (component position, abductors, dual mobility)', 'Dislocated replacement', { urgency: 'urgent' }));
    if (c.is('arth_ex_xray', 'Periprosthetic fracture')) out.push(proc('arth_ppf', 'Periprosthetic fracture: Vancouver class — stable stem ORIF, loose stem revision', 'Periprosthetic fracture', { urgency: 'urgent' }));
    if (c.is('arth_ex_xray', 'Lucent lines / subsidence (loosening)', 'Osteolysis') && !infected) out.push(proc('arth_revision', 'Aseptic loosening / osteolysis (infection excluded): single-stage revision', 'Mechanical failure', { patient: L.options.revision }));
    out.push(followUp('arth_review', infected ? 'In 48 hours' : 'In 2 weeks', 'Results of aspiration and inflammatory markers; plan', infected ? 2 : 14, { patient: 'A review of your tests and the plan for the joint' }));
    return out;
  },
  anticipatedComplications: [PJI, CX.vte, comp('arth_instability', 'Recurrent dislocation', 'urgent', 'any time', ['Joint gives way or comes out again'], 'Revision for instability'), comp('arth_ppf', 'Periprosthetic fracture', 'urgent', 'after a fall', ['Sudden pain, cannot bear weight'], 'X-ray; Vancouver-guided fixation or revision')],
  followUp: {
    items: [fuMeasure('arth_crp', 'CRP', 'mg/L'), FU.pain, fuCheck('arth_wound', 'Wound / sinus', ['Healed', 'Discharging', 'Sinus']), fuCheck('arth_walking', 'Walking', ['Unlimited', 'Limited', 'Housebound'])],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Infection excluded or eradicated; stable, functioning joint'],
  },
};

// ── Knee ligament / meniscal injury ────────────────────────────────────────
export const KNEE_SPORTS: ConditionTemplate = {
  id: 'knee_sports_injury', label: 'Knee ligament / meniscal injury (ACL, meniscus, collateral)', group: 'Orthopaedics', prefix: 'ks_',
  synonyms: ['ACL tear', 'anterior cruciate ligament', 'meniscal tear', 'torn meniscus', 'MCL injury', 'knee ligament injury', 'locked knee'],
  complaintIds: ['knee_injury'],
  suggestFor: ['knee_pain'],
  history: {
    id: 'cond_knee_sports', title: 'Knee injury details',
    questions: [
      sel('ks_time', 'Time since injury', ['Under 2 weeks', '2–6 weeks', '6 weeks to 6 months', 'Over 6 months']),
      sel('ks_goal', 'Goal', ['Return to pivoting / contact sport', 'Running / non-pivoting sport', 'Daily activities / work']),
    ],
  },
  exam: {
    id: 'cond_knee_sports_exam', title: 'Knee injury summary',
    questions: [
      exMulti('ks_ex_structures', 'Structures injured (clinical / MRI)', ['ACL', 'PCL', 'MCL', 'LCL / posterolateral corner', 'Medial meniscus', 'Lateral meniscus', 'Patellar dislocation / MPFL', 'Osteochondral fragment', 'Two or more ligaments (multiligament)']),
      exSel('ks_ex_locked', 'Locked (cannot fully straighten)', ['No', 'Yes'], { redFlags: ['Yes'] }),
    ],
  },
  classification: { name: 'Clinical ligament grading (I–III)', source: 'BASK / BOA knee ligament injury guidance; Frobell RB et al. (KANON) N Engl J Med 2010;363:331-342.' },
  sources: [
    'Frobell RB et al. A randomized trial of treatment for acute anterior cruciate ligament tears. N Engl J Med 2010;363:331-342.',
    'BASK. Meniscal surgery guidelines (2018); Siemieniuk RAC et al. Arthroscopic surgery for degenerative knee arthritis and meniscal tears: BMJ Rapid Recommendation 2017;357:j1982.',
    'BOA / BOAST: Knee dislocation and multiligament injury — vascular assessment.',
  ],
  plan: c => {
    const L = P.conditions.knee_sports_injury;
    const s = list(c.a('ks_ex_structures'));
    const locked = c.is('ks_ex_locked', 'Yes') || c.is('jt_locking', 'True locking (cannot fully straighten)') || c.is('kn_rom', 'Lacks full extension (block — locked)');
    const multi = s.includes('Two or more ligaments (multiligament)') || c.is('kn_collateral', 'Opens in full extension (multiligament / cruciate)');
    const out: TemplateLine[] = [
      problem('ks', `Knee injury${s.length ? `: ${s.join(', ')}` : ''}${locked ? ' — LOCKED KNEE' : ''}${multi ? ' — MULTILIGAMENT (vascular check)' : ''}`, { patient: L.name, urgency: locked || multi ? 'urgent' : 'soon' }),
      XRAY('ks_xray', 'X-ray AP and lateral (Segond fracture, tibial spine avulsion, osteochondral fragment)', 'Bony injury'),
      MRI('ks_mri', 'MRI knee', 'Ligament and meniscal injury', locked ? 'urgent' : 'soon'),
      refer('ks_physio', 'Physiotherapy: swelling control, quadriceps activation and full extension early', 'Rehabilitation before any reconstruction', { patient: L.options.physio }),
      ...counselAll('ks', L.counselling),
    ];
    if (multi) out.push(inv('ks_abpi', 'Ankle–brachial pressure index and serial pulses for 24–48 h (a multiligament knee may be a reduced dislocation); CT angiography if ABPI under 0.9', 'Popliteal artery injury', { testId: 'abpi', urgency: 'urgent' }));
    if (locked) out.push(proc('ks_arthroscopy', 'Locked knee: urgent arthroscopy — repair a bucket-handle meniscal tear where possible', 'Mechanical block', { urgency: 'urgent', patient: L.options.arthroscopy }));
    if (s.includes('ACL')) out.push(proc('ks_acl', c.is('ks_goal', 'Return to pivoting / contact sport') ? 'ACL reconstruction after prehabilitation (full extension, quiet knee) — pivoting sport' : 'Structured rehabilitation; reconstruction if instability persists (KANON: optional delayed reconstruction)', 'ACL tear', { patient: L.options.acl }));
    if (s.includes('MCL')) out.push(proc('ks_mcl', 'MCL: hinged knee brace and early movement for 6 weeks (heals without surgery)', 'Isolated MCL injury'));
    if (s.includes('LCL / posterolateral corner')) out.push(refer('ks_plc', 'Knee surgeon within 2–3 weeks: posterolateral corner injuries need early repair / reconstruction; check the common peroneal nerve', 'LCL / posterolateral corner', { urgency: 'soon' }));
    if ((c.facts.ageYears ?? 0) >= 45 && (s.includes('Medial meniscus') || s.includes('Lateral meniscus')) && !locked) out.push(monitor('ks_degenerative', 'Degenerative meniscal tear in an older knee: physiotherapy and weight management; no arthroscopic meniscectomy without true locking (BMJ 2017)'));
    out.push(followUp('ks_review', 'In 4–6 weeks', 'Swelling, range, stability, MRI result', 35, { patient: 'A check of the knee and the scan result' }));
    return out;
  },
  anticipatedComplications: [
    CX.stiffness,
    comp('ks_arthrofibrosis', 'Loss of extension / arthrofibrosis', 'routine', 'weeks 2–12', ['Cannot fully straighten the knee'], 'Intensive physiotherapy; arthroscopic release if it plateaus'),
    CX.vte,
    comp('ks_reinjury', 'Re-injury / graft rupture', 'routine', 'months', ['New giving way or swelling'], 'Re-examine; MRI'),
  ],
  followUp: {
    items: [FU.rom, fuCheck('ks_effusion', 'Effusion', ['None', 'Small', 'Large']), fuCheck('ks_stability', 'Giving way', ['None', 'Occasional', 'Frequent']), FU.returnToFunction],
    reviewIntervalDays: 35,
    dischargeCriteria: ['Stable, full-range knee; back to the agreed activity level'],
  },
};

// ── Suspected bone tumour ──────────────────────────────────────────────────
export const BONE_TUMOUR: ConditionTemplate = {
  id: 'bone_tumour', label: 'Suspected bone tumour (refer before biopsy)', group: 'Orthopaedics', prefix: 'bt_',
  synonyms: ['bone tumour', 'osteosarcoma', 'Ewing sarcoma', 'bone cancer', 'bone metastasis', 'osteochondroma', 'giant cell tumour of bone'],
  complaintIds: ['bone_swelling'],
  suggestFor: ['bone_pain'],
  history: {
    id: 'cond_bone_tumour', title: 'Bone swelling details',
    questions: [
      sel('bt_duration', 'Duration', ['Under 1 month', '1–3 months', '3–12 months', 'Over 1 year']),
      sel('bt_previous', 'Previous procedure on it', ['None', 'Biopsy elsewhere', 'Excised / curetted elsewhere', 'Incisions / scarification / herbal treatment'], { redFlags: ['Biopsy elsewhere', 'Excised / curetted elsewhere', 'Incisions / scarification / herbal treatment'] }),
    ],
  },
  exam: {
    id: 'cond_bone_tumour_exam', title: 'Bone swelling examination and X-ray',
    questions: [
      numQ('bt_ex_size', 'Size (largest dimension)', 'cm'),
      exSel('bt_ex_xray', 'X-ray appearance', ['Not done', 'Aggressive (periosteal reaction, cortical destruction, soft-tissue mass, permeative)', 'Benign-looking (well-defined, sclerotic rim, no periosteal reaction)', 'Osteochondroma (continuous with the host bone)', 'Pathological fracture'],
        { redFlags: ['Aggressive (periosteal reaction, cortical destruction, soft-tissue mass, permeative)', 'Pathological fracture'] }),
    ],
  },
  classification: { name: 'Enneking surgical staging; Mirels score (impending fracture)', source: 'Enneking WF et al. Clin Orthop 1980;(153):106-120. Mirels H. Clin Orthop 1989;(249):256-264.' },
  sources: [
    'NICE NG12. Suspected cancer: recognition and referral (2015, updated 2023): urgent direct-access X-ray within 48 h for unexplained bone swelling or pain in children and young people.',
    'British Sarcoma Group. UK guidelines for the management of bone sarcomas (Gerrand C et al. Clin Sarcoma Res 2016;6:7).',
    'Mankin HJ et al. The hazards of the biopsy, revisited. J Bone Joint Surg Am 1996;78:656-663.',
  ],
  hardRules: () => ['Suspected primary bone tumour: no biopsy, curettage or fixation outside the treating sarcoma centre — a badly placed biopsy can cost the limb.'],
  plan: c => {
    const L = P.conditions.bone_tumour;
    const aggressive = c.is('bt_ex_xray', 'Aggressive (periosteal reaction, cortical destruction, soft-tissue mass, permeative)', 'Pathological fracture');
    const benign = c.is('bt_ex_xray', 'Benign-looking (well-defined, sclerotic rim, no periosteal reaction)', 'Osteochondroma (continuous with the host bone)');
    const out: TemplateLine[] = [
      problem('bt', `Bone swelling${aggressive ? ' — AGGRESSIVE on X-ray: suspected malignancy' : benign ? ' — benign-looking on X-ray' : ''}`, { patient: L.name, urgency: aggressive ? 'urgent' : 'soon' }),
      XRAY('bt_xray', 'X-ray of the whole bone, two views (within 48 h in a child / young person — NICE NG12)', 'First test for any bone swelling', aggressive ? 'urgent' : 'soon'),
      ...counselAll('bt', L.counselling),
    ];
    if (!benign) {
      out.push(MRI('bt_mri', 'MRI of the whole bone (skip lesions); CT chest for staging', 'Local extent and staging', aggressive ? 'urgent' : 'soon'));
      out.push(inv('bt_bloods', 'FBC, ESR, calcium, ALP, LDH; myeloma screen and PSA over 40', 'Tumour markers / metastasis / myeloma', { testId: 'fbc' }));
      out.push(refer('bt_sarcoma', 'Bone sarcoma centre / orthopaedic oncology MDT: biopsy only there, along the line of the definitive incision', 'Suspected primary bone tumour', { urgency: aggressive ? 'urgent' : 'soon', patient: L.options.referral }));
    } else {
      out.push(proc('bt_observe', 'Benign-looking lesion: observe with repeat X-ray; excise an osteochondroma if symptomatic; refer if it grows or hurts after skeletal maturity', 'Benign radiology', { patient: L.options.observe }));
    }
    if (c.is('bt_ex_xray', 'Pathological fracture')) out.push(proc('bt_fracture', 'Pathological fracture: splint only — no internal fixation until the diagnosis is known', 'Possible tumour fracture', { urgency: 'urgent' }));
    out.push(followUp('bt_review', aggressive ? 'Within 1 week' : 'In 3 months', aggressive ? 'Imaging results and sarcoma referral' : 'Repeat X-ray', aggressive ? 7 : 90, { patient: 'A review of the scans and the next step' }));
    return out;
  },
  anticipatedComplications: [
    comp('bt_path_fx', 'Pathological fracture', 'urgent', 'any time', ['Sudden pain and deformity after a minor injury'], 'Splint; sarcoma centre before any fixation'),
    comp('bt_delay', 'Delay to diagnosis / metastasis', 'urgent', 'weeks', ['Growing swelling, night pain, weight loss'], 'Expedite imaging and referral'),
    comp('bt_hypercalcaemia', 'Hypercalcaemia (metastasis / myeloma)', 'urgent', 'any time', ['Thirst, confusion, constipation'], 'Calcium; IV fluids and bisphosphonate per guideline'),
  ],
  followUp: {
    items: [fuMeasure('bt_size', 'Size of the swelling', 'cm'), FU.pain, fuCheck('bt_referral', 'Sarcoma referral', ['Seen', 'Awaited', 'Not needed'])],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Benign diagnosis confirmed and stable, or care transferred to the sarcoma centre'],
  },
};

// ── Complications after traditional bone-setter treatment ──────────────────
export const BONESETTER: ConditionTemplate = {
  id: 'bonesetter_complication', label: 'Complications after traditional bone-setter treatment', group: 'Trauma', prefix: 'tbs_',
  synonyms: ['bone setter complication', 'traditional bone setter', 'TBS gangrene', 'native splint gangrene', 'old untreated fracture'],
  complaintIds: ['bonesetter_complication', 'neglected_injury'],
  history: {
    id: 'cond_bonesetter', title: 'Bone-setter treatment details',
    questions: [
      numQ('tbs_weeks', 'Weeks since the original injury', 'weeks'),
      sel('tbs_original', 'Original injury', ['Closed fracture', 'Open fracture', 'Dislocation', 'Soft-tissue injury only', 'Unknown']),
      multi('tbs_now', 'Problem now', ['Gangrene / dead limb', 'Wound / ulcer', 'Infection / discharge', 'Deformity', 'Stiff joint', 'Fracture not united', 'Joint still dislocated', 'Clawed hand / fixed wrist (Volkmann)'],
        { redFlags: ['Gangrene / dead limb', 'Infection / discharge'] }),
      multi('tbs_reason', 'Why the bone-setter was chosen (for counselling)', ['Cost', 'Family / belief', 'Fear of amputation or surgery', 'Distance to hospital', 'Previous experience', 'Other']),
    ],
  },
  exam: {
    id: 'cond_bonesetter_exam', title: 'Bone-setter complication examination',
    questions: [
      exSel('tbs_ex_viability', 'Limb', ['Viable', 'Threatened', 'Non-viable (gangrene)'], { redFlags: ['Threatened', 'Non-viable (gangrene)'] }),
      exSel('tbs_ex_gangrene', 'Gangrene', ['None', 'Dry, demarcated', 'Wet / spreading (infected)'], { redFlags: ['Wet / spreading (infected)'] }),
      exSel('tbs_ex_level', 'Level of viable tissue', ['Not applicable', 'Digits', 'Foot / hand', 'Below knee / below elbow', 'Above knee / above elbow']),
      exSel('tbs_ex_bone', 'Bone / joint', ['United in good position', 'Malunited', 'Not united', 'Joint still dislocated', 'Infected']),
    ],
  },
  classification: { name: 'No formal classification; amputation level by viable tissue', source: 'Onuminya JE. The role of the traditional bonesetter in primary fracture care in Nigeria. S Afr Med J 2004;94:652-658. Dada AA et al. Complications of treatment of musculoskeletal injuries by bone setters. West Afr J Med 2009;28:43-47.' },
  sources: [
    'Onuminya JE. S Afr Med J 2004;94:652-658.',
    'Dada AA, Yinusa W, Giwa SO. West Afr J Med 2009;28:43-47.',
    'Thanni LO. Factors influencing patronage of traditional bone setters. West Afr J Med 2000;19:220-224.',
    'BOA. BOAST 10: compartment syndrome; Tsuge K. Treatment of established Volkmann\'s contracture. J Bone Joint Surg Am 1975;57:925-929.',
  ],
  hardRules: c => (c.is('ot_bonesetter', 'Splint still on now') ? ['Remove the traditional splint and bandage now and inspect the whole limb.'] : []),
  plan: c => {
    const L = P.conditions.bonesetter_complication;
    const now = list(c.a('tbs_now'));
    const dead = c.is('tbs_ex_viability', 'Non-viable (gangrene)') || now.includes('Gangrene / dead limb');
    const wet = c.is('tbs_ex_gangrene', 'Wet / spreading (infected)');
    const out: TemplateLine[] = [
      problem('tbs', `After bone-setter treatment: ${now.join(', ') || 'problem not documented'}`, { patient: L.name, urgency: dead || wet ? 'urgent' : 'soon' }),
      XRAY('tbs_xray', 'X-ray of the injured bone / joint (two views, joints above and below)', 'Union, alignment, dislocation, infection'),
      FBC('tbs_fbc', 'Anaemia, infection'),
      ...counselAll('tbs', L.counselling),
    ];
    if (c.is('ot_bonesetter', 'Splint still on now')) out.push(proc('tbs_remove', 'Remove the splint / bandage; inspect skin, pulses, compartments and pressure sores', 'Tight traditional splint', { urgency: 'urgent' }));
    if (dead) {
      out.push(inv('tbs_sepsis_bloods', 'U&E, glucose, blood cultures, group and cross-match', 'Gangrene ± sepsis', { testId: 'eucr', urgency: 'urgent' }));
      out.push(proc('tbs_amputation', wet ? 'Wet gangrene: resuscitate, IV antibiotics, tetanus; urgent guillotine amputation at a viable level, definitive stump in 48–72 h' : 'Dry, demarcated gangrene: amputation at the level of viable tissue, planned for a good prosthetic stump', 'Non-viable limb', { urgency: 'urgent', patient: L.options.amputation }));
      out.push(refer('tbs_prosthetics', 'Prosthetics and rehabilitation (and psychological support for the family)', 'Limb loss'));
    }
    if (now.includes('Fracture not united') || c.is('tbs_ex_bone', 'Not united')) out.push(proc('tbs_nonunion', 'Nonunion: exclude infection (CRP / ESR), then fixation ± bone graft (staged care: nonunion pathway)', 'Ununited fracture', { patient: L.options.fixation }));
    if (now.includes('Deformity') || c.is('tbs_ex_bone', 'Malunited')) out.push(proc('tbs_malunion', 'Malunion with functional deficit: corrective osteotomy (staged care: malunion pathway)', 'Malunion', { patient: L.options.fixation }));
    if (now.includes('Joint still dislocated') || c.is('tbs_ex_bone', 'Joint still dislocated')) out.push(proc('tbs_dislocation', 'Old unreduced dislocation: open reduction (closed reduction rarely works after about 3 weeks); arthroplasty / arthrodesis options in adults', 'Neglected dislocation', { urgency: 'soon' }));
    if (now.includes('Clawed hand / fixed wrist (Volkmann)')) out.push(proc('tbs_volkmann', "Volkmann's contracture: splinting and therapy (mild), flexor-pronator slide / tendon lengthening (moderate), excision and free muscle or tendon transfers (severe) — Tsuge", 'Established ischaemic contracture'));
    if (now.includes('Infection / discharge') || c.is('tbs_ex_bone', 'Infected')) out.push(inv('tbs_culture', 'Deep tissue / bone culture at debridement (not swabs)', 'Infection after bone-setter treatment', { testId: 'culture' }));
    out.push(monitor('tbs_tetanus', 'Tetanus status: booster ± immunoglobulin for open wounds or scarification'));
    out.push(followUp('tbs_review', dead ? 'Daily while admitted' : 'In 2 weeks', 'Wound, limb and plan', dead ? 1 : 14, { patient: 'A check of the limb and the treatment plan' }));
    return out;
  },
  anticipatedComplications: [CX.sepsis, CX.tetanus, CX.stumpBreakdown, CX.compartment, comp('tbs_infected_nonunion', 'Infected nonunion', 'urgent', 'weeks–months', ['Discharging wound over the fracture', 'Movement at the fracture'], 'Debridement, stabilisation, staged reconstruction')],
  followUp: {
    items: [FU.neurovascular, FU.woundArea, FU.infection, fuCheck('xray_union', 'X-ray: union', ['No callus', 'Callus', 'Bridging / united']), FU.returnToFunction],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Wound healed, bone united or limb rehabilitated (prosthesis fitted where amputated)'],
  },
};

// ── Limb deformity in a child (Blount, rickets, physiological) ─────────────
export const CHILD_LIMB_DEFORMITY: ConditionTemplate = {
  id: 'child_limb_deformity', label: "Bow legs / knock knees in a child (physiological, Blount's, rickets)", group: 'Paediatric orthopaedics', prefix: 'gd_',
  synonyms: ['bow legs', 'knock knees', 'genu varum', 'genu valgum', "Blount's disease", 'rickets', 'tibia vara'],
  complaintIds: ['child_deformity'],
  history: {
    id: 'cond_child_limb_deformity', title: 'Limb deformity details',
    questions: [
      sel('gd_family', 'Similar deformity in the family', YNU),
      sel('gd_diet', 'Diet', ['Varied with milk / dairy', 'Mainly cereal (pap / ogi) with little dairy', 'Exclusively breastfed over 6 months', 'Unknown']),
    ],
  },
  exam: {
    id: 'cond_child_limb_deformity_exam', title: 'Limb deformity examination',
    questions: [
      exMulti('gd_ex_rickets_signs', 'Signs of rickets', ['Wrist widening', 'Rachitic rosary', 'Frontal bossing', 'Delayed teeth / fontanelle', 'None']),
      numQ('gd_ex_mda', 'Metaphyseal–diaphyseal angle (X-ray)', '°'),
      exSel('gd_ex_xray', 'Long-leg X-ray', ['Not done', 'Physiological', 'Rickets (cupping, fraying, widened physis)', 'Blount (medial beaking, depression)', 'Other']),
      exSel('gd_ex_langenskiold', 'Langenskiöld stage (Blount)', ['Not applicable', 'I–II', 'III–IV', 'V–VI']),
    ],
  },
  classification: { name: 'Langenskiöld staging (Blount); metaphyseal–diaphyseal angle', source: 'Langenskiöld A. Acta Chir Scand 1952; Levine AM, Drennan JC. J Bone Joint Surg Am 1982;64:1158-1163 (MDA over 16°).' },
  sources: [
    'Munns CF et al. Global consensus recommendations on prevention and management of nutritional rickets. J Clin Endocrinol Metab 2016;101:394-415.',
    'Thacher TD et al. A comparison of calcium, vitamin D, or both for nutritional rickets in Nigerian children. N Engl J Med 1999;341:563-568.',
    'Levine AM, Drennan JC. J Bone Joint Surg Am 1982;64:1158-1163.',
  ],
  plan: c => {
    const L = P.conditions.child_limb_deformity;
    const rickets = c.is('gd_ex_xray', 'Rickets (cupping, fraying, widened physis)') || c.is('cm_rickets_risk', 'Yes') || list(c.a('gd_ex_rickets_signs')).some(x => x !== 'None' && x !== 'Not examined');
    const blount = c.is('gd_ex_xray', 'Blount (medial beaking, depression)') || (c.num('gd_ex_mda') ?? 0) > 16;
    const physiological = !rickets && !blount && c.is('cm_deformity_course', 'Improving with age');
    const out: TemplateLine[] = [
      problem('gd', `Limb deformity: ${rickets ? 'rickets' : blount ? "Blount's disease" : physiological ? 'physiological' : 'cause not yet established'}`, { patient: L.name }),
      monitor('gd_measure', 'Measure intercondylar / intermalleolar distance and photograph standing at each visit'),
      ...counselAll('gd', L.counselling),
    ];
    if (!physiological) {
      out.push(XRAY('gd_xray', 'Standing long-leg AP X-ray (and wrist X-ray if rickets suspected)', 'Rickets versus Blount'));
      out.push(inv('gd_bone_bloods', 'Calcium, phosphate, ALP, 25-OH vitamin D, creatinine (± PTH)', 'Nutritional / renal rickets', { testId: 'minerals' }));
    }
    // CHECK: calcium and vitamin D doses are left to the prescriber / dosing module (global consensus 2016).
    if (rickets) out.push(proc('gd_rickets', 'Nutritional rickets: calcium (dietary or supplement) with vitamin D for at least 3 months (global consensus 2016); recheck ALP and X-ray at 3 months; no osteotomy until healed', 'Rickets', { patient: L.options.medicine }));
    if (blount) out.push(proc('gd_blount', c.is('gd_ex_langenskiold', 'I–II') && (c.facts.ageYears ?? 9) < 3 ? 'Early Blount (under 3, Langenskiöld I–II): knee–ankle–foot orthosis; review every 3 months' : "Blount's disease: proximal tibial valgus osteotomy (or guided growth in older children)", "Blount's disease", { patient: L.options.surgery }));
    if (physiological) out.push(proc('gd_reassure', 'Physiological: reassure; review in 6 months; refer if worsening, asymmetric, intercondylar distance over 6 cm or intermalleolar over 8 cm', 'Physiological alignment', { patient: L.options.observe }));
    out.push(followUp('gd_review', 'In 3–6 months', 'Measurements, X-ray if treated', 120, { patient: 'A check of the legs and measurements' }));
    return out;
  },
  anticipatedComplications: [
    comp('gd_progression', 'Progressive deformity', 'routine', 'months', ['Distances increasing at review', 'Lateral thrust when walking'], 'X-ray; brace or surgery'),
    comp('gd_recurrence', 'Recurrence after osteotomy (Blount)', 'routine', 'months–years', ['Bowing returns'], 'Repeat osteotomy / guided growth'),
    comp('gd_hypercalcaemia', 'Hypercalcaemia on treatment', 'urgent', 'weeks', ['Vomiting, thirst, constipation'], 'Check calcium; adjust treatment'),
  ],
  followUp: {
    items: [fuMeasure('gd_icd', 'Intercondylar distance', 'cm'), fuMeasure('gd_imd', 'Intermalleolar distance', 'cm'), fuMeasure('gd_alp', 'ALP (rickets)', 'U/L'), fuAsk('gd_adherence', 'Calcium / vitamin D taken daily', ['Yes', 'Partly', 'No'])],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Alignment normal for age, or rickets healed and deformity corrected'],
  },
};

export const ORTHO_TRAUMA_TEMPLATES: ConditionTemplate[] = [MAJOR_TRAUMA, HIP_FRACTURE, SPINAL_INJURY, LOW_BACK_PAIN, SEPTIC_ARTHRITIS, OSTEOMYELITIS, CLUBFOOT, DDH, ARTHROPLASTY_PROBLEM, KNEE_SPORTS, BONE_TUMOUR, BONESETTER, CHILD_LIMB_DEFORMITY];
