/**
 * The Medical Scribe's Claude engine. It builds on the App analysis rather
 * than replacing it:
 *
 *   1. a DE-IDENTIFIED payload: age and sex, the setting, the structured facts,
 *      the vital-signs series and the laboratory series with units and
 *      reference ranges — all on RELATIVE times ("day 2 08:00") — the
 *      medicines, problems and wounds, AND the full App analysis. No name,
 *      hospital number, phone, email, address or date of birth by
 *      construction; then deidentifyText with the patient's own identifiers as
 *      a safety net;
 *   2. JSON mode with the CaseAnalysis shape documented in the prompt;
 *   3. strict validation; malformed items are dropped and a reply without the
 *      essentials is rejected — the App analysis is then returned unchanged
 *      with the reason;
 *   4. the App's critical alerts are never lost: any Claude left out is merged
 *      back, marked "from App rules".
 *
 * The data tables (vital-signs rows, laboratory rows), the snapshot and the
 * sources always come from the App: they are the record, not an opinion.
 */
import { aiFailureReason, proxyChat, type ProxyChatArgs } from '../../../../services/aiProxy';
import { deidentifyText } from '../../clerking/aiSuggestions';
import { parseJsonObject } from '../../clerkingPlan/aiPlan';
import { SEVERITY_ORDER, severityRank } from '../../../clinician-assistant/services/engine/types';
import { VITAL_ORDER, vitalValue, setTime } from './vitalsTrend';
import { allSeries, buildSeries } from '../../../results/series';
import { labRequestsAsInvestigations } from '../../../clinician-assistant/services/recordExtraction';
import type { Patient } from '../../../../types';
import type {
  CaseAlert, CaseAnalysis, CaseCorrelation, CaseDifferential, CaseItem, CaseProblem, CaseRecord, Recommendations, Severity,
} from './types';

const DAY = 24 * 3600_000;

export const SCRIBE_SYSTEM_PROMPT = `You are a senior consultant physician and surgeon (plastic and reconstructive surgery, general surgery and internal medicine) in a private practice in Enugu, Nigeria, writing a CRITICAL CASE ANALYSIS of one patient for the treating team.

You receive de-identified JSON: age and sex, the care setting, the documented facts (complaints, problems, comorbidities present and explicitly absent, red flags, allergies, medicines, wounds, operations), every vital-signs set and every laboratory value on RELATIVE times ("day 0" is the first day in the data; "day 3 08:00"), with units and reference ranges, and "app_analysis": the analysis the app's deterministic rules produced (critical alerts, problems, vital-sign and laboratory interpretation, cross-domain correlations, differentials, recommendations, data gaps, assumptions).

Your task:
- Interpret the symptoms and signs, the laboratory results and the vital-sign TRENDS TOGETHER, as a consultant would at the bedside: what is happening to this patient, how fast, and what will happen next if nothing changes.
- CHALLENGE OR CONFIRM each App finding. Where you disagree, say so and why in "uncertainty". Keep every App critical alert that the data supports; if you think one is wrong, keep it and explain in "uncertainty" — do not silently drop it.
- PRIORITISE life-threatening problems first (airway, breathing, circulation, sepsis, bleeding, hyperkalaemia, hypoglycaemia, AKI).
- NEVER invent a value, examination finding, history, result, diagnosis or treatment that is not in the payload. Quote the values and relative times you rely on in "evidence". If something important is missing, list it in "data_gaps" and say how it would change the assessment in "uncertainty".
- Recommendations must be specific and actionable, appropriate to a Nigerian private practice: name the test or action, how urgently, and the cheaper or more available option where it matters (e.g. malaria RDT, capillary glucose, urine dipstick, plain X-ray before MRI); patients usually pay out of pocket. They are suggestions for the clinician, not orders. Do not give drug doses unless the dose is already in the medicines list; write "per local protocol" instead.
- Plain clinical British English; concise; decisive but honest about uncertainty. No markdown.

Severity is one of: "normal", "minor", "moderate", "significant", "critical", "life-threatening".

Reply ONLY with a JSON object with exactly these keys:
{
  "headline": string (one sentence: the clinical bottom line),
  "overall_severity": severity,
  "critical_alerts": [{"title": string, "detail": string, "severity": severity, "evidence": [string]}],
  "problems": [{"title": string, "status": string, "trajectory": "improving"|"worsening"|"stable"|"unknown", "evidence": [string]}],
  "symptoms_and_signs": [{"text": string, "evidence": [string]}],
  "vitals_interpretation": [{"text": string, "evidence": [string], "severity": severity}],
  "labs_interpretation": [{"text": string, "evidence": [string], "severity": severity}],
  "correlations": [{"title": string, "severity": severity, "narrative": string, "evidence": [string], "basis": string, "actions": [string]}],
  "differentials": [{"diagnosis": string, "likelihood": "likely"|"possible"|"less likely", "for": [string], "against": [string], "undocumented": [string], "dangerous": boolean}],
  "recommendations": {"immediate": [string], "investigations": [string], "management": [string], "monitoring": [string], "referrals": [string]},
  "data_gaps": [string],
  "assumptions": [string],
  "uncertainty": [string]
}`;

// ── De-identification ───────────────────────────────────────────────────

/** Everything that identifies the patient, for the safety-net scrub. */
export function caseIdentifiers(p?: Partial<Patient> | null): string[] {
  if (!p) return [];
  return [p.firstName, p.lastName, p.middleName, p.hospitalNumber, p.phone, p.alternatePhone, p.email,
    p.nextOfKin?.name, p.nextOfKin?.phone]
    .map(v => String(v || '').trim())
    .filter(v => v.length >= 2);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Formats a date of birth might be written in. */
function dobForms(dob: unknown): string[] {
  const d = new Date(dob as string);
  if (!dob || Number.isNaN(d.getTime())) return [];
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  const mon = d.toLocaleString('en-GB', { month: 'short' });
  const month = d.toLocaleString('en-GB', { month: 'long' });
  return [`${y}-${pad(m)}-${pad(day)}`, `${pad(day)}/${pad(m)}/${y}`, `${day}/${m}/${y}`, `${day} ${mon} ${y}`, `${day} ${month} ${y}`, d.toISOString()];
}

/** Remove the patient's identifiers, address and date of birth, then anything identifier-shaped. */
export function scrubCaseText(text: string, p?: Partial<Patient> | null): string {
  let out = text;
  if (p) {
    for (const a of [p.address, p.nextOfKin?.address].map(v => String(v || '').trim()).filter(v => v.length >= 4)) {
      out = out.replace(new RegExp(escapeRe(a), 'gi'), '[ADDRESS]');
    }
    for (const f of dobForms(p.dateOfBirth)) out = out.replace(new RegExp(escapeRe(f), 'gi'), '[DOB]');
  }
  return deidentifyText(out, caseIdentifiers(p));
}

// ── Relative time ───────────────────────────────────────────────────────

const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const hhmm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function relativeTime(t: number, day0: number): string {
  return `day ${Math.round((startOfDay(t) - day0) / DAY)} ${hhmm(t)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Replace the absolute dates the App analysis writes ("2 Dec 08:00",
 * "2 Dec 2026") with relative days, so the payload carries no calendar dates.
 */
export function relativiseText(text: string, day0: number, now: Date): string {
  const yearOf = (mi: number) => { const y = now.getFullYear(); return mi > now.getMonth() + 1 ? y - 1 : y; };
  return text
    .replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})\b/g, (_m, d, mon, y) => relativeTime(new Date(Number(y), MONTHS.indexOf(mon), Number(d)).getTime(), day0).replace(/ 00:00$/, ''))
    .replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{2}):(\d{2})\b/g, (_m, d, mon, h, mi) => {
      const m = MONTHS.indexOf(mon);
      return relativeTime(new Date(yearOf(m), m, Number(d), Number(h), Number(mi)).getTime(), day0);
    })
    .replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (_m, d, mon) => {
      const m = MONTHS.indexOf(mon);
      return relativeTime(new Date(yearOf(m), m, Number(d)).getTime(), day0).replace(/ 00:00$/, '');
    })
    .replace(/\b\d{4}-\d{2}-\d{2}T[\d:.]+Z\b/g, iso => relativeTime(new Date(iso).getTime(), day0));
}

// ── Payload ─────────────────────────────────────────────────────────────

/** Day 0: the admission day when admitted, else the first day in the data. */
export function dayZero(record: CaseRecord): number {
  const active = (record.sources.admissions || []).find(a => a.status === 'active');
  const times: number[] = [];
  if (active) times.push(new Date(active.admissionDate).getTime());
  else {
    record.vitals.forEach(v => { const t = setTime(v); if (t != null) times.push(t); });
    allSeries(buildSeries([...(record.investigations || []), ...labRequestsAsInvestigations(record.labRequests)])).forEach(s => s.points.forEach(p => times.push(p.t)));
  }
  const ok = times.filter(Number.isFinite);
  return startOfDay(ok.length ? Math.min(...ok) : record.now.getTime());
}

export function buildCasePayload(record: CaseRecord, app: CaseAnalysis) {
  const day0 = dayZero(record);
  const rel = (t: number) => relativeTime(t, day0);
  const R = (s: string) => relativiseText(s, day0, record.now);
  const Rl = (xs: string[]) => xs.map(R);
  const sets = record.vitals.slice(-60).map(v => {
    const t = setTime(v);
    const row: Record<string, string | number> = { time: t != null ? rel(t) : 'unknown' };
    for (const k of VITAL_ORDER) { const x = vitalValue(v, k); if (x != null) row[k] = x; }
    return row;
  });
  const series = allSeries(buildSeries([...(record.investigations || []), ...labRequestsAsInvestigations(record.labRequests)]));
  const range = (r?: { low?: number; high?: number }) => (r ? `${r.low ?? ''}${r.low != null && r.high != null ? '-' : r.high != null ? '<' : '>'}${r.high ?? ''}` : null);
  const items = (xs: CaseItem[]) => xs.map(x => ({ text: R(x.text), evidence: Rl(x.evidence), severity: x.severity }));
  return {
    setting: 'Private plastic and reconstructive surgery practice, Enugu, Nigeria; laboratory and imaging available but paid for by the patient; no guaranteed ICU bed.',
    patient: {
      age_years: app.snapshot.ageYears, sex: app.snapshot.sex, paediatric: app.snapshot.paediatric,
      care_setting: app.snapshot.admitted ? R(app.snapshot.setting.replace(/\(since [^)]*\)/, '').trim()) : 'outpatient',
    },
    allergies: app.snapshot.allergies,
    medications: app.snapshot.medications,
    problems: app.problems.map(p => ({ title: p.title, status: p.status, trajectory: p.trajectory })),
    complaints: app.symptomsAndSigns.complaints,
    red_flags: app.symptomsAndSigns.redFlags,
    conditions_present: app.symptomsAndSigns.present,
    conditions_absent: app.symptomsAndSigns.absent,
    wounds: app.snapshot.wounds,
    operations: (record.sources.surgeries || []).map(s => {
      const t = new Date((s.actualEndTime || s.scheduledDate) as Date).getTime();
      return { procedure: s.procedureName, status: s.status, when: Number.isFinite(t) ? rel(t) : 'unknown' };
    }),
    vital_signs: sets,
    laboratory: series.filter(s => s.points.length).slice(0, 50).map(s => ({
      test: s.label, unit: s.unit || null, reference_range: range(s.range),
      values: s.points.slice(-8).map(p => ({ time: rel(p.t), value: `${p.comparator ?? ''}${p.value}`, flag: p.flag && p.flag !== 'normal' ? p.flag : undefined })),
    })),
    app_analysis: {
      headline: R(app.headline), overall_severity: app.overallSeverity,
      critical_alerts: app.criticalAlerts.map(a => ({ title: R(a.title), detail: R(a.detail), severity: a.severity, evidence: Rl(a.evidence) })),
      vitals_interpretation: items(app.vitals.statements), scores: items(app.vitals.scores),
      labs_interpretation: items(app.labs.statements), lab_engine_impression: Rl(app.labs.impression),
      correlations: app.correlations.map(c => ({ title: c.title, severity: c.severity, narrative: R(c.narrative), evidence: Rl(c.evidence), basis: c.basis, actions: c.actions })),
      differentials: app.differentials,
      recommendations: app.recommendations,
      data_gaps: Rl(app.dataGaps), assumptions: app.assumptions,
    },
  };
}

/** The prompt actually sent: the payload, scrubbed of the patient's identifiers. */
export function buildCasePrompt(record: CaseRecord, app: CaseAnalysis): string {
  const json = JSON.stringify(buildCasePayload(record, app), null, 1).slice(0, 90000);
  return scrubCaseText(`CASE (de-identified; relative times):\n${json}`, record.patient);
}

// ── Validation ──────────────────────────────────────────────────────────

const s = (v: unknown, max = 600): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const sList = (v: unknown, max = 12, len = 400): string[] => (Array.isArray(v) ? v.map(x => s(x, len)).filter((x): x is string => !!x).slice(0, max) : []);
const sev = (v: unknown): Severity | null => (typeof v === 'string' && (SEVERITY_ORDER as string[]).includes(v.trim().toLowerCase()) ? v.trim().toLowerCase() as Severity : null);
function objs<T>(v: unknown, map: (o: Record<string, unknown>) => T | null, max: number, dropped: { n: number }): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const x of v.slice(0, max)) {
    const m = x && typeof x === 'object' && !Array.isArray(x) ? map(x as Record<string, unknown>) : null;
    if (m) out.push(m); else dropped.n++;
  }
  return out;
}

export interface ClaudeCaseDraft {
  headline: string;
  overallSeverity: Severity;
  criticalAlerts: CaseAlert[];
  problems: CaseProblem[];
  symptomsAndSigns: CaseItem[];
  vitals: CaseItem[];
  labs: CaseItem[];
  correlations: CaseCorrelation[];
  differentials: CaseDifferential[];
  recommendations: Recommendations;
  dataGaps: string[];
  assumptions: string[];
  uncertainty: string[];
  dropped: number;
}

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const TRAJ = ['improving', 'worsening', 'stable', 'unknown'] as const;
const LIKE = ['likely', 'possible', 'less likely'] as const;

export function validateClaudeCase(raw: unknown): Validation<ClaudeCaseDraft> {
  const { obj: o, error } = parseJsonObject(raw);
  if (!o) return { ok: false, errors: [error!] };
  const errors: string[] = [];
  const dropped = { n: 0 };
  const headline = s(o.headline, 400);
  if (!headline) errors.push('headline is missing');
  const overall = sev(o.overall_severity);
  if (!overall) errors.push('overall_severity is missing or not a recognised severity');
  const r = o.recommendations;
  if (!r || typeof r !== 'object' || Array.isArray(r)) errors.push('recommendations is missing');
  const rr = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
  const item = (x: Record<string, unknown>): CaseItem | null => { const text = s(x.text, 700); return text ? { text, evidence: sList(x.evidence, 8, 200), severity: sev(x.severity) ?? undefined } : null; };
  const value: ClaudeCaseDraft = {
    headline: headline ?? '',
    overallSeverity: overall ?? 'normal',
    criticalAlerts: objs(o.critical_alerts, x => {
      const title = s(x.title, 200), detail = s(x.detail, 700), sv = sev(x.severity);
      return title && sv ? { title, detail: detail ?? '', severity: sv, evidence: sList(x.evidence, 8, 200), origin: 'claude' as const } : null;
    }, 12, dropped),
    problems: objs(o.problems, x => {
      const title = s(x.title, 200);
      const tr = String(x.trajectory ?? 'unknown').toLowerCase();
      return title ? { title, status: s(x.status, 120) ?? 'active', trajectory: ((TRAJ as readonly string[]).includes(tr) ? tr : 'unknown') as CaseProblem['trajectory'], evidence: sList(x.evidence, 8, 200) } : null;
    }, 15, dropped),
    symptomsAndSigns: objs(o.symptoms_and_signs, item, 15, dropped),
    vitals: objs(o.vitals_interpretation, item, 15, dropped),
    labs: objs(o.labs_interpretation, item, 20, dropped),
    correlations: objs(o.correlations, x => {
      const title = s(x.title, 200), sv = sev(x.severity), narrative = s(x.narrative, 1200);
      return title && sv && narrative ? { id: `claude:${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)}`, title, severity: sv, narrative, evidence: sList(x.evidence, 8, 200), basis: s(x.basis, 400) ?? '', actions: sList(x.actions, 8, 300) } : null;
    }, 12, dropped),
    differentials: objs(o.differentials, x => {
      const diagnosis = s(x.diagnosis, 200);
      const lk = String(x.likelihood ?? 'possible').toLowerCase();
      return diagnosis ? { diagnosis, likelihood: ((LIKE as readonly string[]).includes(lk) ? lk : 'possible') as CaseDifferential['likelihood'], for: sList(x.for, 8, 250), against: sList(x.against, 6, 250), undocumented: sList(x.undocumented, 6, 250), dangerous: x.dangerous === true } : null;
    }, 8, dropped),
    recommendations: {
      immediate: sList(rr.immediate, 12), investigations: sList(rr.investigations, 15), management: sList(rr.management, 15),
      monitoring: sList(rr.monitoring, 12), referrals: sList(rr.referrals, 10),
    },
    dataGaps: sList(o.data_gaps, 15), assumptions: sList(o.assumptions, 10), uncertainty: sList(o.uncertainty, 12, 600),
    dropped: dropped.n,
  };
  const recCount = Object.values(value.recommendations).reduce((n, xs) => n + xs.length, 0);
  if (r && typeof r === 'object' && !Array.isArray(r) && recCount === 0 && !value.criticalAlerts.length) errors.push('no recommendations were given');
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

// ── Merge ───────────────────────────────────────────────────────────────

const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 3));

/** True when a Claude alert covers an App alert (same subject in its title or detail). */
export function alertCovered(app: CaseAlert, claude: CaseAlert[]): boolean {
  const a = words(app.title);
  if (!a.size) return claude.some(c => c.title.toLowerCase() === app.title.toLowerCase());
  return claude.some(c => {
    const b = words(`${c.title} ${c.detail}`);
    const hit = [...a].filter(w => b.has(w)).length;
    return hit / a.size >= 0.5;
  });
}

/** Claude's analysis on the App's data tables, with every App critical alert kept. */
export function mergeClaudeCase(app: CaseAnalysis, d: ClaudeCaseDraft, now = new Date()): CaseAnalysis {
  const alerts: CaseAlert[] = [...d.criticalAlerts];
  for (const a of app.criticalAlerts) if (!alertCovered(a, d.criticalAlerts)) alerts.push({ ...a, origin: 'from App rules' });
  alerts.sort((x, y) => severityRank(y.severity) - severityRank(x.severity));
  const overall = [d.overallSeverity, ...alerts.map(a => a.severity)].reduce<Severity>((m, x) => (severityRank(x) > severityRank(m) ? x : m), 'normal');
  const union = (a: string[], b: string[]) => { const seen = new Set<string>(); return [...a, ...b].filter(x => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };
  return {
    ...app,
    engine: 'claude',
    generatedAt: now.toISOString(),
    headline: d.headline,
    overallSeverity: overall,
    criticalAlerts: alerts,
    problems: d.problems.length ? d.problems : app.problems,
    symptomsAndSigns: { ...app.symptomsAndSigns, statements: d.symptomsAndSigns.length ? d.symptomsAndSigns : app.symptomsAndSigns.statements },
    vitals: { ...app.vitals, statements: d.vitals.length ? d.vitals : app.vitals.statements },
    labs: { ...app.labs, statements: d.labs.length ? d.labs : app.labs.statements },
    correlations: d.correlations.length ? d.correlations : app.correlations,
    differentials: d.differentials.length ? d.differentials : app.differentials,
    recommendations: d.recommendations,
    dataGaps: union(app.dataGaps, d.dataGaps),
    assumptions: union(app.assumptions, d.assumptions),
    uncertainty: d.uncertainty,
  };
}

// ── Request ─────────────────────────────────────────────────────────────

export type ClaudeCaseResult =
  | { status: 'ok'; analysis: CaseAnalysis; dropped: number }
  | { status: 'error'; message: string; analysis: CaseAnalysis };

export async function requestClaudeCaseAnalysis(
  record: CaseRecord, appAnalysis: CaseAnalysis, chat: (a: ProxyChatArgs) => Promise<string> = proxyChat,
): Promise<ClaudeCaseResult> {
  let raw: string;
  try {
    raw = await chat({ system: SCRIBE_SYSTEM_PROMPT, prompt: buildCasePrompt(record, appAnalysis), maxTokens: 8000, responseFormat: { type: 'json_object' } });
  } catch (e) {
    return { status: 'error', message: `${aiFailureReason(e)} The App analysis is shown instead.`, analysis: appAnalysis };
  }
  if (!raw) return { status: 'error', message: 'Claude returned an empty reply. The App analysis is shown instead.', analysis: appAnalysis };
  const v = validateClaudeCase(raw);
  if (!v.ok) return { status: 'error', message: `Claude's reply was not a usable analysis (${v.errors.slice(0, 3).join('; ')}). The App analysis is shown instead.`, analysis: appAnalysis };
  return { status: 'ok', analysis: mergeClaudeCase(appAnalysis, v.value), dropped: v.value.dropped };
}

export { DAY as _DAY };
