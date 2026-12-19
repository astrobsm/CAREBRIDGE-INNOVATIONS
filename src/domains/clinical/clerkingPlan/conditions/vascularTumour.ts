/**
 * Skin and soft-tissue malignancy (the general tumour template; pigmented
 * lesions keep their own template), peripheral arterial disease, and venous
 * leg ulcer (split from the generic chronic wound template, which remains
 * the template for a chronic wound of unknown or mixed cause).
 */
import { ULCER_PHASE_OPTIONS } from '../../clerking/woundSites';
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { CX, FU, P, YNU, comp, counselAll, exMulti, exSel, fuAsk, fuCheck, fuMeasure, followUp, inv, monitor, multi, numQ, problem, proc, refer, sel } from './kit';

const area = (c: ConditionContext, p: string) => {
  const l = c.num(`${p}length`), w = c.num(`${p}width`);
  return l && w ? Math.round(l * w * 10) / 10 : null;
};

// ── Skin / soft-tissue malignancy ──────────────────────────────────────────
const MAL_TYPES = ['Squamous cell carcinoma (including Marjolin ulcer)', 'Basal cell carcinoma', 'Melanoma', 'Soft-tissue sarcoma', 'Dermatofibrosarcoma protuberans (DFSP)', 'Kaposi sarcoma', 'Other / not yet known'];

export const MALIGNANCY: ConditionTemplate = {
  id: 'malignancy', label: 'Skin / soft-tissue malignancy', group: 'Skin and soft tissue', prefix: 'mal_',
  synonyms: ['skin cancer', 'squamous cell carcinoma', 'SCC', 'basal cell carcinoma', 'BCC', 'rodent ulcer', "Marjolin's ulcer", 'malignant ulcer', 'sarcoma', 'soft tissue sarcoma', 'soft-tissue sarcoma', 'liposarcoma', 'DFSP', 'dermatofibrosarcoma protuberans', 'skin tumour', 'soft tissue tumour', 'malignancy', 'cutaneous malignancy'],
  complaintIds: [],
  suggestFor: ['skin_lesion', 'lump', 'ulcer_in_scar', 'chronic_ulcer', 'hand_lump', 'face_lump', 'burn_wound_old', 'neurofibromas'],
  history: {
    id: 'cond_malignancy', title: 'Tumour history',
    questions: [
      sel('mal_type', 'Suspected / confirmed tumour', MAL_TYPES),
      sel('mal_status', 'Diagnosis so far', ['Clinical suspicion only', 'Biopsy confirmed', 'Recurrence after previous treatment']),
      sel('mal_duration', 'How long present', ['Under 3 months', '3–12 months', 'Over 1 year']),
      sel('mal_growth', 'Growth', ['Slow (months to years)', 'Rapid (weeks)'], { redFlags: ['Rapid (weeks)'] }),
      multi('mal_background', 'Background', ['Chronic wound / burn scar (Marjolin)', 'Chronic osteomyelitis sinus', 'Sun-exposed skin', 'Albinism', 'Xeroderma pigmentosum', 'HIV / immunosuppression', 'Previous radiotherapy', 'Previous skin cancer', 'None']),
      multi('mal_symptoms', 'Symptoms', ['Bleeding', 'Pain', 'Discharge / smell', 'Numbness / weakness near the tumour', 'Weight loss', 'Bone pain, cough or headache', 'None'], { redFlags: ['Weight loss', 'Bone pain, cough or headache'] }),
      sel('mal_previous', 'Treatment so far', ['None', 'Excision elsewhere', 'Herbal / caustic application', 'Radiotherapy', 'Chemotherapy']),
    ],
  },
  exam: {
    id: 'cond_malignancy_exam', title: 'Tumour examination (TNM-relevant)',
    questions: [
      exSel('mal_ex_site', 'Site', ['Head and neck', 'Trunk', 'Upper limb', 'Hand', 'Lower limb', 'Foot', 'Perineum / genitalia']),
      numQ('mal_ex_size', 'Largest diameter (T)', 'cm'),
      exSel('mal_ex_depth', 'Depth / fixity (T)', ['Superficial, mobile with the skin', 'Deep to the fascia', 'Fixed to muscle / bone', 'Ulcerated / fungating'], { redFlags: ['Deep to the fascia', 'Fixed to muscle / bone'] }),
      exSel('mal_ex_bone', 'Bone invasion suspected', ['No', 'Yes'], { redFlags: ['Yes'] }),
      exSel('mal_ex_nerve', 'Perineural features (numbness / weakness in the territory)', ['None', 'Present'], { redFlags: ['Present'] }),
      exSel('mal_ex_nodes', 'Regional lymph nodes (N)', ['Not palpable', 'Palpable, mobile', 'Palpable, fixed / matted'], { redFlags: ['Palpable, mobile', 'Palpable, fixed / matted'] }),
      exSel('mal_ex_satellites', 'Satellite / in-transit lesions', ['None', 'Present'], { redFlags: ['Present'] }),
      exSel('mal_ex_distant', 'Signs of distant spread (M): hepatomegaly, chest signs, bone tenderness', ['None', 'Present'], { redFlags: ['Present'] }),
      exSel('mal_ex_ecog', 'Performance status (ECOG)', ['0 — fully active', '1 — restricted in strenuous activity', '2 — up and about more than half the day', '3 — limited self-care', '4 — bed-bound']),
    ],
  },
  classification: { name: 'AJCC 8th edition TNM (cutaneous SCC, melanoma, soft-tissue sarcoma by site); BCC / cSCC risk groups (BAD, NCCN)', source: 'Amin MB et al., eds. AJCC Cancer Staging Manual, 8th edition. Springer; 2017. Keohane SG et al. BAD guidelines for the management of people with cutaneous squamous cell carcinoma 2020. Br J Dermatol. 2021;184(3):401-414. Nasr I et al. BAD guidelines for the management of adults with basal cell carcinoma 2021. Br J Dermatol. 2021;185(5):899-920.' },
  sources: [
    'Keohane SG et al. BAD guidelines for the management of people with cutaneous squamous cell carcinoma 2020. Br J Dermatol. 2021;184(3):401-414.',
    'Nasr I et al. BAD guidelines for the management of adults with basal cell carcinoma 2021. Br J Dermatol. 2021;185(5):899-920.',
    'NCCN Clinical Practice Guidelines in Oncology: Squamous Cell Skin Cancer; Basal Cell Skin Cancer; Dermatofibrosarcoma Protuberans; Soft Tissue Sarcoma (current versions).',
    'Dangoor A et al. UK guidelines for the management of soft tissue sarcomas. Clin Sarcoma Res. 2016;6:20.',
    'Amin MB et al. AJCC Cancer Staging Manual, 8th edition (2017).',
  ],
  woundSignals: c => ({ biopsyIndicated: true, largeOrDeep: c.is('mal_ex_depth', 'Ulcerated / fungating', 'Fixed to muscle / bone') }),
  hardRules: c => {
    const size = c.num('mal_ex_size');
    const sarcoma = c.is('mal_type', 'Soft-tissue sarcoma') || ((size ?? 0) > 5 && c.is('mal_ex_depth', 'Deep to the fascia', 'Fixed to muscle / bone')) || (c.is('mal_ex_depth', 'Deep to the fascia') && c.is('mal_growth', 'Rapid (weeks)'));
    return sarcoma ? ['Suspected soft-tissue sarcoma (over 5 cm, deep to the fascia, or growing): imaging and a planned core biopsy with the sarcoma team BEFORE any excision — never "shell out" the lump.'] : [];
  },
  plan: c => {
    const L = P.conditions.malignancy;
    const type = String(c.a('mal_type') ?? '');
    const size = c.num('mal_ex_size');
    const deep = c.is('mal_ex_depth', 'Deep to the fascia', 'Fixed to muscle / bone');
    const sarcoma = type === 'Soft-tissue sarcoma' || ((size ?? 0) > 5 && deep) || (c.is('mal_ex_depth', 'Deep to the fascia') && c.is('mal_growth', 'Rapid (weeks)'));
    const scc = type.startsWith('Squamous');
    const marjolin = c.is('mal_background', 'Chronic wound / burn scar (Marjolin)', 'Chronic osteomyelitis sinus');
    const bcc = type === 'Basal cell carcinoma';
    const dfsp = type.startsWith('Dermatofibrosarcoma');
    const melanoma = type === 'Melanoma';
    const kaposi = type === 'Kaposi sarcoma';
    const confirmed = c.is('mal_status', 'Biopsy confirmed', 'Recurrence after previous treatment');
    const nodes = c.is('mal_ex_nodes', 'Palpable, mobile', 'Palpable, fixed / matted');
    const distant = c.is('mal_ex_distant', 'Present') || c.is('mal_symptoms', 'Weight loss', 'Bone pain, cough or headache');
    const highRiskScc = (scc || marjolin) && ((size ?? 0) >= 2 || deep || marjolin || c.is('mal_ex_nerve', 'Present') || c.is('mal_status', 'Recurrence after previous treatment') || c.is('mal_background', 'HIV / immunosuppression'));
    const out: TemplateLine[] = [
      problem('mal', `${type || 'Skin / soft-tissue tumour'}${marjolin && !scc ? ' (Marjolin ulcer suspected)' : ''}: ${[c.a('mal_ex_site'), size != null ? `${size} cm` : null, c.a('mal_ex_depth'), nodes ? 'palpable nodes' : 'nodes not palpable', distant ? 'possible distant spread' : null, c.a('mal_status')].filter(Boolean).join(' · ')}`,
        { patient: L.name, urgency: sarcoma || nodes || distant || highRiskScc ? 'soon' : 'routine' }),
      refer('mal_mdt', 'Tumour board / skin cancer MDT: histology, staging and treatment plan (surgery, radiotherapy, systemic therapy)', 'Every confirmed skin or soft-tissue cancer', { urgency: sarcoma || nodes || distant ? 'soon' : 'routine', patient: L.options.mdt }),
      ...counselAll('mal', L.counselling),
      monitor('mal_photo', 'Photograph and measure the tumour (and nodes) at each visit'),
    ];
    if (melanoma) out.push(refer('mal_pigmented', 'Melanoma: use the Pigmented lesion template for excision biopsy, Breslow-based margins and sentinel node decisions', 'Melanoma has its own pathway (NICE NG14)'));
    if (!confirmed) {
      if (sarcoma) out.push(
        inv('mal_mri', 'MRI of the primary (ultrasound first if MRI is not available) BEFORE biopsy', 'Suspected soft-tissue sarcoma: imaging plans the biopsy and the excision', { testId: 'mri', urgency: 'soon' }),
        proc('mal_core', 'Image-guided core needle biopsy along the line of the future excision, planned with the sarcoma surgeon (no excision biopsy, no open biopsy across compartments)', 'UK sarcoma guidelines (Dangoor 2016)', { urgency: 'soon', patient: L.options.biopsy }),
      );
      else if (melanoma) { /* biopsy per the pigmented lesion template */ }
      else out.push(proc('mal_biopsy', marjolin || (size ?? 0) > 2 ? 'Incisional / punch biopsy from the edge and the most abnormal area (several sites for a large Marjolin ulcer), avoiding necrotic centre' : 'Excision biopsy with a narrow margin, or punch / incisional biopsy if excision would need reconstruction',
        dfsp ? 'DFSP: deep incisional biopsy including subcutaneous fat' : 'Histological diagnosis before definitive surgery', { urgency: 'soon', patient: L.options.biopsy, procedureReviewModuleId: 'skin_tumour_excision' }));
      out.push(inv('mal_histo', `Histopathology${sarcoma ? ' (sarcoma pathologist: subtype, grade)' : scc || marjolin ? ' (differentiation, depth in mm, perineural invasion, margins)' : ''}`, 'Diagnosis and risk group', { testId: 'biopsy', urgency: 'soon' }));
      out.push(followUp('mal_histo', 'In 2 weeks', 'Histology result and definitive plan', 14, { patient: 'A visit for the laboratory result' }));
    }
    if (nodes) out.push(inv('mal_nodes', 'Ultrasound of the regional nodes with FNA / core biopsy', 'Palpable regional nodes (N)', { testId: 'ultrasound', urgency: 'soon' }));
    if (marjolin && c.is('mal_ex_site', 'Upper limb', 'Lower limb', 'Hand', 'Foot')) out.push(inv('mal_bone_xray', 'X-ray of the underlying bone (MRI if available) for invasion', 'Marjolin ulcer on a limb', { testId: 'xray', urgency: 'soon' }));
    if (sarcoma || nodes || distant || highRiskScc && ((size ?? 0) >= 4 || c.is('mal_ex_bone', 'Yes'))) out.push(inv('mal_staging', sarcoma ? 'CT chest (lung metastases) before definitive surgery; CT abdomen / pelvis for myxoid liposarcoma or as advised' : 'Staging CT (neck / chest / abdomen / pelvis as appropriate) for nodal or distant disease', sarcoma ? 'Sarcoma staging' : 'High-risk SCC / nodal disease (AJCC 8th)', { testId: 'ct', urgency: 'soon' }));
    if (scc || marjolin) out.push(proc('mal_scc_wle', `Excision with a ${highRiskScc ? '6 mm (high-risk; 10 mm if very high-risk)' : '4 mm (low-risk)'} clinical margin${marjolin ? '; Marjolin ulcer: wide excision with about 2 cm margins and histological confirmation of clear peripheral and deep margins before reconstruction; amputation considered if bone or joint is invaded; regional nodal assessment (examination ± ultrasound / FNA) and MDT discussion' : ''}; reconstruct with graft or flap once margins are clear`, 'BAD 2020 cSCC guideline', { procedureReviewModuleId: 'skin_tumour_excision', patient: L.options.excision }));
    if (bcc) out.push(proc('mal_bcc', 'Excision with a 4 mm margin for a well-defined BCC under 2 cm; 5 mm or more (or margin-controlled / Mohs surgery where available) for high-risk BCC (morphoeic, recurrent, central face, over 2 cm)', 'BAD 2021 BCC guideline', { procedureReviewModuleId: 'skin_tumour_excision', patient: L.options.excision }));
    if (dfsp) out.push(proc('mal_dfsp', 'Wide local excision with 2–3 cm margins including the deep fascia, or margin-controlled (Mohs / slow Mohs) surgery; reconstruct after clear margins', 'NCCN DFSP', { procedureReviewModuleId: 'soft_tissue_lesion_excision', patient: L.options.excision }));
    if (sarcoma && confirmed) out.push(proc('mal_sarcoma_wle', 'Wide excision with a clear (R0) margin by the sarcoma surgeon, with radiotherapy as advised by the MDT; reconstruction (often a flap)', 'Soft-tissue sarcoma (Dangoor 2016)', { procedureReviewModuleId: 'soft_tissue_lesion_excision', patient: L.options.excision }));
    if (nodes && confirmed && !sarcoma) out.push(proc('mal_lnd', 'Therapeutic lymph node dissection if node disease is confirmed; adjuvant radiotherapy as advised by the MDT', 'Confirmed nodal metastasis', { patient: L.options.nodes }));
    if (kaposi) out.push(inv('mal_hiv', 'HIV test with consent, CD4 count and viral load; antiretroviral therapy is the first treatment for AIDS-related Kaposi sarcoma', 'Kaposi sarcoma', { testId: 'hiv', urgency: 'soon' }));
    if (c.is('mal_background', 'Albinism', 'Xeroderma pigmentosum')) out.push(refer('mal_surveillance', 'Albinism / xeroderma pigmentosum: skin surveillance every 3–6 months, sun-protection support', 'Very high skin-cancer risk'));
    if (c.is('mal_previous', 'Herbal / caustic application')) out.push(monitor('mal_caustic', 'Previous caustic / herbal treatment: expect distorted margins and secondary infection; biopsy deeper'));
    out.push(followUp('mal_surveillance', 'After treatment', 'Surveillance: scar, skin and nodes every 3–6 months for 2 years (high-risk cSCC / sarcoma), then 6–12-monthly to 5 years', 90, { patient: 'Regular checks of the scar, the skin and the lymph glands' }));
    return out;
  },
  anticipatedComplications: [
    CX.woundInfection,
    CX.marginInvolved,
    CX.graftLoss,
    comp('local_recurrence', 'Local recurrence / in-transit metastasis', 'urgent', 'months to years (most in the first 2 years)', ['New nodule, ulcer or induration at or near the scar'], 'Biopsy; restage; tumour board'),
    comp('nodal_metastasis', 'Regional nodal metastasis', 'urgent', 'months to years', ['New palpable node in the draining basin'], 'Ultrasound ± FNA; staging CT; tumour board'),
    comp('distant_metastasis', 'Distant metastasis', 'urgent', 'months to years', ['Cough, haemoptysis, bone pain, headache, weight loss', 'Hepatomegaly'], 'Staging imaging; oncology'),
    comp('post_lnd_lymphoedema', 'Lymphoedema / seroma after lymph node dissection', 'routine', 'weeks to months', ['Swelling of the limb', 'Fluid collection in the axilla / groin'], 'Aspirate seroma; compression, skin care; Lymphoedema template'),
    comp('radiotherapy_skin', 'Radiotherapy skin reaction / breakdown', 'routine', 'during and weeks after radiotherapy', ['Moist desquamation', 'Ulceration in the field'], 'Skin care per radiotherapy team; late: radiation ulcer may need a flap'),
  ],
  followUp: {
    items: [FU.histology, fuCheck('mal_margins', 'Margins (deep and peripheral)', ['Clear at the recommended margin', 'Close', 'Involved', 'Awaited']), FU.scarRecurrence, FU.nodes, fuCheck('mal_mdt_done', 'Discussed at tumour board / MDT', ['Yes', 'Booked', 'No']), fuCheck('mal_skin_check', 'Full skin examination for new lesions', ['No new lesion', 'New suspicious lesion', 'Not done']), FU.weight, FU.sutures],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Low-risk BCC / cSCC with clear margins: discharge after the wound has healed, with self-examination advice (high-risk: surveillance for 2–5 years)', 'Sarcoma, DFSP, high-risk SCC: 5 years of surveillance per MDT'],
  },
};

// ── Peripheral arterial disease ────────────────────────────────────────────
const PAD_SYMPTOMS = ['Asymptomatic (found on examination)', 'Claudication (calf / thigh / buttock pain on walking, relieved by rest)', 'Rest pain (night pain, eased by hanging the leg down)', 'Tissue loss (ulcer / gangrene)'];

/** Fontaine stage from the presentation and claudication distance. */
export function fontaine(symptom: string | undefined, distanceM: number | null): string | null {
  if (!symptom) return null;
  if (symptom === PAD_SYMPTOMS[0]) return 'I';
  if (symptom === PAD_SYMPTOMS[1]) return distanceM == null ? 'II' : distanceM > 200 ? 'IIa' : 'IIb';
  if (symptom === PAD_SYMPTOMS[2]) return 'III';
  if (symptom === PAD_SYMPTOMS[3]) return 'IV';
  return null;
}

export const PERIPHERAL_ARTERIAL_DISEASE: ConditionTemplate = {
  id: 'peripheral_arterial_disease', label: 'Peripheral arterial disease', group: 'Limb', prefix: 'pad_',
  synonyms: ['peripheral arterial disease', 'PAD', 'peripheral vascular disease', 'PVD', 'claudication', 'intermittent claudication', 'critical limb ischaemia', 'chronic limb-threatening ischaemia', 'CLTI', 'arterial ulcer', 'ischaemic ulcer', 'rest pain'],
  complaintIds: ['claudication'],
  suggestFor: ['cold_limb', 'gangrene', 'foot_ulcer', 'leg_ulcer', 'chronic_ulcer'],
  history: {
    id: 'cond_pad', title: 'Arterial history',
    questions: [
      sel('pad_symptom', 'Presentation', PAD_SYMPTOMS, { redFlags: [PAD_SYMPTOMS[2], PAD_SYMPTOMS[3]] }),
      numQ('pad_distance', 'Claudication distance', 'm'),
      sel('pad_acute', 'Sudden (hours to days) pain, pallor, coldness, numbness or weakness of the limb', YNU, { redFlags: ['Yes'] }),
      multi('pad_risk', 'Cardiovascular risk factors', ['Current smoker', 'Ex-smoker', 'Diabetes', 'Hypertension', 'High cholesterol', 'Chronic kidney disease', 'Previous stroke / heart attack / angina', 'None']),
      multi('pad_meds', 'Current cardiovascular medicines', ['Antiplatelet (aspirin / clopidogrel)', 'Statin', 'Antihypertensive', 'Anticoagulant', 'None']),
      sel('pad_previous', 'Previous revascularisation or amputation', ['None', 'Angioplasty / stent', 'Bypass', 'Minor amputation', 'Major amputation']),
    ],
  },
  exam: {
    id: 'cond_pad_exam', title: 'Arterial examination',
    questions: [
      exMulti('pad_ex_pulses', 'Palpable pulses (affected leg)', ['Femoral', 'Popliteal', 'Dorsalis pedis', 'Posterior tibial', 'None palpable']),
      numQ('pad_ex_abpi', 'ABPI (affected leg)', ''),
      exSel('pad_ex_abpi_reliable', 'ABPI reliability', ['Reliable', 'Incompressible / falsely high (calcified vessels: diabetes, CKD, ABPI over 1.3)', 'Not measured']),
      numQ('pad_ex_toe', 'Toe pressure (if available)', 'mmHg'),
      exSel('pad_ex_doppler', 'Pedal Doppler waveform', ['Triphasic', 'Biphasic', 'Monophasic', 'Absent'], { redFlags: ['Absent'] }),
      exMulti('pad_ex_skin', 'Limb', ['Normal', 'Shiny, hairless skin', 'Cool foot', 'Capillary refill over 2 s', 'Buerger test positive (pallor on elevation, rubor on dependency)']),
      exSel('pad_ex_tissue', 'Tissue loss', ['None', 'Ulcer', 'Dry gangrene', 'Wet gangrene / infection'], { redFlags: ['Wet gangrene / infection'] }),
      exSel('pad_ex_wifi_w', 'WIfI — Wound', ['0 — no ulcer, no gangrene', '1 — small shallow ulcer, no exposed bone', '2 — deeper ulcer with exposed bone / joint / tendon, or gangrene of the digits', '3 — extensive deep ulcer or gangrene of the forefoot / midfoot / heel']),
      exSel('pad_ex_wifi_i', 'WIfI — Ischaemia', ['0 — ABPI 0.80 or more / toe pressure 60 mmHg or more', '1 — ABPI 0.60–0.79 / toe pressure 40–59', '2 — ABPI 0.40–0.59 / toe pressure 30–39', '3 — ABPI under 0.40 / toe pressure under 30']),
      exSel('pad_ex_wifi_fi', 'WIfI — foot Infection', ['0 — none', '1 — mild (skin, erythema 0.5–2 cm)', '2 — moderate (over 2 cm or deeper)', '3 — severe (systemic features)']),
    ],
  },
  classification: { name: 'Fontaine and Rutherford classifications; SVS WIfI (Wound, Ischaemia, foot Infection) for limbs with tissue loss', source: 'Mills JL Sr et al. The Society for Vascular Surgery lower extremity threatened limb classification system: risk stratification based on Wound, Ischemia, and foot Infection (WIfI). J Vasc Surg. 2014;59(1):220-234. Rutherford RB et al. J Vasc Surg. 1997;26(3):517-538.' },
  sources: [
    'Nordanstig J et al. ESVS 2024 Clinical Practice Guidelines on the management of asymptomatic lower limb peripheral arterial disease and intermittent claudication. Eur J Vasc Endovasc Surg. 2024;67(1):9-96.',
    'Conte MS et al. Global Vascular Guidelines on the management of chronic limb-threatening ischemia. Eur J Vasc Endovasc Surg. 2019;58(1S):S1-S109.',
    'NICE CG147. Peripheral arterial disease: diagnosis and management (2012, updated 2020).',
    'Mills JL Sr et al. J Vasc Surg. 2014;59(1):220-234 (WIfI).',
    'IWGDF/ESVS/SVS. Guidelines on peripheral artery disease in people with diabetes and a foot ulcer (2023).',
  ],
  woundSignals: c => ({ legOrFootUlcer: c.is('pad_ex_tissue', 'Ulcer', 'Dry gangrene', 'Wet gangrene / infection'), infected: c.is('pad_ex_tissue', 'Wet gangrene / infection') }),
  hardRules: c => {
    const out = [
      'Compression by ABPI (ESVS): full compression at ABPI 0.8 or more; reduced / modified compression (about 20–30 mmHg) only under specialist supervision at ABPI 0.5–0.8; no compression below 0.5, with chronic limb-threatening ischaemia, or before the ABPI is known.',
      'No sharp debridement of dry ischaemic necrosis before vascular assessment: keep it dry and protected.',
    ];
    if (c.facts.diabetes || c.facts.ckd || c.is('pad_ex_abpi_reliable', 'Incompressible / falsely high (calcified vessels: diabetes, CKD, ABPI over 1.3)')) out.push('ABPI may be falsely high with calcified vessels (diabetes, CKD, ABPI over 1.3): use toe pressure / toe-brachial index before compression.');
    if (c.is('pad_acute', 'Yes')) out.push('Acute limb ischaemia is an emergency: same-hour vascular referral; do not wait for tests.');
    return out;
  },
  plan: c => {
    const L = P.conditions.peripheral_arterial_disease;
    const symptom = c.a('pad_symptom') as string | undefined;
    const st = fontaine(symptom, c.num('pad_distance'));
    const abpi = c.num('pad_ex_abpi');
    const toe = c.num('pad_ex_toe');
    const calcified = c.facts.diabetes || c.facts.ckd || c.is('pad_ex_abpi_reliable', 'Incompressible / falsely high (calcified vessels: diabetes, CKD, ABPI over 1.3)') || (abpi != null && abpi > 1.3);
    const acute = c.is('pad_acute', 'Yes');
    const clti = st === 'III' || st === 'IV' || (toe != null && toe < 30) || (abpi != null && abpi < 0.4);
    const wet = c.is('pad_ex_tissue', 'Wet gangrene / infection');
    const dry = c.is('pad_ex_tissue', 'Dry gangrene');
    const child = c.facts.isChild;
    const wifi = ['w', 'i', 'fi'].map(k => String(c.a(`pad_ex_wifi_${k}`) ?? '').split(' —')[0]).filter(x => x && x !== 'Not examined');
    const smoker = c.is('pad_risk', 'Current smoker') || c.facts.smoker;
    const out: TemplateLine[] = [
      problem('pad', `Peripheral arterial disease: ${[st ? `Fontaine ${st}` : null, abpi != null ? `ABPI ${abpi}${calcified ? ' (may be falsely high)' : ''}` : 'ABPI not measured', toe != null ? `toe pressure ${toe} mmHg` : null, wifi.length === 3 ? `WIfI W${wifi[0]} I${wifi[1]} fI${wifi[2]}` : null, clti ? 'CHRONIC LIMB-THREATENING ISCHAEMIA' : null, acute ? 'ACUTE ISCHAEMIA?' : null].filter(Boolean).join(' · ')}`,
        { patient: L.name, urgency: acute || clti || wet ? 'urgent' : 'routine' }),
      monitor('pad_feet', 'Foot inspection at every visit; ABPI and symptoms reviewed at least yearly'),
      ...counselAll('pad', L.counselling),
    ];
    if (acute) out.push(refer('pad_acute', 'EMERGENCY vascular referral (same hour): heparin per guideline unless contraindicated; revascularisation within hours', 'Sudden pain, pallor, pulselessness, paraesthesia or paralysis', { urgency: 'urgent' }));
    if (abpi == null) out.push(inv('pad_abpi', 'ABPI (hand-held Doppler) both legs', 'Diagnosis and severity of PAD (NICE CG147)', { testId: 'abpi', urgency: clti ? 'urgent' : 'soon' }));
    if (calcified) out.push(inv('pad_toe', 'Toe pressures / toe-brachial index and Doppler waveforms (TcPO2 if available)', 'Calcified vessels make the ABPI unreliable (diabetes, CKD, ABPI over 1.3)', { testId: 'abpi', urgency: clti ? 'urgent' : 'soon' }));
    out.push(inv('pad_duplex', `Arterial duplex ultrasound${clti || acute ? '; CT / MR / catheter angiography to plan revascularisation' : ' if revascularisation is being considered'}`, 'Anatomy for revascularisation', { testId: 'duplex', urgency: clti ? 'urgent' : 'routine' }));
    out.push(inv('pad_risk_bloods', 'Lipid profile, HbA1c / glucose, U&E (eGFR), FBC', 'Cardiovascular risk assessment', { testId: 'glucose_hba1c', analytes: ['glucose', 'hba1c', 'creatinine'] }));
    out.push(refer('pad_vascular', clti ? 'Vascular surgery URGENTLY: chronic limb-threatening ischaemia — imaging and revascularisation (endovascular or bypass) by a vascular team' : 'Vascular surgery: if claudication limits life despite risk-factor control and supervised exercise, or the diagnosis is uncertain',
      clti ? 'Rest pain / tissue loss / toe pressure under 30 mmHg (GVG 2019)' : 'ESVS 2024 / NICE CG147', { urgency: clti ? 'urgent' : 'routine', patient: L.options.revascularisation }));
    if (st?.startsWith('II')) out.push(proc('pad_exercise', 'Supervised exercise therapy (about 2 hours a week for 3 months, walking to near-maximal pain) — or structured home walking if no supervised programme', 'First-line treatment for claudication (ESVS 2024; NICE CG147)', { patient: L.options.exercise }));
    if (smoker) out.push(refer('pad_smoking', 'Smoking cessation: very brief advice, pharmacotherapy (NRT / varenicline) and follow-up', 'Smoking is the strongest modifiable risk factor for PAD progression and amputation'));
    const notOn = (m: string) => !c.is('pad_meds', m);
    if (notOn('Antiplatelet (aspirin / clopidogrel)')) out.push({ id: 'med:pad_antiplatelet', section: 'medications', text: 'Clopidogrel 75 mg once daily (or aspirin 75 mg once daily) for symptomatic PAD', why: 'Reduces heart attack, stroke and cardiovascular death (NICE CG147 / TA210; ESVS 2024)',
      medication: { drug: 'Clopidogrel', dose: '75 mg', route: 'oral', frequency: 'once daily', duration: 'long term', cautions: ['Check bleeding risk and other antithrombotics.', ...(c.is('pad_meds', 'Anticoagulant') ? ['Already anticoagulated: discuss with the prescriber before adding an antiplatelet.'] : [])] },
      withheld: child ? 'Child: not indicated without specialist advice' : st === 'I' ? 'Asymptomatic PAD: antiplatelet not routinely recommended unless other cardiovascular disease (ESVS 2024)' : undefined, patient: L.options.medicines });
    if (notOn('Statin')) out.push({ id: 'med:pad_statin', section: 'medications', text: 'High-intensity statin: atorvastatin 80 mg once daily (lower dose if CKD or interactions)', why: 'Secondary prevention in PAD (NICE NG238 / CG147; ESVS 2024)',
      medication: { drug: 'Atorvastatin', dose: c.facts.ckd ? '20 mg (CKD: start low, titrate)' : '80 mg', route: 'oral', frequency: 'once daily (night)', duration: 'long term', cautions: ['Baseline liver tests and lipids; review at 3 months.', 'Not in pregnancy or breastfeeding.'] },
      withheld: child ? 'Child: not indicated without specialist advice' : c.facts.pregnancy === 'confirmed' || c.facts.pregnancy === 'possible' ? 'Pregnancy: statins are contraindicated' : undefined });
    if (abpi != null || clti) out.push(monitor('pad_compression', clti || (abpi != null && abpi < 0.5) ? 'No compression (ABPI under 0.5 or chronic limb-threatening ischaemia)' : abpi != null && abpi < 0.8 ? 'Compression only reduced / modified (about 20–30 mmHg) and only under specialist supervision (ABPI 0.5–0.8)' : 'Compression not limited by arterial status (ABPI 0.8 or more)' + (calcified ? ', but confirm with toe pressure / TBI (calcified vessels)' : '')));
    out.push(monitor('pad_bp_glucose', 'Blood pressure target under 140/90 (under 130/80 if diabetes, as tolerated) and glycaemic control (HbA1c individualised)'));
    if (dry) out.push(proc('pad_dry', 'Dry gangrene: keep dry and protected (dry dressing, off-loading); NO sharp debridement before vascular assessment; demarcation and amputation planned with the vascular team', 'Debriding dry ischaemic tissue enlarges the wound (GVG 2019)', { urgency: 'soon' }));
    if (wet) out.push(proc('pad_wet', 'Wet gangrene / infection in an ischaemic foot: urgent source control (drainage, guillotine amputation of the infected part) with IV antibiotics, then revascularisation and definitive surgery', 'Infection plus ischaemia threatens the limb and life', { urgency: 'urgent', procedureReviewModuleId: 'lower_limb_amputation' }));
    if (c.is('pad_ex_tissue', 'Ulcer')) out.push(proc('pad_ulcer', 'Arterial ulcer: gentle cleansing, non-adherent dressing, protect from pressure; no compression; healing depends on revascularisation', 'Ischaemic ulcer', { procedureReviewModuleId: 'wound_care_review' }));
    out.push(followUp('pad_review', clti ? 'Within 1 week' : 'In 3 months', clti ? 'Vascular plan, wound and pain review' : 'Exercise, risk factors and symptoms review', clti ? 7 : 90, { patient: 'A check of your legs, blood flow and medicines' }));
    return out;
  },
  anticipatedComplications: [
    CX.acuteLimbIschaemia,
    CX.clti,
    comp('pad_ulcer_infection', 'Infected ischaemic ulcer / wet gangrene', 'emergency', 'any time', ['Spreading redness, swelling, pus or smell', 'Fever, rising glucose'], 'Urgent source control, IV antibiotics and vascular team'),
    comp('revasc_complication', 'Graft / stent occlusion or groin wound complication after revascularisation', 'urgent', 'weeks 1–12', ['Return of rest pain or claudication', 'Loss of a previously palpable pulse', 'Groin swelling or discharge'], 'Urgent duplex and vascular review'),
    CX.stumpBreakdown,
    comp('cardiovascular_event', 'Myocardial infarction or stroke', 'emergency', 'any time', ['Chest pain, breathlessness', 'Face / arm weakness, speech change'], 'Emergency pathway; optimise antiplatelet, statin, BP and smoking'),
    comp('antiplatelet_bleeding', 'Bleeding on antiplatelet therapy', 'urgent', 'any time', ['Black stools, vomiting blood', 'Unusual bruising'], 'Review the antithrombotic; GI protection if risk'),
  ],
  followUp: {
    items: [fuMeasure('claudication_distance', 'Claudication distance', 'm'), fuAsk('rest_pain', 'Rest / night pain', ['None', 'Present']), FU.abpi, fuMeasure('toe_pressure', 'Toe pressure', 'mmHg'), FU.footPulses, fuCheck('pad_tissue', 'Tissue loss', ['None', 'Ulcer', 'Gangrene']), fuCheck('smoking_status', 'Smoking', ['Never', 'Stopped', 'Still smoking']), fuCheck('cv_medicines', 'On antiplatelet and statin', ['Both', 'One', 'Neither']), fuMeasure('bp_systolic', 'Blood pressure (systolic)', 'mmHg'), FU.hba1c],
    reviewIntervalDays: 90,
    dischargeCriteria: ['Long-term cardiovascular condition: hand over risk-factor management to primary care / medicine once stable, with yearly foot and ABPI review', 'Return at once with rest pain, a new wound or sudden limb symptoms'],
  },
};

// ── Venous leg ulcer ───────────────────────────────────────────────────────
const CEAP_C = ['C2 — varicose veins', 'C3 — oedema', 'C4a — pigmentation / eczema', 'C4b — lipodermatosclerosis / atrophie blanche', 'C4c — corona phlebectatica', 'C5 — healed venous ulcer', 'C6 — active venous ulcer', 'C6r — recurrent active venous ulcer'];

export const VENOUS_LEG_ULCER: ConditionTemplate = {
  id: 'venous_leg_ulcer', label: 'Venous leg ulcer', group: 'Wounds', prefix: 'vlu_',
  synonyms: ['venous ulcer', 'venous leg ulcer', 'VLU', 'varicose ulcer', 'stasis ulcer', 'venous stasis ulcer', 'gravitational ulcer'],
  complaintIds: [],
  suggestFor: ['leg_ulcer', 'chronic_ulcer', 'varicose_veins', 'leg_swelling'],
  woundProtocol: true,
  history: {
    id: 'cond_venous_leg_ulcer', title: 'Venous ulcer history',
    questions: [
      sel('vlu_duration', 'How long has it been open', ['Under 6 weeks', '6 weeks–3 months', '3–12 months', 'Over 1 year']),
      sel('vlu_previous', 'Previous ulcers on this leg', ['None', 'Healed before, now recurred', 'Several recurrences']),
      multi('vlu_venous', 'Venous features', ['Varicose veins', 'Previous DVT / leg fracture', 'Ankle swelling by evening', 'Long hours standing', 'Several pregnancies', 'Obesity', 'None']),
      multi('vlu_arterial', 'Arterial features (mixed ulcer?)', ['Calf pain on walking', 'Rest / night pain', 'Smoker', 'Diabetes', 'None'], { redFlags: ['Rest / night pain'] }),
      sel('vlu_compression_before', 'Compression used before', ['Never', 'Bandages', 'Stockings', 'Could not tolerate it']),
      sel('vlu_mobility', 'Walking and ankle movement', ['Walks normally', 'Limited / shuffling', 'Stiff or fixed ankle', 'Chair / bed-bound']),
    ],
  },
  exam: {
    id: 'cond_venous_leg_ulcer_exam', title: 'Venous ulcer examination',
    questions: [
      numQ('vlu_ex_length', 'Length', 'cm'), numQ('vlu_ex_width', 'Width', 'cm'), numQ('vlu_ex_depth', 'Depth', 'cm'),
      exSel('vlu_ex_site', 'Site', ['Gaiter area, medial', 'Gaiter area, lateral', 'Circumferential', 'Foot or above the gaiter (atypical for venous)']),
      exSel('vlu_ex_side', 'Side', ['Left', 'Right']),
      exSel('vlu_ex_phase', 'Clinical phase', ULCER_PHASE_OPTIONS),
      exSel('vlu_ex_ceap', 'CEAP clinical class', CEAP_C),
      exSel('vlu_ex_tissue', 'Wound bed', ['Granulation (red)', 'Slough (yellow)', 'Necrotic (black)', 'Epithelialising (pink)', 'Mixed']),
      exSel('vlu_ex_exudate', 'Exudate', ['None / low', 'Moderate', 'Heavy']),
      exSel('vlu_ex_edge', 'Edge', ['Flat / sloping', 'Rolled / heaped / everted', 'Undermined / purple']),
      exMulti('vlu_ex_infection', 'Signs of infection', ['None', 'Spreading redness over 2 cm', 'Warmth / swelling', 'Pus', 'Offensive smell', 'Increasing pain'], { redFlags: ['Spreading redness over 2 cm', 'Pus'] }),
      exMulti('vlu_ex_skin', 'Surrounding skin', ['Haemosiderin staining', 'Venous eczema', 'Lipodermatosclerosis', 'Atrophie blanche', 'Maceration', 'Normal']),
      exSel('vlu_ex_pulses', 'Foot pulses', ['Both palpable', 'Weak / one absent', 'Both absent'], { redFlags: ['Both absent'] }),
      numQ('vlu_ex_abpi', 'ABPI (affected leg)', ''),
    ],
  },
  classification: { name: 'CEAP classification (2020 revision)', source: 'Lurie F, Passman M, Meisner M, et al. The 2020 update of the CEAP classification system and reporting standards. J Vasc Surg Venous Lymphat Disord. 2020;8(3):342-352.' },
  sources: [
    'De Maeseneer MG et al. ESVS 2022 Clinical Practice Guidelines on the management of chronic venous disease of the lower limbs. Eur J Vasc Endovasc Surg. 2022;63(2):184-267.',
    'Gohel MS et al. A randomized trial of early endovenous ablation in venous ulceration (EVRA). N Engl J Med. 2018;378(22):2105-2114.',
    'SIGN 120. Management of chronic venous leg ulcers (2010).',
    'NICE CG168. Varicose veins: diagnosis and management (2013).',
    'Lurie F et al. J Vasc Surg Venous Lymphat Disord. 2020;8(3):342-352 (CEAP 2020).',
    'AstroHEALTH Wound Clinic Protocol (26 Nov 2026).',
  ],
  woundSignals: c => {
    const a = area(c, 'vlu_ex_');
    return {
      infected: c.is('vlu_ex_infection', 'Spreading redness over 2 cm', 'Warmth / swelling', 'Pus', 'Offensive smell', 'Increasing pain'),
      legOrFootUlcer: true, venousSuspected: true,
      biopsyIndicated: c.is('vlu_duration', '3–12 months', 'Over 1 year') || c.is('vlu_ex_edge', 'Rolled / heaped / everted') || c.is('vlu_ex_site', 'Foot or above the gaiter (atypical for venous)'),
      largeExudingWound: c.is('vlu_ex_exudate', 'Heavy') || (a != null && a >= 25),
      largeOrDeep: (a != null && a >= 25) || (c.num('vlu_ex_depth') ?? 0) >= 1,
    };
  },
  hardRules: () => [
    'ABPI before compression: no compression until arterial disease has been assessed.',
    'Compression by ABPI (ESVS): full compression at ABPI 0.8 or more; reduced / modified compression (about 20–30 mmHg) only under specialist supervision at ABPI 0.5–0.8; no compression below 0.5, with chronic limb-threatening ischaemia, or before the ABPI is known.',
    'ABPI may be falsely high with calcified vessels (diabetes, CKD, ABPI over 1.3): use toe pressure / toe-brachial index before compression.',
  ],
  plan: c => {
    const L = P.conditions.venous_leg_ulcer;
    const a = area(c, 'vlu_ex_');
    const abpi = c.num('vlu_ex_abpi');
    const arterialFeatures = c.is('vlu_arterial', 'Rest / night pain') || c.is('vlu_ex_pulses', 'Both absent');
    const atypical = c.is('vlu_ex_site', 'Foot or above the gaiter (atypical for venous)') || c.is('vlu_ex_edge', 'Rolled / heaped / everted', 'Undermined / purple');
    const infected = c.is('vlu_ex_infection', 'Spreading redness over 2 cm', 'Pus');
    const recurrent = c.is('vlu_previous', 'Healed before, now recurred', 'Several recurrences') || c.is('vlu_ex_ceap', 'C6r — recurrent active venous ulcer');
    const calcified = c.facts.diabetes || c.facts.ckd || (abpi != null && abpi > 1.3);
    const compressionText = abpi == null ? null
      : abpi < 0.5 ? 'NO compression (ABPI under 0.5: severe arterial disease) — urgent vascular referral'
      : abpi < 0.8 ? 'Reduced / modified compression (about 20–30 mmHg) ONLY under specialist (vascular) supervision (ABPI 0.5–0.79: mixed arterial / venous disease)'
      : abpi > 1.3 ? 'ABPI over 1.3 is unreliable (calcified vessels): toe pressure / toe-brachial index before compression'
      : `Full compression (about 40 mmHg at the ankle): multilayer / multicomponent bandage system, or a two-layer ulcer hosiery kit; reapply weekly (more often with heavy exudate)${calcified ? '. Diabetes / CKD: ABPI may be falsely high — confirm with toe pressure / TBI' : ''}`;
    const out: TemplateLine[] = [
      problem('vlu', `Venous leg ulcer: ${[c.a('vlu_ex_ceap') ? String(c.a('vlu_ex_ceap')).split(' —')[0] : 'C6', c.a('vlu_duration'), a ? `${a} cm² (baseline)` : 'baseline area not measured', abpi != null ? `ABPI ${abpi}` : 'ABPI not yet measured', recurrent ? 'recurrent' : null].filter(Boolean).join(' · ')}`, { patient: L.name, urgency: infected || (abpi != null && abpi < 0.5) ? 'soon' : 'routine' }),
      proc('vlu_wound', 'Cleanse, debride slough, simple non-adherent dressing under compression; treat venous eczema with an emollient / topical steroid (avoid sensitising topicals)', 'Wound bed preparation (SIGN 120)', { procedureReviewModuleId: 'wound_care_review' }),
      inv('vlu_duplex', 'Venous duplex ultrasound (superficial and deep reflux / obstruction)', 'Plans venous intervention (ESVS 2022)', { testId: 'duplex', urgency: 'soon' }),
      refer('vlu_vascular', 'Vascular / venous service: early endovenous ablation of superficial reflux (speeds healing and reduces recurrence — EVRA trial)', 'ESVS 2022; NICE CG168: refer every venous leg ulcer', { urgency: 'soon', patient: L.options.veinTreatment }),
      proc('vlu_elevation', 'Leg elevation above heart level when resting; walking and calf-muscle (ankle pump) exercises; weight management', 'Calf-muscle pump and oedema control'),
      monitor('vlu_measure', 'Measure and photograph the ulcer at every visit; expect 40% area reduction by 4 weeks; reassess the diagnosis and biopsy if not healing by 12 weeks'),
      followUp('vlu_weekly', 'Weekly', 'Compression reapplication and wound review', 7, { patient: 'A bandage change and a check of the ulcer' }),
      ...counselAll('vlu', L.counselling),
    ];
    if (abpi == null) out.push(inv('vlu_abpi', 'ABPI both legs BEFORE any compression', 'Protocol and ESVS 2022: exclude arterial disease first', { testId: 'abpi', urgency: 'soon' }));
    out.push(proc('vlu_compression', compressionText ?? 'Compression waits for the ABPI', abpi == null ? 'ABPI not yet measured' : `ABPI ${abpi}`, {
      patient: abpi != null && abpi >= 0.8 && abpi <= 1.3 && !arterialFeatures ? L.options.compression : undefined,
      withheld: abpi == null ? 'ABPI not yet measured: no compression until it is' : abpi < 0.5 ? 'ABPI below 0.5: compression contraindicated' : abpi < 0.8 ? 'ABPI 0.5–0.8: reduced compression only under specialist supervision' : abpi > 1.3 ? 'ABPI unreliable: toe pressure / TBI first' : arterialFeatures ? 'Arterial features despite the ABPI: vascular assessment first' : undefined,
      urgency: abpi != null && abpi < 0.5 ? 'urgent' : undefined,
    }));
    if ((abpi != null && abpi < 0.8) || arterialFeatures) out.push(refer('vlu_arterial', 'Vascular surgery: arterial assessment (duplex / angiography); manage as a mixed ulcer', 'ABPI below 0.8, rest pain or absent pulses', { urgency: abpi != null && abpi < 0.5 ? 'urgent' : 'soon' }));
    if (atypical) out.push(inv('vlu_biopsy', 'Biopsy of the edge: atypical site or edge (exclude SCC, vasculitis, pyoderma gangrenosum)', 'Atypical venous ulcer', { testId: 'biopsy', urgency: 'soon' }));
    if (infected) out.push(inv('vlu_culture', 'Wound culture (deep tissue after cleansing); antibiotics only for clinical infection', 'Signs of infection', { testId: 'culture', urgency: 'soon' }));
    out.push({ id: 'med:vlu_pentoxifylline', section: 'medications', text: 'Pentoxifylline 400 mg three times daily as an adjunct to compression (optional)', why: 'Improves healing with compression (SIGN 120; ESVS 2022)',
      medication: { drug: 'Pentoxifylline', dose: '400 mg', route: 'oral', frequency: 'three times a day', duration: 'up to 6 months, review at 3 months', cautions: ['Avoid with recent haemorrhage or severe heart disease; caution with anticoagulants.', 'Not in pregnancy.'] },
      withheld: c.facts.isChild ? 'Not for children' : c.facts.pregnancy === 'confirmed' || c.facts.pregnancy === 'possible' ? 'Pregnancy' : abpi == null || abpi < 0.5 ? 'Only alongside compression: no compression yet' : undefined });
    if (a != null && a >= 25 && !infected) out.push(proc('vlu_graft', 'Large clean, granulating ulcer: split-thickness skin graft (pinch or meshed) under continued compression', 'Large ulcer', { procedureReviewModuleId: 'skin_graft', patient: L.options.closure }));
    out.push(proc('vlu_prevent', 'After healing: lifelong below-knee compression stockings (highest class tolerated, e.g. European class 2–3), skin care and venous intervention to prevent recurrence', 'Recurrence prevention (ESVS 2022; SIGN 120)'));
    return out;
  },
  anticipatedComplications: [
    CX.woundInfection,
    CX.compressionInjury,
    CX.stalledWound,
    comp('vlu_dermatitis', 'Venous / contact dermatitis', 'routine', 'any time', ['Itchy, weeping red skin around the ulcer', 'Rash under a dressing or emollient'], 'Topical steroid; stop sensitising products; patch testing if recurrent'),
    CX.marjolin,
    comp('vlu_recurrence', 'Recurrence after healing', 'routine', 'months to years (common without compression)', ['Skin breakdown in the gaiter area', 'Stockings not worn'], 'Restart compression; venous intervention if not done'),
    comp('vlu_arterial_progression', 'Developing arterial disease (mixed ulcer)', 'urgent', 'any time', ['New rest pain', 'Falling ABPI', 'Pain under compression'], 'Stop or reduce compression; vascular assessment'),
    CX.vte,
  ],
  followUp: {
    items: [FU.woundArea, FU.woundDepth, FU.granulation, FU.slough, FU.exudate, FU.infection, FU.pain, FU.photo, FU.abpi, fuCheck('compression_level', 'Compression applied', ['Strong (about 40 mmHg)', 'Reduced (specialist advice)', 'None']), FU.compressionWorn, fuMeasure('ankle_circumference', 'Ankle circumference', 'cm')],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Healed (fully epithelialised) and fitted with compression stockings', 'Venous intervention done or planned; recurrence-prevention review every 3–6 months for the first year'],
  },
};

export const VASCULAR_TUMOUR_TEMPLATES: ConditionTemplate[] = [MALIGNANCY, PERIPHERAL_ARTERIAL_DISEASE, VENOUS_LEG_ULCER];
