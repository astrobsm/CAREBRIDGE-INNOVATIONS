/**
 * The key result trends (keyTrends.ts) as charts: Hb, sodium, potassium,
 * creatinine, eGFR, glucose, albumin, CRP and INR, with transfusions marked.
 * Full size on the Results page; a small strip on the patient page (only the
 * tests measured more than once), tapping it opens the Results tab.
 */
import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Investigation } from '../../../types';
import type { Sex } from '../labPanels';
import { keyTrends } from '../keyTrends';
import { loadTransfusionSources } from '../transfusionSources';
import { TrendChart } from './TrendChart';

interface Props {
  patientId: string;
  investigations: Investigation[] | undefined;
  sex: Sex;
  /** The patient page strip: small charts, tests with 2 or more results only. */
  compact?: boolean;
  onOpen?: () => void;
  className?: string;
}

export const KeyTrendCharts: React.FC<Props> = ({ patientId, investigations, sex, compact, onOpen, className }) => {
  const transfusions = useLiveQuery(() => loadTransfusionSources(patientId).catch(() => ({})), [patientId]);
  const trends = useMemo(
    () => keyTrends(investigations ?? [], { sex, transfusions: transfusions ?? {}, minPoints: compact ? 2 : 1 }),
    [investigations, sex, transfusions, compact],
  );
  if (!trends.length) return null;

  if (compact) {
    const body = (
      <div className="flex gap-2 overflow-x-auto pb-1" data-testid="key-trends-strip">
        {trends.map(t => (
          <div key={t.series.key} className="min-w-[150px] w-[150px] shrink-0">
            <TrendChart series={t.series} markers={t.markers} height={64} compact />
          </div>
        ))}
      </div>
    );
    return (
      <section className={className} aria-label="Key result trends">
        <p className="text-xs font-semibold text-gray-700 mb-1">Key result trends</p>
        {onOpen
          ? <button type="button" onClick={onOpen} className="block w-full text-left" aria-label="Open the results">{body}</button>
          : body}
      </section>
    );
  }

  return (
    <section className={`rounded-xl border border-gray-200 p-3 space-y-2 ${className ?? ''}`} aria-label="Key result trends" data-testid="key-trends">
      <h4 className="text-sm font-semibold text-gray-900">
        Key result trends <span className="font-normal text-xs text-gray-500">· shaded: normal range · dotted line: a transfusion</span>
      </h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
        {trends.map(t => <TrendChart key={t.series.key} series={t.series} markers={t.markers} height={160} />)}
      </div>
    </section>
  );
};

export default KeyTrendCharts;
