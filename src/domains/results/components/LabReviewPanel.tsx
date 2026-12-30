/**
 * The automatic review of the latest Full Blood Count and Electrolytes /
 * Urea / Creatinine (labReview.ts), and the DRAFT liver, clotting, glucose,
 * calcium/magnesium/phosphate and blood gas panels (labReviewMore.ts), on
 * the patient's Results tab. It appears
 * on its own as soon as such a result is saved (scanned, pasted or typed).
 * Suggestions only: nothing is ordered or sent; the clinician may save the
 * review as a progress note or export it as a PDF. Rules owner-confirmed
 * 29 Dec 2026.
 */
import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, FileDown, FlaskConical, NotebookPen } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import type { Patient } from '../../../types';
import { ageInYears } from '../../../utils/safeDate';
import { addProgressEntry } from '../../clinical/services/problemProgressService';
import type { Series } from '../series';
import { reviewAsCalculatorReport, reviewAsText, reviewLatestPanels, riskFromText, surgeryRiskFrom, type PanelReview, type ParamRow, type ReviewAction, type ReviewPatient } from '../labReview';
import { reviewMorePanels } from '../labReviewMore';
import { bookedOperation, previousOf, previousText, trendAlerts } from '../labTrends';
import { reviewContextCodes, TREND_CONTEXT_CODES } from '../repeatRequests';
import { TrendAlertCards } from './TrendAlerts';
import { RepeatRequestButton } from './RepeatRequest';

const SEV: Record<ReviewAction['severity'], string> = {
  critical: 'border-red-300 bg-red-50 text-red-900', warning: 'border-amber-300 bg-amber-50 text-amber-900', info: 'border-sky-200 bg-sky-50 text-sky-900',
};
const STATUS_STYLE: Record<ParamRow['status'], string> = {
  low: 'text-blue-800 font-semibold', high: 'text-red-800 font-semibold', normal: 'text-gray-700', held: 'text-amber-900 font-semibold', 'no-range': 'text-gray-500',
};

type Tri = boolean | null;
const TriChoice: React.FC<{ label: string; value: Tri; onChange: (v: Tri) => void; testId: string }> = ({ label, value, onChange, testId }) => (
  <div className="flex flex-wrap items-center gap-1.5 text-xs" data-testid={testId}>
    <span className="text-gray-700">{label}</span>
    {([['Yes', true], ['No', false], ['Not answered', null]] as const).map(([t, v]) => (
      <button key={t} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
        className={`px-2 py-0.5 rounded-full border ${value === v ? 'bg-indigo-700 text-white border-indigo-700' : 'border-gray-300 text-gray-700'}`}>{t}</button>
    ))}
  </div>
);

const diffText = (x: ParamRow) => {
  if (x.status === 'held') return 'not used';
  if (x.diff == null) return '—';
  if (x.diff === 0) return 'at mid';
  return x.diff < 0 ? `deficit ${Math.abs(x.diff)}` : `excess ${x.diff}`;
};

type LineExtra = (rv: PanelReview, a: ReviewAction, line: string) => React.ReactNode;
const PanelCard: React.FC<{ rv: PanelReview; series: Series[]; onNote: (rv: PanelReview) => void; onPdf: (rv: PanelReview) => void; saving: boolean; lineExtra?: LineExtra }> = ({ rv, series, onNote, onPdf, saving, lineExtra }) => (
  <section className="rounded-lg border border-gray-200 p-3 space-y-2" aria-label={`${rv.label} review`} data-testid={`lab-review-${rv.panel}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h5 className="text-sm font-semibold text-gray-900">{rv.label}{rv.draft && <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid={`lab-review-draft-${rv.panel}`}>Draft rules</span>} <span className="font-normal text-xs text-gray-500">· {new Date(rv.at).toLocaleDateString('en-GB')} · target = mid-point of the normal range</span></h5>
      <div className="flex gap-1.5">
        <button type="button" disabled={saving} onClick={() => onNote(rv)} className="px-2 py-1 text-xs rounded border border-gray-300 inline-flex items-center gap-1"><NotebookPen size={13} /> Save as progress note</button>
        <button type="button" onClick={() => onPdf(rv)} className="px-2 py-1 text-xs rounded border border-gray-300 inline-flex items-center gap-1"><FileDown size={13} /> Export PDF</button>
      </div>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead><tr className="text-left text-gray-500"><th className="py-1 pr-2">Test</th><th className="pr-2">Result</th><th className="pr-2">Range</th><th className="pr-2">Mid (target)</th><th className="pr-2">Deficit / excess</th></tr></thead>
        <tbody>
          {rv.rows.map(x => (
            <tr key={x.key} className="border-t border-gray-100 align-top" data-testid={`lab-review-row-${x.key}`}>
              <td className="py-1 pr-2">{x.label}</td>
              <td className={`pr-2 ${STATUS_STYLE[x.status]}`}>{x.shown} {x.unit}{x.status === 'low' ? ' ↓' : x.status === 'high' ? ' ↑' : ''}{(() => { const prev = x.status === 'held' ? null : previousOf(series.find(s => s.key === x.key), rv.investigationId); return prev ? <span className="block font-normal text-[11px] text-gray-500" data-testid={`lab-review-prev-${x.key}`}>{previousText(prev)}</span> : null; })()}</td>
              <td className="pr-2 text-gray-600">{x.range ? `${x.range.low ?? '—'}–${x.range.high ?? '—'}` : '—'}{x.rangeSource === 'printed + app' ? ' *' : ''}</td>
              <td className="pr-2">{x.mid ?? '—'}</td>
              <td className={`pr-2 ${STATUS_STYLE[x.status]}`}>{diffText(x)}{x.total ? <span className="block font-normal text-gray-700">{x.total}</span> : null}{x.status === 'held' ? <span className="block font-normal">{x.note}</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rv.rows.some(x => x.rangeSource === 'printed + app') && <p className="text-[11px] text-gray-500 mt-1">* The lab printed one limit only; the other comes from the app's range.</p>}
    </div>
    {rv.needs.length > 0 && (
      <ul className="text-xs rounded border border-amber-200 bg-amber-50 text-amber-900 p-2 space-y-0.5" data-testid="lab-review-needs">
        {rv.needs.map(n => <li key={n}>• {n}</li>)}
      </ul>
    )}
    {rv.actions.length > 0 && (
      <ul className="space-y-1.5">
        {rv.actions.map(a => (
          <li key={a.id} className={`rounded-lg border px-3 py-2 text-xs ${SEV[a.severity]}`} data-testid={`lab-review-action-${a.id}`}>
            <p className="font-semibold text-sm flex items-center gap-1.5"><AlertTriangle size={14} aria-hidden="true" />{a.title}</p>
            <ul className="mt-1 space-y-0.5">{a.lines.map((l, i) => <li key={i}>• {l}{lineExtra?.(rv, a, l)}</li>)}</ul>
            {a.steps && a.steps.length > 0 && <div className="mt-1"><p className="font-semibold">Suggested steps (edit before prescribing)</p><ul className="space-y-0.5">{a.steps.map((s, i) => <li key={i}><span className="uppercase text-[10px] tracking-wide">{s.route}</span>: {s.text}{lineExtra?.(rv, a, s.text)}</li>)}</ul></div>}
            {a.limits && a.limits.length > 0 && <div className="mt-1"><p className="font-semibold">Limits</p><ul>{a.limits.map((l, i) => <li key={i}>• {l}</li>)}</ul></div>}
            {a.monitoring && a.monitoring.length > 0 && <div className="mt-1"><p className="font-semibold">Monitoring</p><ul>{a.monitoring.map((l, i) => <li key={i}>• {l}{lineExtra?.(rv, a, l)}</li>)}</ul></div>}
          </li>
        ))}
      </ul>
    )}
    {rv.interpretation.length > 0 && (
      <div className="text-xs text-gray-700"><p className="font-semibold">Interpretation</p><ul className="space-y-0.5">{rv.interpretation.map((l, i) => <li key={i}>• {l}</li>)}</ul></div>
    )}
    {rv.actions.length === 0 && rv.rows.every(x => x.status === 'normal') && <p className="text-xs text-gray-600">All values within range.</p>}
  </section>
);

export const LabReviewPanel: React.FC<{ patient: Patient; series: Series[] }> = ({ patient, series }) => {
  const { user } = useAuth();
  const [record, setRecord] = useState<{ weightKg: number | null; heightCm: number | null; knownCKD: boolean; text: string } | null>(null);
  const [weight, setWeight] = useState('');
  const [naRisk, setNaRisk] = useState<Tri>(null);
  const [txRisk, setTxRisk] = useState<Tri>(null);
  const [bleeding, setBleeding] = useState<Tri>(null);
  const [saving, setSaving] = useState(false);
  const [ops, setOps] = useState<Parameters<typeof surgeryRiskFrom>[0]>([]);

  useEffect(() => {
    let live = true;
    const surgeries = db.surgeries.where('patientId').equals(patient.id).toArray().catch(() => []);
    import('../../clinician-assistant/services/patientBridge')
      .then(m => Promise.all([m.buildFromPatientRecord(patient.id), surgeries]))
      .then(([b, ops]) => {
        if (!live) return;
        setOps(ops);
        const text = [b.patient.clinicalDetails, b.patient.diagnosis, ...(patient.chronicConditions ?? [])].join('; ');
        setRecord({ weightKg: b.patient.weightKg, heightCm: b.patient.heightCm, knownCKD: b.patient.knownCKD, text });
        const pre = riskFromText(text);
        // Heart disease from the record, or surgery done in the last 7 days / booked in the next 14.
        const tx = pre.transfusionRisk ?? surgeryRiskFrom(ops);
        setNaRisk(v => v ?? pre.naHighRisk);
        setTxRisk(v => v ?? tx);
        setBleeding(v => v ?? pre.activeBleeding);
      })
      .catch(() => { if (live) setRecord({ weightKg: null, heightCm: null, knownCKD: false, text: '' }); });
    return () => { live = false; };
  }, [patient.id, patient.chronicConditions]);

  const typedWeight = Number(weight);
  const rp: ReviewPatient = {
    ageYears: ageInYears(patient.dateOfBirth),
    sex: patient.gender === 'male' || patient.gender === 'female' ? patient.gender : null,
    weightKg: weight && Number.isFinite(typedWeight) && typedWeight > 0 ? typedWeight : record?.weightKg ?? null,
    heightCm: record?.heightCm ?? null,
    naHighRisk: naRisk, transfusionRisk: txRisk, activeBleeding: bleeding, knownCKD: record?.knownCKD,
  };
  const reviews = useMemo(() => [...reviewLatestPanels(series, rp), ...reviewMorePanels(series, rp)], [series, rp.ageYears, rp.sex, rp.weightKg, rp.heightCm, rp.naHighRisk, rp.transfusionRisk, rp.activeBleeding, rp.knownCKD]); // eslint-disable-line react-hooks/exhaustive-deps
  const trends = useMemo(() => trendAlerts(series, { sex: rp.sex ?? undefined, naHighRisk: naRisk, surgeries: ops }), [series, rp.sex, naRisk, ops]); // eslint-disable-line react-hooks/exhaustive-deps
  const nextOperationAt = useMemo(() => bookedOperation(ops, new Date(), 14), [ops]);
  if (!reviews.length && !trends.length) return null;

  const onNote = async (rv: PanelReview) => {
    if (!user) { toast.error('Sign in to save'); return; }
    setSaving(true);
    try {
      await addProgressEntry({ patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId, at: new Date().toISOString(), kind: 'note', note: reviewAsText(rv) }, user);
      toast.success('Review saved as a progress note');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    } finally { setSaving(false); }
  };
  const onPdf = async (rv: PanelReview) => {
    try {
      const { buildCalculatorPdf, calculatorPdfFileName } = await import('../../calculators/report/pdf');
      const report = reviewAsCalculatorReport(rv, {
        name: [patient.firstName, patient.lastName].filter(Boolean).join(' '), hospitalNumber: patient.hospitalNumber,
        ageYears: rp.ageYears, sex: rp.sex ?? 'not recorded', weightKg: rp.weightKg, heightCm: rp.heightCm,
      });
      buildCalculatorPdf(report, { clinician: user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : undefined }).save(calculatorPdfFileName(report));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not make the PDF');
    }
  };

  return (
    <section className="rounded-xl border border-indigo-200 p-3 space-y-3" aria-label="Results review" data-testid="lab-review-panel">
      <div className="flex flex-wrap items-center gap-2">
        <FlaskConical size={16} className="text-indigo-700" aria-hidden="true" />
        <h4 className="text-sm font-semibold text-gray-900">Results review: deficits and corrections</h4>
      </div>
      <p className="text-xs text-gray-600">Each value is compared with the mid-point of its normal range. Corrections stay within safe daily limits; they are suggestions to check and edit, never orders.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-gray-700">Weight (kg)
          <input type="number" inputMode="decimal" min={0} value={weight} onChange={e => setWeight(e.target.value)} placeholder={record?.weightKg ? String(record.weightKg) : 'not recorded'}
            className="ml-1 w-20 rounded border border-gray-300 px-1.5 py-0.5" data-testid="lab-review-weight" />
        </label>
        <TriChoice label="Alcohol excess, malnutrition or liver disease?" value={naRisk} onChange={setNaRisk} testId="lab-review-na-risk" />
        <TriChoice label="Heart disease, or surgery booked or done in the last 7 days?" value={txRisk} onChange={setTxRisk} testId="lab-review-tx-risk" />
        <TriChoice label="Actively bleeding now?" value={bleeding} onChange={setBleeding} testId="lab-review-bleeding" />
      </div>
      <TrendAlertCards alerts={trends} lineExtra={(a, l) => <RepeatRequestButton patient={patient} line={l} ctx={{ title: a.title, severity: a.severity, contextCodes: TREND_CONTEXT_CODES[a.kind], nextOperationAt }} />} />
      {reviews.map(rv => <PanelCard key={rv.panel} rv={rv} series={series} onNote={onNote} onPdf={onPdf} saving={saving}
        lineExtra={(r, a, l) => <RepeatRequestButton patient={patient} line={l} ctx={{ title: `${r.label}: ${a.title}`, severity: a.severity, contextCodes: reviewContextCodes(r.panel, a.id), nextOperationAt }} />} />)}
    </section>
  );
};

export default LabReviewPanel;
