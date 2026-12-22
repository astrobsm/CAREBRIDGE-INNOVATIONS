/**
 * The patient's written reports (ultrasound, Doppler, X-ray, CT, MRI, echo,
 * ECG) on the Results tab: newest first, each with its conclusion, the full
 * findings on tap, and the report pages it was uploaded with.
 */
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import type { Investigation } from '../../../types';
import { isReport, reportText } from '../imagingReport';

export function ScanReportsList({ patientId, investigations }: { patientId: string; investigations: Investigation[] }) {
  const reports = useMemo(() => investigations
    .filter(i => i.patientId === patientId && i.status !== 'cancelled' && isReport(i))
    .sort((a, b) => new Date(b.completedAt ?? b.updatedAt).getTime() - new Date(a.completedAt ?? a.updatedAt).getTime()), [investigations, patientId]);
  const ids = reports.map(r => r.id).join('|');
  const pages = useLiveQuery(async () => {
    if (!ids) return [];
    const want = new Set(ids.split('|'));
    return (await db.patientPhotos.where('patientId').equals(patientId).toArray()).filter(p => p.investigationId && want.has(p.investigationId));
  }, [patientId, ids]) ?? [];
  const [big, setBig] = useState<string | null>(null);

  if (!reports.length) return null;
  return (
    <section className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2" data-testid="scan-reports-list">
      <h3 className="text-sm font-semibold text-gray-900">Scan reports ({reports.length})</h3>
      <ul className="space-y-2">
        {reports.map(r => {
          const t = reportText(r);
          const own = pages.filter(p => p.investigationId === r.id).sort((a, b) => (a.caption ?? '').localeCompare(b.caption ?? '', undefined, { numeric: true }));
          const when = new Date(r.completedAt ?? r.updatedAt);
          return (
            <li key={r.id} className="rounded-lg bg-white border border-gray-200 p-3 text-sm" data-testid="scan-report">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium text-gray-900">{r.typeName || r.name}</p>
                <p className="text-xs text-gray-500">{Number.isNaN(when.getTime()) ? '' : when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}{t.reportedBy ? ` · ${t.reportedBy}` : ''}</p>
              </div>
              {t.impression && <p className="mt-1 text-gray-800"><span className="font-semibold">Impression:</span> {t.impression}</p>}
              {t.findings && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-sky-800">Findings</summary>
                  <p className="mt-1 whitespace-pre-wrap text-gray-700">{t.findings}</p>
                </details>
              )}
              {!t.impression && !t.findings && <p className="mt-1 text-xs text-gray-600">See the attached pages.</p>}
              {own.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {own.map((p, i) => (
                    <button key={p.id} type="button" onClick={() => setBig(p.dataUrl || p.thumbDataUrl)} aria-label={`Open page ${i + 1} of the ${r.typeName || r.name} report`}>
                      <img src={p.thumbDataUrl} alt="" className="h-16 w-12 object-cover rounded border border-gray-200" />
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {big && (
        <div className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-3" role="dialog" aria-label="Report page" onClick={() => setBig(null)}>
          <img src={big} alt="Report page" className="max-h-full max-w-full object-contain bg-white" />
          <button type="button" className="absolute top-3 right-3 rounded-lg bg-white px-3 py-1.5 text-sm font-medium" onClick={() => setBig(null)}>Close</button>
        </div>
      )}
    </section>
  );
}
