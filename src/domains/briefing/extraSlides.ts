/**
 * Briefing slides drawn from the record as it was entered (pure: no database,
 * no network): vital-sign trends, the Wound Monitor's measurements, clinical
 * photographs, and the reviews written by doctors and MDT specialists.
 *
 * Owner's choices (21 Dec 2026):
 *   - vital signs: since admission on the ward, the last 14 days in home care;
 *   - each monitored wound: an area graph, the monitor's own healing status and
 *     rate, a table of recent assessments, and its first and latest photos;
 *   - clinical photos: the 6 most recent; staff only (stored.ts strips photos
 *     from the team-link and family copies). The owner confirmed on 21 Dec 2026
 *     that every photo taken here was taken with consent, so no consent gate;
 *   - doctors' and MDT reviews in the doctors' own words (no write-up): who,
 *     when and what they found, concluded and advised, with each MDT
 *     recommendation's status and the medicine harmonisation.
 */
import type { ClinicalEncounter, Investigation, LabRequest, VitalReadingKey, VitalSigns } from '../../types';
import { isNotAvailable, NOT_AVAILABLE_TEXT } from '../clinical/vitalsFieldStatus';
import { allSeries, buildSeries, type Series } from '../results/series';
import { readComponent } from '../results/interpret';
import type { Sex } from '../results/labPanels';
import { labRequestsAsInvestigations } from '../clinician-assistant/services/recordExtraction';
import { KEY_TREND_KEYS, keyTrends, type TransfusionSources } from '../results/keyTrends';
import type { MonitoredWound, WoundAssessment } from '../wounds/monitorTypes';
import { HEALING_STATUS_META } from '../wounds/monitorTypes';
import { computeHealingAnalytics } from '../wounds/services/woundAnalytics';
import type { PatientPhoto } from '../photos/records';
import type { ClinicalProblem, ProblemProgressEntry } from '../clinical/clerking/records';
import type { MdtEntry } from '../mdt/records';
import { MDT_SETTING_LABEL } from '../mdt/records';
import { harmonisationWords } from '../mdt/summary';
import { medText } from '../mdt/medParse';
import { encounterTypeLabel } from '../clinical/data/encounterTypes';
import { mentionsHiv } from '../home-care/conditions';
import type { ChartSeries, Slide, SlideBlock, SlidePhoto } from './types';

const DAY = 86_400_000;
/** Home care: how far back the vital-sign graphs go (owner, 21 Dec 2026). */
export const HOME_CARE_VITALS_DAYS = 14;
/** The most points one graph line shows (the latest ones). */
export const MAX_POINTS = 60;
/** Clinical photographs shown (the most recent; owner, 21 Dec 2026). */
export const CLINICAL_PHOTOS = 6;
/** Assessments in a wound's table. */
export const WOUND_TABLE_ROWS = 5;
/** Doctors' reviews that get a slide of their own (the rest are in the list). */
export const REVIEW_SLIDES = 6;
/** Roles whose ward-round and progress entries count as a doctor's review. */
export const DOCTOR_ROLES = ['super_admin', 'surgeon', 'doctor', 'plastic_surgeon', 'anaesthetist', 'consultant', 'resident', 'registrar', 'senior_registrar', 'medical_officer', 'house_officer'];

const clean = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
const toDate = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(v as string);
  return Number.isNaN(d.getTime()) ? null : d;
};
const ms = (v: unknown) => toDate(v)?.getTime() ?? 0;
const fmtDate = (v: unknown) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
const fmtShort = (v: unknown) => {
  const d = toDate(v);
  return d ? `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';
};
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const join = (xs: (string | null | undefined)[], sep = ', ') => xs.map(x => clean(x)).filter(Boolean).join(sep);

// ── Vital signs ─────────────────────────────────────────────────────────────

/** From when the vital-sign graphs start: the admission on the ward, 14 days back in home care. */
export function vitalsSince(setting: 'ward' | 'home_care', admissionDate: unknown, now: Date): number {
  const admitted = setting === 'ward' ? ms(admissionDate) : 0;
  return admitted || now.getTime() - HOME_CARE_VITALS_DAYS * DAY;
}

const series = (name: string, readings: VitalSigns[], pick: (v: VitalSigns) => unknown): ChartSeries => ({
  name,
  points: readings.map(v => ({ t: ms(v.recordedAt), v: num(pick(v)) }))
    .filter((p): p is { t: number; v: number } => p.v != null && p.v > 0 && p.t > 0)
    .slice(-MAX_POINTS),
});

/**
 * The text for a reading: its value, else "Not available" when the reading
 * was marked not available (vital_signs.field_status), else '' (not taken).
 */
export function orNotAvailable(v: Partial<VitalSigns>, key: VitalReadingKey, text: string): string {
  if (text) return text;
  const bp = key === 'bloodPressureSystolic' && isNotAvailable(v, 'bloodPressureDiastolic');
  return isNotAvailable(v, key) || bp ? NOT_AVAILABLE_TEXT : '';
}

export function vitalsSlides(all: VitalSigns[], since: number, now: Date, sinceLabel: string): Slide[] {
  const readings = all.filter(v => { const t = ms(v.recordedAt); return t >= since && t <= now.getTime() + 60_000; })
    .sort((a, b) => ms(a.recordedAt) - ms(b.recordedAt));
  if (!readings.length) return [];
  const charts: SlideBlock[] = [
    { kind: 'chart', heading: 'Temperature', unit: '°C', series: [series('Temperature', readings, v => v.temperature)] },
    { kind: 'chart', heading: 'Pulse and breathing rate', unit: '/min', series: [series('Pulse', readings, v => v.pulse || v.heartRate), series('Breathing rate', readings, v => v.respiratoryRate)] },
    { kind: 'chart', heading: 'Blood pressure', unit: 'mmHg', series: [series('Systolic', readings, v => v.bloodPressureSystolic), series('Diastolic', readings, v => v.bloodPressureDiastolic)] },
    { kind: 'chart', heading: 'Oxygen saturation', unit: '%', series: [series('SpO₂', readings, v => v.oxygenSaturation)] },
  ];
  const drawn = charts.filter(c => c.kind === 'chart' && c.series.some(s => s.points.length >= 2))
    .map(c => (c.kind === 'chart' ? { ...c, series: c.series.filter(s => s.points.length) } : c));
  const out: Slide[] = [];
  if (drawn.length) {
    out.push({
      id: 'vitals-trends', section: 'vitals', title: 'Vital signs: trends', subtitle: `${readings.length} readings ${sinceLabel}`,
      blocks: drawn, notes: ['Point out any line that is climbing or falling, and who was told.'],
    });
  }
  const rows = [...readings].reverse().slice(0, 6).map(v => [
    fmtShort(v.recordedAt),
    orNotAvailable(v, 'temperature', num(v.temperature) ? `${v.temperature} °C` : ''),
    orNotAvailable(v, 'pulse', num(v.pulse || v.heartRate) ? `${v.pulse || v.heartRate}` : ''),
    orNotAvailable(v, 'bloodPressureSystolic', num(v.bloodPressureSystolic) ? `${v.bloodPressureSystolic}/${v.bloodPressureDiastolic ?? ''}` : ''),
    orNotAvailable(v, 'respiratoryRate', num(v.respiratoryRate) ? `${v.respiratoryRate}` : ''),
    orNotAvailable(v, 'oxygenSaturation', num(v.oxygenSaturation) ? `${v.oxygenSaturation}%` : ''),
    orNotAvailable(v, 'painScore', v.painScore != null && v.painScore !== ('' as unknown) ? `${v.painScore}/10` : ''),
  ]);
  out.push({
    id: 'vitals-table', section: 'vitals', title: 'Vital signs: latest readings', subtitle: sinceLabel,
    blocks: [{ kind: 'table', head: ['When', 'Temp', 'Pulse', 'BP', 'Breathing', 'SpO₂', 'Pain'], rows }],
    notes: [],
  });
  return out;
}

// ── Laboratory results ──────────────────────────────────────────────────────

/** Graphs of lab trends: how far back, and how many. */
export const LAB_TREND_DAYS = 90;
/** The key trends (Hb, Na, K, creatinine, eGFR, glucose, albumin, CRP, INR) come first, then other tests (owner 30 Dec). */
export const LAB_CHARTS = 12;
const HIV_TEST = /\bhiv\b|cd4|viral load|retroviral/i;
const FLAG_TEXT: Record<string, string> = { normal: 'normal', low: 'LOW', high: 'HIGH', critical_low: 'CRITICAL LOW', critical_high: 'CRITICAL HIGH' };
const fmtN = (n: number) => (Math.abs(n) >= 100 ? String(Math.round(n)) : String(round1(n)));

/**
 * Every numeric result (investigations and lab requests, one line per test
 * whatever it was called, in its canonical unit, graded against its reference
 * range: results/series.ts, the engine the Results page uses): a table of the
 * latest value of each, abnormal first, with its change and direction, then
 * graphs of the tests measured more than once.
 */
export function labSlides(investigations: Investigation[], labRequests: LabRequest[], opts: { sex?: Sex; now: Date; hiv: boolean; transfusions?: TransfusionSources }): Slide[] {
  let series: Series[] = [];
  try { series = allSeries(buildSeries([...investigations, ...labRequestsAsInvestigations(labRequests)], { sex: opts.sex })); } catch { return []; }
  if (!opts.hiv) series = series.filter(s => !HIV_TEST.test(s.label) && !mentionsHiv(s.label));
  series = series.filter(s => s.points.length);
  if (!series.length) return [];
  const rank = (s: Series) => { const f = s.points[s.points.length - 1].flag; return f?.startsWith('critical') ? 0 : f && f !== 'normal' ? 1 : 2; };
  const ordered = [...series].sort((a, b) => rank(a) - rank(b) || (b.points[b.points.length - 1].t - a.points[a.points.length - 1].t));
  const rows = ordered.map(s => {
    const r = readComponent(s);
    if (!r) return null;
    const range = s.range && (s.range.low != null || s.range.high != null)
      ? (s.range.low != null && s.range.high != null ? `${fmtN(s.range.low)}–${fmtN(s.range.high)}` : s.range.low != null ? `≥ ${fmtN(s.range.low)}` : `≤ ${fmtN(s.range.high as number)}`) : '';
    const change = r.previous && r.change ? `${r.change.abs === 0 ? 'no change' : `${r.change.abs > 0 ? '+' : '−'}${fmtN(Math.abs(r.change.abs))}`} since ${fmtDate(r.previous.at)}` : '';
    return [
      s.label,
      `${r.latest.comparator ?? ''}${fmtN(r.latest.value)}${s.unit ? ` ${s.unit}` : ''}`,
      r.latest.flag ? FLAG_TEXT[r.latest.flag] ?? r.latest.flag : '',
      range,
      fmtDate(r.latest.at),
      join([change, r.trend ? `${r.trend} over the last 3` : '']),
    ];
  }).filter((r): r is string[] => !!r);
  const out: Slide[] = [];
  const pages = Math.min(3, Math.ceil(rows.length / 6));
  for (let i = 0; i < pages; i++) {
    out.push({
      id: i ? `labs-${i + 1}` : 'labs', section: 'labs',
      title: pages > 1 ? `Laboratory results (${i + 1} of ${pages})` : 'Laboratory results',
      subtitle: i ? undefined : 'Latest value of each test, abnormal first',
      blocks: [{ kind: 'table', head: ['Test', 'Latest', 'Flag', 'Normal', 'Date', 'Pattern'], rows: rows.slice(i * 6, i * 6 + 6) }],
      notes: i ? [] : ['Say what is being done about each abnormal result, and when it is repeated.'],
    });
  }
  if (rows.length > 18) out[out.length - 1].blocks.push({ kind: 'callout', tone: 'info', text: `${rows.length - 18} more tests are on the Results page.` });
  const from = opts.now.getTime() - LAB_TREND_DAYS * DAY;
  // The key trends first (held values and a gas's Na/K left out, transfusions marked), then the other tests.
  let keyed: ReturnType<typeof keyTrends> = [];
  try {
    keyed = keyTrends([...investigations, ...labRequestsAsInvestigations(labRequests)], { sex: opts.sex, transfusions: opts.transfusions, sinceMs: from, minPoints: 2 });
  } catch { keyed = []; }
  const keyCharts: SlideBlock[] = keyed.map(({ series: s, markers }) => ({
    kind: 'chart', heading: s.label, unit: s.unit,
    series: [{ name: s.label, points: s.points.slice(-MAX_POINTS).map(p => ({ t: p.t, v: p.value })) }],
    band: s.range && (s.range.low != null || s.range.high != null) ? { low: s.range.low, high: s.range.high } : undefined,
    ...(markers.length ? { markers: markers.map(m => ({ t: m.t, label: m.label })) } : {}),
  }) as SlideBlock);
  const keySet = new Set<string>(KEY_TREND_KEYS);
  const otherCharts: SlideBlock[] = ordered.filter(s => !keySet.has(s.key)).map(s => ({ s, pts: s.points.filter(p => p.t >= from).slice(-MAX_POINTS) }))
    .filter(x => x.pts.length >= 2)
    .map(({ s, pts }) => ({
      kind: 'chart', heading: s.label, unit: s.unit,
      series: [{ name: s.label, points: pts.map(p => ({ t: p.t, v: p.value })) }],
      band: s.range && (s.range.low != null || s.range.high != null) ? { low: s.range.low, high: s.range.high } : undefined,
    }) as SlideBlock);
  const charts = [...keyCharts, ...otherCharts].slice(0, LAB_CHARTS);
  for (let i = 0; i < charts.length; i += 4) {
    const n = Math.ceil(charts.length / 4);
    out.push({
      id: i ? `labs-trends-${i / 4 + 1}` : 'labs-trends', section: 'labs',
      title: n > 1 ? `Laboratory trends (${i / 4 + 1} of ${n})` : 'Laboratory trends',
      subtitle: `Tests measured more than once in the last ${LAB_TREND_DAYS} days; the shaded band is the normal range${keyCharts.some(c => c.kind === 'chart' && c.markers?.length) ? '; a dotted line is a transfusion' : ''}`,
      blocks: charts.slice(i, i + 4), notes: [],
    });
  }
  return out;
}

// ── Photographs ─────────────────────────────────────────────────────────────

// Every photo taken here was taken with consent (owner, 21 Dec 2026): all are shown.
export function clinicalPhotoSlides(photos: PatientPhoto[]): Slide[] {
  const clinical = photos.filter(p => (p.kind === 'clinical' || p.kind === 'wound') && (p.dataUrl || p.thumbDataUrl))
    .sort((a, b) => ms(b.takenAt || b.createdAt) - ms(a.takenAt || a.createdAt));
  if (!clinical.length) return [];
  const base = { id: 'photos-clinical', section: 'photos' as const, title: 'Clinical photographs', notes: ['Photographs are confidential: show them to the team only.'] };
  const shown: SlidePhoto[] = clinical.slice(0, CLINICAL_PHOTOS).map(p => ({
    src: p.dataUrl || p.thumbDataUrl,
    caption: join([fmtDate(p.takenAt || p.createdAt), p.bodySite, p.view, p.caption], ' · '),
  }));
  return [{
    ...base,
    subtitle: clinical.length > shown.length ? `The ${shown.length} most recent of ${clinical.length}` : undefined,
    blocks: [{ kind: 'photos', photos: shown }],
  }];
}

// ── Wound Monitor ───────────────────────────────────────────────────────────

const woundName = (w: MonitoredWound) => join([w.label, join([w.bodySide, w.anatomicalLocation], ' '), w.woundType], ', ') || 'Wound';

const tissueText = (a: WoundAssessment) => join([
  num(a.granulationPct) ? `granulation ${a.granulationPct}%` : '',
  num(a.sloughPct) ? `slough ${a.sloughPct}%` : '',
  num(a.necroticPct) ? `necrotic ${a.necroticPct}%` : '',
  num(a.escharPct) ? `eschar ${a.escharPct}%` : '',
  num(a.epithelialPct) ? `epithelial ${a.epithelialPct}%` : '',
  num(a.exposedBonePct) ? `bone ${a.exposedBonePct}%` : '',
  num(a.exposedTendonPct) ? `tendon ${a.exposedTendonPct}%` : '',
  num(a.exposedHardwarePct) ? `hardware ${a.exposedHardwarePct}%` : '',
  a.foreignBody ? 'foreign body' : '',
]);

export function woundMonitorSlides(wounds: MonitoredWound[], assessments: WoundAssessment[]): Slide[] {
  const out: Slide[] = [];
  const active = wounds.filter(w => w.status !== 'healed' && w.status !== 'archived');
  for (const w of active) {
    const list = assessments.filter(a => a.woundId === w.id).sort((a, b) => ms(a.assessedAt || a.createdAt) - ms(b.assessedAt || b.createdAt));
    if (!list.length) continue;
    const name = woundName(w);
    const an = computeHealingAnalytics(list);
    const withArea = list.filter(a => num(a.areaCm2) != null);
    const first = withArea[0];
    const last = withArea[withArea.length - 1];
    const rows: [string, string][] = ([
      ['Healing status', HEALING_STATUS_META[an.status]?.label ?? an.status],
      ['Area', first && last && first !== last ? `${round1(Number(first.areaCm2))} cm² (${fmtDate(first.assessedAt || first.createdAt)}) → ${round1(Number(last.areaCm2))} cm² (${fmtDate(last.assessedAt || last.createdAt)})` : last ? `${round1(Number(last.areaCm2))} cm² (${fmtDate(last.assessedAt || last.createdAt)})` : ''],
      ['Change', withArea.length >= 2 ? `${an.percentAreaReduction >= 0 ? 'smaller by' : 'larger by'} ${round1(Math.abs(an.percentAreaReduction))}%` : ''],
      ['Rate', withArea.length >= 2 ? `${round1(an.velocityCm2PerWeek)} cm² a week (minus means shrinking)` : ''],
      ['Expected to close', an.projectedDaysToClosure != null ? `in about ${Math.round(an.projectedDaysToClosure)} days at this rate` : ''],
      ['Assessments', `${list.length}`],
      ['Scale', an.hasUnreliableScale ? 'Some measurements had no reliable scale: read the areas with care.' : ''],
    ] as [string, string][]).filter(r => r[1]);
    const area: ChartSeries = { name: 'Area (cm²)', points: withArea.map(a => ({ t: ms(a.assessedAt || a.createdAt), v: Number(a.areaCm2) })).filter(p => p.t > 0).slice(-MAX_POINTS) };
    out.push({
      id: `wm-${w.id}`, section: 'wound_monitor', title: `Wound monitoring: ${name}`,
      blocks: [
        { kind: 'kv', rows },
        ...(area.points.length >= 2 ? [{ kind: 'chart', heading: 'Wound area', unit: 'cm²', series: [area] } as SlideBlock] : []),
      ],
      notes: ['Say whether the wound is on track, and what changes if it is not.'],
    });
    const recent = [...list].reverse().slice(0, WOUND_TABLE_ROWS).map(a => [
      fmtDate(a.assessedAt || a.createdAt),
      num(a.areaCm2) != null ? `${round1(Number(a.areaCm2))}` : '',
      tissueText(a),
      join([a.exudateAmount, a.exudateType, a.odor ? 'odour' : '']),
      a.painLevel != null ? `${a.painLevel}/10` : '',
      join(a.infectionSigns ?? []) || 'none',
    ]);
    out.push({
      id: `wm-${w.id}-table`, section: 'wound_monitor', title: `Recent assessments: ${name}`,
      blocks: [{ kind: 'table', head: ['Date', 'Area cm²', 'Tissue', 'Exudate', 'Pain', 'Infection signs'], rows: recent }],
      notes: [],
    });
    const framed = list.flatMap(a => (a.photos ?? []).filter(p => p && (p.imageData || p.url))
      .map(p => ({ src: (p.imageData || p.url) as string, at: p.takenAt || a.assessedAt || a.createdAt, area: num(a.areaCm2) })));
    if (framed.length) {
      const pick = framed.length === 1 ? [framed[0]] : [framed[0], framed[framed.length - 1]];
      out.push({
        id: `wm-${w.id}-photos`, section: 'wound_monitor', title: `Wound photos: ${name}`,
        subtitle: pick.length > 1 ? 'First and latest' : 'The only photo so far',
        blocks: [{ kind: 'photos', photos: pick.map((p, i) => ({ src: p.src, caption: join([pick.length > 1 ? (i ? 'Latest' : 'First') : '', fmtDate(p.at), p.area != null ? `${round1(p.area)} cm²` : ''], ' · ') })) }],
        notes: ['Photographs are confidential: show them to the team only.'],
      });
    }
  }
  return out;
}

// ── Doctors' and MDT reviews ────────────────────────────────────────────────

export interface ReviewInput {
  mdt: MdtEntry[];
  encounters: ClinicalEncounter[];
  progress: ProblemProgressEntry[];
  problems: ClinicalProblem[];
  /** User id → name, for the encounters (they carry the clinician's id). */
  names: Record<string, string>;
  since: number;
  /** false: leave out what mentions HIV (the no-HIV copy). */
  hiv: boolean;
}

const adviceText = (a: { text: string; decision?: { decision: 'accepted' | 'rejected'; text?: string; byName?: string } }) => {
  const status = !a.decision ? 'to action' : a.decision.decision === 'accepted' ? 'accepted' : 'not taken up';
  return `${clean(a.decision?.text) || clean(a.text)} [${status}]`;
};

export function reviewSlides(r: ReviewInput): Slide[] {
  const keep = (s: string) => r.hiv || !mentionsHiv(s);
  const mdt = r.mdt.filter(e => ms(e.reviewedAt) >= r.since)
    .filter(e => keep(join([e.reason, e.findings, e.impression, ...e.diagnoses, ...e.recommendations.map(a => a.text), ...e.prescriptions.map(p => p.drug)], ' ')))
    .sort((a, b) => ms(b.reviewedAt) - ms(a.reviewedAt));
  const encounters = r.encounters.filter(e => e.status !== 'cancelled' && ms(e.startedAt || e.createdAt) >= r.since)
    .filter(e => keep(join([e.chiefComplaint, e.treatmentPlan, e.notes, ...(e.diagnosis ?? []).map(d => d.description)], ' ')))
    .sort((a, b) => ms(b.startedAt || b.createdAt) - ms(a.startedAt || a.createdAt));
  const problemName = new Map(r.problems.map(p => [p.id, clean(p.label)]));
  const progress = r.progress.filter(p => DOCTOR_ROLES.includes(p.authorRole ?? '') && ms(p.at) >= r.since)
    .filter(p => keep(join([p.note, p.intervention, p.complication?.name, ...(p.tasks ?? [])], ' ')))
    .sort((a, b) => ms(b.at) - ms(a.at));
  if (!mdt.length && !encounters.length && !progress.length) return [];

  const out: Slide[] = [];
  const who = (e: ClinicalEncounter) => r.names[e.attendingClinician] || 'Doctor';
  const encounterGist = (e: ClinicalEncounter) => join([(e.diagnosis ?? []).map(d => d.description).join('; '), e.treatmentPlan], ' — ') || clean(e.chiefComplaint);
  const mdtGist = (e: MdtEntry) => join([e.impression, e.diagnoses.join('; ')], '; ') || clean(e.followUp) || clean(e.findings);

  // One list, newest first, so the team sees every review in order.
  const glance = [
    ...mdt.map(e => ({ t: ms(e.reviewedAt), row: [fmtShort(e.reviewedAt), join([e.mdtDoctorName, e.mdtDoctorDesignation]) || 'MDT doctor', `MDT: ${e.specialty}`, cut(mdtGist(e), 140)] })),
    ...encounters.map(e => ({ t: ms(e.startedAt || e.createdAt), row: [fmtShort(e.startedAt || e.createdAt), who(e), encounterTypeLabel(e.type), cut(encounterGist(e), 140)] })),
    ...progress.filter(p => p.kind === 'review' || p.kind === 'complication').map(p => ({ t: ms(p.at), row: [fmtShort(p.at), p.authorName || 'Doctor', p.roundId ? 'Ward round' : 'Progress review', cut(join([problemName.get(p.problemId ?? ''), p.complication?.name, p.note], ': '), 140)] })),
  ].sort((a, b) => b.t - a.t).map(x => x.row);
  const pages = Math.max(1, Math.ceil(glance.length / 6));
  for (let i = 0; i < pages; i++) {
    out.push({
      id: i ? `reviews-${i + 1}` : 'reviews', section: 'reviews',
      title: pages > 1 ? `Doctors' reviews and MDT (${i + 1} of ${pages})` : "Doctors' reviews and MDT",
      blocks: glance.length ? [{ kind: 'table', head: ['When', 'Who', 'Review', 'Main points'], rows: glance.slice(i * 6, i * 6 + 6) }] : [{ kind: 'callout', tone: 'info', text: 'Ward-round notes follow.' }],
      notes: i ? [] : ['These are the doctors’ own words from the record. Ask whoever was there to add anything that changed since.'],
    });
  }

  // What the MDT still wants done, across every specialty.
  const open = mdt.flatMap(e => [...e.recommendations, ...e.investigations].filter(a => !a.decision && clean(a.text)).map(a => `${e.specialty}: ${clean(a.text)}`)).filter(keep);
  const pending = mdt.filter(e => e.harmonisationStatus !== 'approved' && e.harmonisationStatus !== 'not_needed');
  if (open.length || pending.length) {
    out.push({
      id: 'reviews-open', section: 'reviews', title: 'MDT advice still to action',
      blocks: [
        ...(open.length ? [{ kind: 'bullets', items: open.slice(0, 8) } as SlideBlock] : []),
        ...(pending.length ? [{ kind: 'callout', tone: 'warn', text: `Medicine changes from ${pending.map(e => e.specialty).join(', ')} are waiting for a doctor to approve the harmonisation.` } as SlideBlock] : []),
      ],
      notes: ['Agree who actions each item, and by when.'],
    });
  }

  for (const e of mdt) {
    const advice = [...e.recommendations, ...e.investigations].filter(a => clean(a.text) || clean(a.decision?.text)).map(adviceText).filter(keep);
    const rx = e.prescriptions.filter(p => clean(p.drug)).map(p => `${p.action}: ${medText(p)}`).filter(keep);
    out.push({
      id: `mdt-${e.id}`, section: 'reviews', title: `MDT review: ${e.specialty}`,
      subtitle: join([join([e.mdtDoctorName, e.mdtDoctorDesignation]), fmtShort(e.reviewedAt), MDT_SETTING_LABEL[e.setting] ?? e.setting], ' · '),
      blocks: [
        { kind: 'kv', rows: ([
          ['Asked about', clean(e.reason)],
          ['Found', cut(clean(e.findings), 400)],
          ['Impression', join([e.impression, ...e.diagnoses], '; ')],
          ['Follow-up', clean(e.followUp)],
          ['Medicines', harmonisationWords(e)],
        ] as [string, string][]).filter(x => x[1] && keep(x[1])) },
        ...(advice.length || rx.length ? [{ kind: 'bullets', heading: 'Advised', items: [...advice, ...rx.map(x => `Medicine, ${x}`)].slice(0, 7) } as SlideBlock] : []),
      ],
      notes: [],
    });
  }

  for (const e of encounters.slice(0, REVIEW_SLIDES)) {
    const dx = (e.diagnosis ?? []).filter(d => clean(d.description) && d.status !== 'ruled_out').map(d => `${clean(d.description)}${d.status === 'suspected' ? ' (suspected)' : ''}`);
    out.push({
      id: `enc-${e.id}`, section: 'reviews', title: encounterTypeLabel(e.type),
      subtitle: join([who(e), fmtShort(e.startedAt || e.createdAt), e.status === 'in-progress' ? 'not yet completed' : ''], ' · '),
      blocks: [{ kind: 'kv', rows: ([
        ['Seen for', cut(clean(e.chiefComplaint), 300)],
        ['Since last review', cut(clean(e.intervalHistory), 300)],
        ['Response to treatment', cut(clean(e.treatmentResponse), 300)],
        ['New symptoms', cut(clean(e.newSymptoms), 200)],
        ['Diagnosis', dx.join('; ')],
        ['Plan', cut(clean(e.treatmentPlan), 500)],
        ['Notes', cut(clean(e.notes), 300)],
      ] as [string, string][]).filter(x => x[1] && keep(x[1])) }],
      notes: [],
    });
  }

  // Ward-round and progress entries by doctors, newest first.
  const lines = progress.map(p => {
    const what = p.kind === 'complication' && p.complication ? `complication: ${p.complication.name} (${p.complication.severity})${p.complication.action ? `, ${p.complication.action}` : ''}`
      : p.kind === 'response' && p.response ? `response: ${p.response.replace(/_/g, ' ')}`
        : p.kind === 'intervention' ? `done: ${clean(p.intervention)}` : '';
    return `${fmtShort(p.at)}, ${p.authorName || 'doctor'}: ${join([problemName.get(p.problemId ?? ''), what, p.note, p.tasks?.length ? `tasks: ${p.tasks.join('; ')}` : ''], ' — ')}`;
  }).map(s => cut(s, 260));
  for (let i = 0; i < lines.length && i < 4 * 6; i += 6) {
    const n = Math.min(4, Math.ceil(lines.length / 6));
    out.push({
      id: i ? `rounds-${i / 6 + 1}` : 'rounds', section: 'reviews',
      title: n > 1 ? `Ward-round and progress notes (${i / 6 + 1} of ${n})` : 'Ward-round and progress notes',
      blocks: [{ kind: 'bullets', items: lines.slice(i, i + 6) }],
      notes: [],
    });
  }
  return out;
}
