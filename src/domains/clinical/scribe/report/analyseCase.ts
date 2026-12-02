/**
 * The Medical Scribe's App engine: an offline, deterministic critical
 * analysis of one patient's case, built from the record alone.
 *
 * It reuses the app's engines rather than re-implementing them:
 *   - clinicalFacts (complaints, problems, conditions present / absent with
 *     their evidence, allergies, medicines) and the structured clerking's
 *     ranked differentials and red flags;
 *   - vitalsTrend (ranges by age, slopes, patterns, NEWS2 / qSOFA, shock index);
 *   - the clinician-assistant laboratory engine (analyse: findings by module,
 *     six-tier severity, correlations, impression, next steps) fed with lab
 *     requests AND investigations (recordExtraction);
 *   - the results series and their interpretation (trend per analyte);
 *   - the scribe's own cross-domain rules (correlations.ts).
 *
 * Pure: the record is gathered by gather.ts. Every statement carries the
 * values and dates it came from; recommendations are suggestions for the
 * clinician, not orders.
 */
import { differenceInDays, format } from 'date-fns';
import { buildClinicalFacts, latestClerking, mentionIn, type ClinicalFacts } from '../clinicalFacts';
import { currentMedications } from '../scribeSummary';
import { rankDifferentials, redFlags as clerkingRedFlags } from '../../clerking/engine';
import { labsFromInvestigations } from '../../clerking/labs';
import type { ClerkingData } from '../../clerking/types';
import { analyse } from '../../../clinician-assistant/services/engine/analyse';
import { emptyPatient, severityRank, type PatientContext, type Severity } from '../../../clinician-assistant/services/engine/types';
import { ANALYTE_BY_KEY, describeRange } from '../../../clinician-assistant/services/engine/referenceRanges';
import { gradeValue } from '../../../clinician-assistant/services/engine/severity';
import { extractionFromRecords, labRequestsAsInvestigations, vitalsToObservations } from '../../../clinician-assistant/services/recordExtraction';
import { allSeries, buildSeries, type Series } from '../../../results/series';
import { interpretSeries, WOUND_WORDS } from '../../../results/interpret';
import { chronicityOf } from '../../../../data/woundClassification';
import { analyseVitals, fmtWhen, isPaediatric } from './vitalsTrend';
import { labView, runCaseCorrelations, type CorrelationInput } from './correlations';
import type {
  CaseAlert, CaseAnalysis, CaseCorrelation, CaseDifferential, CaseItem, CaseProblem, CaseRecord, LabRow, RangeFlag, Recommendations,
} from './types';

const DAY = 24 * 3600_000;
const SEV_ORDER: Severity[] = ['normal', 'minor', 'moderate', 'significant', 'critical', 'life-threatening'];
const maxSev = (xs: Severity[]) => xs.reduce<Severity>((a, b) => (severityRank(b) > severityRank(a) ? b : a), 'normal');
const isAlerting = (s?: Severity) => !!s && severityRank(s) >= severityRank('critical');
const uniq = (xs: string[]) => { const seen = new Set<string>(); return xs.filter(x => { const k = x.trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
const fmtDate = (d: unknown) => { const t = new Date(d as string).getTime(); return Number.isFinite(t) ? format(t, 'd MMM yyyy') : ''; };
const fmtNum = (n: number) => { const a = Math.abs(n); const s = a >= 100 ? n.toFixed(0) : a >= 10 ? n.toFixed(1) : a >= 1 ? n.toFixed(2) : n.toFixed(3); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; };

export interface AnalyseOptions { now?: Date }

/** Wounds that are still open, as the analysis describes them. */
export function activeWounds(record: CaseRecord) {
  return (record.wounds || [])
    .filter(w => w.status !== 'healed' && w.status !== 'archived')
    .map(w => {
      const chronicity = w.woundChronicity ?? chronicityOf(w.woundType);
      const label = [w.label || w.woundType || 'Wound', w.anatomicalLocation && `(${[w.bodySide, w.anatomicalLocation].filter(Boolean).join(' ')})`, chronicity && `— ${chronicity}`].filter(Boolean).join(' ');
      const text = `${w.label ?? ''} ${w.woundType ?? ''} ${w.etiology ?? ''}`;
      return { label, chronic: chronicity === 'chronic', diabeticFoot: /diabetic foot|\bDFU\b|neuropathic (foot )?ulcer/i.test(text), wound: w };
    });
}

/** An operation in the last 30 days, or one in progress. */
export function recentOperation(record: CaseRecord, now: Date): { procedure: string; at: number } | null {
  const ops = (record.sources.surgeries || [])
    .map(s => ({ s, t: new Date((s.actualEndTime || s.actualStartTime || s.scheduledDate) as Date).getTime() }))
    .filter(x => Number.isFinite(x.t) && (x.s.status === 'in-progress' || (x.s.status === 'completed' && x.t <= now.getTime() && now.getTime() - x.t <= 30 * DAY)))
    .sort((a, b) => b.t - a.t);
  return ops.length ? { procedure: ops[0].s.procedureName || 'surgery', at: ops[0].t } : null;
}

const LEG_SIGN_PATTERNS = [
  /\b(calf|leg)\s+(swelling|swollen|tenderness|tender|pain)\b/i,
  /\bswollen\s+(left|right)?\s*(leg|calf)\b/i,
  /\bunilateral\s+(leg|limb|calf)\s+(swelling|oedema|edema)\b/i,
];

/** Documented leg signs (negations respected). */
export function legSigns(record: CaseRecord, facts: ClinicalFacts): string[] {
  const texts: { t: string; src: string }[] = [];
  facts.complaints.forEach(c => texts.push({ t: c.label, src: 'Presenting complaint' }));
  const enc = record.sources.encounters || [];
  const initial = latestClerking(enc, 'initial');
  if (initial?.clerking?.narrative) texts.push({ t: initial.clerking.narrative, src: 'Clerking note' });
  for (const e of enc) if (!e.clerking) for (const t of [e.chiefComplaint, e.historyOfPresentIllness, e.notes]) if (t) texts.push({ t, src: 'Encounter note' });
  for (const r of record.sources.wardRoundEntries || []) if (r.notes) texts.push({ t: r.notes, src: 'Ward round' });
  const out: string[] = [];
  for (const { t, src } of texts) {
    if (mentionIn(t, LEG_SIGN_PATTERNS) !== 'present') continue;
    const m = LEG_SIGN_PATTERNS.map(p => p.exec(t)).find(Boolean);
    out.push(`${m ? m[0][0].toUpperCase() + m[0].slice(1) : 'Leg swelling'} — ${src}`);
  }
  return uniq(out).slice(0, 4);
}

/** The engine's PatientContext for this patient (no name or number: the analysis never needs them). */
export function engineContext(record: CaseRecord, facts: ClinicalFacts, meds: string[]): PatientContext {
  const p = record.patient;
  const latest = [...record.vitals].reverse();
  const weight = latest.find(v => (v.weight ?? 0) > 0)?.weight ?? null;
  const height = latest.find(v => (v.height ?? 0) > 0)?.height ?? null;
  const temp = latest.find(v => (v.temperature ?? 0) > 0)?.temperature;
  const has = (id: string) => facts.conditions.get(id)?.presence === 'present';
  const anticoag = meds.find(m => /\b(warfarin|heparin|enoxaparin|clexane|dalteparin|tinzaparin|fondaparinux|rivaroxaban|apixaban|dabigatran|edoxaban)\b/i.test(m));
  return {
    ...emptyPatient(),
    age: facts.age, sex: facts.sex.startsWith('m') ? 'male' : facts.sex.startsWith('f') ? 'female' : 'unspecified',
    weightKg: weight, heightCm: height,
    diagnosis: facts.problems[0]?.label ?? '',
    fever: temp != null && temp >= 38,
    plannedSurgery: (record.sources.surgeries || []).some(s => ['scheduled', 'ready_for_preanaesthetic_review', 'incomplete_preparation'].includes(String(s.status))),
    onAnticoagulant: !!anticoag, anticoagulantName: anticoag ?? '',
    pregnant: has('pregnancy'), knownCKD: has('ckd'), immunosuppressed: has('immunosuppression') || has('hiv'),
    allergies: facts.allergies.items,
    collectedAt: record.now.toISOString(),
  };
}

const flagSeverity = (f?: string): Severity => (f?.startsWith('critical') ? 'critical' : f && f !== 'normal' ? 'moderate' : 'normal');

/** Laboratory table rows (abnormal and most severe first) from the series. */
export function buildLabRows(series: Series[], ctx: PatientContext, woundPatient: boolean, now: Date) {
  const interp = interpretSeries(series, { woundPatient, now });
  const bySeries = new Map(series.map(s => [s.key, s]));
  const rows: LabRow[] = interp.readings.map(r => {
    const s = bySeries.get(r.key)!;
    const def = ANALYTE_BY_KEY[r.key];
    const sev = def ? gradeValue(def, r.latest.value, ctx, s.range).severity : flagSeverity(r.latest.flag);
    const trend = r.trend ?? (r.change ? (r.change.abs === 0 ? 'unchanged' : r.change.abs > 0 ? 'up' : 'down') : '—');
    return {
      key: r.key, label: r.label, unit: r.unit,
      latest: `${r.latest.comparator ?? ''}${fmtNum(r.latest.value)}`, at: r.latest.at,
      range: s.range ? describeRange(s.range) : '—', flag: (r.latest.flag ?? 'normal') as RangeFlag,
      severity: sev === 'normal' && r.latest.flag && r.latest.flag !== 'normal' ? flagSeverity(r.latest.flag) : sev,
      trend, text: r.text, points: s.points.map(p => ({ t: p.t, v: p.value })),
    };
  });
  rows.sort((a, b) => severityRank(b.severity) - severityRank(a.severity) || Number(b.flag !== 'normal') - Number(a.flag !== 'normal') || a.label.localeCompare(b.label));
  return { rows, interp };
}

/** True when two titles are about the same thing (half the longer words of the first appear in the second). */
export function sameSubject(a: string, b: string): boolean {
  const w = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(x => x.length >= 5));
  const x = w(a), y = w(b);
  if (!x.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  return [...x].filter(t => y.has(t)).length / x.size >= 0.5;
}

/** Which recommendation group an action line belongs to, read from its leading verb first. */
export function classifyAction(text: string): keyof Recommendations {
  const t = text.trim();
  if (/^(senior review|treat now|immediate|emergency)/i.test(t)) return 'immediate';
  if (/^(refer|involve|discuss|inform|nephrology|haematology|cardiology|microbiology|same-day|urgent .*referral|acute oncology|hepatology)/i.test(t) || /\b(referral|dietitian review)\b/i.test(t)) return 'referrals';
  if (/^(stop|withhold|hold|avoid|start|give|treat|restore|optimise|tighten|review|withdraw|debride|use|transfuse|energy|empirical|iv fluid|adjust|correct|continue|if |notify|apply|enteric|airborne|protective)/i.test(t)) return 'management';
  if (/^(hourly|daily|monitor|record|observations|recheck|capillary glucose|strict|continuous|increase the frequency|observe)/i.test(t)) return 'monitoring';
  if (/^(repeat|check|send|culture|deep tissue|blood cultures|fbc|u&e|urea|urinalysis|ultrasound|x-ray|ctpa|mri|ecg|12-lead|d-dimer|hba1c|two-level|probe|nutrition screen|examine|find the source|malaria|lactate|clotting|group|coagulation|troponin|crp|full blood count|potassium)/i.test(t)) return 'investigations';
  if (/\b(culture|ultrasound|x-ray|ctpa|mri|ecg|d-dimer|hba1c|biopsy|crossmatch)\b/i.test(t)) return 'investigations';
  if (/\b(observations|monitor|hourly|weekly|chart)\b/i.test(t)) return 'monitoring';
  return 'management';
}

const ENGINE_CATEGORY: Record<string, keyof Recommendations> = {
  Escalation: 'immediate', Investigations: 'investigations', Monitoring: 'monitoring', 'Repeat monitoring': 'monitoring',
  'Patient monitoring': 'monitoring', Referral: 'referrals', 'Medication review': 'management', 'Infection control': 'management',
};

export function analyseCase(record: CaseRecord, opts: AnalyseOptions = {}): CaseAnalysis {
  const now = opts.now ?? record.now;
  const src = record.sources;
  const patient = record.patient;

  // ── Facts ──
  const meds = currentMedications(src.prescriptions || []);
  const facts = buildClinicalFacts({
    patient, admissions: src.admissions, wardRoundEntries: src.wardRoundEntries, encounters: src.encounters,
    clinical: { problems: src.problems, planItems: src.planItems }, medicationNames: meds, now,
  });
  const ageYears = facts.age;
  const paediatric = isPaediatric(ageYears);
  const sexWord = facts.sex.startsWith('m') ? 'male' : facts.sex.startsWith('f') ? 'female' : 'sex not recorded';
  const months = Math.max(0, Math.floor((now.getTime() - new Date(patient.dateOfBirth).getTime()) / (30.44 * DAY)));
  const ageText = ageYears == null ? 'Patient of unrecorded age' : ageYears < 2 ? `${months}-month-old` : `${ageYears}-year-old`;
  const ageShort = ageYears == null ? 'Age not recorded' : ageYears < 2 ? `${months} months` : `${ageYears} years`;
  const admissions = [...(src.admissions || [])].sort((a, b) => new Date(b.admissionDate).getTime() - new Date(a.admissionDate).getTime());
  const active = admissions.find(a => a.status === 'active');
  const los = active ? differenceInDays(now, new Date(active.admissionDate)) : 0;
  const setting = active ? `Admitted — ${active.wardName}${active.bedNumber ? `, bed ${active.bedNumber}` : ''}, day ${los} (since ${fmtDate(active.admissionDate)})` : 'Outpatient';
  const wounds = activeWounds(record);
  const allergyText = facts.allergies.status === 'documented' ? facts.allergies.items.join(', ') : facts.allergies.status === 'nkda' ? 'No known drug allergy (documented)' : 'Not documented';

  // ── Vital signs ──
  const vitals = analyseVitals(record.vitals, { ageYears, now, admitted: !!active });

  // ── Laboratory ──
  const ctx = engineContext(record, facts, meds);
  const allInv = [...(record.investigations || []), ...labRequestsAsInvestigations(record.labRequests)];
  const series = allSeries(buildSeries(allInv, { sex: ctx.sex }));
  const crSeries = series.find(s => s.key === 'creatinine');
  if (crSeries && crSeries.points.length > 1) ctx.baselineCreatinine = Math.min(...crSeries.points.slice(0, -1).map(p => p.value));
  const mapped = extractionFromRecords(ctx, record.labRequests, record.investigations);
  const lastSet = record.vitals[record.vitals.length - 1];
  if (lastSet) mapped.extraction.observations.push(...vitalsToObservations(lastSet as unknown as Record<string, unknown>));
  const engine = mapped.analyteCount ? analyse(ctx, mapped.extraction, []) : null;
  const woundPatient = wounds.length > 0 || facts.problems.some(p => WOUND_WORDS.test(p.label));
  const { rows: labRows, interp } = buildLabRows(series, ctx, woundPatient, now);

  const labStatements: CaseItem[] = [];
  const latestOf = (k: string) => { const s = series.find(x => x.key === k); const p = s?.points[s.points.length - 1]; return s && p ? `${s.label} ${fmtNum(p.value)} ${s.unit} (${fmtWhen(p.t)})` : k; };
  for (const r of interp.recommendations) {
    labStatements.push({ text: `${r.title}: ${r.text}`, evidence: r.keys.map(latestOf), severity: r.severity === 'critical' ? 'critical' : r.severity === 'warning' ? 'significant' : 'minor' });
  }
  for (const r of interp.readings) {
    if (!r.trend || r.trend === 'stable') continue;
    if (r.latest.flag === 'normal' && r.trend === 'fluctuating') continue;
    labStatements.push({ text: r.text, evidence: [latestOf(r.key)], severity: flagSeverity(r.latest.flag) });
  }
  const engineFindings = engine ? engine.modules.flatMap(m => m.findings).filter(f => severityRank(f.severity) >= severityRank('moderate'))
    .sort((a, b) => severityRank(b.severity) - severityRank(a.severity)) : [];
  for (const f of engineFindings.slice(0, 10)) {
    const first = f.interpretation.split(/(?<=\.)\s/)[0];
    labStatements.push({ text: `${f.title} — ${first}`, evidence: f.basis.map(k => (ANALYTE_BY_KEY[k] ? latestOf(k) : k)), severity: f.severity });
  }

  // ── Correlations ──
  const corrInput: CorrelationInput = {
    ageYears, now, vitals, labs: labView(series), medications: meds,
    diabetic: facts.conditions.get('diabetes')?.presence === 'present',
    postOp: recentOperation(record, now),
    immobile: facts.conditions.get('immobility')?.presence === 'present',
    wounds: wounds.map(w => ({ label: w.label, chronic: w.chronic, diabeticFoot: w.diabeticFoot })),
    legSigns: legSigns(record, facts),
  };
  const correlations: CaseCorrelation[] = runCaseCorrelations(corrInput);
  // The laboratory engine's own correlations, unless one of the scribe's rules already says the same thing.
  const findingTitle = new Map((engine?.modules ?? []).flatMap(m => m.findings).map(f => [f.id, f.title]));
  for (const c of engine?.correlations ?? []) {
    if (correlations.some(x => sameSubject(c.title, x.title))) continue;
    correlations.push({ id: `lab:${c.id}`, title: c.title, severity: c.severity, narrative: c.narrative, evidence: c.contributingFindings.map(id => findingTitle.get(id) ?? id), basis: 'Laboratory engine correlation across investigation groups', actions: c.actions });
  }

  // ── Symptoms, signs and differentials ──
  const initial = latestClerking(src.encounters || [], 'initial');
  const data = initial?.clerking?.data as ClerkingData | undefined;
  const clerkCtx = { ageYears, sex: patient.gender, labs: labsFromInvestigations(record.investigations || [], { at: now, sex: patient.gender }) };
  const flags = data?.complaints ? clerkingRedFlags(data, clerkCtx).map(f => `${f.text} (${f.where})`) : [];
  const differentials: CaseDifferential[] = data?.complaints
    ? rankDifferentials(data, clerkCtx).filter(d => d.score > 0).slice(0, 5).map((d, i) => ({
      diagnosis: `${d.rule.label}${d.rule.icd10 ? ` (${d.rule.icd10})` : ''}`,
      likelihood: i === 0 ? 'likely' : i < 3 ? 'possible' : 'less likely',
      for: d.reasons.slice(0, 6), against: d.against.slice(0, 4), undocumented: d.undocumented.slice(0, 4), dangerous: d.rule.dangerous,
    }))
    : [];
  const present = [...facts.conditions.values()].filter(c => c.presence === 'present').map(c => `${c.label}${c.detail ? ` (${c.detail})` : ''} — ${c.evidence}`);
  const absent = [...facts.conditions.values()].filter(c => c.presence === 'absent').map(c => `No ${c.label.toLowerCase()} — ${c.evidence}`);
  const complaints = facts.complaints.map(c => `${c.label}${c.duration ? ` — ${c.duration}` : ''}`);
  const redFlagsAll = uniq([...facts.redFlags, ...flags]);
  const symptomStatements: CaseItem[] = [];
  if (complaints.length) symptomStatements.push({ text: `Presenting with ${complaints.join('; ')}`, evidence: [initial ? `Structured clerking ${fmtDate(initial.createdAt)}` : 'Record'] });
  if (redFlagsAll.length) symptomStatements.push({ text: `Red flags documented: ${redFlagsAll.join('; ')}`, evidence: ['Structured clerking'], severity: 'significant' });
  if (differentials[0]) symptomStatements.push({ text: `Leading differential on the documented features: ${differentials[0].diagnosis}${differentials[0].dangerous ? ' (cannot-miss)' : ''}`, evidence: differentials[0].for.slice(0, 3) });
  wounds.forEach(w => symptomStatements.push({ text: `Wound: ${w.label}`, evidence: [`Wound monitor, first seen ${w.wound.dateFirstSeen || fmtDate(w.wound.createdAt)}`] }));

  // ── Critical alerts ──
  const alerts: CaseAlert[] = [];
  const addAlert = (a: CaseAlert) => { if (!alerts.some(x => x.title.toLowerCase() === a.title.toLowerCase())) alerts.push(a); };
  for (const c of correlations.filter(c => isAlerting(c.severity))) addAlert({ title: c.title, detail: c.actions[0] ?? c.narrative, severity: c.severity, evidence: c.evidence.slice(0, 6), origin: 'app' });
  for (const v of vitals.alerts.filter(a => isAlerting(a.severity))) addAlert({ title: v.text.split(' — ')[0].split(/:\s/)[0], detail: v.text, severity: v.severity!, evidence: v.evidence, origin: 'app' });
  for (const f of engineFindings.filter(f => isAlerting(f.severity))) addAlert({ title: f.title, detail: f.interpretation.split(/(?<=\.)\s/)[0], severity: f.severity, evidence: f.basis.map(k => (ANALYTE_BY_KEY[k] ? latestOf(k) : k)), origin: 'app' });
  for (const r of interp.recommendations.filter(r => r.severity === 'critical')) addAlert({ title: r.title, detail: r.text, severity: 'critical', evidence: r.keys.map(latestOf), origin: 'app' });
  alerts.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));

  // ── Problems ──
  const problems: CaseProblem[] = facts.problems.map(pr => ({
    title: `${pr.label}${pr.code ? ` (${pr.code})` : ''}`,
    status: (pr.status || 'active').replace(/_/g, ' '),
    trajectory: pr.status === 'improving' ? 'improving' : pr.status === 'worsening' ? 'worsening' : 'unknown',
    evidence: [`${pr.source}${pr.since ? `, since ${fmtDate(pr.since)}` : ''}`],
  }));
  for (const c of correlations.filter(c => severityRank(c.severity) >= severityRank('significant'))) {
    if (problems.some(p => p.title.toLowerCase().includes(c.title.toLowerCase()))) continue;
    problems.push({ title: c.title, status: 'identified by the scribe — not yet on the problem list', trajectory: 'unknown', evidence: c.evidence.slice(0, 4) });
  }
  for (const w of wounds) {
    if (problems.some(p => p.title.toLowerCase().includes((w.wound.label || w.wound.woundType || '###').toLowerCase()))) continue;
    problems.push({ title: w.label, status: 'open wound on the wound monitor', trajectory: 'unknown', evidence: [`Wound monitor, first seen ${w.wound.dateFirstSeen || fmtDate(w.wound.createdAt)}`] });
  }

  // ── Recommendations ──
  const rec: Recommendations = { immediate: [], investigations: [], management: [], monitoring: [], referrals: [] };
  const add = (g: keyof Recommendations, t: string) => { if (t && !rec[g].some(x => x.toLowerCase() === t.toLowerCase())) rec[g].push(t); };
  for (const c of correlations) {
    c.actions.forEach((a, i) => add(isAlerting(c.severity) && i === 0 ? 'immediate' : classifyAction(a), a));
  }
  if (vitals.news2) {
    const n = vitals.news2.latest;
    if (n.score >= 5 || n.red.length) add('immediate', `NEWS2 ${n.score}: ${n.score >= 7 ? 'emergency assessment by a clinician with critical-care competence; continuous monitoring' : 'urgent clinical review within the hour; observations at least hourly'}`);
    else if (n.score >= 1) add('monitoring', `NEWS2 ${n.score}: observations at least 4–6-hourly; escalate if the score rises`);
  }
  for (const r of interp.recommendations) add(r.severity === 'critical' ? 'immediate' : classifyAction(r.text), `${r.title} — ${r.text}`);
  for (const s of engine?.nextSteps ?? []) {
    const m = /^\[([^\]]+)\]\s*(.*)$/.exec(s);
    const cat = m ? ENGINE_CATEGORY[m[1]] : undefined;
    if (cat && m) add(cat, m[2]);
  }
  if (facts.allergies.status === 'not_documented') add('management', 'Confirm and document allergy status before prescribing anything new');
  if (vitals.gaps.some(g => /last 24 h|No vital signs recorded/.test(g))) add('monitoring', 'Record a full set of observations now (temperature, pulse, RR, BP, SpO2, conscious level, oxygen)');
  if (vitals.gaps.some(g => /Respiratory rate never/.test(g))) add('monitoring', 'Record the respiratory rate with every set of observations');
  for (const g of Object.keys(rec) as (keyof Recommendations)[]) rec[g] = rec[g].slice(0, 12);

  // ── Data gaps and assumptions ──
  const dataGaps = uniq([
    ...vitals.gaps, ...facts.gaps,
    ...(series.length ? [] : ['No laboratory results on record']),
    ...(active && series.length && !series.some(s => s.points.some(p => now.getTime() - p.t <= 7 * DAY)) ? ['No laboratory results in the last 7 days for an admitted patient'] : []),
    ...(mapped.unmapped.length ? [`${mapped.unmapped.length} result(s) not recognised by the laboratory engine (${uniq(mapped.unmapped.map(u => u.testName)).slice(0, 5).join(', ')}) — read them in the record`] : []),
    ...(!meds.length ? ['No current prescriptions on record'] : []),
  ]);
  const assumptions = uniq([
    ...vitals.assumptions,
    'Laboratory results are graded against the range printed by the laboratory where recorded, otherwise the app\'s adult (sex-specific) reference ranges.',
    'Current medicines are taken from active prescriptions; administration was not confirmed.',
    ...(paediatric ? ['Paediatric vital-sign ranges are the APLS age bands; laboratory ranges are adult and may not apply.'] : []),
  ]);

  // ── Severity and headline ──
  const overallSeverity = maxSev([
    ...alerts.map(a => a.severity), ...correlations.map(c => c.severity),
    ...vitals.alerts.map(a => a.severity ?? 'normal'), ...(engine ? [engine.overallSeverity] : []),
    ...labRows.map(r => r.severity),
  ]);
  const noun = sexWord === 'sex not recorded' ? '(sex not recorded)' : paediatric ? (sexWord === 'male' ? 'boy' : 'girl') : sexWord === 'male' ? 'man' : 'woman';
  const who = ageYears == null ? `Patient ${noun === '(sex not recorded)' ? noun : `(${noun}, age not recorded)`}` : `${ageText} ${noun}`;
  const aboutRaw = facts.problems[0]?.label || complaints[0] || wounds[0]?.label || 'no documented diagnosis';
  // Mid-sentence: "with infected left diabetic foot ulcer", but acronyms ("DFU", "AKI") keep their capitals.
  const about = /^[A-Z][a-z]/.test(aboutRaw) ? aboutRaw.charAt(0).toLowerCase() + aboutRaw.slice(1) : aboutRaw;
  const top = alerts[0]?.title || correlations[0]?.title || vitals.alerts.sort((a, b) => severityRank(b.severity ?? 'normal') - severityRank(a.severity ?? 'normal'))[0]?.text.split(' — ')[0];
  const tail = isAlerting(overallSeverity) ? ' — act now' : overallSeverity === 'significant' ? ' — needs review today' : '';
  const others = alerts.length > 1 ? ` (+${alerts.length - 1} other critical item${alerts.length > 2 ? 's' : ''})` : '';
  const headline = top
    ? `${who} ${active ? `admitted (day ${los})` : 'seen as an outpatient'} with ${about}: ${top.charAt(0).toLowerCase()}${top.slice(1)}${others}${tail}.`
    : `${who} ${active ? `admitted (day ${los})` : 'seen as an outpatient'} with ${about}: no acute physiological or laboratory concern on the recorded data${vitals.news2 ? ` (NEWS2 ${vitals.news2.latest.score})` : ''}${dataGaps.length ? '; see data gaps' : ''}.`;
  if (!rec.immediate.length && !rec.investigations.length && !rec.management.length && !rec.monitoring.length && !rec.referrals.length) {
    rec.management.push('No new action suggested by the recorded data; continue the current plan and review at the next scheduled visit');
  }

  // ── Sources ──
  const sources: { label: string; detail: string }[] = [];
  if (record.vitals.length) sources.push({ label: 'Vital signs', detail: `${record.vitals.length} set(s), ${fmtWhen(record.vitals[0].recordedAt as unknown as string)} – ${fmtWhen(record.vitals[record.vitals.length - 1].recordedAt as unknown as string)}` });
  const pts = series.flatMap(s => s.points);
  if (pts.length) sources.push({ label: 'Laboratory results', detail: `${pts.length} value(s) across ${series.length} test(s), ${fmtDate(Math.min(...pts.map(p => p.t)))} – ${fmtDate(Math.max(...pts.map(p => p.t)))} (investigations and lab requests)` });
  if (initial) sources.push({ label: 'Structured clerking', detail: `${fmtDate(initial.createdAt)}${initial.clerking?.createdByName ? ` by ${initial.clerking.createdByName}` : ''}` });
  if ((src.encounters || []).length) sources.push({ label: 'Encounters', detail: `${src.encounters!.length} on record` });
  if ((src.problems || []).length) sources.push({ label: 'Problem list', detail: `${src.problems!.length} tracked problem(s)` });
  if (meds.length) sources.push({ label: 'Prescriptions', detail: `${meds.length} current medicine(s)` });
  if (active) sources.push({ label: 'Admission', detail: `${active.wardName}, since ${fmtDate(active.admissionDate)}` });
  if ((src.wardRoundEntries || []).length) sources.push({ label: 'Ward rounds', detail: `${src.wardRoundEntries!.length} entr${src.wardRoundEntries!.length === 1 ? 'y' : 'ies'}` });
  if ((src.surgeries || []).length) sources.push({ label: 'Surgery', detail: (src.surgeries || []).slice(0, 3).map(s => `${s.procedureName} (${String(s.status)}, ${fmtDate(s.actualEndTime || s.scheduledDate)})`).join('; ') });
  if (wounds.length) sources.push({ label: 'Wound monitor', detail: `${wounds.length} active wound(s)` });
  if ((src.mdtEntries || []).length) sources.push({ label: 'MDT reviews', detail: `${src.mdtEntries!.length}` });

  return {
    engine: 'app', generatedAt: now.toISOString(), headline, overallSeverity,
    criticalAlerts: alerts,
    snapshot: {
      ageText: ageShort,
      ageYears, paediatric, sex: sexWord, setting, admitted: !!active,
      diagnoses: facts.problems.map(p => `${p.label}${p.code ? ` (${p.code})` : ''}`),
      medications: meds, allergies: allergyText, wounds: wounds.map(w => w.label),
    },
    problems,
    symptomsAndSigns: { complaints, redFlags: redFlagsAll, present, absent, statements: symptomStatements },
    vitals: { rows: vitals.rows, statements: [...vitals.alerts.sort((a, b) => severityRank(b.severity ?? 'normal') - severityRank(a.severity ?? 'normal')), ...vitals.statements], scores: vitals.scores, latestAt: vitals.latestAt },
    labs: { rows: labRows, statements: labStatements.sort((a, b) => severityRank(b.severity ?? 'normal') - severityRank(a.severity ?? 'normal')), impression: engine?.impression ?? [] },
    correlations, differentials, recommendations: rec, dataGaps, assumptions, sources,
  };
}

export { SEV_ORDER };
