/**
 * Substance use as a peri-operative risk. Pure.
 *
 * Read from the patient's substance-use assessments (past 12 months), any
 * active monitoring episode, and the latest clerking's social history. The
 * surgical readiness check shows the result as a non-blocking warning; it
 * never stops a booking or a theatre start.
 */
import type { SubstanceCategory, SubstanceUseAssessment } from '../../../types';
import type { DetoxEpisode } from '../episodeTypes';
import { toTime } from './monitoringRules';

export type PeriopRiskId =
  | 'active_monitoring' | 'alcohol_withdrawal' | 'smoking' | 'opioid_tolerance' | 'benzodiazepine'
  | 'stimulant' | 'cannabis' | 'other_substance';

export interface PeriopSubstanceRisk {
  id: PeriopRiskId;
  label: string;
  detail: string;
}

const DETAIL: Record<PeriopRiskId, { label: string; detail: string }> = {
  active_monitoring: { label: 'In active withdrawal monitoring', detail: 'Coordinate timing of surgery with the detox team; elective surgery is usually deferred until withdrawal settles.' },
  alcohol_withdrawal: { label: 'Alcohol withdrawal risk after surgery', detail: 'CIWA-Ar monitoring from admission (onset 6–24 h after the last drink); thiamine before glucose; check LFTs, clotting, Mg and nutrition.' },
  smoking: { label: 'Tobacco use: flap / graft healing risk', detail: 'Advise stopping at least 4 weeks before (and after) flap or graft surgery; nicotine replacement still impairs perfusion less than smoking.' },
  opioid_tolerance: { label: 'Opioid use: tolerance for analgesia planning', detail: 'Plan multimodal / regional analgesia; do not stop maintenance treatment; expect higher requirements; involve the pain / addiction team.' },
  benzodiazepine: { label: 'Benzodiazepine / sedative use', detail: 'Do not stop abruptly (seizure risk); anaesthetic tolerance; continue or taper per protocol.' },
  stimulant: { label: 'Stimulant use: cardiovascular risk', detail: 'Ask about last use; recent cocaine or amphetamine use raises arrhythmia and hypertension risk; ECG; consider deferring elective surgery.' },
  cannabis: { label: 'Cannabis use', detail: 'Possible higher anaesthetic requirements and airway reactivity if smoked; ask about last use.' },
  other_substance: { label: 'Other substance use', detail: 'Review the substance-use assessment with the anaesthetist.' },
};

const BY_CATEGORY: Partial<Record<SubstanceCategory, PeriopRiskId>> = {
  alcohol: 'alcohol_withdrawal', tobacco: 'smoking', opioids: 'opioid_tolerance', sedatives: 'benzodiazepine',
  stimulants: 'stimulant', cannabinoids: 'cannabis', hallucinogens: 'other_substance', inhalants: 'other_substance', other: 'other_substance',
};

const YEAR = 365 * 86_400_000;
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)]);

export interface PeriopInput {
  assessments?: Array<Pick<SubstanceUseAssessment, 'substances' | 'assessmentDate' | 'createdAt' | 'status'>>;
  episodes?: Array<Pick<DetoxEpisode, 'status' | 'substanceCategory'>>;
  /** Social history answers from the latest clerking (history.social). */
  social?: Record<string, unknown> | null;
  now?: Date;
}

export function periopSubstanceRisks(input: PeriopInput): PeriopSubstanceRisk[] {
  const now = (input.now ?? new Date()).getTime();
  const ids = new Set<PeriopRiskId>();
  const why = new Map<PeriopRiskId, string[]>();
  const add = (id: PeriopRiskId, source: string) => { ids.add(id); why.set(id, [...(why.get(id) ?? []), source]); };

  if ((input.episodes ?? []).some(e => e.status === 'active')) add('active_monitoring', 'active episode');
  for (const e of input.episodes ?? []) if (e.status === 'active' && BY_CATEGORY[e.substanceCategory]) add(BY_CATEGORY[e.substanceCategory]!, 'active episode');

  for (const a of input.assessments ?? []) {
    const t = toTime(a.assessmentDate ?? a.createdAt);
    if (!Number.isFinite(t) || now - t > YEAR) continue;
    for (const s of a.substances ?? []) {
      const id = BY_CATEGORY[s.substanceCategory];
      if (id) add(id, 'substance-use assessment');
    }
  }

  const social = input.social;
  if (social) {
    if (social.alcohol === 'Heavy') add('alcohol_withdrawal', 'clerking: heavy alcohol use');
    if (social.smoking === 'Current smoker' || social.smoking === 'Snuff / chewing tobacco') add('smoking', `clerking: ${String(social.smoking).toLowerCase()}`);
    const other = list(social.substances);
    if (other.includes('Cannabis')) add('cannabis', 'clerking');
    if (other.includes('Tramadol / codeine misuse')) add('opioid_tolerance', 'clerking: tramadol / codeine misuse');
    if (other.includes('Other drugs')) add('other_substance', 'clerking');
  }

  const order: PeriopRiskId[] = ['active_monitoring', 'alcohol_withdrawal', 'opioid_tolerance', 'benzodiazepine', 'stimulant', 'smoking', 'cannabis', 'other_substance'];
  return order.filter(id => ids.has(id)).map(id => ({
    id, label: DETAIL[id].label,
    detail: `${DETAIL[id].detail} (from ${[...new Set(why.get(id))].join(', ')})`,
  }));
}
