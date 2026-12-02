/**
 * The red "Prescribing alerts" strip: the positive answers of the patient's
 * prescribing safety check ("G6PD deficient · Sulpha allergy · Peptic ulcer
 * disease"), amber for the uncertain ones (G6PD not tested), and a grey note
 * when the check has not been done. Patient header and Medications tab.
 */
import { useMemo } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { Patient } from '../../../../types';
import { patientFacts, profileAlerts, profileComplete } from '../safetyItems';

interface Props {
  patient: Pick<Patient, 'gender' | 'dateOfBirth' | 'prescribingSafety'> | null | undefined;
  /** Open the check (omit to show text only). */
  onOpen?: () => void;
  className?: string;
}

export default function PrescribingAlertsStrip({ patient, onOpen, className = '' }: Props) {
  const facts = useMemo(() => patientFacts(patient as Patient | undefined), [patient]);
  const alerts = useMemo(() => profileAlerts(patient?.prescribingSafety, facts), [patient, facts]);
  if (!patient) return null;
  const done = profileComplete(patient.prescribingSafety, facts);
  const firm = alerts.filter(a => !a.uncertain);
  const soft = alerts.filter(a => a.uncertain);
  if (!alerts.length && done) return null;
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm flex flex-wrap items-center gap-x-2 gap-y-1 ${firm.length ? 'border-red-300 bg-red-50 text-red-900' : 'border-gray-200 bg-gray-50 text-gray-700'} ${className}`}
      role="note" aria-label="Prescribing alerts">
      <ShieldAlert size={16} className={firm.length ? 'text-red-600' : 'text-gray-500'} />
      <span className="font-semibold">Prescribing alerts:</span>
      {firm.length > 0 && <span className="font-medium">{firm.map(a => a.text).join(' · ')}</span>}
      {soft.length > 0 && <span className="text-amber-800">{firm.length ? '· ' : ''}{soft.map(a => a.text).join(' · ')}</span>}
      {!firm.length && !soft.length && !done && <span>none recorded</span>}
      {!done && <span className="text-gray-600">— safety check {patient.prescribingSafety ? 'incomplete' : 'not done yet'}</span>}
      {onOpen && <button type="button" onClick={onOpen} className="ml-auto text-xs underline font-medium">{done ? 'Review the check' : 'Do the check'}</button>}
    </div>
  );
}
