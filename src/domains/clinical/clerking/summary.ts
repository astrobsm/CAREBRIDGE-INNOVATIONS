/**
 * The prose summary of a clerking: a few short paragraphs of plain clinical
 * prose, written from the structured data only. Pure, offline, free.
 *
 * Two steps, so the app and Claude work from exactly the same material:
 *   1. clerkingFacts / followUpFacts pick out what was DOCUMENTED, already
 *      phrased item by item, with no name, hospital number or phone (the
 *      patient is described by age and sex only);
 *   2. renderClerkingFacts / renderFollowUpFacts turn those facts into prose.
 * Claude (summaryAi.ts) receives the facts of step 1, de-identified again.
 *
 * Rules: nothing is stated that was not documented; nothing undocumented is
 * called normal or absent; an empty section is skipped. The one exception is
 * allergies: an unrecorded allergy status is said to be unrecorded, because
 * leaving it out would read as "no allergies".
 */
import type { ClerkingData, Question, Suggestion } from './types';
import type { FollowUpData, PatientContext } from './engine';
import { bmiOf, childHistoryQuestions, formatDuration, isVisible, questionsForComplaint, redFlags, sharedSections, showGynaecology } from './engine';
import { complicationFlags, conditionChangeLines, positiveComplications } from './conditionFollowUp';
import { COMORBIDITIES, FAMILY_QUESTIONS, GYN_QUESTIONS, PSH_QUESTIONS, SOCIAL_QUESTIONS } from './history';
import { EXAM_SECTIONS, VITALS, VITALS_CONTEXT } from './examination';
import type { ProseSummary, StructuredClerking } from './records';
import { riskSummary } from '../../riskScores/clerkingRisk';
import { priorTreatmentLines } from '../stagedCare/priorTreatment';
import { woundRowsForPrint } from './woundSites';
import { examCopyTitle, examSectionOf } from './examCopies';

/** A line of the clerking treatment plan (clerkingPlan PlanLine, reduced). */
export interface SummaryPlanLine { section: string; text: string }

type Answer = string | string[] | number | undefined | null;
const answered = (v: Answer) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** Lower-case the first letter unless the word looks like an acronym (HIV, BP). */
const lcFirst = (s: string) => (s.length > 1 && /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const ucFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** "a, b and c" */
export function listJoin(items: string[]): string {
  const xs = items.filter(Boolean);
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

function answerLines(qs: Question[], answers: Record<string, any> | undefined): string[] {
  if (!answers) return [];
  return qs.filter(q => isVisible(q, answers) && answered(answers[q.id])).flatMap(q => {
    const v = answers[q.id];
    if (q.type === 'wound_rows') {
      const w = woundRowsForPrint(v, answers);
      return w ? [`${lcFirst(q.label)}: ${w}`] : [];
    }
    return [`${lcFirst(q.label)}: ${Array.isArray(v) ? v.join(', ') : v}${q.unit ? ` ${q.unit}` : ''}`];
  });
}

// ── Who ────────────────────────────────────────────────────────────────────

/** "2-year-old", "18-month-old", "under-1-month-old"; null when not recorded. */
export function ageDescriptor(ctx: PatientContext): string | null {
  const y = ctx.ageYears, m = ctx.ageMonths;
  if ((y == null || y < 2) && m != null && m >= 0) return m < 1 ? 'under-1-month-old' : `${m}-month-old`;
  if (y != null && y >= 0) return `${y}-year-old`;
  return null;
}

const sexWord = (sex?: string | null) => {
  const s = (sex || '').toLowerCase();
  return s.startsWith('m') ? 'male' : s.startsWith('f') ? 'female' : null;
};

/** "A 2-year-old male", "An 8-year-old patient (sex not recorded)", "A female patient of unrecorded age". */
export function patientPhrase(ctx: PatientContext = {}): string {
  const age = ageDescriptor(ctx);
  const sex = sexWord(ctx.sex);
  const article = (w: string) => (/^(8|11-|18-|under)/.test(w) ? 'An' : 'A');
  if (age && sex) return `${article(age)} ${age} ${sex}`;
  if (age) return `${article(age)} ${age} patient (sex not recorded)`;
  if (sex) return `A ${sex} patient of unrecorded age`;
  return 'A patient of unrecorded age (sex not recorded)';
}

const INFORMANT: Record<string, string> = {
  patient: 'the patient', relative: 'a relative', 'carer / guardian': 'a carer / guardian', 'referral letter': 'the referral letter',
  'old records': 'old records', interpreter: 'the patient through an interpreter',
};

// ── Facts ──────────────────────────────────────────────────────────────────

export interface ClerkingFacts {
  kind: 'initial';
  /** Age and sex only, phrased: "A 2-year-old male". */
  patient: { age: string | null; sex: string | null; description: string };
  informant: string | null;
  reliability: string | null;
  complaints: Array<{ complaint: string; duration: string | null; features: string[] }>;
  /** Patient-level and combination answers, stated once for all the complaints (smart clerking). */
  patientFactors?: string[];
  systemsReview: { positive: string[]; negative: string[] };
  pastMedical: { conditions: string[]; denies: string[]; unknown: string[]; other: string | null };
  pastSurgical: string[];
  drugs: { status: 'none' | 'unknown' | 'documented' | null; medicines: string[]; highRisk: string[] };
  allergies: { status: 'nkda' | 'has_allergies' | 'unable' | 'not_recorded'; items: string[] };
  gynaecological: string[];
  family: string[];
  social: string[];
  /** A child under 16: birth, immunisation, growth, development, feeding (paediatric add-on). */
  child?: string[];
  vitals: string[];
  examination: Array<{ section: string; findings: string[] }>;
  redFlags: string[];
  impression: string | null;
  problems: string[];
  plan: { investigations: string[]; treatment: string[]; referrals: string[]; followUp: string[] };
  /** Caprini / Braden scored in the clerking ("Caprini 4 (moderate VTE risk)"). */
  risk?: string[];
}

export interface ClerkingSummaryInput {
  ctx: PatientContext;
  data: ClerkingData;
  suggestions?: Suggestion[];
  /** Lines of the APPROVED clerking treatment plan, when there is one. */
  planLines?: SummaryPlanLine[];
}

/** Caprini / Braden phrases, only when the clerking scored them (no key otherwise). */
function riskFacts(rs: ClerkingData['riskScores'], ageYears: number | null | undefined): { risk?: string[] } {
  if (!rs) return {};
  const risk = riskSummary({ rs, ageYears: rs.ageYears ?? ageYears }).phrases;
  return risk.length ? { risk } : {};
}

const acceptedOf = (suggestions: Suggestion[] = [], kind: Suggestion['kind']) =>
  suggestions.filter(s => s && s.kind === kind && s.decision === 'accepted').map(s => clean(s.edited || s.text)).filter(Boolean);

const dedupe = (xs: string[]) => {
  const seen = new Set<string>();
  return xs.filter(x => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
};

function planFacts(suggestions: Suggestion[] | undefined, lines: SummaryPlanLine[] = []) {
  const of = (...sections: string[]) => lines.filter(l => sections.includes(l.section)).map(l => clean(l.text)).filter(Boolean);
  return {
    investigations: dedupe([...acceptedOf(suggestions, 'investigation'), ...of('investigations')]),
    treatment: dedupe([...acceptedOf(suggestions, 'treatment'), ...of('medications', 'procedures', 'nutrition', 'counselling', 'monitoring')]),
    referrals: dedupe(of('referrals')),
    followUp: dedupe(of('follow_up')),
  };
}

function vitalsFacts(vitals: Record<string, number | string> = {}): string[] {
  const v = vitals as Record<string, Answer>;
  const out: string[] = [];
  const has = (id: string) => answered(v[id]);
  for (const x of VITALS) {
    if (x.id === 'bp_diastolic' || !has(x.id)) continue;
    if (x.id === 'bp_systolic') { out.push(`BP ${v.bp_systolic}${has('bp_diastolic') ? `/${v.bp_diastolic}` : ' systolic'} mmHg`); continue; }
    out.push(`${x.id === 'spo2' ? 'SpO₂' : lcFirst(x.label)} ${v[x.id]}${x.unit.startsWith('/') || x.unit === '%' ? '' : ' '}${x.unit}`);
  }
  if (!has('bp_systolic') && has('bp_diastolic')) out.push(`BP diastolic ${v.bp_diastolic} mmHg`);
  out.push(...answerLines(VITALS_CONTEXT, v as Record<string, any>));
  return out;
}

function examFacts(exam: ClerkingData['exam'] = {}): Array<{ section: string; findings: string[] }> {
  return Object.entries(exam)
    .filter(([key]) => examSectionOf(key))
    .map(([key, ans]) => {
      const findings = answerLines(examSectionOf(key)!.questions, ans);
      if (answered(ans?.other_findings as Answer)) findings.push(clean(ans.other_findings));
      return { section: examCopyTitle(key, undefined, ans), findings };
    })
    .filter(s => s.findings.length);
}

/** The answered patient-level and combination questions, once ("diabetes control: HbA1c over 9%"). No key when none. */
function patientFactorFacts(complaints: ClerkingData['complaints'], vitals?: Record<string, unknown> | null): { patientFactors?: string[] } {
  const lines = sharedSections(complaints, vitals).flatMap(s => answerLines(s.questions, s.answers));
  return lines.length ? { patientFactors: dedupe(lines) } : {};
}

/** What was documented in an initial clerking, item by item. */
export function clerkingFacts({ ctx, data, suggestions = [], planLines }: ClerkingSummaryInput): ClerkingFacts {
  const h = data.history || {};
  const pmh = h.pmh || {};
  const ros = h.ros || {};
  const bmi = bmiOf(data);
  const status = data.allergyStatus;
  return {
    kind: 'initial',
    patient: { age: ageDescriptor(ctx), sex: sexWord(ctx.sex), description: patientPhrase(ctx) },
    informant: clean(data.source?.informant) || null,
    reliability: clean(data.source?.reliability) || null,
    complaints: (data.complaints || []).map(c => {
      const features = questionsForComplaint(c).flatMap(m => answerLines(m.questions, c.answers));
      if (answered(c.answers?.free_text as Answer)) features.push(`in the patient's words: "${clean(c.answers.free_text)}"`);
      // Treatment so far (who operated is left out: these facts may go to Claude).
      features.push(...priorTreatmentLines(c.priorTreatment, { withBy: false }).map(lcFirst));
      return { complaint: clean(c.label), duration: formatDuration(c.duration), features: dedupe(features) };
    }),
    ...patientFactorFacts(data.complaints || [], data.vitals),
    systemsReview: {
      positive: Object.entries(ros).filter(([, v]) => v === 'present').map(([k]) => lcFirst(k)),
      negative: Object.entries(ros).filter(([, v]) => v === 'absent').map(([k]) => lcFirst(k)),
    },
    pastMedical: {
      conditions: COMORBIDITIES.filter(c => pmh[c.id]?.status === 'Yes').map(c => {
        const d = answerLines(c.details || [], pmh[c.id]);
        return `${lcFirst(c.label)}${d.length ? ` (${d.join('; ')})` : ''}`;
      }),
      denies: COMORBIDITIES.filter(c => pmh[c.id]?.status === 'No').map(c => lcFirst(c.label)),
      unknown: COMORBIDITIES.filter(c => pmh[c.id]?.status === 'Unknown').map(c => lcFirst(c.label)),
      other: clean(pmh.other) || null,
    },
    pastSurgical: answerLines(PSH_QUESTIONS, h.psh),
    drugs: {
      status: data.medicationStatus ?? null,
      medicines: (data.medications || []).filter(m => clean(m.name)).map(m =>
        `${[m.name, m.dose, m.route, m.frequency].map(clean).filter(Boolean).join(' ')}${m.indication ? ` for ${clean(m.indication)}` : ''}${m.adherence ? ` (${lcFirst(clean(m.adherence))})` : ''}`),
      highRisk: (h.drug_high_risk || []).map((x: string) => clean(x)).filter(Boolean),
    },
    allergies: {
      status: status === 'nkda' || status === 'has_allergies' || status === 'unable' ? status : 'not_recorded',
      items: status === 'has_allergies'
        ? (data.allergies || []).map(a => `${clean(a.substance) || 'unnamed substance'}${[a.reaction, a.severity, a.certainty].filter(Boolean).length ? ` (${[a.reaction, a.severity, a.certainty].filter(Boolean).map(x => lcFirst(clean(x))).join(', ')})` : ''}`)
        : [],
    },
    gynaecological: showGynaecology(ctx) ? answerLines(GYN_QUESTIONS, h.gyn) : [],
    family: answerLines(FAMILY_QUESTIONS, h.family),
    social: answerLines(SOCIAL_QUESTIONS, h.social),
    child: answerLines(childHistoryQuestions(ctx), h.paediatric),
    vitals: [...vitalsFacts(data.vitals), ...(bmi ? [`BMI ${bmi.toFixed(1)} kg/m²`] : [])],
    examination: examFacts(data.exam),
    redFlags: redFlags(data, ctx).map(f => clean(f.text)),
    impression: clean(data.impression) || null,
    problems: acceptedOf(suggestions, 'differential'),
    plan: planFacts(suggestions, planLines),
    ...riskFacts(data.riskScores, ctx.ageYears),
  };
}

// ── Prose ──────────────────────────────────────────────────────────────────

function complaintPhrase(c: { complaint: string; duration: string | null }) {
  return `${lcFirst(c.complaint)} ${c.duration ? `for ${c.duration}` : '(duration not recorded)'}`;
}

function examParagraph(vitals: string[], exam: Array<{ section: string; findings: string[] }>, flags: string[]): string {
  const s: string[] = [];
  if (vitals.length) s.push(`On examination, the vital signs were ${listJoin(vitals)}.`);
  for (const e of exam) s.push(`${e.section}: ${e.findings.join('; ')}.`);
  if (s.length && !vitals.length) s[0] = `On examination — ${s[0]}`;
  if (flags.length) s.push(`Red flags: ${flags.map(lcFirst).join('; ')}.`);
  return s.join(' ');
}

function planParagraph(plan: ClerkingFacts['plan']): string {
  const s: string[] = [];
  if (plan.investigations.length) s.push(`Key investigations: ${plan.investigations.join('; ')}.`);
  if (plan.treatment.length) s.push(`Treatment: ${plan.treatment.join('; ')}.`);
  if (plan.referrals.length) s.push(`Referrals: ${plan.referrals.join('; ')}.`);
  if (plan.followUp.length) s.push(`Follow-up: ${plan.followUp.join('; ')}.`);
  return s.length ? `The agreed plan is as follows. ${s.join(' ')}` : '';
}

export function renderClerkingFacts(f: ClerkingFacts): string {
  const paras: string[] = [];
  const who = f.patient.description;

  // 1 — presentation
  const p1: string[] = [];
  p1.push(f.complaints.length
    ? `${who} presented with ${listJoin(f.complaints.map(complaintPhrase))}.`
    : `${who} was clerked; no presenting complaint was documented.`);
  if (f.informant) {
    const src = INFORMANT[f.informant.toLowerCase()] || lcFirst(f.informant);
    p1.push(`The history was obtained from ${src}${f.reliability ? ` and was considered ${lcFirst(f.reliability)}` : ''}.`);
  } else if (f.reliability) p1.push(`The history was considered ${lcFirst(f.reliability)}.`);
  for (const c of f.complaints) if (c.features.length) p1.push(`${ucFirst(lcFirst(c.complaint))} — ${c.features.join('; ')}.`);
  if (f.patientFactors?.length) p1.push(`Relevant to ${f.complaints.length > 1 ? 'all the complaints' : 'the presentation'}: ${f.patientFactors.join('; ')}.`);
  const { positive, negative } = f.systemsReview;
  if (positive.length || negative.length) {
    p1.push(`On systems review${positive.length ? ` there was ${listJoin(positive)}` : ''}${positive.length && negative.length ? ';' : ''}${negative.length ? ` ${listJoin(negative)} ${negative.length === 1 ? 'was' : 'were'} denied` : ''}.`);
  }
  paras.push(p1.join(' '));

  // 2 — background
  const p2: string[] = [];
  const pm = f.pastMedical;
  if (pm.conditions.length) p2.push(`Past medical history includes ${listJoin(pm.conditions)}.`);
  if (pm.denies.length) p2.push(`There is no history of ${listJoin(pm.denies)}.`);
  if (pm.unknown.length) p2.push(`It is not known whether there is ${listJoin(pm.unknown)}.`);
  if (pm.other) p2.push(`Other medical history: ${stop(pm.other)}`);
  if (f.pastSurgical.length) p2.push(`Surgical history — ${f.pastSurgical.join('; ')}.`);
  if (f.drugs.medicines.length) p2.push(`Current medicines: ${f.drugs.medicines.join('; ')}.`);
  else if (f.drugs.status === 'none') p2.push('No regular medicines.');
  else if (f.drugs.status === 'unknown') p2.push('The medication history is not known.');
  if (f.drugs.highRisk.length) p2.push(`High-risk medicines: ${f.drugs.highRisk.join('; ')}.`);
  if (f.allergies.status === 'nkda') p2.push('No known drug allergies.');
  else if (f.allergies.status === 'has_allergies') p2.push(`Allergies: ${f.allergies.items.join('; ') || 'documented but not named'}.`);
  else if (f.allergies.status === 'unable') p2.push('An allergy history could not be obtained.');
  else p2.push('Allergy status was not recorded.');
  if (f.gynaecological.length) p2.push(`Gynaecological history — ${f.gynaecological.join('; ')}.`);
  if (f.family.length) p2.push(`Family history — ${f.family.join('; ')}.`);
  if (f.social.length) p2.push(`Social history — ${f.social.join('; ')}.`);
  if (f.child?.length) p2.push(`Child history — ${f.child.join('; ')}.`);
  paras.push(p2.join(' '));

  // 3 — examination
  paras.push(examParagraph(f.vitals, f.examination, f.redFlags));

  // 4 — impression and problems
  const p4: string[] = [];
  if (f.impression) p4.push(`Impression: ${stop(f.impression)}`);
  if (f.problems.length) p4.push(`Problem list: ${f.problems.map((p, i) => `(${i + 1}) ${p}`).join('; ')}.`);
  if (f.risk?.length) p4.push(`Risk assessments: ${f.risk.join('; ')}.`);
  paras.push(p4.join(' '));

  // 5 — plan
  paras.push(planParagraph(f.plan));

  return paras.filter(p => p.trim()).join('\n\n');
}

/** The app summary of an initial clerking. */
export function summariseClerking(input: ClerkingSummaryInput): string {
  return renderClerkingFacts(clerkingFacts(input));
}

// ── Follow-up ──────────────────────────────────────────────────────────────

export interface FollowUpFacts {
  kind: 'follow_up';
  patient: { age: string | null; sex: string | null; description: string } | null;
  intervalHistory: string | null;
  newComplaints: Array<{ complaint: string; duration: string | null; features: string[] }>;
  problems: Array<{ problem: string; response: string; note: string | null }>;
  notReviewed: string[];
  vitals: string[];
  examination: Array<{ section: string; findings: string[] }>;
  planChanges: Array<{ item: string; status: string; note: string | null }>;
  /** Per condition: the measurements with their change, and complications found. */
  conditions?: Array<{ condition: string; changes: string[]; complications: string[] }>;
  redFlags?: string[];
  nextReview?: string | null;
  newProblems: string[];
  impression: string | null;
  plan: ClerkingFacts['plan'];
  risk?: string[];
}

export interface FollowUpSummaryInput {
  ctx?: PatientContext | null;
  data: FollowUpData;
  suggestions?: Suggestion[];
  planLines?: SummaryPlanLine[];
}

const RESPONSE_PHRASE: Record<string, string> = {
  improved: 'has improved', unchanged: 'is unchanged', worse: 'has worsened', resolved: 'has resolved', ruled_out: 'has been ruled out',
};
const PLAN_PHRASE: Record<string, string> = { done: 'completed', in_progress: 'in progress', not_done: 'not done', stopped: 'stopped' };

export function followUpFacts({ ctx, data, suggestions = [], planLines }: FollowUpSummaryInput): FollowUpFacts {
  return {
    kind: 'follow_up',
    patient: ctx && (ageDescriptor(ctx) || sexWord(ctx.sex)) ? { age: ageDescriptor(ctx), sex: sexWord(ctx.sex), description: patientPhrase(ctx) } : null,
    intervalHistory: clean(data.symptoms) || null,
    newComplaints: (data.newComplaints || []).map((c, i) => ({
      complaint: clean(c.label), duration: formatDuration(c.duration),
      // Patient-level answers are stated once, with the first new complaint.
      features: dedupe([...questionsForComplaint(c).flatMap(m => answerLines(m.questions, c.answers)), ...(i === 0 ? patientFactorFacts(data.newComplaints, data.vitals).patientFactors ?? [] : [])]),
    })),
    problems: (data.problems || []).filter(p => RESPONSE_PHRASE[p.status]).map(p => ({ problem: clean(p.label), response: p.status, note: clean(p.note) || null })),
    notReviewed: (data.problems || []).filter(p => !RESPONSE_PHRASE[p.status]).map(p => clean(p.label)),
    vitals: vitalsFacts(data.vitals),
    examination: examFacts(data.exam),
    planChanges: (data.plan || []).filter(p => PLAN_PHRASE[p.status]).map(p => ({ item: clean(p.text), status: p.status, note: clean(p.note) || null })),
    conditions: (data.conditions || []).map(r => ({
      condition: clean(r.label),
      changes: conditionChangeLines(r, data.visitAt || new Date().toISOString()),
      complications: [
        ...positiveComplications(r).map(p => `${lcFirst(p.complication.name)} (${p.signs.map(lcFirst).join('; ')})`),
        ...(r.newComplications || []).filter(n => clean(n.name)).map(n => `${lcFirst(clean(n.name))} (${n.severity}, not anticipated)`),
      ],
    })).filter(c => c.changes.length || c.complications.length),
    redFlags: complicationFlags(data).map(f => clean(f.text)),
    nextReview: data.nextReview ? `in ${data.nextReview.days} days (${data.nextReview.date})` : null,
    newProblems: acceptedOf(suggestions, 'differential'),
    impression: clean(data.impression) || null,
    plan: planFacts(suggestions, planLines),
    ...riskFacts(data.riskScores, ctx?.ageYears),
  };
}

export function renderFollowUpFacts(f: FollowUpFacts): string {
  const paras: string[] = [];
  const p1: string[] = [];
  p1.push(f.patient ? `Follow-up review of ${f.patient.description.replace(/^An? /, m => m.toLowerCase())}.` : 'Follow-up review.');
  if (f.intervalHistory) p1.push(`Interval history: ${stop(f.intervalHistory)}`);
  if (f.newComplaints.length) {
    p1.push(`New since the last review: ${listJoin(f.newComplaints.map(complaintPhrase))}.`);
    for (const c of f.newComplaints) if (c.features.length) p1.push(`${ucFirst(lcFirst(c.complaint))} — ${c.features.join('; ')}.`);
  }
  paras.push(p1.join(' '));

  const p2: string[] = f.problems.map(p => `${ucFirst(p.problem)} ${RESPONSE_PHRASE[p.response]}${p.note ? ` (${p.note.replace(/\.$/, '')})` : ''}.`);
  if (f.notReviewed.length) p2.push(`Not reviewed at this visit: ${listJoin(f.notReviewed)}.`);
  paras.push(p2.join(' '));

  paras.push(examParagraph(f.vitals, f.examination, f.redFlags ?? []));

  const p3: string[] = [];
  for (const c of f.conditions ?? []) {
    if (c.changes.length) p3.push(`${ucFirst(c.condition)}: ${c.changes.join('; ')}.`);
    if (c.complications.length) p3.push(`Complications found: ${c.complications.join('; ')}.`);
  }
  if (f.nextReview) p3.push(`Next review ${f.nextReview}.`);
  if (f.risk?.length) p3.push(`Risk assessments: ${f.risk.join('; ')}.`);
  paras.push(p3.join(' '));

  const p4: string[] = [];
  if (f.planChanges.length) p4.push(`Plan progress: ${f.planChanges.map(c => `${c.item} — ${PLAN_PHRASE[c.status]}${c.note ? ` (${c.note.replace(/\.$/, '')})` : ''}`).join('; ')}.`);
  if (f.newProblems.length) p4.push(`New problems: ${f.newProblems.join('; ')}.`);
  if (f.impression) p4.push(`Impression and plan: ${stop(f.impression)}`);
  const plan = planParagraph(f.plan);
  if (plan) p4.push(plan.replace('The agreed plan is as follows.', 'Added to the plan:'));
  paras.push(p4.join(' '));

  return paras.filter(p => p.trim()).join('\n\n');
}

/** The app summary of a follow-up encounter. */
export function summariseFollowUp(input: FollowUpSummaryInput): string {
  return renderFollowUpFacts(followUpFacts(input));
}

// ── Either kind ────────────────────────────────────────────────────────────

/** The facts of a stored clerking, initial or follow-up. */
export function factsForClerking(c: Pick<StructuredClerking, 'kind' | 'data' | 'suggestions'>, ctx: PatientContext, planLines?: SummaryPlanLine[]): ClerkingFacts | FollowUpFacts {
  return c.kind === 'follow_up'
    ? followUpFacts({ ctx, data: c.data as FollowUpData, suggestions: c.suggestions, planLines })
    : clerkingFacts({ ctx, data: c.data as ClerkingData, suggestions: c.suggestions, planLines });
}

export function renderFacts(f: ClerkingFacts | FollowUpFacts): string {
  return f.kind === 'follow_up' ? renderFollowUpFacts(f) : renderClerkingFacts(f);
}

/** A fresh app-written summary, ready to store on the clerking. */
export function appSummary(c: Pick<StructuredClerking, 'kind' | 'data' | 'suggestions'>, ctx: PatientContext, by: string | undefined, at: string, planLines?: SummaryPlanLine[]): ProseSummary {
  return { text: renderFacts(factsForClerking(c, ctx, planLines)), source: 'app', edited: false, at, by };
}

/** The note as copied or printed: the summary (when there is one) on top. */
export function noteWithSummary(narrative: string, summary?: Pick<ProseSummary, 'text'> | null): string {
  const text = clean(summary?.text) ? String(summary!.text).trim() : '';
  return text ? `SUMMARY\n${text}\n\n${narrative}` : narrative;
}
