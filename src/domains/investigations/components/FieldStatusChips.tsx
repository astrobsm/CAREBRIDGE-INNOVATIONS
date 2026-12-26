/**
 * Under a value field: "Not available" (every value field) and "Request"
 * (only when the field names a catalogue test). Tapping an active chip again
 * clears it. The requested tests are created at the end of the review, in
 * the "Tests requested" panel, never here.
 */
import React from 'react';
import { Ban, Check, FlaskConical } from 'lucide-react';
import { catalogEntry, isValueField, requestTestsFor, type RequestableField } from '../fieldRequests';
import type { FieldStatus } from '../fieldStatus';

export const FieldStatusChips: React.FC<{
  field: RequestableField;
  status: FieldStatus | null;
  /** The field holds a value: "Not available" is then not offered. */
  hasValue: boolean;
  onStatus: (s: FieldStatus | null) => void;
  disabled?: boolean;
  /** False where a request cannot be made (a calculator opened without a patient): "Not available" only. */
  allowRequest?: boolean;
  /** False where there is no value box to mark (results read from the record): "Request" only. */
  offerNotAvailable?: boolean;
}> = ({ field, status, hasValue, onStatus, disabled, allowRequest = true, offerNotAvailable = true }) => {
  if (!isValueField(field)) return null;
  const tests = allowRequest ? requestTestsFor(field) : null;
  // A value typed after "Not available" outranks it (the clerking forms keep the old mark in the answers).
  const na = status?.kind === 'na' && !hasValue;
  const req = status?.kind === 'req';
  const names = tests?.map(t => catalogEntry(t.code)?.item.name).filter(Boolean).join(', ');
  const chip = 'inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] leading-none disabled:opacity-50';
  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5" data-testid={`fs-${field.id}`}>
      {!hasValue && offerNotAvailable && (
        <button type="button" disabled={disabled} aria-pressed={na} onClick={() => onStatus(na ? null : { kind: 'na' })}
          className={`${chip} ${na ? 'bg-gray-700 text-white border-gray-700' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
          data-testid={`fs-na-${field.id}`}>
          {na ? <Check className="w-3 h-3" /> : <Ban className="w-3 h-3" />} Not available
        </button>
      )}
      {tests && (
        <button type="button" disabled={disabled} aria-pressed={req} title={names ? `Request: ${names}` : undefined}
          onClick={() => onStatus(req ? null : { kind: 'req', codes: tests.map(t => t.code) })}
          className={`${chip} ${req ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-teal-700 border-teal-300 hover:bg-teal-50'}`}
          data-testid={`fs-req-${field.id}`}>
          {req ? <Check className="w-3 h-3" /> : <FlaskConical className="w-3 h-3" />} {req ? 'Requested' : hasValue && field.kind === 'number' ? 'Request again' : 'Request'}
        </button>
      )}
    </div>
  );
};

export default FieldStatusChips;
