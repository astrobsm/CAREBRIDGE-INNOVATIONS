/**
 * What the checker sees for each line: the English, the text the handouts
 * print now (an approved correction in place), and where the line stands.
 */
import type { LinePair } from '../checks';
import type { CheckState } from './api';

export type LineStatus = 'unchecked' | 'ticked' | 'approved' | 'waiting' | 'rejected';
export interface CheckerLine { key: string; english: string; shown: string; status: LineStatus; sentCorrection: string | null }

export function checkerLines(lines: LinePair[], state: CheckState): CheckerLine[] {
  const approved = new Map<string, CheckState['approved'][number]>();
  for (const a of [...state.approved].sort((x, y) => x.at.localeCompare(y.at))) approved.set(a.key, a);
  const latest = new Map(state.latest.map(l => [l.key, l]));
  return lines.map(l => {
    const a = approved.get(l.key);
    const inForce = a && a.english === l.english ? a : null;
    const shown = inForce ? inForce.text : l.translated;
    const last = latest.get(l.key);
    const current = last && last.english === l.english ? last : null;
    let status: LineStatus = inForce ? 'approved' : 'unchecked';
    let sentCorrection: string | null = null;
    if (current?.verdict === 'correct' && current.shown === shown) status = inForce ? 'approved' : 'ticked';
    if (current?.verdict === 'correction') {
      sentCorrection = current.correction;
      if (current.decision === null) status = 'waiting';
      else if (current.decision === 'rejected' && !inForce) status = 'rejected';
    }
    return { key: l.key, english: l.english, shown, status, sentCorrection };
  });
}

/** Lines still needing the checker: not ticked, not approved, no correction waiting. */
export const needsChecking = (l: CheckerLine) => l.status === 'unchecked' || l.status === 'rejected';

/** Record what was just sent, so the page updates without reopening. */
export function applySent(state: CheckState, sent: { key: string; english: string; shown: string; verdict: 'correct' | 'correction'; correction?: string; checkerName: string }, at: string): CheckState {
  return {
    ...state,
    latest: [
      ...state.latest.filter(l => l.key !== sent.key),
      { key: sent.key, english: sent.english, shown: sent.shown, verdict: sent.verdict, correction: sent.correction ?? null, decision: null, checker: sent.checkerName, at },
    ],
  };
}
