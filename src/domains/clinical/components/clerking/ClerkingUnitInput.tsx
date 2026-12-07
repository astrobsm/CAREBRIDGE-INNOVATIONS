/**
 * A clerking number box whose answer is stored in a fixed unit, typed in the
 * unit the clinician picks (the shared remembered choice per analyte). In the
 * stored unit the box is the plain number box it always was: the same value
 * shown, Number(text) stored. In another unit the typed number is converted
 * before it is stored (clerking/questionUnits.ts), and a stored value from
 * elsewhere (a draft, "same as last", an AI draft) is shown in the chosen unit.
 */
import React, { useState } from 'react';
import UnitSelect, { useAnalyteUnit } from '../../../../components/common/UnitSelect';
import { unitDef, type AnalyteId } from '../../../../utils/units';
import { storedFromTyped, storedShownIn } from '../../clerking/questionUnits';

export const ClerkingUnitInput: React.FC<{
  analyte: AnalyteId;
  /** The unit the answer is stored in (the question's fixed unit). Never reinterpreted. */
  storedUnit: string;
  value: unknown;
  /** The value in the stored unit; undefined when emptied. */
  onChange: (stored: number | undefined) => void;
  className?: string;
  placeholder?: string;
  /** A placeholder value in the stored unit (shown in the chosen unit). */
  placeholderStored?: unknown;
  ariaLabel?: string;
  onBlur?: () => void;
}> = ({ analyte, storedUnit, value, onChange, className, placeholder, placeholderStored, ariaLabel, onBlur }) => {
  const [unit, chooseUnit] = useAnalyteUnit(analyte);
  const [text, setText] = useState(() => storedShownIn(analyte, value, storedUnit, unit));
  const same = unitDef(analyte, unit) === unitDef(analyte, storedUnit);
  // Stored value changed elsewhere: show it in this box's unit.
  const typed = storedFromTyped(analyte, text, unit, storedUnit);
  const inSync = (typed === undefined && (value === undefined || value === null || value === '')) || (typed !== undefined && typed === Number(value));
  const display = inSync ? text : storedShownIn(analyte, value, storedUnit, unit);
  const ph = placeholderStored !== undefined && placeholderStored !== null && placeholderStored !== ''
    ? storedShownIn(analyte, placeholderStored, storedUnit, unit) : placeholder;
  return (
    <>
      <input type="number" inputMode="decimal" step="any" aria-label={ariaLabel} className={className} placeholder={ph}
        value={same ? ((value as string | number | undefined) ?? '') : display} onBlur={onBlur}
        onChange={e => {
          const t = e.target.value;
          setText(t);
          onChange(same ? (t === '' ? undefined : Number(t)) : storedFromTyped(analyte, t, unit, storedUnit));
        }} />
      <UnitSelect analyte={analyte} value={unit} data-testid={`unit-${analyte}`}
        onChange={u => { setText(storedShownIn(analyte, value, storedUnit, u)); chooseUnit(u); }} />
    </>
  );
};
