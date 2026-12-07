/**
 * What the pre-surgical conference shows from the patient's record, read
 * through the shared readers (src/domains/patient-record): latest risks,
 * allergies and current medicines, key recent labs with flags, latest vital
 * signs / BMI / blood group, and the scanned investigation reports.
 *
 * Pure and read-only: the page loads the record, this decides what fits on a
 * slide (newest / most relevant first, "+N more" for the rest).
 */
import { bandLabel } from '../riskScores/scoring';
import type { PatientFacts } from '../patient-record/facts';
import type { LatestRisks } from '../patient-record/risks';
import type { RecordLabs } from '../patient-record/labs';
import { BP_TEXT, labRows, PRE_ANAESTHETIC_LABS, shortDay } from '../patient-record/summary';
import { INVESTIGATION_KINDS, type PatientDocument } from '../patient-record/documents';
import type { CurrentMed } from '../mdt/currentMeds';

export type LineTone = 'normal' | 'abnormal' | 'critical' | 'muted';

export interface RecordLine {
  label: string;
  value: string;
  /** Where and when it was recorded ("Risk history · 3 Dec 2026"). */
  meta?: string;
  tone: LineTone;
}

export interface Capped<T> { items: T[]; more: number }

export interface ConferenceRecord {
  /** Every allergy (never capped: they are the safety-critical item). */
  allergies: string[];
  risks: RecordLine[];
  vitals: RecordLine[];
  medicines: Capped<RecordLine>;
  labs: Capped<RecordLine>;
  reports: Capped<PatientDocument>;
}

export interface ConferenceRecordInput {
  facts: PatientFacts | null | undefined;
  risks: LatestRisks | null | undefined;
  labs: RecordLabs | null | undefined;
  medicines: Pick<CurrentMed, 'key' | 'drug' | 'dose' | 'route' | 'frequency' | 'sources' | 'conflicts'>[] | null | undefined;
  documents: PatientDocument[] | null | undefined;
  ageYears?: number | null;
  sex?: string | null;
  now?: Date;
  limits?: Partial<{ medicines: number; labs: number; reports: number }>;
}

export const CONFERENCE_LIMITS = { medicines: 8, labs: 8, reports: 6 };
/** Results shown beyond the pre-anaesthetic set, when the record has them. */
export const CONFERENCE_LAB_KEYS = [...PRE_ANAESTHETIC_LABS, 'albumin', 'crp'];

export function capList<T>(items: T[], max: number): Capped<T> {
  return items.length > max ? { items: items.slice(0, max), more: items.length - max } : { items, more: 0 };
}

const meta = (source?: string, at?: string) => [source, shortDay(at)].filter(Boolean).join(' · ') || undefined;

const toneOfFlag = (flag?: string): LineTone =>
  flag === 'critical_low' || flag === 'critical_high' ? 'critical' : flag === 'low' || flag === 'high' ? 'abnormal' : 'normal';

const FLAG_TEXT: Record<string, string> = { low: 'low', high: 'high', critical_low: 'critically low', critical_high: 'critically high' };

const TONE_RANK: Record<LineTone, number> = { critical: 0, abnormal: 1, normal: 2, muted: 3 };

export function buildConferenceRecord(i: ConferenceRecordInput): ConferenceRecord {
  const now = i.now ?? new Date();
  const lim = { ...CONFERENCE_LIMITS, ...(i.limits ?? {}) };
  const f = i.facts;
  const r = i.risks;

  const risks: RecordLine[] = [
    r?.caprini
      ? { label: 'Caprini', value: `${r.caprini.score} (${bandLabel('caprini', r.caprini.band)})`, meta: meta('Risk history', r.caprini.at), tone: 'normal' }
      : { label: 'Caprini', value: 'not assessed', tone: 'muted' },
    r?.braden
      ? { label: 'Braden', value: `${r.braden.score} (${bandLabel('braden', r.braden.band)})`, meta: meta('Risk history', r.braden.at), tone: 'normal' }
      : { label: 'Braden', value: 'not assessed', tone: 'muted' },
    r?.asa
      ? { label: 'ASA', value: `${r.asa.value}${r.asa.emergency ? 'E' : ''}`, meta: meta(r.asa.source, r.asa.at), tone: r.asa.value >= 3 ? 'abnormal' : 'normal' }
      : { label: 'ASA', value: 'not recorded', tone: 'muted' },
  ];

  const v = f?.vitals;
  const vitalText = v ? [
    BP_TEXT(v.systolic, v.diastolic) && `BP ${BP_TEXT(v.systolic, v.diastolic)} mmHg`,
    v.pulse && `Pulse ${v.pulse}/min`,
    v.respiratoryRate && `RR ${v.respiratoryRate}/min`,
    v.temperature && `Temp ${v.temperature} °C`,
    v.spo2 && `SpO₂ ${v.spo2}%`,
  ].filter(Boolean).join(' · ') : '';
  const vitals: RecordLine[] = [
    vitalText ? { label: 'Vital signs', value: vitalText, meta: meta('Vital signs', v!.at), tone: 'normal' } : { label: 'Vital signs', value: 'not recorded', tone: 'muted' },
    f?.weightKg ? { label: 'Weight', value: `${f.weightKg.value} kg`, meta: meta(f.weightKg.source, f.weightKg.at), tone: 'normal' } : { label: 'Weight', value: 'not recorded', tone: 'muted' },
    f?.bmi ? { label: 'BMI', value: String(f.bmi.value), meta: meta(f.bmi.source, f.bmi.at), tone: f.bmi.value >= 30 || f.bmi.value < 18.5 ? 'abnormal' : 'normal' } : { label: 'BMI', value: 'not recorded', tone: 'muted' },
    f?.bloodGroup ? { label: 'Blood group', value: f.bloodGroup.value, meta: meta(f.bloodGroup.source, f.bloodGroup.at), tone: 'normal' } : { label: 'Blood group', value: 'not recorded', tone: 'muted' },
  ];

  const meds = (i.medicines ?? []).map<RecordLine>(m => ({
    label: m.drug,
    value: [m.dose, m.route, m.frequency].filter(Boolean).join(' '),
    meta: [m.sources.map(s => s.label).join('; '), m.conflicts.length ? 'recorded differently elsewhere' : ''].filter(Boolean).join(' · ') || undefined,
    tone: m.conflicts.length ? 'abnormal' : 'normal',
  }));

  // Abnormal first (an old abnormal value too, marked old), then the newest; an old normal value is muted.
  const labs = labRows(i.labs ?? undefined, CONFERENCE_LAB_KEYS, { now, ageYears: i.ageYears, sex: i.sex })
    .map(row => { const t = toneOfFlag(row.flag); return { row, tone: row.stale && t === 'normal' ? 'muted' as const : t }; })
    .sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || b.row.at.localeCompare(a.row.at))
    .map<RecordLine>(({ row, tone }) => ({
      label: row.label,
      value: `${row.text}${row.flag && FLAG_TEXT[row.flag] ? ` (${FLAG_TEXT[row.flag]})` : ''}`,
      meta: [row.source, shortDay(row.at), row.stale ? 'old' : ''].filter(Boolean).join(' · '),
      tone,
    }));

  // Reports linked to the planned operation first, then the newest.
  const reports = (i.documents ?? []).filter(d => INVESTIGATION_KINDS.includes(d.kind));

  return {
    allergies: [...(f?.allergies ?? [])],
    risks,
    vitals,
    medicines: capList(meds, lim.medicines),
    labs: capList(labs, lim.labs),
    reports: capList(reports, lim.reports),
  };
}

// ── Photographs ─────────────────────────────────────────────────────────────

export interface ConferencePhoto {
  id: string;
  src: string;
  thumb: string;
  description?: string;
  bodyLocation?: string;
  /** ISO. */
  at: string;
  source: string;
}

export interface ConferencePhotoInput {
  /** Patient photos and encounter photos (shared reader, photo kinds). */
  photos?: PatientDocument[];
  /** Gallery items from other modules (photos/gallery buildGallery: wound monitor, skin graft). */
  gallery?: Array<{ id: string; source: string; takenAt: string; src: string; thumb: string; caption?: string; label?: string }>;
  /** Legacy wound records with photos. */
  wounds?: Array<{ id: string; location?: string; label?: string; photos?: Array<{ id: string; url?: string; imageData?: string; capturedAt: Date | string }> }>;
}

const isoOf = (v: unknown) => { const t = new Date(v as string).getTime(); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** Every photograph of the patient as one list, newest first, each once. Pure. */
export function conferencePhotos(i: ConferencePhotoInput): ConferencePhoto[] {
  const out: ConferencePhoto[] = [];
  const seen = new Set<string>();
  const add = (p: ConferencePhoto) => { if (!p.src || seen.has(p.id)) return; seen.add(p.id); out.push(p); };
  for (const d of i.photos ?? []) {
    if (d.preview.type !== 'image') continue;
    add({ id: d.ref, src: d.preview.src, thumb: d.preview.thumb, description: d.title, at: d.at, source: d.module });
  }
  for (const g of i.gallery ?? []) {
    if (g.source === 'patient') continue; // already in `photos`
    add({ id: `gallery:${g.id}`, src: g.src, thumb: g.thumb || g.src, description: g.caption, bodyLocation: undefined, at: g.takenAt, source: g.label || 'Wound monitor' });
  }
  for (const w of i.wounds ?? []) {
    for (const ph of w.photos ?? []) {
      const at = isoOf(ph.capturedAt);
      const src = ph.url ?? ph.imageData ?? '';
      if (!at) continue;
      add({ id: `wound:${w.id}:${ph.id}`, src, thumb: src, description: w.label, bodyLocation: w.location, at, source: `Wound - ${w.label || 'record'}` });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}
