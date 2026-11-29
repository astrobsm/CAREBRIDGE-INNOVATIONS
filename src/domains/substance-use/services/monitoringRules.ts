/**
 * Withdrawal monitoring rules: red flags at the bedside, how often to observe,
 * and when the next observation is due. Pure (no database), so every rule is
 * unit-tested; the Monitoring tab, the ward round and the Today screen all
 * read the same answers.
 *
 * DECISION SUPPORT ONLY. The thresholds below are the commonly published ones
 * (CIWA-Ar: Sullivan 1989; COWS: Wesson & Ling 2003; RASS: Sessler 2002) and
 * must be confirmed against the practice's own protocol.
 */
import type { DetoxMonitoringRecord, SubstanceCategory } from '../../../types';
import type { DetoxEpisode, EpisodeScale } from '../episodeTypes';
import { interpretScale, vitalRedFlagDetails, SCALE_MAX, type ScaleType } from './withdrawalScales';
import { diastolicOf, systolicOf } from './detoxMonitoring';

export type FlagSeverity = 'critical' | 'urgent';

export interface RedFlag {
  id: string;
  label: string;
  severity: FlagSeverity;
  /** What to do now (escalation guidance). */
  action: string;
}

/** Signs ticked at the bedside. Each one is a red flag when present. */
export const CLINICAL_SIGNS: Array<{ id: string; label: string; severity: FlagSeverity; action: string; alcoholOnly?: boolean }> = [
  { id: 'seizure', label: 'Seizure since the last observation', severity: 'critical', action: 'Protect the airway, time the seizure, check glucose; treat per local protocol; urgent senior review.' },
  { id: 'hallucinations', label: 'Hallucinations (visual, tactile or auditory)', severity: 'urgent', action: 'Senior review; consider evolving delirium tremens; nurse in a quiet, lit area.' },
  { id: 'confusion', label: 'Confusion / disorientation', severity: 'urgent', action: 'Assess for delirium, hypoglycaemia, hypoxia, head injury and Wernicke encephalopathy.' },
  { id: 'ataxia', label: 'New ataxia / unsteady gait', severity: 'urgent', action: 'Possible Wernicke encephalopathy: parenteral thiamine per protocol (before glucose).', alcoholOnly: true },
  { id: 'ophthalmoplegia', label: 'Nystagmus / abnormal eye movements', severity: 'urgent', action: 'Possible Wernicke encephalopathy: parenteral thiamine per protocol (before glucose).', alcoholOnly: true },
  { id: 'chest_pain', label: 'Chest pain', severity: 'urgent', action: 'ECG and senior review (stimulant use, withdrawal hypertension).' },
  { id: 'suicidal', label: 'Suicidal thoughts / self-harm', severity: 'critical', action: 'Do not leave alone; remove means; urgent psychiatric review.' },
  { id: 'unable_oral', label: 'Persistent vomiting / unable to keep fluids down', severity: 'urgent', action: 'IV fluids, electrolytes (K, Mg, PO4); review antiemetic.' },
  { id: 'resp_depression', label: 'Slow or shallow breathing after a dose', severity: 'critical', action: 'Stop sedating drugs, support airway and breathing, oxygen; consider reversal per protocol; urgent senior review.' },
];

export interface ObservationFindings {
  scaleType?: EpisodeScale;
  scaleTotal?: number | null;
  pulse?: number;
  bloodPressure?: string;
  temperature?: number;
  respiratoryRate?: number;
  oxygenSaturation?: number;
  glucose?: number;
  rass?: number;
  hydration?: DetoxMonitoringRecord['hydration'];
  clinicalSigns?: string[];
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isAlcoholLike = (s?: SubstanceCategory) => s === 'alcohol' || s === 'sedatives';

/** Red flags in one observation, most serious first, each with what to do. */
export function detectRedFlags(o: ObservationFindings, substance?: SubstanceCategory): RedFlag[] {
  const out: RedFlag[] = [];
  const signs = new Set(o.clinicalSigns ?? []);

  for (const s of CLINICAL_SIGNS) {
    if (!signs.has(s.id)) continue;
    if (s.alcoholOnly && substance !== 'alcohol') {
      out.push({ id: s.id, label: s.label, severity: 'urgent', action: 'Senior review.' });
      continue;
    }
    out.push({ id: s.id, label: s.label, severity: s.severity, action: s.action });
  }

  if (o.scaleType && o.scaleType !== 'none' && fin(o.scaleTotal)) {
    const r = interpretScale(o.scaleType as ScaleType, o.scaleTotal);
    if (r.escalate) out.push({ id: 'scale_severe', label: `${o.scaleType} ${r.total}: ${r.band}`, severity: 'urgent', action: r.advice });
  }

  const sys = systolicOf(o.bloodPressure);
  const vit = vitalRedFlagDetails({
    heartRate: fin(o.pulse) ? o.pulse : undefined,
    systolic: sys, diastolic: diastolicOf(o.bloodPressure),
    temperature: fin(o.temperature) ? o.temperature : undefined,
    respiratoryRate: fin(o.respiratoryRate) ? o.respiratoryRate : undefined,
    oxygenSaturation: fin(o.oxygenSaturation) ? o.oxygenSaturation : undefined,
  });
  for (const v of vit) {
    const action = v.id === 'hypoxia' ? 'Oxygen, sit up, check airway and sedation (RASS); review the last sedative dose; senior review now.'
      : v.id === 'severe_hypertension' ? 'Repeat in 15 min; treat withdrawal; senior review if sustained.'
        : v.id === 'respiratory_rate' && fin(o.respiratoryRate) && o.respiratoryRate <= 8 ? 'Respiratory depression: stop sedatives, support breathing; urgent senior review.'
          : v.id === 'fever' ? 'Look for infection (aspiration, line, wound); fever with confusion suggests delirium tremens.'
            : 'Treat withdrawal, check fluids and electrolytes; senior review if sustained.';
    const critical = v.id === 'hypoxia' || (v.id === 'respiratory_rate' && fin(o.respiratoryRate) && o.respiratoryRate <= 8);
    out.push({ id: v.id, label: v.label, severity: critical ? 'critical' : 'urgent', action });
  }

  if (fin(o.glucose) && o.glucose < 4) {
    out.push({
      id: 'hypoglycaemia', label: `Glucose ${o.glucose} mmol/L`, severity: 'critical',
      action: substance === 'alcohol'
        ? 'Treat hypoglycaemia now, giving parenteral thiamine BEFORE (or with) glucose; recheck in 15 min.'
        : 'Treat hypoglycaemia now; recheck in 15 min.',
    });
  }

  if (fin(o.rass)) {
    if (o.rass <= -3) out.push({ id: 'over_sedation', label: `RASS ${o.rass} (deeply sedated)`, severity: 'critical', action: 'Hold sedating doses; airway and breathing; SpO₂ and RR every 15 min; senior review.' });
    else if (o.rass === -2) out.push({ id: 'over_sedation', label: 'RASS -2 (lightly sedated)', severity: 'urgent', action: 'Hold the next sedating dose; recheck in 30 min.' });
    else if (o.rass >= 3) out.push({ id: 'severe_agitation', label: `RASS +${o.rass} (very agitated)`, severity: 'urgent', action: 'Safety first; look for delirium and its causes; senior review.' });
  }

  if (o.hydration === 'severe_dehydration') out.push({ id: 'dehydration', label: 'Severe dehydration', severity: 'urgent', action: 'IV fluids and electrolytes; fluid balance chart.' });

  // Delirium tremens: confusion or hallucinations with autonomic overactivity,
  // in alcohol or sedative withdrawal.
  const autonomic = (fin(o.pulse) && o.pulse > 100) || (fin(o.temperature) && o.temperature >= 38) || (sys != null && sys >= 160);
  if (isAlcoholLike(substance) && (signs.has('confusion') || signs.has('hallucinations')) && autonomic) {
    out.push({ id: 'delirium_tremens', label: 'Possible delirium tremens (confusion with autonomic overactivity)', severity: 'critical', action: 'Medical emergency: urgent senior / critical-care review; treat per protocol; thiamine; fluids; nurse in HDU.' });
  }
  if (substance === 'alcohol' && signs.has('confusion') && (signs.has('ataxia') || signs.has('ophthalmoplegia'))) {
    out.push({ id: 'wernicke', label: 'Possible Wernicke encephalopathy', severity: 'critical', action: 'High-dose parenteral thiamine now, before glucose; urgent senior review.' });
  }

  const rank = (f: RedFlag) => (f.severity === 'critical' ? 0 : 1);
  const seen = new Set<string>();
  return out.sort((a, b) => rank(a) - rank(b)).filter(f => (seen.has(f.id) ? false : (seen.add(f.id), true)));
}

/** Standing reminders for the substance, shown on every alcohol episode. */
export function standingReminders(substance?: SubstanceCategory): string[] {
  if (substance === 'alcohol') {
    return [
      'Thiamine before glucose: give parenteral thiamine before any glucose-containing fluid (Wernicke risk).',
      'Seizure risk peaks 12–48 h after the last drink; delirium tremens 48–96 h.',
    ];
  }
  if (substance === 'sedatives') return ['Never stop benzodiazepines abruptly: seizure risk. Taper per protocol.'];
  if (substance === 'opioids') return ['Loss of tolerance after detox: overdose risk on relapse. Counsel before discharge.'];
  return [];
}

// ── Observation frequency ────────────────────────────────────────────────────

/**
 * Minutes until the next observation, from the score and the flags.
 *   any critical flag  15 min       any urgent flag  60 min
 *   CIWA-Ar  >= 10: 1 h;  < 10: 4 h
 *   COWS     >= 13: 1 h;  5–12: 2 h;  < 5: 4 h
 *   CIWA-B   >= 41: 1 h;  21–40: 4 h;  <= 20: 8 h
 *   no scale (vitals only), or scale not scored: 4 h / 2 h
 */
export function observationIntervalMinutes(scale: EpisodeScale | undefined, total: number | null | undefined, flags: RedFlag[] = []): number {
  if (flags.some(f => f.severity === 'critical')) return 15;
  if (flags.some(f => f.severity === 'urgent')) return 60;
  if (!scale || scale === 'none') return 240;
  if (!fin(total)) return 120;
  if (scale === 'CIWA-Ar') return total >= 10 ? 60 : 240;
  if (scale === 'COWS') return total >= 13 ? 60 : total >= 5 ? 120 : 240;
  return total >= 41 ? 60 : total >= 21 ? 240 : 480;
}

/** Minutes after a dose at which the response is reassessed. */
export const POST_DOSE_REVIEW_MIN = 60;
export const DUE_SOON_MIN = 15;

export const toTime = (v: unknown): number => {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' || typeof v === 'number') { const t = new Date(v).getTime(); return Number.isNaN(t) ? NaN : t; }
  return NaN;
};

export type DueStatus = 'overdue' | 'due_soon' | 'not_due';

export interface NextDue {
  dueAt: Date;
  intervalMinutes: number;
  status: DueStatus;
  /** Minutes past due (0 when not overdue). */
  minutesLate: number;
  /** Why it is due then ("CIWA-Ar 14 — hourly"). */
  basis: string;
  lastObservationAt?: Date;
}

export const isObservation = (r: Pick<DetoxMonitoringRecord, 'entryKind'>) => (r.entryKind ?? 'observation') === 'observation';
export const isDose = (r: Pick<DetoxMonitoringRecord, 'entryKind'>) => r.entryKind === 'dose';

/** The scale total stored on a record (scaleTotal, or the older ciwaScore / cowsScore). */
export function recordScore(r: DetoxMonitoringRecord): { scale?: ScaleType; total?: number } {
  if (r.scaleType && fin(r.scaleTotal)) return { scale: r.scaleType, total: r.scaleTotal };
  if (fin(r.ciwaScore)) return { scale: 'CIWA-Ar', total: r.ciwaScore };
  if (fin(r.cowsScore)) return { scale: 'COWS', total: r.cowsScore };
  return { scale: r.scaleType };
}

export function findingsOf(r: DetoxMonitoringRecord): ObservationFindings {
  const s = recordScore(r);
  return {
    scaleType: s.scale, scaleTotal: s.total ?? null, pulse: r.pulse, bloodPressure: r.bloodPressure, temperature: r.temperature,
    respiratoryRate: r.respiratoryRate, oxygenSaturation: r.oxygenSaturation, glucose: r.glucose, rass: r.rass,
    hydration: r.hydration, clinicalSigns: r.clinicalSigns,
  };
}

/** Records of an episode, oldest first. */
export function episodeRecords(episodeId: string, records: DetoxMonitoringRecord[]): DetoxMonitoringRecord[] {
  return records.filter(r => r.episodeId === episodeId && Number.isFinite(toTime(r.recordedAt)))
    .sort((a, b) => toTime(a.recordedAt) - toTime(b.recordedAt));
}

/** When the next observation is due for an active episode (null when closed). */
export function nextObservationDue(episode: Pick<DetoxEpisode, 'id' | 'status' | 'startedAt' | 'scale' | 'substanceCategory'>, records: DetoxMonitoringRecord[], now: Date = new Date()): NextDue | null {
  if (episode.status !== 'active') return null;
  const mine = episodeRecords(episode.id, records);
  const obs = mine.filter(isObservation);
  const last = obs[obs.length - 1];
  let dueMs: number;
  let interval: number;
  let basis: string;
  if (!last) {
    interval = 0;
    dueMs = toTime(episode.startedAt);
    basis = 'Baseline observation';
  } else {
    const findings = findingsOf(last);
    const flags = detectRedFlags(findings, episode.substanceCategory);
    const scale = findings.scaleType ?? (episode.scale === 'none' ? 'none' : episode.scale);
    interval = observationIntervalMinutes(scale, last.scaleNotDoneReason ? null : findings.scaleTotal, flags);
    dueMs = toTime(last.recordedAt) + interval * 60_000;
    const every = interval >= 60 ? `every ${interval / 60} h` : `every ${interval} min`;
    basis = flags.length ? `Red flag (${flags[0].label}): ${every}`
      : fin(findings.scaleTotal) && scale !== 'none' ? `${scale} ${findings.scaleTotal}: ${every}`
        : last.scaleNotDoneReason ? `Scale not scored (${last.scaleNotDoneReason}): ${every}` : `Vital signs: ${every}`;
    // A dose given after the last observation is reassessed an hour later.
    const lastDose = mine.filter(isDose).filter(d => toTime(d.recordedAt) > toTime(last.recordedAt)).pop();
    if (lastDose) {
      const review = toTime(lastDose.recordedAt) + POST_DOSE_REVIEW_MIN * 60_000;
      if (review < dueMs) { dueMs = review; basis = `Reassess ${POST_DOSE_REVIEW_MIN} min after the dose given`; }
    }
  }
  const late = Math.floor((now.getTime() - dueMs) / 60_000);
  const status: DueStatus = now.getTime() > dueMs ? 'overdue' : dueMs - now.getTime() <= DUE_SOON_MIN * 60_000 ? 'due_soon' : 'not_due';
  return {
    dueAt: new Date(dueMs), intervalMinutes: interval, status, minutesLate: status === 'overdue' ? Math.max(0, late) : 0, basis,
    lastObservationAt: last ? new Date(toTime(last.recordedAt)) : undefined,
  };
}

// ── Validation ──────────────────────────────────────────────────────────────

export interface ObservationDraft extends ObservationFindings {
  recordedAt: Date;
  scaleItems?: Record<string, number>;
  scaleNotDoneReason?: string;
}

const RANGES: Array<[keyof ObservationDraft, string, number, number]> = [
  ['pulse', 'Heart rate', 20, 250],
  ['temperature', 'Temperature (°C)', 30, 45],
  ['respiratoryRate', 'Respiratory rate', 0, 80],
  ['oxygenSaturation', 'SpO₂ (%)', 50, 100],
  ['glucose', 'Glucose (mmol/L)', 0.5, 40],
  ['rass', 'RASS', -5, 4],
];

/** Problems that stop an observation being saved (empty when it can be). */
export function validateObservation(d: ObservationDraft, episode: Pick<DetoxEpisode, 'startedAt' | 'scale'>, now: Date = new Date(), scaleComplete = true): string[] {
  const errors: string[] = [];
  const t = toTime(d.recordedAt);
  if (!Number.isFinite(t)) errors.push('Observation time is required.');
  else {
    if (t > now.getTime() + 5 * 60_000) errors.push('Observation time is in the future.');
    if (t < toTime(episode.startedAt) - 60_000) errors.push('Observation time is before the episode started.');
  }
  for (const [k, label, lo, hi] of RANGES) {
    const v = d[k];
    if (v == null) continue;
    if (!fin(v) || v < lo || v > hi) errors.push(`${label} must be between ${lo} and ${hi}.`);
  }
  if (d.rass != null && fin(d.rass) && !Number.isInteger(d.rass)) errors.push('RASS is a whole number from -5 to +4.');
  if (d.bloodPressure) {
    const s = systolicOf(d.bloodPressure); const di = diastolicOf(d.bloodPressure);
    if (s == null || di == null) errors.push('Blood pressure must be written as systolic/diastolic, e.g. 130/85.');
    else if (s < 50 || s > 300 || di < 20 || di > 200 || di >= s) errors.push('Blood pressure values are not plausible.');
  }
  const usesScale = episode.scale !== 'none';
  if (usesScale && !d.scaleNotDoneReason?.trim()) {
    if (!fin(d.scaleTotal)) errors.push(`Score the ${episode.scale}, or give the reason it was not done.`);
    else if (!scaleComplete) errors.push(`Score every ${episode.scale} item, or give the reason it was not done.`);
    else {
      const max = SCALE_MAX[episode.scale as ScaleType];
      if (!Number.isInteger(d.scaleTotal) || d.scaleTotal < 0 || d.scaleTotal > max) errors.push(`${episode.scale} must be a whole number from 0 to ${max}.`);
    }
  }
  const anyVital = [d.pulse, d.bloodPressure, d.temperature, d.respiratoryRate, d.oxygenSaturation].some(v => v != null && v !== '');
  if (!anyVital && !fin(d.scaleTotal)) errors.push('Record at least one vital sign or a score.');
  return errors;
}
