/**
 * "Latest results and corrections" at the top of a condition review: the
 * latest reviewed result panels (last 7 days; HbA1c 90), their abnormal and
 * held values, and the key correction lines (latestResults.ts). Suggestions
 * only; the full review and its plan are on the Results page.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';
import { format } from 'date-fns';
import { LATEST_RESULTS_DAYS, LATEST_RESULTS_TITLE, LATEST_RESULTS_WORDING_CONFIRMED, type LatestResults } from '../../procedureReview/latestResults';

const LatestResultsPanel: React.FC<{ results: LatestResults | undefined; patientId: string }> = ({ results, patientId }) => {
  if (!results) return null;
  const none = !results.panels.length && !results.older.length;
  return (
    <section className="bg-white border rounded-xl p-3 space-y-2 text-sm" data-testid="latest-results">
      <h4 className="flex flex-wrap items-center gap-1.5 font-semibold text-gray-900">
        <FlaskConical className="w-4 h-4 text-indigo-700" />
        {LATEST_RESULTS_TITLE}
        {!LATEST_RESULTS_WORDING_CONFIRMED && (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">Draft wording</span>
        )}
      </h4>
      {none && <p className="text-xs text-gray-600">No results on the record. Use Request beside a result box to ask for a test.</p>}
      {!none && !results.panels.length && <p className="text-xs text-gray-600">No results in the last {LATEST_RESULTS_DAYS} days.</p>}
      {results.panels.map(p => (
        <div key={`${p.panel}-${p.at}`} className={`rounded-lg border p-2 ${p.critical ? 'border-red-300 bg-red-50' : 'border-gray-200'}`}>
          <p className="text-xs font-semibold text-gray-800">
            {p.label} · {format(new Date(p.at), 'd MMM')}
            {p.draft && <span className="ml-1.5 font-normal text-amber-800">(draft rules)</span>}
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-gray-700 list-disc pl-4">
            {p.lines.map((l, k) => <li key={k} className={/^CRITICAL/.test(l) ? 'text-red-800 font-medium' : ''}>{l}</li>)}
          </ul>
        </div>
      ))}
      {results.older.length > 0 && (
        <ul className="text-xs text-gray-500 list-disc pl-4">{results.older.map((l, k) => <li key={k}>{l}</li>)}</ul>
      )}
      <p className="text-[11px] text-gray-500">
        Suggestions from the results review; check before acting. Full review:{' '}
        <Link to={`/patients/${encodeURIComponent(patientId)}?tab=results`} className="text-indigo-700 underline">Results</Link>.
      </p>
    </section>
  );
};

export default LatestResultsPanel;
