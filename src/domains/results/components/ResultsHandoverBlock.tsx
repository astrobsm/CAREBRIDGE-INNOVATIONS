/**
 * The results handover block on screen (discharge summary, ward round):
 * abnormal/held results with their key correction, open trend warnings and
 * repeat tests still waiting. Read live from the device. Wording DRAFT
 * until the owner confirms it.
 */
import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FlaskConical } from 'lucide-react';
import { RESULTS_HANDOVER_DAYS, RESULTS_HANDOVER_TITLE, type ResultsHandover } from '../resultsHandover';
import { loadResultsHandover } from '../resultsHandoverStore';

/** Live handover for one patient; `atMs` fixes the time (a past discharge). undefined while loading. */
export function useResultsHandover(patientId: string | undefined, atMs?: number): ResultsHandover | null | undefined {
  return useLiveQuery(
    () => (patientId ? loadResultsHandover(patientId, atMs != null ? new Date(atMs) : new Date()) : Promise.resolve(null)),
    [patientId, atMs],
  );
}

export const HandoverDraftBadge: React.FC = () => (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="results-handover-draft">Draft wording</span>
);

export const ResultsHandoverView: React.FC<{ handover: ResultsHandover; className?: string; title?: string }> = ({ handover: h, className = '', title = RESULTS_HANDOVER_TITLE }) => (
  <div className={`rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-sm ${className}`} data-testid="results-handover">
    <p className="font-semibold text-gray-900 flex items-center gap-1.5"><FlaskConical size={15} className="text-sky-700" />{title}{h.draft && <HandoverDraftBadge />}</p>
    {h.noRecentResults && <p className="mt-1 text-amber-800">No results in the last {RESULTS_HANDOVER_DAYS} days.</p>}
    {h.results.length > 0 && (
      <ul className="mt-1 list-disc pl-5 space-y-0.5">
        {h.results.map((l, i) => <li key={i} className={l.includes('CRITICAL') ? 'text-red-800' : 'text-gray-800'}>{l}</li>)}
      </ul>
    )}
    {h.normal.length > 0 && <p className="mt-1 text-gray-700">Within range: {h.normal.join(', ')}.</p>}
    {h.older.length > 0 && <p className="mt-1 text-gray-500">Older than {RESULTS_HANDOVER_DAYS} days, not used: {h.older.join(', ')}.</p>}
    {h.warnings.length > 0 && (
      <ul className="mt-1 space-y-0.5">
        {h.warnings.map((w, i) => <li key={i} className={w.startsWith('CRITICAL') ? 'text-red-800' : 'text-amber-900'}>Warning: {w}</li>)}
      </ul>
    )}
    {h.repeats.length > 0 && (
      <ul className="mt-1 space-y-0.5">
        {h.repeats.map((r, i) => <li key={i} className={r.includes('OVERDUE') ? 'text-red-800' : 'text-gray-800'}>Repeat test: {r}</li>)}
      </ul>
    )}
  </div>
);

/** Loads and shows the block for one patient (nothing while loading). */
const ResultsHandoverBlock: React.FC<{ patientId: string; atMs?: number; className?: string; title?: string }> = ({ patientId, atMs, className, title }) => {
  const h = useResultsHandover(patientId, atMs);
  if (!h) return null;
  return <ResultsHandoverView handover={h} className={className} title={title} />;
};

export default ResultsHandoverBlock;
