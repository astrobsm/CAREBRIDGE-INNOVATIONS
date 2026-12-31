/**
 * Monthly outcome audit (owner, 30 Dec 2026): activity, wound outcomes and
 * complications for a month or a range, from the records on this device,
 * with PDF and Excel export. Hospital numbers only. Admins only (App.tsx).
 * DRAFT definitions until the owner confirms them (OUTCOME_AUDIT_CONFIRMED).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import {
  buildOutcomeAudit, monthOf, NOT_RECORDED, OUTCOME_AUDIT_CONFIRMED, rangeLabel,
  type AuditInput, type AuditRange, type ComplicationMeasure,
} from '../outcomeAudit';
import { auditFileName, auditTables, buildAuditPdf, buildAuditXlsx } from '../outcomeAuditExport';
import { loadAuditInput } from '../outcomeAuditData';
import { downloadBlob } from '../../wounds/public-tool/deviceStorage';

const PRACTICE = 'AstroHEALTH';

const shift = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number);
  return monthOf(new Date(y, mo - 1 + by, 1).getTime());
};

export const AuditDraftBadge = () => (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="outcome-audit-draft">Draft definitions</span>
);

function Table({ head, rows }: { head: string[]; rows: (string | number | null)[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 text-left text-xs font-semibold text-gray-700">
          <tr>{head.map((h, i) => <th key={i} className="px-2 py-1.5 whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-gray-100">
              {r.map((c, j) => <td key={j} className={`px-2 py-1.5 align-top ${c === NOT_RECORDED ? 'italic text-gray-500' : ''}`}>{c ?? ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MeasureCard({ m }: { m: ComplicationMeasure }) {
  return (
    <li className="rounded-xl border border-gray-200 p-3" data-testid={`audit-measure-${m.id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-gray-900">{m.label}</p>
        {m.status === 'recorded'
          ? <p className="text-sm"><span className="text-lg font-semibold">{m.count}</span> of {m.denominator} {m.denominatorLabel}{m.pct != null ? ` (${m.pct}%)` : ''}</p>
          : <p className="text-sm italic text-gray-600">{NOT_RECORDED}</p>}
      </div>
      {m.status === 'not_recorded' && m.notRecordedReason && <p className="mt-1 text-xs text-gray-600">{m.notRecordedReason.replace(`${NOT_RECORDED}: `, '')}</p>}
      <p className="mt-1 text-xs text-gray-500">{m.definition}</p>
      {m.note && <p className="mt-1 text-xs text-gray-600">{m.note}</p>}
      {m.cases.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-gray-800">
          {m.cases.map((c, i) => <li key={i}><span className="font-mono">{c.hospitalNumber}</span> · {c.date} · {c.detail}</li>)}
        </ul>
      )}
    </li>
  );
}

const OutcomeAuditPage: React.FC = () => {
  const { user } = useAuth();
  const thisMonth = monthOf(Date.now());
  const [range, setRange] = useState<AuditRange>({ from: shift(thisMonth, -1), to: shift(thisMonth, -1) });
  const [input, setInput] = useState<AuditInput | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'pdf' | 'xlsx'>('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { getModule } = await import('../../clinical/procedureReview/registry');
        const data = await loadAuditInput(id => getModule(id)?.name);
        if (live) setInput(data);
      } catch {
        if (live) setError('The records on this device could not be read.');
      }
    })();
    return () => { live = false; };
  }, []);

  const report = useMemo(() => (input ? buildOutcomeAudit(input, range) : null), [input, range]);
  const tables = useMemo(() => (report ? auditTables(report) : []), [report]);
  const tableOf = (sheet: string) => tables.find(t => t.sheet === sheet);
  const by = [user?.firstName, user?.lastName].filter(Boolean).join(' ');

  const exportAs = async (kind: 'pdf' | 'xlsx') => {
    if (!report) return;
    setBusy(kind);
    try {
      const blob = kind === 'pdf' ? await buildAuditPdf(report, PRACTICE, by) : buildAuditXlsx(report, PRACTICE);
      downloadBlob(blob, auditFileName(report, kind));
    } catch {
      setError(`The ${kind === 'pdf' ? 'PDF' : 'Excel file'} could not be made.`);
    } finally {
      setBusy('');
    }
  };

  const quick: { label: string; r: AuditRange }[] = [
    { label: 'Last month', r: { from: shift(thisMonth, -1), to: shift(thisMonth, -1) } },
    { label: 'This month', r: { from: thisMonth, to: thisMonth } },
    { label: 'Last 3 months', r: { from: shift(thisMonth, -3), to: shift(thisMonth, -1) } },
    { label: 'This year', r: { from: `${thisMonth.slice(0, 4)}-01`, to: thisMonth } },
  ];

  const section = (title: string, sheet: string) => {
    const t = tableOf(sheet);
    return t ? (
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        <Table head={t.head} rows={t.rows} />
      </section>
    ) : null;
  };

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-5">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-gray-900">Outcome audit{!OUTCOME_AUDIT_CONFIRMED && <AuditDraftBadge />}</h1>
        <p className="text-sm text-gray-600">
          Activity, wound outcomes and complications for a month or a range of months, from the records on this device.
          Hospital numbers only. Sync first so other devices&apos; records are included.
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">From
          <input type="month" className="ml-1 rounded border border-gray-300 px-2 py-1" value={range.from}
            max={thisMonth} onChange={e => e.target.value && setRange(r => ({ from: e.target.value, to: e.target.value > r.to ? e.target.value : r.to }))} />
        </label>
        <label className="text-sm">To
          <input type="month" className="ml-1 rounded border border-gray-300 px-2 py-1" value={range.to}
            max={thisMonth} onChange={e => e.target.value && setRange(r => ({ to: e.target.value, from: e.target.value < r.from ? e.target.value : r.from }))} />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick ranges">
          {quick.map(q => (
            <button key={q.label} type="button" onClick={() => setRange(q.r)}
              className={`rounded-full border px-3 py-1 text-sm ${q.r.from === range.from && q.r.to === range.to ? 'border-sky-600 bg-sky-50 text-sky-900 font-semibold' : 'border-gray-300 text-gray-700'}`}>
              {q.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" disabled={!report || !!busy} onClick={() => exportAs('pdf')}
            className="rounded-lg bg-gray-800 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">{busy === 'pdf' ? 'Making PDF…' : 'Export PDF'}</button>
          <button type="button" disabled={!report || !!busy} onClick={() => exportAs('xlsx')}
            className="rounded-lg border border-gray-400 px-3 py-1.5 text-sm font-semibold text-gray-800 disabled:opacity-50">{busy === 'xlsx' ? 'Making Excel…' : 'Export Excel'}</button>
        </div>
      </div>

      {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">{error}</p>}
      {!report && !error && <p className="text-sm text-gray-500">Reading the records…</p>}

      {report && (
        <>
          <p className="text-sm font-semibold text-gray-800">{rangeLabel(report.range)}</p>
          {section('Activity by month', 'Activity')}
          <div className="grid gap-4 lg:grid-cols-2">
            {section('Reviews signed', 'Reviews')}
            {section('Operations done', 'Operations')}
          </div>
          {section('Admissions by admitting diagnosis', 'Admissions')}

          <section className="space-y-2">
            {section('Wound outcomes by condition', 'Wound outcomes')}
            <p className="text-xs text-gray-500">
              From the wound monitor, read through the healing tracker: area from the tracing, else length × width.
              In care = measured in the period (or healed in it). Healed = healed in the period. The 4-week reading is the
              measurement nearest day 28 (from day 21) after the first one, counted in the period it fell in.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-gray-900">Complications</h2>
            <ul className="grid gap-3 md:grid-cols-2">
              {report.complications.map(m => <MeasureCard key={m.id} m={m} />)}
            </ul>
          </section>

          <ul className="list-disc pl-5 text-xs text-gray-600">
            {report.notes.map((n, i) => <li key={i}>{n}</li>)}
          </ul>
        </>
      )}
    </div>
  );
};

export default OutcomeAuditPage;
