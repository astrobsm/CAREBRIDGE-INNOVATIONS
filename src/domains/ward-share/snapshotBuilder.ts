/**
 * The focused ward-round snapshot a shared link shows. Pure: built on the
 * owner's device from records it already holds (shareService loads them), and
 * frozen when the link is made.
 *
 * Only the ward round's context — never the rest of the record:
 *   patient line (name, age, sex, hospital, ward, bed, day of admission,
 *   post-op day), allergies, the initial clerking's key findings, active
 *   problems with their last status, wounds with their last measurements, a
 *   few wound photo thumbnails, the recent vitals trend, recent and pending
 *   investigations with flags, the open plan items and the last round's plan.
 *
 * Every list is capped (SNAPSHOT_LIMITS) and every text clipped, so the
 * snapshot stays small enough for one request on a weak network.
 */

import type { Admission, ClinicalEncounter, Investigation, Patient, Surgery, VitalSigns } from '../../types';
import type { ClinicalPlanItem, ClinicalProblem, ProblemProgressEntry } from '../clinical/clerking/records';
import type { MonitoredWound, WoundAssessment } from '../wounds/monitorTypes';
import { admissionHeader } from '../patients/wardRound/wardRoundPlan';
import { WARD_SNAPSHOT_VERSION, type WardShareSnapshot, type WardSnapResult, type WardSnapWound } from './types';
import { patientFullName } from '../../utils/patientName';

export const SNAPSHOT_LIMITS = {
  problems: 20,
  wounds: 6,
  photos: 4,
  vitals: 10,
  results: 15,
  pending: 15,
  plan: 20,
  findings: 8,
  text: 400,
  resultLines: 8,
  /** Days back for "recent" results. */
  resultDays: 7,
} as const;

export interface PhotoSource {
  /** Full or thumbnail data URL; compressed again to a small thumbnail before upload. */
  dataUrl: string;
  caption?: string;
  takenAt?: string;
}

export interface WardSnapshotInput {
  patient: Pick<Patient, 'id' | 'firstName' | 'lastName' | 'gender' | 'dateOfBirth' | 'hospitalNumber' | 'allergies'> & { middleName?: string };
  admission?: Admission | null;
  hospitalName?: string;
  surgeries?: Surgery[];
  encounters?: ClinicalEncounter[];
  problems?: ClinicalProblem[];
  progress?: ProblemProgressEntry[];
  monitoredWounds?: MonitoredWound[];
  woundAssessments?: WoundAssessment[];
  /** Wound / clinical photos (patientPhotos rows or anything with a data URL). */
  photos?: Array<{ dataUrl?: string; thumbDataUrl?: string; kind?: string; caption?: string; takenAt?: string; seriesId?: string; consentForPhotography?: boolean }>;
  vitals?: VitalSigns[];
  investigations?: Investigation[];
  planItems?: ClinicalPlanItem[];
  /** The fluid chart in words (fluids/summary.ts fluidSummaryLines), already built. */
  fluidLines?: string[];
  /** userId → display name, for "by" lines. */
  userNames?: Map<string, string>;
}

const words = (s?: unknown) => String(s ?? '').replace(/[_-]+/g, ' ').trim();
const cap = (s?: unknown) => { const w = words(s); return w ? w[0].toUpperCase() + w.slice(1) : ''; };
const clip = (s: unknown, n: number = SNAPSHOT_LIMITS.text) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const iso = (v: unknown): string | undefined => {
  if (v == null || v === '') return undefined;
  const d = new Date(v as string);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
const time = (v: unknown) => { const i = iso(v); return i ? new Date(i).getTime() : 0; };
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

function ageText(dob: unknown, now: Date): string {
  const i = iso(dob);
  if (!i) return '';
  const d = new Date(i);
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? `${age} y` : '';
}

/** Flatten an examination block (string or nested object) into one line. */
function flat(v: unknown, depth = 0): string {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (depth > 2) return '';
  if (Array.isArray(v)) return v.map(x => flat(x, depth + 1)).filter(Boolean).join(', ');
  if (typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>)
      .filter(([k]) => !/id$|At$|photo|image/i.test(k))
      .map(([k, x]) => { const t = flat(x, depth + 1); return t ? `${words(k.replace(/([a-z])([A-Z])/g, '$1 $2'))}: ${t}` : ''; })
      .filter(Boolean).join('; ');
  }
  return '';
}

function clerkingBlock(encounters: ClinicalEncounter[], userNames?: Map<string, string>): WardShareSnapshot['clerking'] {
  const live = encounters.filter(e => e.clerking?.status !== 'entered_in_error' && e.status !== 'cancelled');
  const initial = live.filter(e => e.clerking?.kind === 'initial' || e.isFirstEncounter)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt))[0]
    ?? [...live].sort((a, b) => time(a.createdAt) - time(b.createdAt))[0];
  if (!initial) return null;
  const findings: string[] = [];
  const add = (label: string, v: unknown) => { const t = clip(flat(v)); if (t) findings.push(`${label}: ${t}`); };
  add('Presenting complaint', initial.chiefComplaint);
  add('History', initial.historyOfPresentIllness);
  add('Examination', initial.physicalExamination);
  const dx = (initial.diagnosis ?? []).map(d => d.description).filter(Boolean);
  if (dx.length) findings.push(`Diagnoses: ${clip(dx.join('; '))}`);
  const prose = initial.clerking?.proseSummary?.text;
  if (findings.length < 2 && prose) findings.push(clip(prose, 800));
  add('Plan', initial.treatmentPlan);
  const by = initial.clerking?.signedByName || initial.clerking?.createdByName || (initial.attendingClinician && userNames?.get(initial.attendingClinician)) || undefined;
  return { at: iso(initial.createdAt), by, findings: findings.slice(0, SNAPSHOT_LIMITS.findings) };
}

const OPEN_PROBLEM = new Set(['active', 'improving', 'worsening']);

function woundLine(w: MonitoredWound, last?: WoundAssessment): WardSnapWound {
  const tissue = [
    last?.granulationPct != null ? `granulation ${last.granulationPct}%` : '',
    last?.sloughPct != null ? `slough ${last.sloughPct}%` : '',
    last?.necroticPct != null ? `necrotic ${last.necroticPct}%` : '',
    last?.epithelialPct != null ? `epithelial ${last.epithelialPct}%` : '',
  ].filter(Boolean).join(', ') || (last?.tissueTypes ?? []).join(', ');
  return {
    id: w.id,
    label: clip(w.label || [w.anatomicalLocation, w.woundType].filter(Boolean).join(' ') || 'Wound', 120),
    lastAt: iso(last?.assessedAt ?? last?.createdAt),
    lengthCm: last?.lengthCm ?? null,
    widthCm: last?.widthCm ?? null,
    depthCm: last?.depthCm ?? null,
    areaCm2: last?.areaCm2 ?? null,
    exudate: [last?.exudateAmount, last?.exudateType].filter(Boolean).join(' ') || undefined,
    tissue: tissue || undefined,
    infectionSigns: last?.infectionSigns?.length ? last.infectionSigns.slice(0, 8) : undefined,
    dressing: last?.dressingType ? clip(`${last.dressingType}${last.dressingFrequency ? `, ${last.dressingFrequency}` : ''}`, 120) : undefined,
  };
}

function resultLine(r: NonNullable<Investigation['results']>[number]): { line: string; flagged: boolean } {
  const name = r.parameterName || r.parameter || 'Result';
  const flagged = !!(r.isAbnormal || (r.flag && r.flag !== 'normal') || r.abnormalityType || (r.status && r.status !== 'normal'));
  const flag = r.abnormalityType ? ` [${words(r.abnormalityType).toUpperCase()}]` : r.flag && r.flag !== 'normal' ? ` [${String(r.flag).toUpperCase()}]` : flagged ? ' [abnormal]' : '';
  return { line: clip(`${name}: ${r.value}${r.unit ? ` ${r.unit}` : ''}${r.referenceRange ? ` (ref ${r.referenceRange})` : ''}${flag}`, 160), flagged };
}

/**
 * The snapshot and the photo sources to compress into its thumbnails (the
 * caller compresses them and puts them in `snapshot.photos`).
 */
/** A patient photo the ward link may show: a wound photo, or a Photo series picture taken with consent. */
export function wardLinkPhoto(ph: { kind?: string; seriesId?: string; consentForPhotography?: boolean }): boolean {
  if (ph.kind === 'wound') return true;
  return !!ph.seriesId && ph.consentForPhotography === true;
}

export function buildWardShareSnapshot(input: WardSnapshotInput, now: Date = new Date()): { snapshot: WardShareSnapshot; photoSources: PhotoSource[] } {
  const L = SNAPSHOT_LIMITS;
  const p = input.patient;
  const notes: string[] = [];
  const header = input.admission ? admissionHeader(input.admission, input.surgeries ?? [], now) : null;

  // Problems: open ones, can't-miss first, then most recently changed.
  const open = (input.problems ?? []).filter(x => OPEN_PROBLEM.has(x.status))
    .sort((a, b) => Number(b.dangerous) - Number(a.dangerous) || time(b.updatedAt) - time(a.updatedAt));
  const lastNote = new Map<string, ProblemProgressEntry>();
  for (const e of input.progress ?? []) {
    if (!e.problemId) continue;
    const prev = lastNote.get(e.problemId);
    if (!prev || time(e.at) > time(prev.at)) lastNote.set(e.problemId, e);
  }
  if (open.length > L.problems) notes.push(`${open.length - L.problems} more active problem(s) not shown.`);
  const problems = open.slice(0, L.problems).map(x => {
    const e = lastNote.get(x.id);
    const note = e ? [e.response && words(e.response), e.note].filter(Boolean).join(' — ') : x.lastReview?.note || '';
    return {
      id: x.id, label: clip(x.label, 160), status: cap(x.status), dangerous: !!x.dangerous,
      lastNote: note ? clip(note, 240) : undefined, lastAt: iso(e?.at ?? x.lastReview?.at),
    };
  });

  // Wounds: active monitored wounds with their latest assessment.
  const byWound = new Map<string, WoundAssessment[]>();
  for (const a of input.woundAssessments ?? []) byWound.set(a.woundId, [...(byWound.get(a.woundId) ?? []), a]);
  const latestOf = (id: string) => (byWound.get(id) ?? []).sort((a, b) => time(b.assessedAt ?? b.createdAt) - time(a.assessedAt ?? a.createdAt))[0];
  const activeWounds = (input.monitoredWounds ?? []).filter(w => (w.status ?? 'active') === 'active')
    .sort((a, b) => time(latestOf(b.id)?.assessedAt ?? b.updatedAt) - time(latestOf(a.id)?.assessedAt ?? a.updatedAt));
  if (activeWounds.length > L.wounds) notes.push(`${activeWounds.length - L.wounds} more wound(s) not shown.`);
  const wounds = activeWounds.slice(0, L.wounds).map(w => woundLine(w, latestOf(w.id)));

  // Photo sources: wound photos first (patient photos of kind wound, then
  // the latest assessment photos), newest first. Photo series pictures
  // (owner, 25 Dec 2026) count too, whatever their kind, but only with the
  // patient's recorded consent to clinical photography.
  const sources: PhotoSource[] = [];
  for (const ph of (input.photos ?? []).filter(wardLinkPhoto).sort((a, b) => time(b.takenAt) - time(a.takenAt))) {
    const src = ph.thumbDataUrl || ph.dataUrl;
    if (src && /^data:image\//.test(src)) sources.push({ dataUrl: src, caption: ph.caption ? clip(ph.caption, 120) : undefined, takenAt: iso(ph.takenAt) });
  }
  for (const w of activeWounds) {
    const a = latestOf(w.id);
    for (const ph of a?.photos ?? []) {
      if (ph.imageData && /^data:image\//.test(ph.imageData)) {
        sources.push({ dataUrl: ph.imageData, caption: clip(`${w.label || 'Wound'}${ph.caption ? ` — ${ph.caption}` : ''}`, 120), takenAt: iso(ph.takenAt ?? a?.assessedAt) });
      }
    }
  }
  sources.sort((a, b) => time(b.takenAt) - time(a.takenAt));
  const photoSources = sources.slice(0, L.photos);

  // Vitals: the last ten, newest first.
  const vs = [...(input.vitals ?? [])].sort((a, b) => time(b.recordedAt) - time(a.recordedAt)).slice(0, L.vitals);
  const vitals = vs.map(v => ({
    at: iso(v.recordedAt) ?? '',
    temperature: num(v.temperature), pulse: num(v.pulse ?? v.heartRate), systolic: num(v.bloodPressureSystolic),
    diastolic: num(v.bloodPressureDiastolic), respiratoryRate: num(v.respiratoryRate), spo2: num(v.oxygenSaturation),
    pain: typeof v.painScore === 'number' && Number.isFinite(v.painScore) ? v.painScore : undefined,
  }));

  // Results in the last week, flagged first; then what is still awaited.
  const since = now.getTime() - L.resultDays * 86_400_000;
  const live = (input.investigations ?? []).filter(i => i.status !== 'cancelled');
  const recent: WardSnapResult[] = live
    .filter(i => (i.results ?? []).length && time(i.completedAt ?? i.updatedAt ?? i.requestedAt) >= since)
    .map(i => {
      const rs = (i.results ?? []).map(resultLine);
      const flaggedLines = rs.filter(r => r.flagged).map(r => r.line);
      const lines = [...flaggedLines, ...rs.filter(r => !r.flagged).map(r => r.line)].slice(0, L.resultLines);
      return { name: clip(i.typeName || i.name || cap(i.type), 120), at: iso(i.completedAt ?? i.updatedAt ?? i.requestedAt), lines, flagged: flaggedLines.length > 0 };
    })
    .sort((a, b) => Number(b.flagged) - Number(a.flagged) || time(b.at) - time(a.at));
  if (recent.length > L.results) notes.push(`${recent.length - L.results} more recent result set(s) not shown.`);
  const pendingAll = live.filter(i => ['requested', 'sample_collected', 'processing'].includes(i.status))
    .sort((a, b) => time(b.requestedAt) - time(a.requestedAt));
  if (pendingAll.length > L.pending) notes.push(`${pendingAll.length - L.pending} more pending investigation(s) not shown.`);

  const openPlan = (input.planItems ?? []).filter(i => i.status === 'pending' || i.status === 'in_progress')
    .sort((a, b) => time(b.createdAt) - time(a.createdAt));
  if (openPlan.length > L.plan) notes.push(`${openPlan.length - L.plan} more plan item(s) not shown.`);

  // The last ward round's plan and tasks (its general note).
  const lastRoundNote = (input.progress ?? []).filter(e => e.roundId && !e.problemId).sort((a, b) => time(b.at) - time(a.at))[0];
  const lastRound = lastRoundNote ? {
    at: iso(lastRoundNote.at) ?? '',
    by: lastRoundNote.authorName,
    lines: [...String(lastRoundNote.note || '').split('\n').map(s => clip(s, 300)).filter(Boolean)].slice(0, 6),
  } : undefined;

  const snapshot: WardShareSnapshot = {
    version: WARD_SNAPSHOT_VERSION,
    snapshotAt: now.toISOString(),
    patient: {
      name: patientFullName(p) || 'Unnamed patient',
      age: ageText(p.dateOfBirth, now),
      sex: cap(p.gender),
      hospitalNumber: p.hospitalNumber || undefined,
      hospital: input.hospitalName || undefined,
      ward: header?.ward,
      bed: header?.bed,
      diagnosis: header?.diagnosis ? clip(header.diagnosis, 200) : undefined,
      dayOfAdmission: input.admission?.status === 'active' ? header?.dayOfAdmission ?? null : null,
      postOpDay: header?.postOpDay ?? null,
      procedure: header?.procedure ? clip(header.procedure, 160) : undefined,
      admittedOn: iso(input.admission?.admissionDate),
    },
    allergies: (p.allergies ?? []).map(a => clip(a, 80)).filter(Boolean).slice(0, 10),
    clerking: clerkingBlock(input.encounters ?? [], input.userNames),
    problems,
    wounds,
    photos: [],
    vitals,
    results: recent.slice(0, L.results),
    pending: pendingAll.slice(0, L.pending).map(i => ({ name: clip(i.typeName || i.name || cap(i.type), 120), status: cap(i.status), since: iso(i.requestedAt) })),
    plan: openPlan.slice(0, L.plan).map(i => ({ text: clip(i.text, 240), kind: i.kind, status: cap(i.status) })),
    lastRound: lastRound && lastRound.lines.length ? lastRound : undefined,
    fluids: input.fluidLines?.length ? { lines: input.fluidLines.slice(0, 10).map(l => clip(l, 240)) } : undefined,
    notes,
  };
  return { snapshot, photoSources };
}
