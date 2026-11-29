/**
 * DSM-5 substance use disorder: the 11 criteria (past 12 months) and the
 * severity from the count met: 2–3 mild, 4–5 moderate, 6 or more severe.
 * Fewer than 2 does not meet the threshold for a disorder.
 *
 * Tolerance and withdrawal are not counted when they occur only with
 * medicines taken as prescribed under medical supervision (e.g. opioid
 * analgesia after surgery): the clinician leaves those two unticked.
 */

export const DSM5_CRITERIA = [
  { id: 'larger_amounts', label: 'Taken in larger amounts or for longer than intended' },
  { id: 'cut_down', label: 'Persistent desire or unsuccessful efforts to cut down' },
  { id: 'time_spent', label: 'Great deal of time obtaining, using or recovering' },
  { id: 'craving', label: 'Craving or strong urge to use' },
  { id: 'role_failure', label: 'Failure to fulfil obligations at work, school or home' },
  { id: 'social_problems', label: 'Continued use despite social or interpersonal problems' },
  { id: 'activities_given_up', label: 'Important activities given up or reduced' },
  { id: 'hazardous_use', label: 'Recurrent use in physically hazardous situations' },
  { id: 'despite_harm', label: 'Continued use despite physical or psychological problems' },
  { id: 'tolerance', label: 'Tolerance (not counted if only on prescribed medicine)' },
  { id: 'withdrawal', label: 'Withdrawal (not counted if only on prescribed medicine)' },
] as const;

export type Dsm5CriterionId = typeof DSM5_CRITERIA[number]['id'];
export type Dsm5Severity = 'none' | 'mild' | 'moderate' | 'severe';

const IDS = new Set<string>(DSM5_CRITERIA.map(c => c.id));

/** Count of distinct, known criteria met. */
export function dsm5Count(met: readonly string[] | undefined | null): number {
  return new Set((met ?? []).filter(id => IDS.has(id))).size;
}

export function dsm5Severity(met: readonly string[] | undefined | null): Dsm5Severity {
  const n = dsm5Count(met);
  if (n >= 6) return 'severe';
  if (n >= 4) return 'moderate';
  if (n >= 2) return 'mild';
  return 'none';
}

export const DSM5_SEVERITY_LABEL: Record<Dsm5Severity, string> = {
  none: 'Below threshold (0–1)',
  mild: 'Mild (2–3)',
  moderate: 'Moderate (4–5)',
  severe: 'Severe (6+)',
};
