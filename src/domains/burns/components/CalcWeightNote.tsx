/**
 * Under a burns weight box: where the weight came from (the record, with its
 * date) or "weight needed". And the hook that puts the record's latest weight
 * in the box when a patient is chosen (calcWeight.ts recordWeightToPrefill).
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { usePatientFacts, type Sourced } from '../../patient-record';
import { recordWeightText, recordWeightToPrefill, usableWeightKg, WEIGHT_NEEDED } from '../utils/calcWeight';

/** The record's latest weight for the patient, put into the box when it is empty. Returns the record weight in use, if any. */
export function useRecordWeightPrefill(patientId: string | undefined | null, currentKg: unknown, setKg: (kg: number) => void): Sourced<number> | null {
  const facts = usePatientFacts(patientId || undefined);
  const record = facts?.weightKg ?? null;
  const last = useRef<number | null>(null);
  const [used, setUsed] = useState<Sourced<number> | null>(null);
  useEffect(() => {
    const kg = recordWeightToPrefill(currentKg, record, last.current);
    if (kg == null) return;
    last.current = kg;
    setUsed(record);
    setKg(kg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record?.value, record?.at, patientId]);
  // Shown only while the box still holds the record weight.
  return used && usableWeightKg(currentKg) === used.value ? used : null;
}

export default function CalcWeightNote({ weightKg, fromRecord, className = '' }: { weightKg: unknown; fromRecord?: Sourced<number> | null; className?: string }) {
  if (usableWeightKg(weightKg) == null) {
    return (
      <p role="alert" className={`text-xs text-red-700 flex items-start gap-1 mt-0.5 ${className}`}>
        <AlertTriangle size={14} className="shrink-0 mt-0.5" /> {WEIGHT_NEEDED}
      </p>
    );
  }
  if (fromRecord) return <p className={`text-xs text-gray-600 mt-0.5 ${className}`}>{recordWeightText(fromRecord)}. Change it if the patient has been weighed since.</p>;
  return null;
}
