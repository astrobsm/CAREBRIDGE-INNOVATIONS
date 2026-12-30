/**
 * The Results tab's own content: entering results (type / scan), the
 * rule-based interpretation (always), the optional Claude draft, and the
 * per-component trend charts grouped by panel (small multiples).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AlertTriangle, ClipboardPaste, FileImage, Keyboard, Sparkles } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, useActionStatus } from '../../../components/motion';
import { aiFailureReason } from '../../../services/aiProxy';
import type { Investigation, Patient } from '../../../types';
import type { ClinicalPlanItem, ClinicalProblem } from '../../clinical/clerking/records';
import { deidentifyText } from '../../clinical/clerking/aiSuggestions';
import { patientIdentifiers } from '../../clinical/services/clerkingService';
import { addProgressEntry } from '../../clinical/services/problemProgressService';
import { ageInYears } from '../../../utils/safeDate';
import { allSeries, buildSeries, type Series } from '../series';
import { buildInterpretPayload, interpretSeries, interpretationNote, type AiInterpretation, type Recommendation } from '../interpret';
import { interpretWithClaude } from '../resultsService';
import type { Sex } from '../labPanels';
import { TrendChart } from './TrendChart';
import { KeyTrendCharts } from './KeyTrendCharts';
import { ResultsEntrySheet } from './ResultsEntrySheet';
import { ImagingReportSheet } from './ImagingReportSheet';
import { ScanReportsList } from './ScanReportsList';
import { SCAN_DRAFT_PARAM } from '../slipTrayDraft';
import { useFormScanJobs } from '../../scan-queue/hooks';
import { ScanBanner } from '../../scan-queue/components/ScanParts';

// The FBC / E-U-Cr review (deficits against the mid-range, corrections): loaded only when results exist.
const LabReviewPanel = React.lazy(() => import('./LabReviewPanel'));

const SEVERITY_STYLE: Record<Recommendation['severity'], string> = {
  critical: 'border-red-300 bg-red-50 text-red-900', warning: 'border-amber-300 bg-amber-50 text-amber-900', info: 'border-sky-200 bg-sky-50 text-sky-900',
};
const SEVERITY_WORD: Record<Recommendation['severity'], string> = { critical: 'Critical', warning: 'Abnormal', info: 'Note' };

/** The rule-based recommendations as cards (also used on the ward round). */
export const RecommendationList: React.FC<{ recs: Recommendation[] }> = ({ recs }) => (
  <ul className="space-y-1.5">
    {recs.map(r => (
      <li key={r.id} className={`rounded-lg border px-3 py-2 text-sm ${SEVERITY_STYLE[r.severity]}`}>
        <p className="font-semibold flex items-center gap-1.5"><AlertTriangle size={14} aria-hidden="true" /><span className="text-[10px] uppercase tracking-wide">{SEVERITY_WORD[r.severity]}</span> {r.title}</p>
        <p className="text-xs mt-0.5">{r.text}</p>
      </li>
    ))}
  </ul>
);

/** Small multiples of every series, grouped by panel. */
export const TrendGrid: React.FC<{ series: Series[]; compact?: boolean }> = ({ series, compact }) => {
  const panels = new Map<string, Series[]>();
  for (const s of series) panels.set(s.panelLabel, [...(panels.get(s.panelLabel) ?? []), s]);
  return (
    <div className="space-y-3">
      {[...panels].map(([label, list]) => (
        <section key={label} aria-label={label}>
          <h5 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">{label}</h5>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {list.map(s => <TrendChart key={s.key} series={s} height={compact ? 120 : 160} compact={compact} />)}
          </div>
        </section>
      ))}
    </div>
  );
};

interface Props {
  patient: Patient;
  investigations: Investigation[];
  problems: ClinicalProblem[];
  planItems: ClinicalPlanItem[];
  woundPatient: boolean;
  admissionId?: string;
}

export const ResultsInsights: React.FC<Props> = ({ patient, investigations, problems, planItems, woundPatient, admissionId }) => {
  const { user } = useAuth();
  const sex: Sex = patient.gender === 'male' || patient.gender === 'female' ? patient.gender : 'unspecified';
  const [entry, setEntry] = useState<'type' | 'scan' | 'paste' | null>(null);
  // "Upload scan report" (imaging / echo / ECG): also opened by ?report=1 (the Quick action).
  const [reportOpen, setReportOpen] = useState(false);
  // A lab-slip scan to review: from the banner, or ?scanJob= (the toast's Open, the tray).
  const [reviewJobId, setReviewJobId] = useState<string | undefined>();
  const scanJobs = useFormScanJobs('lab_slip', { patientId: patient.id });
  const [params, setParams] = useSearchParams();
  const scanJobParam = params.get('scanJob');
  const reportParam = params.get('report');
  useEffect(() => {
    if (reportParam !== '1') return;
    setReportOpen(true);
    setParams(prev => { const next = new URLSearchParams(prev); next.delete('report'); return next; }, { replace: true });
  }, [reportParam, setParams]);
  // Slip pages taken but not yet read, and the app reloaded (?scanDraft=): reopen the scan with them.
  const scanDraftParam = params.get(SCAN_DRAFT_PARAM);
  useEffect(() => {
    if (scanDraftParam === patient.id) setEntry(e => e ?? 'scan');
  }, [scanDraftParam, patient.id]);
  useEffect(() => {
    if (!scanJobParam) return;
    setReviewJobId(scanJobParam);
    setEntry('scan');
    const next = new URLSearchParams(params);
    next.delete('scanJob');
    setParams(next, { replace: true });
  }, [scanJobParam, params, setParams]);
  const panels = useMemo(() => buildSeries(investigations, { sex }), [investigations, sex]);
  const series = useMemo(() => allSeries(panels), [panels]);
  const interp = useMemo(() => interpretSeries(series, { woundPatient }), [series, woundPatient]);
  const abnormal = interp.readings.filter(r => r.latest.flag && r.latest.flag !== 'normal');
  const [draft, setDraft] = useState<AiInterpretation | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [acceptProblem, setAcceptProblem] = useState('');
  const fx = useActionStatus();
  const active = problems.filter(p => ['active', 'improving', 'worsening'].includes(p.status));

  const ask = async () => {
    setAsking(true); setAiError(null); setDraft(null);
    try {
      const ids = patientIdentifiers(patient);
      const payload = buildInterpretPayload({
        ageYears: ageInYears(patient.dateOfBirth), sex: patient.gender,
        problems: active.map(p => deidentifyText(p.label, ids)), series,
      });
      setDraft(await interpretWithClaude(payload));
    } catch (e) {
      setAiError(aiFailureReason(e));
    } finally {
      setAsking(false);
    }
  };

  const accept = async () => {
    if (!user || !draft) return;
    fx.start();
    try {
      await addProgressEntry({ patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId, problemId: acceptProblem || undefined, at: new Date().toISOString(), kind: 'note', note: interpretationNote(draft) }, user);
      fx.done();
      toast.success('Interpretation saved as a progress note');
      setDraft(null);
    } catch (e) {
      fx.error();
      toast.error(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <div className="space-y-4" data-testid="results-insights">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setEntry('type')} className="btn btn-primary text-sm"><Keyboard size={16} /> Type results</button>
        <button type="button" onClick={() => setEntry('scan')} className="btn btn-secondary text-sm"><Sparkles size={16} /> Scan result slip</button>
        <button type="button" onClick={() => setEntry('paste')} className="btn btn-secondary text-sm"><ClipboardPaste size={16} /> Paste results</button>
        <button type="button" onClick={() => setReportOpen(true)} className="btn btn-secondary text-sm !bg-sky-50 !text-sky-900" data-testid="results-upload-report">
          <FileImage size={16} /> Upload scan report
        </button>
      </div>
      <p className="text-xs text-gray-500 -mt-2">Ultrasound, Doppler, X-ray, CT, MRI, echo and ECG reports: use Upload scan report.</p>

      <ScanReportsList patientId={patient.id} investigations={investigations} />

      <ScanBanner jobs={scanJobs} onReview={j => { setReviewJobId(j.status === 'ready' ? j.id : undefined); setEntry('scan'); }} />

      {series.length > 0 && (
        <React.Suspense fallback={null}>
          <LabReviewPanel patient={patient} series={series} />
        </React.Suspense>
      )}

      {series.length > 0 && (
        <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-label="Interpretation">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-gray-900">Interpretation <span className="font-normal text-xs text-gray-500">· rules, advisory</span></h4>
            <AsyncButton type="button" status={asking ? 'working' : 'idle'} workingLabel="Reading…" onClick={ask} disabled={asking}
              className="px-3 py-1.5 text-xs rounded-lg border border-indigo-600 text-indigo-700 inline-flex items-center gap-1"><Sparkles size={14} /> Assisted interpretation</AsyncButton>
          </div>
          {interp.recommendations.length > 0 ? <RecommendationList recs={interp.recommendations} /> : <p className="text-xs text-gray-600">No rule-based alerts on the latest values.</p>}
          {abnormal.length > 0 && (
            <ul className="text-xs text-gray-700 space-y-0.5">
              {abnormal.map(r => <li key={r.key}>{r.text}</li>)}
            </ul>
          )}
          <details className="text-xs text-gray-600">
            <summary className="cursor-pointer">All latest values ({interp.readings.length})</summary>
            <ul className="mt-1 space-y-0.5">{interp.readings.map(r => <li key={r.key}>{r.text}</li>)}</ul>
          </details>
          {aiError && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">{aiError} The rule-based interpretation above still applies.</p>}
          {draft && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 space-y-2 text-sm" data-testid="claude-interpretation-draft">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800">Assisted draft: check before accepting{draft.urgent ? ' · flagged urgent' : ''}</p>
              {draft.summary && <p>{draft.summary}</p>}
              {draft.findings.length > 0 && <div><p className="text-xs font-semibold">Findings</p><ul className="list-disc pl-5 text-xs">{draft.findings.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}
              {draft.recommendations.length > 0 && <div><p className="text-xs font-semibold">Recommendations</p><ul className="list-disc pl-5 text-xs">{draft.recommendations.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}
              {draft.limitations.length > 0 && <p className="text-xs text-gray-600">Limitations: {draft.limitations.join('; ')}</p>}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select aria-label="Save on problem" className="text-xs rounded border border-gray-300 px-2 py-1" value={acceptProblem} onChange={e => setAcceptProblem(e.target.value)}>
                  <option value="">As a general progress note</option>
                  {active.map(p => <option key={p.id} value={p.id}>On: {p.label}</option>)}
                </select>
                <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={accept} className="px-3 py-1.5 text-xs rounded-lg bg-indigo-700 text-white">Accept</AsyncButton>
                <button type="button" onClick={() => setDraft(null)} className="px-3 py-1.5 text-xs rounded-lg border">Discard</button>
              </div>
            </div>
          )}
        </section>
      )}

      {series.length > 0 && <KeyTrendCharts patientId={patient.id} investigations={investigations} sex={sex} />}

      {series.length > 0
        ? <TrendGrid series={series} />
        : <p className="text-sm text-gray-500">No numeric results yet. Type them in, scan a lab slip or paste them to see trends here.</p>}

      {reportOpen && <ImagingReportSheet patient={patient} investigations={investigations} admissionId={admissionId} onClose={() => setReportOpen(false)} />}

      {entry && (
        <ResultsEntrySheet patient={patient} problems={problems} planItems={planItems} investigations={investigations}
          admissionId={admissionId} initialMode={entry} initialJobId={reviewJobId} onClose={() => {
            setEntry(null); setReviewJobId(undefined);
            setParams(prev => { if (!prev.has(SCAN_DRAFT_PARAM)) return prev; const next = new URLSearchParams(prev); next.delete(SCAN_DRAFT_PARAM); return next; }, { replace: true });
          }} />
      )}
    </div>
  );
};

export default ResultsInsights;
