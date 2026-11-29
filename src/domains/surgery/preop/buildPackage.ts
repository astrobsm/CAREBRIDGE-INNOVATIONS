/**
 * The pre-operative package, built from what the case already knows. Pure.
 *
 *   investigations     — the WHO-aligned protocol list (preoperative-planning
 *                        protocols.ts generateInvestigationList: comorbidity,
 *                        procedure category, anaesthesia, age, sex), plus
 *                        ASA 3 or more (NICE NG45), plus the procedure
 *                        module's own investigation lines
 *   pre-op counselling — the module's ConsentSpec (benefits, material risks
 *                        with frequency, alternatives, risk of not treating,
 *                        anaesthesia), the patient's own risk modifiers
 *                        (consent.ts patientRisks), the review's counselling
 *                        points, smoking / alcohol when recorded
 *   fasting, medicines — patient-pack/beforeSurgery (by anaesthesia and age;
 *                        the medicines actually recorded)
 *   post-op care plan  — the module's post-op plan rules run through the
 *                        same planBuilder (analgesia, VTE by Caprini, wound
 *                        and drain care, rehabilitation, nutrition,
 *                        monitoring, discharge criteria), with ward defaults
 *                        where the template has nothing
 *   post-op counselling— recovery, the education record (healing time,
 *                        hospital stay, return to work), suture removal day
 *                        (trauma modules: by region), follow-up visits with
 *                        their dates, warning signs
 *   consent            — consent.ts buildConsentDraft (the ONE consent)
 *
 * Nothing is re-implemented: every rule lives in its own module. Every line
 * is an editable item; a rebuild never overwrites an edit (mergeTemplate).
 */
import { addDays, format } from 'date-fns';
import type { AnaesthesiaType, Surgery } from '../../../types';
import type { PDFPatientInfo } from '../../../utils/pdfUtils';
import type {
  ComputedScore, ConsentDraft, CounsellingPoint, FollowUpVisit, PlanContext, ProcedureModule, ReviewPatient,
  ReviewPhase, ScoreMap, StoredProcedureReview,
} from '../../clinical/procedureReview/types';
import type { ScribePlan } from '../../clinical/scribe/scribePlan';
import type { EncounterAnswers } from '../../clinical/data/encounterModel';
import { buildReviewPlan } from '../../clinical/procedureReview/planBuilder';
import { buildConsentDraft, educationRecord, patientRisks, frequencyText } from '../../clinical/procedureReview/consent';
import { generateInvestigationList } from '../../preoperative-planning/data/protocols';
import type { ComorbidityCategory, InvestigationType } from '../../preoperative-planning/types';
import { toProcedureCategory, toProtocolAnaesthesia } from '../data/preopProtocolBridge';
import { defaultFastingLines, medicineLines, medicinesFromReviewAnswers } from '../../patient-pack/beforeSurgery';
import { educationConditionById } from '../utils/surgicalDocumentGenerator';
import { britishSpelling, dedupeNear, mergeRiskLines, stripLead } from '../utils/textDedupe';
import type { PeriopSubstanceRisk } from '../../substance-use/services/periopRisk';
import { patientText } from '../../patient-pack/locale/en';
import { hashOf, sha256Hex } from './sha256';
import type { PackageItem, PackageSectionId, PackageTemplate } from './types';

const T = patientText.preop;

// ── Input ───────────────────────────────────────────────────────────────────

export type PackageSurgery = Pick<Surgery,
  'id' | 'patientId' | 'procedureName' | 'type' | 'category' | 'anaesthesiaType' | 'scheduledDate' | 'preOperativeAssessment'>;

export interface PackageInput {
  surgery: PackageSurgery;
  patient: ReviewPatient;
  pdfPatient: PDFPatientInfo;
  /** The procedure module (stored link, else fee-catalogue match), or null. */
  module: ProcedureModule | null;
  /** The surgery's pre-op procedure review, when there is one. */
  review: StoredProcedureReview | null;
  substanceRisks?: PeriopSubstanceRisk[];
  surgeonName?: string;
  hospitalName?: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
export const itemId = (section: PackageSectionId, text: string, group = '') => `${section}:${sha256Hex(`${group}|${norm(text)}`).slice(0, 12)}`;

/** A template line, in British spelling (the education records are American). */
function item(section: PackageSectionId, raw: string, extra: Partial<PackageItem> = {}): PackageItem {
  const text = britishSpelling(raw);
  return { id: itemId(section, text, extra.group), text, templateText: text, source: 'template', ...extra };
}

function dedupe(items: PackageItem[]): PackageItem[] {
  const seen = new Set<string>();
  return items.filter(i => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}

/** The protocol's comorbidity categories from the patient's own record and review answers. */
export function protocolComorbidities(patient: ReviewPatient, answers: EncounterAnswers = {}): ComorbidityCategory[] {
  const text = [...patient.comorbidities].join(' | ');
  const out = new Set<ComorbidityCategory>();
  const has = (re: RegExp) => re.test(text);
  const a = (id: string, ...v: string[]) => typeof answers[id] === 'string' && v.includes(answers[id] as string);
  if (has(/hypertens|\bhtn\b|high blood pressure/)) out.add('hypertension');
  if (has(/diabet|\bdm\b/) || a('core.diabetes', 'diet', 'oral', 'insulin')) out.add('diabetes');
  if (has(/asthma|copd|chronic obstructive/)) out.add('asthma');
  if (has(/sickle|\bhbss\b|\bhbsc\b/) || a('core.haemoglobinopathy', 'ss_sc')) out.add('sickle_cell');
  if (has(/haemophil|hemophil|bleeding disorder|willebrand|thrombocytop/)) out.add('bleeding_disorder');
  if (has(/heart|cardiac|ischaem|ischem|angina|arrhythm|atrial fib|valv|myocard/)) out.add('cardiac_disease');
  if (has(/kidney|renal|\bckd\b|dialysis/)) out.add('renal_disease');
  if (has(/liver|hepat|cirrho/)) out.add('liver_disease');
  if (has(/sepsis/)) out.add('severe_sepsis');
  if (has(/obes/) || (patient.bmi ?? 0) >= 30) out.add('obesity');
  if ((patient.ageYears ?? 0) >= 65) out.add('elderly');
  return [...out];
}

/** A module for a surgery with no procedure module: the core rules and a generic consent. */
export function genericModule(procedureName: string, anaesthesia?: AnaesthesiaType): ProcedureModule {
  return {
    id: 'generic', name: procedureName || 'Operation', summary: '', group: 'other', phases: ['pre_op', 'post_op'], basis: [],
    catalog: { educationId: null }, sections: {}, coreOnlyPhases: ['pre_op', 'post_op'], planRules: [],
    consent: {
      procedureName: procedureName || 'Operation', intendedBenefits: [], risks: [], alternatives: [], riskOfNotTreating: '',
      anaesthesiaOptions: [anaesthesiaLabel(anaesthesia)], counsellingTopics: [],
    },
  };
}

const ANAESTHESIA_ANSWER: Partial<Record<AnaesthesiaType, string>> = {
  general: 'general', spinal: 'spinal', epidural: 'spinal', local: 'local', regional: 'regional', sedation: 'sedation',
};
const anaesthesiaLabel = (a?: AnaesthesiaType) =>
  a === 'local' ? 'local' : a === 'spinal' || a === 'epidural' ? 'spinal / epidural' : a === 'regional' ? 'regional block'
    : a === 'sedation' ? 'sedation' : 'general';

/** A score the surgery recorded (workflow ASA / Caprini) when the review has none. */
function workflowScores(s: PackageSurgery, have: ScoreMap): ScoreMap {
  const out: ScoreMap = { ...have };
  const pa = s.preOperativeAssessment;
  const asa = pa?.asaScore;
  if (!out.asa && asa) {
    out.asa = { id: 'asa', name: 'ASA physical status', abbreviation: 'ASA', total: asa, max: 6, band: null, incomplete: [], source: 'Surgical workflow' } as ComputedScore;
  }
  const cap = pa?.capriniScore;
  if (!out.caprini && cap != null && cap >= 0) {
    const label = cap === 0 ? 'Very low' : cap <= 2 ? 'Low' : cap <= 4 ? 'Moderate' : 'High';
    out.caprini = { id: 'caprini', name: 'Caprini VTE risk', abbreviation: 'Caprini', total: cap, band: { label, level: cap <= 2 ? 'low' : cap <= 4 ? 'moderate' : 'high', interpretation: label }, incomplete: [], source: 'Surgical workflow' } as ComputedScore;
  }
  return out;
}

function contextFor(i: PackageInput, module: ProcedureModule, phase: ReviewPhase): PlanContext {
  const answers: EncounterAnswers = { ...(i.review?.answers ?? {}) };
  const planned = i.surgery.anaesthesiaType && ANAESTHESIA_ANSWER[i.surgery.anaesthesiaType];
  if (answers['core.anaesthesia_planned'] == null && planned) answers['core.anaesthesia_planned'] = planned;
  const scores: ScoreMap = Object.fromEntries((i.review?.scores ?? []).map(s => [s.id, s]));
  return {
    module, phase, answers, scores: workflowScores(i.surgery, scores), flags: i.review?.flags ?? [],
    patient: { ...i.patient, bmi: scores.bmi?.total ?? i.patient.bmi }, prior: [],
  };
}

function safePlan(ctx: PlanContext): { plan: ScribePlan; counselling: CounsellingPoint[]; followUp: FollowUpVisit[] } | null {
  try { return buildReviewPlan(ctx); } catch (e) { console.warn('[preop package] plan rules failed', e); return null; }
}

const DAY_RE = /^\s*(?:day|at day)\s*(\d+)/i;
/** Days from the operation for a visit: its schedule, else "Day N" at the start of its text. */
export function visitDay(v: FollowUpVisit): number | undefined {
  const s = v.schedule;
  if (s?.kind === 'ward') return undefined;
  if (s && s.from === 'operation') {
    if (s.kind === 'once' || s.kind === 'next') return s.startDay;
    if (s.kind === 'multi') return s.days[0];
    return s.dueDay;
  }
  const m = v.when.match(DAY_RE);
  return m ? Number(m[1]) : undefined;
}

const POST_OP_TOPIC = /stitch|suture|scar|dressing|drain|wound care|recovery|return|work|driv|activit|exercise|splint|physio|hand therapy|after the operation|after surgery|follow/i;
const SUTURE = /suture|stitch/i;

const CARE_HEADINGS: Record<string, string> = {
  'Analgesia': 'Analgesia',
  'VTE prophylaxis': 'VTE prophylaxis',
  'Antibiotic prophylaxis and infection': 'Antibiotics',
  'Wound care and dressings': 'Wound and drain care',
  'Nutrition': 'Diet and nutrition',
  'Pressure care': 'Pressure care',
  'Rehabilitation (physiotherapy / OT)': 'Mobilisation and rehabilitation',
};

/** Ward conventions used where the template says nothing for a group. */
const CARE_DEFAULTS: { group: string; text: (a?: AnaesthesiaType) => string; why: string }[] = [
  { group: 'Monitoring', why: 'Ward convention after anaesthesia — edit for this patient',
    text: a => (a === 'local'
      ? 'Observations (pulse, blood pressure, pain, wound) before discharge; discharge when comfortable'
      : 'Observations (BP, pulse, respiratory rate, SpO2, temperature, pain score, wound / drain) every 30 minutes for 2 hours, hourly for 4 hours, then 4-hourly') },
  { group: 'Analgesia', why: 'WHO analgesic ladder; multimodal analgesia', text: () => 'Regular paracetamol, with an NSAID if not contraindicated; an opioid only for breakthrough pain' },
  { group: 'Mobilisation and rehabilitation', why: 'Early mobilisation (ERAS)', text: () => 'Sit out and walk from day 1 unless the operated part must be rested, elevated or splinted' },
  { group: 'Diet and nutrition', why: 'Early oral intake (ERAS)', text: () => 'Oral fluids once awake; normal diet as tolerated, with extra protein for healing' },
  { group: 'Wound and drain care', why: 'Ward convention — edit for this operation', text: () => 'Leave the dressing undisturbed until the first wound check unless soaked or there are signs of infection; chart any drain output and remove the drain as instructed (usually under 30 mL in 24 hours)' },
  { group: 'VTE prophylaxis', why: 'NICE NG89', text: () => 'Assess VTE risk (Caprini) and prescribe prophylaxis accordingly; early mobilisation' },
];

// ── Sections ────────────────────────────────────────────────────────────────

/** Protocol type → request catalogue code (services/investigationRequestService). */
export const CATALOG_CODE: Partial<Record<InvestigationType, string>> = {
  fbc: 'preop_fbc', electrolytes: 'preop_eucr', renal_function: 'preop_eucr', liver_function: 'preop_lft',
  coagulation: 'preop_coag', blood_glucose: 'preop_glucose', hba1c: 'hba1c', urinalysis: 'preop_urinalysis',
  ecg: 'preop_ecg', chest_xray: 'preop_cxr', blood_group: 'group_save', sickling_test: 'hb_genotype',
  hiv_screening: 'hiv', hbsag_screening: 'hbsag', hcv_screening: 'hcv', echo: 'tte', cardiac_enzymes: 'troponin',
  bnp: 'probnp', lactate: 'lactate',
};

/** A module line that asks for a test the protocol list already has ("HbA1c (if none…)" and "Glycated Haemoglobin (HbA1c)"). */
export function repeatsProtocolTest(text: string, protocolNames: string[]): boolean {
  const t = ` ${norm(text)} `;
  return protocolNames.some(n => {
    const terms = [n.replace(/\(.*?\)/g, ''), ...(n.match(/\(([^)]+)\)/g) ?? []).map(x => x.slice(1, -1))].map(norm).filter(x => x.length >= 3);
    return terms.some(x => t.includes(` ${x} `));
  });
}

function investigations(i: PackageInput, pre: ScribePlan | null, asa: number | null): PackageItem[] {
  const age = i.patient.ageYears ?? 0;
  const female = i.patient.sex === 'female';
  const list = generateInvestigationList(
    protocolComorbidities(i.patient, i.review?.answers),
    toProcedureCategory(i.surgery.category ?? 'intermediate', i.surgery.type === 'emergency'),
    toProtocolAnaesthesia(i.surgery.anaesthesiaType),
    age, female && age >= 15 && age <= 50,
  ).filter(x => x.requirement !== 'not_required');
  const RANK = { mandatory: 0, recommended: 1, if_indicated: 2, not_required: 3 } as const;
  const items = list
    .sort((a, b) => RANK[a.requirement] - RANK[b.requirement] || a.name.localeCompare(b.name))
    .map(x => item('investigations', x.name, {
      why: x.rationale, investigation: { protocolType: x.type, requirement: x.requirement, catalogCode: CATALOG_CODE[x.type] },
    }));
  const have = new Set(list.map(x => x.type));
  // ASA 3 or more: ECG and kidney function whatever the age (NICE NG45, 2016).
  if (asa != null && asa >= 3) {
    if (!have.has('ecg')) items.push(item('investigations', '12-Lead ECG', { why: `ASA ${asa} (NICE NG45)`, investigation: { protocolType: 'ecg', requirement: 'mandatory', catalogCode: 'preop_ecg' } }));
    if (!have.has('renal_function') && !have.has('electrolytes')) {
      items.push(item('investigations', 'Electrolytes, urea and creatinine', { why: `ASA ${asa} (NICE NG45)`, investigation: { protocolType: 'renal_function', requirement: 'recommended', catalogCode: 'preop_eucr' } }));
    }
  }
  // The procedure's own investigations (module and core rules).
  for (const p of pre?.problems ?? []) {
    for (const l of p.investigations) if (!repeatsProtocolTest(l.text, list.map(x => x.name))) items.push(item('investigations', l.text, { why: l.why, group: 'For this procedure', investigation: { requirement: l.priority === 'urgent' ? 'mandatory' : 'recommended' } }));
  }
  return dedupe(items);
}

function preopCounselling(i: PackageInput, ctx: PlanContext, consent: ConsentDraft | null, counselling: CounsellingPoint[]): PackageItem[] {
  const S: PackageSectionId = 'preop_counselling';
  const spec = ctx.module.consent;
  const edu = educationRecord(ctx.module.catalog.educationId);
  const out: PackageItem[] = T.talk.map(t => item(S, t, { why: 'Consent as a dialogue (Montgomery 2015; GMC 2020)' }));
  // The module's wording is primary; an education-record line is added only
  // when it makes a point the module has not (its frequency carried across).
  const specBenefits = spec?.intendedBenefits ?? [];
  for (const b of dedupeNear([...specBenefits, ...(edu?.aims ?? []).map(britishSpelling)])) {
    out.push(item(S, T.benefit(b), { group: 'Benefits', why: specBenefits.includes(b) ? 'Procedure consent specification' : 'Procedure education record' }));
  }
  const specRisks = (spec?.risks ?? []).map(r => `${r.name}: ${r.description}${r.frequency ? ` (${frequencyText(r.frequency)})` : ''}`);
  const eduRisks = (edu?.specificComplications ?? []).map(r => britishSpelling(`${r.name}: ${r.description}${r.percentage ? ` (${frequencyText(r.percentage)})` : ''}`));
  const specNames = new Set((spec?.risks ?? []).map(r => r.name));
  for (const r of mergeRiskLines(specRisks, eduRisks)) {
    out.push(item(S, T.risk(r), { group: 'Risks', why: specNames.has(r.split(':')[0]) ? 'Procedure consent specification' : 'Procedure education record' }));
  }
  for (const r of consent?.patientRisks ?? patientRisks(ctx)) out.push(item(S, T.yourRisk(r.text), { group: 'Risks for this patient', why: r.why }));
  for (const a of spec?.alternatives ?? []) out.push(item(S, T.alternative(a), { group: 'Alternatives', why: 'Reasonable alternatives, including no treatment' }));
  if (spec?.riskOfNotTreating) out.push(item(S, T.notTreating(spec.riskOfNotTreating), { group: 'Alternatives', why: 'Risk of not treating' }));
  const planned = ctx.answers['core.anaesthesia_planned'];
  const anaesthesia = typeof planned === 'string' ? anaesthesiaLabel(planned as AnaesthesiaType) : spec?.anaesthesiaOptions[0];
  if (anaesthesia) out.push(item(S, T.anaesthesia(anaesthesia), { group: 'Anaesthesia', why: 'Planned anaesthetic' }));
  for (const c of counselling.filter(c => !POST_OP_TOPIC.test(c.topic))) out.push(item(S, `${c.topic}: ${c.text}`, { group: 'Discussed for this patient', why: c.why }));
  // Smoking and alcohol: recorded in the review or the substance-use module.
  const sub = new Set((i.substanceRisks ?? []).map(r => r.id));
  const smokes = sub.has('smoking') || ['current', 'vaping', 'smokeless'].includes(String(ctx.answers['core.smoking'] ?? ''));
  const drinks = sub.has('alcohol_withdrawal') || ['above', 'dependent'].includes(String(ctx.answers['core.alcohol'] ?? ''));
  if (smokes) out.push(item(S, T.smoking, { group: 'Getting fit for the operation', why: 'Tobacco / nicotine use recorded (WHO 2020)' }));
  if (drinks) out.push(item(S, T.alcohol, { group: 'Getting fit for the operation', why: 'Alcohol use above low-risk levels recorded' }));
  // One point once across the whole list, compared without the lead-in label
  // ("A possible risk:", "Smoking:"): the earlier (primary) line is kept.
  return dedupeNear(dedupe(out), x => stripLead(x.text));
}

function postopCare(i: PackageInput, vtePlan: ScribePlan | null, post: ScribePlan | null, module: ProcedureModule): PackageItem[] {
  const S: PackageSectionId = 'postop_care';
  const out: PackageItem[] = [];
  const fromPlan = (p: ScribePlan | null, headings: string[]) => {
    for (const g of p?.general ?? []) {
      if (!headings.includes(g.heading)) continue;
      for (const l of g.items) out.push(item(S, l.text, { group: CARE_HEADINGS[g.heading], why: l.why }));
    }
  };
  // The VTE decision is made pre-operatively (Caprini — the review's, else the
  // workflow's score); the rest is the post-op plan.
  fromPlan(vtePlan, ['VTE prophylaxis']);
  fromPlan(post, Object.keys(CARE_HEADINGS));
  for (const p of post?.problems ?? []) for (const l of p.monitoring) out.push(item(S, l.text, { group: 'Monitoring', why: l.why }));
  for (const v of module.followUp?.post_op ?? []) {
    if (v.schedule?.kind === 'ward') out.push(item(S, `${v.when}: ${v.purpose}`, { group: 'Monitoring', why: v.why ?? 'Procedure template' }));
  }
  for (const d of post?.dischargeCriteria ?? []) out.push(item(S, d, { group: 'Discharge criteria', why: 'Procedure template' }));
  const groups = new Set(out.map(o => o.group));
  for (const d of CARE_DEFAULTS) if (!groups.has(d.group) || d.group === 'Diet and nutrition') out.push(item(S, d.text(i.surgery.anaesthesiaType), { group: d.group, why: d.why }));
  const ORDER = ['Monitoring', 'Analgesia', 'Wound and drain care', 'Antibiotics', 'VTE prophylaxis', 'Mobilisation and rehabilitation', 'Diet and nutrition', 'Pressure care', 'Discharge criteria'];
  return dedupe(out).sort((a, b) => ORDER.indexOf(a.group ?? '') - ORDER.indexOf(b.group ?? ''));
}

function postopCounselling(i: PackageInput, module: ProcedureModule, counselling: CounsellingPoint[], ruleVisits: FollowUpVisit[]): PackageItem[] {
  const S: PackageSectionId = 'postop_counselling';
  const edu = educationRecord(module.catalog.educationId);
  const lib = (module.catalog.patientEducationIds ?? []).map(educationConditionById).find(Boolean) ?? null;
  const op = i.surgery.scheduledDate ? new Date(i.surgery.scheduledDate) : null;
  const dateOf = (day?: number) => (op && day != null && !Number.isNaN(op.getTime()) ? format(addDays(op, day), 'd MMM yyyy') : undefined);
  const out: PackageItem[] = T.recovery.map(t => item(S, t, { group: 'Recovery', why: 'Enhanced recovery advice' }));
  if (edu?.healingTime) out.push(item(S, T.healing(edu.healingTime), { group: 'Recovery', why: 'Procedure education record' }));
  if (edu?.hospitalStay) out.push(item(S, T.stay(edu.hospitalStay), { group: 'Recovery', why: 'Procedure education record' }));
  const rtw = typeof lib?.postoperativeInstructions?.returnToWork === 'string' ? lib.postoperativeInstructions.returnToWork : undefined;
  const rta = typeof lib?.postoperativeInstructions?.returnToNormalActivities === 'string' ? lib.postoperativeInstructions.returnToNormalActivities : undefined;
  if (rtw) out.push(item(S, T.returnToWork(rtw), { group: 'Returning to work and activities', why: 'Patient education library' }));
  if (rta) out.push(item(S, T.activities(rta), { group: 'Returning to work and activities', why: 'Patient education library' }));
  for (const r of edu?.patientResponsibilities ?? []) {
    if (r.phase === 'immediate_post_op' || r.phase === 'recovery') out.push(item(S, r.responsibility, { group: 'Looking after yourself', why: 'Procedure education record' }));
  }
  for (const c of counselling.filter(c => POST_OP_TOPIC.test(c.topic))) out.push(item(S, `${c.topic}: ${c.text}`, { group: 'Looking after yourself', why: c.why }));

  // Suture removal and follow-up visits, dated from the planned operation.
  const visits: FollowUpVisit[] = [...ruleVisits, ...(module.followUp?.post_op ?? []), ...(module.followUp?.follow_up ?? [])]
    .filter(v => v.schedule?.kind !== 'ward');
  const suture = ruleVisits.find(v => SUTURE.test(v.purpose) && visitDay(v) != null) ?? visits.find(v => SUTURE.test(v.purpose) && visitDay(v) != null);
  if (suture) {
    const d = visitDay(suture)!;
    out.push(item(S, T.stitches(d, dateOf(d)), { group: 'Stitches and wound', why: suture.why ?? `${suture.when}: ${suture.purpose}`, followUpDay: d }));
  }
  const seen = new Set<string>();
  for (const v of visits) {
    const k = `${visitDay(v) ?? norm(v.when)}|${norm(v.purpose).split(' ').slice(0, 3).join(' ')}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const d = visitDay(v);
    out.push(item(S, T.visit(v.when, v.purpose, dateOf(d)), { group: 'Follow-up visits', why: v.why ?? 'Procedure template', followUpDay: d }));
  }
  const warnings = edu?.warningSignsToReport?.length ? edu.warningSignsToReport : patientText.pack.warningGeneric;
  for (const w of warnings) out.push(item(S, w, { group: 'Get help straight away if', why: edu ? 'Procedure education record' : 'General warning signs' }));
  // One point once within each group (dated visits are already one per day).
  const lines = dedupe(out);
  const groups = [...new Set(lines.map(x => x.group ?? ''))];
  return groups.flatMap(g => {
    const mine = lines.filter(x => (x.group ?? '') === g);
    return g === 'Follow-up visits' ? mine : dedupeNear(mine, x => stripLead(x.text));
  });
}

// ── The template ────────────────────────────────────────────────────────────

/** Build the package template for a surgery. Pure: the same input gives the same template. */
export function buildPackageTemplate(i: PackageInput): PackageTemplate {
  const module = i.module ?? genericModule(i.surgery.procedureName, i.surgery.anaesthesiaType);
  const consentPhase: ReviewPhase = module.consent && !(module.consent.phases ?? ['pre_op']).includes('pre_op')
    ? (module.consent.phases ?? ['pre_op'])[0] : 'pre_op';
  const preCtx = contextFor(i, module, 'pre_op');
  const generatedPre = safePlan(preCtx);
  // A signed or saved review's plan is the clinician's (edits applied); else the generated one.
  const prePlan = i.review?.plan ?? generatedPre?.plan ?? null;
  const counselling = i.review?.counsellingPoints ?? generatedPre?.counselling ?? [];
  const ruleVisits = i.review?.followUp ?? generatedPre?.followUp ?? [];
  const postPlan = module.phases.includes('post_op') || module.id === 'generic' ? safePlan({ ...preCtx, phase: 'post_op' })?.plan ?? null : null;

  const consent = i.review?.consent ?? (module.consent
    ? buildConsentDraft({ ...preCtx, phase: consentPhase }, counselling, {
      patient: i.pdfPatient, surgeonName: i.surgeonName, hospitalName: i.hospitalName,
    })
    : buildConsentDraft({ ...preCtx, module: { ...genericModule(i.surgery.procedureName, i.surgery.anaesthesiaType), catalog: module.catalog, name: module.name } }, counselling, {
      patient: i.pdfPatient, surgeonName: i.surgeonName, hospitalName: i.hospitalName,
    }));

  const asa = preCtx.scores.asa?.total ?? null;
  const medicines = [...i.patient.medications, ...medicinesFromReviewAnswers(i.review?.answers as Record<string, unknown> | undefined)];
  const sections: PackageTemplate['sections'] = [
    { id: 'investigations', items: investigations(i, prePlan, asa) },
    { id: 'preop_counselling', items: preopCounselling(i, preCtx, consent, counselling) },
    { id: 'fasting', items: dedupe(defaultFastingLines(i.surgery.anaesthesiaType, i.patient.ageYears).map(t => item('fasting', t, { why: i.surgery.anaesthesiaType === 'local' ? 'Local anaesthetic only' : 'ASA fasting guideline 2017 / ESA 2011' }))) },
    { id: 'medicines', items: dedupe(medicineLines(medicines).map(t => item('medicines', t, { why: 'Medicines recorded for this patient (CHEST 2022; CPOC 2021)' }))) },
    { id: 'postop_care', items: postopCare(i, generatedPre?.plan ?? prePlan, postPlan, module) },
    { id: 'postop_counselling', items: postopCounselling(i, module, counselling, ruleVisits) },
  ];
  const content = { moduleId: i.module?.id ?? null, sections, consent };
  return { moduleId: i.module?.id ?? null, moduleName: i.module?.name ?? null, sections, consent, hash: hashOf(content) };
}
