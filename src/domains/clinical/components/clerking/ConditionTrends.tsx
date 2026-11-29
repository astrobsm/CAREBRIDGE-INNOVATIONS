/**
 * Per-problem trends of the follow-up measurements (ulcer area, granulation,
 * pain, ABPI, graft take, HbA1c …) from the patient's signed follow-ups and
 * the initial clerking's baseline, with the change in words; and the
 * problem's complication history. Read live from Dexie; the logic is in
 * clerking/conditionFollowUp.ts (problemTrends, trendLine).
 */
import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { db } from '../../../../database';
import type { ClerkingData } from '../../clerking/types';
import type { FollowUpData } from '../../clerking/engine';
import type { ClinicalProblem, ProblemProgressEntry } from '../../clerking/records';
import { problemTrends, trendLine, withUnit, type DatedFollowUp } from '../../clerking/conditionFollowUp';

export interface ConditionHistory { followUps: DatedFollowUp[]; baseline: { at: string; data: ClerkingData } | null }

const iso = (d: Date | string) => new Date(d).toISOString();

/** The patient's signed follow-ups and the signed initial clerking (the baseline), live. */
export function useConditionHistory(patientId: string): ConditionHistory | undefined {
  return useLiveQuery(async () => {
    const encs = (await db.clinicalEncounters.where('patientId').equals(patientId).toArray()).filter(e => e.clerking?.status === 'signed');
    const followUps = encs.filter(e => e.clerking!.kind === 'follow_up')
      .map(e => ({ at: e.clerking!.signedAt || iso(e.createdAt), data: e.clerking!.data as FollowUpData, encounterId: e.id }));
    const initial = encs.filter(e => e.clerking!.kind === 'initial').sort((a, b) => iso(b.createdAt).localeCompare(iso(a.createdAt)))[0];
    return { followUps, baseline: initial ? { at: iso(initial.createdAt), data: initial.clerking!.data as ClerkingData } : null };
  }, [patientId]);
}

const day = (t: string) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Small trend charts of a problem's measurements. Nothing when none was recorded. */
export const ProblemTrends: React.FC<{ problem: Pick<ClinicalProblem, 'id' | 'label'>; history?: ConditionHistory; compact?: boolean }> = ({ problem, history, compact }) => {
  const series = useMemo(() => (history ? problemTrends(problem, history.followUps, history.baseline) : []), [problem, history]);
  if (!series.length) return null;
  return (
    <div data-testid={`trends-${problem.id}`}>
      <p className="text-[11px] font-semibold text-gray-600">Measurements over time</p>
      <div className={`mt-1 grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'}`}>
        {series.map(s => {
          const lastP = s.points[s.points.length - 1];
          const words = trendLine(s);
          const data = s.points.map(p => ({ t: day(p.at), v: p.value }));
          return (
            <figure key={s.itemId} className="rounded-lg border border-gray-200 px-2 py-1.5 m-0">
              <figcaption className="text-[10px] text-gray-500">{s.label}</figcaption>
              <p className="text-sm font-semibold text-gray-900">{withUnit(lastP.value, s.unit)} <span className="text-[10px] font-normal text-gray-500">{day(lastP.at)}</span></p>
              {data.length > 1 && (
                <div className="h-10" role="img" aria-label={words || s.label}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 4, right: 4, bottom: 2, left: 4 }}>
                      <YAxis hide domain={['auto', 'auto']} />
                      <Tooltip formatter={(v: number) => [withUnit(v, s.unit), s.label]} labelFormatter={(l: string) => l} contentStyle={{ fontSize: 11, padding: '2px 6px' }} />
                      <Line type="monotone" dataKey="v" stroke="#475569" strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 4 }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              {words && !compact && <p className="text-[10px] text-gray-600 leading-tight">{words}</p>}
            </figure>
          );
        })}
      </div>
    </div>
  );
};

/** A problem's complications, newest first: red flags with the template's action. */
export const ComplicationHistory: React.FC<{ entries: ProblemProgressEntry[] }> = ({ entries }) => {
  const list = entries.filter(e => e.kind === 'complication' && e.complication).sort((a, b) => b.at.localeCompare(a.at));
  if (!list.length) return null;
  return (
    <div>
      <p className="text-[11px] font-semibold text-gray-600">Complications</p>
      <ul className="text-xs space-y-0.5">
        {list.map(e => (
          <li key={e.id} className={e.complication!.redFlag ? 'text-red-800' : 'text-gray-700'}>
            {e.complication!.redFlag ? '⚠ ' : '• '}{day(e.at)} · {e.complication!.name}
            <span className="text-gray-500"> ({e.complication!.anticipated ? 'anticipated' : 'not anticipated'}, {e.complication!.severity})</span>
            {e.complication!.action && e.complication!.redFlag && <span className="block pl-3 text-[11px]">Action: {e.complication!.action}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
};
