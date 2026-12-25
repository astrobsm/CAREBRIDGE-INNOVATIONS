/**
 * A module's protocol report (ProcedureModule.protocolReport) on the review's
 * plan step: the protocol's own sections in its own order, red flags first.
 * The same sections go into the clinician PDF.
 */
import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { ProtocolReport, ProtocolReportSection } from '../../procedureReview/types';

const TONE: Record<NonNullable<ProtocolReportSection['tone']>, string> = {
  danger: 'border-red-300 bg-red-50',
  warning: 'border-amber-300 bg-amber-50',
  info: 'border-sky-200 bg-sky-50',
  ok: 'border-emerald-200 bg-emerald-50',
};

const Section: React.FC<{ s: ProtocolReportSection; open: boolean }> = ({ s, open }) => {
  const [shown, setShown] = useState(open);
  const Icon = s.tone === 'danger' || s.tone === 'warning' ? AlertTriangle : s.tone === 'ok' ? CheckCircle2 : Info;
  return (
    <div className={`border rounded-lg ${s.tone ? TONE[s.tone] : 'border-gray-200 bg-white'}`}>
      <button type="button" onClick={() => setShown(v => !v)} className="w-full flex items-center justify-between gap-2 p-2.5 text-left" aria-expanded={shown}>
        <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
          <Icon className={`w-4 h-4 shrink-0 ${s.tone === 'danger' ? 'text-red-600' : s.tone === 'warning' ? 'text-amber-600' : s.tone === 'ok' ? 'text-emerald-600' : 'text-gray-400'}`} />
          {s.title}
        </span>
        {shown ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
      </button>
      {shown && (
        <div className="px-2.5 pb-2.5 space-y-2 text-sm text-gray-800">
          {s.body && <p>{s.body}</p>}
          {s.table && (
            <div className="overflow-x-auto -mx-1">
              <table className="min-w-full text-xs border-collapse">
                <thead>
                  <tr>{s.table.headers.map(h => <th key={h} className="text-left font-semibold text-gray-600 border-b px-1.5 py-1 align-bottom">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {s.table.rows.map((row, i) => (
                    <tr key={i} className="border-b last:border-0 align-top">
                      {row.map((c, j) => <td key={j} className="px-1.5 py-1 min-w-[5rem]">{c}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {s.bullets && s.bullets.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5">{s.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
          )}
        </div>
      )}
    </div>
  );
};

export const ProtocolReportView: React.FC<{ report: ProtocolReport; children?: React.ReactNode }> = ({ report, children }) => (
  <div className="bg-white rounded-xl border p-3 space-y-2" data-testid="protocol-report">
    <div>
      <p className="text-sm font-semibold text-gray-900">{report.title}</p>
      <p className="text-[11px] text-gray-500">{report.source}</p>
    </div>
    {report.sections.map((s, i) => (
      // Red flags, the summary and anything flagged open by default; the long tables on a tap.
      <Section key={`${i}-${s.title}`} s={s} open={i < 2 || s.tone === 'danger' || s.tone === 'warning'} />
    ))}
    {children}
  </div>
);

export default ProtocolReportView;
