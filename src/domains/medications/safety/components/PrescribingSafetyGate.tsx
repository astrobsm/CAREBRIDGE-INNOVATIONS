/**
 * <PrescribingSafetyGate safety={usePrescribingSafety(...)} />: the one step
 * before a medicine is saved, wherever it is prescribed or planned.
 *
 *  - No complete check: a red box and "Do the safety check" (the checklist
 *    sheet; it opens by itself once when `autoOpen`).
 *  - A complete check: the answers summarised (positives in red) and the one
 *    tick "I have confirmed these answers with the patient / record today",
 *    needed in every prescribing session.
 *  - Then each medicine's findings (DrugSafetyBadges) with the override
 *    reason / acknowledgement they need, unless `showFindings` is false (the
 *    prescribe form shows them with its own safety checks).
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { ANSWER_LABEL, applicableItems } from '../safetyItems';
import type { PrescribingSafety } from '../usePrescribingSafety';
import DrugSafetyBadges from './DrugSafetyBadges';
import PrescribingSafetySheet from './PrescribingSafetySheet';

interface Props {
  safety: PrescribingSafety;
  /** Open the checklist by itself (once) when the check is not complete. */
  autoOpen?: boolean;
  showFindings?: boolean;
  className?: string;
}

export default function PrescribingSafetyGate({ safety, autoOpen = false, showFindings = true, className = '' }: Props) {
  const { patient, loading, result, alerts } = safety;
  const opened = useRef(false);
  useEffect(() => {
    if (autoOpen && !opened.current && !loading && patient && !result.profileComplete) {
      opened.current = true;
      safety.openSheet();
    }
  }, [autoOpen, loading, patient, result.profileComplete, safety]);

  if (!safety.patientId) return null;
  if (loading) return <p className={`text-xs text-gray-500 ${className}`}>Loading the prescribing safety check…</p>;
  if (!patient) return null;

  const answers = patient.prescribingSafety?.answers ?? {};
  const asked = applicableItems(safety.facts);
  const negatives = asked.filter(i => answers[i.id] && answers[i.id]!.answer !== 'yes');
  const findings = result.meds.filter(m => m.findings.length || m.status === 'unscreened');
  const red = alerts.some(a => !a.uncertain);

  return (
    <section className={`space-y-2 ${className}`} aria-label="Prescribing safety check">
      {!result.profileComplete ? (
        <div className="rounded-lg border-2 border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-semibold flex items-center gap-2"><ShieldAlert size={16} /> Prescribing safety check required</p>
          <p className="text-xs mt-0.5">Before any medicine is prescribed: allergies (penicillin, sulphonamide…), G6PD, peptic ulcer disease, kidney and liver disease, pregnancy and more.</p>
          <button type="button" onClick={safety.openSheet} className="btn btn-primary text-sm mt-2">Do the safety check</button>
        </div>
      ) : (
        <div className={`rounded-lg border p-3 text-sm ${safety.confirmed ? 'border-green-300 bg-green-50' : red ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <p className="font-semibold text-gray-900 flex items-center gap-2">
              {safety.confirmed ? <CheckCircle2 size={16} className="text-green-600" /> : <ShieldAlert size={16} className={red ? 'text-red-600' : 'text-amber-600'} />}
              Prescribing safety check
            </p>
            <button type="button" onClick={safety.openSheet} className="text-xs underline font-medium">Change answers</button>
          </div>
          {alerts.length > 0
            ? <p className="mt-1"><span className="font-semibold text-red-800">Alerts:</span> {alerts.map(a => <span key={a.id} className={a.uncertain ? 'text-amber-800' : 'text-red-800 font-medium'}>{a.text}</span>).reduce<ReactNode[]>((acc, el, n) => (n ? [...acc, ' · ', el] : [el]), [])}</p>
            : <p className="mt-1 text-gray-700">No allergies or conditions that affect prescribing.</p>}
          {negatives.length > 0 && (
            <details className="mt-1 text-xs text-gray-600">
              <summary className="cursor-pointer">The other answers ({negatives.length})</summary>
              <p className="mt-1">{negatives.map(i => `${i.label}: ${ANSWER_LABEL[answers[i.id]!.answer]}`).join(' · ')}</p>
            </details>
          )}
          {patient.prescribingSafety?.lastConfirmedAt && (
            <p className="text-[11px] text-gray-500 mt-1">Last confirmed {new Date(patient.prescribingSafety.lastConfirmedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{patient.prescribingSafety.lastConfirmedByName ? ` by ${patient.prescribingSafety.lastConfirmedByName}` : ''}.</p>
          )}
          <label className="mt-2 flex items-start gap-2 font-medium text-gray-900">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={safety.confirmed} onChange={e => void safety.setConfirmed(e.target.checked)} />
            I have confirmed these answers with the patient / record today.
          </label>
        </div>
      )}

      {showFindings && findings.length > 0 && (
        <div className="space-y-2">
          {findings.map(m => <DrugSafetyBadges key={m.key} screen={m} safety={safety} showUnscreened />)}
        </div>
      )}

      {patient && <PrescribingSafetySheet open={safety.sheetOpen} patient={patient} onClose={safety.closeSheet} onSaved={safety.markConfirmed} />}
    </section>
  );
}
