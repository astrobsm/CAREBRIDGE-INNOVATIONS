/**
 * Rule-based interpretation of a patient's results, always shown, and the
 * de-identified request for the optional "Interpret with Claude" draft. Pure.
 *
 * Per component (latest value): high / low / critical against its range, the
 * change from the previous value (absolute and %), and the direction over the
 * last three values. Then a short, curated set of fixed recommendations for
 * common abnormal and critical values. The wording is advisory and points to
 * local protocol; it never gives a dose.
 */
import type { Series } from './series';
import type { Flag } from './labPanels';

export type Trend3 = 'rising' | 'falling' | 'stable' | 'fluctuating';

export interface ComponentReading {
  key: string;
  label: string;
  unit: string;
  latest: { value: number; at: string; flag?: Flag; comparator?: string };
  previous?: { value: number; at: string };
  change?: { abs: number; pct: number | null };
  trend?: Trend3;
  /** One line: "K⁺ 6.2 mmol/L — critically high; up 0.8 (+15%) since 27 Nov; rising over the last 3". */
  text: string;
}

export interface Recommendation {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  text: string;
  keys: string[];
}

export interface Interpretation { readings: ComponentReading[]; recommendations: Recommendation[] }

const FLAG_WORD: Record<Flag, string> = {
  normal: 'within range', low: 'low', high: 'high', critical_low: 'critically low', critical_high: 'critically high',
};

const fmtNum = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 100 ? n.toFixed(0) : a >= 10 ? n.toFixed(1) : a >= 1 ? n.toFixed(2) : n.toFixed(3);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
};
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Absolute and percentage change; % is null when the previous value is 0. */
export function changeOf(prev: number, latest: number): { abs: number; pct: number | null } {
  const abs = Math.round((latest - prev) * 1000) / 1000;
  return { abs, pct: prev === 0 ? null : Math.round(((latest - prev) / Math.abs(prev)) * 1000) / 10 };
}

/**
 * Direction over the last three values: rising / falling when each step goes
 * the same way and the whole move is more than 5% of the first; stable when
 * every value is within 5% of the first; otherwise fluctuating. Needs 3 values.
 */
export function trendOf(values: number[], tolerancePct = 5): Trend3 | undefined {
  if (values.length < 3) return undefined;
  const [a, b, c] = values.slice(-3);
  const tol = (Math.abs(a) || 1) * (tolerancePct / 100);
  if ([b, c].every(v => Math.abs(v - a) <= tol)) return 'stable';
  if (b >= a && c >= b && c - a > tol) return 'rising';
  if (b <= a && c <= b && a - c > tol) return 'falling';
  return 'fluctuating';
}

export function readComponent(s: Series): ComponentReading | null {
  const pts = s.points;
  if (!pts.length) return null;
  const last = pts[pts.length - 1];
  const prev = pts.length > 1 ? pts[pts.length - 2] : undefined;
  const change = prev ? changeOf(prev.value, last.value) : undefined;
  const trend = trendOf(pts.map(p => p.value));
  const parts = [`${s.label} ${last.comparator ?? ''}${fmtNum(last.value)}${s.unit ? ` ${s.unit}` : ''}`];
  if (last.flag) parts[0] += ` — ${FLAG_WORD[last.flag]}`;
  if (prev && change) {
    const dir = change.abs === 0 ? 'unchanged' : change.abs > 0 ? `up ${fmtNum(change.abs)}` : `down ${fmtNum(-change.abs)}`;
    parts.push(`${dir}${change.pct != null && change.abs !== 0 ? ` (${change.pct > 0 ? '+' : ''}${change.pct}%)` : ''} since ${fmtDay(prev.at)}`);
  }
  if (trend) parts.push(`${trend} over the last 3`);
  return {
    key: s.key, label: s.label, unit: s.unit,
    latest: { value: last.value, at: last.at, flag: last.flag, comparator: last.comparator },
    previous: prev ? { value: prev.value, at: prev.at } : undefined,
    change, trend, text: parts.join('; '),
  };
}

export interface InterpretOptions {
  /** The patient has a wound, burn, ulcer, graft or flap (glucose matters more). */
  woundPatient?: boolean;
  now?: Date;
}

const H48 = 48 * 3600_000;
const D7 = 7 * 24 * 3600_000;

/** Latest readings (abnormal first) and the fixed recommendations they trigger. */
export function interpretSeries(series: Series[], opts: InterpretOptions = {}): Interpretation {
  const readings = series.map(readComponent).filter((r): r is ComponentReading => !!r);
  const rank = (r: ComponentReading) => (r.latest.flag?.startsWith('critical') ? 0 : r.latest.flag && r.latest.flag !== 'normal' ? 1 : 2);
  readings.sort((a, b) => rank(a) - rank(b));
  const by = new Map(series.map(s => [s.key, s]));
  const latest = (k: string) => { const s = by.get(k); return s?.points.length ? s.points[s.points.length - 1] : undefined; };
  const recs: Recommendation[] = [];
  const add = (r: Recommendation) => { if (!recs.some(x => x.id === r.id)) recs.push(r); };

  const k = latest('k');
  if (k && k.value >= 6.0 && k.comparator !== '<') add({ id: 'k_high', severity: 'critical', keys: ['k'], title: `Potassium ${fmtNum(k.value)} mmol/L — critical`,
    text: 'Get an ECG now, repeat the potassium urgently (exclude a haemolysed sample) and treat hyperkalaemia per local protocol. Review potassium-raising drugs and renal function.' });
  else if (k && k.value <= 2.5) add({ id: 'k_low', severity: 'critical', keys: ['k'], title: `Potassium ${fmtNum(k.value)} mmol/L — critical`,
    text: 'Get an ECG, repeat urgently and replace potassium per local protocol; check magnesium.' });

  const na = latest('na');
  if (na && (na.value < 125 || na.value > 155)) add({ id: 'na', severity: 'critical', keys: ['na'], title: `Sodium ${fmtNum(na.value)} mmol/L — critical`,
    text: 'Repeat urgently, assess fluid status and neurological state, and correct slowly per local protocol.' });

  const hb = latest('hb');
  if (hb && hb.value < 7) add({ id: 'hb_low', severity: 'critical', keys: ['hb'], title: `Haemoglobin ${fmtNum(hb.value)} g/dL`,
    text: 'Consider transfusion in the clinical context and per local protocol; look for ongoing bleeding and plan before any operation.' });

  const cr = by.get('creatinine');
  if (cr && cr.points.length >= 2) {
    const last = cr.points[cr.points.length - 1];
    const prior = cr.points.slice(0, -1);
    const in48 = prior.filter(p => last.t - p.t <= H48 && last.t >= p.t);
    const in7d = prior.filter(p => last.t - p.t <= D7 && last.t >= p.t);
    const rise48 = in48.length ? last.value - Math.min(...in48.map(p => p.value)) : 0;
    const baseline = in7d.length ? Math.min(...in7d.map(p => p.value)) : null;
    if (rise48 >= 26.5 || (baseline && last.value >= 1.5 * baseline)) add({ id: 'aki', severity: 'warning', keys: ['creatinine'],
      title: `Creatinine rising (${fmtNum(last.value)} µmol/L) — possible AKI`,
      text: `${rise48 >= 26.5 ? `Up ${fmtNum(rise48)} µmol/L within 48 h` : `≥ 1.5 × the lowest value in the last 7 days (${fmtNum(baseline!)})`}. Review nephrotoxic drugs and contrast, fluid balance and urine output; repeat creatinine and manage per local AKI protocol.` });
  }

  const glu = latest('glucose');
  if (glu && glu.value >= 11.1) add({ id: 'glucose', severity: glu.value >= 20 ? 'critical' : 'warning', keys: ['glucose'], title: `Glucose ${fmtNum(glu.value)} mmol/L`,
    text: opts.woundPatient
      ? 'Hyperglycaemia impairs wound healing and raises infection risk: review glycaemic control (check HbA1c, involve the diabetes team) per local protocol.'
      : 'Hyperglycaemia: repeat, check for ketones if unwell, and review glycaemic control per local protocol.' });
  else if (glu && glu.value < 4) add({ id: 'glucose_low', severity: glu.value < 3 ? 'critical' : 'warning', keys: ['glucose'], title: `Glucose ${fmtNum(glu.value)} mmol/L — low`,
    text: 'Treat hypoglycaemia per local protocol and find the cause.' });

  const a1c = latest('hba1c');
  if (a1c && a1c.value >= 8 && opts.woundPatient) add({ id: 'hba1c', severity: 'warning', keys: ['hba1c'], title: `HbA1c ${fmtNum(a1c.value)}%`,
    text: 'Poor long-term glycaemic control in a wound patient: optimise per local protocol before elective reconstruction.' });

  const alb = latest('albumin');
  if (alb && alb.value < 30) add({ id: 'albumin', severity: 'warning', keys: ['albumin'], title: `Albumin ${fmtNum(alb.value)} g/L`,
    text: 'Low albumin: refer for a nutrition review (dietitian, protein and energy intake) and look for ongoing losses; it also reflects inflammation.' });

  const plt = latest('plt');
  if (plt && plt.value < 50) add({ id: 'plt', severity: 'critical', keys: ['plt'], title: `Platelets ${fmtNum(plt.value)} ×10⁹/L`,
    text: 'High bleeding risk: review before any procedure or anticoagulant, repeat, and discuss with haematology per local protocol.' });

  const inr = latest('inr');
  if (inr && inr.value >= 1.5) add({ id: 'inr', severity: inr.value > 4.5 ? 'critical' : 'warning', keys: ['inr'], title: `INR ${fmtNum(inr.value)}`,
    text: 'Raised INR: review anticoagulants and liver function, and correct before surgery per local protocol.' });

  const rising = (key: string) => {
    const s = by.get(key);
    if (!s || s.points.length < 2) return false;
    const vals = s.points.map(p => p.value);
    const last = s.points[s.points.length - 1];
    const aboveRange = s.range?.high != null && last.value > s.range.high;
    return aboveRange && (trendOf(vals) === 'rising' || (vals.length >= 2 && changeOf(vals[vals.length - 2], vals[vals.length - 1]).pct! >= 20));
  };
  const infKeys = ['wbc', 'crp'].filter(rising);
  if (infKeys.length) add({ id: 'infection', severity: 'warning', keys: infKeys, title: `${infKeys.map(k => (k === 'wbc' ? 'WBC' : 'CRP')).join(' and ')} rising`,
    text: 'Reassess for infection: examine wounds, lines, chest and urine; consider cultures (wound swab MCS, blood cultures) and review antibiotics per local protocol.' });

  // Any other critical value not already covered.
  for (const r of readings) {
    if (!r.latest.flag?.startsWith('critical') || recs.some(x => x.keys.includes(r.key))) continue;
    add({ id: `crit_${r.key}`, severity: 'critical', keys: [r.key], title: `${r.label} ${fmtNum(r.latest.value)}${r.unit ? ` ${r.unit}` : ''} — ${FLAG_WORD[r.latest.flag]}`,
      text: 'Critical value: confirm with a repeat sample, inform the senior clinician and act per local protocol.' });
  }

  const order = { critical: 0, warning: 1, info: 2 };
  recs.sort((a, b) => order[a.severity] - order[b.severity]);
  return { readings, recommendations: recs };
}

/** Words that mark a wound patient for the glucose rule. */
export const WOUND_WORDS = /wound|ulcer|burn|graft|flap|debrid|necrot|abscess|cellulitis|fasciitis|pressure (sore|injury)|diabetic foot|keloid|scar|laceration|defect/i;

// ── "Interpret with Claude" ────────────────────────────────────────────────

export const INTERPRET_SYSTEM_PROMPT = `You are a senior consultant plastic and reconstructive surgeon helping a ward team in a Nigerian teaching hospital interpret one patient's laboratory results.
You receive de-identified JSON: age, sex, active problem labels, and each test's values with dates, units and reference ranges, oldest first.
Return ONLY a JSON object:
{"summary": string, "findings": [string], "recommendations": [string], "urgent": boolean, "limitations": [string]}
Rules:
- Use only the data given. Do not invent results, diagnoses, examination findings or history. If the data cannot support a conclusion, say so in "limitations".
- "summary": 2-4 sentences: the overall picture and its direction over time.
- "findings": the abnormal or changing values that matter, each with its value, date and direction.
- "recommendations": practical, advisory next steps (repeat, monitor, review, refer) appropriate to a resource-limited setting. Never give drug doses or fluid volumes; write "per local protocol" where treatment is needed.
- "urgent": true only if a value needs action today.
- Plain clinical English, concise. This is a draft for a clinician to check, not an instruction.`;

export interface InterpretPayloadInput {
  ageYears?: number | null;
  sex?: string | null;
  problems: string[];
  series: Series[];
  /** Values per test kept (newest). */
  maxPoints?: number;
}

/**
 * The JSON sent to Claude: no name, number, date of birth, hospital or
 * free-text notes — only age, sex, active problem labels (passed through the
 * caller's deidentify step) and the values with dates (day only), units and
 * ranges.
 */
export function buildInterpretPayload(input: InterpretPayloadInput): string {
  const max = input.maxPoints ?? 8;
  const range = (s: Series) => (s.range ? `${s.range.low ?? ''}${s.range.low != null && s.range.high != null ? '-' : s.range.high != null ? '<' : '>'}${s.range.high ?? ''}` : null);
  const payload = {
    patient: { age_years: input.ageYears ?? null, sex: input.sex || 'not recorded' },
    active_problems: input.problems.filter(Boolean).slice(0, 12),
    results: input.series.filter(s => s.points.length).map(s => ({
      test: s.label, unit: s.unit || null, reference_range: range(s),
      values: s.points.slice(-max).map(p => ({ date: p.at.slice(0, 10), value: `${p.comparator ?? ''}${p.value}`, flag: p.flag && p.flag !== 'normal' ? p.flag : undefined })),
    })),
  };
  return JSON.stringify(payload);
}

export interface AiInterpretation { summary: string; findings: string[]; recommendations: string[]; urgent: boolean; limitations: string[] }

/** Claude's reply → a draft, or throws when there is nothing usable. */
export function parseInterpretReply(raw: string): AiInterpretation {
  let j: unknown;
  try { j = JSON.parse(String(raw).trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new Error('Claude returned an answer that could not be read'); }
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.map(x => String(x ?? '').trim()).filter(Boolean).slice(0, 12) : []);
  const summary = String(o.summary ?? '').trim();
  if (!summary && !list(o.findings).length) throw new Error('Claude returned an empty interpretation');
  return { summary, findings: list(o.findings), recommendations: list(o.recommendations), urgent: o.urgent === true, limitations: list(o.limitations) };
}

/** The draft as the text of a progress note. */
export function interpretationNote(a: AiInterpretation): string {
  return [
    'Results interpretation (Claude draft, reviewed and accepted by the clinician):',
    a.summary,
    a.findings.length ? `Findings: ${a.findings.join('; ')}` : '',
    a.recommendations.length ? `Recommendations: ${a.recommendations.join('; ')}` : '',
    a.limitations.length ? `Limitations: ${a.limitations.join('; ')}` : '',
  ].filter(Boolean).join('\n');
}
