/**
 * "The doctor is running late" (20270123100000): on the clinician's call
 * page and the booking card. The booking's doctor, or staff who may book (the
 * front desk passing on the doctor's message), choose 10, 20 or 30 minutes,
 * Ready now, or Clear. The patient's page shows it straight away; nothing is
 * sent by message.
 */

import { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { LATE_CHOICES, lateRefusal, staffLateLabel, type LateMinutes } from '../content/runningLate';
import { explainTeleconsultError, listRunningLate, setRunningLate, type StaffLate } from '../teleconsultService';
import { CLINIC_ZONE_LABEL, lagosTime } from '../timezone';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50';
const btnOn = 'min-h-[44px] px-3 rounded-lg border-2 border-teal-700 bg-teal-50 text-sm font-semibold text-teal-900 disabled:opacity-50';

export default function RunningLateControls({ bookingId, hospitalId, onChange }: {
  bookingId: string; hospitalId: string; onChange?: (late: StaffLate | null) => void;
}) {
  const [late, setLate] = useState<StaffLate | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const m = await listRunningLate(hospitalId, [bookingId]);
      setLate(m.get(bookingId) ?? null);
    } catch (e) {
      setLate(null);
      setMessage(explainTeleconsultError(e).message);
    }
  }, [hospitalId, bookingId]);
  useEffect(() => { void load(); }, [load]);

  const choose = async (minutes: LateMinutes | null) => {
    setBusy(true);
    setMessage('');
    try {
      const r = await setRunningLate(bookingId, minutes);
      if (!r.ok) { setMessage(lateRefusal(r.error)); return; }
      setLate(r.late);
      onChange?.(r.late);
    } catch (e) {
      setMessage(explainTeleconsultError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border border-gray-200 p-2.5 space-y-2" aria-labelledby={`tc-late-title-${bookingId}`} data-testid="tc-late-controls">
      <h3 id={`tc-late-title-${bookingId}`} className="flex items-center gap-1.5 text-sm font-semibold"><Clock size={16} aria-hidden="true" /> Tell the patient</h3>
      <p className="text-sm text-gray-700" role="status" data-testid="tc-late-now">
        {late === undefined ? 'Checking…'
          : late ? `The patient sees: ${staffLateLabel(late.minutes)}. Set at ${lagosTime(late.set_at)} (${CLINIC_ZONE_LABEL})${late.set_by_name ? ` by ${late.set_by_name}` : ''}.`
          : 'The patient sees no notice.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {LATE_CHOICES.map(m => (
          <button key={m} type="button" className={late?.minutes === m ? btnOn : btn} aria-pressed={late?.minutes === m} disabled={busy}
            onClick={() => void choose(m)} data-testid={`tc-late-${m}`}>{staffLateLabel(m)}</button>
        ))}
        <button type="button" className={late?.minutes === 0 ? btnOn : btn} aria-pressed={late?.minutes === 0} disabled={busy}
          onClick={() => void choose(0)} data-testid="tc-late-0">{staffLateLabel(0)}</button>
        {late && <button type="button" className={btn} disabled={busy} onClick={() => void choose(null)} data-testid="tc-late-clear">Clear the notice</button>}
      </div>
      {message && <p className="text-sm text-red-800" role="alert" data-testid="tc-late-message">{message}</p>}
      <p className="text-xs text-gray-600">Shown on the patient's page and in the waiting room until the call starts. No message is sent.</p>
    </section>
  );
}
