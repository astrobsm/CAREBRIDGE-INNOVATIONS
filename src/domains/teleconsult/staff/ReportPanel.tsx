/**
 * The Report tab (payments roles): appointments, payments, money, receipt
 * waits, calls and invitations for a period, optionally one clinician, with a
 * PDF. Read-only. Practice bookings are left out by the server, and no
 * patient names or phone numbers are shown.
 */

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, RefreshCw } from 'lucide-react';
import { fetchReport, listClinicians } from '../teleconsultService';
import { lagosDateTime } from '../timezone';
import {
  periodProblem, periodText, presetPeriod, reportSections, reportTables,
  type PeriodPreset, type ReportTable, type TeleReport,
} from '../report/report';
import type { TeleconsultClinician } from '../types';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5';
const input = 'w-full min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 text-base';

function Table({ t }: { t: ReportTable }) {
  const id = `tc-report-${t.id}`;
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-labelledby={`${id}-h`} data-testid={id}>
      <h3 id={`${id}-h`} className="text-base font-semibold">{t.title}</h3>
      {!t.rows.length ? <p className="text-sm text-gray-600">{t.empty}</p> : (
        <>
          {/* Phones: each row as a small card. */}
          <ul className="sm:hidden space-y-2" data-testid={`${id}-cards`}>
            {t.rows.map((r, i) => (
              <li key={i} className="rounded-lg bg-gray-50 p-2 text-sm">
                <p className="font-semibold break-words">{r[0]}</p>
                <dl className="grid grid-cols-2 gap-x-2">
                  {r.slice(1).map((c, j) => (
                    <div key={j} className="contents">
                      <dt className="text-gray-600">{t.head[j + 1]}</dt>
                      <dd className="text-right font-medium">{c}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          {/* Wider screens: a table. */}
          <table className="hidden sm:table w-full text-sm" data-testid={`${id}-table`}>
            <thead>
              <tr className="border-b border-gray-200 text-left text-gray-600">
                {t.head.map((h, i) => <th key={h} scope="col" className={`py-1.5 pr-2 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((r, i) => (
                <tr key={i} className="border-b border-gray-100">
                  {r.map((c, j) => j === 0
                    ? <th key={j} scope="row" className="py-1.5 pr-2 text-left font-normal">{c}</th>
                    : <td key={j} className="py-1.5 pr-2 text-right tabular-nums">{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export default function ReportPanel({ hospitalId, practiceName }: { hospitalId: string; practiceName: string }) {
  const [preset, setPreset] = useState<PeriodPreset>('this_month');
  const initial = presetPeriod('this_month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [clinicianId, setClinicianId] = useState('');
  const [clinicians, setClinicians] = useState<TeleconsultClinician[]>([]);
  const [report, setReport] = useState<TeleReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    let live = true;
    listClinicians(hospitalId).then(c => { if (live) setClinicians(c); }, () => { /* the filter just stays "All" */ });
    return () => { live = false; };
  }, [hospitalId]);

  const choose = (p: PeriodPreset) => {
    setPreset(p);
    if (p !== 'custom') { const r = presetPeriod(p); setFrom(r.from); setTo(r.to); }
  };

  const problem = periodProblem(from, to);
  const load = useCallback(async () => {
    if (periodProblem(from, to)) return;
    setBusy(true); setError(null);
    try {
      setReport(await fetchReport({ hospitalId, from, to, clinicianId: clinicianId || null }));
    } catch (e) {
      setReport(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [hospitalId, from, to, clinicianId]);
  useEffect(() => { void load(); }, [load]);

  const clinicianName = clinicians.find(c => c.user_id === report?.clinician_id)?.display_name ?? null;
  const pdf = async () => {
    if (!report) return;
    setPdfBusy(true);
    try {
      const { downloadReportPdf } = await import('../report/reportPdf');
      await downloadReportPdf(report, { practiceName, clinicianName });
    } catch (e) {
      toast.error(`The PDF could not be made: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="tc-report">
      <section className="rounded-xl border border-gray-200 p-3 space-y-3" aria-labelledby="tc-report-h">
        <h2 id="tc-report-h" className="text-base font-semibold">Report</h2>
        <fieldset>
          <legend className="text-sm font-medium mb-1">Period</legend>
          <div className="flex flex-wrap gap-2">
            {([['this_month', 'This month'], ['last_month', 'Last month'], ['custom', 'Choose dates']] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={preset === k} data-testid={`tc-report-${k}`} onClick={() => choose(k)}
                className={`${btn} ${preset === k ? 'border-teal-700 text-teal-800 font-semibold' : ''}`}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        {preset === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block text-sm font-medium">From
              <input type="date" className={input} value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} data-testid="tc-report-from" />
            </label>
            <label className="block text-sm font-medium">To (included)
              <input type="date" className={input} value={to} min={from || undefined} onChange={e => setTo(e.target.value)} data-testid="tc-report-to" />
            </label>
          </div>
        )}
        <label className="block text-sm font-medium">Clinician
          <select className={input} value={clinicianId} onChange={e => setClinicianId(e.target.value)} data-testid="tc-report-clinician">
            <option value="">All clinicians</option>
            {clinicians.map(c => <option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}
          </select>
        </label>
        {problem && <p className="text-sm text-red-700" role="alert" data-testid="tc-report-problem">{problem}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => void load()} disabled={busy || !!problem} data-testid="tc-report-refresh">
            <RefreshCw className="w-4 h-4" aria-hidden="true" /> {busy ? 'Loading…' : 'Refresh'}
          </button>
          <button type="button" className={btnPrimary} onClick={() => void pdf()} disabled={!report || busy || pdfBusy} data-testid="tc-report-pdf">
            <Download className="w-4 h-4" aria-hidden="true" /> {pdfBusy ? 'Making the PDF…' : 'Download PDF'}
          </button>
        </div>
        <p className="text-xs text-gray-600">Nigeria time. Practice bookings are left out. Money is counted on the day a receipt was accepted or a refund was paid back.</p>
      </section>

      {error && <p className="text-sm text-red-700" role="alert" data-testid="tc-report-error">{error}</p>}
      {busy && !report && <p className="text-sm text-gray-600" role="status">Loading the report…</p>}

      {report && <ReportView report={report} clinicianName={clinicianName} />}
    </div>
  );
}

/** The report itself: the same sections and tables as the PDF. */
export function ReportView({ report, clinicianName }: { report: TeleReport; clinicianName: string | null }) {
  return (
    <div className="space-y-3" aria-live="polite" data-testid="tc-report-body">
      <p className="text-sm text-gray-700" data-testid="tc-report-period">
        <strong>{periodText(report.from, report.to)}</strong>
        {' · '}{clinicianName ?? 'All clinicians'}{' · '}made {lagosDateTime(report.generated_at)}
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {reportSections(report).map(s => (
          <section key={s.id} className="rounded-xl border border-gray-200 p-3" aria-labelledby={`tc-report-${s.id}-h`} data-testid={`tc-report-${s.id}`}>
            <h3 id={`tc-report-${s.id}-h`} className="text-base font-semibold mb-1">{s.title}</h3>
            <dl className="text-sm">
              {s.rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 border-b border-gray-100 py-1.5 last:border-0">
                  <dt className={label.startsWith('  ') ? 'pl-4 text-gray-700' : 'text-gray-700'}>{label.trim()}</dt>
                  <dd className="font-semibold tabular-nums text-right">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {reportTables(report).map(t => <Table key={t.id} t={t} />)}
    </div>
  );
}
