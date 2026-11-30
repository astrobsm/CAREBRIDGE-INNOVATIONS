/**
 * Internal medicine condition templates, part 2 (specialty audit batch 4a,
 * 30 Nov 2026): acute medicine — sickle cell crisis, sepsis, malaria
 * (uncomplicated and severe), enteric fever, tuberculosis, stroke, DKA / HHS,
 * acute kidney injury, chest pain / ACS, community-acquired pneumonia,
 * suspected Lassa fever, poisoning and anaphylaxis.
 *
 * Same contract as medicineChronic.ts. Doses are adult doses from the cited
 * guidance; children are dosed by weight with the dosing engine. Items the
 * owner must confirm are marked CHECK.
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { comp, counselAll, CX, exSel, followUp, FU, fuCheck, fuMeasure, inv, med, monitor, numQ, P, problem, proc, refer, sel, YNU } from './kit';
import { AKI, CV_EVENT, HB_FU, HYPO, push } from './medicineChronic';

const BLOOD_CULTURE = (id: string) => inv(id, 'Blood cultures before antibiotics (without delaying them)', 'Sepsis source', { testId: 'blood_culture', urgency: 'urgent' });
const MALARIA_TEST = (id: string) => inv(id, 'Malaria RDT or thick and thin film', 'Malaria first in every febrile patient in Nigeria (WHO 2023)', { testId: 'malaria_test', urgency: 'urgent' });

/** qSOFA from the vitals (respiratory rate 22 or more, systolic 100 or less, altered mentation); null when nothing is recorded. */
export function qsofa(c: ConditionContext): number | null {
  const entered = c.num('cc_qsofa');
  if (entered != null) return entered;
  const v = c.facts.vitals;
  if (!v || (v.rr == null && v.sbp == null && !v.consciousness)) return null;
  return (v.rr != null && v.rr >= 22 ? 1 : 0) + (v.sbp != null && v.sbp <= 100 ? 1 : 0) + (v.consciousness && v.consciousness !== 'Alert' ? 1 : 0);
}

/** CURB-65 from the clerking (confusion, urea over 7, RR 30 or more, SBP under 90 or DBP 60 or less, age 65 or more); null when urea is unknown and no score entered. */
export function curb65(c: ConditionContext): number | null {
  const entered = c.num('rsx_curb65');
  if (entered != null) return entered;
  const v = c.facts.vitals;
  const urea = c.num('cpn_ex_urea');
  if (urea == null || !v) return null;
  return (v.consciousness && v.consciousness !== 'Alert' ? 1 : 0) + (urea > 7 ? 1 : 0) + (v.rr != null && v.rr >= 30 ? 1 : 0)
    + ((v.sbp != null && v.sbp < 90) || (v.dbp != null && v.dbp <= 60) ? 1 : 0) + (c.facts.ageYears != null && c.facts.ageYears >= 65 ? 1 : 0);
}

const ACS_CX = comp('acute_chest_syndrome', 'Acute chest syndrome', 'emergency', 'days 1–3 after surgery or a crisis', ['Fever, chest pain, cough, falling SpO₂', 'New infiltrate on chest X-ray'], 'Oxygen, antibiotics (cephalosporin + macrolide), incentive spirometry, transfusion / exchange with haematology');

// ── 7. Sickle cell crisis ────────────────────────────────────────────────
export const SICKLE_CRISIS: ConditionTemplate = {
  id: 'sickle_crisis_acute', label: 'Sickle cell crisis — pain, chest, spleen, stroke, aplasia (NICE CG143)', group: 'Internal medicine', prefix: 'sca_',
  synonyms: ['sickle cell crisis', 'vaso-occlusive crisis', 'acute chest syndrome', 'splenic sequestration', 'aplastic crisis', 'bone pain crisis'],
  complaintIds: ['sickle_pain_crisis', 'sickle_acute'],
  history: {
    id: 'cond_sickle_crisis_acute', title: 'Sickle crisis — pain timing',
    questions: [numQ('sca_minutes_to_analgesia', 'Minutes from arrival to first analgesia', 'min'), sel('sca_usual', 'Like the usual crises', YNU)],
  },
  exam: {
    id: 'cond_sickle_crisis_acute_exam', title: 'Sickle crisis — type',
    questions: [exSel('sca_ex_type', 'Crisis type', ['Vaso-occlusive (pain)', 'Acute chest syndrome', 'Splenic sequestration', 'Aplastic', 'Stroke', 'Priapism', 'Infection / sepsis'],
      { redFlags: ['Acute chest syndrome', 'Splenic sequestration', 'Aplastic', 'Stroke', 'Priapism', 'Infection / sepsis'] })],
  },
  classification: { name: 'Crisis type (vaso-occlusive, acute chest syndrome, sequestration, aplastic, stroke, priapism)', source: 'NICE CG143 (2012); BSH guideline on acute chest syndrome (Howard J et al. Br J Haematol 2015;169:492-505).' },
  sources: [
    'NICE CG143. Sickle cell disease: managing acute painful episodes in hospital (2012).',
    'Howard J et al. Guideline on the management of acute chest syndrome in sickle cell disease. Br J Haematol 2015;169:492-505.',
    'Davis BA et al. BSH red cell transfusion in sickle cell disease. Br J Haematol 2017.',
  ],
  hardRules: () => ['Analgesia within 30 minutes of arrival; reassess pain every 30 minutes until controlled (NICE CG143).', 'Do not use pethidine.'],
  plan: c => {
    const L = P.conditions.sickle_crisis_acute;
    const type = String(c.a('sca_ex_type') ?? '');
    const chest = type === 'Acute chest syndrome' || c.is('rsx_cxr', 'New infiltrate in sickle cell disease') || (c.is('sk_crisis_type', 'Chest pain / cough / breathless') && (c.facts.febrile || (c.facts.vitals?.spo2 ?? 100) < 94));
    const spleen = type === 'Splenic sequestration' || c.is('abm_spleen', 'Rapidly enlarging with falling Hb (sequestration?)');
    const stroke = type === 'Stroke' || c.is('sk_crisis_type', 'Sudden weakness / speech / fits');
    const aplastic = type === 'Aplastic' || c.is('hmx_retic', 'Low (aplastic crisis / marrow failure)');
    const out: TemplateLine[] = [
      problem('sca', `Sickle cell crisis${type && type !== 'Not examined' ? `: ${type}` : ''}${chest ? ' — ACUTE CHEST SYNDROME' : ''}${spleen ? ' — SEQUESTRATION' : ''}${stroke ? ' — STROKE' : ''}`, { patient: L.name, urgency: 'urgent' }),
      inv('sca_bloods', 'FBC, reticulocytes, U&E, LFT, group and save (extended phenotype); blood cultures if febrile; chest X-ray if chest signs or SpO₂ low', 'Crisis type and severity', { testId: 'fbc', urgency: 'urgent' }),
      MALARIA_TEST('sca_malaria'),
      med('sca_analgesia', { drug: 'Morphine', dose: '0.1 mg/kg (titrate); with paracetamol 1 g 6-hourly and ibuprofen 400 mg 8-hourly unless contraindicated', route: 'IV / SC / oral', frequency: 'reassess every 30 min until controlled, then 2-hourly', duration: 'until the crisis settles, then step down',
        cautions: ['Monitor sedation and respiratory rate hourly; naloxone available.', c.facts.ckd ? 'CKD: avoid NSAIDs.' : 'Avoid NSAIDs in kidney disease.', 'Laxative with opioids.'] }, { why: 'NICE CG143: analgesia within 30 minutes', urgency: 'urgent', patient: L.options.pain }),
      proc('sca_support', 'Fluids by mouth or IV to normal intake (avoid overload); oxygen if SpO₂ under 95% or below baseline; incentive spirometry 10 breaths every 2 hours while awake; LMWH prophylaxis', 'NICE CG143', { urgency: 'urgent' }),
      ...counselAll('sca', L.counselling),
      followUp('sca_clinic', 'Within 4 weeks of discharge', 'Haematology clinic: triggers, hydroxyurea, folic acid, malaria prophylaxis, vaccines', 28, { patient: 'A sickle cell clinic check' }),
    ];
    if (chest) out.push(med('sca_acs', { drug: 'Ceftriaxone + Azithromycin', dose: 'ceftriaxone 2 g daily; azithromycin 500 mg daily', route: 'IV / oral', frequency: 'once daily', duration: '7 days (azithromycin 5 days)', cautions: [c.facts.penicillinAllergy ? 'Penicillin allergy recorded: check the reaction before a cephalosporin.' : 'Check allergies.'] }, { why: 'Acute chest syndrome (BSH 2015)', urgency: 'urgent' }));
    if (chest) out.push(refer('sca_transfuse', 'Acute chest syndrome: haematology now — simple transfusion if Hb falls; exchange transfusion if hypoxia worsens; HDU / ICU if SpO₂ under 92% on oxygen', 'BSH 2015', { urgency: 'urgent' }));
    if (spleen) out.push(proc('sca_spleen', 'Splenic sequestration: transfuse cautiously in small volumes (target no higher than baseline Hb — blood returns from the spleen); measure the spleen 4-hourly', 'BSH 2017', { urgency: 'urgent' }));
    if (aplastic) out.push(proc('sca_aplastic', 'Aplastic crisis (low reticulocytes, often parvovirus B19): transfuse to baseline; isolate from pregnant staff; check siblings with sickle cell disease', 'BSH 2017', { urgency: 'urgent' }));
    if (stroke) out.push(refer('sca_stroke', 'Sickle cell stroke: CT / MRI, then urgent exchange transfusion (HbS under 30%); thrombolysis is not used', 'BSH 2017; AHA', { urgency: 'urgent' }));
    if (c.facts.febrile) out.push(med('sca_sepsis', { drug: 'Ceftriaxone', dose: '2 g', route: 'IV', frequency: 'once daily', duration: 'review with cultures', cautions: ['Hyposplenic: treat fever as sepsis until proven otherwise (pneumococcus, Salmonella).'] }, { why: 'Fever in sickle cell disease', urgency: 'urgent', patient: P.medicines.dripAntibiotic() }));
    return out;
  },
  anticipatedComplications: [ACS_CX, comp('splenic_sequestration', 'Splenic sequestration', 'emergency', 'children and HbSC adults', ['Enlarging spleen, falling Hb, shock'], 'Cautious transfusion; haematology'), comp('opioid_toxicity_scd', 'Opioid over-sedation', 'urgent', 'during titration', ['Drowsy, respiratory rate under 10, pinpoint pupils'], 'Stop the opioid; naloxone; review the regimen'), CX.sepsis],
  followUp: {
    items: [FU.pain, HB_FU, fuMeasure('spo2_followup', 'SpO₂ on air', '%'), FU.temperature],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Pain controlled on oral analgesia, eating and drinking, SpO₂ at baseline, afebrile; haematology follow-up booked'],
  },
};

// ── 13. Sepsis ───────────────────────────────────────────────────────────
export const SEPSIS_MEDICAL: ConditionTemplate = {
  id: 'sepsis_medical', label: 'Sepsis / septic shock — medical (NICE NG51, Surviving Sepsis 2021)', group: 'Internal medicine', prefix: 'sep_',
  synonyms: ['sepsis', 'septic shock', 'septicaemia', 'severe infection', 'shock'],
  complaintIds: ['unwell_sepsis'],
  suggestFor: ['fever', 'severe_febrile', 'confusion'],
  history: {
    id: 'cond_sepsis_medical', title: 'Sepsis — timings',
    questions: [numQ('sep_minutes_abx', 'Minutes from recognition to first antibiotic', 'min')],
  },
  exam: {
    id: 'cond_sepsis_medical_exam', title: 'Sepsis — source',
    questions: [exSel('sep_ex_source', 'Likely source', ['Chest', 'Urine', 'Abdomen', 'Skin / soft tissue / wound', 'Meningitis', 'Line / device', 'Malaria (not bacterial)', 'Unknown'])],
  },
  classification: { name: 'Sepsis-3; qSOFA 2 or more; NEWS2 5 or more (urgent), 7 or more (emergency); septic shock: vasopressors for MAP 65 and lactate over 2 despite fluids', source: 'Singer M et al. JAMA 2016;315:801-810; NICE NG51 (2016, updated 2024); Evans L et al. Surviving Sepsis Campaign 2021.' },
  sources: [
    'NICE NG51. Suspected sepsis: recognition, diagnosis and early management (2016, updated 2024).',
    'Evans L et al. Surviving Sepsis Campaign: international guidelines 2021. Crit Care Med 2021;49:e1063-e1143.',
    'WHO Guidelines for malaria (2023): test every febrile patient.',
  ],
  hardRules: () => ['High-risk sepsis: IV antibiotics within 1 hour of recognition; blood cultures first but never delay the antibiotic for them.'],
  plan: c => {
    const L = P.conditions.sepsis_medical;
    const q = qsofa(c);
    const lactate = c.num('cc_lactate');
    const sbp = c.facts.vitals?.sbp ?? null;
    const shock = c.is('cc_shock', 'Septic / distributive') || (sbp != null && sbp < 90) || (lactate != null && lactate >= 4);
    const out: TemplateLine[] = [
      problem('sep', `Sepsis${q != null ? ` (qSOFA ${q})` : ''}${shock ? ' — SEPTIC SHOCK / HYPOPERFUSION' : ''}`, { patient: L.name, urgency: 'urgent' }),
      BLOOD_CULTURE('sep_cultures'),
      MALARIA_TEST('sep_malaria'),
      inv('sep_bloods', 'FBC, U&E, LFT, glucose, CRP, lactate (blood gas), clotting; urinalysis and culture; chest X-ray; imaging of the suspected source', 'Severity and source', { testId: 'fbc', urgency: 'urgent' }),
      med('sep_abx', { drug: 'Broad-spectrum IV antibiotic per local guideline (e.g. Ceftriaxone 2 g daily ± Metronidazole; Piperacillin-Tazobactam if hospital-acquired)', dose: 'per local guideline / renal function', route: 'IV', frequency: 'per drug', duration: 'review at 48 h with cultures; de-escalate',
        cautions: [c.facts.penicillinAllergy ? 'PENICILLIN ALLERGY recorded: avoid piperacillin-tazobactam.' : 'Check allergies.', 'Add artesunate if the malaria test is positive or not available and the patient is severely ill.'] },
      { why: 'NICE NG51: within 1 hour', urgency: 'urgent', patient: P.medicines.dripAntibiotic() }),
      monitor('sep_obs', 'NEWS2 at least hourly; urine output hourly (catheter); fluid balance; repeat lactate within 2 h', { urgency: 'urgent' }),
      ...counselAll('sep', L.counselling),
    ];
    if (shock) {
      out.push(proc('sep_fluids', 'Crystalloid (Ringer lactate or 0.9% saline) 500 mL boluses over 15 min, up to 30 mL/kg in the first 3 hours, reassessing for overload after each bolus', 'Surviving Sepsis 2021; NICE NG51', { urgency: 'urgent' }));
      out.push(refer('sep_icu', 'Septic shock: critical care / senior review now — noradrenaline for MAP 65 mmHg or more if hypotensive after fluids; source control within 6–12 h', 'Surviving Sepsis 2021', { urgency: 'urgent' }));
    }
    out.push(proc('sep_source', 'Find and control the source: drain pus, remove infected lines, debride; surgical opinion for an abdominal or soft-tissue source', 'NICE NG51', { urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [AKI, comp('ards', 'Acute respiratory distress / respiratory failure', 'emergency', 'first 72 h', ['Rising oxygen need, bilateral infiltrates'], 'Critical care; avoid fluid overload'), comp('dic_cx', 'Disseminated intravascular coagulation', 'emergency', 'first 72 h', ['Oozing from lines, petechiae, low platelets, prolonged clotting'], 'Treat the cause; blood products if bleeding')],
  followUp: {
    items: [FU.temperature, FU.urineOutput, fuMeasure('lactate_followup', 'Lactate', 'mmol/L'), fuCheck('abx_review', 'Antibiotics reviewed against cultures (48–72 h)', ['Done', 'Not yet'])],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Afebrile 48 h, observations normal, source controlled, on oral antibiotics or completed course'],
  },
};

// ── 14. Malaria ──────────────────────────────────────────────────────────
export const MALARIA: ConditionTemplate = {
  id: 'malaria', label: 'Malaria — uncomplicated and severe (WHO 2023)', group: 'Internal medicine', prefix: 'mlr_',
  synonyms: ['malaria', 'severe malaria', 'cerebral malaria', 'falciparum malaria', 'plasmodium'],
  complaintIds: ['fever_malaria', 'severe_febrile'],
  suggestFor: ['fever', 'fever_prolonged'],
  history: {
    id: 'cond_malaria', title: 'Malaria — ability to take tablets',
    questions: [sel('mlr_oral', 'Can swallow and keep tablets down', YNU)],
  },
  exam: {
    id: 'cond_malaria_exam', title: 'Malaria — weight and glucose',
    questions: [numQ('mlr_ex_weight', 'Weight (for the artesunate dose)', 'kg'), numQ('mlr_ex_glucose', 'Capillary glucose', 'mmol/L')],
  },
  classification: { name: 'Uncomplicated vs severe falciparum malaria (any WHO severity criterion)', source: 'WHO Guidelines for malaria (2023); Nigeria National Guidelines for Diagnosis and Treatment of Malaria (2020).' },
  sources: [
    'WHO Guidelines for malaria (16 October 2023).',
    'National Malaria Elimination Programme, Nigeria. National Guidelines for Diagnosis and Treatment of Malaria (2020).',
    'Dondorp AM et al. AQUAMAT. Lancet 2010;376:1647-1657 (artesunate better than quinine).',
  ],
  hardRules: () => ['Treat any WHO severe-malaria feature as severe malaria: IV (or IM) artesunate first, not oral treatment.', 'No steroids in cerebral malaria.'],
  plan: c => {
    const L = P.conditions.malaria;
    const positive = c.is('fv_malaria_test', 'Positive') || c.is('ifx_malaria_test', 'Positive — falciparum', 'Positive — non-falciparum', 'Positive — parasitaemia over 10%');
    const consciousness = c.facts.vitals?.consciousness ?? '';
    const isSevere = (c.has('ifx_severe_malaria') && !c.is('ifx_severe_malaria', 'None', 'Not examined'))
      || c.is('fv_severe', 'Cannot sit / stand / walk (prostration)', 'Confusion / drowsiness', 'Convulsions', 'Vomiting everything', 'Breathing fast / deep', 'Dark (Coca-Cola) urine', 'Passing little urine', 'Bleeding', 'Collapse')
      || (!!consciousness && consciousness !== 'Alert') || c.is('mlr_oral', 'No');
    const wt = c.num('mlr_ex_weight') ?? c.facts.weightKg;
    const glucose = c.num('mlr_ex_glucose') ?? c.facts.vitals?.glucose ?? null;
    const pregnant = c.facts.pregnancy === 'confirmed';
    const out: TemplateLine[] = [
      problem('mlr', `${isSevere ? 'SEVERE MALARIA' : 'Malaria'}${positive ? ' (test positive)' : ' (test result needed)'}`, { patient: L.name, urgency: isSevere ? 'urgent' : 'soon' }),
      MALARIA_TEST('mlr_test'),
      inv('mlr_bloods', 'FBC, glucose, U&E, LFT (bilirubin); blood gas / lactate if severe', 'Severity (WHO criteria)', { testId: 'fbc', urgency: isSevere ? 'urgent' : 'soon' }),
      ...counselAll('mlr', L.counselling),
    ];
    if (isSevere) {
      out.push(med('mlr_artesunate', { drug: 'Artesunate', dose: `2.4 mg/kg${wt ? ` (${Math.round(wt * 2.4)} mg)` : ''} (3 mg/kg if under 20 kg)`, route: 'IV (or IM)', frequency: 'at 0, 12 and 24 hours, then once daily', duration: 'at least 24 hours and until able to take tablets, then a full 3-day ACT course',
        cautions: ['If artesunate is not available: artemether IM or quinine IV (with glucose monitoring) — CHECK stock.', 'Post-artesunate delayed haemolysis: check Hb at day 7–14.', pregnant ? 'Pregnancy: artesunate is used in all trimesters for severe malaria.' : 'Safe in pregnancy for severe malaria.'] },
      { why: 'Severe malaria (WHO 2023): artesunate reduces death compared with quinine', urgency: 'urgent', patient: L.options.injection }));
      out.push(monitor('mlr_severe_obs', 'Capillary glucose 4-hourly (hourly if unconscious); GCS, urine output, fluid balance (avoid overload); treat convulsions; transfuse if Hb under 7 g/dL; antibiotics too if septic or very ill', { urgency: 'urgent' }));
      if (glucose != null && glucose < 4) out.push(proc('mlr_hypo', `Glucose ${glucose} mmol/L: IV 10% glucose now and recheck in 15 minutes`, 'WHO 2023', { urgency: 'urgent' }));
      out.push(refer('mlr_hdu', 'Severe malaria: HDU care; senior review; dialysis if AKI with anuria / acidosis', 'WHO 2023', { urgency: 'urgent' }));
    } else {
      out.push(med('mlr_al', { drug: 'Artemether-Lumefantrine', dose: '80/480 mg (4 tablets of 20/120) for 35 kg and over', route: 'oral', frequency: 'at 0, 8, 24, 36, 48 and 60 hours (6 doses)', duration: '3 days',
        cautions: ['Take with fatty food or milk; repeat the dose if vomited within 30 minutes.', pregnant ? 'Pregnancy: artemether–lumefantrine is acceptable in all trimesters (WHO 2023).' : 'Children by weight band (dosing engine).'] },
      { why: 'Uncomplicated falciparum malaria (WHO 2023; Nigeria national guideline)', urgency: 'soon', patient: L.options.tablets }));
      out.push(followUp('mlr_review', 'In 3 days, or at once if worse', 'Fever settled; if not, recheck the test and look for other causes (typhoid, UTI, pneumonia, Lassa)', 3, { patient: 'A check that the fever has gone' }));
    }
    return out;
  },
  anticipatedComplications: [comp('cerebral_malaria', 'Cerebral malaria / convulsions', 'emergency', 'first 48 h', ['Drowsiness, coma, fits'], 'Airway, glucose, benzodiazepine; IV artesunate'), HYPO, AKI, comp('severe_anaemia', 'Severe anaemia', 'urgent', 'during and after treatment (including delayed haemolysis after artesunate)', ['Pallor, breathlessness, Hb under 7 g/dL'], 'Transfuse; recheck Hb at 7–14 days')],
  followUp: {
    items: [FU.temperature, HB_FU, FU.adherence],
    reviewIntervalDays: 3,
    dischargeCriteria: ['Afebrile, eating, completed the ACT course; Hb rechecked after severe malaria'],
  },
};

// ── 15. Typhoid fever ────────────────────────────────────────────────────
export const TYPHOID_FEVER: ConditionTemplate = {
  id: 'typhoid_fever', label: 'Enteric (typhoid) fever — medical (WHO, Nigeria STG)', group: 'Internal medicine', prefix: 'typ_',
  synonyms: ['typhoid', 'typhoid fever', 'enteric fever', 'paratyphoid', 'salmonella typhi'],
  complaintIds: ['fever_prolonged'],
  suggestFor: ['fever', 'fever_malaria'],
  history: {
    id: 'cond_typhoid_fever', title: 'Enteric fever — antibiotics so far',
    questions: [sel('typ_prior_abx', 'Antibiotics already taken', ['None', 'Ciprofloxacin', 'Chloramphenicol / amoxicillin', 'Ceftriaxone', 'Azithromycin', 'Unknown'])],
  },
  exam: {
    id: 'cond_typhoid_fever_exam', title: 'Enteric fever — complications',
    questions: [exSel('typ_ex_complication', 'Complication', ['None', 'Peritonism (perforation?)', 'GI bleeding', 'Confusion (typhoid encephalopathy)', 'Shock'], { redFlags: ['Peritonism (perforation?)', 'GI bleeding', 'Confusion (typhoid encephalopathy)', 'Shock'] })],
  },
  classification: { name: 'Uncomplicated vs complicated enteric fever', source: 'WHO. Typhoid and other invasive salmonellosis surveillance standards (2018); Nigeria Standard Treatment Guidelines (2022).' },
  sources: [
    'WHO. Background document: the diagnosis, treatment and prevention of typhoid fever (2003) and typhoid position paper (2018).',
    'Federal Ministry of Health Nigeria. Standard Treatment Guidelines (2022).',
    'Parry CM et al. Typhoid fever. N Engl J Med 2002;347:1770-1782; WHO AWaRe antibiotic book (2022).',
  ],
  hardRules: () => ['Do not diagnose or treat typhoid on a Widal test alone: send blood cultures.'],
  plan: c => {
    const L = P.conditions.typhoid_fever;
    const complicated = c.is('typ_ex_complication', 'Peritonism (perforation?)', 'GI bleeding', 'Confusion (typhoid encephalopathy)', 'Shock') || c.is('mlr_oral', 'No');
    const out: TemplateLine[] = [
      problem('typ', `Enteric fever (suspected)${complicated ? ' — COMPLICATED' : ''}`, { patient: L.name, urgency: complicated ? 'urgent' : 'soon' }),
      BLOOD_CULTURE('typ_culture'),
      MALARIA_TEST('typ_malaria'),
      inv('typ_bloods', 'FBC, U&E, LFT; stool culture', 'Severity and the organism', { testId: 'fbc' }),
      ...counselAll('typ', L.counselling),
    ];
    // CHECK: local Salmonella Typhi resistance (fluoroquinolone resistance is common in West Africa; avoid empirical ciprofloxacin).
    if (complicated) out.push(med('typ_ceftriaxone', { drug: 'Ceftriaxone', dose: '2 g', route: 'IV', frequency: 'once daily', duration: '10–14 days in all', cautions: ['Switch to oral azithromycin when improving, by culture sensitivity.'] }, { why: 'Complicated enteric fever (WHO)', urgency: 'urgent', patient: P.medicines.dripAntibiotic() }));
    else out.push(med('typ_azithro', { drug: 'Azithromycin', dose: '500 mg (or 1 g on day 1)', route: 'oral', frequency: 'once daily', duration: '7 days', cautions: ['Alternative: cefixime 200 mg twice daily for 10–14 days.', 'Not ciprofloxacin empirically (resistance).'] }, { why: 'Uncomplicated enteric fever (WHO AWaRe 2022)', patient: L.options.tablets }));
    if (c.is('typ_ex_complication', 'Peritonism (perforation?)')) out.push(refer('typ_perf', 'Peritonism: surgical review now — typhoid perforation template (resuscitate and operate)', 'WSES; batch 3 template', { urgency: 'urgent' }));
    if (c.is('typ_ex_complication', 'Confusion (typhoid encephalopathy)', 'Shock')) out.push(proc('typ_dex', 'Severe typhoid with delirium or shock: dexamethasone 3 mg/kg then 1 mg/kg 6-hourly for 48 h (WHO; CHECK)', 'WHO 2003', { urgency: 'urgent' }));
    out.push(followUp('typ_review', 'In 3–5 days', 'Fever settling; culture result; complications', 4, { patient: 'A check that the fever is settling' }));
    return out;
  },
  anticipatedComplications: [comp('typhoid_perforation_cx', 'Intestinal perforation', 'emergency', 'second to third week', ['Sudden abdominal pain, rigidity, distension'], 'Resuscitate; laparotomy (typhoid perforation template)'), comp('gi_haemorrhage', 'GI bleeding', 'urgent', 'second to third week', ['Melaena, falling Hb'], 'Transfuse; surgical review'), comp('typhoid_relapse', 'Relapse / carrier state', 'routine', 'weeks after treatment', ['Fever returns; positive stool culture'], 'Retreat by sensitivity; food-handler exclusion')],
  followUp: {
    items: [FU.temperature, FU.adherence, FU.pain],
    reviewIntervalDays: 4,
    dischargeCriteria: ['Afebrile, eating, course completed; food handlers cleared by stool cultures'],
  },
};

// ── 16. Tuberculosis ─────────────────────────────────────────────────────
export const TUBERCULOSIS: ConditionTemplate = {
  id: 'tuberculosis', label: 'Tuberculosis — diagnosis and treatment (WHO 2022)', group: 'Internal medicine', prefix: 'tbc_',
  synonyms: ['TB', 'tuberculosis', 'pulmonary TB', 'Koch', 'extrapulmonary TB', 'TB meningitis'],
  complaintIds: ['chronic_cough'],
  suggestFor: ['night_sweats', 'weight_loss', 'hiv_unwell', 'haemoptysis'],
  history: {
    id: 'cond_tuberculosis', title: 'TB — site',
    questions: [sel('tbc_site', 'Site', ['Pulmonary', 'Lymph node', 'Pleural', 'Spine / bone', 'Abdominal', 'Meningeal', 'Pericardial', 'Miliary / disseminated', 'Not yet known'])],
  },
  exam: {
    id: 'cond_tuberculosis_exam', title: 'TB — baseline',
    questions: [numQ('tbc_ex_weight', 'Weight (for fixed-dose tablets)', 'kg')],
  },
  classification: { name: 'Bacteriologically confirmed vs clinically diagnosed; drug-susceptible vs rifampicin-resistant', source: 'WHO consolidated guidelines on tuberculosis, Module 3 diagnosis and Module 4 treatment (2022); Nigeria NTBLCP guidelines.' },
  sources: [
    'WHO consolidated guidelines on tuberculosis. Module 4: treatment — drug-susceptible TB treatment (2022).',
    'WHO consolidated guidelines on tuberculosis. Module 3: diagnosis (2021 / 2024).',
    'National Tuberculosis, Leprosy and Buruli Ulcer Control Programme (NTBLCP) Nigeria.',
  ],
  hardRules: () => ['Notify every TB case to the national programme (NTBLCP) and trace household contacts.'],
  plan: c => {
    const L = P.conditions.tuberculosis;
    const rr = c.is('rsx_sputum_tb', 'MTB detected, rifampicin resistant') || c.is('rs_tb_previous', 'Treatment failed / drug-resistant TB');
    const meningeal = c.is('tbc_site', 'Meningeal');
    const wt = c.num('tbc_ex_weight') ?? c.facts.weightKg;
    const tabs = wt == null ? '2–5 tablets by weight band' : wt < 38 ? '3 tablets' : wt < 55 ? '3 tablets' : wt < 71 ? '4 tablets' : '5 tablets';
    const out: TemplateLine[] = [
      problem('tbc', `Tuberculosis${meningeal ? ' — TB MENINGITIS' : ''}${rr ? ' — RIFAMPICIN RESISTANT' : ''}`, { patient: L.name, urgency: meningeal || rr ? 'urgent' : 'soon' }),
      inv('tbc_xpert', 'Sputum (or tissue / fluid) GeneXpert MTB/RIF Ultra; culture where available; chest X-ray', 'WHO 2021 rapid molecular test first', { testId: 'culture' }),
      inv('tbc_hiv', 'HIV test (with consent); if positive, CD4 and urine TB-LAM', 'WHO: test every TB patient', { testId: 'hiv' }),
      inv('tbc_lft', 'LFT, U&E, FBC, glucose / HbA1c baseline', 'Drug safety (hepatotoxicity)', { testId: 'lft_albumin' }),
      ...counselAll('tbc', L.counselling),
    ];
    if (rr) out.push(refer('tbc_dr', 'Rifampicin-resistant TB: refer to the DR-TB treatment centre (BPaLM / programme regimen)', 'WHO 2022', { urgency: 'urgent' }));
    else out.push(med('tbc_rhze', { drug: 'RHZE (Fixed Dose) then RH (Fixed Dose)', dose: `${tabs} daily`, route: 'oral', frequency: 'once daily', duration: meningeal ? '2 months RHZE then 10 months RH (12 months) with dexamethasone / prednisolone for 6–8 weeks' : '2 months RHZE then 4 months RH (6 months)',
      cautions: ['Pyridoxine 10–25 mg daily with isoniazid.', 'Rifampicin: orange urine; reduces the effect of oral contraceptives, warfarin, dolutegravir (give 50 mg twice daily), antiretrovirals.', c.facts.liverDisease ? 'Liver disease: specialist regimen and LFT monitoring.' : 'Stop and check LFT if jaundice or vomiting.'] },
    { why: 'Drug-susceptible TB (WHO 2022)', urgency: 'soon', patient: L.options.tablets }));
    out.push(proc('tbc_notify', 'Notify NTBLCP; DOTS / treatment supporter; household contact screening and TB preventive treatment for eligible contacts', 'WHO 2022'));
    if (c.facts.hiv) out.push(proc('tbc_art', meningeal ? 'HIV with TB meningitis: start ART 4–8 weeks after TB treatment' : 'HIV: start ART within 2 weeks of TB treatment (CD4 any); cotrimoxazole', 'WHO 2021', { urgency: 'soon' }));
    out.push(followUp('tbc_month2', 'At 2 weeks, then end of month 2, 5 and 6', 'Adherence, weight, side effects; sputum smear at month 2 and 5 for pulmonary TB', 14, { patient: 'A TB treatment check' }));
    return out;
  },
  anticipatedComplications: [comp('dili', 'Drug-induced liver injury', 'urgent', 'first 2 months', ['Nausea, vomiting, jaundice, ALT over 3 times normal with symptoms'], 'Stop TB drugs; reintroduce one by one when LFT normal'), comp('tb_iris', 'Paradoxical reaction / IRIS', 'urgent', 'weeks 2–12', ['Worse nodes, fever, effusion after starting treatment / ART'], 'Continue treatment; steroids per specialist'), comp('tb_default', 'Treatment interruption', 'urgent', 'any time', ['Missed doses, lost to follow-up'], 'Trace; restart per programme; check for resistance')],
  followUp: {
    items: [FU.weight, FU.adherence, fuCheck('sputum_conversion', 'Sputum smear / culture', ['Negative', 'Positive', 'Not done'])],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Treatment completed with documented cure (negative sputum) or completion'],
  },
};

// ── 17. Stroke ───────────────────────────────────────────────────────────
export const STROKE: ConditionTemplate = {
  id: 'stroke', label: 'Stroke / TIA (NICE NG128, ESO)', group: 'Internal medicine', prefix: 'stk_',
  synonyms: ['stroke', 'CVA', 'TIA', 'cerebral infarct', 'intracerebral haemorrhage', 'hemiplegia'],
  complaintIds: ['stroke_symptoms'],
  suggestFor: ['limb_weakness', 'confusion', 'facial_palsy'],
  history: {
    id: 'cond_stroke', title: 'Stroke — thrombolysis contraindications',
    questions: [sel('stk_contra', 'Thrombolysis contraindication', ['None known', 'Anticoagulated / bleeding', 'Recent surgery / trauma (2 weeks)', 'Previous intracranial bleed', 'Seizure at onset', 'Glucose under 2.7 or over 22 mmol/L', 'Unknown'])],
  },
  exam: {
    id: 'cond_stroke_exam', title: 'Stroke — swallow',
    questions: [exSel('stk_ex_swallow', 'Bedside swallow screen', ['Not done', 'Pass', 'Fail'])],
  },
  classification: { name: 'Ischaemic vs haemorrhagic (CT); NIHSS; ROSIER', source: 'NICE NG128 Stroke and TIA in over 16s (2019, updated 2022); ESO guidelines; Nor AM et al. ROSIER. Lancet Neurol 2005.' },
  sources: [
    'NICE NG128. Stroke and transient ischaemic attack in over 16s: diagnosis and initial management (2019, updated 2022).',
    'Berge E et al. European Stroke Organisation (ESO) guidelines on intravenous thrombolysis (2021).',
    'Anderson CS et al. INTERACT2. N Engl J Med 2013;368:2355; Ma L et al. INTERACT3. Lancet 2023.',
  ],
  hardRules: () => ['CT head before any antithrombotic; check glucose first.', 'Nothing by mouth until the swallow screen is passed.'],
  plan: c => {
    const L = P.conditions.stroke;
    const window = c.is('nm_last_well', 'Under 4.5 hours');
    const ct = String(c.a('nmx_ct') ?? '');
    const bleed = ct === 'Intracerebral haemorrhage' || ct === 'Subarachnoid blood';
    const infarct = ct === 'Infarct' || ct === 'Normal';
    const tia = c.is('nm_tia_resolved', 'Yes — resolved');
    const sbp = c.facts.vitals?.sbp ?? null;
    const out: TemplateLine[] = [
      problem('stk', `${tia ? 'TIA' : 'Stroke'}${bleed ? ' — HAEMORRHAGIC' : infarct ? ' — ischaemic / CT no bleed' : ''}${window ? ' — WITHIN 4.5 h' : ''}`, { patient: L.name, urgency: 'urgent' }),
      inv('stk_ct', 'Non-contrast CT head immediately (CT angiography if thrombectomy is possible)', 'NICE NG128', { testId: 'ct', urgency: 'urgent' }),
      inv('stk_bloods', 'Glucose, FBC, U&E, clotting, lipids, HbA1c; ECG (AF); sickle genotype in a young patient', 'Cause and safety', { testId: 'ecg', urgency: 'urgent' }),
      monitor('stk_obs', 'Neuro observations (GCS, NIHSS) 1–4-hourly; glucose 4–11 mmol/L; SpO₂ 95% or more (oxygen only if lower); temperature', { urgency: 'urgent' }),
      ...counselAll('stk', L.counselling),
    ];
    // CHECK: thrombolysis availability (alteplase / tenecteplase) and CT access in Enugu; otherwise transfer.
    if (window && infarct && c.is('stk_contra', 'None known')) out.push(refer('stk_lysis', 'Within 4.5 h, CT without bleed and no contraindication: thrombolysis (alteplase 0.9 mg/kg or tenecteplase 0.25 mg/kg) at a stroke unit — keep BP under 185/110 before and 180/105 for 24 h after; thrombectomy for large-vessel occlusion up to 24 h where available', 'NICE NG128; ESO 2021', { urgency: 'urgent' }));
    if (infarct && !(window && c.is('stk_contra', 'None known'))) out.push(med('stk_aspirin', { drug: 'Aspirin', dose: '300 mg', route: 'oral (or rectal / NG if swallow fails)', frequency: 'once daily', duration: '2 weeks, then clopidogrel 75 mg daily long term', cautions: ['Only after CT excludes haemorrhage (24 h after thrombolysis).', 'Give with a PPI if dyspepsia.'] }, { why: 'Ischaemic stroke (NICE NG128)', urgency: 'urgent' }));
    if (tia) out.push(proc('stk_tia', 'TIA: aspirin 300 mg now; specialist assessment within 24 h; carotid imaging; dual antiplatelet for 21 days for minor stroke / high-risk TIA per specialist', 'NICE NG128', { urgency: 'urgent' }));
    if (bleed) out.push(proc('stk_ich', `Intracerebral haemorrhage: lower systolic BP to 130–140 mmHg within 1 h if 150–220${sbp != null ? ` (now ${sbp})` : ''}; reverse anticoagulants; neurosurgical opinion for hydrocephalus / cerebellar bleed`, 'NICE NG128; INTERACT3', { urgency: 'urgent' }));
    if (c.facts.sickleCell) out.push(refer('stk_sickle', 'Sickle cell disease: urgent exchange transfusion (haematology); thrombolysis is not used', 'BSH 2017', { urgency: 'urgent' }));
    out.push(proc('stk_secondary', 'Secondary prevention: statin (atorvastatin 20–80 mg), BP control after the acute phase (under 130/80), anticoagulation for AF from about 2 weeks (earlier for minor stroke, ELAN), stop smoking; VTE: intermittent pneumatic compression for immobile patients', 'NICE NG128'));
    out.push(refer('stk_rehab', 'Physiotherapy, occupational therapy, speech and language therapy (swallow, speech); nutrition; continence; mood', 'NICE NG236 (stroke rehabilitation 2023)'));
    return out;
  },
  anticipatedComplications: [comp('aspiration_pneumonia', 'Aspiration pneumonia', 'urgent', 'first week', ['Cough on drinking, fever, crackles'], 'Swallow assessment; nil by mouth / NG feeding; antibiotics'), comp('stroke_haemorrhagic_transformation', 'Neurological deterioration / haemorrhagic transformation', 'emergency', 'first 72 h', ['Falling GCS, new deficit, headache, vomiting'], 'Repeat CT; neurosurgical opinion'), CX.vte, comp('pressure_injury_cx', 'Pressure injury', 'urgent', 'while immobile', ['Non-blanching redness over the sacrum or heels'], 'Reposition, pressure-relieving mattress, skin care')],
  followUp: {
    items: [BP_FU_LOCAL(), fuCheck('stroke_function', 'Walking / self-care (modified Rankin)', ['Independent', 'Needs some help', 'Dependent']), FU.adherence],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Medically stable, swallow plan in place, rehabilitation and secondary prevention arranged; review at 6 weeks and 6 months'],
  },
};
function BP_FU_LOCAL() { return fuMeasure('bp_systolic', 'Blood pressure (systolic)', 'mmHg'); }

// ── 18. DKA / HHS ────────────────────────────────────────────────────────
export const DKA_HHS: ConditionTemplate = {
  id: 'dka_hhs', label: 'Diabetic ketoacidosis / hyperosmolar state (JBDS 2023, ADA 2024)', group: 'Internal medicine', prefix: 'dkh_',
  synonyms: ['DKA', 'diabetic ketoacidosis', 'HHS', 'hyperosmolar hyperglycaemic state', 'HONK', 'FRIII'],
  complaintIds: ['diabetic_emergency'],
  suggestFor: ['high_sugar', 'confusion', 'vomiting'],
  history: {
    id: 'cond_dka_hhs', title: 'DKA / HHS — insulin at home',
    questions: [sel('dkh_basal', 'Long-acting (basal) insulin at home', YNU)],
  },
  exam: {
    id: 'cond_dka_hhs_exam', title: 'DKA / HHS — weight',
    questions: [numQ('dkh_ex_weight', 'Weight (for the insulin rate)', 'kg')],
  },
  classification: { name: 'DKA: ketones 3 mmol/L or more (urine ++), pH under 7.3 or bicarbonate under 15, glucose over 11 or known diabetes; HHS: osmolality 320 or more, glucose 30 or more, no significant ketosis', source: 'Joint British Diabetes Societies (JBDS) DKA guideline (2023 update); JBDS HHS (2022); Umpierrez GE et al. ADA/EASD/JBDS/AACE/DTS consensus on hyperglycaemic crises. Diabetes Care 2024;47:1257-1275.' },
  sources: [
    'Joint British Diabetes Societies Inpatient Care Group. The management of diabetic ketoacidosis in adults (2023 update).',
    'Umpierrez GE et al. Hyperglycemic crises in adults with diabetes: a consensus report. Diabetes Care 2024;47:1257-1275.',
    'JBDS. The management of the hyperosmolar hyperglycaemic state in adults (2022).',
  ],
  hardRules: () => ['Do not start insulin until potassium is known; hold insulin and replace if potassium under 3.5 mmol/L.', 'Continue the patient’s long-acting insulin throughout.'],
  plan: c => {
    const L = P.conditions.dka_hhs;
    const ph = c.num('cc_ph'), bic = c.num('cc_bicarb'), ket = c.num('cc_ketones'), osm = c.num('cc_osmolality'), k = c.num('cc_potassium');
    const glucose = c.facts.vitals?.glucose ?? null;
    const dka = (ket != null && ket >= 3) || c.is('en_ketones', 'Blood 3.0 or more / urine +++ or more') || (ph != null && ph < 7.3) || (bic != null && bic < 15);
    const hhs = (osm != null && osm >= 320) && !dka;
    const wt = c.num('dkh_ex_weight') ?? c.facts.weightKg;
    const severe = (ph != null && ph < 7.0) || (bic != null && bic < 5) || (ket != null && ket > 6) || (k != null && k < 3.5) || c.is('nmx_gcs_m', '1');
    const out: TemplateLine[] = [
      problem('dkh', `${hhs ? 'Hyperosmolar hyperglycaemic state' : 'Diabetic ketoacidosis'}${glucose != null ? `: glucose ${glucose}` : ''}${ph != null ? `, pH ${ph}` : ''}${ket != null ? `, ketones ${ket}` : ''}${severe ? ' — SEVERE' : ''}`, { patient: L.name, urgency: 'urgent' }),
      inv('dkh_bloods', 'Capillary glucose and ketones hourly; venous gas (pH, bicarbonate, potassium) at 0, 1, 2 h then 2-hourly; U&E, FBC, osmolality; cultures, ECG, chest X-ray, urinalysis for the trigger', 'JBDS 2023', { testId: 'eucr', urgency: 'urgent' }),
      proc('dkh_fluids', hhs ? 'HHS: 0.9% saline 1 L over 1 h, then aim for a positive balance of 3–6 L by 12 h; fall in sodium no more than 10 mmol/L and glucose 4–6 mmol/L per hour' : '0.9% saline 1 L over 1 h (500 mL over 15 min if SBP under 90), then 1 L over 2 h, 2 h, 4 h, 4 h, 6 h (slower if old, heart / kidney failure)', hhs ? 'JBDS HHS 2022' : 'JBDS 2023', { urgency: 'urgent' }),
      med('dkh_insulin', { drug: 'Insulin Regular (soluble) 50 units in 50 mL sodium chloride 0.9% — fixed-rate IV infusion', dose: hhs ? `0.05 units/kg/h${wt ? ` (${(wt * 0.05).toFixed(1)} units/h)` : ''}, only once glucose stops falling with fluids alone (or if ketotic)` : `0.1 units/kg/h${wt ? ` (${(wt * 0.1).toFixed(1)} units/h)` : ''}`, route: 'IV', frequency: 'continuous', duration: 'until ketones under 0.6 and pH over 7.3 (DKA) / osmolality falling and patient eating',
        cautions: ['Add 10% glucose at 125 mL/h when glucose falls under 14 mmol/L.', 'Continue long-acting insulin.', 'Potassium in each bag: none if over 5.5; 40 mmol/L if 3.5–5.5; senior review if under 3.5 (hold insulin).'] },
      { why: hhs ? 'HHS: fluids first, low-dose insulin' : 'DKA: fixed-rate insulin', urgency: 'urgent' }),
      monitor('dkh_obs', 'Hourly observations, GCS, fluid balance and urine output; catheter if no urine at 1 h; VTE prophylaxis (LMWH)', { urgency: 'urgent' }),
      ...counselAll('dkh', L.counselling),
      refer('dkh_dsn', 'Before discharge: diabetes team review — cause, insulin technique, sick-day rules, glucose / ketone meter', 'JBDS 2023'),
    ];
    if (severe) out.push(refer('dkh_hdu', 'Severe DKA (pH under 7.0, bicarbonate under 5, ketones over 6, K under 3.5, GCS under 12): HDU / ICU', 'JBDS 2023', { urgency: 'urgent' }));
    if (c.is('en_trigger', 'SGLT2 inhibitor')) out.push(proc('dkh_sglt2', 'Euglycaemic DKA on an SGLT2 inhibitor: stop it; glucose may be near normal — treat by ketones and pH', 'JBDS 2023', { urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [HYPO, comp('hypokalaemia', 'Hypokalaemia', 'emergency', 'first 24 h of insulin', ['Potassium under 3.5 mmol/L, weakness, arrhythmia'], 'Replace potassium; hold insulin if under 3.5; senior review'), comp('cerebral_oedema', 'Cerebral oedema', 'emergency', 'first 12 h (young people)', ['Headache, falling GCS, bradycardia, high BP'], 'Mannitol / hypertonic saline; ICU; slow the fluids'), CX.vte],
  followUp: {
    items: [FU.glucose, fuMeasure('ketones_followup', 'Capillary ketones', 'mmol/L'), FU.hba1c],
    reviewIntervalDays: 1,
    dischargeCriteria: ['DKA resolved (ketones under 0.6, pH over 7.3), eating, back on subcutaneous insulin with education and a clinic appointment'],
  },
};

// ── 19. Acute kidney injury ──────────────────────────────────────────────
export const AKI_TEMPLATE: ConditionTemplate = {
  id: 'aki', label: 'Acute kidney injury (KDIGO, NICE NG148)', group: 'Internal medicine', prefix: 'akm_',
  synonyms: ['AKI', 'acute kidney injury', 'acute renal failure', 'oliguria', 'anuria'],
  complaintIds: ['reduced_urine'],
  suggestFor: ['kidney_disease', 'severe_febrile', 'snakebite_systemic', 'unwell_sepsis'],
  history: {
    id: 'cond_aki', title: 'AKI — baseline',
    questions: [numQ('akm_baseline_creat', 'Baseline creatinine (last 3 months)', 'µmol/L')],
  },
  exam: {
    id: 'cond_aki_exam', title: 'AKI — volume and obstruction',
    questions: [exSel('akm_ex_volume', 'Volume status', ['Dry', 'Euvolaemic', 'Overloaded (oedema, crackles, raised JVP)']), exSel('akm_ex_us', 'Bladder scan / renal ultrasound', ['Not done', 'No obstruction', 'Full bladder', 'Hydronephrosis'])],
  },
  classification: { name: 'KDIGO stage 1 (creatinine 1.5–1.9 × baseline or urine under 0.5 mL/kg/h for 6–12 h), 2 (2–2.9 ×; 12 h), 3 (3 × or 354 µmol/L or more, under 0.3 mL/kg/h for 24 h, anuria 12 h, or dialysis)', source: 'KDIGO Clinical Practice Guideline for Acute Kidney Injury (2012); NICE NG148 (2019).' },
  sources: [
    'KDIGO Clinical Practice Guideline for Acute Kidney Injury. Kidney Int Suppl 2012;2:1-138.',
    'NICE NG148. Acute kidney injury: prevention, detection and management (2019).',
    'UK Kidney Association. Clinical practice guideline: treatment of acute hyperkalaemia in adults (2023).',
  ],
  hardRules: () => ['Stop nephrotoxins and sick-day drugs (NSAIDs, ACE inhibitor / ARB, diuretics, metformin, aminoglycosides, herbal medicines).'],
  plan: c => {
    const L = P.conditions.aki;
    const cr = c.num('cc_creatinine'), base = c.num('akm_baseline_creat');
    const ratio = cr != null && base ? cr / base : null;
    const stage = ratio == null ? (cr != null && cr >= 354 ? 3 : null) : ratio >= 3 || (cr != null && cr >= 354) ? 3 : ratio >= 2 ? 2 : ratio >= 1.5 ? 1 : 0;
    const k = c.num('cc_potassium'), ph = c.num('cc_ph');
    const overload = c.is('akm_ex_volume', 'Overloaded (oedema, crackles, raised JVP)');
    const dialysis = (k != null && k >= 6.5) || (ph != null && ph < 7.15) || overload || c.is('rn_uraemia', 'Confusion / drowsiness', 'Breathless / chest pain (pericarditis)');
    const out: TemplateLine[] = [
      problem('akm', `Acute kidney injury${stage ? ` stage ${stage}` : ''}${k != null && k >= 6 ? ` — POTASSIUM ${k}` : ''}`, { patient: L.name, urgency: 'urgent' }),
      inv('akm_bloods', 'U&E (creatinine, potassium) daily or more often, bicarbonate / gas, FBC, CK if muscle injury; malaria test if febrile', 'Stage and complications', { testId: 'eucr', urgency: 'urgent' }),
      inv('akm_urine', 'Urinalysis (blood, protein — glomerulonephritis) and urine output hourly with a catheter if unwell', 'Cause', { testId: 'urinalysis', urgency: 'urgent' }),
      inv('akm_us', 'Renal ultrasound within 24 h if obstruction is possible or the cause is unclear', 'NICE NG148', { testId: 'ultrasound', urgency: 'soon' }),
      proc('akm_stop', 'STOP AKI: Sepsis — treat; Toxins — stop nephrotoxins; Optimise BP and volume — fluid challenge if dry, stop fluids if overloaded; Prevent harm — dose-adjust drugs, avoid contrast', 'Think Kidneys / NICE NG148', { urgency: 'urgent' }),
      ...counselAll('akm', L.counselling),
    ];
    if (k != null && k >= 6) out.push(med('akm_k', { drug: 'Calcium Gluconate 10% 30 mL, then Insulin Regular 10 units in Dextrose 50% 50 mL (or 10% 250 mL), then Salbutamol 10–20 mg nebulised', dose: 'as stated', route: 'IV / nebulised', frequency: 'calcium over 10 min (repeat if ECG changes persist); insulin–glucose over 15 min', duration: 'repeat potassium at 1, 2, 4 h',
      cautions: ['Hourly glucose for 6 h after insulin (hypoglycaemia).', 'ECG monitoring.'] }, { why: `Hyperkalaemia ${k} mmol/L (UKKA 2023)`, urgency: 'urgent' }));
    if (dialysis) out.push(refer('akm_dialysis', 'Renal / dialysis referral now: refractory hyperkalaemia, acidosis, fluid overload or uraemic complications', 'KDIGO 2012', { urgency: 'urgent' }));
    else if (stage === 3) out.push(refer('akm_renal', 'AKI stage 3: discuss with nephrology', 'NICE NG148', { urgency: 'soon' }));
    if (c.is('akm_ex_us', 'Full bladder', 'Hydronephrosis')) out.push(proc('akm_obstruction', 'Obstruction: catheterise; urology / nephrostomy for hydronephrosis', 'NICE NG148', { urgency: 'urgent' }));
    out.push(followUp('akm_recovery', 'At discharge and 2–3 months', 'Creatinine recovery, BP, ACR; restart withheld drugs when recovered', 60, { patient: 'A kidney blood test' }));
    return out;
  },
  anticipatedComplications: [comp('hyperkalaemia', 'Hyperkalaemia', 'emergency', 'any time (drugs, AKI, surgery)', ['Potassium 6 mmol/L or more', 'Peaked T waves, broad QRS, weakness'], 'Calcium gluconate, insulin–glucose, salbutamol; stop the cause; dialysis if refractory'), comp('fluid_overload', 'Fluid overload / pulmonary oedema', 'emergency', 'during resuscitation', ['Breathlessness, crackles, raised JVP, falling SpO₂'], 'Stop fluids; diuretic trial; dialysis'), comp('ckd_progression', 'Incomplete recovery / CKD', 'routine', 'months', ['Creatinine stays above baseline at 3 months'], 'CKD template; nephrology')],
  followUp: {
    items: [FU.urineOutput, fuMeasure('creatinine_followup', 'Creatinine', 'µmol/L'), fuMeasure('potassium_followup', 'Potassium', 'mmol/L')],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Creatinine falling or stable, potassium normal, passing urine; drug plan and a blood test date given'],
  },
};

// ── 20. Chest pain / ACS ─────────────────────────────────────────────────
export const ACS_CHEST_PAIN: ConditionTemplate = {
  id: 'acs_chest_pain', label: 'Chest pain / acute coronary syndrome (NICE CG95 / NG185, ESC 2023)', group: 'Internal medicine', prefix: 'acs_',
  synonyms: ['acute coronary syndrome', 'ACS', 'heart attack', 'myocardial infarction', 'STEMI', 'NSTEMI', 'unstable angina', 'cardiac chest pain'],
  complaintIds: ['chest_pain'],
  suggestFor: ['epigastric_pain', 'dyspepsia', 'breathlessness', 'syncope'],
  history: {
    id: 'cond_acs_chest_pain', title: 'Chest pain — timings',
    questions: [numQ('acs_hours', 'Hours since the pain began', 'h'), sel('acs_pci_access', 'Catheter laboratory (PCI) reachable within 2 hours', YNU)],
  },
  exam: {
    id: 'cond_acs_chest_pain_exam', title: 'Chest pain — risk',
    questions: [exSel('acs_ex_dissection', 'Aortic dissection excluded clinically (no tearing pain, arm BP difference, pulse deficit or new aortic regurgitation)', ['Yes', 'No — dissection possible'], { redFlags: ['No — dissection possible'] })],
  },
  classification: { name: 'STEMI / NSTEMI / unstable angina; HEART score (0–3 low, 4–6 moderate, 7–10 high); GRACE', source: 'Byrne RA et al. 2023 ESC Guidelines for acute coronary syndromes. Eur Heart J 2023;44:3720-3826; NICE NG185 (2020); NICE CG95 (2010, updated 2016).' },
  sources: [
    'Byrne RA et al. 2023 ESC Guidelines for the management of acute coronary syndromes. Eur Heart J 2023;44:3720-3826.',
    'NICE NG185. Acute coronary syndromes (2020); NICE CG95. Recent-onset chest pain of suspected cardiac origin (2016).',
    'Six AJ et al. The HEART score. Neth Heart J 2008;16:191-196.',
  ],
  hardRules: c => {
    const out = ['12-lead ECG within 10 minutes of arrival.'];
    if (c.is('acs_ex_dissection', 'No — dissection possible') || c.is('hrt_dissection', 'Yes') || c.is('cvx_arm_bp', 'Over 20 mmHg difference', 'Pulse absent / weak in one arm')) out.push('Possible aortic dissection: CT aortogram BEFORE any antiplatelet, anticoagulant or thrombolytic.');
    return out;
  },
  plan: c => {
    const L = P.conditions.acs_chest_pain;
    const stemi = c.is('cvx_ecg', 'ST elevation / new LBBB (STEMI)');
    const ischaemic = c.is('cvx_ecg', 'ST depression / T inversion (ischaemia)') || c.is('cvx_troponin', 'Raised', 'Raised and rising');
    const heart = c.num('cvx_heart_score');
    const dissection = c.is('acs_ex_dissection', 'No — dissection possible') || c.is('hrt_dissection', 'Yes');
    const hours = c.num('acs_hours');
    const out: TemplateLine[] = [
      problem('acs', `Chest pain${stemi ? ' — STEMI' : ischaemic ? ' — NSTE-ACS' : ''}${heart != null ? ` (HEART ${heart})` : ''}${dissection ? ' — EXCLUDE DISSECTION' : ''}`, { patient: L.name, urgency: stemi || ischaemic || dissection ? 'urgent' : 'soon' }),
      inv('acs_ecg', '12-lead ECG now and repeated with pain / at 15–30 min', 'NICE CG95', { testId: 'ecg', urgency: 'urgent' }),
      inv('acs_trop', 'High-sensitivity troponin at 0 and 1–3 h (per assay); FBC, U&E, glucose, lipids; chest X-ray', 'ESC 2023 0/1-h or 0/3-h algorithm', { testId: 'troponin', urgency: 'urgent' }),
      ...counselAll('acs', L.counselling),
    ];
    if (dissection) out.push(refer('acs_dissection', 'Suspected aortic dissection: CT aortogram; BP and heart-rate control (IV labetalol, target systolic 100–120); cardiothoracic referral', 'ESC 2014 aortic disease', { urgency: 'urgent' }));
    else if (stemi || ischaemic) {
      out.push(med('acs_aspirin', { drug: 'Aspirin', dose: '300 mg loading, then 75 mg', route: 'oral (chewed)', frequency: 'once daily', duration: 'lifelong', cautions: ['Second antiplatelet (clopidogrel 300–600 mg or ticagrelor 180 mg) per the reperfusion plan.', 'GTN for pain; morphine only if needed; oxygen only if SpO₂ under 90–94%.'] }, { why: 'ACS (ESC 2023)', urgency: 'urgent' }));
      // CHECK: primary PCI / thrombolysis (tenecteplase, streptokinase) availability and the transfer pathway from the practice.
      if (stemi) out.push(refer('acs_reperfusion', `STEMI${hours != null ? ` (${hours} h)` : ''}: primary PCI if achievable within 120 min of diagnosis${c.is('acs_pci_access', 'No') ? ' — NOT reachable: fibrinolysis (tenecteplase / streptokinase) within 30 min if under 12 h and no contraindication, then transfer' : ''}`, 'ESC 2023', { urgency: 'urgent' }));
      else out.push(med('acs_fonda', { drug: 'Fondaparinux (or Enoxaparin)', dose: 'fondaparinux 2.5 mg (enoxaparin 1 mg/kg twice daily)', route: 'SC', frequency: 'once daily', duration: 'until revascularisation or up to 8 days', cautions: [c.facts.ckd ? 'Renal impairment: adjust / avoid if creatinine clearance under 20.' : 'Check renal function.'] }, { why: 'NSTE-ACS (NICE NG185)', urgency: 'urgent' }));
      out.push(proc('acs_secondary', 'Secondary prevention: high-intensity statin (atorvastatin 80 mg), beta-blocker, ACE inhibitor, dual antiplatelet for 12 months; cardiac rehabilitation; echo', 'NICE NG185', { urgency: 'soon' }));
    } else out.push(proc('acs_lowrisk', heart != null && heart <= 3 ? 'HEART 0–3 with negative troponins: discharge with safety-netting; outpatient assessment for stable angina if typical' : 'Not yet excluded: serial ECG and troponin; consider PE, pericarditis, oesophageal and musculoskeletal causes', 'ESC 2023; NICE CG95', { urgency: 'soon' }));
    return out;
  },
  anticipatedComplications: [comp('arrhythmia_post_mi', 'Arrhythmia (VF, VT, heart block)', 'emergency', 'first 48 h', ['Palpitations, collapse, slow / irregular pulse'], 'Cardiac monitoring; ALS; pacing for heart block'), comp('cardiogenic_shock', 'Cardiogenic shock / heart failure', 'emergency', 'first days', ['Low BP, cold peripheries, crackles'], 'ICU; revascularisation; inotropes'), comp('antiplatelet_bleeding', 'Bleeding on antiplatelet therapy', 'urgent', 'any time on treatment', ['Black stool, vomiting blood, bruising'], 'Assess source; PPI; do not stop DAPT without cardiology')],
  followUp: {
    items: [FU.pain, BP_FU_LOCAL(), fuCheck('cv_medicines', 'On antiplatelet and statin', ['Both', 'One', 'Neither']), fuCheck('smoking_status', 'Smoking', ['Never', 'Stopped', 'Still smoking'])],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Pain-free, revascularisation plan complete, secondary prevention started; cardiology follow-up'],
  },
};

// ── 21. Community-acquired pneumonia ─────────────────────────────────────
export const PNEUMONIA_CAP: ConditionTemplate = {
  id: 'pneumonia_cap', label: 'Community-acquired pneumonia (CURB-65, NICE CG191, BTS)', group: 'Internal medicine', prefix: 'cpn_',
  synonyms: ['pneumonia', 'CAP', 'chest infection', 'lobar pneumonia', 'LRTI'],
  complaintIds: ['cough'],
  suggestFor: ['breathlessness', 'sudden_breathlessness', 'fever'],
  history: {
    id: 'cond_pneumonia_cap', title: 'Pneumonia — setting',
    questions: [sel('cpn_setting', 'Setting', ['Community', 'Hospital-acquired (48 h or more after admission)', 'Aspiration likely'])],
  },
  exam: {
    id: 'cond_pneumonia_cap_exam', title: 'Pneumonia — urea',
    questions: [numQ('cpn_ex_urea', 'Urea', 'mmol/L')],
  },
  classification: { name: 'CURB-65: 0–1 low, 2 moderate, 3–5 high severity', source: 'Lim WS et al. Thorax 2003;58:377-382; NICE CG191 (2014, updated 2019); BTS CAP guideline (2009).' },
  sources: [
    'NICE CG191. Pneumonia in adults: diagnosis and management (2014, updated 2019); NICE NG138 antimicrobial prescribing (2019).',
    'Lim WS et al. Defining community acquired pneumonia severity on presentation to hospital (CURB-65). Thorax 2003;58:377-382.',
    'BTS guidelines for the management of community acquired pneumonia in adults (2009).',
  ],
  hardRules: () => ['Antibiotics within 4 hours of diagnosis (within 1 hour if septic).'],
  plan: c => {
    const L = P.conditions.pneumonia_cap;
    const score = curb65(c);
    const high = score != null && score >= 3;
    const mod = score === 2;
    const pa = c.facts.penicillinAllergy;
    const out: TemplateLine[] = [
      problem('cpn', `Pneumonia${score != null ? ` — CURB-65 ${score}` : ' (CURB-65 needs urea)'}${high ? ' — HIGH SEVERITY' : ''}`, { patient: L.name, urgency: high ? 'urgent' : 'soon' }),
      inv('cpn_cxr', 'Chest X-ray', 'Confirm and look for effusion / cavitation', { testId: 'xray', urgency: 'soon' }),
      inv('cpn_bloods', 'FBC, U&E (urea), CRP; blood and sputum cultures if moderate / high severity; HIV test; sputum GeneXpert if cough over 2 weeks or cavitation', 'Severity and cause', { testId: 'fbc' }),
      MALARIA_TEST('cpn_malaria'),
      monitor('cpn_obs', 'Oxygen to SpO₂ 94–98% (88–92% if CO₂ retention); observations 4-hourly'),
      ...counselAll('cpn', L.counselling),
    ];
    if (high) out.push(med('cpn_high', { drug: pa ? 'Levofloxacin' : 'Amoxicillin-Clavulanate + Clarithromycin', dose: pa ? '500 mg twice daily' : 'co-amoxiclav 1.2 g 8-hourly + clarithromycin 500 mg 12-hourly', route: 'IV', frequency: 'as stated', duration: '5 days, review at 48–72 h (step to oral when improving)', cautions: ['Clarithromycin: QT and interactions (statins, rifampicin).'] }, { why: 'High-severity CAP (NICE NG138)', urgency: 'urgent', patient: P.medicines.dripAntibiotic() }));
    else if (mod) out.push(med('cpn_mod', { drug: pa ? 'Clarithromycin (or Doxycycline)' : 'Amoxicillin + Clarithromycin', dose: pa ? '500 mg twice daily' : 'amoxicillin 500 mg–1 g 8-hourly + clarithromycin 500 mg 12-hourly', route: 'oral', frequency: 'as stated', duration: '5 days', cautions: [] }, { why: 'Moderate-severity CAP (NICE NG138)', urgency: 'soon', patient: L.options.antibiotics }));
    else out.push(med('cpn_low', { drug: pa ? 'Doxycycline' : 'Amoxicillin', dose: pa ? '200 mg on day 1 then 100 mg' : '500 mg', route: 'oral', frequency: pa ? 'once daily' : 'three times daily', duration: '5 days', cautions: [] }, { why: 'Low-severity CAP (NICE NG138)', patient: L.options.antibiotics }));
    if (high) out.push(refer('cpn_hdu', 'CURB-65 3 or more: senior review; HDU if 4–5 or hypoxic despite oxygen', 'BTS', { urgency: 'urgent' }));
    out.push(followUp('cpn_review', 'At 48–72 h, and 6 weeks', 'Response; if not improving think empyema, TB, PCP, cancer; chest X-ray at 6 weeks if smoker or over 50 / not resolved', 3, { patient: 'A check that the chest infection is clearing' }));
    return out;
  },
  anticipatedComplications: [comp('empyema', 'Parapneumonic effusion / empyema', 'urgent', 'days 3–10', ['Persistent fever, pleuritic pain, dull base'], 'Ultrasound and pleural tap; chest drain if pus or pH under 7.2'), CX.sepsis, comp('aw_respiratory_failure', 'Respiratory failure', 'emergency', 'during an attack', ['Exhaustion, silent chest, confusion, rising CO₂', 'SpO₂ falling despite oxygen'], 'ICU / anaesthetic review; non-invasive ventilation for COPD with acidosis')],
  followUp: {
    items: [FU.temperature, fuMeasure('spo2_followup', 'SpO₂ on air', '%'), FU.adherence],
    reviewIntervalDays: 3,
    dischargeCriteria: ['Afebrile 24–48 h, SpO₂ normal on air, eating, able to take oral antibiotics'],
  },
};

// ── 22. Suspected Lassa fever ────────────────────────────────────────────
export const LASSA_FEVER: ConditionTemplate = {
  id: 'lassa_fever', label: 'Suspected Lassa fever / viral haemorrhagic fever (NCDC)', group: 'Internal medicine', prefix: 'lsf_',
  synonyms: ['Lassa fever', 'Lassa', 'viral haemorrhagic fever', 'VHF', 'Ebola', 'haemorrhagic fever'],
  complaintIds: ['fever_bleeding'],
  suggestFor: ['fever', 'fever_malaria', 'severe_febrile'],
  history: {
    id: 'cond_lassa_fever', title: 'Lassa — notification',
    questions: [sel('lsf_notified', 'Notified to the LGA disease surveillance officer / NCDC', ['Not yet', 'Yes'])],
  },
  exam: {
    id: 'cond_lassa_fever_exam', title: 'Lassa — isolation',
    questions: [exSel('lsf_ex_isolated', 'Isolated in a single room with PPE', ['Yes', 'No'], { redFlags: ['No'] })],
  },
  classification: { name: 'NCDC case definition: suspected / probable / confirmed Lassa fever', source: 'Nigeria Centre for Disease Control. National guideline for Lassa fever case management (2018) and IPC guidance (2023 update).' },
  sources: [
    'Nigeria Centre for Disease Control (NCDC). National Guidelines for Lassa Fever Case Management (2018).',
    'NCDC. Lassa fever infection prevention and control guidance; Lassa fever situation reports (2023–2025).',
    'WHO. Infection prevention and control guideline for Ebola and Marburg disease (2023).',
  ],
  hardRules: () => ['Isolate at once in a single room; full PPE (gloves, fluid-resistant gown, N95 / surgical mask, face shield / goggles) for every contact; no IM injections; safe sharps handling.', 'Notify the LGA Disease Surveillance and Notification Officer / NCDC (6232) within 24 hours.'],
  plan: c => {
    const L = P.conditions.lassa_fever;
    const exposure = c.is('fv_lassa_exposure', 'Rats / rodents in the home or food store', 'Contact with a suspected or confirmed Lassa case', 'Health worker caring for a febrile patient without PPE', 'Attended a burial / washed a body');
    const confirmed = c.is('ifx_lassa_pcr', 'Positive');
    const out: TemplateLine[] = [
      problem('lsf', `${confirmed ? 'Confirmed' : 'Suspected'} Lassa fever${exposure ? ' (exposure documented)' : ''}`, { patient: L.name, urgency: 'urgent' }),
      proc('lsf_isolate', 'Isolate in a single room with dedicated equipment; restrict staff; PPE for all; waste and linen as infectious', 'NCDC IPC', { urgency: 'urgent', patient: L.options.isolation }),
      refer('lsf_notify', 'Notify the LGA DSNO / state epidemiologist / NCDC now; arrange sample transport (triple packaging) to a Lassa PCR laboratory and transfer to a Lassa treatment centre', 'NCDC 2018', { urgency: 'urgent' }),
      MALARIA_TEST('lsf_malaria'),
      inv('lsf_bloods', 'FBC, U&E, LFT, clotting, glucose — taken with full PPE and labelled high-risk', 'Severity; AKI and bleeding are common', { testId: 'fbc', urgency: 'urgent' }),
      // CHECK: ribavirin regimen per the current NCDC protocol, stock, and the nearest treatment centre (e.g. state isolation centre / FETHA Abakaliki).
      med('lsf_ribavirin', { drug: 'Ribavirin (IV) per the NCDC protocol', dose: 'per NCDC protocol (weight-based loading then maintenance)', route: 'IV', frequency: 'per protocol', duration: '10 days', cautions: ['Start as early as possible — most benefit in the first 6 days.', 'Haemolytic anaemia: monitor Hb.', c.facts.pregnancy === 'confirmed' || c.facts.pregnancy === 'possible' ? 'Pregnancy: ribavirin is still used for Lassa because maternal mortality is very high — specialist decision.' : 'Check pregnancy status.'] },
      { why: 'Lassa fever (NCDC 2018)', urgency: 'urgent' }),
      proc('lsf_support', 'Supportive care: careful fluids, treat malaria and bacterial sepsis empirically while awaiting PCR, blood products for bleeding, dialysis for AKI', 'NCDC 2018', { urgency: 'urgent' }),
      proc('lsf_contacts', 'List all contacts (family, staff, other patients) and follow them for 21 days with daily temperature; post-exposure ribavirin for high-risk contacts per NCDC', 'NCDC', { urgency: 'urgent' }),
      ...counselAll('lsf', L.counselling),
    ];
    if (c.is('lsf_ex_isolated', 'No')) out.push(proc('lsf_not_isolated', 'NOT YET ISOLATED: isolate now and identify everyone already exposed', 'NCDC IPC', { urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [comp('lassa_bleeding_shock', 'Haemorrhage and shock', 'emergency', 'days 6–10 of illness', ['Mucosal bleeding, low BP, facial oedema'], 'Fluids, blood products; treatment centre'), AKI, comp('lassa_deafness', 'Sensorineural deafness', 'routine', 'convalescence', ['Hearing loss'], 'Audiology; counselling'), comp('nosocomial_spread', 'Spread to staff or other patients', 'emergency', 'from first contact', ['Fever in a contact within 21 days'], 'Isolate and test the contact; post-exposure prophylaxis per NCDC')],
  followUp: {
    items: [FU.temperature, FU.urineOutput, fuCheck('lassa_contacts_followed', 'Contacts followed up (21 days)', ['Yes', 'Partly', 'No'])],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Discharged by the treatment centre after recovery and negative PCR; contacts complete 21 days without fever'],
  },
};

// ── 23. Poisoning ────────────────────────────────────────────────────────
export const POISONING: ConditionTemplate = {
  id: 'poisoning', label: 'Poisoning / overdose (organophosphate, paracetamol, kerosene, others)', group: 'Internal medicine', prefix: 'psn_',
  synonyms: ['poisoning', 'overdose', 'organophosphate', 'Sniper', 'paracetamol overdose', 'kerosene ingestion', 'drug overdose'],
  complaintIds: ['poisoning'],
  history: {
    id: 'cond_poisoning', title: 'Poisoning — paracetamol timing',
    questions: [numQ('psn_para_hours', 'Hours since paracetamol ingestion', 'h'), numQ('psn_para_mgkg', 'Paracetamol taken', 'mg/kg')],
  },
  exam: {
    id: 'cond_poisoning_exam', title: 'Poisoning — atropinisation',
    questions: [exSel('psn_ex_atropinised', 'Atropinised (clear chest, HR over 80, SBP over 80, dry axillae, pupils not pinpoint)', ['Not applicable', 'Yes', 'Not yet'])],
  },
  classification: { name: 'Toxidrome; paracetamol treatment line (100 mg/L at 4 h)', source: 'Eddleston M et al. Management of acute organophosphorus pesticide poisoning. Lancet 2008;371:597-607; MHRA / Commission on Human Medicines paracetamol overdose (2012); UK TOXBASE; WHO IPCS.' },
  sources: [
    'Eddleston M, Buckley NA, Eyer P, Dawson AH. Management of acute organophosphorus pesticide poisoning. Lancet 2008;371:597-607.',
    'MHRA. Treating paracetamol overdose with intravenous acetylcysteine (2012); Pettie JM et al. SNAP 12-hour regimen (2019).',
    'WHO IPCS / UK National Poisons Information Service (TOXBASE) principles.',
  ],
  hardRules: () => ['Do not induce vomiting; no activated charcoal or gastric lavage after kerosene / petrol or caustic ingestion.', 'Every deliberate self-poisoning: mental health assessment before discharge.'],
  plan: c => {
    const L = P.conditions.poisoning;
    const op = c.is('tox_agent', 'Organophosphate / carbamate insecticide ("Sniper", DDVP, Otapiapia)') || c.is('cc_toxidrome', 'Cholinergic (salivation, sweating, small pupils, bradycardia, fasciculations, bronchorrhoea)');
    const para = c.is('tox_agent', 'Paracetamol');
    const opioid = c.is('tox_agent', 'Tramadol / codeine / opioid') || c.is('cc_toxidrome', 'Opioid (pinpoint pupils, RR under 10, drowsy)');
    const hydro = c.is('tox_agent', 'Kerosene / petrol');
    const early = c.is('tox_time', 'Under 1 hour');
    const level = c.num('cc_paracetamol_level'), hrs = c.num('psn_para_hours');
    const out: TemplateLine[] = [
      problem('psn', `Poisoning${op ? ': organophosphate' : para ? ': paracetamol' : opioid ? ': opioid' : hydro ? ': hydrocarbon' : ''}${c.is('tox_intent', 'Deliberate self-harm') ? ' (deliberate)' : ''}`, { patient: L.name, urgency: 'urgent' }),
      proc('psn_abcde', 'ABCDE; glucose; ECG (QRS / QT); call the poisons information service; keep the container', 'TOXBASE principles', { urgency: 'urgent' }),
      inv('psn_bloods', 'U&E, LFT, INR, glucose, blood gas; paracetamol and salicylate levels in every deliberate overdose', 'Severity and co-ingestion', { testId: 'eucr', urgency: 'urgent' }),
      ...counselAll('psn', L.counselling),
    ];
    if (op) {
      out.push(proc('psn_decon', 'Organophosphate: remove clothes, wash skin with soap and water (staff wear gloves); airway — suction secretions; oxygen', 'Eddleston 2008', { urgency: 'urgent' }));
      out.push(med('psn_atropine', { drug: 'Atropine', dose: '1–3 mg IV bolus, doubling every 5 minutes until atropinised, then 10–20% of the total loading dose per hour as an infusion', route: 'IV', frequency: 'repeat every 5 min, then infusion', duration: 'titrated for days', cautions: ['Target: clear chest, HR over 80, SBP over 80, dry axillae, pupils no longer pinpoint.', 'Too much: confusion, hyperthermia, absent bowel sounds — pause the infusion.'] }, { why: 'Cholinergic crisis (Eddleston 2008)', urgency: 'urgent' }));
      // CHECK: pralidoxime availability; evidence of benefit is uncertain (WHO lists it).
      out.push(refer('psn_icu', 'ICU / HDU: watch for respiratory failure and the intermediate syndrome (neck flexion weakness at 1–4 days); pralidoxime if available per protocol', 'Eddleston 2008', { urgency: 'urgent' }));
    }
    if (para) {
      const treat = (level != null && hrs != null && hrs >= 4 && level >= 100 - (hrs - 4) * 6.25) || (c.num('psn_para_mgkg') ?? 0) >= 150 || c.is('tox_time', 'Staggered over hours', 'Unknown', 'Over 24 hours', '8–24 hours');
      out.push(med('psn_nac', { drug: 'Acetylcysteine', dose: 'SNAP 12-hour regimen (100 mg/kg over 2 h, then 200 mg/kg over 10 h) or the 21-hour regimen (150, 50, 100 mg/kg)', route: 'IV', frequency: 'continuous', duration: '12–21 h; continue if INR, ALT or creatinine abnormal at the end', cautions: ['Level at 4 h after a single ingestion; treat at once if staggered, over 8 h or time unknown.', 'Anaphylactoid reaction: pause, antihistamine, restart slower.'] },
      { why: treat ? 'Above the treatment line / staggered / late (MHRA 2012)' : 'Paracetamol overdose — give if above the 100 mg/L line at 4 h', urgency: 'urgent' }));
    }
    if (opioid) out.push(med('psn_naloxone', { drug: 'Naloxone', dose: '400 micrograms (then 800 micrograms up to 2 mg)', route: 'IV / IM', frequency: 'every 2–3 min to RR over 10', duration: 'infusion if long-acting opioid', cautions: ['Tramadol also causes fits and serotonin toxicity.'] }, { why: 'Opioid toxicity', urgency: 'urgent' }));
    if (hydro) out.push(monitor('psn_hydro', 'Kerosene / petrol: no emesis, no charcoal; chest X-ray at 6 h; observe for pneumonitis (cough, tachypnoea, falling SpO₂)', { urgency: 'urgent' }));
    if (early && !hydro && !c.is('tox_agent', 'Caustic (soda, acid)')) out.push(med('psn_charcoal', { drug: 'Activated Charcoal', dose: '50 g', route: 'oral', frequency: 'once', duration: 'single dose', cautions: ['Only with a protected airway / alert patient; not for iron, alcohols, caustics or hydrocarbons.'] }, { why: 'Within 1 hour of a toxic ingestion' }));
    if (c.is('tox_intent', 'Deliberate self-harm') || c.is('tox_previous', 'Yes')) out.push(refer('psn_mh', 'Mental health / psychiatric assessment before discharge; supervision while in hospital', 'NICE CG16 / NG225', { urgency: 'soon' }));
    return out;
  },
  anticipatedComplications: [comp('respiratory_failure_tox', 'Respiratory failure', 'emergency', 'first 24–96 h (organophosphate, opioids)', ['Falling SpO₂, weak neck flexion, slow breathing'], 'Airway; ventilation; antidote'), comp('acute_liver_failure_cx', 'Acute liver failure', 'emergency', 'days 2–4 (paracetamol)', ['Jaundice, rising INR, confusion, low glucose'], 'Continue acetylcysteine; liver unit'), comp('aspiration_pneumonitis', 'Aspiration pneumonitis', 'urgent', 'first 24 h (hydrocarbons, reduced consciousness)', ['Cough, breathlessness, crackles'], 'Oxygen; chest X-ray; supportive care')],
  followUp: {
    items: [fuCheck('mh_review_done', 'Mental health review completed (deliberate self-poisoning)', ['Done', 'Not yet', 'Not applicable']), fuMeasure('inr_followup', 'INR', '')],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Medically clear (normal observations, bloods acceptable), antidote course complete, mental health review done where indicated'],
  },
};

// ── 24. Anaphylaxis ──────────────────────────────────────────────────────
export const ANAPHYLAXIS: ConditionTemplate = {
  id: 'anaphylaxis', label: 'Anaphylaxis (Resuscitation Council UK 2021)', group: 'Internal medicine', prefix: 'aph_',
  synonyms: ['anaphylaxis', 'anaphylactic shock', 'severe allergic reaction', 'angioedema'],
  complaintIds: ['anaphylaxis'],
  suggestFor: ['rash', 'asthma_attack'],
  history: {
    id: 'cond_anaphylaxis', title: 'Anaphylaxis — time',
    questions: [numQ('aph_minutes', 'Minutes since symptoms began', 'min')],
  },
  exam: {
    id: 'cond_anaphylaxis_exam', title: 'Anaphylaxis — response',
    questions: [exSel('aph_ex_response', 'Response to two doses of IM adrenaline', ['Not yet given twice', 'Improved', 'Refractory (still airway / breathing / circulation problem)'], { redFlags: ['Refractory (still airway / breathing / circulation problem)'] })],
  },
  classification: { name: 'Anaphylaxis: sudden airway and / or breathing and / or circulation problem, usually with skin / mucosal change', source: 'Resuscitation Council UK. Emergency treatment of anaphylaxis (2021); WAO 2020.' },
  sources: [
    'Resuscitation Council UK. Emergency treatment of anaphylaxis: guidelines for healthcare providers (2021).',
    'Cardona V et al. World Allergy Organization anaphylaxis guidance 2020.',
    'NICE CG134. Anaphylaxis: assessment and referral after emergency treatment (2011, updated 2020).',
  ],
  hardRules: () => ['IM adrenaline is the first treatment; antihistamines and steroids are not first-line and must not delay it.'],
  plan: c => {
    const L = P.conditions.anaphylaxis;
    const refractory = c.is('aph_ex_response', 'Refractory (still airway / breathing / circulation problem)');
    const out: TemplateLine[] = [
      problem('aph', `Anaphylaxis${refractory ? ' — REFRACTORY' : ''}`, { patient: L.name, urgency: 'urgent' }),
      med('aph_adrenaline', { drug: 'Adrenaline 1 mg/mL (1:1000)', dose: '0.5 mg (0.5 mL) adult; child by age (0.3 mg 6–12 y, 0.15 mg under 6 y)', route: 'IM, anterolateral thigh', frequency: 'repeat after 5 minutes if no better', duration: 'until stable', cautions: ['Lie flat (sit up if breathing difficulty); legs raised if hypotensive.', 'Remove the trigger (stop the infusion).'] }, { why: 'RCUK 2021', urgency: 'urgent' }),
      proc('aph_support', 'High-flow oxygen; IV crystalloid 500–1000 mL bolus (child 10 mL/kg) for hypotension; nebulised salbutamol for persistent wheeze', 'RCUK 2021', { urgency: 'urgent' }),
      inv('aph_tryptase', 'Mast cell tryptase: as soon as possible after resuscitation, at 1–2 h and at 24 h (or follow-up)', 'Confirms anaphylaxis', { testId: 'tryptase', urgency: 'soon' }),
      monitor('aph_observe', 'Observe for at least 6 hours after symptoms resolve (12 h if severe, needed 2 doses of adrenaline, asthma, or late presentation); biphasic reactions', { urgency: 'urgent' }),
      proc('aph_document', 'Record the trigger as a severe allergy (allergy list, alert); adrenaline auto-injector × 2 with training if the trigger is not a drug; referral to an allergy clinic', 'NICE CG134', { patient: L.options.allergy }),
      ...counselAll('aph', L.counselling),
    ];
    if (refractory) out.push(refer('aph_refractory', 'Refractory anaphylaxis (no better after 2 IM doses): critical care — adrenaline infusion, fluids, airway', 'RCUK 2021', { urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [comp('biphasic_reaction', 'Biphasic reaction', 'emergency', '1–72 h (most within 12 h)', ['Return of rash, wheeze, swelling, low BP'], 'IM adrenaline again; extend observation'), comp('airway_obstruction_cx', 'Airway obstruction', 'emergency', 'first hour', ['Stridor, hoarse voice, tongue swelling'], 'Adrenaline; anaesthetic airway')],
  followUp: {
    items: [fuCheck('allergy_recorded', 'Trigger recorded as a severe allergy and auto-injector supplied', ['Yes', 'No'])],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Symptom-free after the observation period; allergy recorded; auto-injector and allergy clinic referral where indicated'],
  },
};

export const MEDICINE_ACUTE_TEMPLATES: ConditionTemplate[] = [SICKLE_CRISIS, SEPSIS_MEDICAL, MALARIA, TYPHOID_FEVER, TUBERCULOSIS, STROKE, DKA_HHS, AKI_TEMPLATE, ACS_CHEST_PAIN, PNEUMONIA_CAP, LASSA_FEVER, POISONING, ANAPHYLAXIS];
