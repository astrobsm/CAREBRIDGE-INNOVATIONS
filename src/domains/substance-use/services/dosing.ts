/**
 * Symptom-triggered dosing: DECISION SUPPORT ONLY.
 *
 * The app never prescribes and never proposes a drug or a dose. It shows the
 * protocol threshold the score has crossed ("CIWA-Ar >= 10: consider a dose per
 * local protocol"), the safety holds (sedation, slow breathing, low SpO2) that
 * override it, and the doses staff actually GAVE, with the 24-hour total.
 */
import type { DetoxMonitoringRecord } from '../../../types';
import type { EpisodeScale } from '../episodeTypes';
import { isDose, toTime } from './monitoringRules';

export const NO_AUTONOMOUS_PRESCRIBING =
  'Decision support only: this app does not prescribe or choose a dose. Give only what a prescriber has ordered under the local protocol.';

export type PromptLevel = 'none' | 'consider' | 'consider_urgent' | 'hold';

export interface ProtocolPrompt {
  level: PromptLevel;
  /** The threshold crossed, e.g. "CIWA-Ar ≥ 10". */
  threshold?: string;
  text: string;
}

export interface PromptInput {
  scale: EpisodeScale;
  total?: number | null;
  rass?: number;
  respiratoryRate?: number;
  oxygenSaturation?: number;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** What the protocol threshold says for this score (safety holds first). */
export function protocolPrompt(p: PromptInput): ProtocolPrompt {
  const holds: string[] = [];
  if (fin(p.rass) && p.rass <= -2) holds.push(`RASS ${p.rass}`);
  if (fin(p.respiratoryRate) && p.respiratoryRate < 10) holds.push(`RR ${p.respiratoryRate}`);
  if (fin(p.oxygenSaturation) && p.oxygenSaturation < 92) holds.push(`SpO₂ ${p.oxygenSaturation}%`);
  if (holds.length) {
    return { level: 'hold', threshold: holds.join(', '), text: `Safety hold (${holds.join(', ')}): withhold sedating doses and review the patient with a prescriber before any further dose.` };
  }
  if (p.scale === 'none') return { level: 'none', text: 'No withdrawal scale for this substance: treat symptoms per local protocol.' };
  if (!fin(p.total)) return { level: 'none', text: `Score the ${p.scale} to see the protocol threshold.` };
  const t = p.total;
  if (p.scale === 'CIWA-Ar') {
    if (t < 10) return { level: 'none', threshold: 'CIWA-Ar < 10', text: 'CIWA-Ar < 10: below the usual dosing threshold; supportive care and reassess in 4 h.' };
    if (t <= 15) return { level: 'consider', threshold: 'CIWA-Ar ≥ 10', text: 'CIWA-Ar ≥ 10: consider a symptom-triggered dose per local protocol; reassess 1 h after any dose.' };
    return { level: 'consider_urgent', threshold: 'CIWA-Ar ≥ 16', text: 'CIWA-Ar ≥ 16: severe withdrawal; consider a dose now per local protocol, thiamine before glucose, and senior review; reassess hourly.' };
  }
  if (p.scale === 'COWS') {
    if (t < 5) return { level: 'none', threshold: 'COWS < 5', text: 'COWS < 5: no active withdrawal; reassess per protocol.' };
    if (t <= 12) return { level: 'consider', threshold: 'COWS 5–12', text: 'COWS 5–12: mild withdrawal; consider symptomatic treatment per local protocol (agonist induction thresholds are protocol-specific).' };
    if (t <= 24) return { level: 'consider', threshold: 'COWS ≥ 13', text: 'COWS ≥ 13: moderate withdrawal; consider treatment per local protocol; reassess in 1 h.' };
    return { level: 'consider_urgent', threshold: 'COWS ≥ 25', text: 'COWS ≥ 25: moderately severe or severe withdrawal; senior review and treatment per local protocol now.' };
  }
  if (t <= 20) return { level: 'none', threshold: 'CIWA-B ≤ 20', text: 'CIWA-B ≤ 20: mild; continue the taper as ordered.' };
  if (t <= 40) return { level: 'consider', threshold: 'CIWA-B 21–40', text: 'CIWA-B 21–40: moderate; review the taper rate with the prescriber.' };
  return { level: 'consider_urgent', threshold: 'CIWA-B ≥ 41', text: 'CIWA-B ≥ 41: severe; slow the taper, seizure precautions, senior review.' };
}

export interface DoseTotal {
  medication: string;
  unit: string;
  /** Sum of the numeric amounts; null when any dose had no numeric amount. */
  total: number | null;
  doses: number;
  firstAt: Date;
  lastAt: Date;
}

/** Doses given in the 24 hours up to `now`, totalled per medication and unit. */
export function cumulativeDose24h(records: DetoxMonitoringRecord[], now: Date = new Date()): DoseTotal[] {
  const from = now.getTime() - 24 * 3_600_000;
  const by = new Map<string, DoseTotal>();
  for (const r of records) {
    if (!isDose(r)) continue;
    for (const m of r.medicationsGiven ?? []) {
      const at = toTime(m.time ?? r.recordedAt);
      if (!Number.isFinite(at) || at <= from || at > now.getTime()) continue;
      const name = (m.medication || '').trim();
      if (!name) continue;
      const unit = (m.unit || '').trim();
      const key = `${name.toLowerCase()}|${unit.toLowerCase()}`;
      const cur = by.get(key) ?? { medication: name, unit, total: 0, doses: 0, firstAt: new Date(at), lastAt: new Date(at) };
      cur.doses += 1;
      cur.total = cur.total == null || !fin(m.amount) ? null : Math.round((cur.total + m.amount) * 1000) / 1000;
      if (at < cur.firstAt.getTime()) cur.firstAt = new Date(at);
      if (at > cur.lastAt.getTime()) cur.lastAt = new Date(at);
      by.set(key, cur);
    }
  }
  return [...by.values()].sort((a, b) => a.medication.localeCompare(b.medication));
}

export const ADVERSE_EFFECTS = [
  { id: 'over_sedation', label: 'Over-sedation' },
  { id: 'respiratory_depression', label: 'Respiratory depression' },
  { id: 'hypotension', label: 'Hypotension' },
  { id: 'paradoxical_agitation', label: 'Paradoxical agitation' },
  { id: 'fall', label: 'Fall' },
  { id: 'allergic_reaction', label: 'Allergic reaction' },
  { id: 'other', label: 'Other (see notes)' },
] as const;

export interface DoseDraft {
  medication: string;
  amount?: number | null;
  unit: string;
  route: string;
  givenAt: Date;
}

export function validateDose(d: DoseDraft, episodeStartedAt: string, now: Date = new Date()): string[] {
  const errors: string[] = [];
  if (!d.medication.trim()) errors.push('Medication is required.');
  if (!fin(d.amount) || d.amount <= 0) errors.push('Amount must be a number greater than 0.');
  if (!d.unit.trim()) errors.push('Unit is required.');
  if (!d.route.trim()) errors.push('Route is required.');
  const t = toTime(d.givenAt);
  if (!Number.isFinite(t)) errors.push('Time given is required.');
  else {
    if (t > now.getTime() + 5 * 60_000) errors.push('Time given is in the future.');
    if (t < toTime(episodeStartedAt) - 60_000) errors.push('Time given is before the episode started.');
  }
  return errors;
}
