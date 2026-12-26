/**
 * "Not available" / "Request" for a form whose values are not one answers map
 * (the calculators keep each value in its own box; limb salvage keeps typed
 * numbers in nested objects). The marks live in a separate map with the same
 * `__fs:<field id>` keys (fieldStatus.ts), so collectRequested and the
 * "Tests requested" panel read it unchanged.
 *
 * "Not available" calls onClearValue, so the form's own value is emptied
 * (never set to 0) and its engine reads the value as missing.
 */
import React from 'react';
import { FieldStatusChips } from './FieldStatusChips';
import type { RequestableField } from '../fieldRequests';
import { readStatus, withStatus, type FieldStatus } from '../fieldStatus';

export type StatusMap = Record<string, string>;

export const MapFieldChips: React.FC<{
  map: StatusMap;
  onMap: (next: StatusMap) => void;
  field: RequestableField;
  hasValue: boolean;
  /** Empty the form's value when "Not available" is chosen. */
  onClearValue?: () => void;
  allowRequest?: boolean;
  /** False: "Request" only (no value box to empty). */
  offerNotAvailable?: boolean;
  disabled?: boolean;
}> = ({ map, onMap, field, hasValue, onClearValue, allowRequest, offerNotAvailable, disabled }) => {
  const onStatus = (s: FieldStatus | null) => {
    if (s?.kind === 'na') onClearValue?.();
    onMap(withStatus(map, field.id, s) as StatusMap);
  };
  return (
    <FieldStatusChips field={field} status={readStatus(map, field.id)} hasValue={hasValue}
      onStatus={onStatus} disabled={disabled} allowRequest={allowRequest} offerNotAvailable={offerNotAvailable} />
  );
};

export default MapFieldChips;
