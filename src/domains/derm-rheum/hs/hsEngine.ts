/**
 * Hidradenitis suppurativa engine: the owner's HS care-planning protocol v1.0
 * as deterministic rules. Pure (no AI, no database), so every number and every
 * exclusion is tested.
 *
 *   hsScores      per-area and total counts, AN count, IHS4 and its band,
 *                 Hurley (worst area), the plan category (Section 2.5)
 *   hsRedFlags    the emergency and urgent screen (Section 6), checked first
 *   hsPlan        the stage-based plan (Section 5): core bundle, the ladder
 *                 step, procedures, adjuncts, screening, referrals, every
 *                 medicine checked against the patient (excluded options
 *                 listed with the reason) and against what is available
 *                 (resource gaps), missing data, and the review interval
 *   hsReview      a follow-up visit against baseline (Sections 8 and 10.3):
 *                 HiSCR50/75/90, IHS4-55, changes, targets, one response
 *                 category by priority, and what to do next
 *
 * The plan is a draft for the clinician: nothing here is applied until the
 * clinician accepts the lines (the clerking plan's approve step).
 */
import { HS_DRUGS, HS_REGIONS, type HsDrugId, type HsRegionId } from './hsProtocol';
import type { PlanMedication } from '../../clinical/clerkingPlan/types';

// ── Inputs ─────────────────────────────────────────────────────────────────

export type Hurley = 1 | 2 | 3;

export interface HsRegionInput {
  region: HsRegionId;
  nodules: number | null;
  abscesses: number | null;
  drainingTunnels: number | null;
  hurley: Hurley | null;
}

/** Courses already tried that did not work (adequate length, taken well). */
export type HsFailedCourse = 'topical' | 'tetracycline' | 'clinda_rif' | 'biologic';

/** Findings that change the plan or raise a flag. */
export type HsFinding =
  | 'cellulitis' | 'hypergranulation' | 'fluctuant_abscess' | 'nonhealing_ulcer' | 'rapid_growth'
  | 'nsti_signs' | 'perineal_spreading' | 'fistula' | 'lymphoedema' | 'oedema_proteinuria'
  | 'bowel_symptoms' | 'joint_symptoms' | 'neuropathic_pain' | 'pcos_features' | 'premenstrual_flares';

export type HsDrugReaction = 'anaphylaxis' | 'sjs_ten' | 'jaundice_rifampicin' | 'bloody_diarrhoea_clindamycin';

/** What the patient is on now (for interactions and teratogens). */
export type HsCurrentDrug = 'tetracycline' | 'spironolactone' | 'acitretin' | 'rifampicin' | 'clindamycin' | 'biologic' | 'art' | 'hormonal_contraception' | 'warfarin';

export type Tri = 'yes' | 'no' | null;

export interface HsInput {
  regions: HsRegionInput[];
  /** A Hurley stage recorded without per-area counts (older clerkings). */
  overallHurley?: Hurley | null;
  painNrs: number | null;
  dlqi: number | null;
  phq2: number | null;
  phq9: number | null;
  /** PHQ-9 item 9 (thoughts of self-harm) above 0, or disclosed. */
  suicidalThoughts: Tri;
  flares3m: number | null;
  /** Recurrent for 6 months or more (chronicity). */
  chronic: Tri;
  acuteFlareNow: boolean;
  failed: HsFailedCourse[];
  findings: HsFinding[];
  drugReactions: HsDrugReaction[];
  currentDrugs: HsCurrentDrug[];
  tb: 'none' | 'past_treated' | 'latent' | 'active' | 'unknown' | null;
  g6pd: 'normal' | 'deficient' | null;
  hepB: 'negative' | 'positive' | null;
  ibd: boolean;
  planningPregnancy: boolean;
  /** Ticked "not available / not affordable" choices (HS_UNAVAILABLE_OPTIONS). */
  unavailable: string[];
  patient: {
    ageYears: number | null;
    sex: 'male' | 'female' | null;
    weightKg: number | null;
    heightCm: number | null;
    pregnant: 'yes' | 'possible' | 'no' | 'unknown';
    breastfeeding: boolean;
    smoker: boolean;
    diabetes: boolean;
    hivPositive: boolean;
    penicillinAllergy: boolean;
    nsaidAllergy: boolean;
    ckd: boolean;
    liverDisease: boolean;
    sickleCell: boolean;
    egfr: number | null;
    hb: number | null;
    vitals: { temperature: number | null; pulse: number | null; sbp: number | null; rr: number | null; confused: boolean } | null;
  };
}

// ── Scores (Section 2) ─────────────────────────────────────────────────────

export type IhsBand = 'mild' | 'moderate' | 'severe';
export type PlanCategory = 'mild' | 'moderate' | 'severe';

export interface HsRegionScore extends HsRegionInput { ihs4: number | null; label: string }
export interface HsScores {
  regions: HsRegionScore[];
  nodules: number | null;
  abscesses: number | null;
  drainingTunnels: number | null;
  an: number | null;
  ihs4: number | null;
  ihs4Band: IhsBand | null;
  hurley: Hurley | null;
  category: PlanCategory | null;
  /** Why the category is what it is. */
  categoryBecause: string[];
  /** HiSCR is valid only with a baseline AN count of 3 or more. */
  hiscrEligible: boolean;
  dlqiBand: string | null;
  /** Counts were recorded for every area examined. */
  countsComplete: boolean;
}

export const ihs4Of = (nodules: number, abscesses: number, tunnels: number) => nodules + abscesses * 2 + tunnels * 4;
export const ihs4Band = (v: number): IhsBand => (v <= 3 ? 'mild' : v <= 10 ? 'moderate' : 'severe');
export const HURLEY_ROMAN = ['', 'I', 'II', 'III'] as const;
export function dlqiBand(v: number): string {
  if (v <= 1) return 'no effect'; if (v <= 5) return 'small effect'; if (v <= 10) return 'moderate effect'; if (v <= 20) return 'very large effect'; return 'extremely large effect';
}
/** The sum of the recorded values, or null when none is recorded. */
const sumOrNull = (xs: Array<number | null>) => (xs.some(x => x != null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);

export function hsScores(input: Pick<HsInput, 'regions' | 'overallHurley' | 'failed' | 'dlqi'>): HsScores {
  const regions: HsRegionScore[] = input.regions.map(r => {
    const label = HS_REGIONS.find(x => x.id === r.region)?.label ?? r.region;
    const full = r.nodules != null && r.abscesses != null && r.drainingTunnels != null;
    return { ...r, label, ihs4: full ? ihs4Of(r.nodules!, r.abscesses!, r.drainingTunnels!) : null };
  });
  const nodules = sumOrNull(regions.map(r => r.nodules));
  const abscesses = sumOrNull(regions.map(r => r.abscesses));
  const drainingTunnels = sumOrNull(regions.map(r => r.drainingTunnels));
  const countsComplete = regions.length > 0 && regions.every(r => r.ihs4 != null);
  const an = nodules != null && abscesses != null ? nodules + abscesses : null;
  const ihs4 = countsComplete ? regions.reduce((a, r) => a + (r.ihs4 ?? 0), 0) : null;
  const regionHurley = regions.map(r => r.hurley).filter((h): h is Hurley => h != null);
  const hurley = (regionHurley.length ? Math.max(...regionHurley) : input.overallHurley ?? null) as Hurley | null;

  // Section 2.5: the higher of the Hurley and IHS4 categories, plus refractory disease.
  const because: string[] = [];
  let cat: PlanCategory | null = null;
  const up = (c: PlanCategory, why: string) => {
    const rank = { mild: 1, moderate: 2, severe: 3 };
    if (!cat || rank[c] > rank[cat]) cat = c;
    because.push(why);
  };
  if (hurley === 3) up('severe', 'Hurley III');
  else if (hurley === 2) up('moderate', 'Hurley II');
  if (ihs4 != null) {
    if (ihs4 >= 11) up('severe', `IHS4 ${ihs4} (11 or more)`);
    else if (ihs4 >= 4) up('moderate', `IHS4 ${ihs4} (4–10)`);
  }
  if (!cat && hurley === 1 && (ihs4 == null || ihs4 <= 3)) { cat = 'mild'; because.push(ihs4 == null ? 'Hurley I (IHS4 not worked out)' : `Hurley I and IHS4 ${ihs4}`); }
  if (!cat && hurley == null && ihs4 != null && ihs4 <= 3) { cat = 'mild'; because.push(`IHS4 ${ihs4} (Hurley not recorded)`); }
  const systemicFailures = input.failed.filter(f => f === 'tetracycline' || f === 'clinda_rif' || f === 'biologic').length;
  if ((cat as PlanCategory | null) === 'moderate' && systemicFailures >= 2) up('severe', 'moderate disease that failed 2 adequate systemic courses');
  // "Despite treatment": after an adequate HS systemic course that did not work (not, e.g., amoxicillin for a boil).
  if (input.dlqi != null && input.dlqi >= 11 && systemicFailures >= 1) up('severe', `DLQI ${input.dlqi} despite an adequate systemic course`);

  return {
    regions, nodules, abscesses, drainingTunnels, an, ihs4, ihs4Band: ihs4 == null ? null : ihs4Band(ihs4), hurley, category: cat as PlanCategory | null,
    categoryBecause: because, hiscrEligible: an != null && an >= 3, dlqiBand: input.dlqi == null ? null : dlqiBand(input.dlqi), countsComplete,
  };
}

// ── Red flags (Section 6) ──────────────────────────────────────────────────

export interface HsRedFlag { id: string; level: 'emergency' | 'urgent'; flag: string; action: string }

export function hsRedFlags(i: HsInput): HsRedFlag[] {
  const out: HsRedFlag[] = [];
  const f = new Set(i.findings);
  const v = i.patient.vitals;
  const add = (id: string, level: HsRedFlag['level'], flag: string, action: string) => out.push({ id, level, flag, action });
  // 6.1 Emergency
  if (v) {
    const t = v.temperature;
    const abnormalTemp = t != null && (t >= 38.3 || t < 36);
    const other = (v.pulse != null && v.pulse > 100) || (v.rr != null && v.rr > 22) || (v.sbp != null && v.sbp <= 100) || v.confused;
    if (abnormalTemp && other) add('sepsis', 'emergency', `Sepsis features (temperature ${t} °C with abnormal pulse, breathing, BP or confusion)`, 'Same-day admission: sepsis pathway (cultures, IV antibiotics within 1 h, fluids, source control)');
  }
  if (f.has('nsti_signs')) add('nsti', 'emergency', 'Signs of necrotising soft-tissue infection (pain out of proportion, necrosis, crepitus, bullae, numb skin, rapid spread)', 'Surgical emergency: same-day exploration and debridement');
  if (f.has('perineal_spreading')) add('fournier', 'emergency', 'Perineal / genital spreading swelling with systemic illness (possible Fournier\'s gangrene)', 'Surgical emergency: same-day admission and exploration');
  if (i.suicidalThoughts === 'yes') add('suicidal', 'emergency', 'Thoughts of self-harm (PHQ-9 item 9 above 0, or disclosed)', 'Same-day mental health safety assessment');
  if (i.patient.hb != null && i.patient.hb < 7) add('anaemia', 'emergency', `Severe anaemia (Hb ${i.patient.hb} g/dL)`, 'Same-day assessment; transfusion per guideline');
  const rx: Record<HsDrugReaction, string> = { anaphylaxis: 'Anaphylaxis', sjs_ten: 'Stevens–Johnson / TEN', jaundice_rifampicin: 'Jaundice on rifampicin', bloody_diarrhoea_clindamycin: 'Severe or bloody diarrhoea on clindamycin' };
  for (const r of i.drugReactions) add(`rx_${r}`, 'emergency', `Severe drug reaction: ${rx[r]}`, 'Stop the drug now; same-day assessment');
  // 6.2 Urgent
  if (f.has('nonhealing_ulcer') || f.has('rapid_growth')) add('scc', 'urgent', 'Possible squamous cell carcinoma (non-healing ulcer over 3 months, or rapidly growing / exophytic / bleeding lesion)', 'Biopsy within 2 weeks (especially long-standing gluteal / perianal disease in men)');
  if (f.has('fistula') || (f.has('bowel_symptoms') && i.regions.some(r => r.region === 'pan'))) add('fistula_crohns', 'urgent', 'Fistula to urethra / rectum / bladder, or perianal disease with bowel symptoms (possible Crohn\'s)', 'Colorectal / gastroenterology review within 2 weeks');
  if (f.has('oedema_proteinuria')) add('amyloid', 'urgent', 'Proteinuria, oedema or rising creatinine (possible amyloidosis)', 'Urine protein, creatinine; renal review within 2 weeks');
  if (f.has('lymphoedema')) add('lymphoedema', 'urgent', 'Genital or limb lymphoedema', 'Specialist review within 2 weeks');
  const pregnantNow = i.patient.pregnant === 'yes';
  const teratogens = i.currentDrugs.filter(d => d === 'tetracycline' || d === 'spironolactone' || d === 'acitretin');
  if (pregnantNow && teratogens.length) add('teratogen', 'urgent', `Pregnant while taking ${teratogens.join(', ')}`, 'Stop the drug and counsel; obstetric review');
  if (i.tb === 'active') add('tb', 'urgent', 'Active TB (positive TB screen)', 'TB programme referral; no rifampicin-based HS course or biologic until treated');
  if (i.phq9 != null && i.phq9 >= 10 && i.phq9 <= 19 && i.suicidalThoughts !== 'yes') add('depression', 'urgent', `Moderate depression (PHQ-9 ${i.phq9})`, 'Mental health review within 2 weeks');
  return out;
}

// ── Plan (Section 5) ───────────────────────────────────────────────────────

export type HsLineKind = 'problem' | 'medication' | 'procedure' | 'counselling' | 'investigation' | 'monitoring' | 'referral' | 'follow_up';

export interface HsMedLine {
  kind: 'medication';
  id: string;
  drug: HsDrugId;
  med: PlanMedication;
  /** 'option': an alternative the clinician may choose; written as an option, never an active medicine. */
  role: 'first' | 'second' | 'third' | 'bridge' | 'adjunct' | 'core' | 'flare' | 'option';
  why: string;
  /** Not for this patient (reason): shown, never active. */
  withheld?: string;
  preStart: string[];
  monitoring: string[];
}
export interface HsTextLine {
  kind: Exclude<HsLineKind, 'medication'>;
  id: string;
  text: string;
  why?: string;
  urgency?: 'urgent' | 'soon' | 'routine';
  withheld?: string;
  /** Investigation: the results table id. */
  testId?: string;
  /** Follow-up: days from now. */
  days?: number;
  /** Patient-copy key (en.plan.ts conditions.hidradenitis.plan). */
  patientKey?: string;
}
export type HsLine = HsMedLine | HsTextLine;

export interface HsResourceGap { ideal: string; reason: string; alternative: string }

export interface HsPlan {
  scores: HsScores;
  redFlags: HsRedFlag[];
  urgency: 'emergency' | 'urgent' | 'routine';
  diagnosis: { criteriaMet: boolean | null; missing: string[]; differentials: string[] };
  lines: HsLine[];
  gaps: HsResourceGap[];
  missing: string[];
  /** True when something the plan depends on is not documented. */
  provisional: boolean;
  nextStepIfNoResponse: string;
  reviewWeeks: string;
  reviewDays: number;
}

const DIFFERENTIALS = ['Furunculosis / carbuncle', 'Cutaneous tuberculosis (scrofuloderma)', 'Actinomycosis', 'Lymphogranuloma venereum', 'Granuloma inguinale (donovanosis)', 'Cutaneous Crohn\'s disease', 'Pilonidal disease (natal cleft only)', 'Infected epidermoid cysts', 'Bartholin gland abscess', 'Anal fistula of non-HS cause', 'Squamous cell carcinoma'];
const TYPICAL: HsRegionId[] = ['axl', 'axr', 'iml', 'imr', 'grl', 'grr', 'gen', 'pan', 'glu', 'pub'];

const has = (xs: string[], needle: string) => xs.some(x => x.toLowerCase().startsWith(needle.toLowerCase()));

/** Why a medicine must not be used for this patient, or null. */
export function hsExclusion(drug: HsDrugId, i: HsInput): string | null {
  const p = i.patient;
  const pregnant = p.pregnant === 'yes' || p.pregnant === 'possible';
  const female = p.sex === 'female';
  const tetra = drug === 'doxycycline' || drug === 'lymecycline' || drug === 'minocycline';
  if (tetra) {
    if (pregnant) return 'Pregnancy (possible or confirmed): tetracyclines are contraindicated';
    if (p.breastfeeding) return 'Breastfeeding: tetracyclines are contraindicated';
    if (p.ageYears != null && p.ageYears < 12) return 'Under 12 years: tetracyclines are not used in this app (defer to a paediatric specialist)';
  }
  if (drug === 'clinda_rif' || drug === 'rif_moxi_metro') {
    if (i.tb === 'active') return 'Active TB: never give rifampicin outside a TB regimen';
    if (i.tb === 'unknown' || i.tb == null) return 'TB status not known: exclude active TB first (symptom screen ± chest X-ray ± GeneXpert)';
    if (pregnant) return 'Pregnancy: avoid rifampicin unless essential (specialist decision)';
    if (i.drugReactions.includes('jaundice_rifampicin')) return 'Jaundice on rifampicin before';
    if (i.drugReactions.includes('bloody_diarrhoea_clindamycin')) return 'Severe / bloody diarrhoea on clindamycin before';
  }
  if (drug === 'clinda_cellulitis' && i.drugReactions.includes('bloody_diarrhoea_clindamycin')) return 'Severe / bloody diarrhoea on clindamycin before';
  if (drug === 'spironolactone') {
    if (!female) return 'Women only';
    if (pregnant) return 'Pregnancy: contraindicated';
    if (i.planningPregnancy) return 'Planning a pregnancy: contraindicated';
    if (p.breastfeeding) return 'Breastfeeding: avoid';
  }
  if (drug === 'coc') {
    if (!female) return 'Women only';
    if (pregnant) return 'Pregnancy';
    if (p.smoker && p.ageYears != null && p.ageYears > 35) return 'Smoker over 35';
  }
  if (drug === 'acitretin') {
    if (pregnant || i.planningPregnancy) return 'Pregnancy or planning one: teratogenic (avoid pregnancy for 3 years after stopping)';
    if (p.breastfeeding) return 'Breastfeeding';
    if (female && (p.ageYears == null || p.ageYears < 50)) return 'A woman who may be able to conceive: teratogenic for 3 years after stopping (only if she cannot conceive, specialist to confirm)';
  }
  if (drug === 'dapsone') {
    if (i.g6pd === 'deficient') return 'G6PD deficient: dapsone causes haemolysis';
    if (i.g6pd == null) return 'G6PD not known: check G6PD before dapsone';
  }
  if (drug === 'metformin' && p.egfr != null && p.egfr < 30) return `eGFR ${p.egfr}: avoid metformin under 30`;
  if (drug === 'ibuprofen') {
    if (pregnant) return 'Pregnancy: avoid NSAIDs after 20 weeks; use paracetamol';
    if (p.ckd || (p.egfr != null && p.egfr < 60)) return 'Renal impairment';
    if (p.nsaidAllergy) return 'NSAID allergy';
  }
  if (drug === 'amox_clav' && p.penicillinAllergy) return 'Penicillin allergy: use clindamycin instead';
  const biologic = drug === 'adalimumab' || drug === 'secukinumab' || drug === 'bimekizumab' || drug === 'infliximab';
  if (biologic) {
    if (i.tb === 'active') return 'Active TB: treat TB first';
    if (i.tb === 'unknown' || i.tb == null) return 'TB status not known: TB screen first (symptoms, chest X-ray, IGRA or Mantoux)';
    if (pregnant && drug !== 'adalimumab') return 'Pregnancy: avoid unless a specialist decides (adalimumab has the most pregnancy data)';
    if (p.ageYears != null && p.ageYears < 12) return 'Under 12 years: specialist only';
  }
  return null;
}

/** Ticked as not available / not affordable: the matching option. */
function unavailableFor(drugOrService: HsDrugId | 'deroofing' | 'theatre' | 'laser' | 'dietitian' | 'psych', i: HsInput): string | null {
  const u = i.unavailable;
  const map: Partial<Record<string, string>> = {
    adalimumab: 'Biologics', secukinumab: 'Biologics', bimekizumab: 'Biologics', infliximab: 'Biologics',
    clinda_rif: 'Rifampicin', rif_moxi_metro: 'Rifampicin', lymecycline: 'Lymecycline', minocycline: 'Lymecycline',
    triamcinolone_il: 'Intralesional triamcinolone', silver_nitrate: 'Silver nitrate', dapsone: 'Dapsone', acitretin: 'Acitretin', ertapenem: 'Moxifloxacin',
    spironolactone: 'Spironolactone', deroofing: 'Deroofing', theatre: 'Theatre', laser: 'Laser', dietitian: 'Dietitian', psych: 'Psychological',
  };
  const key = map[drugOrService];
  if (!key) return null;
  if (drugOrService === 'rif_moxi_metro' && has(u, 'Moxifloxacin')) return 'Not available / not affordable here';
  return has(u, key) ? 'Not available / not affordable here' : null;
}

const bmiOf = (w: number | null, h: number | null) => (w && h ? Math.round((w / ((h / 100) ** 2)) * 10) / 10 : null);

export function hsPlan(i: HsInput): HsPlan {
  const scores = hsScores(i);
  const redFlags = hsRedFlags(i);
  const lines: HsLine[] = [];
  const gaps: HsResourceGap[] = [];
  const missing: string[] = [];
  const p = i.patient;
  const female = p.sex === 'female';
  const childbearing = female && (p.ageYears == null || (p.ageYears >= 12 && p.ageYears < 50));
  const pregnant = p.pregnant === 'yes' || p.pregnant === 'possible';
  const fset = new Set(i.findings);
  const bmi = bmiOf(p.weightKg, p.heightCm);
  const failed = new Set(i.failed);

  const text = (kind: HsTextLine['kind'], id: string, t: string, o: Partial<HsTextLine> = {}) => { lines.push({ kind, id, text: t, ...o }); };
  /** Adds a medicine; returns true if it is active (not withheld). */
  const med = (drug: HsDrugId, role: HsMedLine['role'], why: string, o: { idSuffix?: string; gapAlternative?: string; medOverride?: Partial<PlanMedication> } = {}): boolean => {
    const d = HS_DRUGS[drug];
    const excl = hsExclusion(drug, i);
    const off = unavailableFor(drug, i);
    if (off && !excl) gaps.push({ ideal: d.med.drug, reason: off, alternative: o.gapAlternative ?? 'See the next option on the ladder' });
    const tags = d.tags?.length ? ` [${d.tags.map(t => (t === 'off_label' ? 'off-label' : 'specialist')).join(', ')}]` : '';
    lines.push({
      kind: 'medication', id: `${drug}${o.idSuffix ?? ''}`, drug, role, why: `${why}${tags}`,
      med: { ...d.med, ...o.medOverride, cautions: [...d.med.cautions] },
      withheld: excl ?? off ?? undefined, preStart: d.preStart ?? [], monitoring: d.monitoring ?? [],
    });
    return !excl && !off;
  };
  const perKg = (drug: HsDrugId, mgPerKg: number, mgPerKgHigh?: number): Partial<PlanMedication> | undefined => {
    if (!p.weightKg) return undefined;
    const lo = Math.round(mgPerKg * p.weightKg), hi = mgPerKgHigh ? Math.round(mgPerKgHigh * p.weightKg) : null;
    return { weightBasis: `${HS_DRUGS[drug].med.dose} × ${p.weightKg} kg = ${hi ? `${lo}–${hi}` : lo} mg` };
  };

  // ── Missing data that changes the plan (Section 4.1) ──
  if (!i.regions.length && scores.hurley == null) missing.push('Areas affected with lesion counts and Hurley stage (staging needs the examination counts, never a photo alone)');
  else if (!scores.countsComplete) missing.push('Nodule, abscess and draining-tunnel counts for every area examined (IHS4 cannot be worked out)');
  if (scores.hurley == null && i.regions.length) missing.push('Hurley stage for each area');
  if (childbearing && p.pregnant === 'unknown') missing.push('Pregnancy status (before tetracyclines, spironolactone, rifampicin or acitretin)');
  if (i.painNrs == null) missing.push('Pain score (0–10)');
  if (i.dlqi == null) missing.push('DLQI (0–30)');
  if (i.phq2 == null) missing.push('PHQ-2 (asked at every visit)');

  // ── Diagnosis (Section 4.3) ──
  const typical = i.regions.some(r => TYPICAL.includes(r.region));
  const lesions = scores.hurley != null || (scores.an ?? 0) + (scores.drainingTunnels ?? 0) > 0;
  const chronicKnown = i.chronic != null || i.flares3m != null;
  const chronic = i.chronic === 'yes' || (i.flares3m != null && i.flares3m >= 2);
  const criteriaMet: boolean | null = lesions && typical && chronic ? true : lesions && i.regions.length > 0 && chronicKnown ? false : null;
  const dxMissing: string[] = [];
  if (!lesions) dxMissing.push('typical lesions (nodules, abscesses, tunnels, scarring)');
  if (!typical) dxMissing.push('typical sites (armpits, groin, under the breasts, perineum / perianal, buttocks)');
  if (!chronic) dxMissing.push('recurrence (2 or more episodes in 6 months)');
  const atypical = criteriaMet === false || (i.regions.length === 1 && !typical);

  // ── Problem line ──
  const s = scores;
  const parts = [
    s.hurley ? `Hurley ${HURLEY_ROMAN[s.hurley]}` : 'Hurley not recorded',
    s.ihs4 != null ? `IHS4 ${s.ihs4} (${s.ihs4Band})` : null,
    s.an != null ? `AN count ${s.an}` : null,
    s.drainingTunnels != null ? `${s.drainingTunnels} draining tunnel${s.drainingTunnels === 1 ? '' : 's'}` : null,
    s.category ? `plan category: ${s.category.toUpperCase()}${i.acuteFlareNow ? ' + acute flare' : ''}` : null,
  ].filter(Boolean).join('; ');
  const sites = s.regions.map(r => r.label).join(', ');
  text('problem', 'hs', `Hidradenitis suppurativa${sites ? ` (${sites})` : ''}: ${parts}`, { why: s.categoryBecause.join('; ') || undefined, urgency: redFlags.some(f => f.level === 'emergency') ? 'urgent' : undefined });

  // ── Red flags first (Section 6) ──
  for (const f of redFlags) text('referral', `flag_${f.id}`, `${f.level === 'emergency' ? 'EMERGENCY' : 'URGENT'}: ${f.flag}. ${f.action}`, { urgency: 'urgent', why: 'HS protocol red flag: before routine HS management' });

  if (atypical) {
    text('investigation', 'dx_biopsy', 'Biopsy for histology, AFB stain and GeneXpert on tissue', { why: `Atypical picture${dxMissing.length ? `: not yet shown ${dxMissing.join('; ')}` : ''}. Exclude ${DIFFERENTIALS.slice(0, 6).join(', ')} and others`, testId: 'biopsy', urgency: 'soon' });
  }

  // ── Core bundle (5.0) ──
  med('wash', 'core', 'Core bundle: daily antiseptic wash');
  text('counselling', 'educ', 'HS is chronic and inflammatory, not an infection, not caused by poor hygiene and not contagious; early treatment prevents tunnels and scarring', { patientKey: 'about' });
  text('counselling', 'skin', 'Avoid shaving over active lesions (clip instead); loose cotton clothing; avoid friction and tight waistbands', { patientKey: 'skin' });
  if (p.smoker) text('counselling', 'smoking', 'Smoking cessation: brief advice, plus referral or pharmacotherapy if available (smoking worsens severity and response)', { patientKey: 'smoking' });
  if (bmi != null && bmi >= 25) {
    const dietOff = unavailableFor('dietitian', i);
    text('counselling', 'weight', `BMI ${bmi}: aim for 5–10% weight loss${dietOff ? '' : '; refer to a dietitian / weight programme'}; avoid a high glycaemic load diet`, { patientKey: 'weight' });
  } else if (bmi == null) missing.push('Weight and height (BMI decides weight support and metformin)');
  text('counselling', 'diet', 'Some patients improve avoiding dairy and brewer\'s yeast (low-quality evidence; patient preference)');
  // Pain plan
  // Pain: the plan's own analgesia lines (paracetamol, and an NSAID unless contraindicated) are the medicines;
  // the protocol's pain plan is written here so there is never a second active paracetamol line.
  const pc = HS_DRUGS.paracetamol.med, nsaid = HS_DRUGS.ibuprofen.med;
  text('counselling', 'pain', `Pain plan: ${pc.drug.toLowerCase()} ${pc.dose} ${pc.frequency} (${pc.cautions.join('; ')}) ± an NSAID such as ${nsaid.drug.toLowerCase()} ${nsaid.dose} ${nsaid.frequency} (${nsaid.cautions.join('; ')}). Warm compress for acute nodules; avoid long-term opioids`, { patientKey: 'pain' });
  if (fset.has('neuropathic_pain')) text('counselling', 'neuropathic', 'Neuropathic features: consider amitriptyline 10–25 mg at night, or gabapentin (specialist titration)');
  text('monitoring', 'photos', 'Baseline photos of each affected area (same position, distance and lighting) for comparison');
  text('monitoring', 'phq', i.phq2 != null && i.phq2 >= 3 ? `PHQ-2 ${i.phq2}: complete a PHQ-9 today` : 'PHQ-2 at every visit (PHQ-9 if 3 or more)');

  // Wound care for draining lesions
  if ((s.drainingTunnels ?? 0) > 0 || fset.has('hypergranulation')) {
    text('procedure', 'dressings', 'Draining lesions: non-adherent absorbent dressing (foam or alginate; else clean non-adherent gauze with a paraffin gauze contact layer), changed at strike-through; barrier cream to the surrounding skin; tubular bandage or breathable tape, no adhesive on inflamed skin', { patientKey: 'dressings' });
  }
  if (fset.has('hypergranulation')) {
    med('silver_nitrate', 'core', 'Hypergranulation tissue', { gapAlternative: 'Shave / curettage under local anaesthesia, or clobetasol 0.05% once daily up to 1–2 weeks' });
    if (unavailableFor('silver_nitrate', i)) med('clobetasol_granulation', 'core', 'Hypergranulation tissue (silver nitrate not available)');
  }

  // ── Acute flare overlay (5.4) ──
  const singleFluctuant = fset.has('fluctuant_abscess');
  if (i.acuteFlareNow) {
    if (med('triamcinolone_il', 'flare', 'Acute flare: first choice for 1–3 inflamed nodules (relief within 24–72 h)')) { /* active */ }
    if (singleFluctuant) text('procedure', 'iandd', 'Single very painful fluctuant abscess: incision and drainage FOR RELIEF ONLY (packing not routinely needed). Recurrence is expected: plan deroofing at this site', { why: 'HS protocol rule 7: I&D is never definitive treatment', patientKey: 'iandd' });
    if (fset.has('cellulitis')) {
      text('investigation', 'swab', 'Swab for MCS before antibiotics', { testId: 'culture', urgency: 'soon' });
      if (!med('amox_clav', 'flare', 'Flare with surrounding cellulitis (or per the local antibiogram; adjust to culture)')) med('clinda_cellulitis', 'flare', 'Flare with surrounding cellulitis, penicillin allergy (adjust to culture)');
    } else if ((s.an ?? 0) > 3 && !failed.has('tetracycline')) {
      text('counselling', 'flare_bridge', 'Widespread inflammatory flare without infection: a short course of doxycycline (if not recently failed) or a short prednisolone taper as a bridge');
    }
  }

  // ── Category ladder ──
  let next = '';
  let reviewWeeks = '12 weeks';
  let reviewDays = 84;
  const startSystemic = () => { reviewWeeks = '4–6 weeks'; reviewDays = 42; };
  const cat = s.category;
  if (cat === 'mild') {
    med('clinda_topical', 'first', 'Mild HS: first line for 12 weeks, with the benzoyl peroxide wash');
    if (!i.acuteFlareNow) med('triamcinolone_il', 'first', 'Painful inflamed nodules: rapid relief');
    med('resorcinol', 'option', 'Alternative topical where available');
    text('procedure', 'deroof_recurrent', 'Nodule recurring at the same site 2–3 times: deroofing of that lesion', { why: 'Mild HS, recurrent single site', withheld: unavailableFor('deroofing', i) ?? undefined });
    med('zinc', 'option', 'Maintenance add-on to consider');
    next = 'Inadequate response at 12 weeks: move to the moderate ladder (doxycycline 100 mg twice daily for 12 weeks)';
  } else if (cat === 'moderate') {
    let onStep: 'tetra' | 'cr' | 'severe' = failed.has('tetracycline') ? (failed.has('clinda_rif') ? 'severe' : 'cr') : 'tetra';
    if (onStep === 'tetra') {
      const ok = med('doxycycline', 'first', 'Moderate HS, step 1: oral tetracycline for 12 weeks (stop topical clindamycin; keep the wash)', { gapAlternative: 'Lymecycline or minocycline' });
      if (!ok) {
        const alt = med('lymecycline', 'first', 'Moderate HS, step 1 alternative', { idSuffix: '' }) || med('minocycline', 'first', 'Moderate HS, step 1 alternative');
        if (!alt) onStep = 'cr';
      }
    }
    // Step 2 is written as the next step while step 1 runs (never two antibiotic courses at once).
    if (onStep === 'cr') {
      const crOk = med('clinda_rif', 'first', 'Moderate HS, step 2: tetracycline failed or not suitable', { gapAlternative: 'Clindamycin 300 mg twice daily alone (less evidence), or the severe pathway' });
      if (!crOk) text('counselling', 'clinda_alone', 'Rifampicin not suitable or not available: clindamycin 300 mg twice daily alone (less evidence), or proceed to the severe pathway', { why: 'HS protocol 5.2 step 2 alternative' });
    }
    startSystemic();
    if (onStep === 'severe') next = 'Already failed a tetracycline and clindamycin + rifampicin: severe pathway';
    else next = onStep === 'tetra'
      ? 'No response after 12 weeks: clindamycin 300 mg + rifampicin 300 mg twice daily for 10–12 weeks after a TB screen, plus deroofing / excision'
      : 'No response after 10–12 weeks: severe pathway (biologic where available; otherwise specialist antibiotic options) plus surgery';
    if (!i.acuteFlareNow) med('triamcinolone_il', 'adjunct', 'Individual flaring nodules');
    const deroofOff = unavailableFor('deroofing', i);
    text('procedure', 'deroof', `Deroofing of persistent / recurrent tunnels and nodules${s.regions.filter(r => (r.drainingTunnels ?? 0) > 0).length ? ` (${s.regions.filter(r => (r.drainingTunnels ?? 0) > 0).map(r => r.label).join(', ')})` : ''}, under local anaesthesia, in parallel with medical treatment; heals by secondary intention in 2–6 weeks with daily dressings`, { why: 'Tunnels do not resolve with medicines alone', withheld: deroofOff ?? undefined, patientKey: 'deroof' });
    if (deroofOff) gaps.push({ ideal: 'Deroofing in this clinic', reason: deroofOff, alternative: 'Refer for deroofing / local excision' });
    text('procedure', 'local_excision', 'Local (limited) excision for a single well-defined recurring area', { why: 'HS protocol 5.2 step 3' });
    text('counselling', 'no_long_abx', 'After the antibiotic course: no continuous long-term antibiotics; maintenance with the wash, zinc, metformin / hormonal treatment where indicated, intralesional steroid for flares and procedures for fixed lesions. Repeat a course only for clear relapse; escalate if relapse is within 3 months');
    if (onStep === 'severe') addSevere();
  } else if (cat === 'severe') {
    addSevere();
  } else {
    missing.push('Plan category (needs Hurley stage and / or lesion counts): only the core bundle is shown');
  }

  function addSevere() {
    text('referral', 'derm', 'Dermatology review (severe HS: biologic decision)', { urgency: 'soon', why: 'HS protocol 5.3' });
    const bioOk = med('adalimumab', 'first', 'Severe HS: biologic (biosimilar usually the most affordable)', { gapAlternative: 'Non-biologic severe pathway' });
    // The other biologics: one line of alternatives (the specialist picks one), each with its own exclusion.
    const alt = (['secukinumab', 'bimekizumab', 'infliximab'] as const).map(d => {
      const x = HS_DRUGS[d].med;
      const why = hsExclusion(d, i) ?? (unavailableFor(d, i) ? 'not available here' : null);
      const ibdNote = i.ibd && d !== 'infliximab' ? ' (IBD: avoid or use with caution)' : '';
      return `${x.drug} ${x.dose}${d === 'infliximab' && p.weightKg ? ` (= ${Math.round(5 * p.weightKg)} mg for ${p.weightKg} kg)` : ''}${ibdNote}${why ? ` — not for this patient: ${why}` : ''}`;
    });
    text('counselling', 'bio_alternatives', `Other biologics (specialist choice; infliximab off-label): ${alt.join('; ')}`, { why: 'HS protocol 5.3' });
    if (i.tb === 'latent') text('counselling', 'latent_tb', 'Latent TB: TB preventive therapy per the national programme; start the biologic at least 4 weeks after (per local policy)', { urgency: 'soon' });
    if (!bioOk) {
      if (!failed.has('clinda_rif')) med('clinda_rif', 'first', 'Severe HS without a biologic: clindamycin + rifampicin 10–12 weeks', { idSuffix: '_severe' });
      med('rif_moxi_metro', 'option', 'Severe HS without a biologic (specialist only)');
      med('ertapenem', 'option', 'Rescue / bridge to surgery (specialist, IV)');
      med('dapsone', 'option', 'Specialist option');
      med('acitretin', 'option', 'Specialist option', { medOverride: perKg('acitretin', 0.3, 0.5) });
    }
    med('prednisolone', 'option', 'Short bridge only', { medOverride: perKg('prednisolone', 0.5) });
    const theatreOff = unavailableFor('theatre', i);
    text('procedure', 'wide_excision', 'Wide local excision of the whole affected hair-bearing area (secondary intention, split-skin graft or flap), once inflammation is reduced medically; physiotherapy (shoulder abduction) after axillary surgery; continue medical treatment after', { why: 'The only potentially curative option for fixed tunnels and scarred areas', withheld: theatreOff ?? undefined, patientKey: 'surgery' });
    if (theatreOff) gaps.push({ ideal: 'Wide local excision', reason: theatreOff, alternative: 'Refer to general surgery / plastics' });
    text('monitoring', 'preop', 'Before surgery: optimise glucose, haemoglobin, nutrition (albumin) and stop smoking');
    if (!unavailableFor('laser', i)) text('procedure', 'laser', 'CO₂ laser excision / vaporisation where available', { why: 'HS protocol 5.3 (tertiary)' });
    text('monitoring', 'severe_screen', 'Screen for complications of severe disease: anaemia, low albumin, lymphoedema, amyloidosis (urine protein, renal function), SCC, fistulae');
    text('investigation', 'urine_protein', 'Urine protein (amyloidosis screen)', { testId: 'urinalysis' });
    startSystemic();
    next = bioOk
      ? 'HiSCR50 not reached at week 12–16: intensify where licensed or switch class (TNF ↔ IL-17), plus surgery for fixed lesions'
      : 'Not responding: specialist antibiotic options or a bridge to wide excision; record the biologic as a resource gap';
  }

  // ── Adjuncts and comorbidity (5.5) ──
  const metformin = (bmi != null && bmi >= 30) || p.diabetes || fset.has('pcos_features');
  if (metformin) {
    const l = med('metformin', 'adjunct', `Insulin resistance / obesity / PCOS${bmi != null ? ` (BMI ${bmi})` : ''}${p.diabetes ? '; diabetes' : ''}`);
    if (l && p.egfr != null && p.egfr >= 30 && p.egfr <= 45) {
      const last = lines[lines.length - 1];
      if (last.kind === 'medication') last.med.cautions.unshift(`eGFR ${p.egfr}: reduce the dose`);
    }
  }
  if (female && (fset.has('premenstrual_flares') || fset.has('pcos_features'))) {
    med('coc', 'adjunct', 'Premenstrual flares / PCOS features: hormonal therapy');
    med('spironolactone', 'option', 'Women: anti-androgen (contraception required)');
  }
  if (cat && cat !== 'mild' && !lines.some(l => l.kind === 'medication' && l.drug === 'zinc')) med('zinc', 'option', 'Maintenance after the systemic course');
  if (i.currentDrugs.includes('hormonal_contraception') && lines.some(l => l.kind === 'medication' && (l.drug === 'clinda_rif' || l.drug === 'rif_moxi_metro') && !l.withheld)) {
    text('counselling', 'rif_contraception', 'Rifampicin makes her hormonal contraception unreliable: condoms / IUD during and for 4 weeks after', { urgency: 'soon' });
  }
  if (p.hivPositive) text('referral', 'hiv_clinic', 'HIV clinic: CD4 and viral load; check every new HS drug (especially rifampicin) against the ART regimen; higher infection risk with biologics', { urgency: 'soon' });
  if (i.ibd || fset.has('bowel_symptoms')) text('referral', 'gi', 'Bowel symptoms / IBD: gastroenterology assessment (IL-17 biologics need caution)', { urgency: 'soon' });
  if (fset.has('joint_symptoms')) text('referral', 'rheum', 'Joint pain / back stiffness: assess for spondyloarthritis', { urgency: 'routine' });
  if (p.sickleCell) text('counselling', 'sickle', 'Sickle cell disease: avoid dehydration with procedures; infection risk; haematology input before major surgery');
  if (pregnant) text('counselling', 'pregnancy', 'Pregnancy: washes, topical clindamycin, intralesional triamcinolone, oral clindamycin, amoxicillin(-clavulanate), erythromycin / azithromycin, metformin, minor surgery under local and paracetamol are allowed; HS may change in pregnancy: review postpartum');
  if (p.ageYears != null && p.ageYears < 12) text('referral', 'paeds', 'Under 12: paediatric / endocrine review (precocious puberty, obesity); weight-based clindamycin; adalimumab from 12 years and 30 kg (specialist)', { urgency: 'soon' });
  const psychOff = unavailableFor('psych', i);
  if ((i.phq2 != null && i.phq2 >= 3) || (i.phq9 != null && i.phq9 >= 10)) {
    text('referral', 'psych', psychOff ? 'Low mood: follow up with the GP / clinic at each visit (no psychological service available here)' : 'Low mood: psychological support / mental health service', { urgency: 'soon' });
    if (psychOff) gaps.push({ ideal: 'Mental health service', reason: psychOff, alternative: 'PHQ follow-up at each visit' });
  }

  // Screening (baseline, then yearly)
  text('monitoring', 'bmi_bp', 'BMI, waist circumference and BP (baseline, then yearly)');
  text('investigation', 'hba1c', 'HbA1c or fasting glucose; fasting lipids', { testId: 'glucose_hba1c' });
  text('investigation', 'fbc', 'FBC (anaemia)', { testId: 'fbc' });
  text('investigation', 'crp', 'CRP / ESR (inflammation)', { testId: 'esr_crp' });
  text('investigation', 'hiv', 'HIV test (opt-out), and before any systemic immunosuppression', { testId: 'hiv' });
  if (childbearing) text('investigation', 'preg', 'Pregnancy test before any teratogen (tetracycline, spironolactone, acitretin)', { testId: 'pregnancy_test' });
  if (female) text('monitoring', 'pcos', 'Menstrual history, hirsutism, acne, acanthosis nigricans (PCOS)');
  text('monitoring', 'bowel_joint', 'Ask about bowel symptoms (IBD) and joint pain / back stiffness (spondyloarthritis)');
  // Pre-start checks of the active medicines
  const active = lines.filter((l): l is HsMedLine => l.kind === 'medication' && !l.withheld);
  const rifActive = active.some(l => l.drug === 'clinda_rif' || l.drug === 'rif_moxi_metro');
  const bioActive = active.some(l => ['adalimumab', 'secukinumab', 'bimekizumab', 'infliximab'].includes(l.drug));
  const rifPlanned = lines.some(l => l.kind === 'medication' && (l.drug === 'clinda_rif' || l.drug === 'rif_moxi_metro'));
  const bioPlanned = lines.some(l => l.kind === 'medication' && ['adalimumab', 'secukinumab', 'bimekizumab', 'infliximab'].includes(l.drug));
  if (rifPlanned || bioPlanned) {
    text('investigation', 'tb', 'TB screen: symptom screen and chest X-ray, ± GeneXpert; IGRA or Mantoux before a biologic', { testId: 'xray', why: 'Before rifampicin or a biologic (TB-endemic setting)', urgency: (i.tb == null || i.tb === 'unknown') ? 'soon' : undefined });
    if (i.tb == null || i.tb === 'unknown') missing.push('TB status (before rifampicin or a biologic)');
  }
  if (rifPlanned) text('investigation', 'alt', 'ALT at baseline and at 4 weeks on rifampicin', { testId: 'lft_albumin' });
  if (rifActive) text('monitoring', 'alt4', 'ALT at 4 weeks on rifampicin');
  if (bioPlanned) text('investigation', 'hep', 'Hepatitis B (HBsAg ± anti-HBc) and hepatitis C; LFTs', { testId: 'lft_albumin' });
  if (lines.some(l => l.kind === 'medication' && l.drug === 'dapsone')) text('investigation', 'g6pd', 'G6PD before dapsone', { testId: 'g6pd' });
  if (active.some(l => l.drug === 'metformin' || l.drug === 'spironolactone')) text('investigation', 'eucr', 'U&E / creatinine (eGFR, potassium)', { testId: 'eucr' });
  if (bioActive) { reviewWeeks = '4 weeks (safety), then 12–16 weeks'; reviewDays = 28; }
  if (i.acuteFlareNow) { reviewWeeks = '1–2 weeks (flare)'; reviewDays = 14; }
  if (i.hepB === 'positive' && bioPlanned) text('referral', 'hbv', 'Hepatitis B positive: specialist input before a biologic', { urgency: 'soon' });

  // Rule 7: I&D is never definitive.
  text('procedure', 'no_iandd', 'Simple incision and drainage as definitive treatment', { withheld: 'Recurrence is near-certain; tunnels need deroofing or excision (HS protocol rule 7)' });

  text('follow_up', 'review', `Review in ${reviewWeeks}: lesion counts per area (IHS4), pain, DLQI, PHQ-2, flares, side effects, adherence, photos of the same areas`, { days: reviewDays, patientKey: 'review' });

  const urgency = redFlags.some(f => f.level === 'emergency') ? 'emergency' : redFlags.length ? 'urgent' : 'routine';
  const provisional = missing.some(m => /counts|Hurley|Pregnancy|TB status|Plan category/.test(m));
  return {
    scores, redFlags, urgency,
    diagnosis: { criteriaMet, missing: dxMissing, differentials: atypical ? DIFFERENTIALS : [] },
    lines, gaps, missing, provisional, nextStepIfNoResponse: next, reviewWeeks, reviewDays,
  };
}

// ── Review (Sections 8 and 10.3) ───────────────────────────────────────────

export type HsStep = 'topical' | 'tetracycline' | 'clinda_rif' | 'biologic' | 'other';
export type HsResponse = 'controlled' | 'partial_response' | 'non_response' | 'worsening' | 'intolerance' | 'poor_adherence';
export const HS_RESPONSE_LABEL: Record<HsResponse, string> = {
  controlled: 'Controlled', partial_response: 'Partial response', non_response: 'Non-response', worsening: 'Worsening', intolerance: 'Intolerance', poor_adherence: 'Poor adherence',
};

export interface HsVisitCounts { nodules: number | null; abscesses: number | null; drainingTunnels: number | null; hurley: Hurley | null; pain: number | null; dlqi: number | null }
export interface HsReviewInput {
  baseline: HsVisitCounts;
  previous?: HsVisitCounts | null;
  current: HsVisitCounts & { phq2: number | null; flaresSinceLast: number | null };
  step: HsStep | null;
  weeksOnStep: number | null;
  adherence: 'good' | 'partial' | 'poor' | null;
  sideEffects: 'none' | 'mild' | 'stopped' | null;
}

export interface HsTarget { id: string; label: string; met: boolean | null }
export interface HsReview {
  an: number | null;
  ihs4: number | null;
  ihs4Band: IhsBand | null;
  baselineAn: number | null;
  baselineIhs4: number | null;
  anChangePct: number | null;
  ihs4ChangePct: number | null;
  tunnelsChange: number | null;
  painChange: number | null;
  dlqiChange: number | null;
  hiscr50: 'achieved' | 'not_achieved' | 'not_applicable';
  hiscr75: 'achieved' | 'not_achieved' | 'not_applicable';
  hiscr90: 'achieved' | 'not_achieved' | 'not_applicable';
  ihs4_55: 'achieved' | 'not_achieved' | null;
  targets: HsTarget[];
  adequateTrial: boolean | null;
  response: HsResponse | null;
  reasoning: string;
  action: string;
  nextReviewWeeks: string;
  nextReviewDays: number;
  /** Tunnels persisting while inflammation is controlled: for surgery. */
  fixedLesions: boolean;
}

const anOf = (c: Pick<HsVisitCounts, 'nodules' | 'abscesses'>) => (c.nodules != null && c.abscesses != null ? c.nodules + c.abscesses : null);
const ihsOf = (c: HsVisitCounts) => (c.nodules != null && c.abscesses != null && c.drainingTunnels != null ? ihs4Of(c.nodules, c.abscesses, c.drainingTunnels) : null);
const pctDrop = (base: number | null, cur: number | null) => (base == null || cur == null || base <= 0 ? null : Math.round(((base - cur) / base) * 100));

const NEXT_STEP: Record<HsStep, string> = {
  topical: 'Step up to the moderate ladder: doxycycline 100 mg twice daily for 12 weeks (pregnancy test first)',
  tetracycline: 'Step up: clindamycin 300 mg + rifampicin 300 mg twice daily for 10–12 weeks after a TB screen; plan deroofing / excision',
  clinda_rif: 'Step up to the severe pathway: biologic where available and affordable (TB, HBV, HCV, HIV screen first); otherwise specialist antibiotic options; plan wide excision',
  biologic: 'Intensify where licensed (secukinumab every 2 weeks; adalimumab above 40 mg weekly is off-label, specialist only) or switch class (TNF ↔ IL-17); surgery for fixed lesions',
  other: 'Specialist review of the next step; surgery for fixed lesions',
};

export function hsReview(r: HsReviewInput): HsReview {
  const c = r.current;
  const an = anOf(c), ihs4 = ihsOf(c);
  const baselineAn = anOf(r.baseline), baselineIhs4 = ihsOf(r.baseline);
  const anChangePct = pctDrop(baselineAn, an);
  const ihs4ChangePct = pctDrop(baselineIhs4, ihs4);
  const tunnelsChange = c.drainingTunnels != null && r.baseline.drainingTunnels != null ? c.drainingTunnels - r.baseline.drainingTunnels : null;
  const painChange = c.pain != null && r.baseline.pain != null ? c.pain - r.baseline.pain : null;
  const dlqiChange = c.dlqi != null && r.baseline.dlqi != null ? c.dlqi - r.baseline.dlqi : null;

  const eligible = baselineAn != null && baselineAn >= 3;
  const noMoreAbscesses = c.abscesses != null && r.baseline.abscesses != null ? c.abscesses <= r.baseline.abscesses : null;
  const noMoreTunnels = tunnelsChange != null ? tunnelsChange <= 0 : null;
  const hiscr = (pct: number): HsReview['hiscr50'] => {
    if (!eligible) return 'not_applicable';
    if (anChangePct == null || noMoreAbscesses == null || noMoreTunnels == null) return 'not_achieved';
    return anChangePct >= pct && noMoreAbscesses && noMoreTunnels ? 'achieved' : 'not_achieved';
  };
  const hiscr50 = hiscr(50), hiscr75 = hiscr(75), hiscr90 = hiscr(90);
  const ihs4_55 = ihs4ChangePct == null ? null : ihs4ChangePct >= 55 ? 'achieved' : 'not_achieved';

  // Targets (8.2)
  const primary = hiscr50 === 'achieved' || ihs4_55 === 'achieved' ? true : (hiscr50 === 'not_applicable' && ihs4_55 == null ? null : false);
  const painMet = c.pain == null ? null : c.pain <= 3 || (r.baseline.pain != null && r.baseline.pain >= 3 && (r.baseline.pain - c.pain) / r.baseline.pain >= 0.3 && r.baseline.pain - c.pain >= 1);
  const dlqiMet = c.dlqi == null ? null : c.dlqi <= 5 || (r.baseline.dlqi != null && r.baseline.dlqi - c.dlqi >= 4);
  const flaresMet = c.flaresSinceLast == null ? null : c.flaresSinceLast <= 1;
  const ref = r.previous ?? r.baseline;
  const newTunnels = c.drainingTunnels != null && ref.drainingTunnels != null ? c.drainingTunnels > ref.drainingTunnels : null;
  const targets: HsTarget[] = [
    { id: 'primary', label: 'HiSCR50 or IHS4-55', met: primary },
    { id: 'pain', label: 'Pain 3 or less, or down by 30%', met: painMet },
    { id: 'dlqi', label: 'DLQI 5 or less, or down by 4 points', met: dlqiMet },
    { id: 'flares', label: 'No more than 1 flare since the last visit', met: flaresMet },
    { id: 'tunnels', label: 'No new draining tunnels', met: newTunnels == null ? null : !newTunnels },
  ];

  const adequateTrial = r.weeksOnStep == null || r.step == null ? null
    : r.step === 'biologic' ? r.weeksOnStep >= 12 : r.step === 'topical' || r.step === 'tetracycline' || r.step === 'clinda_rif' ? r.weeksOnStep >= (r.step === 'clinda_rif' ? 10 : 12) : r.weeksOnStep >= 12;

  // Response category, by priority (10.3 step 3)
  const hurleyUp = c.hurley != null && r.baseline.hurley != null && c.hurley > r.baseline.hurley;
  const ihsUp = ihs4 != null && baselineIhs4 != null && ihs4 > baselineIhs4;
  const abscessUp = c.abscesses != null && ref.abscesses != null && c.abscesses > ref.abscesses;
  const bestDrop = [anChangePct, ihs4ChangePct].filter((x): x is number => x != null);
  const drop = bestDrop.length ? Math.max(...bestDrop) : null;
  const why: string[] = [];
  let response: HsResponse | null = null;
  if (ihsUp || hurleyUp || newTunnels || abscessUp) {
    response = 'worsening';
    if (ihsUp) why.push(`IHS4 up from ${baselineIhs4} to ${ihs4}`);
    if (hurleyUp) why.push(`Hurley up to ${HURLEY_ROMAN[c.hurley!]}`);
    if (newTunnels) why.push('new draining tunnels');
    if (abscessUp) why.push('new abscesses');
  } else if (r.sideEffects === 'stopped') {
    response = 'intolerance'; why.push('a side effect needed a medicine stopped');
  } else if (r.adherence === 'partial' || r.adherence === 'poor') {
    response = 'poor_adherence'; why.push(`adherence ${r.adherence}`);
  } else if (drop != null && drop < 25 && adequateTrial === true) {
    response = 'non_response'; why.push(`${drop}% reduction after an adequate course (${r.weeksOnStep} weeks)`);
  } else if (drop != null && (drop < 50 || targets.some(t => t.met === false))) {
    response = 'partial_response';
    if (drop < 25 && adequateTrial !== true) why.push(`${drop}% reduction, but the course is not yet adequate${r.weeksOnStep != null ? ` (${r.weeksOnStep} weeks)` : ''}: too early to call non-response`);
    else why.push(`${drop}% reduction${targets.filter(t => t.met === false).length ? `; not yet met: ${targets.filter(t => t.met === false).map(t => t.label).join('; ')}` : ''}`);
  } else if (drop != null && targets.every(t => t.met !== false)) {
    response = 'controlled'; why.push(`${drop}% reduction; every recorded target met`);
  }
  if (!response) why.push('Record nodule, abscess and draining-tunnel counts (and the baseline) to judge the response');

  const fixedLesions = (response === 'controlled' || response === 'partial_response') && (c.drainingTunnels ?? 0) > 0;
  let action = '';
  let nextReviewWeeks = '';
  let nextReviewDays = 0;
  switch (response) {
    case 'controlled': {
      const endOfAbx = (r.step === 'tetracycline' || r.step === 'clinda_rif') && (r.weeksOnStep ?? 0) >= 10;
      action = endOfAbx
        ? 'Controlled at the end of the antibiotic course: stop the oral antibiotic; keep the maintenance plan (wash, zinc, metformin / hormonal treatment where indicated, intralesional steroid for flares)'
        : 'Continue; plan de-escalation (stop antibiotics at the end of the course; maintenance measures)';
      nextReviewWeeks = '3 months'; nextReviewDays = 84; break;
    }
    case 'partial_response':
      action = 'Optimise: check adherence, add adjuncts, intralesional steroid for active lesions, deroof fixed lesions';
      nextReviewWeeks = '4–8 weeks'; nextReviewDays = 42; break;
    case 'non_response':
      action = `${r.step ? NEXT_STEP[r.step] : 'Step up one level of the ladder'}. First check: adherence, dose and duration, smoking, weight, diabetes control, and whether fixed tunnels are the main problem (→ surgery)`;
      nextReviewWeeks = '4–6 weeks'; nextReviewDays = 42; break;
    case 'worsening':
      action = `Step up now: ${r.step ? NEXT_STEP[r.step] : 'next level of the ladder'}; consider surgical referral; re-check the diagnosis and red flags`;
      nextReviewWeeks = '4–6 weeks'; nextReviewDays = 28; break;
    case 'intolerance':
      action = 'Switch to an alternative at the same level; record the adverse event';
      nextReviewWeeks = '4–6 weeks'; nextReviewDays = 42; break;
    case 'poor_adherence':
      action = 'Find the reason (cost, side effects, understanding, supply) and fix it before stepping up';
      nextReviewWeeks = '4–8 weeks'; nextReviewDays = 42; break;
    default:
      action = 'Record the counts to get an assessment';
  }
  if (fixedLesions) action += '. Draining tunnels persist: deroofing / excision (fixed lesions do not respond to medicines)';
  return {
    an, ihs4, ihs4Band: ihs4 == null ? null : ihs4Band(ihs4), baselineAn, baselineIhs4, anChangePct, ihs4ChangePct, tunnelsChange, painChange, dlqiChange,
    hiscr50, hiscr75, hiscr90, ihs4_55, targets, adequateTrial, response, reasoning: why.join('; '), action, nextReviewWeeks, nextReviewDays, fixedLesions,
  };
}
