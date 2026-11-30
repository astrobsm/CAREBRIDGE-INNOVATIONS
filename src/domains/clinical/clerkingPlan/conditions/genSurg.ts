/**
 * General surgery condition templates added in the specialty audit (batch 3,
 * 30 Nov 2026): the acute abdomen, appendicitis (Alvarado), bowel obstruction,
 * typhoid ileal perforation, hernia, the child with abdominal pain
 * (intussusception), upper GI bleeding (Glasgow–Blatchford), colorectal red
 * flags (NICE NG12), anorectal conditions, obstructive jaundice, breast triple
 * assessment, breast abscess, thyroid swelling, surgical site infection, stoma
 * problems, emergency laparotomy (perioperative), abdominal trauma, and burn
 * follow-up / rehabilitation.
 *
 * The acute burn, chronic wound, diabetic foot and pressure injury templates
 * were extended in their own files (acute.ts, wounds.ts) rather than
 * duplicated here.
 *
 * Templates read the general surgery history modules and examinations
 * (clerking/modulesGenSurg.ts, examinationGenSurg.ts) by question id rather
 * than asking again. Timings and thresholds follow the cited guidance; items
 * the owner must confirm are marked CHECK and listed in the audit report.
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { comp, counselAll, CX, exMulti, exSel, followUp, FU, fuCheck, fuMeasure, inv, med, monitor, numQ, P, problem, proc, refer, sel, YNU } from './kit';

const BLOODS = (id: string, text: string, why: string, urgency: TemplateLine['urgency'] = 'urgent'): TemplateLine =>
  inv(id, text, why, { testId: 'fbc', analytes: ['hb', 'wbc', 'plt', 'na', 'k', 'creatinine', 'glucose', 'lactate'], urgency });
const PREGNANCY = (id: string, c: ConditionContext): TemplateLine | null =>
  c.facts.sex === 'female' && c.facts.ageYears != null && c.facts.ageYears >= 10 && c.facts.ageYears <= 55
    ? inv(id, 'Pregnancy test (urine or serum β-hCG) before imaging or theatre', 'Every woman of reproductive age with abdominal pain: exclude ectopic pregnancy (WSES 2020)', { testId: 'pregnancy_test', urgency: 'urgent' })
    : null;
const push = (out: TemplateLine[], l: TemplateLine | null) => { if (l) out.push(l); };
const PERITONISM = ['Localised (guarding / rebound in one area)', 'Generalised (guarding everywhere, board-like rigidity)'];

const AKI = comp('aki', 'Acute kidney injury', 'urgent', 'first 72 h', ['Urine output under 0.5 mL/kg/h for 6 h', 'Rising creatinine / urea'], 'Fluid status, stop nephrotoxins (NSAIDs, aminoglycosides), catheter; renal referral per KDIGO');
const LEAK = comp('anastomotic_leak', 'Anastomotic leak / intra-abdominal collection', 'emergency', 'days 3–10 after bowel surgery', ['New or worse abdominal pain, peritonism', 'Tachycardia, fever, ileus, rising CRP', 'Bowel content in a drain or the wound'], 'CT with contrast; resuscitate and antibiotics; return to theatre or image-guided drainage');
const BURST = comp('burst_abdomen', 'Burst abdomen (fascial dehiscence)', 'emergency', 'days 5–14 after laparotomy', ['Salmon-pink fluid from the wound', 'Wound edges separating with bowel visible'], 'Cover with warm saline-soaked packs; theatre for closure');
const ILEUS = comp('prolonged_ileus', 'Prolonged ileus', 'routine', 'days 3–7', ['Vomiting, distension, no flatus beyond day 4–5'], 'Nasogastric tube, correct potassium and magnesium, limit opioids; CT to exclude a leak or obstruction');
const BOWEL_FN = fuCheck('bowel_function', 'Bowel function', ['Opened bowels', 'Flatus only', 'Neither']);
const ABDO_SIGNS = fuCheck('abdominal_signs', 'Abdominal signs', ['Settling', 'Unchanged', 'Worse / new peritonism']);
const WOUND_CHECK = fuCheck('surgical_wound', 'Surgical wound', ['Clean and healing', 'Red / discharging', 'Gaping', 'Healed']);

// ── Acute abdomen ─────────────────────────────────────────────────────────
export const ACUTE_ABDOMEN: ConditionTemplate = {
  id: 'acute_abdomen', label: 'Acute abdomen (surgical assessment)', group: 'General surgery', prefix: 'aa_',
  synonyms: ['acute abdomen', 'surgical abdomen', 'peritonitis', 'perforated viscus', 'abdominal pain'],
  complaintIds: ['acute_abdomen', 'abdominal_pain', 'epigastric_pain', 'ruq_pain', 'lif_pain'],
  suggestFor: ['vomiting', 'abdominal_swelling', 'postop_abdomen'],
  history: {
    id: 'cond_acute_abdomen', title: 'Acute abdomen — timings',
    questions: [
      numQ('aa_hours', 'Hours since the pain started', 'h'),
      numQ('aa_last_meal', 'Hours since last food or drink (theatre)', 'h'),
      sel('aa_analgesia', 'Analgesia given so far', ['None yet', 'Paracetamol', 'NSAID', 'Opioid', 'Unknown']),
    ],
  },
  exam: {
    id: 'cond_acute_abdomen_exam', title: 'Acute abdomen — working diagnosis and risk',
    questions: [
      exSel('aa_ex_working', 'Working diagnosis after examination', ['Perforated viscus / peritonitis', 'Appendicitis', 'Bowel obstruction', 'Strangulated hernia', 'Cholecystitis / biliary', 'Pancreatitis',
        'Gynaecological / pregnancy-related', 'Urological', 'Mesenteric ischaemia / aneurysm', 'Non-specific abdominal pain', 'Uncertain']),
      numQ('aa_ex_lactate', 'Lactate', 'mmol/L'),
      numQ('aa_ex_nela', 'NELA predicted mortality (if a laparotomy is likely)', '%'),
    ],
  },
  classification: { name: 'Clinical working diagnosis; sepsis (NICE NG51); NELA risk for emergency laparotomy', source: 'NICE NG51 Sepsis (2016, updated 2024). National Emergency Laparotomy Audit (NELA) risk model; RCS / NELA standards for the high-risk general surgical patient (2018).' },
  sources: [
    'NICE NG51. Sepsis: recognition, diagnosis and early management (2016, updated 2024).',
    'Royal College of Surgeons of England. The high-risk general surgical patient: raising the standard (2018); NELA reports.',
    'Di Saverio S et al. WSES Jerusalem guidelines for appendicitis. World J Emerg Surg 2020;15:27; Tarasconi A et al. WSES perforated peptic ulcer. 2020;15:3.',
    'Bailey & Love\'s Short Practice of Surgery, 28th ed. (2023).',
  ],
  hardRules: c => {
    const out = ['Give analgesia early (IV paracetamol and titrated opioid): it does not mask the diagnosis.'];
    if (c.facts.sex === 'female' && (c.facts.ageYears == null || (c.facts.ageYears >= 10 && c.facts.ageYears <= 55))) out.push('Pregnancy test in every woman of reproductive age with abdominal pain, before imaging or theatre.');
    if (c.is('as_peritonism', PERITONISM[1]) || c.is('as_erect_cxr', 'Free gas under the diaphragm')) out.push('Generalised peritonitis / free gas: resuscitate and operate — do not delay for imaging that will not change the decision.');
    return out;
  },
  plan: c => {
    const L = P.conditions.acute_abdomen;
    const working = String(c.a('aa_ex_working') ?? '');
    const peritonitis = c.is('as_peritonism', ...PERITONISM) || c.is('abdo_tenderness', 'Rebound / peritonism', 'Board-like rigidity', 'Guarding') || working.startsWith('Perforated');
    const freeGas = c.is('as_erect_cxr', 'Free gas under the diaphragm');
    const lactate = c.num('aa_ex_lactate');
    const nela = c.num('aa_ex_nela');
    const sepsis = c.facts.sepsis || (lactate != null && lactate >= 2);
    const obstructed = c.is('gs_flatus', 'No — not since the pain started') || c.is('gi_vomiting', 'Bile (green)', 'Faeculent') || working === 'Bowel obstruction';
    const out: TemplateLine[] = [
      problem('aa', `Acute abdomen${working && working !== 'Not examined' ? `: ${working}` : ''}${peritonitis ? ' — PERITONISM' : ''}${freeGas ? ' — FREE GAS' : ''}`, { patient: L.name, urgency: peritonitis || sepsis ? 'urgent' : 'soon' }),
      proc('aa_resus', 'Resuscitate: oxygen if needed, two IV cannulas, crystalloid, urinary catheter with hourly urine output if unwell; nil by mouth; analgesia (IV paracetamol and titrated opioid)', 'Acute abdomen', { urgency: 'urgent', patient: L.options.assessment }),
      BLOODS('aa_bloods', 'FBC, U&E, LFT, amylase / lipase, CRP, glucose, lactate (blood gas), group and save; blood cultures if febrile', 'Severity, cause and theatre readiness'),
      inv('aa_urine', 'Urinalysis', 'Urinary cause; glucose / ketones', { testId: 'urinalysis' }),
      inv('aa_imaging', 'Erect chest X-ray (free gas); abdominal ultrasound; CT abdomen and pelvis when the diagnosis is uncertain and the patient is stable', 'Cause of the acute abdomen', { testId: 'ct', urgency: 'urgent' }),
      monitor('aa_obs', 'Observations at least 4-hourly (hourly if septic); reassess the abdomen by the same senior clinician — active observation'),
      ...counselAll('aa', L.counselling),
    ];
    push(out, PREGNANCY('aa_preg', c));
    if (obstructed) out.push(proc('aa_ng', 'Nasogastric tube on free drainage; IV fluids with potassium; strict fluid balance', 'Vomiting / obstruction', { urgency: 'urgent' }));
    if (sepsis || peritonitis) out.push(med('aa_abx', { drug: 'Broad-spectrum IV antibiotic per local guideline (e.g. ceftriaxone + metronidazole, or piperacillin-tazobactam)', dose: 'per local guideline / renal function', route: 'IV', frequency: 'per drug', duration: 'review at source control; usually 4 days after adequate source control (STOP-IT)',
      cautions: [c.facts.penicillinAllergy ? 'PENICILLIN ALLERGY recorded: avoid piperacillin-tazobactam.' : 'Check allergies.', 'Blood cultures first, without delaying the first dose beyond 1 hour.'] },
    { why: 'Peritonitis / sepsis: antibiotics within 1 hour (NICE NG51)', urgency: 'urgent', patient: P.medicines.dripAntibiotic() }));
    if (peritonitis || freeGas) out.push(proc('aa_laparotomy', 'Emergency laparotomy / laparoscopy for source control once resuscitated (see Emergency laparotomy template)', 'Peritonitis / perforation', { urgency: 'urgent', patient: L.options.surgery }));
    if ((nela != null && nela >= 5) || sepsis) out.push(refer('aa_highrisk', 'High-risk patient: consultant surgeon and consultant anaesthetist in theatre; book critical care (NELA risk 5% or more)', 'RCS high-risk general surgical patient standards', { urgency: 'urgent' }));
    if (working === 'Non-specific abdominal pain') out.push(followUp('aa_nsap', 'Within 24–48 hours', 'Review: discharge with clear advice only when pain has settled, eating, observations normal', 1, { patient: 'A check that the tummy pain has settled' }));
    if (c.facts.elderly || c.is('gs_af', 'Yes')) out.push(inv('aa_ecg', '12-lead ECG', 'Older patient / AF: myocardial infarction and mesenteric ischaemia mimic an acute abdomen', { testId: 'ecg' }));
    return out;
  },
  anticipatedComplications: [CX.sepsis, AKI, LEAK, CX.woundInfection, CX.vte, ILEUS],
  followUp: {
    items: [FU.pain, FU.temperature, ABDO_SIGNS, BOWEL_FN, FU.urineOutput],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Cause treated or excluded; pain controlled on oral analgesia, eating and drinking, observations normal', 'Clear advice on when to return'],
  },
};

// ── Appendicitis (Alvarado) ───────────────────────────────────────────────

/** Alvarado score (Alvarado A. Ann Emerg Med 1986;15:557) from the clerking: null items count as 0; the count of items found is reported. */
export function alvarado(c: ConditionContext): { score: number; documented: number } {
  let score = 0, documented = 0;
  const add = (has: boolean | null, pts: number) => { if (has != null) documented++; if (has) score += pts; };
  const yn = (id: string, yes: string[]) => (c.has(id) ? c.is(id, ...yes) : null);
  add(yn('gs_migration', ['Yes']), 1);
  add(yn('gs_anorexia', ['Yes']), 1);
  add(c.has('gs_vomit_order') ? !c.is('gs_vomit_order', 'No vomiting', 'Unknown') : c.has('gi_vomiting') ? !c.is('gi_vomiting', 'None', 'Unknown') : null, 1);
  add(c.has('as_max_tender') || c.has('as_mcburney') ? (c.is('as_max_tender', 'Right iliac fossa') || c.is('as_mcburney', 'Yes')) : null, 2);
  add(c.has('as_peritonism') || c.has('abdo_tenderness') ? (c.is('as_peritonism', ...PERITONISM) || c.is('abdo_tenderness', 'Rebound / peritonism')) : null, 1);
  add(c.has('app_ex_temp') ? c.is('app_ex_temp', 'Yes') : c.facts.febrile ? true : null, 1);
  const wbc = c.num('app_ex_wcc') ?? c.facts.labs.wbc ?? null;
  add(wbc != null ? wbc > 10 : null, 2);
  add(yn('app_ex_neutrophils', ['Yes']), 1);
  return { score, documented };
}

export const APPENDICITIS: ConditionTemplate = {
  id: 'appendicitis', label: 'Suspected appendicitis (Alvarado, WSES 2020)', group: 'General surgery', prefix: 'app_',
  synonyms: ['appendicitis', 'acute appendicitis', 'appendix', 'grumbling appendix', 'appendix mass'],
  complaintIds: ['rif_pain'],
  suggestFor: ['acute_abdomen', 'abdominal_pain', 'child_abdomen'],
  history: {
    id: 'cond_appendicitis', title: 'Appendicitis details',
    questions: [
      numQ('app_hours', 'Hours since the pain started', 'h', { hint: 'Over 48–72 h: perforation and appendix mass become more likely.' }),
      sel('app_previous', 'Similar episodes before', YNU),
    ],
  },
  exam: {
    id: 'cond_appendicitis_exam', title: 'Appendicitis — score items and imaging',
    questions: [
      exSel('app_ex_temp', 'Temperature 37.3 °C or more', ['Yes', 'No']),
      numQ('app_ex_wcc', 'White cell count', '× 10⁹/L'),
      exSel('app_ex_neutrophils', 'Neutrophils over 75%', ['Yes', 'No']),
      numQ('app_ex_crp', 'CRP', 'mg/L'),
      exSel('app_ex_complicated', 'Complicated features', ['None', 'Right iliac fossa mass', 'Generalised peritonitis', 'Abscess on imaging', 'Appendicolith on imaging', 'Perforation on imaging'],
        { redFlags: ['Generalised peritonitis', 'Perforation on imaging'] }),
    ],
  },
  classification: { name: 'Alvarado score (0–10): 1–4 low, 5–6 intermediate, 7–10 high risk', source: 'Alvarado A. A practical score for the early diagnosis of acute appendicitis. Ann Emerg Med 1986;15:557-564. Di Saverio S et al. World J Emerg Surg 2020;15:27.' },
  sources: [
    'Di Saverio S, Podda M, De Simone B, et al. Diagnosis and treatment of acute appendicitis: 2020 update of the WSES Jerusalem guidelines. World J Emerg Surg 2020;15:27.',
    'Alvarado A. Ann Emerg Med 1986;15:557-564.',
    'Sawyer RG et al. Trial of short-course antimicrobial therapy for intraabdominal infection (STOP-IT). N Engl J Med 2015;372:1996-2005.',
    'CODA Collaborative. A randomized trial comparing antibiotics with appendectomy for appendicitis. N Engl J Med 2020;383:1907-1919.',
  ],
  hardRules: c => {
    const out = ['Analgesia must not be withheld while the diagnosis is made.'];
    if (c.is('app_ex_complicated', 'Generalised peritonitis', 'Perforation on imaging')) out.push('Perforated appendicitis with generalised peritonitis: resuscitate, antibiotics and appendicectomy without delay.');
    return out;
  },
  plan: c => {
    const L = P.conditions.appendicitis;
    const { score, documented } = alvarado(c);
    const complicated = c.is('app_ex_complicated', 'Generalised peritonitis', 'Perforation on imaging', 'Abscess on imaging', 'Right iliac fossa mass');
    const mass = c.is('app_ex_complicated', 'Right iliac fossa mass', 'Abscess on imaging');
    const imagingPositive = c.is('as_ultrasound', 'Inflamed appendix / right iliac fossa collection');
    const band = score >= 7 ? 'high' : score >= 5 ? 'intermediate' : 'low';
    const child = c.facts.isChild;
    const out: TemplateLine[] = [
      problem('app', `Suspected appendicitis: Alvarado ${score}/10 (${band} risk; ${documented} of 8 items documented)${complicated ? ` — ${c.a('app_ex_complicated')}` : ''}`, { patient: L.name, urgency: band === 'high' || complicated ? 'urgent' : 'soon' }),
      inv('app_bloods', 'FBC with differential, CRP, U&E; urinalysis', 'Alvarado / AIR items and severity', { testId: 'fbc', analytes: ['wbc', 'crp', 'na', 'creatinine'], urgency: 'urgent' }),
      ...counselAll('app', L.counselling),
    ];
    push(out, PREGNANCY('app_preg', c));
    if (band !== 'high' || child || c.facts.sex === 'female') out.push(inv('app_us', `Ultrasound of the right iliac fossa${c.facts.sex === 'female' ? ' and pelvis (ovaries)' : ''}; CT if still uncertain in an adult (low-dose CT where available)`, 'Imaging for intermediate / uncertain cases, children and women (WSES 2020)', { testId: 'ultrasound', urgency: 'soon' }));
    if (mass) {
      out.push(proc('app_mass', 'Appendix mass / abscess: IV antibiotics; image-guided drainage of an abscess over 3–4 cm; interval appendicectomy not routine under 40 — over 40, colonoscopy / CT to exclude caecal cancer', 'WSES 2020', { urgency: 'soon' }));
    } else if (band === 'high' || imagingPositive || complicated) {
      out.push(proc('app_surgery', 'Appendicectomy (laparoscopic where available) within 24 h of diagnosis; send the appendix for histology', 'High Alvarado score / imaging-confirmed appendicitis (WSES 2020)', { urgency: 'urgent', patient: L.options.surgery }));
      out.push(med('app_prophylaxis', { drug: 'Antibiotic prophylaxis per local guideline (e.g. cefuroxime + metronidazole, or co-amoxiclav)', dose: 'per local guideline (by weight in a child)', route: 'IV', frequency: 'single dose within 60 min before incision', duration: complicated ? 'complicated: continue 3–5 days after surgery' : 'uncomplicated: no post-operative antibiotics', cautions: [c.facts.penicillinAllergy ? 'PENICILLIN ALLERGY recorded: avoid co-amoxiclav; use a non-penicillin regimen per guideline.' : 'Check allergies.'] },
        { why: 'WSES 2020; STOP-IT', urgency: 'urgent' }));
      if (!complicated && !child) out.push(proc('app_abx_first', 'Option to discuss: antibiotics-first for CT-confirmed uncomplicated appendicitis without an appendicolith (recurrence about 25–40% at 1–5 years; CODA 2020)', 'Shared decision', { patient: L.options.antibiotics }));
    } else if (band === 'intermediate') {
      out.push(monitor('app_observe', 'Active observation: repeat examination and score in 6–12 h by a senior; imaging as above; nil by mouth until decided', { urgency: 'soon' }));
    } else {
      out.push(monitor('app_low', 'Low score: look for another cause (urine, gynaecological, gastroenteritis, constipation, mesenteric adenitis in children); discharge only with clear safety-net advice and review within 24 h if not settling'));
    }
    if (child) out.push(refer('app_paeds', 'Paediatric surgery / anaesthesia for a child; doses by weight', 'Child with suspected appendicitis', { urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [
    comp('app_perforation', 'Perforation / peritonitis', 'emergency', 'over 24–48 h from onset', ['Pain spreading across the abdomen', 'Rising fever and pulse', 'Generalised guarding'], 'Resuscitate, IV antibiotics, urgent appendicectomy and washout'),
    comp('app_collection', 'Pelvic / intra-abdominal collection after surgery', 'urgent', 'days 5–10', ['Swinging fever', 'Diarrhoea, tenesmus, pelvic pain'], 'CT / ultrasound and image-guided drainage; antibiotics'),
    CX.woundInfection, ILEUS, CX.vte,
  ],
  followUp: {
    items: [FU.pain, FU.temperature, WOUND_CHECK, BOWEL_FN, FU.histology],
    reviewIntervalDays: 10,
    dischargeCriteria: ['Wound healed, eating, bowels open, histology reviewed (appendiceal neoplasm excluded)'],
  },
};

// ── Bowel obstruction ─────────────────────────────────────────────────────
export const BOWEL_OBSTRUCTION: ConditionTemplate = {
  id: 'bowel_obstruction', label: 'Bowel obstruction (adhesions, hernia, volvulus, tumour)', group: 'General surgery', prefix: 'bo_',
  synonyms: ['bowel obstruction', 'intestinal obstruction', 'small bowel obstruction', 'large bowel obstruction', 'SBO', 'LBO'],
  complaintIds: ['bowel_obstruction'],
  suggestFor: ['vomiting', 'constipation', 'abdominal_swelling', 'acute_abdomen', 'irreducible_hernia'],
  history: {
    id: 'cond_bowel_obstruction', title: 'Obstruction details',
    questions: [
      numQ('bo_hours', 'Hours since the obstruction started', 'h'),
      sel('bo_previous', 'Similar obstruction before', ['No', 'Yes — settled without surgery', 'Yes — needed surgery', 'Unknown']),
    ],
  },
  exam: {
    id: 'cond_bowel_obstruction_exam', title: 'Obstruction — cause and strangulation',
    questions: [
      exSel('bo_ex_level', 'Level', ['Small bowel', 'Large bowel', 'Uncertain']),
      exSel('bo_ex_cause', 'Likely cause', ['Adhesions (previous surgery)', 'Hernia', 'Sigmoid volvulus', 'Colorectal tumour', 'Intussusception', 'Worm bolus (child)', 'Abdominal tuberculosis', 'Uncertain']),
      exMulti('bo_ex_strangulation', 'Strangulation / ischaemia features', ['None', 'Constant pain', 'Peritonism', 'Fever', 'Tachycardia', 'Rising lactate / acidosis', 'Tender irreducible hernia'],
        { redFlags: ['Constant pain', 'Peritonism', 'Rising lactate / acidosis', 'Tender irreducible hernia'] }),
      exSel('bo_ex_contrast', 'Water-soluble contrast study (adhesions)', ['Not done', 'Contrast in the colon by 24 h', 'No contrast in the colon by 24 h']),
      numQ('bo_ex_caecum', 'Caecal diameter on X-ray / CT', 'cm'),
    ],
  },
  classification: { name: 'Level (small / large bowel), cause and strangulation', source: 'Ten Broek RPG et al. Bologna guidelines for adhesive small bowel obstruction: 2017 update (WSES). World J Emerg Surg 2018;13:24. Vogel JD et al. ASCRS colonic volvulus guideline. Dis Colon Rectum 2016;59:589.' },
  sources: [
    'Ten Broek RPG, Krielen P, Di Saverio S, et al. Bologna guidelines for diagnosis and management of adhesive small bowel obstruction (ASBO): 2017 update. World J Emerg Surg 2018;13:24.',
    'Vogel JD, Feingold DL, Stewart DB, et al. Clinical practice guidelines for colon volvulus and acute colonic pseudo-obstruction. Dis Colon Rectum 2016;59:589-600.',
    'Pisano M et al. 2017 WSES guidelines on colon and rectal cancer emergencies: obstruction and perforation. World J Emerg Surg 2018;13:36.',
  ],
  hardRules: c => {
    const out = ['Examine every hernial orifice in bowel obstruction.'];
    if (c.is('bo_ex_strangulation', 'Constant pain', 'Peritonism', 'Fever', 'Tachycardia', 'Rising lactate / acidosis', 'Tender irreducible hernia')) out.push('Features of strangulation: operate now — no trial of conservative management.');
    return out;
  },
  plan: c => {
    const L = P.conditions.bowel_obstruction;
    const cause = String(c.a('bo_ex_cause') ?? '');
    const strangulated = c.is('bo_ex_strangulation', 'Constant pain', 'Peritonism', 'Fever', 'Tachycardia', 'Rising lactate / acidosis', 'Tender irreducible hernia');
    const caecum = c.num('bo_ex_caecum');
    const out: TemplateLine[] = [
      problem('bo', `Bowel obstruction${c.a('bo_ex_level') && !c.is('bo_ex_level', 'Not examined') ? ` (${c.a('bo_ex_level')})` : ''}${cause && cause !== 'Not examined' ? `: ${cause}` : ''}${strangulated ? ' — STRANGULATION FEATURES' : ''}`, { patient: L.name, urgency: 'urgent' }),
      proc('bo_drip_suck', 'Drip and suck: nil by mouth, nasogastric tube on free drainage, IV fluids with potassium, urinary catheter and fluid balance chart', 'Decompression and resuscitation', { urgency: 'urgent', patient: L.options.dripSuck }),
      BLOODS('bo_bloods', 'FBC, U&E, potassium, magnesium, lactate, group and save', 'Dehydration, electrolytes, ischaemia'),
      inv('bo_imaging', 'Abdominal X-ray; CT abdomen and pelvis with contrast where available (cause, closed loop, ischaemia)', 'Cause and level', { testId: 'ct', urgency: 'urgent' }),
      monitor('bo_monitor', 'Hourly urine output, 4-hourly observations and abdominal review; nasogastric aspirate volume', { urgency: 'urgent' }),
      ...counselAll('bo', L.counselling),
    ];
    if (strangulated) out.push(proc('bo_theatre', 'Emergency laparotomy: relieve the obstruction, resect non-viable bowel', 'Strangulation / ischaemia', { urgency: 'urgent', patient: L.options.surgery }));
    else if (cause.startsWith('Adhesions')) {
      out.push(proc('bo_gastrografin', 'Water-soluble contrast (Gastrografin 100 mL) via the nasogastric tube with an X-ray at 24 h; contrast in the colon predicts resolution', 'Adhesive SBO without strangulation (Bologna 2017)', { urgency: 'soon' }));
      if (c.is('bo_ex_contrast', 'No contrast in the colon by 24 h')) out.push(proc('bo_asbo_surgery', 'No contrast in the colon by 24 h (or not resolving by 72 h): laparotomy / laparoscopic adhesiolysis', 'Bologna 2017', { urgency: 'urgent' }));
    }
    if (cause === 'Sigmoid volvulus') out.push(proc('bo_volvulus', 'Endoscopic (or rigid sigmoidoscopic) decompression and flatus tube; then sigmoid colectomy in the same admission; gangrene or failed decompression — laparotomy (Hartmann)', 'ASCRS 2016', { urgency: 'urgent' }));
    if (cause === 'Hernia') out.push(proc('bo_hernia', 'Urgent hernia repair with assessment of bowel viability (Hernia template)', 'Obstructed hernia', { urgency: 'urgent' }));
    if (cause === 'Colorectal tumour') out.push(proc('bo_tumour', `CT staging; ${caecum != null && caecum >= 10 ? `caecum ${caecum} cm — impending perforation: surgery now; ` : ''}resection (right: anastomosis; left: Hartmann or anastomosis ± stoma) or a defunctioning stoma / stent as a bridge (WSES 2018); colorectal MDT`, 'Obstructing colorectal cancer', { urgency: 'urgent' }));
    if (cause === 'Worm bolus (child)') out.push(proc('bo_worms', 'Conservative first (drip and suck); anthelmintic once the obstruction has settled; laparotomy for peritonism or failure', 'Ascaris obstruction', { urgency: 'soon' }));
    if (cause === 'Abdominal tuberculosis') out.push(refer('bo_tb', 'Physicians: anti-TB therapy; surgery for complete obstruction or perforation (strictureplasty / limited resection)', 'Abdominal TB'));
    out.push(refer('bo_vte', 'VTE risk assessment and prophylaxis once bleeding risk allows (Caprini)', 'Immobile surgical patient'));
    return out;
  },
  anticipatedComplications: [
    comp('bo_strangulation', 'Strangulation / perforation', 'emergency', 'any time while obstructed', ['Pain becoming constant', 'Peritonism, fever, tachycardia', 'Rising lactate'], 'Theatre now'),
    comp('bo_aspiration', 'Aspiration of vomit', 'urgent', 'while vomiting', ['Coughing after vomiting, falling SpO₂', 'New chest crackles'], 'Nasogastric decompression, head up, chest X-ray, antibiotics if pneumonia'),
    AKI,
    comp('bo_electrolytes', 'Hypokalaemia / electrolyte imbalance', 'urgent', 'first days', ['Low potassium or magnesium', 'Arrhythmia, ileus'], 'Replace electrolytes; ECG'),
    LEAK, CX.vte,
  ],
  followUp: {
    items: [ABDO_SIGNS, BOWEL_FN, fuMeasure('ng_aspirate', 'Nasogastric aspirate (24 h)', 'mL'), FU.urineOutput, FU.pain],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Obstruction resolved (bowels open, tolerating diet) and the cause treated or planned'],
  },
};

// ── Typhoid ileal perforation ─────────────────────────────────────────────
export const TYPHOID_PERFORATION: ConditionTemplate = {
  id: 'typhoid_perforation', label: 'Typhoid (enteric) ileal perforation', group: 'General surgery', prefix: 'tp_',
  synonyms: ['typhoid perforation', 'enteric perforation', 'ileal perforation', 'typhoid ileal perforation'],
  complaintIds: ['typhoid_perforation'],
  suggestFor: ['acute_abdomen'],
  history: {
    id: 'cond_typhoid_perforation', title: 'Typhoid perforation details',
    questions: [
      numQ('tp_fever_days', 'Days of fever before the pain became generalised', 'days'),
      numQ('tp_hours', 'Hours since the pain became generalised (perforation)', 'h', { hint: 'Delay beyond 24 h is linked with higher mortality in West African series.' }),
      sel('tp_antibiotics', 'Antibiotics already given for typhoid', ['None', 'Oral (e.g. ciprofloxacin)', 'IV ceftriaxone', 'Other / unknown']),
    ],
  },
  exam: {
    id: 'cond_typhoid_perforation_exam', title: 'Typhoid perforation — physiology and operative findings',
    questions: [
      exSel('tp_ex_shock', 'Haemodynamics', ['Stable', 'Responds to fluids', 'Shocked despite fluids'], { redFlags: ['Shocked despite fluids'] }),
      exSel('tp_ex_findings', 'Perforations found at laparotomy', ['Not yet operated', 'Single', 'Two or three', 'Multiple / friable ileum']),
      exSel('tp_ex_contamination', 'Peritoneal contamination', ['Not yet operated', 'Mild (localised)', 'Moderate', 'Gross faecal']),
    ],
  },
  classification: { name: 'Number of perforations and contamination; physiology', source: 'WHO. Typhoid fever (2023 fact sheet); Ugochukwu AI et al. Typhoid intestinal perforation in Nigeria; Ekenze SO et al. Ann Afr Med (West African surgical series).' },
  sources: [
    'World Health Organization. Typhoid and other invasive salmonellosis: surveillance standards and fact sheet (2018–2023).',
    'Sartelli M et al. WSES guidelines for management of intra-abdominal infections. World J Emerg Surg 2017;12:29.',
    'West African surgical series of typhoid intestinal perforation (Nigeria, Ghana): early surgery after resuscitation, segmental resection for multiple perforations, delayed primary skin closure.',
  ],
  hardRules: () => [
    'Do not wait for a Widal test or blood culture to decide: generalised peritonitis after enteric fever is a surgical emergency.',
    'Resuscitate before theatre, then operate without delay.',
  ],
  plan: c => {
    const L = P.conditions.typhoid_perforation;
    const shocked = c.is('tp_ex_shock', 'Shocked despite fluids');
    const finding = String(c.a('tp_ex_findings') ?? '');
    const gross = c.is('tp_ex_contamination', 'Gross faecal');
    const hours = c.num('tp_hours');
    const out: TemplateLine[] = [
      problem('tp', `Typhoid ileal perforation${hours != null ? ` (${hours} h since perforation)` : ''}${shocked ? ' — SEPTIC SHOCK' : ''}`, { patient: L.name, urgency: 'urgent' }),
      proc('tp_resus', 'Resuscitate: two large IV cannulas, crystalloid boluses to perfusion and urine output, correct potassium, urinary catheter, nasogastric tube; oxygen', 'Septic, dehydrated patient', { urgency: 'urgent', patient: L.options.resuscitation }),
      BLOODS('tp_bloods', 'FBC, U&E, electrolytes, glucose, lactate, blood culture, malaria test, group and cross-match', 'Sepsis, renal function, transfusion'),
      // CHECK: empirical regimen against the local Salmonella Typhi resistance pattern (fluoroquinolone resistance is common).
      med('tp_abx', { drug: 'Ceftriaxone + metronidazole (per local guideline)', dose: c.facts.isChild ? 'by weight per local paediatric guideline' : 'ceftriaxone 2 g; metronidazole 500 mg', route: 'IV', frequency: c.facts.isChild ? 'per guideline' : 'ceftriaxone once daily; metronidazole every 8 hours', duration: '10–14 days in all (typhoid), adjusted to culture',
        cautions: ['Blood culture first; do not delay the first dose.', 'Fluoroquinolone resistance is common in Salmonella Typhi.'] }, { why: 'Covers S. Typhi and gut flora (WHO; WSES 2017)', urgency: 'urgent', patient: P.medicines.dripAntibiotic() }),
      proc('tp_laparotomy', 'Laparotomy as soon as resuscitated: copious warm saline lavage; debride and close a single perforation in two layers; segmental resection and anastomosis for multiple / friable perforations; ileostomy if late, gross contamination or unstable', 'Source control', { urgency: 'urgent', patient: L.options.surgery }),
      proc('tp_skin', 'Leave the skin open (delayed primary closure at 3–5 days) or loose closure — wound infection is very common', 'High SSI rate after typhoid perforation'),
      monitor('tp_obs', 'Hourly observations and urine output; HDU / ICU care where available; early enteral nutrition', { urgency: 'urgent' }),
      refer('tp_public', 'Notify the local public health office; screen symptomatic household members; safe water and food hygiene advice', 'Typhoid is notifiable'),
      ...counselAll('tp', L.counselling),
    ];
    if (finding === 'Multiple / friable ileum' || gross || shocked) out.push(proc('tp_stoma', 'Consider an ileostomy (exteriorisation) rather than a primary anastomosis', 'Multiple perforations, gross contamination or shock', { urgency: 'urgent' }));
    if (hours != null && hours > 24) out.push(refer('tp_late', 'Late presentation (over 24 h): higher risk of re-perforation, fistula and death — senior surgeon and anaesthetist; critical care', 'Delay', { urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [
    comp('tp_ssi', 'Wound infection / burst abdomen', 'urgent', 'days 3–10', ['Pus or offensive discharge', 'Salmon-pink fluid, gaping wound'], 'Open and drain; dressings / NPWT; theatre for a burst abdomen'),
    comp('tp_reperforation', 'Re-perforation / faecal fistula', 'emergency', 'days 3–14', ['Faeculent discharge from the wound or drain', 'Return of peritonism, fever'], 'Resuscitate; CT; re-laparotomy (ileostomy) or fistula care'),
    comp('tp_abscess', 'Intra-abdominal abscess', 'urgent', 'days 5–14', ['Swinging fever', 'Pelvic pain, diarrhoea'], 'Ultrasound / CT and drainage'),
    CX.sepsis, AKI, BURST,
  ],
  followUp: {
    items: [WOUND_CHECK, FU.temperature, BOWEL_FN, fuMeasure('tp_drain_output', 'Drain / fistula output (24 h)', 'mL'), FU.weight],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Afebrile, eating, wound clean or healing by secondary intention, antibiotic course completed', 'Stoma (if any) managed by the patient with reversal planned'],
  },
};

// ── Hernia ────────────────────────────────────────────────────────────────
export const HERNIA: ConditionTemplate = {
  id: 'hernia', label: 'Hernia (groin, umbilical, incisional; child and adult)', group: 'General surgery', prefix: 'hn_',
  synonyms: ['hernia', 'inguinal hernia', 'femoral hernia', 'umbilical hernia', 'incisional hernia', 'herniorrhaphy', 'hernioplasty'],
  complaintIds: ['hernia', 'irreducible_hernia', 'child_groin'],
  suggestFor: ['groin_lump', 'scrotal_swelling'],
  history: {
    id: 'cond_hernia', title: 'Hernia — fitness and wishes',
    questions: [
      sel('hn_fitness', 'Fitness for elective surgery', ['Fit', 'Needs optimisation (weight, smoking, diabetes, cough, prostate)', 'High anaesthetic risk']),
      sel('hn_wish', 'Patient’s wish', ['Wants repair', 'Prefers to wait', 'Undecided']),
    ],
  },
  exam: {
    id: 'cond_hernia_exam', title: 'Hernia classification',
    questions: [
      exSel('hn_ex_ehs', 'EHS groin classification', ['Lateral (indirect)', 'Medial (direct)', 'Femoral', 'Not a groin hernia']),
      exSel('hn_ex_size', 'Defect size', ['Under 1.5 cm', '1.5–3 cm', 'Over 3 cm']),
    ],
  },
  classification: { name: 'European Hernia Society (EHS) groin and ventral hernia classification', source: 'Miserez M et al. The European hernia society groin hernia classification. Hernia 2007;11:113-116. HerniaSurge Group. Hernia 2018;22:1-165.' },
  sources: [
    'HerniaSurge Group. International guidelines for groin hernia management. Hernia 2018;22:1-165.',
    'Henriksen NA et al. Guidelines for treatment of umbilical and epigastric hernias (EHS / AHS). Br J Surg 2020;107:171-190.',
    'Birindelli A et al. 2017 update of the WSES guidelines for emergency repair of complicated abdominal wall hernias. World J Emerg Surg 2017;12:37.',
    'BAPS / NICE CKS: inguinal hernia and hydrocele in children.',
  ],
  hardRules: c => {
    const out: string[] = [];
    if (c.is('hx_reducible', 'Irreducible, tender and tense') || c.is('he_skin', 'Yes') || c.is('he_obstruction', 'Yes') || c.is('as_hernia_orifices', 'Irreducible, tender (strangulation?)'))
      out.push('Tender, irreducible hernia: emergency surgery; no forceful reduction (taxis) of a tense, tender hernia.');
    return out;
  },
  plan: c => {
    const L = P.conditions.hernia;
    const site = String(c.a('hx_site') ?? c.a('he_site') ?? '');
    const strangulated = c.is('hx_reducible', 'Irreducible, tender and tense') || c.is('he_skin', 'Yes') || c.is('he_obstruction', 'Yes') || c.is('as_hernia_orifices', 'Irreducible, tender (strangulation?)');
    const femoral = c.is('hx_site', 'Femoral') || c.is('hx_tubercle', 'Below and lateral (femoral)') || c.is('he_site', 'Upper thigh below the groin crease');
    const umbilical = c.is('hx_site', 'Umbilical') || c.is('he_site', 'Umbilicus / around the navel');
    const incisional = c.is('hx_site', 'Incisional') || c.is('he_site', 'Through a scar (incisional)');
    const child = c.facts.isChild;
    // CHECK: herniotomy timing for infants / babies born premature (BAPS practice: days to 2 weeks) against local theatre and neonatal anaesthesia capacity.
    const infant = c.facts.ageYears != null && c.facts.ageYears < 1;
    const out: TemplateLine[] = [
      problem('hn', `Hernia${site && site !== 'Not examined' ? `: ${site}` : ''}${c.a('hx_side') && !c.is('hx_side', 'Not examined') ? ` (${c.a('hx_side')})` : ''}${strangulated ? ' — STRANGULATION FEATURES' : ''}`, { patient: L.name, urgency: strangulated ? 'urgent' : femoral || infant ? 'soon' : 'routine' }),
      ...counselAll('hn', L.counselling),
    ];
    if (strangulated) {
      out.push(proc('hn_emergency', 'Emergency repair: resuscitate, nasogastric tube, IV antibiotics; assess bowel viability and resect if non-viable; mesh only in a clean field', 'Incarcerated / strangulated hernia (WSES 2017)', { urgency: 'urgent', patient: L.options.emergency }));
      out.push(BLOODS('hn_bloods', 'FBC, U&E, lactate, group and save', 'Ischaemia / theatre'));
    } else if (child && !umbilical) {
      out.push(proc('hn_herniotomy', `Herniotomy (no mesh)${infant ? ' — soon (within days to 2 weeks) in an infant or a baby born premature: high risk of incarceration' : ' — elective, soon after diagnosis'}; a hydrocele alone is observed to 1–2 years`, 'Paediatric inguinal hernia (BAPS)', { urgency: infant ? 'soon' : 'routine', patient: L.options.herniotomy }));
    } else if (child && umbilical) {
      out.push(monitor('hn_child_umbilical', 'True umbilical hernia in a child: observe — most close by 4–5 years; repair if persisting at 4–5 years, large, or ever incarcerated'));
    } else if (femoral) {
      out.push(proc('hn_femoral', 'Femoral hernia repair within weeks (preperitoneal mesh, open or laparoscopic) — high strangulation risk', 'HerniaSurge 2018', { urgency: 'soon', patient: L.options.repair }));
    } else if (incisional) {
      out.push(proc('hn_incisional', 'Optimise (BMI ideally under 35, stop smoking 4–6 weeks, glucose control), then mesh repair (retromuscular / sublay; component separation for large defects); CT for defect size and loss of domain', 'EHS / AHS 2020', { patient: L.options.repair }));
    } else {
      out.push(proc('hn_elective', c.is('hn_wish', 'Prefers to wait') && c.facts.sex === 'male' ? 'Minimally symptomatic inguinal hernia in a man: watchful waiting is safe; repair if symptoms increase (most eventually need repair)' : 'Elective repair: Lichtenstein open mesh (local or spinal anaesthetic) or laparoscopic TEP / TAPP for bilateral or recurrent hernias; suture repair for a small umbilical defect under 1 cm',
        'HerniaSurge 2018; EHS / AHS 2020', { patient: L.options.repair }));
    }
    if (c.is('he_straining', 'Chronic cough', 'Constipation', 'Difficulty passing urine (prostate)')) out.push(refer('hn_straining', 'Treat the cause of straining before repair (cough, constipation, prostatic obstruction — urinary flow / PSA with counselling)', 'Reduces recurrence'));
    if (c.is('he_straining', 'Ascites')) out.push(refer('hn_ascites', 'Control ascites (physicians) before elective umbilical repair; repair early if the skin is thinning or ulcerated', 'Ascites'));
    if (c.is('hx_testes', 'Undescended — palpable in the groin', 'Undescended — impalpable')) out.push(proc('hn_orchidopexy', 'Orchidopexy with the hernia repair (ideally 6–18 months of age)', 'Undescended testis (EAU 2021)'));
    if (c.is('he_previous_repair', 'Once', 'More than once')) out.push(proc('hn_recurrent', 'Recurrent hernia: approach through the unoperated plane (laparoscopic after open, open after laparoscopic)', 'HerniaSurge 2018'));
    return out;
  },
  anticipatedComplications: [
    comp('hn_recurrence', 'Recurrence', 'routine', 'months to years', ['Lump returns at the repair site'], 'Re-repair through a fresh plane'),
    comp('hn_chronic_pain', 'Chronic post-herniorrhaphy pain', 'routine', 'over 3 months', ['Groin pain or numbness persisting beyond 3 months'], 'Analgesia, nerve block; refer if severe (neurectomy)'),
    comp('hn_retention', 'Urinary retention', 'urgent', 'first 24 h', ['Unable to pass urine, lower abdominal discomfort'], 'Bladder scan and catheter'),
    comp('hn_testis', 'Ischaemic orchitis / testicular atrophy', 'urgent', 'days 2–5', ['Painful, swollen, hard testis'], 'Ultrasound with Doppler; analgesia; review'),
    CX.haematoma, CX.woundInfection,
  ],
  followUp: {
    items: [WOUND_CHECK, FU.pain, fuCheck('hernia_recurrence', 'Hernia recurrence', ['No lump', 'Lump at the repair site']), FU.returnToFunction],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Wound healed, no recurrence, back to normal activity (heavy lifting after about 4 weeks)'],
  },
};

// ── Child with abdominal pain (intussusception, appendicitis, worms) ────────
export const PAEDIATRIC_ABDOMEN: ConditionTemplate = {
  id: 'paediatric_abdomen', label: 'Child with abdominal pain or vomiting (intussusception, appendicitis, worm obstruction)', group: 'General surgery', prefix: 'pa_',
  synonyms: ['intussusception', 'child abdominal pain', 'red currant jelly stool', 'worm obstruction'],
  complaintIds: ['child_abdomen'],
  history: {
    id: 'cond_paediatric_abdomen', title: 'Child — timings and fluids',
    questions: [
      numQ('pa_hours', 'Hours since the symptoms started', 'h'),
      sel('pa_drinking', 'Drinking', ['Normally', 'Less than half', 'Not at all / vomiting everything']),
    ],
  },
  exam: {
    id: 'cond_paediatric_abdomen_exam', title: 'Child — hydration and peritonitis',
    questions: [
      exSel('pa_ex_dehydration', 'Dehydration', ['None', 'Some', 'Severe / shock'], { redFlags: ['Severe / shock'] }),
      exSel('pa_ex_peritonitis', 'Peritonitis', ['No', 'Yes'], { redFlags: ['Yes'] }),
    ],
  },
  classification: { name: 'Clinical; WHO dehydration assessment', source: 'WHO Pocket Book of Hospital Care for Children (2013). Kelley-Quon LI et al. Guidelines for intussusception management (APSA). J Pediatr Surg 2021;56:1089.' },
  sources: [
    'Kelley-Quon LI, Arthur LG, Williams RF, et al. Management of intussusception in children: a systematic review (APSA). J Pediatr Surg 2021;56:587-596.',
    'WHO Pocket Book of Hospital Care for Children, 2nd ed. (2013).',
    'Di Saverio S et al. WSES Jerusalem guidelines (paediatric appendicitis). World J Emerg Surg 2020;15:27.',
  ],
  hardRules: c => (c.is('pa_ex_dehydration', 'Severe / shock') ? ['Shocked child: 10–20 mL/kg crystalloid bolus and reassess (WHO); then theatre or reduction only once resuscitated.'] : []),
  plan: c => {
    const L = P.conditions.paediatric_abdomen;
    const intuss = c.is('ca_stool', 'Red-currant jelly (blood and mucus)') || c.is('ca_screaming', 'Yes') || c.is('as_ultrasound', 'Target sign (intussusception)') || c.is('as_mass_site', 'Sausage-shaped mass (intussusception)');
    const worms = c.is('ca_worms', 'Yes') || c.is('as_mass_features', 'Mobile, rope-like or doughy (worm bolus)');
    const peritonitis = c.is('pa_ex_peritonitis', 'Yes');
    const shock = c.is('pa_ex_dehydration', 'Severe / shock');
    const w = c.facts.weightKg;
    const out: TemplateLine[] = [
      problem('pa', `Child with abdominal pain${intuss ? ': INTUSSUSCEPTION suspected' : worms ? ': worm bolus obstruction suspected' : ''}${peritonitis ? ' — PERITONITIS' : ''}`, { patient: L.name, urgency: intuss || peritonitis || shock ? 'urgent' : 'soon' }),
      inv('pa_us', 'Abdominal ultrasound (target sign, appendix, free fluid)', 'Intussusception / appendicitis', { testId: 'ultrasound', urgency: 'urgent' }),
      BLOODS('pa_bloods', 'FBC, U&E, glucose, group and save', 'Hydration and theatre'),
      ...counselAll('pa', L.counselling),
    ];
    if (shock || c.is('pa_ex_dehydration', 'Some')) out.push(proc('pa_fluids', `IV crystalloid ${shock ? `bolus 10–20 mL/kg${w ? ` (${Math.round(10 * w)}–${Math.round(20 * w)} mL)` : ''}, reassess and repeat` : 'to correct dehydration'}; then maintenance; nasogastric tube if vomiting bile`, 'Dehydration (WHO)', { urgency: 'urgent' }));
    if (w == null) out.push(monitor('pa_weight', 'WEIGH the child: fluids and every dose depend on weight', { urgency: 'urgent' }));
    if (intuss) out.push(proc('pa_reduction', peritonitis || shock ? 'Laparotomy after resuscitation: manual reduction or resection of non-viable bowel (peritonitis / shock — no enema reduction)' : 'Image-guided air or hydrostatic (saline) enema reduction with a surgeon available; laparotomy if it fails, perforates or recurs repeatedly',
      'Intussusception (APSA 2021)', { urgency: 'urgent', patient: L.options.reduction }));
    if (worms) out.push(proc('pa_worms', 'Drip and suck; anthelmintic once the obstruction settles; laparotomy for peritonism or failure (milk the bolus into the colon)', 'Ascaris obstruction', { urgency: 'soon' }));
    if (peritonitis && !intuss) out.push(proc('pa_surgery', 'IV antibiotics by weight and laparotomy / appendicectomy once resuscitated', 'Peritonitis in a child', { urgency: 'urgent' }));
    out.push(refer('pa_paeds', 'Paediatric surgeon and paediatric anaesthesia; all doses by weight', 'Child', { urgency: intuss || peritonitis ? 'urgent' : 'soon' }));
    return out;
  },
  anticipatedComplications: [
    comp('pa_recurrence', 'Recurrent intussusception', 'urgent', 'about 10% after enema reduction, often within 72 h', ['Screaming bouts, vomiting or red-currant stool again'], 'Repeat ultrasound and reduction; surgery after repeated recurrence (look for a lead point)'),
    comp('pa_perforation', 'Perforation during enema reduction', 'emergency', 'during reduction', ['Sudden distension, collapse, free air'], 'Needle decompression for tension pneumoperitoneum; emergency laparotomy'),
    comp('pa_dehydration', 'Dehydration', 'urgent', 'any time', ['Dry mouth, no tears, few wet nappies', 'Sunken eyes, lethargy'], 'Oral rehydration if able; IV fluids if severe'),
    CX.sepsis,
  ],
  followUp: {
    items: [ABDO_SIGNS, BOWEL_FN, FU.weight, FU.temperature],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Feeding normally, no vomiting, bowels open, parents know the warning signs of recurrence'],
  },
};

// ── Upper GI bleed (Glasgow–Blatchford) ───────────────────────────────────

/**
 * Glasgow–Blatchford score (Blatchford O et al. Lancet 2000;356:1318), from
 * the GI bleed history and this template's examination. Returns null until
 * urea, Hb and systolic BP are all recorded.
 */
export function glasgowBlatchford(c: ConditionContext): number | null {
  const urea = c.num('gb_urea'), hb = c.num('gb_hb') ?? c.facts.labs.hb ?? null, sbp = c.num('ugib_ex_sbp');
  if (urea == null || hb == null || sbp == null) return null;
  let s = 0;
  s += urea >= 25 ? 6 : urea >= 10 ? 4 : urea >= 8 ? 3 : urea >= 6.5 ? 2 : 0;
  const male = c.facts.sex !== 'female';
  s += male ? (hb < 10 ? 6 : hb < 12 ? 3 : hb < 13 ? 1 : 0) : (hb < 10 ? 6 : hb < 12 ? 1 : 0);
  s += sbp < 90 ? 3 : sbp < 100 ? 2 : sbp < 110 ? 1 : 0;
  const pulse = c.num('ugib_ex_pulse');
  if (pulse != null && pulse >= 100) s += 1;
  if (c.is('gb_type', 'Black tarry stool (melaena)') || c.is('gi_bowels', 'Black tarry stool')) s += 1;
  if (c.is('gb_syncope', 'Yes')) s += 2;
  if (c.is('gb_liver', 'Yes') || c.facts.liverDisease) s += 2;
  if (c.is('gb_cardiac', 'Yes')) s += 2;
  return s;
}

export const UPPER_GI_BLEED: ConditionTemplate = {
  id: 'upper_gi_bleed', label: 'Upper GI bleeding (Glasgow–Blatchford, NICE CG141)', group: 'General surgery', prefix: 'ugib_',
  synonyms: ['upper GI bleed', 'UGIB', 'haematemesis', 'melaena', 'bleeding ulcer', 'variceal bleed'],
  complaintIds: ['upper_gi_bleed'],
  suggestFor: ['gi_bleed'],
  history: {
    id: 'cond_upper_gi_bleed', title: 'Upper GI bleed — transfusion and drugs',
    questions: [
      sel('ugib_transfused', 'Transfused already', ['No', 'Yes', 'Unknown']),
      sel('ugib_ppi', 'PPI started before endoscopy', ['No', 'Yes', 'Unknown']),
    ],
  },
  exam: {
    id: 'cond_upper_gi_bleed_exam', title: 'Upper GI bleed — risk score items',
    questions: [
      numQ('ugib_ex_sbp', 'Systolic BP at assessment', 'mmHg'),
      numQ('ugib_ex_pulse', 'Pulse at assessment', '/min'),
      numQ('ugib_ex_inr', 'INR / PT ratio', ''),
      exSel('ugib_ex_endoscopy', 'Endoscopy finding', ['Not done', 'Peptic ulcer — active bleeding / visible vessel', 'Peptic ulcer — clean base', 'Varices', 'Mallory–Weiss tear', 'Tumour', 'Oesophagitis / gastritis', 'No source']),
    ],
  },
  classification: { name: 'Glasgow–Blatchford score (pre-endoscopy); Rockall (post-endoscopy)', source: 'Blatchford O, Murray WR, Blatchford M. A risk score to predict need for treatment for upper-gastrointestinal haemorrhage. Lancet 2000;356:1318-1321. NICE CG141 (2012, updated 2016).' },
  sources: [
    'NICE CG141. Acute upper gastrointestinal bleeding in over 16s: management (2012, updated 2016).',
    'Blatchford O et al. Lancet 2000;356:1318-1321.',
    'de Franchis R et al. Baveno VII — renewing consensus in portal hypertension. J Hepatol 2022;76:959-974.',
    'HALT-IT Trial Collaborators. Lancet 2020;395:1927-1936 (tranexamic acid does not reduce death).',
    'Villanueva C et al. Transfusion strategies for acute upper GI bleeding. N Engl J Med 2013;368:11-21.',
  ],
  hardRules: () => [
    'Restrictive transfusion: transfuse to keep Hb about 7–9 g/dL (8 with cardiovascular disease); over-transfusion raises rebleeding in variceal bleeding.',
    'Do not give a PPI before endoscopy (NICE CG141) and do not give tranexamic acid (HALT-IT).',
  ],
  plan: c => {
    const L = P.conditions.upper_gi_bleed;
    const gbs = glasgowBlatchford(c) ?? c.num('gb_gbs');
    const variceal = c.is('gb_liver', 'Yes') || c.is('ugib_ex_endoscopy', 'Varices');
    const unstable = (c.num('ugib_ex_sbp') ?? 999) < 90 || c.facts.sepsis;
    const out: TemplateLine[] = [
      problem('ugib', `Upper GI bleed${gbs != null ? `: Glasgow–Blatchford ${gbs}` : ' (Glasgow–Blatchford not yet complete: urea, Hb, systolic BP)'}${variceal ? ' — VARICEAL BLEED SUSPECTED' : ''}${unstable ? ' — UNSTABLE' : ''}`, { patient: L.name, urgency: gbs === 0 ? 'soon' : 'urgent' }),
      BLOODS('ugib_bloods', 'FBC, U&E (urea), LFT, clotting, group and cross-match', 'Risk score, transfusion and the cause'),
      ...counselAll('ugib', L.counselling),
    ];
    if (gbs === 0) out.push(followUp('ugib_outpatient', 'Within 1–2 weeks', 'Outpatient endoscopy: Glasgow–Blatchford 0 can be considered for early discharge (NICE CG141)', 10, { patient: 'A camera test of the stomach as an outpatient' }));
    else {
      out.push(proc('ugib_resus', 'Resuscitate: two large cannulas, crystalloid then blood (restrictive: Hb under 7 g/dL, 8 with heart disease); platelets if under 50 and bleeding; FFP if INR / PT over 1.5', 'NICE CG141', { urgency: 'urgent' }));
      out.push(proc('ugib_endoscopy', `Endoscopy ${unstable ? 'immediately after resuscitation' : 'within 24 h'} with endoscopic haemostasis (two modalities for an ulcer); PPI after endoscopic haemostasis`, 'NICE CG141', { urgency: 'urgent', patient: L.options.endoscopy }));
    }
    // CHECK: terlipressin dose (2 mg every 4 h, 1 mg under 50 kg) and availability; octreotide is the alternative.
    if (variceal) out.push(med('ugib_terlipressin', { drug: 'Terlipressin + prophylactic antibiotic (e.g. ceftriaxone) per local guideline', dose: 'terlipressin 2 mg then 1–2 mg (by weight); antibiotic per guideline', route: 'IV', frequency: 'terlipressin every 4–6 hours', duration: 'until haemostasis, up to 2–5 days', cautions: ['Ischaemic heart / peripheral vascular disease: caution with terlipressin.', 'Band ligation at endoscopy; balloon tamponade as a bridge if uncontrolled.'] },
      { why: 'Suspected variceal bleed (Baveno VII; NICE CG141)', urgency: 'urgent' }));
    if (c.is('gb_drugs', 'NSAIDs (diclofenac, ibuprofen, piroxicam)', 'Aspirin / clopidogrel', 'Warfarin / DOAC / heparin')) out.push(proc('ugib_drugs', 'Stop NSAIDs; anticoagulant reversal for active bleeding (warfarin: vitamin K and prothrombin complex); restart aspirin for secondary prevention once haemostasis is achieved', 'NICE CG141', { urgency: 'urgent' }));
    out.push(monitor('ugib_obs', 'Hourly observations until stable; stool chart; repeat Hb', { urgency: 'urgent' }));
    out.push(refer('ugib_rebleed', 'Rebleeding: repeat endoscopy; then interventional radiology or surgery (under-running the ulcer)', 'NICE CG141', { urgency: 'soon' }));
    out.push(inv('ugib_hpylori', 'H. pylori test (biopsy or stool antigen) and eradication if positive', 'Peptic ulcer', { testId: 'hpylori' }));
    return out;
  },
  anticipatedComplications: [
    comp('ugib_rebleed', 'Rebleeding', 'emergency', 'first 72 h', ['Fresh haematemesis or melaena', 'Tachycardia, falling BP or Hb'], 'Resuscitate; repeat endoscopy; interventional radiology / surgery'),
    comp('ugib_tacO', 'Transfusion-associated circulatory overload', 'urgent', 'during transfusion', ['Breathlessness, raised JVP, crackles'], 'Slow / stop transfusion, diuretic, oxygen'),
    AKI,
    comp('ugib_encephalopathy', 'Hepatic encephalopathy (liver disease)', 'urgent', 'days 1–5', ['Confusion, flap, drowsiness'], 'Lactulose, treat infection, avoid sedatives'),
  ],
  followUp: {
    items: [fuMeasure('hb_followup', 'Haemoglobin', 'g/dL'), fuCheck('stool_colour', 'Stool', ['Normal', 'Melaena', 'Fresh blood']), FU.adherence],
    reviewIntervalDays: 1,
    dischargeCriteria: ['No rebleeding for 24–72 h, Hb stable, cause treated, H. pylori result acted on'],
  },
};

// ── Colorectal red flags (NICE NG12) ──────────────────────────────────────
export const COLORECTAL_RED_FLAGS: ConditionTemplate = {
  id: 'colorectal_red_flags', label: 'Rectal bleeding / change in bowel habit (colorectal red flags, NICE NG12)', group: 'General surgery', prefix: 'crc_',
  synonyms: ['bowel cancer', 'colorectal cancer', 'colon cancer', 'rectal cancer', 'change in bowel habit'],
  complaintIds: ['rectal_bleeding'],
  suggestFor: ['gi_bleed', 'constipation', 'diarrhoea', 'abdominal_lump', 'weight_loss'],
  history: {
    id: 'cond_colorectal', title: 'Colorectal symptoms — duration',
    questions: [numQ('crc_weeks', 'Weeks of symptoms', 'weeks')],
  },
  exam: {
    id: 'cond_colorectal_exam', title: 'Colorectal — anaemia',
    questions: [numQ('crc_ex_hb', 'Haemoglobin', 'g/dL'), exSel('crc_ex_ida', 'Iron deficiency (low ferritin / microcytosis)', ['Yes', 'No'])],
  },
  // CHECK: NICE's 2023 update routes most symptomatic patients through FIT; the NG12 age criteria are kept for when FIT is unavailable (usual in Nigeria).
  classification: { name: 'NICE NG12 suspected colorectal cancer criteria; FIT threshold 10 µg Hb/g', source: 'NICE NG12 Suspected cancer: recognition and referral (2015, updated 2023); NICE DG56 Quantitative FIT (2023).' },
  sources: [
    'NICE NG12. Suspected cancer: recognition and referral (2015, updated 2023).',
    'NICE DG56. Quantitative faecal immunochemical testing to guide colorectal cancer pathway referral in primary care (2023).',
    'Nigerian colorectal cancer series: a high proportion of patients under 40–50 and late presentation (e.g. Irabor DO et al., Ibadan).',
  ],
  plan: c => {
    const L = P.conditions.colorectal_red_flags;
    const age = c.facts.ageYears;
    const ida = c.is('crc_ex_ida', 'Yes') || c.is('cr_anaemia', 'Yes');
    const mass = c.is('as_dre', 'Mass felt') || c.is('ax_dre_mass', 'Intraluminal mass') || c.is('ax_sigmoidoscopy', 'Tumour') || c.is('as_mass_site', 'Right iliac fossa', 'Left iliac fossa');
    const bleeding = c.is('cr_bleed', 'On the paper only, after straining', 'Dripping into the pan', 'Mixed with the stool', 'Dark blood / clots') || c.is('gb_type', 'Dark red blood / clots per rectum', 'Blood mixed with the stool', 'Bright red blood on the paper / dripping');
    const change = c.is('cr_change', 'Looser / more frequent for over 6 weeks', 'New constipation', 'Alternating');
    const reasons = [
      c.is('cr_fit', '10 µg Hb/g or more') && 'FIT 10 µg Hb/g or more',
      mass && 'rectal or abdominal mass',
      age != null && age >= 40 && c.is('cr_weight', 'Yes') && 'age 40 or over with unexplained weight loss',
      age != null && age >= 50 && bleeding && 'age 50 or over with rectal bleeding',
      age != null && age >= 60 && (ida || change) && 'age 60 or over with iron-deficiency anaemia or change in bowel habit',
      ida && 'iron-deficiency anaemia',
    ].filter(Boolean) as string[];
    const out: TemplateLine[] = [
      problem('crc', `Rectal bleeding / change in bowel habit${reasons.length ? ` — SUSPECTED-CANCER CRITERIA: ${reasons.join('; ')}` : ''}`, { patient: L.name, urgency: reasons.length ? 'urgent' : 'soon' }),
      proc('crc_exam', 'Abdominal examination, DRE, proctoscopy and rigid sigmoidoscopy in clinic', 'Every patient with rectal bleeding'),
      inv('crc_bloods', 'FBC, ferritin, U&E, LFT', 'Anaemia, iron deficiency, staging baseline', { testId: 'fbc', analytes: ['hb', 'mcv', 'ferritin'] }),
      ...counselAll('crc', L.counselling),
    ];
    if (reasons.length) {
      out.push(refer('crc_2ww', 'Suspected-cancer pathway (2-week wait): colonoscopy with biopsy (CT colonography if unfit); CEA; CT chest, abdomen and pelvis if cancer is found; MRI pelvis for rectal cancer; colorectal MDT', `NICE NG12: ${reasons.join('; ')}`, { urgency: 'urgent', patient: L.options.colonoscopy }));
    } else {
      out.push(inv('crc_fit', 'FIT (faecal immunochemical test) where available; colonoscopy if FIT 10 µg Hb/g or more or symptoms persist; benign anal cause treated (anorectal template)', 'Not meeting NG12 criteria now — do not dismiss young patients (Nigerian colorectal cancer is often under 50)', { testId: 'fit' }));
      out.push(followUp('crc_review', 'In 4–6 weeks', 'Review symptoms and test results; colonoscopy if persisting', 35, { patient: 'A check of your bowel symptoms and test results' }));
    }
    return out;
  },
  anticipatedComplications: [
    comp('crc_obstruction', 'Large-bowel obstruction', 'emergency', 'any time', ['Colicky pain, distension, no stool or wind'], 'Admit: drip and suck, CT, surgery / stent'),
    comp('crc_anaemia', 'Symptomatic anaemia', 'urgent', 'any time', ['Breathless, faint, Hb falling'], 'Transfuse if indicated; IV / oral iron'),
    comp('crc_perforation', 'Perforation', 'emergency', 'any time', ['Sudden severe pain, peritonism'], 'Resuscitate; emergency surgery'),
  ],
  followUp: {
    items: [fuCheck('crc_pathway', 'Colonoscopy / pathway status', ['Booked', 'Done — benign', 'Done — cancer, MDT', 'Not yet booked']), fuMeasure('hb_followup', 'Haemoglobin', 'g/dL'), FU.weight],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Cancer excluded and a benign cause treated, or care transferred to the colorectal MDT'],
  },
};

// ── Anorectal conditions ──────────────────────────────────────────────────
export const ANORECTAL: ConditionTemplate = {
  id: 'anorectal', label: 'Anorectal conditions (abscess, fissure, haemorrhoids, fistula, prolapse)', group: 'General surgery', prefix: 'ano_',
  synonyms: ['anal fissure', 'haemorrhoids', 'piles', 'perianal abscess', 'fistula-in-ano', 'anal fistula', 'rectal prolapse'],
  complaintIds: ['perianal', 'anal_pain'],
  history: {
    id: 'cond_anorectal', title: 'Anorectal — duration',
    questions: [numQ('ano_weeks', 'Weeks of symptoms', 'weeks', { hint: 'A fissure over 6 weeks is chronic.' })],
  },
  exam: {
    id: 'cond_anorectal_exam', title: 'Anorectal diagnosis',
    questions: [
      exSel('ano_ex_dx', 'Diagnosis on examination', ['Perianal abscess', 'Anal fissure — acute', 'Anal fissure — chronic (over 6 weeks)', 'Haemorrhoids', 'Thrombosed external haemorrhoid',
        'Fistula-in-ano — simple / low', 'Fistula-in-ano — complex / high', 'Rectal prolapse', 'Pilonidal disease', 'Uncertain — EUA needed']),
    ],
  },
  classification: { name: 'Goligher haemorrhoid grade; Parks fistula classification', source: 'ASCRS clinical practice guidelines: haemorrhoids (2018), anal fissure (2017), anorectal abscess / fistula (2022).' },
  sources: [
    'Davis BR et al. ASCRS clinical practice guidelines for the management of hemorrhoids. Dis Colon Rectum 2018;61:284-292.',
    'Stewart DB et al. ASCRS clinical practice guideline for the management of anal fissures. Dis Colon Rectum 2017;60:7-14.',
    'Gaertner WB et al. ASCRS clinical practice guidelines for the management of anorectal abscess, fistula-in-ano, and rectovaginal fistula. Dis Colon Rectum 2022;65:964-985.',
  ],
  plan: c => {
    const L = P.conditions.anorectal;
    const dx = String(c.a('ano_ex_dx') ?? '');
    const age = c.facts.ageYears;
    const redFlag = (age != null && age >= 50) || c.is('cr_bleed', 'Mixed with the stool', 'Dark blood / clots') || c.is('cr_weight', 'Yes') || c.is('cr_change', 'Looser / more frequent for over 6 weeks', 'New constipation', 'Alternating') || c.is('ax_inspection', 'Ulcer / mass at the anal verge');
    const out: TemplateLine[] = [
      problem('ano', `Anorectal: ${dx && dx !== 'Not examined' ? dx : 'diagnosis to be confirmed'}`, { patient: L.name, urgency: dx === 'Perianal abscess' ? 'urgent' : 'routine' }),
      proc('ano_bowel', 'Soft, regular stools: fibre (ispaghula), fluids, avoid straining; warm sitz baths', 'All anorectal conditions', { patient: L.options.conservative }),
      ...counselAll('ano', L.counselling),
    ];
    if (dx === 'Perianal abscess') out.push(proc('ano_drain', 'Incision and drainage the same day (EUA for deep abscesses); no fistula probing when acute; antibiotics only for cellulitis, systemic sepsis, diabetes or immunosuppression', 'ASCRS 2022', { urgency: 'urgent', patient: L.options.drainage }), inv('ano_glucose', 'Blood glucose / HbA1c; HIV test if recurrent', 'Diabetes / immunosuppression', { testId: 'glucose_hba1c', analytes: ['glucose', 'hba1c'] }));
    if (dx.startsWith('Anal fissure')) {
      out.push(med('ano_diltiazem', { drug: 'Diltiazem 2% ointment (or GTN 0.2–0.4% ointment)', dose: 'pea-sized amount', route: 'topical (anal margin)', frequency: 'twice a day', duration: '6–8 weeks', cautions: ['GTN causes headaches; diltiazem is better tolerated.', 'Off-label / compounded preparation: confirm availability.'] }, { why: 'Chemical sphincterotomy heals most fissures (ASCRS 2017)' }));
      if (dx.includes('chronic')) out.push(proc('ano_lis', 'Not healed after 6–8 weeks of topical treatment: botulinum toxin injection or lateral internal sphincterotomy (counsel about minor incontinence)', 'Chronic fissure (ASCRS 2017)', { patient: L.options.surgery }));
    }
    if (dx === 'Haemorrhoids') out.push(proc('ano_haem', `By grade: ${String(c.a('ax_proctoscopy') ?? 'grade not recorded')} — I–II: banding; III: banding / haemorrhoidal artery ligation, haemorrhoidectomy if it fails; IV / large external component: haemorrhoidectomy`, 'ASCRS 2018', { patient: L.options.surgery }));
    if (dx === 'Thrombosed external haemorrhoid') out.push(proc('ano_thrombosed', 'Within 72 h: excision under local anaesthetic; later: analgesia, stool softeners, ice — it settles', 'ASCRS 2018', { urgency: 'soon' }));
    if (dx.startsWith('Fistula')) out.push(proc('ano_fistula', dx.includes('simple') ? 'Fistulotomy (lay open)' : 'MRI pelvis; draining seton, then a sphincter-preserving repair (LIFT / advancement flap) — protect continence', 'ASCRS 2022', { patient: L.options.surgery }), inv('ano_fistula_screen', 'HIV test; consider Crohn disease and TB if complex or recurrent', 'Underlying cause', { testId: 'hiv' }));
    if (dx === 'Rectal prolapse') out.push(proc('ano_prolapse', c.facts.isChild ? 'Child: treat constipation, worms and malnutrition; most resolve' : 'Adult: colonoscopy, then perineal (Delorme / Altemeier) or abdominal rectopexy', 'Rectal prolapse', { patient: L.options.surgery }));
    if (dx === 'Uncertain — EUA needed') out.push(proc('ano_eua', 'Examination under anaesthesia with biopsy of any ulcer or mass', 'Uncertain anorectal diagnosis', { urgency: 'soon' }));
    if (redFlag) out.push(refer('ano_redflag', 'Bowel symptoms or age 50 or over: exclude colorectal cancer — flexible sigmoidoscopy / colonoscopy (colorectal red flags template)', 'Never attribute bleeding to a benign anal cause without excluding cancer (NICE NG12)', { urgency: 'soon' }));
    return out;
  },
  anticipatedComplications: [
    comp('ano_recurrence', 'Recurrent abscess / persistent fistula', 'routine', 'weeks to months', ['Discharge from an opening near the anus', 'Swelling returns'], 'MRI / EUA; fistula surgery'),
    comp('ano_incontinence', 'Incontinence after sphincter surgery', 'routine', 'after surgery', ['Soiling, incontinence of wind or stool'], 'Pelvic floor therapy; endoanal ultrasound; colorectal review'),
    comp('ano_bleeding', 'Secondary haemorrhage after haemorrhoidectomy', 'urgent', 'days 7–10', ['Fresh bleeding from the anus with clots'], 'Admit; packing / EUA'),
    comp('ano_retention', 'Urinary retention', 'urgent', 'first 24 h after anal surgery', ['Unable to pass urine'], 'Analgesia, catheter'),
    comp('ano_stenosis', 'Anal stenosis', 'routine', 'weeks to months after haemorrhoidectomy', ['Thin stools, straining, pain'], 'Dilators / anoplasty'),
  ],
  followUp: {
    items: [FU.pain, fuCheck('ano_healing', 'Healing', ['Healed', 'Improving', 'Not healed']), fuCheck('ano_continence', 'Continence', ['Normal', 'Soiling', 'Incontinent'])],
    reviewIntervalDays: 42,
    dischargeCriteria: ['Healed and continent; cancer excluded where indicated'],
  },
};

// ── Obstructive jaundice ──────────────────────────────────────────────────
export const OBSTRUCTIVE_JAUNDICE: ConditionTemplate = {
  id: 'obstructive_jaundice', label: 'Obstructive jaundice (stones, cholangitis, malignancy)', group: 'General surgery', prefix: 'oj_',
  synonyms: ['obstructive jaundice', 'surgical jaundice', 'painless jaundice', 'cholangitis', 'bile duct stones'],
  complaintIds: ['jaundice'],
  suggestFor: ['ruq_pain', 'abdominal_lump'],
  history: { id: 'cond_obstructive_jaundice', title: 'Jaundice — weeks', questions: [numQ('oj_weeks', 'Weeks of jaundice', 'weeks')] },
  exam: {
    id: 'cond_obstructive_jaundice_exam', title: 'Jaundice — tests',
    questions: [
      numQ('oj_ex_bilirubin', 'Bilirubin', 'µmol/L'),
      numQ('oj_ex_inr', 'INR', ''),
      exSel('oj_ex_ducts', 'Bile ducts on ultrasound', ['Not dilated', 'Dilated — stones seen', 'Dilated — no stone seen (mass?)']),
    ],
  },
  classification: { name: 'Tokyo Guidelines 2018 (cholangitis severity); pre-hepatic / hepatic / post-hepatic pattern', source: 'Kiriyama S et al. Tokyo Guidelines 2018: diagnostic criteria and severity grading of acute cholangitis. J Hepatobiliary Pancreat Sci 2018;25:17-30.' },
  sources: [
    'Kiriyama S et al. J Hepatobiliary Pancreat Sci 2018;25:17-30 (TG18 cholangitis).',
    'Williams E et al. Updated guideline on the management of common bile duct stones (BSG 2017). Gut 2017;66:765-782.',
    'NICE NG12 (2023): painless jaundice at 40 or over — urgent direct-access CT / suspected-cancer referral.',
  ],
  hardRules: c => (c.is('ja_rigors', 'Yes') ? ['Fever with rigors and jaundice is cholangitis until proven otherwise: blood cultures, IV antibiotics within 1 hour, and biliary drainage.'] : []),
  plan: c => {
    const L = P.conditions.obstructive_jaundice;
    const cholangitis = c.is('ja_rigors', 'Yes') || (c.facts.febrile && c.is('ja_pain', 'Right upper abdominal pain', 'Colicky pain'));
    const malignant = c.is('ja_pain', 'Painless') && (c.is('ja_weight', 'Yes') || c.is('oj_ex_ducts', 'Dilated — no stone seen (mass?)') || c.is('as_mass_features', 'Palpable gallbladder with jaundice (Courvoisier)'));
    const stones = c.is('oj_ex_ducts', 'Dilated — stones seen') || c.is('gs_gallstones', 'Yes');
    const inr = c.num('oj_ex_inr');
    const out: TemplateLine[] = [
      problem('oj', `Obstructive jaundice${cholangitis ? ' — CHOLANGITIS' : malignant ? ' — MALIGNANCY SUSPECTED' : stones ? ' — bile duct stones' : ''}`, { patient: L.name, urgency: cholangitis ? 'urgent' : 'soon' }),
      inv('oj_lft', 'LFT (bilirubin, ALP, GGT, ALT), clotting, U&E, FBC; hepatitis B / C serology; malaria test', 'Pattern of jaundice, coagulopathy, renal risk', { testId: 'lft_albumin', analytes: ['bilirubin', 'alp', 'alt', 'albumin'] }),
      inv('oj_us', 'Abdominal ultrasound (duct size, stones, liver, gallbladder)', 'Obstruction and its level', { testId: 'ultrasound', urgency: 'soon' }),
      proc('oj_hydrate', 'Keep well hydrated with IV fluids around procedures and contrast (renal failure in obstructive jaundice); vitamin K if the INR is raised', 'Hepatorenal risk'),
      ...counselAll('oj', L.counselling),
    ];
    if (inr != null && inr > 1.3) out.push(med('oj_vitk', { drug: 'Phytomenadione (vitamin K)', dose: '10 mg', route: 'IV (slow)', frequency: 'once daily', duration: '3 days, recheck INR', cautions: ['Give slowly IV (anaphylactoid reactions).'] }, { why: `INR ${inr}: malabsorption of vitamin K` }));
    if (cholangitis) out.push(proc('oj_drain', 'Cholangitis: blood cultures, IV antibiotics within 1 hour, fluids; urgent biliary drainage (ERCP, or percutaneous where ERCP is unavailable) for grade II–III (TG18)', 'TG18', { urgency: 'urgent' }));
    if (stones) out.push(proc('oj_ercp', 'MRCP / EUS if uncertain; ERCP with duct clearance, then cholecystectomy (same admission or within 2 weeks); or cholecystectomy with bile-duct exploration', 'BSG 2017', { urgency: 'soon', patient: L.options.stones }));
    if (malignant) out.push(refer('oj_hpb', 'Contrast CT (pancreatic protocol) and CA 19-9; hepatobiliary MDT for resection (Whipple) or palliation (stent / bypass)', 'Painless progressive jaundice with weight loss / Courvoisier (NICE NG12)', { urgency: 'urgent', patient: L.options.cancer }));
    if (c.is('ja_herbal', 'Yes')) out.push(proc('oj_herbal', 'Stop herbal / traditional medicines (drug-induced liver injury)', 'Herbal hepatotoxicity'));
    return out;
  },
  anticipatedComplications: [
    comp('oj_cholangitis', 'Cholangitis', 'emergency', 'any time while obstructed', ['Fever with rigors', 'Confusion, low BP'], 'Blood cultures, antibiotics, urgent drainage'),
    comp('oj_hepatorenal', 'Renal failure (hepatorenal)', 'urgent', 'around procedures', ['Falling urine output, rising creatinine'], 'IV fluids, avoid nephrotoxins and NSAIDs'),
    comp('oj_post_ercp', 'Post-ERCP pancreatitis / bleeding / perforation', 'urgent', 'first 24–72 h after ERCP', ['Epigastric pain, vomiting', 'Melaena'], 'Lipase, CT; supportive care'),
    comp('oj_bleeding', 'Coagulopathic bleeding', 'urgent', 'any time', ['Bruising, bleeding from lines'], 'Vitamin K, FFP for procedures'),
  ],
  followUp: {
    items: [fuMeasure('bilirubin_followup', 'Bilirubin', 'µmol/L'), FU.temperature, FU.weight, fuCheck('itch_followup', 'Itching', ['None', 'Mild', 'Severe'])],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Obstruction relieved and bilirubin falling; definitive treatment done or planned (cholecystectomy / MDT)'],
  },
};

// ── Breast triple assessment ──────────────────────────────────────────────
export const BREAST_TRIPLE_ASSESSMENT: ConditionTemplate = {
  id: 'breast_triple_assessment', label: 'Breast lump / nipple change — triple assessment (NICE NG12)', group: 'Breast', prefix: 'brl_',
  synonyms: ['breast lump', 'breast mass', 'breast cancer', 'triple assessment', 'nipple discharge', 'fibroadenoma'],
  complaintIds: ['breast_lump', 'breast_discharge', 'advanced_breast'],
  suggestFor: ['breast_pain', 'axillary_lump'],
  history: {
    id: 'cond_breast_triple', title: 'Breast — menopausal status',
    questions: [sel('brl_status', 'Menopausal status', ['Pre-menopausal', 'Post-menopausal', 'Pregnant / breastfeeding', 'Not applicable (male)'])],
  },
  exam: {
    id: 'cond_breast_triple_exam', title: 'Breast — clinical TNM',
    questions: [
      exSel('brl_ex_t', 'Clinical T', ['T1 (2 cm or less)', 'T2 (over 2 cm to 5 cm)', 'T3 (over 5 cm)', 'T4 (skin / chest wall / inflammatory)'], { redFlags: ['T4 (skin / chest wall / inflammatory)'] }),
      exSel('brl_ex_n', 'Clinical N', ['N0 (no palpable nodes)', 'N1 (mobile axillary)', 'N2 (fixed / matted axillary)', 'N3 (infra- / supraclavicular)'], { redFlags: ['N2 (fixed / matted axillary)', 'N3 (infra- / supraclavicular)'] }),
    ],
  },
  classification: { name: 'Triple assessment (P / U-M / B grades); AJCC 8th TNM', source: 'NICE NG12 (2015, updated 2023); Association of Breast Surgery best-practice diagnostic guidelines (2019); AJCC Cancer Staging Manual, 8th ed.' },
  sources: [
    'NICE NG12. Suspected cancer: recognition and referral — breast cancer (2015, updated 2023).',
    'Association of Breast Surgery. Best practice diagnostic guidelines for patients presenting with breast symptoms (2019).',
    'NICE NG101. Early and locally advanced breast cancer: diagnosis and management (2018, updated 2023).',
    'Jedy-Agba E et al. Stage at diagnosis of breast cancer in sub-Saharan Africa. Lancet Glob Health 2016;4:e923-e935.',
  ],
  hardRules: () => [
    'Do not excise a breast lump for diagnosis before imaging and core biopsy (triple assessment).',
    'Every woman aged 30 or over with an unexplained breast lump goes on the suspected-cancer pathway (NICE NG12).',
  ],
  plan: c => {
    const L = P.conditions.breast_triple_assessment;
    const age = c.facts.ageYears;
    const suspicious = c.is('breast_mass_character', 'Hard, irregular', 'Fixed to skin', 'Fixed to chest wall') || c.is('breast_p_score', 'P4 — suspicious', 'P5 — malignant') || c.is('breast_skin_involvement', 'Peau d’orange over part of the breast', 'Ulceration', 'Satellite skin nodules', 'Inflammatory (erythema over a third or more)', 'Fixed to the chest wall')
      || c.is('breast_imaging', '4 (suspicious)', '5 (highly suspicious)') || c.is('breast_core', 'B4 (suspicious)', 'B5 (malignant)');
    const lump = c.has('breast_mass_character') || c.has('breast_quadrant') || c.has('breast_lump_duration');
    const nipple = c.is('breast_discharge_type', 'Blood-stained, one duct, spontaneous') || c.is('breast_nipple', 'Retraction (new)', 'Bloody discharge', 'Eczema / crusting');
    const twoWeek = (age != null && age >= 30 && lump) || (age != null && age >= 50 && nipple) || suspicious;
    const advanced = c.is('brl_ex_t', 'T3 (over 5 cm)', 'T4 (skin / chest wall / inflammatory)') || c.is('brl_ex_n', 'N2 (fixed / matted axillary)', 'N3 (infra- / supraclavicular)') || c.is('breast_mets_symptoms', 'Yes') || c.is('breast_mets_signs', 'Hepatomegaly', 'Bone tenderness', 'Pleural effusion', 'Jaundice', 'Neurological signs');
    const young = age != null && age < 25 && c.is('breast_mass_character', 'Mobile, smooth, rubbery') && !suspicious;
    const out: TemplateLine[] = [
      problem('brl', `Breast ${lump ? 'lump' : 'symptom'}${suspicious ? ' — SUSPICIOUS FOR CANCER' : ''}${advanced ? ' — locally advanced / possible spread' : ''}`, { patient: L.name, urgency: twoWeek ? 'urgent' : 'soon' }),
      inv('brl_imaging', age != null && age < 40 ? 'Breast ultrasound (mammography as well if ultrasound or examination is suspicious)' : 'Bilateral mammography and targeted ultrasound', 'Triple assessment: imaging', { testId: 'breast_imaging', urgency: twoWeek ? 'urgent' : 'soon' }),
      ...counselAll('brl', L.counselling),
    ];
    if (twoWeek) out.push(refer('brl_2ww', 'Suspected-cancer pathway (2-week wait) to the breast clinic for one-stop triple assessment', `NICE NG12${age != null ? `: age ${age}` : ''}${suspicious ? '; suspicious features' : ''}`, { urgency: 'urgent', patient: L.options.clinic }));
    if (!young) out.push(inv('brl_core', 'Ultrasound-guided core biopsy (not FNA alone) of the lump and any abnormal axillary node; ER / PR / HER2 on cancer', 'Triple assessment: histology', { testId: 'biopsy', urgency: twoWeek ? 'urgent' : 'soon' }));
    else out.push(monitor('brl_fibroadenoma', 'Under 25 with a typical fibroadenoma on ultrasound: core biopsy not needed; reassure; review if it grows', { urgency: 'routine' }));
    if (advanced || suspicious) out.push(inv('brl_staging', 'Staging: CT chest, abdomen and pelvis and bone scan (or chest X-ray, liver ultrasound and bone X-rays where CT is unavailable); FBC, LFT, calcium', 'Locally advanced disease or symptoms of spread', { testId: 'ct', urgency: 'soon' }));
    if (c.is('breast_core', 'B5 (malignant)') || suspicious) out.push(refer('brl_mdt', 'Breast MDT: surgery (wide local excision or mastectomy with sentinel node biopsy / axillary clearance), neoadjuvant chemotherapy for locally advanced, HER2-positive or triple-negative disease, radiotherapy and endocrine therapy by receptor status; discuss reconstruction', 'NICE NG101', { urgency: 'urgent', patient: L.options.treatment }));
    if (c.is('breast_discharge_type', 'Blood-stained, one duct, spontaneous')) out.push(proc('brl_microdochectomy', 'Microdochectomy of the discharging duct after imaging (papilloma vs DCIS)', 'Single-duct blood-stained discharge'));
    if (c.is('breast_risk', 'Mother / sister / daughter with breast or ovarian cancer', 'Known BRCA / gene mutation')) out.push(refer('brl_genetics', 'Family history assessment (NICE CG164): genetics referral and surveillance if high risk', 'Family history'));
    if (c.is('breast_traditional', 'Yes')) out.push(proc('brl_traditional', 'Discuss traditional treatment kindly: incisions and applications delay diagnosis and can make the tumour ulcerate; the core biopsy does not spread cancer', 'Common cause of late presentation in Nigeria'));
    return out;
  },
  anticipatedComplications: [
    comp('brl_delay', 'Delay / loss to follow-up before diagnosis', 'urgent', 'weeks', ['Missed appointments', 'Cost or fear raised by the patient'], 'Navigator / phone follow-up; agree a date for results; involve family with consent'),
    comp('brl_seroma', 'Seroma / haematoma after breast or axillary surgery', 'routine', 'weeks 1–3', ['Fluctuant swelling under the wound'], 'Aspirate if symptomatic'),
    comp('brl_lymphoedema', 'Arm lymphoedema after axillary treatment', 'routine', 'months to years', ['Arm swelling, heaviness'], 'Early compression and lymphoedema therapy'),
    CX.woundInfection,
  ],
  followUp: {
    items: [fuCheck('brl_triple_status', 'Triple assessment complete', ['Complete — benign', 'Complete — malignant (MDT)', 'Incomplete']), FU.histology, FU.nodes],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Benign diagnosis on concordant triple assessment, or care transferred to the breast MDT'],
  },
};

// ── Breast abscess ────────────────────────────────────────────────────────
export const BREAST_ABSCESS: ConditionTemplate = {
  id: 'breast_abscess', label: 'Breast abscess / mastitis', group: 'Breast', prefix: 'bab_',
  synonyms: ['breast abscess', 'mastitis', 'lactational abscess', 'periareolar abscess'],
  complaintIds: ['breast_infection'],
  history: { id: 'cond_breast_abscess', title: 'Breast infection details', questions: [sel('bab_antibiotics', 'Antibiotics already taken', ['None', 'Under 48 h', 'Over 48 h, not improving'])] },
  exam: {
    id: 'cond_breast_abscess_exam', title: 'Breast infection examination',
    questions: [
      numQ('bab_ex_size', 'Collection size on ultrasound', 'cm'),
      exSel('bab_ex_skin', 'Skin over it', ['Healthy', 'Thin / shiny', 'Necrotic'], { redFlags: ['Necrotic'] }),
    ],
  },
  classification: { name: 'Lactational vs non-lactational (periductal) breast sepsis', source: 'Dixon JM. Breast infection. BMJ 2013;347:f3291; ABM Clinical Protocol #36 (2022): the mastitis spectrum.' },
  sources: ['Dixon JM. Breast infection. BMJ 2013;347:f3291.', 'Mitchell KB et al. Academy of Breastfeeding Medicine Clinical Protocol #36: the mastitis spectrum. Breastfeed Med 2022;17:360-376.'],
  plan: c => {
    const L = P.conditions.breast_abscess;
    const lactating = c.is('breast_lactating', 'Yes') || c.facts.breastfeeding;
    const size = c.num('bab_ex_size');
    const skinBad = c.is('bab_ex_skin', 'Thin / shiny', 'Necrotic');
    const pen = c.facts.penicillinAllergy;
    const out: TemplateLine[] = [
      problem('bab', `${lactating ? 'Lactational' : 'Non-lactational'} breast infection${size != null ? ` — collection ${size} cm` : ''}`, { patient: L.name, urgency: 'soon' }),
      inv('bab_us', 'Breast ultrasound', 'Collection vs mastitis', { testId: 'ultrasound', urgency: 'soon' }),
      proc('bab_drain', skinBad ? 'Incision and drainage (thin / necrotic skin), pus for culture' : 'Ultrasound-guided needle aspiration, repeated every 2–3 days until dry; pus for culture; incision only if aspiration fails', 'Dixon 2013', { urgency: 'soon', patient: L.options.drainage }),
      med('bab_abx', { drug: pen ? 'Clindamycin' : lactating ? 'Flucloxacillin' : 'Co-amoxiclav (non-lactational: anaerobic cover)', dose: pen ? '300–450 mg' : lactating ? '500 mg' : '625 mg', route: 'oral', frequency: pen ? 'every 6 hours' : lactating ? 'every 6 hours' : 'every 8 hours', duration: '10–14 days', cautions: ['Adjust to culture.', 'Compatible with breastfeeding.'] }, { why: 'Breast abscess (Dixon 2013)' }),
      ...counselAll('bab', L.counselling),
    ];
    if (!lactating) out.push(inv('bab_biopsy', 'Image the breast and biopsy the abscess wall / residual mass once settled (exclude inflammatory or necrotic cancer, TB); stop smoking', 'Non-lactational abscess', { testId: 'biopsy', urgency: 'soon' }));
    if (c.facts.diabetes || !lactating) out.push(inv('bab_glucose', 'Blood glucose / HbA1c', 'Recurrent / non-lactational infection', { testId: 'glucose_hba1c', analytes: ['glucose', 'hba1c'] }));
    out.push(followUp('bab_review', 'In 2–3 days', 'Repeat aspiration / review until resolved', 3, { patient: 'A check of the breast and another drainage if needed' }));
    return out;
  },
  anticipatedComplications: [
    comp('bab_recurrence', 'Recurrence / mammary duct fistula', 'routine', 'weeks to months', ['Recurrent periareolar abscess', 'Discharging opening near the areola'], 'Total duct excision / fistulectomy when settled; stop smoking'),
    comp('bab_missed_cancer', 'Missed inflammatory cancer', 'urgent', 'if not settling in 2 weeks', ['Persistent redness, peau d’orange, no fever'], 'Triple assessment with skin punch and core biopsy'),
    CX.sepsis,
  ],
  followUp: {
    items: [fuMeasure('bab_size', 'Collection size', 'cm'), FU.temperature, FU.pain, fuCheck('bab_feeding', 'Breastfeeding / expressing continued', ['Yes', 'No', 'Not applicable'])],
    reviewIntervalDays: 3,
    dischargeCriteria: ['Collection resolved on ultrasound; any residual mass assessed'],
  },
};

// ── Thyroid swelling ──────────────────────────────────────────────────────
export const THYROID_SWELLING: ConditionTemplate = {
  id: 'thyroid_swelling', label: 'Thyroid swelling / goitre (BTA 2014, ATA 2015)', group: 'Endocrine surgery', prefix: 'thy_',
  synonyms: ['goitre', 'goiter', 'thyroid nodule', 'thyroid lump', 'thyroidectomy', 'multinodular goitre'],
  complaintIds: ['thyroid'],
  suggestFor: ['neck_lump'],
  history: {
    id: 'cond_thyroid', title: 'Thyroid — function',
    questions: [sel('thy_tft', 'Thyroid function (if known)', ['Not done', 'Euthyroid', 'Hyperthyroid', 'Hypothyroid']), sel('thy_on_treatment', 'On antithyroid drugs now', YNU)],
  },
  exam: {
    id: 'cond_thyroid_exam', title: 'Thyroid — pre-operative checks',
    questions: [exMulti('thy_ex_preop', 'Pre-operative checks done', ['Vocal cords (laryngoscopy)', 'Euthyroid confirmed', 'Calcium checked', 'Airway assessed by anaesthetist', 'None yet'])],
  },
  classification: { name: 'BTA U1–U5 ultrasound and Thy1–Thy5 / Bethesda I–VI cytology', source: 'Perros P et al. Guidelines for the management of thyroid cancer (BTA, 3rd ed.). Clin Endocrinol 2014;81 Suppl 1:1-122. Haugen BR et al. 2015 ATA guidelines. Thyroid 2016;26:1-133.' },
  sources: [
    'Perros P et al. British Thyroid Association guidelines. Clin Endocrinol 2014;81 Suppl 1:1-122.',
    'Haugen BR et al. 2015 American Thyroid Association guidelines. Thyroid 2016;26:1-133.',
    'NICE NG145. Thyroid disease: assessment and management (2019).',
    'NICE NG12 (2023): unexplained thyroid lump — suspected-cancer referral; stridor — immediate.',
  ],
  hardRules: c => {
    const out = ['Check the vocal cords before thyroid surgery and do not operate on a thyrotoxic patient until euthyroid (thyroid storm).'];
    if (c.is('nt_trachea', 'Compressed / stridor') || c.is('th_compression', 'Difficulty breathing / noisy breathing')) out.push('Stridor or breathing difficulty from a goitre: airway emergency — senior anaesthetist and surgeon now.');
    return out;
  },
  plan: c => {
    const L = P.conditions.thyroid_swelling;
    const toxic = c.is('thy_tft', 'Hyperthyroid') || c.is('th_toxic', 'Weight loss with a good appetite', 'Palpitations', 'Heat intolerance / sweating', 'Tremor');
    const suspicious = c.is('nt_us', 'U4–U5 (suspicious / malignant)') || c.is('nt_fna', 'Thy4 / Bethesda V (suspicious)', 'Thy5 / Bethesda VI (malignant)') || c.is('nt_consistency', 'Hard') || c.is('nt_fixed', 'Fixed to surrounding structures') || c.is('nt_nodes', 'Same side (levels II–VI)', 'Both sides', 'Supraclavicular') || c.is('th_growth', 'Rapidly growing over weeks') || c.is('nt_voice', 'Hoarse');
    const compressive = c.is('th_compression', 'Difficulty breathing / noisy breathing', 'Worse lying flat', 'Difficulty swallowing') || c.is('nt_retrosternal', 'Lower border not felt (retrosternal)', 'Pemberton sign positive (plethora on raising the arms)') || c.is('nt_trachea', 'Deviated', 'Compressed / stridor');
    const indeterminate = c.is('nt_fna', 'Thy3 / Bethesda III–IV (indeterminate)');
    const out: TemplateLine[] = [
      problem('thy', `Thyroid swelling${c.a('nt_goitre') && !c.is('nt_goitre', 'Not examined') ? `: ${c.a('nt_goitre')}` : ''}${toxic ? ' — TOXIC' : ''}${suspicious ? ' — SUSPICIOUS FOR CANCER' : ''}${compressive ? ' — compressive' : ''}`, { patient: L.name, urgency: suspicious || c.is('nt_trachea', 'Compressed / stridor') ? 'urgent' : 'soon' }),
      inv('thy_tft', 'TSH (free T4 / T3 if abnormal); calcium; thyroid antibodies if hypo- / hyperthyroid', 'Thyroid status', { testId: 'thyroid', urgency: 'soon' }),
      inv('thy_us', 'Thyroid and neck ultrasound with U grade; ultrasound-guided FNA of U3–U5 nodules (Thy / Bethesda)', 'BTA 2014', { testId: 'ultrasound', urgency: suspicious ? 'urgent' : 'soon' }),
      ...counselAll('thy', L.counselling),
    ];
    if (toxic) out.push(refer('thy_toxic', 'Make euthyroid before any surgery: carbimazole (propylthiouracil in early pregnancy) and a beta-blocker with the physicians; Lugol\'s iodine for 10 days before surgery for Graves disease — CHECK local practice', 'Thyroid storm risk', { urgency: 'soon' }));
    if (suspicious) out.push(refer('thy_cancer', 'Thyroid cancer MDT: hemithyroidectomy or total thyroidectomy by risk, neck dissection for nodal disease; calcitonin / CEA and exclude phaeochromocytoma if medullary is suspected', 'Suspicious nodule (BTA / ATA; NICE NG12)', { urgency: 'urgent', patient: L.options.surgery }));
    else if (indeterminate) out.push(proc('thy_diag_lobe', 'Diagnostic hemithyroidectomy (Thy3 / Bethesda III–IV) after MDT discussion', 'Indeterminate cytology', { patient: L.options.surgery }));
    else if (compressive) out.push(proc('thy_total', 'Total thyroidectomy for a compressive / retrosternal goitre; CT neck and thoracic inlet first; anaesthetic airway plan', 'Compressive goitre', { urgency: 'soon', patient: L.options.surgery }), inv('thy_ct', 'CT neck and thoracic inlet', 'Retrosternal extension, tracheal compression', { testId: 'ct', urgency: 'soon' }));
    else out.push(monitor('thy_observe', 'Benign (U2 / Thy2), euthyroid and asymptomatic: reassure; surgery only for symptoms or cosmesis; iodised salt'));
    if (!c.is('thy_ex_preop', 'Vocal cords (laryngoscopy)') && (suspicious || compressive || indeterminate)) out.push(inv('thy_cords', 'Laryngoscopy (vocal cord check) before surgery', 'Baseline recurrent laryngeal nerve function', { testId: 'laryngoscopy' }));
    return out;
  },
  anticipatedComplications: [
    comp('thy_haematoma', 'Neck haematoma with airway compromise', 'emergency', 'first 24 h after thyroidectomy', ['Neck swelling, stridor, difficulty breathing'], 'Open the wound at the bedside (SCOOP: skin exposure, cut sutures, open skin, open muscles, pack) and call for help'),
    comp('thy_hypocalcaemia', 'Hypocalcaemia (hypoparathyroidism)', 'urgent', 'days 1–3 after total thyroidectomy', ['Tingling around the mouth / fingers, cramps', 'Chvostek / Trousseau signs, low calcium'], 'Check calcium / PTH; oral calcium ± alfacalcidol; IV calcium gluconate if severe'),
    comp('thy_rln', 'Recurrent laryngeal nerve palsy', 'urgent', 'immediately after surgery', ['Hoarse or weak voice, aspiration', 'Stridor if bilateral'], 'Laryngoscopy; speech therapy; bilateral palsy — airway emergency'),
    comp('thy_storm', 'Thyroid storm', 'emergency', 'peri-operative in a toxic patient', ['Fever, tachycardia / AF, agitation'], 'ICU: beta-blocker, antithyroid drug, iodine, steroids, cooling'),
    comp('thy_hypothyroid', 'Hypothyroidism', 'routine', 'weeks after surgery', ['Tiredness, weight gain', 'High TSH'], 'Levothyroxine (lifelong after total thyroidectomy)'),
  ],
  followUp: {
    items: [fuMeasure('calcium', 'Adjusted calcium', 'mmol/L'), fuCheck('voice', 'Voice', ['Normal', 'Hoarse / weak']), fuMeasure('tsh', 'TSH', 'mU/L'), FU.histology],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Benign and stable, or treated with calcium normal, voice normal and thyroxine replacement set'],
  },
};

// ── Surgical site infection / postoperative fever ─────────────────────────
export const SURGICAL_SITE_INFECTION: ConditionTemplate = {
  id: 'surgical_site_infection', label: 'Surgical site infection / postoperative fever (NICE NG125)', group: 'General surgery', prefix: 'ssi_',
  synonyms: ['surgical site infection', 'SSI', 'wound infection after surgery', 'post-op fever', 'postoperative pyrexia'],
  complaintIds: ['postop_review', 'postop_fever', 'postop_abdomen'],
  suggestFor: ['wound_infection', 'wound_dehiscence'],
  history: {
    id: 'cond_ssi', title: 'Operation details',
    questions: [
      sel('ssi_class', 'Wound class of the operation', ['Clean', 'Clean-contaminated', 'Contaminated', 'Dirty']),
      sel('ssi_prophylaxis', 'Antibiotic prophylaxis', ['Given within 60 min before incision', 'Late / not given', 'Not indicated', 'Unknown']),
    ],
  },
  exam: {
    id: 'cond_ssi_exam', title: 'SSI depth (CDC)',
    questions: [exSel('ssi_ex_depth', 'Depth', ['No SSI', 'Superficial incisional (skin / fat)', 'Deep incisional (fascia / muscle)', 'Organ / space'], { redFlags: ['Organ / space'] })],
  },
  classification: { name: 'CDC SSI classification (superficial, deep incisional, organ / space)', source: 'Centers for Disease Control and Prevention. Surgical site infection event (NHSN, 2024). NICE NG125 Surgical site infections (2019, updated 2020).' },
  sources: ['NICE NG125. Surgical site infections: prevention and treatment (2019, updated 2020).', 'CDC / NHSN. Surgical site infection event definitions (2024).', 'WHO. Global guidelines for the prevention of surgical site infection, 2nd ed. (2018).'],
  plan: c => {
    const L = P.conditions.surgical_site_infection;
    const depth = String(c.a('ssi_ex_depth') ?? '');
    const day = c.num('po_day');
    const out: TemplateLine[] = [
      problem('ssi', `Postoperative problem${day != null ? ` day ${day}` : ''}${depth && depth !== 'Not examined' ? `: ${depth}` : ''}`, { patient: L.name, urgency: depth === 'Organ / space' || c.facts.sepsis ? 'urgent' : 'soon' }),
      monitor('ssi_fever', 'Post-operative fever by timing: day 0–2 — physiological / atelectasis; day 3–5 — chest, urine, line, wound; day 5–10 — anastomotic leak, collection, DVT / PE; any time — drug fever, transfusion, malaria'),
      ...counselAll('ssi', L.counselling),
    ];
    if (depth.startsWith('Superficial') || depth.startsWith('Deep')) out.push(proc('ssi_open', 'Open the wound (remove sutures / clips over the collection), drain, swab and dress; NPWT for a large open wound', 'NICE NG125', { urgency: 'soon', patient: L.options.wound }), inv('ssi_swab', 'Pus / wound swab for culture', 'Guides antibiotics', { testId: 'culture' }));
    if (depth === 'Organ / space' || c.is('po_drain', 'Bowel content / bile') || c.is('po_symptoms', 'Abdominal pain worse than expected')) out.push(inv('ssi_ct', 'CT with contrast (collection, anastomotic leak); CRP trend', 'Organ / space infection', { testId: 'ct', urgency: 'urgent' }), proc('ssi_source', 'Source control: image-guided drainage or return to theatre', 'Organ / space infection', { urgency: 'urgent' }));
    if (c.is('po_drain', 'Salmon-pink fluid from the wound')) out.push(proc('ssi_burst', 'Burst abdomen: warm saline-soaked packs over the wound; theatre for closure', 'Fascial dehiscence', { urgency: 'urgent' }));
    if (c.facts.sepsis || c.is('wound_iwii', 'Spreading (extending erythema, lymphangitis, crepitus)', 'Systemic (sepsis)')) out.push(med('ssi_abx', { drug: 'Systemic antibiotic per local guideline (cover the likely organisms of the operation)', dose: 'per guideline / renal function', route: c.facts.sepsis ? 'IV' : 'oral', frequency: 'per drug', duration: '5–7 days, then review with culture', cautions: [c.facts.penicillinAllergy ? 'PENICILLIN ALLERGY recorded.' : 'Check allergies.'] }, { why: 'Spreading cellulitis or systemic features (NICE NG125)', urgency: c.facts.sepsis ? 'urgent' : 'soon' }));
    out.push(BLOODS('ssi_bloods', 'FBC, CRP, U&E, glucose; blood cultures if febrile; malaria test; urine and chest examination', 'Source of fever', c.facts.sepsis ? 'urgent' : 'soon'));
    return out;
  },
  anticipatedComplications: [CX.woundInfection, BURST, LEAK, CX.sepsis, CX.vte],
  followUp: {
    items: [WOUND_CHECK, FU.temperature, FU.infection, FU.pain],
    reviewIntervalDays: 3,
    dischargeCriteria: ['Wound clean and healing, afebrile, source treated'],
  },
};

// ── Stoma ─────────────────────────────────────────────────────────────────
export const STOMA: ConditionTemplate = {
  id: 'stoma', label: 'Stoma care and complications (colostomy / ileostomy)', group: 'General surgery', prefix: 'sto_',
  synonyms: ['stoma', 'colostomy', 'ileostomy', 'stoma reversal', 'parastomal hernia'],
  complaintIds: ['stoma_problem'],
  history: { id: 'cond_stoma', title: 'Stoma appliance', questions: [sel('sto_appliance', 'Appliance', ['One-piece', 'Two-piece', 'Improvised', 'None'])] },
  exam: { id: 'cond_stoma_exam', title: 'Peristomal skin', questions: [exSel('sto_ex_skin', 'Peristomal skin', ['Intact', 'Red / irritated', 'Eroded / ulcerated'])] },
  classification: { name: 'Stoma complication (early / late)', source: 'ASCRS clinical practice guidelines for ostomy surgery (Hendren S et al. Dis Colon Rectum 2015;58:375).' },
  sources: ['Hendren S et al. ASCRS clinical practice guidelines for ostomy surgery. Dis Colon Rectum 2015;58:375-387.', 'Association of Stoma Care Nurses UK. Stoma care national clinical guidelines (2016).'],
  hardRules: c => (c.is('sx_colour', 'Black / necrotic') ? ['Black stoma: check the depth of necrosis now (test tube and torch); necrosis below the fascia needs urgent refashioning.'] : []),
  plan: c => {
    const L = P.conditions.stoma;
    const necrotic = c.is('sx_colour', 'Dusky', 'Black / necrotic') || c.is('st_problem', 'Stoma turning dark / black');
    const high = c.is('sx_output', 'High output (over 1.5 L a day)') || c.is('st_problem', 'Very high output (over 1.5 L a day)');
    const weeks = c.num('st_weeks');
    const out: TemplateLine[] = [
      problem('sto', `Stoma: ${[c.a('st_type'), c.a('st_reason'), necrotic ? 'ISCHAEMIA' : null, high ? 'HIGH OUTPUT' : null].filter(Boolean).join(' · ') || 'details not documented'}`, { patient: L.name, urgency: necrotic || high ? 'urgent' : 'routine' }),
      refer('sto_nurse', 'Stoma nurse / trained nurse: appliance fitting, skin care, supplies and teaching', 'Every stoma patient', { patient: L.options.nurse }),
      ...counselAll('sto', L.counselling),
    ];
    if (necrotic) out.push(proc('sto_necrosis', 'Assess depth of ischaemia; refashion in theatre if below the fascia', 'Stoma necrosis', { urgency: 'urgent' }));
    if (high) out.push(proc('sto_high', 'High output: U&E and magnesium; restrict plain water / tea, oral rehydration solution 1 L a day, loperamide before meals, PPI; IV fluids if dehydrated', 'High-output stoma', { urgency: 'urgent' }), inv('sto_ue', 'U&E, magnesium', 'Dehydration / electrolytes', { testId: 'eucr', analytes: ['na', 'k', 'creatinine'], urgency: 'urgent' }));
    if (c.is('sto_ex_skin', 'Red / irritated', 'Eroded / ulcerated') || c.is('st_problem', 'Sore / broken skin around the stoma', 'Leaking bag')) out.push(proc('sto_skin', 'Refit the appliance (correct aperture, convexity, seals), barrier film / powder; treat candida', 'Peristomal skin damage'));
    if (c.is('sx_complications', 'Prolapse', 'Parastomal hernia') || c.is('st_problem', 'Stoma coming out further (prolapse)', 'Bulge around the stoma (parastomal hernia)')) out.push(proc('sto_hernia', 'Support belt; elective repair or reversal; emergency if obstructed or ischaemic', 'Prolapse / parastomal hernia'));
    if (!c.is('st_reversal', 'Permanent stoma')) out.push(proc('sto_reversal', `Reversal planning${weeks != null ? ` (${weeks} weeks since formation)` : ''}: usually after 8–12 weeks (Hartmann reversal after about 3–6 months) once recovered; distal contrast study / endoscopy first`, 'ASCRS 2015', { patient: L.options.reversal }));
    return out;
  },
  anticipatedComplications: [
    comp('sto_necrosis', 'Stoma ischaemia / necrosis', 'emergency', 'first days', ['Dusky or black stoma'], 'Depth check; refashion if below the fascia'),
    comp('sto_dehydration', 'Dehydration from a high-output stoma', 'urgent', 'any time (ileostomy)', ['Output over 1.5 L a day, thirst, dizziness, low urine'], 'Oral rehydration solution, loperamide, IV fluids'),
    comp('sto_obstruction', 'Stoma obstruction', 'urgent', 'any time', ['No output with colicky pain, vomiting'], 'Digital examination of the stoma, X-ray / CT; food bolus vs adhesions'),
    comp('sto_hernia', 'Parastomal hernia / prolapse', 'routine', 'months', ['Bulge around the stoma, leaking bag'], 'Support belt; repair'),
  ],
  followUp: {
    items: [fuCheck('stoma_colour', 'Stoma colour', ['Pink, healthy', 'Dusky', 'Black']), fuMeasure('stoma_output', 'Stoma output (24 h)', 'mL'), fuCheck('stoma_skin', 'Peristomal skin', ['Intact', 'Irritated', 'Broken']), FU.weight],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Patient (or carer) manages the stoma independently with reliable supplies; reversal planned or the stoma permanent and settled'],
  },
};

// ── Emergency laparotomy (perioperative) ──────────────────────────────────
export const EMERGENCY_LAPAROTOMY: ConditionTemplate = {
  id: 'emergency_laparotomy', label: 'Emergency laparotomy — perioperative care (NELA, WHO checklist)', group: 'General surgery', prefix: 'lap_',
  synonyms: ['emergency laparotomy', 'laparotomy', 'exploratory laparotomy', 'NELA'],
  complaintIds: [],
  suggestFor: ['acute_abdomen', 'bowel_obstruction', 'typhoid_perforation', 'postop_abdomen', 'irreducible_hernia', 'abdominal_trauma'],
  history: {
    id: 'cond_emergency_laparotomy', title: 'Laparotomy — indication and readiness',
    questions: [
      sel('lap_indication', 'Indication', ['Peritonitis / perforation', 'Typhoid perforation', 'Bowel obstruction', 'Strangulated hernia', 'Trauma', 'Ischaemia', 'Bleeding', 'Other']),
      numQ('lap_fasted', 'Hours since last food', 'h'),
      sel('lap_consent', 'Consent (including stoma, ICU and risk of death) documented', YNU),
    ],
  },
  exam: {
    id: 'cond_emergency_laparotomy_exam', title: 'Laparotomy — risk',
    questions: [
      numQ('lap_ex_nela', 'NELA predicted mortality', '%'),
      exSel('lap_ex_asa', 'ASA grade', ['I', 'II', 'III', 'IV', 'V']),
      exSel('lap_ex_frailty', 'Frailty (65 and over: Clinical Frailty Scale 5 or more)', ['Not frail / under 65', 'Frail']),
    ],
  },
  classification: { name: 'NELA risk; NCEPOD urgency (immediate, urgent, expedited, elective)', source: 'National Emergency Laparotomy Audit (NELA) risk model; NCEPOD classification of intervention (2004).' },
  sources: [
    'Royal College of Surgeons of England. The high-risk general surgical patient: raising the standard (2018).',
    'WHO Surgical Safety Checklist (2009).',
    'Peden CJ et al. Guidelines for perioperative care for emergency laparotomy: ERAS Society recommendations. World J Surg 2021;45:1272-1290.',
    'NICE NG89. Venous thromboembolism in over 16s (2018, updated 2019).',
  ],
  hardRules: () => [
    'WHO Surgical Safety Checklist (sign in, time out, sign out) for every operation.',
    'Predicted mortality 5% or more: consultant surgeon and consultant anaesthetist present, and post-operative critical care (RCS 2018).',
  ],
  plan: c => {
    const L = P.conditions.emergency_laparotomy;
    const nela = c.num('lap_ex_nela');
    const frail = c.is('lap_ex_frailty', 'Frail') || c.facts.elderly;
    const out: TemplateLine[] = [
      problem('lap', `Emergency laparotomy${c.a('lap_indication') ? ` for ${String(c.a('lap_indication')).toLowerCase()}` : ''}${nela != null ? ` — NELA ${nela}%` : ''}`, { patient: L.name, urgency: 'urgent' }),
      proc('lap_bundle', 'Pre-operative bundle: resuscitation, antibiotics within 1 hour if septic, group and cross-match, catheter, nasogastric tube; prophylactic antibiotic within 60 min before incision (redose for long operations or major blood loss)', 'RCS 2018; ERAS emergency laparotomy 2021', { urgency: 'urgent', patient: L.options.preparation }),
      proc('lap_checklist', 'WHO Surgical Safety Checklist; consent covering stoma, ICU, re-operation and risk of death', 'WHO 2009'),
      monitor('lap_postop', 'Post-operative: hourly observations and urine output; goal-directed fluids; multimodal opioid-sparing analgesia; early oral intake; early mobilisation; glucose control', { urgency: 'urgent' }),
      refer('lap_vte', 'VTE prophylaxis (mechanical, then LMWH once bleeding is controlled) for 28 days after major abdominal cancer surgery (NICE NG89)', 'VTE risk'),
      ...counselAll('lap', L.counselling),
    ];
    if (nela == null) out.push(monitor('lap_risk', 'Calculate and document the NELA (or P-POSSUM) risk before theatre', { urgency: 'urgent' }));
    if ((nela != null && nela >= 5) || c.is('lap_ex_asa', 'IV', 'V')) out.push(refer('lap_consultant', 'Consultant surgeon and consultant anaesthetist in theatre; ICU / HDU bed booked', `High risk${nela != null ? ` (NELA ${nela}%)` : ''}`, { urgency: 'urgent' }));
    if (frail) out.push(refer('lap_geriatric', 'Older / frail patient: senior geriatric (physician) review; delirium prevention; shared decision about escalation', 'NELA standards for patients 65 and over', { urgency: 'soon' }));
    return out;
  },
  anticipatedComplications: [LEAK, BURST, CX.sepsis, AKI, ILEUS, CX.vte, comp('lap_pneumonia', 'Post-operative pneumonia', 'urgent', 'days 2–7', ['Cough, fever, falling SpO₂'], 'Chest physiotherapy, antibiotics, early mobilisation'), comp('delirium', 'Delirium', 'urgent', 'days 1–5 after injury or surgery', ['New confusion, drowsiness or agitation', 'Pulling at lines, not eating'], '4AT; look for pain, retention, constipation, infection, hypoxia, drugs; orthogeriatric review')],
  followUp: {
    items: [WOUND_CHECK, BOWEL_FN, FU.urineOutput, FU.temperature, FU.pain],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Eating, bowels working, mobile, pain controlled on oral analgesia, wound satisfactory, stoma managed'],
  },
};

// ── Abdominal trauma ──────────────────────────────────────────────────────
export const ABDOMINAL_TRAUMA: ConditionTemplate = {
  id: 'abdominal_trauma', label: 'Abdominal trauma (ATLS, WSES)', group: 'Trauma', prefix: 'abt_',
  synonyms: ['abdominal trauma', 'blunt abdominal trauma', 'stab abdomen', 'gunshot abdomen', 'ruptured spleen'],
  complaintIds: ['abdominal_trauma'],
  history: { id: 'cond_abdominal_trauma', title: 'Abdominal trauma — timing', questions: [numQ('abt_hours', 'Hours since injury', 'h')] },
  exam: {
    id: 'cond_abdominal_trauma_exam', title: 'Abdominal trauma — response and CT',
    questions: [
      exSel('abt_ex_response', 'Response to fluids / blood', ['Stable', 'Transient responder', 'Non-responder'], { redFlags: ['Transient responder', 'Non-responder'] }),
      exSel('abt_ex_ct', 'CT findings', ['Not done', 'Normal', 'Solid organ injury, no active bleeding', 'Active contrast extravasation (blush)', 'Hollow viscus injury / free air']),
    ],
  },
  classification: { name: 'Haemodynamic status (WSES); AAST organ injury scale', source: 'Coccolini F et al. Splenic trauma: WSES classification and guidelines. World J Emerg Surg 2017;12:40; Liver trauma: 2020;15:24.' },
  sources: ['American College of Surgeons. ATLS, 10th edition (2018).', 'Coccolini F et al. World J Emerg Surg 2017;12:40 (spleen); 2020;15:24 (liver).', 'NICE NG39. Major trauma: assessment and initial management (2016).'],
  hardRules: () => ['Unstable with free fluid on FAST, peritonitis, evisceration or an abdominal gunshot wound: laparotomy — do not send an unstable patient to CT.'],
  plan: c => {
    const L = P.conditions.abdominal_trauma;
    const unstable = c.is('abt_ex_response', 'Transient responder', 'Non-responder');
    const fastPos = c.is('as_fast', 'Free fluid in the abdomen');
    const penetrating = c.is('gs_trauma', 'Stab wound', 'Gunshot') || c.is('as_bruising', 'Penetrating wound', 'Evisceration');
    const laparotomy = (unstable && (fastPos || penetrating)) || c.is('as_peritonism', ...PERITONISM) || c.is('as_bruising', 'Evisceration') || c.is('gs_trauma', 'Gunshot') || c.is('abt_ex_ct', 'Hollow viscus injury / free air');
    const out: TemplateLine[] = [
      problem('abt', `Abdominal trauma${penetrating ? ' (penetrating)' : ' (blunt)'}${unstable ? ' — UNSTABLE' : ''}`, { patient: L.name, urgency: 'urgent' }),
      proc('abt_atls', 'ATLS primary survey with resuscitation; FAST; chest and pelvis X-ray', 'ATLS 10th', { urgency: 'urgent' }),
      BLOODS('abt_bloods', 'FBC, group and cross-match, U&E, lactate, clotting; urinalysis (haematuria); pregnancy test in women', 'Bleeding and baseline'),
      ...counselAll('abt', L.counselling),
    ];
    if (laparotomy) out.push(proc('abt_laparotomy', 'Laparotomy (damage control if unstable: pack, control bleeding and contamination, temporary closure)', 'Unstable with FAST positive, peritonitis, evisceration, gunshot or hollow viscus injury', { urgency: 'urgent', patient: L.options.surgery }));
    else out.push(proc('abt_nom', 'Stable: CT with contrast; non-operative management of solid-organ injury with serial examination and Hb in a unit that can operate at once; angioembolisation for a blush where available', 'WSES 2017 / 2020', { urgency: 'urgent' }));
    if (c.is('abt_ex_ct', 'Active contrast extravasation (blush)') && !laparotomy) out.push(proc('abt_blush', 'Active bleeding on CT: angioembolisation, or laparotomy if not available or the patient deteriorates', 'Contrast blush', { urgency: 'urgent' }));
    out.push(refer('abt_spleen', 'After splenectomy (or splenic embolisation): pneumococcal, Hib and meningococcal vaccines at about 2 weeks; antibiotic advice and malaria prophylaxis counselling', 'Overwhelming post-splenectomy infection'));
    return out;
  },
  anticipatedComplications: [
    comp('abt_delayed_rupture', 'Delayed splenic rupture / missed bowel injury', 'emergency', 'first 72 h (rupture can be later)', ['Falling Hb, tachycardia', 'New peritonism, fever'], 'Repeat examination; CT; laparotomy'),
    comp('mt_coagulopathy', 'Trauma-induced coagulopathy / hypothermia', 'emergency', 'first 24 h', ['Oozing from lines and wounds', 'Temperature under 35 °C', 'Rising lactate'], 'Warm, blood products by ratio or viscoelastic testing, calcium; damage control'),
    comp('abt_compartment', 'Abdominal compartment syndrome', 'emergency', 'first 48 h after damage control', ['Tense abdomen, rising airway pressures, falling urine output'], 'Bladder pressure; decompressive laparotomy'),
    CX.sepsis,
  ],
  followUp: {
    items: [fuMeasure('hb_followup', 'Haemoglobin', 'g/dL'), ABDO_SIGNS, FU.temperature, fuCheck('splenectomy_vaccines', 'Post-splenectomy vaccines', ['Given', 'Due', 'Not applicable'])],
    reviewIntervalDays: 1,
    dischargeCriteria: ['Stable Hb and examination for 48–72 h on non-operative management; activity restriction advice given'],
  },
};

// ── Burn follow-up and rehabilitation ─────────────────────────────────────
export const BURN_REHAB: ConditionTemplate = {
  id: 'burn_rehab', label: 'Burn follow-up, scar management and rehabilitation', group: 'Scars and burns', prefix: 'br_',
  synonyms: ['burn follow-up', 'burn rehabilitation', 'burn scar management', 'pressure garments', 'healing burn'],
  complaintIds: ['burn_review', 'burn_scar_itch'],
  suggestFor: ['burn_wound_old', 'hypertrophic_scar', 'burn_contracture'],
  history: {
    id: 'cond_burn_rehab', title: 'Burn recovery',
    questions: [
      sel('br_school', 'Back to school / work', ['Yes', 'Partly', 'No']),
      sel('br_distress', 'Low mood, nightmares, flashbacks or avoidance since the burn', YNU),
    ],
  },
  exam: {
    id: 'cond_burn_rehab_exam', title: 'Burn healing and scar',
    questions: [
      numQ('br_ex_healed', 'Burn area healed', '%'),
      numQ('br_ex_days', 'Days since the burn', 'days'),
      numQ('br_ex_vss', 'Vancouver Scar Scale total (0–13)', ''),
      exSel('br_ex_contracture', 'Joint tightness', ['None', 'Early tightening across a joint', 'Established contracture'], { redFlags: ['Established contracture'] }),
      exSel('br_ex_unstable', 'Scar stability', ['Stable', 'Recurrent breakdown / ulcer'], { redFlags: ['Recurrent breakdown / ulcer'] }),
    ],
  },
  classification: { name: 'Healing time (2–3 weeks), Vancouver Scar Scale / POSAS', source: 'ISBI Practice Guidelines for Burn Care, Part 2. Burns 2018;44:1617-1706. Baryza MJ, Baryza GA. The Vancouver Scar Scale. J Burn Care Rehabil 1995;16:535.' },
  sources: [
    'ISBI Practice Guidelines Committee. ISBI Practice Guidelines for Burn Care, Part 2. Burns 2018;44(7):1617-1706.',
    'Gold MH et al. Updated international clinical recommendations on scar management. Dermatol Surg 2014;40:817-831.',
    'Deitch EA et al. Hypertrophic burn scars: analysis of variables. J Trauma 1983;23:895-898 (healing over 21 days predicts hypertrophic scarring).',
  ],
  plan: c => {
    const L = P.conditions.burn_rehab;
    const healed = c.num('br_ex_healed');
    const days = c.num('br_ex_days');
    const slow = (days != null && days >= 14 && healed != null && healed < 100) || c.is('bs_healing', 'Took over 3 weeks to heal', 'Still not healed');
    const grafted = c.is('bs_healing', 'Skin grafted');
    const contracture = c.is('br_ex_contracture', 'Early tightening across a joint', 'Established contracture') || c.is('bs_function', 'Joint movement limited', 'Hand use limited', 'Neck / mouth / eyelid tight');
    const unstable = c.is('br_ex_unstable', 'Recurrent breakdown / ulcer') || c.is('bs_breakdown', 'Yes');
    const out: TemplateLine[] = [
      problem('br', `Burn follow-up${days != null ? ` day ${days}` : ''}${healed != null ? `, ${healed}% healed` : ''}${contracture ? ' — contracture risk' : ''}${unstable ? ' — UNSTABLE SCAR' : ''}`, { patient: L.name, urgency: unstable ? 'soon' : 'routine' }),
      proc('br_scar', 'Scar care for all healed burns: moisturise twice daily, massage, sun protection (hat, clothing, sunscreen) for at least a year; silicone gel / sheet', 'ISBI 2018', { patient: L.options.scar }),
      refer('br_physio', 'Physiotherapy / occupational therapy: stretching, positioning and splints in the anti-contracture position; return to school / work', 'Prevent contracture', { patient: L.options.therapy }),
      ...counselAll('br', L.counselling),
    ];
    if (days != null && days >= 14 && healed != null && healed < 90) out.push(proc('br_graft', 'Areas not healed by 2–3 weeks: excision and split-skin grafting', 'Deep dermal burn (ISBI 2016)', { procedureReviewModuleId: 'burns_excision_grafting', urgency: 'soon' }));
    if (slow || grafted) out.push(proc('br_garments', 'Pressure garments (about 20–30 mmHg, 23 hours a day, for 12–18 months or until the scar matures), refitted as the child grows', 'Healing over 2–3 weeks or grafted: high risk of hypertrophic scarring', { patient: L.options.garments }));
    if (c.is('bs_itch', 'Mild', 'Disturbs sleep')) out.push(med('br_itch', { drug: c.facts.isChild ? 'Non-sedating antihistamine (by age) and emollient' : 'Cetirizine 10 mg and emollient', dose: c.facts.isChild ? 'by age per guideline' : '10 mg', route: 'oral', frequency: 'once daily (night-time sedating antihistamine if sleep is disturbed)', duration: 'while itchy', cautions: ['Emollient several times a day; cool, loose cotton clothing.'] }, { why: 'Post-burn itch' }));
    if (contracture) out.push(refer('br_contracture', 'Contracture: intensify splinting and therapy; release when it limits function (Burn scar contracture template)', 'Joint tightness', { urgency: 'soon' }));
    if (unstable) out.push(inv('br_biopsy', "Wedge biopsy of any non-healing ulcer in the scar (Marjolin's ulcer)", 'Unstable burn scar', { testId: 'biopsy', urgency: 'soon' }));
    if (c.is('br_distress', 'Yes')) out.push(refer('br_support', 'Psychological support / counselling (post-traumatic stress is common after burns, in children and parents too)', 'Distress after the burn', { urgency: 'soon' }));
    out.push(followUp('br_review', 'Every 4–8 weeks', 'Scar, garments, splints and range of motion review for 1–2 years', 42, { patient: 'A check of the scar, garments and movement' }));
    return out;
  },
  anticipatedComplications: [
    CX.hypertrophicScar,
    comp('burn_contracture_risk', 'Contracture across joints', 'routine', 'weeks to months', ['Loss of range of motion across a burned joint', 'Tight band'], 'Splint in the anti-contracture position, physiotherapy, pressure garments; Burn scar contracture template'),
    CX.marjolin,
    comp('br_breakdown', 'Blistering / breakdown of fragile healed skin', 'routine', 'first months', ['Blisters or small wounds on healed burn skin'], 'Protect, moisturise, simple dressings; review garment fit'),
  ],
  followUp: {
    items: [fuMeasure('burn_epithelialised_pct', 'Burn area epithelialised', '%'), FU.scarQuality, FU.itch, FU.rom, fuCheck('pressure_garment', 'Pressure garment / silicone / splint use', ['As advised', 'Partly', 'Not using']), FU.returnToFunction],
    reviewIntervalDays: 42,
    dischargeCriteria: ['Mature scar (pale, flat, supple) with full function, usually 12–24 months after the burn; children reviewed through growth'],
  },
};

export const GENSURG_TEMPLATES: ConditionTemplate[] = [
  ACUTE_ABDOMEN, APPENDICITIS, BOWEL_OBSTRUCTION, TYPHOID_PERFORATION, HERNIA, PAEDIATRIC_ABDOMEN, UPPER_GI_BLEED, COLORECTAL_RED_FLAGS, ANORECTAL,
  OBSTRUCTIVE_JAUNDICE, BREAST_TRIPLE_ASSESSMENT, BREAST_ABSCESS, THYROID_SWELLING, SURGICAL_SITE_INFECTION, STOMA, EMERGENCY_LAPAROTOMY, ABDOMINAL_TRAUMA, BURN_REHAB,
];
