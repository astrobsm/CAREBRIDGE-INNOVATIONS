/**
 * The Medical Scribe case analysis on screen: severity-coloured sections that
 * stack on a phone, tables that scroll sideways, and the clinician's edits
 * (headline, recommendation lines, comment) made in place before export.
 */
import { useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Minus, Plus, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { SEVERITY_LABEL } from '../../../../clinician-assistant/services/engine/types';
import { REC_GROUPS, type CaseAnalysis, type Recommendations, type Severity, type VitalRow } from '../../../scribe/report/types';
import { fmtVal } from '../../../scribe/report/vitalsTrend';

export const SEV_STYLE: Record<Severity, { chip: string; box: string; text: string }> = {
  normal: { chip: 'bg-emerald-100 text-emerald-800', box: 'border-emerald-200 bg-emerald-50', text: 'text-emerald-800' },
  minor: { chip: 'bg-sky-100 text-sky-800', box: 'border-sky-200 bg-sky-50', text: 'text-sky-800' },
  moderate: { chip: 'bg-amber-100 text-amber-800', box: 'border-amber-200 bg-amber-50', text: 'text-amber-800' },
  significant: { chip: 'bg-orange-100 text-orange-800', box: 'border-orange-300 bg-orange-50', text: 'text-orange-800' },
  critical: { chip: 'bg-red-100 text-red-800', box: 'border-red-300 bg-red-50', text: 'text-red-800' },
  'life-threatening': { chip: 'bg-rose-600 text-white', box: 'border-rose-400 bg-rose-50', text: 'text-rose-800' },
};

export function SeverityChip({ s }: { s: Severity }) {
  return <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${SEV_STYLE[s].chip}`}>{SEVERITY_LABEL[s]}</span>;
}

/** A small trend line with the normal band, for a table cell. */
export function Sparkline({ points, low, high, width = 96, height = 28, tone = '#4f46e5' }: { points: { t: number; v: number }[]; low?: number; high?: number; width?: number; height?: number; tone?: string }) {
  if (points.length < 2) return <span className="text-[11px] text-gray-400">—</span>;
  const vals = points.map(p => p.v);
  let lo = Math.min(...vals, low ?? Infinity), hi = Math.max(...vals, high ?? -Infinity);
  const pad = (hi - lo) * 0.1 || 1; lo -= pad; hi += pad;
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const X = (t: number) => 2 + ((t - t0) / Math.max(1, t1 - t0)) * (width - 4);
  const Y = (v: number) => height - 2 - ((v - lo) / (hi - lo)) * (height - 4);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Trend: ${vals.join(', ')}`}>
      {low != null && high != null && <rect x={0} width={width} y={Y(high)} height={Math.max(1, Y(low) - Y(high))} fill="#d1fae5" />}
      <path d={path} fill="none" stroke={tone} strokeWidth={1.6} strokeLinejoin="round" />
      <circle cx={X(points[points.length - 1].t)} cy={Y(vals[vals.length - 1])} r={2.2} fill={tone} />
    </svg>
  );
}

const Arrow = ({ d }: { d: VitalRow['direction'] | string }) =>
  d === 'rising' || d === 'up' ? <ArrowUp className="w-4 h-4 inline" aria-label="rising" />
    : d === 'falling' || d === 'down' ? <ArrowDown className="w-4 h-4 inline" aria-label="falling" />
      : d === 'stable' || d === 'unchanged' ? <ArrowRight className="w-4 h-4 inline" aria-label="stable" />
        : <Minus className="w-4 h-4 inline text-gray-300" aria-label="not enough readings" />;

const flagClass = (f: string) => (f.startsWith('critical') ? 'text-red-700 font-bold' : f !== 'normal' ? 'text-orange-700 font-semibold' : 'text-gray-600');
const fmt = (iso: string) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? '' : format(t, 'd MMM HH:mm'); };

function Section({ title, children, tone }: { title: string; children: ReactNode; tone?: Severity }) {
  return (
    <section className={`rounded-xl border bg-white shadow-sm ${tone ? SEV_STYLE[tone].box : ''}`}>
      <h3 className="px-4 pt-3 pb-1 text-sm font-semibold text-gray-900">{title}</h3>
      <div className="px-4 pb-4 text-sm text-gray-800">{children}</div>
    </section>
  );
}

const Evidence = ({ items }: { items: string[] }) => (items.length ? <p className="text-[11px] text-gray-500 mt-0.5">Evidence: {items.slice(0, 6).join('; ')}</p> : null);

export interface CaseEdits { headline: string; recommendations: Recommendations; comment: string }

export function CaseAnalysisView({ analysis: a, edits, onEdits, ageYears }: { analysis: CaseAnalysis; edits: CaseEdits; onEdits: (e: CaseEdits) => void; ageYears: number | null }) {
  const [newLine, setNewLine] = useState<Record<string, string>>({});
  const setRec = (k: keyof Recommendations, xs: string[]) => onEdits({ ...edits, recommendations: { ...edits.recommendations, [k]: xs } });
  void ageYears;

  return (
    <div className="space-y-4">
      {/* Headline */}
      <section className={`rounded-xl border-2 p-4 ${SEV_STYLE[a.overallSeverity].box}`}>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <SeverityChip s={a.overallSeverity} />
          <span className={`text-xs font-medium ${a.engine === 'claude' ? 'text-purple-800' : 'text-gray-600'}`}>
            {a.engine === 'claude' ? 'Assisted draft — review before use' : 'Generated by App rules (offline)'} · {fmt(a.generatedAt)}
          </span>
        </div>
        <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor="scribe-headline">Clinical bottom line (editable)</label>
        <textarea id="scribe-headline" value={edits.headline} onChange={e => onEdits({ ...edits, headline: e.target.value })} rows={2}
          className="w-full rounded-lg border border-gray-300 bg-white p-2 text-base font-semibold text-gray-900" />
        <p className="text-xs text-gray-600 mt-1">{a.snapshot.setting} · {a.snapshot.ageText} · {a.snapshot.sex} · Allergies: {a.snapshot.allergies}</p>
      </section>

      {/* Critical alerts */}
      {a.criticalAlerts.length > 0 && (
        <section className="rounded-xl border-2 border-red-400 bg-red-50 p-4" role="alert">
          <h3 className="flex items-center gap-2 text-red-800 font-semibold mb-2"><AlertTriangle className="w-5 h-5" /> Critical alerts — act now ({a.criticalAlerts.length})</h3>
          <ul className="space-y-2">
            {a.criticalAlerts.map((al, i) => (
              <li key={i} className="rounded-lg bg-white/70 border border-red-200 p-2.5">
                <p className="font-semibold text-red-900 text-sm">{al.title} <SeverityChip s={al.severity} />{al.origin === 'from App rules' && <span className="ml-1 text-[11px] text-gray-600">(from App rules)</span>}</p>
                {al.detail && al.detail !== al.title && <p className="text-sm text-red-900/90 mt-0.5">{al.detail}</p>}
                <Evidence items={al.evidence} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {a.uncertainty && a.uncertainty.length > 0 && (
        <Section title="Assisted analysis: uncertainty and disagreement with the App rules">
          <ul className="list-disc pl-5 space-y-1">{a.uncertainty.map((u, i) => <li key={i}>{u}</li>)}</ul>
        </Section>
      )}

      {/* Problems */}
      {a.problems.length > 0 && (
        <Section title={`Problems (${a.problems.length})`}>
          <ul className="space-y-1.5">
            {a.problems.map((p, i) => (
              <li key={i}>
                <span className="font-medium">{p.title}</span> <span className="text-gray-600">— {p.status}</span>
                {p.trajectory !== 'unknown' && <span className={`ml-1 text-xs font-semibold ${p.trajectory === 'worsening' ? 'text-red-700' : p.trajectory === 'improving' ? 'text-emerald-700' : 'text-gray-600'}`}>{p.trajectory}</span>}
                <Evidence items={p.evidence} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Symptoms and signs */}
      <Section title="Symptoms and signs">
        {a.symptomsAndSigns.complaints.length > 0 && <p><span className="font-medium">Complaints:</span> {a.symptomsAndSigns.complaints.join('; ')}</p>}
        {a.symptomsAndSigns.redFlags.length > 0 && <p className="text-red-800 mt-1"><span className="font-medium">Red flags:</span> {a.symptomsAndSigns.redFlags.join('; ')}</p>}
        {a.symptomsAndSigns.present.length > 0 && <p className="mt-1"><span className="font-medium">Present:</span> {a.symptomsAndSigns.present.join('; ')}</p>}
        {a.symptomsAndSigns.absent.length > 0 && <p className="mt-1 text-gray-600"><span className="font-medium">Documented negatives:</span> {a.symptomsAndSigns.absent.join('; ')}</p>}
        {a.symptomsAndSigns.statements.length > 0 && (
          <ul className="list-disc pl-5 mt-2 space-y-1">{a.symptomsAndSigns.statements.map((s, i) => <li key={i}>{s.text}<Evidence items={s.evidence} /></li>)}</ul>
        )}
        {!a.symptomsAndSigns.complaints.length && !a.symptomsAndSigns.present.length && !a.symptomsAndSigns.statements.length && <p className="text-gray-500">Nothing documented.</p>}
      </Section>

      {/* Vital signs */}
      <Section title="Vital signs and trends">
        {a.vitals.rows.length ? (
          <div className="overflow-x-auto -mx-1">
            <table className="min-w-[640px] w-full text-sm">
              <thead><tr className="text-left text-xs text-gray-500 border-b">
                <th className="py-1.5 px-1">Parameter</th><th className="px-1">Latest</th><th className="px-1">When</th><th className="px-1">Normal</th><th className="px-1">Seen</th><th className="px-1">Trend</th><th className="px-1">Chart</th>
              </tr></thead>
              <tbody>
                {a.vitals.rows.map(r => (
                  <tr key={r.key} className="border-b last:border-0">
                    <td className="py-1.5 px-1 font-medium">{r.label}</td>
                    <td className={`px-1 ${flagClass(r.flag)}`}>{fmtVal(r.key, r.latest)}</td>
                    <td className="px-1 text-xs text-gray-600">{fmt(r.latestAt)}</td>
                    <td className="px-1 text-xs text-gray-600">{r.range}</td>
                    <td className="px-1 text-xs text-gray-600">{r.count > 1 ? `${r.min}–${r.max} (${r.count})` : '1 reading'}</td>
                    <td className="px-1 text-xs whitespace-nowrap"><Arrow d={r.direction} /> {r.direction === 'insufficient' ? '' : r.direction}{r.change72h && r.change72h.pct != null ? ` ${r.change72h.pct > 0 ? '+' : ''}${r.change72h.pct}%` : ''}</td>
                    <td className="px-1"><Sparkline points={r.points.slice(-30)} tone={r.flag.startsWith('critical') ? '#dc2626' : r.flag !== 'normal' ? '#ea580c' : '#4f46e5'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-gray-500">No vital signs on record.</p>}
        {a.vitals.scores.length > 0 && (
          <ul className="mt-3 space-y-1">{a.vitals.scores.map((s, i) => <li key={i} className={`rounded-lg border px-2.5 py-1.5 ${SEV_STYLE[s.severity ?? 'normal'].box}`}>{s.text}</li>)}</ul>
        )}
        {a.vitals.statements.length > 0 && (
          <ul className="mt-3 space-y-1.5">{a.vitals.statements.map((s, i) => (
            <li key={i} className="flex gap-2"><span className={`mt-1.5 h-2 w-2 rounded-full flex-shrink-0 ${s.severity && s.severity !== 'normal' ? 'bg-orange-500' : 'bg-gray-300'}`} /><div>{s.text}<Evidence items={s.evidence} /></div></li>
          ))}</ul>
        )}
      </Section>

      {/* Labs */}
      <Section title="Laboratory results (abnormal first)">
        {a.labs.rows.length ? (
          <div className="overflow-x-auto -mx-1">
            <table className="min-w-[640px] w-full text-sm">
              <thead><tr className="text-left text-xs text-gray-500 border-b">
                <th className="py-1.5 px-1">Test</th><th className="px-1">Result</th><th className="px-1">Reference</th><th className="px-1">Flag</th><th className="px-1">Trend</th><th className="px-1">Date</th><th className="px-1">Chart</th>
              </tr></thead>
              <tbody>
                {a.labs.rows.map(r => (
                  <tr key={r.key} className="border-b last:border-0">
                    <td className="py-1.5 px-1 font-medium">{r.label}</td>
                    <td className={`px-1 ${flagClass(r.flag)}`}>{r.latest} {r.unit}</td>
                    <td className="px-1 text-xs text-gray-600">{r.range}</td>
                    <td className={`px-1 text-xs ${flagClass(r.flag)}`}>{r.flag.replace('_', ' ')}</td>
                    <td className="px-1 text-xs whitespace-nowrap"><Arrow d={r.trend} /> {r.trend}</td>
                    <td className="px-1 text-xs text-gray-600">{fmt(r.at)}</td>
                    <td className="px-1"><Sparkline points={r.points.slice(-20)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-gray-500">No laboratory results on record.</p>}
        {a.labs.statements.length > 0 && (
          <ul className="mt-3 space-y-1.5">{a.labs.statements.map((s, i) => (
            <li key={i} className={`rounded-lg border px-2.5 py-1.5 ${SEV_STYLE[s.severity ?? 'normal'].box}`}>{s.text}<Evidence items={s.evidence} /></li>
          ))}</ul>
        )}
      </Section>

      {/* Correlations */}
      {a.correlations.length > 0 && (
        <Section title="Analysis — signs, vital signs and results together">
          <ul className="space-y-3">
            {a.correlations.map(c => (
              <li key={c.id} className={`rounded-lg border p-3 ${SEV_STYLE[c.severity].box}`}>
                <p className={`font-semibold ${SEV_STYLE[c.severity].text}`}>{c.title} <SeverityChip s={c.severity} /></p>
                <p className="mt-1">{c.narrative}</p>
                <Evidence items={c.evidence} />
                {c.basis && <p className="text-[11px] text-gray-500 italic mt-0.5">Basis: {c.basis}</p>}
                {c.actions.length > 0 && <ul className="list-disc pl-5 mt-1.5 space-y-0.5">{c.actions.map((x, i) => <li key={i}>{x}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Differentials */}
      {a.differentials.length > 0 && (
        <Section title="Differential diagnosis">
          <ul className="space-y-2">
            {a.differentials.map((d, i) => (
              <li key={i} className="rounded-lg border border-gray-200 p-2.5">
                <p className="font-medium">{d.diagnosis} <span className="text-xs text-gray-600">— {d.likelihood}</span>{d.dangerous && <span className="ml-1 text-xs font-semibold text-red-700">cannot-miss</span>}</p>
                {d.for.length > 0 && <p className="text-xs text-emerald-800 mt-0.5">For: {d.for.join('; ')}</p>}
                {d.against.length > 0 && <p className="text-xs text-red-800">Against: {d.against.join('; ')}</p>}
                {d.undocumented.length > 0 && <p className="text-xs text-gray-600">Not yet documented: {d.undocumented.join('; ')}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Recommendations (editable) */}
      <Section title="Recommendations — suggestions for the treating clinician (editable)">
        <div className="space-y-3">
          {REC_GROUPS.map(g => {
            const xs = edits.recommendations[g.key];
            return (
              <div key={g.key}>
                <p className={`text-xs font-semibold uppercase tracking-wide ${g.key === 'immediate' ? 'text-red-700' : 'text-gray-600'}`}>{g.label}</p>
                <ul className="mt-1 space-y-1">
                  {xs.map((x, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <textarea value={x} rows={Math.min(4, Math.ceil(x.length / 90) || 1)} onChange={e => setRec(g.key, xs.map((y, j) => (j === i ? e.target.value : y)))}
                        className="flex-1 rounded-md border border-gray-200 px-2 py-1 text-sm" aria-label={`${g.label} line ${i + 1}`} />
                      <button type="button" onClick={() => setRec(g.key, xs.filter((_, j) => j !== i))} className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100" title="Remove this line" aria-label="Remove this line"><Trash2 className="w-4 h-4" /></button>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-1.5 mt-1">
                  <input value={newLine[g.key] ?? ''} onChange={e => setNewLine({ ...newLine, [g.key]: e.target.value })} placeholder={`Add to ${g.label.toLowerCase()}…`}
                    onKeyDown={e => { if (e.key === 'Enter' && (newLine[g.key] ?? '').trim()) { setRec(g.key, [...xs, newLine[g.key].trim()]); setNewLine({ ...newLine, [g.key]: '' }); } }}
                    className="flex-1 rounded-md border border-dashed border-gray-300 px-2 py-1 text-sm" />
                  <button type="button" disabled={!(newLine[g.key] ?? '').trim()} onClick={() => { setRec(g.key, [...xs, newLine[g.key].trim()]); setNewLine({ ...newLine, [g.key]: '' }); }}
                    className="px-2 rounded-md border text-gray-700 disabled:opacity-40" aria-label={`Add a line to ${g.label}`}><Plus className="w-4 h-4" /></button>
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      {(a.dataGaps.length > 0 || a.assumptions.length > 0) && (
        <Section title="Data gaps and assumptions">
          {a.dataGaps.length > 0 && <ul className="list-disc pl-5 space-y-0.5 text-amber-900">{a.dataGaps.map((g, i) => <li key={i}>{g}</li>)}</ul>}
          {a.assumptions.length > 0 && <ul className="list-disc pl-5 space-y-0.5 mt-2 text-gray-600">{a.assumptions.map((g, i) => <li key={i}>{g}</li>)}</ul>}
        </Section>
      )}

      <Section title="Clinician's comment (printed on the case summary)">
        <textarea value={edits.comment} onChange={e => onEdits({ ...edits, comment: e.target.value })} rows={3} placeholder="Your own assessment, what you agree or disagree with, and the plan you have decided on…"
          className="w-full rounded-lg border border-gray-300 p-2 text-sm" />
      </Section>

      {a.sources.length > 0 && (
        <Section title="Records used">
          <ul className="text-xs text-gray-600 space-y-0.5">{a.sources.map((s, i) => <li key={i}><span className="font-medium">{s.label}:</span> {s.detail}</li>)}</ul>
        </Section>
      )}
    </div>
  );
}

export const editsFrom = (a: CaseAnalysis): CaseEdits => ({ headline: a.headline, recommendations: JSON.parse(JSON.stringify(a.recommendations)), comment: '' });
