/** Closing a monitoring episode: what must be true before it can close. Pure. */
import type { DetoxEpisode, EpisodeOutcome } from '../episodeTypes';
import { toTime } from './monitoringRules';

export interface CloseEpisodeInput {
  outcome: EpisodeOutcome;
  closedAt: Date;
  referredTo?: string;
  summary: string;
}

export function validateClose(episode: Pick<DetoxEpisode, 'startedAt' | 'status'>, c: CloseEpisodeInput, now: Date = new Date()): string[] {
  const errors: string[] = [];
  if (episode.status !== 'active') errors.push('This episode is already closed.');
  const t = toTime(c.closedAt);
  if (!Number.isFinite(t)) errors.push('Close time is required.');
  else {
    if (t > now.getTime() + 5 * 60_000) errors.push('Close time is in the future.');
    if (t < toTime(episode.startedAt)) errors.push('Close time is before the episode started.');
  }
  if (!c.summary.trim()) errors.push('A closing summary is required.');
  if ((c.outcome === 'transferred' || c.outcome === 'referred') && !c.referredTo?.trim()) errors.push('Say where the patient was transferred or referred to.');
  return errors;
}

