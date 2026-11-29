/**
 * A detox / withdrawal monitoring episode (Dexie `detoxEpisodes`, Supabase
 * `detox_episodes`, 20261129150000_detox_episodes.sql).
 *
 * Started from a substance-use assessment, it holds what applies to the whole
 * episode: the substance, the withdrawal scale, the protocol and the care
 * setting, and, when closed, the outcome and summary. The serial observations
 * and the doses given are rows of `detoxMonitoringRecords` carrying its id,
 * so two nurses on two devices never overwrite each other's entries.
 */
import type { SubstanceCategory } from '../../types';
import type { ScaleType } from './services/withdrawalScales';

export const EPISODE_SCALES = ['CIWA-Ar', 'COWS', 'CIWA-B', 'none'] as const;
export type EpisodeScale = ScaleType | 'none';

export const EPISODE_PROTOCOLS = ['symptom_triggered', 'fixed_dose_taper', 'opioid_agonist', 'supportive_only', 'other'] as const;
export type EpisodeProtocol = typeof EPISODE_PROTOCOLS[number];

export const EPISODE_SETTINGS = ['inpatient_ward', 'hdu_icu', 'supervised_outpatient', 'outpatient_home'] as const;
export type EpisodeSetting = typeof EPISODE_SETTINGS[number];

export const EPISODE_OUTCOMES = ['completed', 'transferred', 'self_discharged', 'referred'] as const;
export type EpisodeOutcome = typeof EPISODE_OUTCOMES[number];

export const PROTOCOL_LABEL: Record<EpisodeProtocol, string> = {
  symptom_triggered: 'Symptom-triggered (score-guided)',
  fixed_dose_taper: 'Fixed-dose taper',
  opioid_agonist: 'Opioid agonist (buprenorphine / methadone)',
  supportive_only: 'Supportive care only',
  other: 'Other (see notes)',
};

export const SETTING_LABEL: Record<EpisodeSetting, string> = {
  inpatient_ward: 'Inpatient ward',
  hdu_icu: 'HDU / ICU',
  supervised_outpatient: 'Supervised outpatient',
  outpatient_home: 'Outpatient / home',
};

export const OUTCOME_LABEL: Record<EpisodeOutcome, string> = {
  completed: 'Completed',
  transferred: 'Transferred',
  self_discharged: 'Self-discharged',
  referred: 'Referred',
};

export interface DetoxEpisode {
  id: string;
  patientId: string;
  hospitalId?: string;
  assessmentId: string;
  substanceCategory: SubstanceCategory;
  substanceName?: string;
  scale: EpisodeScale;
  protocol: EpisodeProtocol;
  protocolNotes?: string;
  setting: EpisodeSetting;
  /** ISO time monitoring started. */
  startedAt: string;
  startedBy: string;
  startedByName?: string;
  status: 'active' | 'closed';
  closedAt?: string;
  closedBy?: string;
  closedByName?: string;
  outcome?: EpisodeOutcome;
  /** Where the patient was transferred / referred to. */
  referredTo?: string;
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

/** The scale that fits a substance (alcohol: CIWA-Ar; opioids: COWS; benzodiazepines: CIWA-B). */
export function defaultScaleFor(category: SubstanceCategory | undefined): EpisodeScale {
  if (category === 'alcohol') return 'CIWA-Ar';
  if (category === 'opioids') return 'COWS';
  if (category === 'sedatives') return 'CIWA-B';
  return 'none';
}
