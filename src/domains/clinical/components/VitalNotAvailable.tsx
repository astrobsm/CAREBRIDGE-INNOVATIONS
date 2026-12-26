/**
 * "Not available" under a vital sign box. Vitals are bedside readings, so
 * there is never a "Request" here: the shared chip is used with requests off.
 */
import React from 'react';
import FieldStatusChips from '../../investigations/components/FieldStatusChips';
import type { VitalReadingKey } from '../../../types';
import { VITAL_READING_LABELS } from '../vitalsFieldStatus';

export const VitalNotAvailable: React.FC<{
  reading: VitalReadingKey;
  marked: boolean;
  hasValue: boolean;
  onChange: (marked: boolean) => void;
  disabled?: boolean;
}> = ({ reading, marked, hasValue, onChange, disabled }) => (
  <FieldStatusChips
    field={{ id: `vitals.${reading}`, label: VITAL_READING_LABELS[reading], kind: 'number' }}
    status={marked ? { kind: 'na' } : null}
    hasValue={hasValue}
    onStatus={s => onChange(s?.kind === 'na')}
    allowRequest={false}
    disabled={disabled}
  />
);

export default VitalNotAvailable;
