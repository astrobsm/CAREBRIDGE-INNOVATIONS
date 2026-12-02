/**
 * The prescribing safety check: the allergies and conditions that change
 * which medicines a patient may have (owner request, Dec 2026: "G6PD,
 * sulphur allergies, peptic ulcer disease… ticked before medications are
 * prescribed"). Pure.
 *
 *   SAFETY_ITEMS        the checklist, grouped (allergies, conditions), each
 *                       answered Yes / No / Not known (G6PD: Not tested;
 *                       pregnancy: Possible; opioids: Intolerance only)
 *   applicableItems     the items for this patient (pregnancy and
 *                       breastfeeding only for females aged 12–55)
 *   profileComplete     every applicable item answered on the SAVED profile
 *                       (Not known / Not tested / Possible count as answered;
 *                       "Other allergy: Yes" needs the agent typed)
 *   prefillFromRecord   items the patient record already mentions (allergy
 *                       list, chronic conditions, comorbidities, genotype):
 *                       offered as "Yes — from the patient record, confirm",
 *                       never saved until the prescriber saves the check
 *   recordAnswers       a new profile version from the answers given, with
 *                       who and when, keeping the history of every change
 *
 * The drug rules that read these answers are drugRules.ts. The profile is
 * stored on the patient (Patient.prescribingSafety, synced as the JSONB
 * column patients.prescribing_safety).
 */
import type { Patient } from '../../../types';

export type SafetyAnswer = 'yes' | 'no' | 'unknown' | 'not_tested' | 'possible' | 'intolerance';

export const ANSWER_LABEL: Record<SafetyAnswer, string> = {
  yes: 'Yes', no: 'No', unknown: 'Not known', not_tested: 'Not tested', possible: 'Possible', intolerance: 'Intolerance only',
};

export type SafetyGroup = 'allergy' | 'condition';

export type SafetyItemId =
  | 'allergy_penicillin' | 'allergy_cephalosporin' | 'allergy_sulfonamide' | 'allergy_nsaid' | 'allergy_opioid'
  | 'allergy_macrolide' | 'allergy_quinolone' | 'allergy_local_anaesthetic' | 'allergy_latex' | 'allergy_iodine' | 'allergy_other'
  | 'g6pd' | 'peptic_ulcer' | 'asthma' | 'renal' | 'liver' | 'pregnancy' | 'breastfeeding' | 'sickle_cell' | 'bleeding'
  | 'heart_failure' | 'ihd' | 'hypertension' | 'diabetes' | 'epilepsy' | 'myasthenia' | 'long_qt' | 'porphyria' | 'glaucoma'
  | 'elderly';

export interface SafetyItem {
  id: SafetyItemId;
  group: SafetyGroup;
  /** Plain clinical British English, as asked. */
  label: string;
  help: string;
  options: SafetyAnswer[];
  /** What it affects, for the reviewer (the rules themselves are drugRules.ts). */
  affects: string;
  /** Short name for the red "Prescribing alerts" strip when the answer is positive. */
  alert: string;
  /** Asked only of some patients (pregnancy: females 12–55). */
  appliesTo?: (f: PatientFacts) => boolean;
  /** Worked out from the record, never asked (elderly ≥ 75). */
  auto?: (f: PatientFacts) => boolean;
  /** "Yes" needs a typed detail (the other allergy's agent). */
  needsDetail?: boolean;
  /** Words in the patient record that pre-fill "Yes" (confirm). */
  recordMatch?: RegExp;
}

export interface PatientFacts { sex?: 'male' | 'female'; ageYears?: number | null }

const YNU: SafetyAnswer[] = ['yes', 'no', 'unknown'];
const childBearing = (f: PatientFacts) => f.sex === 'female' && f.ageYears != null && f.ageYears >= 12 && f.ageYears <= 55;

export const SAFETY_ITEMS: SafetyItem[] = [
  // ── Allergies ──
  { id: 'allergy_penicillin', group: 'allergy', label: 'Penicillin / beta-lactam allergy', alert: 'Penicillin allergy',
    help: 'Any reaction to amoxicillin, Augmentin, ampicillin, Ampiclox, flucloxacillin or benzathine penicillin. Ask what happened (rash or anaphylaxis).',
    options: YNU, affects: 'All penicillins (contraindicated); cephalosporins and carbapenems (caution)',
    recordMatch: /penicil|amoxic|ampicil|ampiclox|cloxacil|augmentin|co-?amoxiclav|beta[- ]?lactam/i },
  { id: 'allergy_cephalosporin', group: 'allergy', label: 'Cephalosporin allergy', alert: 'Cephalosporin allergy',
    help: 'Ceftriaxone, cefuroxime, cefalexin, ceftazidime and others.',
    options: YNU, affects: 'Cephalosporins (contraindicated); penicillins and carbapenems (caution)',
    recordMatch: /cephalospor|ceftriax|cefurox|cefalex|cephalex|ceftazid|cefotax|cefixim|cefazol|cefepim|rocephin/i },
  { id: 'allergy_sulfonamide', group: 'allergy', label: 'Sulphonamide ("sulphur" / sulfa) drug allergy', alert: 'Sulpha allergy',
    help: 'Septrin (co-trimoxazole), Fansidar (SP), sulfadiazine or silver sulfadiazine cream. Patients often call this a "sulphur" allergy.',
    options: YNU, affects: 'Sulphonamide antibiotics and SP (contraindicated); dapsone and non-antibiotic sulphonamides (caution)',
    recordMatch: /\bsulf|\bsulph|septrin|bactrim|co-?trimoxazole|fansidar|sulphur|sulfur/i },
  { id: 'allergy_nsaid', group: 'allergy', label: 'NSAID / aspirin allergy', alert: 'NSAID allergy',
    help: 'Wheeze, hives or swelling after ibuprofen, diclofenac, aspirin or similar.',
    options: YNU, affects: 'All NSAIDs and aspirin (contraindicated)',
    recordMatch: /nsaid|aspirin|ibuprofen|diclofenac|brufen|voltaren|cataflam|ketorolac|naproxen|piroxicam|non[- ]?steroidal/i },
  { id: 'allergy_opioid', group: 'allergy', label: 'Opioid allergy', alert: 'Opioid allergy',
    help: 'True allergy (rash, swelling, wheeze) or intolerance only (nausea, itch, drowsiness — not an allergy).',
    options: ['yes', 'intolerance', 'no', 'unknown'], affects: 'Opioids (true allergy: contraindicated; intolerance: caution)',
    recordMatch: /opioid|opiate|morphine|codeine|pethidine|tramadol|pentazocine/i },
  { id: 'allergy_macrolide', group: 'allergy', label: 'Macrolide allergy', alert: 'Macrolide allergy',
    help: 'Erythromycin, azithromycin, clarithromycin.', options: YNU, affects: 'Macrolides (contraindicated)',
    recordMatch: /macrolide|erythromycin|clarithromycin|azithromycin/i },
  { id: 'allergy_quinolone', group: 'allergy', label: 'Quinolone allergy', alert: 'Quinolone allergy',
    help: 'Ciprofloxacin, levofloxacin, ofloxacin.', options: YNU, affects: 'Quinolones (contraindicated)',
    recordMatch: /quinolone|ciproflox|levoflox|oflox|moxiflox|ciprotab/i },
  { id: 'allergy_local_anaesthetic', group: 'allergy', label: 'Local anaesthetic allergy', alert: 'Local anaesthetic allergy',
    help: 'Lidocaine (lignocaine), bupivacaine. Most reactions are faints or adrenaline effects, not allergy: ask.',
    options: YNU, affects: 'Local anaesthetics (contraindicated)', recordMatch: /lidocaine|lignocaine|xylocaine|bupivacaine|marcaine|local an(a)?esthetic/i },
  { id: 'allergy_latex', group: 'allergy', label: 'Latex allergy', alert: 'Latex allergy',
    help: 'Gloves, catheters, dressings with latex. Not a drug, but shown on every prescription and plan.', options: YNU,
    affects: 'Gloves, catheters and dressings (use latex-free)', recordMatch: /latex/i },
  { id: 'allergy_iodine', group: 'allergy', label: 'Iodine / contrast allergy', alert: 'Iodine / contrast allergy',
    help: 'Reaction to iodinated contrast (CT, IVU) or to povidone-iodine (Betadine).', options: YNU,
    affects: 'Iodinated contrast (contraindicated); povidone-iodine (caution)', recordMatch: /iodine|contrast|betadine|povidone/i },
  { id: 'allergy_other', group: 'allergy', label: 'Any other drug allergy', alert: 'Other drug allergy',
    help: 'Type the drug and the reaction.', options: YNU, affects: 'The drug named (and its class, where the app knows it)', needsDetail: true },
  // ── Conditions ──
  { id: 'g6pd', group: 'condition', label: 'G6PD deficiency', alert: 'G6PD deficient',
    help: 'Known G6PD deficiency (haemolysis with oxidant drugs). Not tested is an honest answer: oxidant drugs then need a test first.',
    options: ['yes', 'no', 'not_tested'], affects: 'Primaquine, dapsone, nitrofurantoin, rasburicase, methylene blue, chloramphenicol, sulfasalazine (contraindicated); sulphonamides, quinolones, aspirin (caution)',
    recordMatch: /g6pd|g-6-pd|glucose[- ]6[- ]phosphate/i },
  { id: 'peptic_ulcer', group: 'condition', label: 'Peptic ulcer disease or previous GI bleed', alert: 'Peptic ulcer disease',
    help: 'Gastric or duodenal ulcer, dyspepsia with ulcer, or any past upper GI bleed.',
    options: YNU, affects: 'NSAIDs and aspirin (contraindicated); steroids, anticoagulants, antiplatelets, bisphosphonates, iron and potassium tablets (caution)',
    recordMatch: /peptic|gastric ulcer|duodenal ulcer|\bpud\b|ulcer disease|gi bleed|gastrointestinal bleed|haematemesis|hematemesis|melaena|melena/i },
  { id: 'asthma', group: 'condition', label: 'Asthma (including NSAID-sensitive asthma)', alert: 'Asthma',
    help: 'Asthma or reactive airway disease; ask whether NSAIDs have ever made the breathing worse.',
    options: YNU, affects: 'Non-selective beta-blockers (contraindicated); NSAIDs and aspirin (caution)', recordMatch: /asthma/i },
  { id: 'renal', group: 'condition', label: 'Chronic kidney disease / kidney impairment', alert: 'Kidney impairment',
    help: 'Known CKD, a raised creatinine or a kidney transplant. Doses are checked against the eGFR when one is recorded.',
    options: YNU, affects: 'NSAIDs, aminoglycosides, metformin, nitrofurantoin, opioids, ACE inhibitors / ARBs, enoxaparin (caution, dose by eGFR)',
    recordMatch: /\bckd\b|chronic kidney|renal (failure|impairment|insufficiency|disease)|kidney (disease|failure|impairment)|nephropathy|dialysis|\besrd\b|\baki\b/i },
  { id: 'liver', group: 'condition', label: 'Liver disease', alert: 'Liver disease',
    help: 'Cirrhosis, chronic hepatitis B or C, or abnormal liver tests.', options: YNU,
    affects: 'Paracetamol (maximum 2 g a day), methotrexate, statins, isoniazid, rifampicin, ketoconazole (caution or contraindicated)',
    recordMatch: /liver (disease|cirrhosis|failure)|cirrhosis|hepatitis|hepatic (impairment|disease)|chronic liver/i },
  { id: 'pregnancy', group: 'condition', label: 'Pregnant', alert: 'Pregnant',
    help: 'Asked of females aged 12–55. "Possible" if a pregnancy has not been excluded.', options: ['yes', 'no', 'possible'],
    affects: 'Warfarin, ACE inhibitors / ARBs, statins, methotrexate, isotretinoin, tetracyclines, misoprostol, valproate (contraindicated); NSAIDs, quinolones, metronidazole (caution)',
    appliesTo: childBearing, recordMatch: /\bpregnan/i },
  { id: 'breastfeeding', group: 'condition', label: 'Breastfeeding', alert: 'Breastfeeding',
    help: 'Asked of females aged 12–55.', options: ['yes', 'no'], affects: 'Methotrexate, isotretinoin, amiodarone (contraindicated); codeine, tramadol, quinolones, tetracyclines (caution)',
    appliesTo: childBearing, recordMatch: /breast ?feeding|lactating/i },
  { id: 'sickle_cell', group: 'condition', label: 'Sickle cell disease', alert: 'Sickle cell disease',
    help: 'HbSS or HbSC. Genotype from the record is offered as a pre-fill.', options: YNU,
    affects: 'Diuretics (dehydration), pethidine, systemic steroids (caution)', recordMatch: /sickle cell (disease|anaemia|anemia)|\bhbss\b|\bhbsc\b|\bscd\b/i },
  { id: 'bleeding', group: 'condition', label: 'Bleeding disorder, or on an anticoagulant / antiplatelet', alert: 'Bleeding risk / anticoagulated',
    help: 'Haemophilia, von Willebrand, low platelets, or taking warfarin, rivaroxaban, enoxaparin, aspirin, clopidogrel.',
    options: YNU, affects: 'NSAIDs, aspirin, anticoagulants, intramuscular injections (caution)',
    recordMatch: /haemophilia|hemophilia|von willebrand|bleeding disorder|thrombocytopenia|warfarin|anticoagula|rivaroxaban|apixaban|clopidogrel/i },
  { id: 'heart_failure', group: 'condition', label: 'Heart failure', alert: 'Heart failure', help: 'Known heart failure or a low ejection fraction.', options: YNU,
    affects: 'Verapamil, diltiazem, pioglitazone (contraindicated); NSAIDs (caution)', recordMatch: /heart failure|cardiac failure|\bccf\b|\bchf\b|cardiomyopathy/i },
  { id: 'ihd', group: 'condition', label: 'Ischaemic heart disease (angina, heart attack, stent)', alert: 'Ischaemic heart disease', help: 'Angina, previous myocardial infarction, stent or bypass.', options: YNU,
    affects: 'Diclofenac and COX-2 inhibitors (contraindicated); other NSAIDs (caution)', recordMatch: /ischaemic heart|ischemic heart|\bihd\b|angina|myocardial infarction|\bmi\b|coronary/i },
  { id: 'hypertension', group: 'condition', label: 'Uncontrolled hypertension', alert: 'Uncontrolled hypertension', help: 'Blood pressure above target despite treatment.', options: YNU,
    affects: 'Etoricoxib (contraindicated); NSAIDs and systemic steroids (caution)' },
  { id: 'diabetes', group: 'condition', label: 'Diabetes', alert: 'Diabetes', help: 'Type 1 or type 2.', options: YNU,
    affects: 'Systemic steroids and quinolones (caution: glucose)', recordMatch: /diabet|\bdm\b|\bt2dm\b|\bt1dm\b/i },
  { id: 'epilepsy', group: 'condition', label: 'Epilepsy / seizures', alert: 'Epilepsy', help: 'Any seizure disorder.', options: YNU,
    affects: 'Tramadol, pethidine, quinolones, imipenem, chloroquine (caution: lower the seizure threshold)', recordMatch: /epilep|seizure|convulsion/i },
  { id: 'myasthenia', group: 'condition', label: 'Myasthenia gravis', alert: 'Myasthenia gravis', help: '', options: YNU,
    affects: 'Aminoglycosides (contraindicated); quinolones, macrolides, magnesium (caution)', recordMatch: /myasthenia/i },
  { id: 'long_qt', group: 'condition', label: 'Long QT, or already on a QT-prolonging drug', alert: 'Long QT', help: 'Known long QT, unexplained faints with palpitations, or on e.g. amiodarone, haloperidol.', options: YNU,
    affects: 'Macrolides, quinolones, ondansetron, haloperidol, chloroquine, quinine and other QT-prolonging drugs (caution)', recordMatch: /long qt|qt prolong/i },
  { id: 'porphyria', group: 'condition', label: 'Acute porphyria', alert: 'Porphyria', help: 'Acute intermittent or variegate porphyria (rare).', options: YNU,
    affects: 'Barbiturates, carbamazepine, phenytoin, valproate, sulphonamides, rifampicin, griseofulvin, metoclopramide (caution: check the porphyria drug database)', recordMatch: /porphyria/i },
  { id: 'glaucoma', group: 'condition', label: 'Angle-closure glaucoma', alert: 'Angle-closure glaucoma', help: 'Narrow-angle glaucoma (open-angle glaucoma is not a problem for these drugs).', options: YNU,
    affects: 'Anticholinergics: hyoscine (Buscopan), atropine, tricyclics, sedating antihistamines (caution)', recordMatch: /angle[- ]closure|narrow[- ]angle/i },
  { id: 'elderly', group: 'condition', label: 'Elderly and frail (aged 75 or over)', alert: 'Aged 75+', help: 'Worked out from the date of birth.', options: [],
    affects: 'Shown for information: start low, go slow', auto: f => f.ageYears != null && f.ageYears >= 75 },
];

export const ITEM_BY_ID = Object.fromEntries(SAFETY_ITEMS.map(i => [i.id, i])) as Record<SafetyItemId, SafetyItem>;

export const GROUP_LABEL: Record<SafetyGroup, string> = { allergy: 'Allergies', condition: 'Conditions' };

// ── The stored profile ─────────────────────────────────────────────────────

export interface ProfileAnswer {
  answer: SafetyAnswer;
  /** The other allergy's agent and reaction, or a note. */
  detail?: string;
  at: string;
  by: string;
  byName?: string;
  /** The answer was first offered from the patient record and the prescriber confirmed it. */
  fromRecord?: boolean;
}

export interface ProfileHistoryEntry { itemId: SafetyItemId; answer: SafetyAnswer; detail?: string; previous?: SafetyAnswer; at: string; by: string; byName?: string }

export interface PrescribingSafetyProfile {
  version: 1;
  answers: Partial<Record<SafetyItemId, ProfileAnswer>>;
  updatedAt: string;
  updatedBy: string;
  updatedByName?: string;
  /** The last time a prescriber confirmed the answers with the patient / record (each prescribing session). */
  lastConfirmedAt?: string;
  lastConfirmedBy?: string;
  lastConfirmedByName?: string;
  /** Every change, oldest first. */
  history: ProfileHistoryEntry[];
}

export interface Actor { id: string; name?: string }

export function patientFacts(p: Pick<Patient, 'gender' | 'dateOfBirth'> | null | undefined, now = new Date()): PatientFacts {
  if (!p) return {};
  const dob = p.dateOfBirth ? new Date(p.dateOfBirth) : null;
  let ageYears: number | null = null;
  if (dob && !Number.isNaN(dob.getTime())) {
    ageYears = now.getFullYear() - dob.getFullYear();
    const m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) ageYears--;
  }
  return { sex: p.gender, ageYears };
}

/** The items to ask this patient (auto items are shown, never asked). */
export function applicableItems(f: PatientFacts): SafetyItem[] {
  return SAFETY_ITEMS.filter(i => !i.auto && (!i.appliesTo || i.appliesTo(f)));
}

export const isPositive = (a?: SafetyAnswer) => a === 'yes';
/** An answer that is neither Yes nor No (Not known / Not tested / Possible / Intolerance). */
export const isUncertain = (a?: SafetyAnswer) => a === 'unknown' || a === 'not_tested' || a === 'possible';

export function answerValid(item: SafetyItem, a?: Pick<ProfileAnswer, 'answer' | 'detail'>): boolean {
  if (!a || !item.options.includes(a.answer)) return false;
  if (item.needsDetail && a.answer === 'yes' && !(a.detail || '').trim()) return false;
  return true;
}

/** The applicable items not yet answered on the saved profile. */
export function unansweredItems(profile: PrescribingSafetyProfile | null | undefined, f: PatientFacts): SafetyItem[] {
  return applicableItems(f).filter(i => !answerValid(i, profile?.answers?.[i.id]));
}

export const profileComplete = (profile: PrescribingSafetyProfile | null | undefined, f: PatientFacts) => unansweredItems(profile, f).length === 0;

// ── Pre-fill from the patient record ───────────────────────────────────────

export interface Prefill { answer: SafetyAnswer; source: string; detail?: string }

type RecordFields = Pick<Patient, 'allergies' | 'chronicConditions' | 'comorbidities' | 'genotype'>;

/**
 * Items the patient record already mentions, as "Yes — from the patient
 * record (confirm)". Never counted as answered until the prescriber saves.
 */
export function prefillFromRecord(p: Partial<RecordFields> | null | undefined, f: PatientFacts = {}): Partial<Record<SafetyItemId, Prefill>> {
  const out: Partial<Record<SafetyItemId, Prefill>> = {};
  if (!p) return out;
  const allergies = (p.allergies ?? []).map(String).filter(x => x.trim() && !/^(nil|none|nkda|no known|nka)\b/i.test(x.trim()));
  const conditions = [...(p.chronicConditions ?? []).map(String), ...(p.comorbidities ?? []).map(c => String(c?.condition ?? ''))].filter(x => x.trim());
  const asked = new Set(applicableItems(f).map(i => i.id));
  const matchedAllergy = new Set<string>();
  for (const item of SAFETY_ITEMS) {
    if (!item.recordMatch || !asked.has(item.id)) continue;
    const pool = item.group === 'allergy' ? allergies : conditions;
    const hit = pool.find(x => item.recordMatch!.test(x));
    if (hit) {
      out[item.id] = { answer: 'yes', source: item.group === 'allergy' ? `Allergy list: ${hit}` : `Record: ${hit}` };
      if (item.group === 'allergy') matchedAllergy.add(hit);
    }
  }
  // Sickle cell from the genotype.
  if (asked.has('sickle_cell') && !out.sickle_cell && p.genotype && /^(SS|SC)$/i.test(String(p.genotype))) {
    out.sickle_cell = { answer: 'yes', source: `Genotype ${p.genotype}` };
  }
  // An allergy on the list that none of the named items covers: "Other".
  const rest = allergies.filter(x => !matchedAllergy.has(x));
  if (rest.length) out.allergy_other = { answer: 'yes', source: `Allergy list: ${rest.join(', ')}`, detail: rest.join(', ') };
  return out;
}

// ── Recording answers ──────────────────────────────────────────────────────

export interface AnswerInput { answer: SafetyAnswer; detail?: string; fromRecord?: boolean }

/** A new profile with the answers given (only changed ones are re-stamped; every change goes to the history). */
export function recordAnswers(
  prev: PrescribingSafetyProfile | null | undefined,
  answers: Partial<Record<SafetyItemId, AnswerInput>>,
  by: Actor,
  now: Date,
  opts: { confirm?: boolean } = {},
): PrescribingSafetyProfile {
  const at = now.toISOString();
  const next: PrescribingSafetyProfile = {
    version: 1,
    answers: { ...(prev?.answers ?? {}) },
    updatedAt: prev?.updatedAt ?? at,
    updatedBy: prev?.updatedBy ?? by.id,
    ...(prev?.updatedByName ? { updatedByName: prev.updatedByName } : {}),
    ...(prev?.lastConfirmedAt ? { lastConfirmedAt: prev.lastConfirmedAt, lastConfirmedBy: prev.lastConfirmedBy, lastConfirmedByName: prev.lastConfirmedByName } : {}),
    history: [...(prev?.history ?? [])],
  };
  let changed = false;
  for (const [id, a] of Object.entries(answers) as Array<[SafetyItemId, AnswerInput | undefined]>) {
    const item = ITEM_BY_ID[id];
    if (!item || !a || item.auto) continue;
    if (!item.options.includes(a.answer)) throw new Error(`${item.label}: "${a.answer}" is not an answer to this question.`);
    const detail = (a.detail || '').trim() || undefined;
    const old = next.answers[id];
    if (old && old.answer === a.answer && (old.detail || undefined) === detail) continue;
    next.answers[id] = { answer: a.answer, ...(detail ? { detail } : {}), at, by: by.id, ...(by.name ? { byName: by.name } : {}), ...(a.fromRecord ? { fromRecord: true } : {}) };
    next.history.push({ itemId: id, answer: a.answer, ...(detail ? { detail } : {}), ...(old ? { previous: old.answer } : {}), at, by: by.id, ...(by.name ? { byName: by.name } : {}) });
    changed = true;
  }
  if (changed) { next.updatedAt = at; next.updatedBy = by.id; if (by.name) next.updatedByName = by.name; else delete next.updatedByName; }
  if (opts.confirm) return confirmProfile(next, by, now);
  return next;
}

/** "I have confirmed these answers with the patient / record today." */
export function confirmProfile(p: PrescribingSafetyProfile, by: Actor, now: Date): PrescribingSafetyProfile {
  return { ...p, lastConfirmedAt: now.toISOString(), lastConfirmedBy: by.id, ...(by.name ? { lastConfirmedByName: by.name } : { lastConfirmedByName: undefined }) };
}

/** The positive items, for the red "Prescribing alerts" strip (auto items included). */
export function profileAlerts(profile: PrescribingSafetyProfile | null | undefined, f: PatientFacts): Array<{ id: SafetyItemId; text: string; uncertain?: boolean }> {
  const out: Array<{ id: SafetyItemId; text: string; uncertain?: boolean }> = [];
  for (const item of SAFETY_ITEMS) {
    if (item.auto) { if (item.auto(f)) out.push({ id: item.id, text: item.alert }); continue; }
    if (item.appliesTo && !item.appliesTo(f)) continue;
    const a = profile?.answers?.[item.id];
    if (!a) continue;
    if (a.answer === 'yes') out.push({ id: item.id, text: item.id === 'allergy_other' && a.detail ? `Allergy: ${a.detail}` : item.alert });
    else if (item.id === 'allergy_opioid' && a.answer === 'intolerance') out.push({ id: item.id, text: 'Opioid intolerance', uncertain: true });
    else if (item.id === 'g6pd' && a.answer === 'not_tested') out.push({ id: item.id, text: 'G6PD not tested', uncertain: true });
    else if (item.id === 'pregnancy' && a.answer === 'possible') out.push({ id: item.id, text: 'Possibly pregnant', uncertain: true });
  }
  return out;
}

/** The alerts as one line, for printed prescriptions and plans ("" when none; "not done" when the check is missing). */
export function prescribingAlertsText(patient: Pick<Patient, 'gender' | 'dateOfBirth' | 'prescribingSafety'> | null | undefined, now = new Date()): string {
  if (!patient) return '';
  const f = patientFacts(patient, now);
  const alerts = profileAlerts(patient.prescribingSafety, f).map(a => a.text);
  if (!profileComplete(patient.prescribingSafety, f)) alerts.push('safety check not complete');
  return alerts.join(' · ');
}
