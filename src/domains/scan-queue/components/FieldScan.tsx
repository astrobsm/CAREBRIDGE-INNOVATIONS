/**
 * Text fields with a Scan button: which form they belong to, which patient,
 * and the "read and ready" banner under one field.
 *
 *   <ScanFieldScope scope="discharge" patient={patient}>  wraps a form; every
 *       Scan button inside takes its scope and patient from it (a button's own
 *       scanScope / scanPatient props win).
 *   <FieldScanBanner target patientId onApply>  under one field: its waiting,
 *       read or failed scans for that patient only. Review adds the text to the
 *       field and marks the scan applied.
 */
import React, { createContext, useContext, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, CloudOff, RotateCcw } from 'lucide-react';
import { useOptionalAuth } from '../../../contexts/AuthContext';
import { patientIdFromPath, useFieldScanJobs } from '../hooks';
import { retryScanJob } from '../queue';
import { bannerLines, textFieldTarget, type ScanJob } from '../records';
import { applyTextJob, patientIdOf, type ScanPatientInput } from '../textScan';

export interface ScanFieldScopeValue {
  /** The form: 'discharge', 'ward-round-review', 'post-op-note'... */
  scope: string;
  /** The form's patient (record or id); null when no patient is chosen yet. */
  patient: ScanPatientInput;
}

const ScopeContext = createContext<ScanFieldScopeValue | null>(null);

export const ScanFieldScope: React.FC<React.PropsWithChildren<ScanFieldScopeValue>> = ({ scope, patient, children }) => {
  const value = useMemo(() => ({ scope, patient }), [scope, patient]);
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
};

export const useScanFieldScope = () => useContext(ScopeContext);

export interface FieldScanProps {
  /** The field's name inside its form (its own target is text:<scope>:<field>). */
  scanField?: string;
  /** The form, when it is not given by a surrounding ScanFieldScope. */
  scanScope?: string;
  /** The patient, when not given by a surrounding ScanFieldScope; null = no patient. */
  scanPatient?: ScanPatientInput;
}

/**
 * Where a field's scans go: its own target and its patient. The patient comes
 * from the button, else the form's scope, else (neither said anything) the
 * patient page the form is on.
 */
export function useFieldScanSetup(props: FieldScanProps): { target: ReturnType<typeof textFieldTarget>; patient: ScanPatientInput; patientId: string | null } {
  const ctx = useScanFieldScope();
  const scope = props.scanScope ?? ctx?.scope ?? null;
  const target = textFieldTarget(scope, props.scanField);
  let patient: ScanPatientInput;
  if (props.scanPatient !== undefined) patient = props.scanPatient;
  else if (ctx) patient = ctx.patient;
  else patient = typeof window !== 'undefined' ? patientIdFromPath(window.location.pathname) : null;
  return { target, patient, patientId: patientIdOf(patient) };
}

/** Under one field: its own scans for this patient (nothing when there are none). */
export const FieldScanBanner: React.FC<{
  target: string | null;
  patientId: string | null;
  onApply: (text: string) => void;
  compact?: boolean;
  className?: string;
}> = ({ target, patientId, onApply, compact, className = '' }) => {
  const jobs = useFieldScanJobs(target, patientId);
  const user = useOptionalAuth()?.user ?? null;
  const [busy, setBusy] = useState(false);
  const list = jobs ?? [];
  const lines = bannerLines(list);
  if (!target || (!lines.ready && !lines.waiting && !lines.failed)) return null;
  // Oldest first: scans go into the field in the order they were taken.
  const ready = [...list].reverse().find(j => j.status === 'ready');
  const failed = list.find(j => j.status === 'failed');

  const review = async (job: ScanJob) => {
    if (!user || busy) return;
    setBusy(true);
    try {
      const done = await applyTextJob(job, user, text => {
        if (text) onApply(text);
      });
      if (done) toast.success('Scanned text added to the field. Check it before you save the form.');
    } finally {
      setBusy(false);
    }
  };

  const box = compact ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-xs';
  return (
    <div className={`space-y-1 ${compact ? 'inline-flex flex-wrap gap-1 align-middle' : 'mt-1'} ${className}`} data-testid="field-scan-banner" data-scan-target={target}>
      {lines.ready && ready && (
        <div className={`rounded-lg border border-amber-300 bg-amber-50 text-amber-950 flex flex-wrap items-center gap-2 ${box}`}>
          <CheckCircle2 size={14} aria-hidden="true" /> <span>{lines.ready}</span>
          <button type="button" disabled={busy || !user} className="rounded border border-amber-500 bg-white px-2 py-0.5 font-medium disabled:opacity-50"
            onClick={() => void review(ready)}>Review</button>
        </div>
      )}
      {lines.waiting && (
        <div className={`rounded-lg border border-gray-200 bg-gray-50 text-gray-700 flex items-center gap-2 ${box}`}>
          <CloudOff size={14} aria-hidden="true" /> {lines.waiting}
        </div>
      )}
      {lines.failed && failed && (
        <div className={`rounded-lg border border-red-200 bg-red-50 text-red-900 flex flex-wrap items-center gap-2 ${box}`}>
          <AlertTriangle size={14} aria-hidden="true" /> {lines.failed}
          <button type="button" className="rounded border border-red-300 bg-white px-2 py-0.5 inline-flex items-center gap-1" onClick={() => void retryScanJob(failed.id)}>
            <RotateCcw size={12} /> Retry
          </button>
        </div>
      )}
    </div>
  );
};
