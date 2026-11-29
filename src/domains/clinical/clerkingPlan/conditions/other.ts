/**
 * Face, breast, limb and genital conditions.
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { comp, counselAll, CX, exMulti, exSel, followUp, FU, fuAsk, fuCheck, fuMeasure, inv, list, monitor, multi, numQ, P, problem, proc, refer, sel, YNU } from './kit';
import { isLayered, repairLine } from './traumaRepair';

// ── Facial laceration ───────────────────────────────────────────────────────

/**
 * The catalogue repair for a facial laceration, by site and depth: lip
 * crossing the vermilion → vermilion alignment; through-and-through →
 * three-layer; eyelid margin → grey-line repair; nose or ear cartilage →
 * layered cartilage repair; haematomas → drainage; stellate / tissue loss →
 * complex facial repair; a child's intraoral / tongue / eyelid repair under GA.
 */
function facialRepairLines(c: ConditionContext): TemplateLine[] {
  const out: TemplateLine[] = [];
  const through = c.is('fl_ex_depth', 'Through and through (lip / cheek)');
  const cartilage = c.is('fl_ex_cartilage', 'Yes — cartilage exposed or divided');
  const len = c.num('fl_ex_length');
  const site = String(c.a('fl_ex_site') ?? '');
  const why = `${site}${len != null ? `, ${len} cm` : ''}`;
  let fee: string | null = null;
  if (c.is('fl_ex_depth', 'Tissue loss', 'Several / stellate wounds')) fee = 'trauma-face-006';
  else if (c.is('fl_ex_site', 'Forehead / brow')) fee = 'trauma-face-001';
  else if (c.is('fl_ex_site', 'Eyebrow')) fee = 'trauma-face-002';
  else if (c.is('fl_ex_site', 'Eyelid')) fee = c.is('fl_ex_lid_margin', 'Involved') ? 'trauma-eyelid-002' : 'trauma-eyelid-001';
  else if (c.is('fl_ex_site', 'Nose')) fee = cartilage || through ? 'trauma-nose-002' : 'trauma-nose-001';
  else if (c.is('fl_ex_site', 'Cheek')) fee = 'trauma-face-003';
  else if (c.is('fl_ex_site', 'Lip (crossing the vermilion border)', 'Lip (not crossing)')) fee = through ? 'trauma-lip-002' : 'trauma-lip-001';
  else if (c.is('fl_ex_site', 'Corner of the mouth (commissure)')) fee = 'trauma-lip-003';
  else if (c.is('fl_ex_site', 'Inside the mouth / gum')) fee = 'trauma-oral-001';
  else if (c.is('fl_ex_site', 'Tongue')) fee = 'trauma-oral-002';
  else if (c.is('fl_ex_site', 'Ear')) fee = cartilage || through ? 'trauma-ear-002' : 'trauma-ear-001';
  else if (c.is('fl_ex_site', 'Earlobe')) fee = 'trauma-ear-004';
  else if (c.is('fl_ex_site', 'Chin')) fee = 'trauma-face-005';
  else if (c.is('fl_ex_site', 'Scalp')) fee = isLayered(len, !c.is('fl_ex_depth', 'Skin only')) ? 'trauma-scalp-002' : 'trauma-scalp-001';
  if (fee) {
    const detail = c.is('fl_ex_site', 'Lip (crossing the vermilion border)') ? 'mark the white roll before local anaesthetic; first suture at the vermilion border' : undefined;
    out.push(repairLine('fl_region_repair', fee, why || 'Facial laceration', { detail }));
  }
  if (c.is('fl_ex_haematoma', 'Ear (auricular) haematoma')) out.push(repairLine('fl_ear_haematoma', 'trauma-ear-003', 'Auricular haematoma: drain within days to prevent a cauliflower ear', { urgency: 'soon' }));
  if (c.is('fl_ex_haematoma', 'Nasal septal haematoma')) out.push(repairLine('fl_septal_haematoma', 'trauma-nose-003', 'Septal haematoma: drain today to save the septal cartilage', { urgency: 'urgent' }));
  if (c.facts.ageYears != null && c.facts.ageYears < 12 && (c.is('fl_ex_site', 'Tongue', 'Inside the mouth / gum', 'Eyelid') || through || c.is('fl_ex_lid_margin', 'Involved'))) {
    out.push(repairLine('fl_child_ga', 'trauma-any-009', `Child aged ${Math.floor(c.facts.ageYears)}: facial landmark, eyelid or intraoral repair needs a still patient`));
  }
  return out;
}

export const FACIAL_LACERATION: ConditionTemplate = {
  id: 'facial_laceration', label: 'Facial laceration', group: 'Face', prefix: 'fl_',
  synonyms: ['facial laceration', 'face cut', 'lip laceration', 'eyelid laceration', 'cheek laceration', 'dog bite face',
    'face laceration', 'facial wound', 'cut on the face', 'cut on the eyelid', 'eyelid cut', 'lid laceration', 'cut eyelid', 'eyebrow laceration', 'eyebrow cut',
    'brow laceration', 'forehead laceration', 'forehead cut', 'nose laceration', 'nasal laceration', 'nose cut', 'cut on the nose', 'lip cut', 'cut lip', 'split lip',
    'cut on the lip', 'vermilion', 'mouth laceration', 'intraoral laceration', 'tongue laceration', 'tongue cut', 'bitten tongue', 'chin laceration', 'chin cut',
    'ear laceration', 'ear cut', 'torn ear', 'cut on the ear', 'torn earlobe', 'split earlobe', 'ear haematoma', 'ear hematoma', 'cauliflower ear',
    'septal haematoma', 'parotid duct injury', 'canalicular laceration', 'facial dog bite'],
  complaintIds: ['facial_injury'],
  history: {
    id: 'cond_facial_laceration', title: 'Facial laceration details',
    questions: [
      sel('fl_mechanism', 'Mechanism', ['Sharp (glass / knife / machete)', 'Blunt (fall / assault / RTC)', 'Dog bite', 'Human bite', 'Other bite']),
      sel('fl_hours', 'Hours since injury', ['Under 6', '6–24', 'Over 24']),
      sel('fl_head', 'Loss of consciousness, vomiting, or neck pain', YNU, { redFlags: ['Yes'] }),
      sel('fl_vision', 'Blurred / double vision or eye pain', YNU, { redFlags: ['Yes'] }),
      sel('fl_tetanus', 'Tetanus immunisation', ['Up to date (< 10 years)', 'Not up to date', 'Unknown']),
      sel('fl_dog_status', 'Dog vaccinated against rabies (if dog bite)', ['Yes, documented', 'No / unknown', 'Not applicable']),
      sel('fl_keloid', 'Personal history of keloids', YNU),
    ],
  },
  exam: {
    id: 'cond_facial_laceration_exam', title: 'Facial laceration examination',
    questions: [
      exSel('fl_ex_site', 'Site', ['Forehead / brow', 'Eyelid', 'Nose', 'Cheek', 'Lip (crossing the vermilion border)', 'Lip (not crossing)', 'Ear', 'Chin', 'Scalp',
        'Eyebrow', 'Corner of the mouth (commissure)', 'Inside the mouth / gum', 'Tongue', 'Earlobe']),
      numQ('fl_ex_length', 'Length', 'cm'),
      exSel('fl_ex_depth', 'Depth', ['Skin only', 'Into muscle', 'Through and through (lip / cheek)', 'Tissue loss', 'Several / stellate wounds']),
      exSel('fl_ex_cartilage', 'Cartilage involved (nose / ear)', ['No', 'Yes — cartilage exposed or divided']),
      exSel('fl_ex_haematoma', 'Haematoma needing drainage', ['None', 'Ear (auricular) haematoma', 'Nasal septal haematoma'], { redFlags: ['Nasal septal haematoma'] }),
      exSel('fl_ex_facial_nerve', 'Facial nerve (raise brows, close eyes tightly, smile, show teeth)', ['All branches intact', 'Weakness of a branch'], { redFlags: ['Weakness of a branch'] }),
      exSel('fl_ex_parotid', 'Parotid duct (cheek wound on the tragus–mid upper lip line)', ['Not at risk', 'At risk / saliva in the wound'], { redFlags: ['At risk / saliva in the wound'] }),
      exSel('fl_ex_lacrimal', 'Lacrimal canaliculus (medial eyelid wound)', ['Not involved', 'Involved / suspected'], { redFlags: ['Involved / suspected'] }),
      exSel('fl_ex_lid_margin', 'Eyelid margin', ['Not involved', 'Involved']),
      exSel('fl_ex_bone', 'Bony tenderness / step / malocclusion', ['None', 'Present — facial fracture suspected']),
      exSel('fl_ex_contamination', 'Contamination / foreign body', ['Clean', 'Dirt / gravel (tattooing risk)', 'Glass suspected']),
    ],
  },
  sources: ['Hollander JE, Singer AJ. Laceration management. Ann Emerg Med. 1999;34(3):356-367.', 'WHO. Rabies vaccines: WHO position paper, April 2018. Wkly Epidemiol Rec. 2018;93(16):201-220.', 'WHO. Tetanus vaccines: WHO position paper, 2017.'],
  anticipatedComplications: [
    CX.woundInfection,
    CX.dehiscence,
    CX.hypertrophicScar,
    comp('fl_missed_structure', 'Missed facial nerve / parotid duct / canalicular injury', 'urgent', 'first 72 h', ['Weakness of a facial branch', 'Clear fluid from the cheek wound / sialocele', 'Epiphora'], 'Early exploration and repair (nerve within 72 h)'),
    comp('fl_lid_deformity', 'Ectropion / lid notching / vermilion step', 'routine', 'months 1–6', ['Lower lid pulled down', 'Notch at the lid margin', 'Step at the vermilion border'], 'Scar massage; revision after maturation'),
    CX.rabies,
  ],
  followUp: {
    items: [FU.sutures, FU.infection, fuCheck('fl_facial_nerve', 'Facial nerve function', ['All branches intact', 'Weakness']), FU.scarQuality, FU.rabiesDoses],
    reviewIntervalDays: 5,
    dischargeCriteria: ['Healed with sutures out; scar review at 3 months; revision considered only after 12 months'],
  },
  plan: c => {
    const L = P.conditions.facial_laceration;
    const dog = c.is('fl_mechanism', 'Dog bite');
    const bite = dog || c.is('fl_mechanism', 'Human bite', 'Other bite');
    const nerve = c.is('fl_ex_facial_nerve', 'Weakness of a branch');
    const duct = c.is('fl_ex_parotid', 'At risk / saliva in the wound');
    const lac = c.is('fl_ex_lacrimal', 'Involved / suspected');
    const out: TemplateLine[] = [
      problem('fl', `Facial laceration: ${[c.a('fl_ex_site'), c.num('fl_ex_length') != null ? `${c.num('fl_ex_length')} cm` : null, c.a('fl_ex_depth'), c.a('fl_mechanism')].filter(Boolean).join(' · ') || 'not described'}`, { patient: L.name, urgency: nerve || duct || lac ? 'urgent' : 'soon' }),
      proc('fl_repair', 'Irrigation, minimal debridement and layered primary closure (6/0 non-absorbable or fast-absorbing to skin); align landmarks first (vermilion border, brow, lid margin)', 'Facial wounds close primarily, even when delayed, given the blood supply', { procedureReviewModuleId: 'facial_laceration_repair', patient: L.options.repair }),
      monitor('fl_scar', 'Scar review: massage, silicone and sun protection; consider revision only after 12 months'),
      followUp('fl_sutures', 'At day 5', 'Suture removal and wound check', 5, { patient: 'Removal of stitches' }),
      followUp('fl_scar_review', 'At 3 months', 'Scar review', 90, { patient: 'A check of the scar' }),
      ...counselAll('fl', L.counselling),
    ];
    if (nerve) out.push(repairLine('fl_nerve', 'trauma-face-004', 'Weakness of a branch', { urgency: 'urgent', detail: 'facial nerve branch lateral to the lateral canthus — exploration and microsurgical repair within 72 h' }));
    if (duct) out.push(repairLine('fl_duct', 'trauma-face-004', 'Duct at risk', { urgency: 'urgent', detail: 'parotid duct exploration and repair over a stent' }));
    if (lac) out.push(repairLine('fl_canalicular', 'trauma-eyelid-003', 'Medial eyelid wound involving the canaliculus', { urgency: 'urgent' }));
    out.push(...facialRepairLines(c));
    if (lac) out.push(refer('fl_lacrimal', 'Oculoplastic / ophthalmology: canalicular repair with stent within 24–48 h', 'Medial eyelid wound', { urgency: 'urgent' }));
    if (c.is('fl_vision', 'Yes') || c.is('fl_ex_site', 'Eyelid')) out.push(refer('fl_eye', 'Ophthalmology: globe examination', 'Eyelid wound or visual symptoms', { urgency: 'urgent' }));
    if (c.is('fl_ex_bone', 'Present — facial fracture suspected')) out.push(inv('fl_ct', 'Facial X-rays / CT face', 'Suspected facial fracture', { testId: 'xray', urgency: 'soon' }));
    if (c.is('fl_head', 'Yes')) out.push(refer('fl_head', 'Head injury / cervical spine assessment first (ATLS)', 'Loss of consciousness, vomiting or neck pain', { urgency: 'urgent' }));
    if (bite) out.push({ id: 'med:fl_coamox', section: 'medications', text: 'Co-amoxiclav prophylaxis for a facial bite', why: 'Bite wound',
      medication: { drug: c.facts.penicillinAllergy ? 'Alternative per local guideline (penicillin allergy)' : 'Co-amoxiclav', dose: c.facts.isChild ? 'per BNFc by weight' : '625 mg', route: 'oral', frequency: 'three times a day', duration: '3 days (prophylaxis)', cautions: c.facts.penicillinAllergy ? ['Penicillin allergy recorded: do not give co-amoxiclav.'] : [] },
      patient: c.facts.penicillinAllergy ? undefined : P.medicines.coamoxiclav({ child: c.facts.isChild, duration: 'for 3 days' }) });
    if (dog) out.push({ id: 'med:fl_rabies', section: 'medications', text: 'Rabies post-exposure prophylaxis: wound washing 15 min, vaccine course, and rabies immunoglobulin into and around the wound (category III — facial bite)', why: 'WHO 2018: facial dog bite is category III unless the dog is documented vaccinated',
      urgency: 'urgent',
      medication: { drug: 'Rabies vaccine (+ rabies immunoglobulin)', dose: 'per WHO schedule', route: 'IM / intradermal; RIG infiltrated into the wound', frequency: 'days 0, 3, 7 (and 14–28 per regimen)', duration: 'full course', cautions: c.is('fl_dog_status', 'Yes, documented') ? ['Dog documented as vaccinated: still assess and observe the dog for 10 days.'] : [] }, patient: P.medicines.rabies() });
    if (!c.is('fl_tetanus', 'Up to date (< 10 years)')) out.push({ id: 'med:fl_tetanus', section: 'medications', text: 'Tetanus toxoid booster', why: 'Tetanus status not up to date / unknown',
      medication: { drug: 'Tetanus toxoid-containing vaccine', dose: '0.5 mL', route: 'IM', frequency: 'single dose', duration: '', cautions: [] }, patient: P.medicines.tetanus() });
    if (c.is('fl_keloid', 'Yes')) out.push(proc('fl_keloid', 'Keloid-prone: tension-free closure, early silicone, consider early intralesional steroid', 'History of keloids', { procedureReviewModuleId: 'keloid_management' }));
    return out;
  },
};

// ── Breast hypertrophy ─────────────────────────────────────────────────────
export const BREAST_HYPERTROPHY: ConditionTemplate = {
  id: 'breast_hypertrophy', label: 'Breast hypertrophy (macromastia)', group: 'Breast', prefix: 'bh_',
  synonyms: ['macromastia', 'breast hypertrophy', 'large breasts', 'breast reduction', 'gigantomastia'],
  complaintIds: ['breast_size'],
  history: {
    id: 'cond_breast_hypertrophy', title: 'Breast hypertrophy history',
    questions: [
      multi('bh_symptoms', 'Symptoms', ['Neck pain', 'Upper back pain', 'Shoulder grooving', 'Intertrigo / rash under the breasts', 'Headaches', 'Limits exercise', 'Breathing difficulty lying down', 'Self-consciousness']),
      sel('bh_bra', 'Bra cup size', ['D', 'DD / E', 'F or larger', 'Unknown']),
      sel('bh_onset', 'Onset', ['Puberty', 'After pregnancy', 'Weight gain', 'Rapid (months)'], { redFlags: [] }),
      sel('bh_conservative', 'Tried support bra / physiotherapy / weight loss', YNU),
      sel('bh_future_breastfeeding', 'Plans for (more) children / breastfeeding', YNU),
      sel('bh_lumps', 'Breast lump, nipple discharge or skin change', YNU, { redFlags: ['Yes'] }),
      sel('bh_family_ca', 'Family history of breast cancer', YNU),
    ],
  },
  exam: {
    id: 'cond_breast_hypertrophy_exam', title: 'Breast examination',
    questions: [
      numQ('bh_ex_snn_left', 'Sternal notch to nipple (left)', 'cm'),
      numQ('bh_ex_snn_right', 'Sternal notch to nipple (right)', 'cm'),
      exSel('bh_ex_ptosis', 'Ptosis (Regnault)', ['None', 'Grade I — nipple at the fold', 'Grade II — below the fold, above the lower pole', 'Grade III — at the lowest point', 'Pseudoptosis']),
      exSel('bh_ex_asymmetry', 'Asymmetry', ['Symmetrical', 'Asymmetric']),
      exSel('bh_ex_mass', 'Palpable mass / axillary nodes', ['None', 'Present'], { redFlags: ['Present'] }),
      exSel('bh_ex_skin', 'Skin', ['Normal', 'Intertrigo', 'Shoulder grooving', 'Striae']),
    ],
  },
  classification: { name: 'Regnault ptosis grading', source: 'Regnault P. Breast ptosis. Definition and treatment. Clin Plast Surg. 1976;3(2):193-203.' },
  sources: ['Kalliainen LK; ASPS Health Policy Committee. ASPS clinical practice guideline summary on reduction mammaplasty. Plast Reconstr Surg. 2012;130(4):785-789.', 'Regnault P. Clin Plast Surg. 1976;3(2):193-203.'],
  anticipatedComplications: [
    CX.haematoma,
    comp('nac_necrosis', 'Nipple-areola ischaemia / necrosis', 'emergency', 'first 48 h', ['Dark, congested or pale nipple', 'Poor capillary refill of the areola'], 'Release sutures / tight dressing; return to theatre; convert to free nipple graft if needed'),
    comp('bh_t_junction', 'T-junction wound breakdown', 'routine', 'weeks 1–3', ['Separation at the junction of the vertical and horizontal scars'], 'Dressings; heals by secondary intention'),
    comp('bh_fat_necrosis', 'Fat necrosis', 'routine', 'weeks to months', ['Firm lump in the breast', 'Oily discharge'], 'Reassure after imaging; excise if symptomatic or uncertain'),
    CX.woundInfection,
    CX.vte,
  ],
  followUp: {
    items: [fuCheck('nac_viability', 'Nipple-areola colour and capillary refill', ['Healthy', 'Congested / pale']), fuMeasure('drain_output', 'Drain output (24 h)', 'mL'), FU.sutures, FU.scarQuality, fuAsk('bh_symptoms', 'Neck / shoulder pain and intertrigo compared with before', ['Better', 'Same', 'Worse']), FU.histology],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Healed wounds and histology reviewed; final review at 3–6 months'],
  },
  plan: c => {
    const L = P.conditions.breast_hypertrophy;
    const mass = c.is('bh_ex_mass', 'Present') || c.is('bh_lumps', 'Yes');
    const age = c.facts.ageYears;
    const out: TemplateLine[] = [
      problem('bh', `Symptomatic breast hypertrophy${c.a('bh_ex_ptosis') ? ` · ${String(c.a('bh_ex_ptosis')).split(' —')[0]}` : ''}`, { patient: L.name }),
      inv('bh_imaging', age != null && age >= 40 ? 'Bilateral mammogram before surgery (age 40 or over), ultrasound as indicated' : 'Breast ultrasound before surgery', 'Pre-operative breast imaging (ASPS 2012)', { testId: 'breast_imaging' }),
      inv('bh_fbc', 'Full blood count and genotype (if unknown) before surgery', 'Pre-operative baseline', { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'], patient: P.tests.fbc_preop }),
      proc('bh_conservative', 'Supportive bra fitting, physiotherapy, weight management, treat intertrigo', 'First-line / while awaiting surgery', { patient: L.options.support }),
      proc('bh_reduction', 'Reduction mammaplasty (e.g. inferior or superomedial pedicle, Wise-pattern or vertical scar); free nipple graft if very large', 'Symptomatic macromastia', { procedureReviewModuleId: 'breast_and_body_contouring', patient: L.options.reduction }),
      followUp('bh_plan', 'In 4–6 weeks', 'Imaging result and surgical planning', 35, { patient: 'A visit for the scan result and to plan the operation' }),
      ...counselAll('bh', L.counselling),
    ];
    if (mass) out.push(refer('bh_triple', 'Triple assessment of the breast lump (clinical, imaging, biopsy) BEFORE any reduction', 'Mass, discharge or skin change', { urgency: 'soon' }));
    if (c.facts.smoker) out.push(proc('bh_smoking', 'Stop smoking at least 4 weeks before surgery (nipple and T-junction necrosis risk)', 'Current smoker'));
    if (c.facts.weightKg && c.facts.heightCm && c.facts.weightKg / (c.facts.heightCm / 100) ** 2 >= 35) out.push(proc('bh_weight', 'BMI 35 or over: weight reduction before surgery advised (complication risk)', 'High BMI'));
    return out;
  },
};

// ── Gynaecomastia ──────────────────────────────────────────────────────────
export const GYNAECOMASTIA: ConditionTemplate = {
  id: 'gynaecomastia', label: 'Gynaecomastia', group: 'Breast', prefix: 'gyn_',
  synonyms: ['gynaecomastia', 'gynecomastia', 'male breast enlargement', 'man boobs'],
  complaintIds: ['gynaecomastia'],
  history: {
    id: 'cond_gynaecomastia', title: 'Gynaecomastia history',
    questions: [
      sel('gyn_duration', 'Duration', ['Under 6 months', '6–12 months', '1–2 years', 'Over 2 years']),
      sel('gyn_side', 'Side', ['Both', 'Left', 'Right']),
      sel('gyn_pain', 'Tender / painful', YNU),
      multi('gyn_drugs', 'Drugs and substances', ['None', 'Spironolactone', 'Anabolic steroids / body-building supplements', 'Cannabis', 'Heavy alcohol', 'Antiretrovirals (efavirenz)', 'Cimetidine / omeprazole', 'Antipsychotics', 'Other']),
      multi('gyn_symptoms', 'Associated symptoms', ['None', 'Testicular lump or swelling', 'Reduced libido / erectile problems', 'Weight loss', 'Nipple discharge', 'Rapidly enlarging hard lump'],
        { redFlags: ['Testicular lump or swelling', 'Rapidly enlarging hard lump', 'Nipple discharge'] }),
      sel('gyn_liver_kidney', 'Known liver or kidney disease, thyroid disease', YNU),
    ],
  },
  exam: {
    id: 'cond_gynaecomastia_exam', title: 'Gynaecomastia examination',
    questions: [
      exSel('gyn_ex_simon', 'Simon grade', ['I — small, no skin excess', 'IIa — moderate, no skin excess', 'IIb — moderate, with skin excess', 'III — marked, with skin excess (ptosis)']),
      exSel('gyn_ex_tissue', 'Tissue', ['Rubbery disc under the areola (glandular)', 'Soft, diffuse (fatty / pseudogynaecomastia)', 'Hard, eccentric, fixed'], { redFlags: ['Hard, eccentric, fixed'] }),
      exSel('gyn_ex_testes', 'Testicular examination', ['Normal', 'Mass / asymmetry', 'Small testes'], { redFlags: ['Mass / asymmetry'] }),
      exSel('gyn_ex_stigmata', 'Signs of liver disease / hypogonadism / thyroid', ['None', 'Present']),
    ],
  },
  classification: { name: 'Simon classification', source: 'Simon BE, Hoffman S, Kahn S. Classification and surgical correction of gynecomastia. Plast Reconstr Surg. 1973;51(1):48-52.' },
  sources: ['Simon BE et al. Plast Reconstr Surg. 1973;51(1):48-52.', 'Braunstein GD. Clinical practice. Gynecomastia. N Engl J Med. 2007;357(12):1229-1237.'],
  anticipatedComplications: [
    CX.haematoma,
    comp('seroma', 'Seroma', 'routine', 'weeks 1–3', ['Soft fluctuant swelling at the site'], 'Aspirate if large or tense; compression'),
    comp('gyn_contour', 'Contour irregularity / saucer deformity', 'routine', 'months 3–6', ['Depression under the nipple', 'Residual tissue or asymmetry'], 'Massage; fat grafting or revision after 6 months'),
    comp('nac_necrosis', 'Nipple-areola ischaemia / necrosis', 'emergency', 'first 48 h', ['Dark, congested or pale nipple', 'Poor capillary refill of the areola'], 'Release dressings; wound care; return to theatre if needed'),
    comp('gyn_recurrence', 'Recurrence (cause not removed)', 'routine', 'months', ['New tissue growth under the nipple'], 'Review drugs, hormones and anabolic steroid use; endocrine review'),
  ],
  followUp: {
    items: [fuCheck('gyn_collection', 'Haematoma / seroma', ['None', 'Present']), fuCheck('gyn_garment', 'Compression garment worn', ['Yes', 'Partly', 'No']), fuCheck('gyn_contour', 'Contour and symmetry', ['Even', 'Irregular / asymmetric']), FU.histology, FU.scarQuality],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Healed, histology reviewed and contour settled at 3–6 months'],
  },
  plan: c => {
    const L = P.conditions.gynaecomastia;
    const teen = c.facts.ageYears != null && c.facts.ageYears >= 10 && c.facts.ageYears < 18;
    const sinister = c.is('gyn_ex_tissue', 'Hard, eccentric, fixed') || c.is('gyn_symptoms', 'Rapidly enlarging hard lump', 'Nipple discharge');
    const testis = c.is('gyn_ex_testes', 'Mass / asymmetry') || c.is('gyn_symptoms', 'Testicular lump or swelling');
    const drugs = list(c.a('gyn_drugs')).filter(x => x !== 'None');
    const out: TemplateLine[] = [
      problem('gyn', `Gynaecomastia ${c.a('gyn_side') || ''}${c.a('gyn_ex_simon') ? ` · Simon ${String(c.a('gyn_ex_simon')).split(' —')[0]}` : ''}${teen ? ' (pubertal age)' : ''}`.trim(), { patient: L.name }),
      ...counselAll('gyn', L.counselling),
    ];
    if (sinister) out.push(inv('gyn_imaging', 'Breast ultrasound / mammogram and biopsy', 'Hard, eccentric or discharging: exclude male breast cancer', { testId: 'breast_imaging', urgency: 'soon' }));
    if (testis) out.push(inv('gyn_testis', 'Testicular ultrasound, beta-hCG and AFP', 'Testicular mass: exclude a germ-cell or Leydig-cell tumour', { testId: 'ultrasound', urgency: 'urgent' }));
    if (!teen || sinister || testis || c.is('gyn_symptoms', 'Reduced libido / erectile problems')) {
      out.push(
        inv('gyn_hormones', 'Testosterone, LH, FSH, oestradiol, prolactin, beta-hCG; TSH', 'Endocrine cause (Braunstein 2007)', { testId: 'hormones' }),
        inv('gyn_lft', 'Liver function tests, urea and creatinine', 'Liver / kidney causes', { testId: 'lft_albumin', analytes: ['alt', 'ast', 'albumin', 'creatinine'] }),
      );
    }
    if (drugs.length) out.push(proc('gyn_drugs', `Stop / review the likely cause (${drugs.join(', ')}) where possible and re-assess in 3–6 months`, 'Drug-induced gynaecomastia'));
    if (teen && !sinister && !testis) out.push(proc('gyn_observe', 'Pubertal gynaecomastia: reassurance and review; most resolve within 1–2 years', 'Physiological in adolescence', { patient: L.options.observe }));
    out.push(proc('gyn_surgery', 'Surgery for persistent (over 12–24 months) or symptomatic gynaecomastia: liposuction ± subareolar excision; skin reduction for Simon IIb–III', 'Persistent after cause addressed', { procedureReviewModuleId: 'breast_and_body_contouring', patient: L.options.excision }));
    out.push(followUp('gyn_review', teen ? 'In 6 months' : 'In 4 weeks', teen ? 'Review size and symptoms' : 'Results and plan', teen ? 180 : 28, { patient: teen ? 'A check of the chest' : 'A visit for your test results' }));
    return out;
  },
};

// ── Lymphoedema ────────────────────────────────────────────────────────────
export const LYMPHOEDEMA: ConditionTemplate = {
  id: 'lymphoedema', label: 'Lymphoedema', group: 'Limb', prefix: 'ly_',
  synonyms: ['lymphoedema', 'lymphedema', 'elephantiasis', 'podoconiosis', 'filarial lymphoedema', 'swollen leg'],
  complaintIds: ['lymphoedema'],
  history: {
    id: 'cond_lymphoedema', title: 'Lymphoedema history',
    questions: [
      sel('ly_limb', 'Limb', ['Left leg', 'Right leg', 'Both legs', 'Left arm', 'Right arm', 'Genitals', 'Other']),
      sel('ly_onset', 'Onset', ['Since birth / childhood (primary)', 'Adolescence', 'After surgery / radiotherapy / cancer', 'After infection / filaria area', 'Barefoot farming in red clay soil (podoconiosis)', 'Unknown']),
      sel('ly_cellulitis', 'Episodes of cellulitis (red, hot, painful with fever)', ['None', '1 in the past year', '2 or more in the past year'], { redFlags: ['2 or more in the past year'] }),
      sel('ly_cancer', 'History of cancer or a new lump', YNU, { redFlags: ['Yes'] }),
      sel('ly_footwear', 'Usually wears shoes outdoors', ['Always', 'Sometimes', 'Rarely / barefoot']),
      sel('ly_heart_kidney', 'Heart failure, kidney or liver disease', YNU),
    ],
  },
  exam: {
    id: 'cond_lymphoedema_exam', title: 'Lymphoedema examination',
    questions: [
      exSel('ly_ex_isl', 'ISL stage', ['0 — latent, no swelling', 'I — pitting, reduces with elevation', 'II — pitting / non-pitting, does not reduce with elevation', 'III — elephantiasis: skin thickening, folds, warty change']),
      exSel('ly_ex_stemmer', "Stemmer's sign (cannot pinch skin at the base of the 2nd toe / finger)", ['Positive', 'Negative']),
      numQ('ly_ex_circ_affected', 'Circumference (affected limb, fixed point)', 'cm'),
      numQ('ly_ex_circ_other', 'Circumference (other limb, same point)', 'cm'),
      exMulti('ly_ex_skin', 'Skin', ['Normal', 'Fungal toe-web infection', 'Papillomatosis / warty change', 'Lymphorrhoea (leaking)', 'Ulcer', 'Mossy foot (podoconiosis)'], { redFlags: ['Ulcer'] }),
      exSel('ly_ex_pulses', 'Foot pulses / ABPI (before compression)', ['Pulses palpable', 'Pulses not palpable', 'ABPI measured below 0.8']),
      exSel('ly_ex_nodes', 'Regional / pelvic nodes or mass', ['None', 'Present'], { redFlags: ['Present'] }),
    ],
  },
  classification: { name: 'International Society of Lymphology (ISL) staging 0–III', source: 'Executive Committee of the International Society of Lymphology. The diagnosis and treatment of peripheral lymphedema: 2020 Consensus Document. Lymphology. 2020;53(1):3-19.' },
  sources: ['ISL 2020 Consensus Document. Lymphology. 2020;53(1):3-19.', 'WHO. Lymphatic filariasis: managing morbidity and preventing disability (2013).'],
  anticipatedComplications: [
    comp('ly_cellulitis', 'Cellulitis (acute inflammatory episode)', 'urgent', 'any time', ['Red, hot, painful limb', 'Fever, flu-like illness', 'Sudden increase in swelling'], 'Antibiotics per guideline; stop compression until comfortable; consider prophylaxis after 2 or more episodes'),
    comp('ly_lymphorrhoea', 'Lymphorrhoea (leaking lymph)', 'routine', 'any time', ['Clear fluid weeping through the skin'], 'Skin care, absorbent dressings and short-stretch compression'),
    comp('ly_skin_change', 'Skin changes (hyperkeratosis, papillomatosis, fissures)', 'routine', 'months to years', ['Warty, thickened skin', 'Deep skin folds with maceration', 'Fungal toe-web infection'], 'Skin hygiene, emollient, treat tinea, compression'),
    comp('ly_compression_harm', 'Compression garment problems', 'routine', 'any time', ['Tourniquet effect at the top band', 'Skin breakdown', 'Garment not worn'], 'Refit; check ABPI before high compression'),
    comp('ly_angiosarcoma', 'Lymphangiosarcoma (Stewart–Treves, rare)', 'urgent', 'years', ['Purple nodules or bruise-like patches on the swollen limb'], 'Urgent biopsy; sarcoma MDT'),
  ],
  followUp: {
    items: [fuMeasure('ly_circ_10', 'Limb circumference 10 cm above the ankle / wrist', 'cm'), fuMeasure('ly_circ_30', 'Limb circumference 30 cm above the ankle / wrist', 'cm'), fuMeasure('ly_volume_diff', 'Excess limb volume compared with the other side', '%'), fuAsk('ly_cellulitis_episodes', 'Cellulitis episodes since the last visit', ['None', '1', '2 or more']), FU.compressionWorn, FU.weight],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Long-term condition: stable volume and self-managing; review every 6–12 months or sooner if it changes'],
  },
  plan: c => {
    const L = P.conditions.lymphoedema;
    const a = c.num('ly_ex_circ_affected'), b = c.num('ly_ex_circ_other');
    const filaria = c.is('ly_onset', 'After infection / filaria area');
    const podo = c.is('ly_onset', 'Barefoot farming in red clay soil (podoconiosis)') || c.is('ly_ex_skin', 'Mossy foot (podoconiosis)');
    const arterialRisk = c.is('ly_ex_pulses', 'Pulses not palpable', 'ABPI measured below 0.8');
    const cancer = c.is('ly_cancer', 'Yes') || c.is('ly_ex_nodes', 'Present');
    const out: TemplateLine[] = [
      problem('ly', `Lymphoedema: ${[c.a('ly_limb'), c.a('ly_ex_isl') && `ISL ${String(c.a('ly_ex_isl')).split(' —')[0]}`, a && b ? `circumference difference ${Math.round((a - b) * 10) / 10} cm` : null, podo ? 'podoconiosis' : filaria ? 'filarial (suspected)' : null].filter(Boolean).join(' · ') || 'not described'}`, { patient: L.name }),
      inv('ly_abpi', 'ABPI before compression', 'Exclude arterial disease before compression', { testId: 'abpi' }),
      inv('ly_bloods', 'FBC, U&E, LFT with albumin, TSH', 'Exclude systemic causes of oedema (heart, kidney, liver, thyroid, low albumin)', { testId: 'eucr', analytes: ['hb', 'creatinine', 'albumin'] }),
      proc('ly_cdt', arterialRisk ? 'Decongestive therapy WITHOUT full compression until the arterial assessment is done (ESVS: reduced compression only under specialist supervision at ABPI 0.5–0.8; none below 0.5)' : 'Complete decongestive therapy: skin care, manual lymphatic drainage, multilayer bandaging, then fitted compression garment, exercise, elevation',
        'ISL 2020', { patient: L.options.decongestive }),
      monitor('ly_circ', 'Limb circumferences at fixed points at each visit; skin and cellulitis episodes'),
      followUp('ly_review', 'In 4 weeks', 'Review the swelling, skin care and compression', 28, { patient: 'A check of the swelling and your compression' }),
      ...counselAll('ly', L.counselling),
    ];
    if (filaria) out.push(
      inv('ly_filaria', 'Filarial antigen test (or night blood film)', 'Endemic area / filarial lymphoedema', { testId: 'filaria' }),
      { id: 'med:ly_doxy', section: 'medications', text: 'Consider doxycycline for filarial lymphoedema (not in pregnancy or under 8 years), per WHO / local guideline', why: 'Filarial lymphoedema',
        medication: { drug: 'Doxycycline', dose: '200 mg', route: 'oral', frequency: 'once a day', duration: '6 weeks (per guideline)', cautions: ['Not in pregnancy, breastfeeding, or children under 8 years.'] }, patient: P.medicines.doxycycline(),
        withheld: c.facts.pregnancy === 'confirmed' || c.facts.pregnancy === 'possible' || (c.facts.ageYears != null && c.facts.ageYears < 8) ? 'Pregnancy possible or child under 8' : undefined },
    );
    if (podo) out.push(proc('ly_podo', 'Podoconiosis: daily foot hygiene (soap, water, antiseptic), emollient, socks and shoes, compression and elevation', 'Podoconiosis care package'));
    if (c.is('ly_cellulitis', '2 or more in the past year')) out.push({ id: 'med:ly_prophylaxis', section: 'medications', text: 'Antibiotic prophylaxis for recurrent cellulitis (e.g. phenoxymethylpenicillin 250 mg twice daily; erythromycin if penicillin-allergic), per guideline', why: 'Two or more episodes of cellulitis in a year',
      medication: { drug: c.facts.penicillinAllergy ? 'Erythromycin' : 'Phenoxymethylpenicillin', dose: c.facts.penicillinAllergy ? '250 mg' : '250 mg', route: 'oral', frequency: 'twice a day', duration: 'review after 6–12 months', cautions: c.facts.penicillinAllergy ? ['Penicillin allergy recorded.'] : [] },
      patient: P.medicines.cellulitisPrevention({ penicillinAllergy: c.facts.penicillinAllergy }) });
    if (c.is('ly_ex_skin', 'Fungal toe-web infection')) out.push({ id: 'med:ly_fungal', section: 'medications', text: 'Topical antifungal to toe webs (e.g. clotrimazole 1% twice daily, 2–4 weeks)', why: 'Entry point for cellulitis',
      medication: { drug: 'Clotrimazole 1% cream', dose: 'thin layer', route: 'topical', frequency: 'twice a day', duration: '2–4 weeks', cautions: [] }, patient: P.medicines.clotrimazole() });
    if (cancer) out.push(inv('ly_imaging', 'Imaging of the regional nodes / pelvis or axilla (ultrasound / CT)', 'Exclude malignant obstruction', { testId: 'ultrasound', urgency: 'soon' }));
    if (String(c.a('ly_ex_isl') ?? '').startsWith('III')) out.push(proc('ly_surgery', 'Stage III not controlled by compression: consider debulking (e.g. Charles / staged excision) or lymphatic surgery where available', 'Advanced lymphoedema', { patient: L.options.surgery }));
    return out;
  },
};

// ── Hypospadias (brief: plastic surgery practices in Nigeria repair it) ────
export const HYPOSPADIAS: ConditionTemplate = {
  id: 'hypospadias', label: 'Hypospadias', group: 'Genital', prefix: 'hyp_',
  synonyms: ['hypospadias', 'abnormal urethral opening', 'chordee'],
  complaintIds: ['hypospadias'],
  history: {
    id: 'cond_hypospadias', title: 'Hypospadias history',
    questions: [
      sel('hyp_circumcised', 'Already circumcised', ['No', 'Yes'], { redFlags: [] }),
      sel('hyp_stream', 'Urinary stream', ['Normal', 'Deflected downwards', 'Sprays', 'Has to sit to void']),
      sel('hyp_family', 'Family history of hypospadias', YNU),
      sel('hyp_pregnancy', 'Hormones / IVF / drugs in pregnancy', YNU),
      sel('hyp_previous', 'Previous repair', ['None', 'Yes — complication (fistula / stenosis)']),
    ],
  },
  exam: {
    id: 'cond_hypospadias_exam', title: 'Hypospadias examination',
    questions: [
      exSel('hyp_ex_meatus', 'Meatus position', ['Glanular', 'Coronal', 'Distal penile', 'Mid-penile', 'Proximal penile', 'Penoscrotal', 'Scrotal', 'Perineal']),
      exSel('hyp_ex_chordee', 'Ventral curvature (chordee)', ['None', 'Mild (under 30°)', 'Significant (30° or more)']),
      exSel('hyp_ex_testes', 'Testes', ['Both descended', 'One undescended', 'Both undescended / impalpable'], { redFlags: ['One undescended', 'Both undescended / impalpable'] }),
      exSel('hyp_ex_scrotum', 'Scrotum', ['Normal', 'Bifid', 'Penoscrotal transposition']),
    ],
  },
  classification: { name: 'Meatal position (distal / mid / proximal)', source: 'EAU/ESPU Guidelines on Paediatric Urology: Hypospadias (European Association of Urology, current edition).' },
  sources: ['EAU/ESPU Guidelines on Paediatric Urology: Hypospadias.'],
  anticipatedComplications: [
    comp('hyp_catheter', 'Blocked or dislodged catheter / stent', 'urgent', 'first 7–10 days', ['No urine draining', 'Distress, distended bladder', 'Stent fallen out'], 'Review the same day: flush or replace; do not leave the child in retention'),
    comp('hyp_fistula', 'Urethrocutaneous fistula', 'routine', 'weeks to months', ['Urine leaking from a second hole on the shaft'], 'Fistula repair after 6 months (check for distal stenosis first)'),
    comp('hyp_meatal_stenosis', 'Meatal stenosis / urethral stricture', 'urgent', 'weeks to months', ['Thin or spraying stream', 'Straining to pass urine', 'Urinary retention'], 'Dilatation or meatoplasty; urethroplasty for a stricture'),
    comp('hyp_dehiscence', 'Glans or repair dehiscence', 'routine', 'weeks 1–3', ['Meatus moved back down the shaft', 'Opened glans wings'], 'Redo repair after 6 months'),
    comp('hyp_chordee', 'Residual or recurrent curvature', 'routine', 'months to adolescence', ['Bend on erection'], 'Reassess; correction if significant'),
    CX.woundInfection,
  ],
  followUp: {
    items: [fuCheck('hyp_stream', 'Urinary stream', ['Single, good stream', 'Thin / spraying', 'Straining']), fuCheck('hyp_fistula', 'Fistula', ['None', 'Present']), fuCheck('hyp_meatus', 'Meatus position', ['Tip of the glans', 'Retreated']), fuCheck('hyp_curvature', 'Curvature on erection', ['Straight', 'Residual']), fuCheck('hyp_catheter', 'Catheter / stent draining (early)', ['Draining', 'Blocked', 'Removed'])],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Good single stream without fistula or stenosis at 1 year', 'Ideally reviewed again after puberty'],
  },
  plan: c => {
    const L = P.conditions.hypospadias;
    const proximal = c.is('hyp_ex_meatus', 'Proximal penile', 'Penoscrotal', 'Scrotal', 'Perineal');
    const udt = c.is('hyp_ex_testes', 'One undescended', 'Both undescended / impalpable');
    const m = c.facts.ageMonths;
    const out: TemplateLine[] = [
      problem('hyp', `Hypospadias: ${[c.a('hyp_ex_meatus'), c.a('hyp_ex_chordee') && `curvature ${String(c.a('hyp_ex_chordee')).toLowerCase()}`].filter(Boolean).join(' · ') || 'meatus not documented'}${proximal && udt ? ' — DSD work-up needed' : ''}`, { patient: L.name }),
      proc('hyp_repair', proximal ? 'Proximal hypospadias: staged or one-stage repair with curvature correction (e.g. two-stage graft repair)' : 'Distal hypospadias: one-stage repair (e.g. TIP / Snodgrass)', 'Repair usually at 6–18 months (EAU/ESPU)', { patient: L.options.repair }),
      ...(m == null || m < 24 ? [inv('hyp_fbc', 'Full blood count and genotype before general anaesthesia', 'Pre-anaesthetic baseline', { testId: 'fbc', analytes: ['hb', 'wbc', 'plt'], patient: P.tests.fbc_preop })] : []),
      followUp('hyp_plan', m != null && m < 6 ? 'At about 6 months of age' : 'In 4–6 weeks', 'Surgical planning and consent', m != null && m < 6 ? Math.max(14, Math.round((6 - m) * 30.4)) : 35, { patient: 'A visit to plan the operation' }),
      ...counselAll('hyp', L.counselling),
    ];
    if (proximal && udt) out.push(inv('hyp_dsd', 'Karyotype, pelvic ultrasound and endocrine assessment (17-OHP, electrolytes in the newborn)', 'Proximal hypospadias with undescended testis: disorder of sex development until proven otherwise', { testId: 'hormones', urgency: 'urgent' }), refer('hyp_dsd', 'Paediatric endocrinology / DSD team', 'Proximal hypospadias with undescended testis', { urgency: 'urgent' }));
    else if (udt) out.push(refer('hyp_udt', 'Orchidopexy planning (paediatric surgery / urology)', 'Undescended testis'));
    if (c.is('hyp_circumcised', 'Yes')) out.push(monitor('hyp_circ', 'Already circumcised: preputial tissue unavailable — plan graft / alternative flap'));
    return out;
  },
};

export const OTHER_TEMPLATES: ConditionTemplate[] = [FACIAL_LACERATION, BREAST_HYPERTROPHY, GYNAECOMASTIA, LYMPHOEDEMA, HYPOSPADIAS];
