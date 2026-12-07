/**
 * The storage-free core of <UnitNumberField>: a number box plus a unit
 * selector, with the unit held by the caller. It imports only the pure units
 * table (no localStorage), so a page that must not write storage — the public
 * home-care visit log — can use it with the unit kept in component state
 * (<LocalUnitNumberField>).
 *
 * In the stored unit the box is the form's own box: the typed text reaches the
 * form unchanged and the value is shown as the form holds it. In another unit
 * each keystroke is converted to the stored unit (unrounded, 12 significant
 * figures). A value already held is shown converted, never reinterpreted.
 */
import { useState } from 'react';
import { ANALYTE_UNITS, convertText, textInUnit, unitDef, unitsOf, type AnalyteId } from '../../utils/units/analytes';

/** The typed text in `unit` as text in the stored unit. Exactly the typed text in the stored unit. */
export function storedTextOf(analyte: AnalyteId, typed: string, unit: string, storedUnit: string): string {
  return textInUnit(analyte, typed, unit, storedUnit);
}

/** A stored value shown in `unit` (at that unit's decimals); '' for empty / NaN. */
export function shownTextOf(analyte: AnalyteId, stored: string | number | null | undefined, unit: string, storedUnit: string): string {
  if (stored == null || (typeof stored === 'number' && !Number.isFinite(stored))) return '';
  return convertText(analyte, String(stored), storedUnit, unit);
}

const blank = (v: string | number | null | undefined) => v == null || (typeof v === 'number' && !Number.isFinite(v));

const sameValue = (a: string, b: string | number | null | undefined): boolean => {
  const bt = blank(b) ? '' : String(b).trim();
  const at = a.trim();
  if (at === '' || bt === '') return at === bt;
  const x = parseFloat(at), y = parseFloat(bt);
  return Number.isFinite(x) && Number.isFinite(y) ? Math.abs(x - y) < 1e-9 : at === bt;
};

export interface UnitNumberProps {
  analyte: AnalyteId;
  /** The value as the form holds it, in the stored unit. */
  value: string | number | null | undefined;
  /** The typed text, in the stored unit (exactly the typed text when the stored unit is chosen). */
  onChange: (storedText: string) => void;
  /** The unit the store has always kept (never reinterpreted). */
  storedUnit: string;
  className?: string;
  selectClassName?: string;
  placeholder?: string;
  step?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  /** A plain text box (inputMode decimal), for a form whose box was text, not type="number". */
  textInput?: boolean;
  'data-testid'?: string;
}

export function UnitNumberInput({
  analyte, value, onChange, storedUnit, unit, onUnitChange, className, selectClassName, placeholder, step, id, required, disabled, textInput, ...rest
}: UnitNumberProps & { unit: string; onUnitChange: (unit: string) => void }) {
  const stored = unitDef(analyte, storedUnit)?.id ?? storedUnit;
  const inStored = unitDef(analyte, unit) === unitDef(analyte, stored);
  const [text, setText] = useState(() => shownTextOf(analyte, value, unit, stored));
  // The stored value changed elsewhere (form reset, prefill): show it in this unit.
  const display = inStored
    ? (blank(value) ? '' : value!)
    : (sameValue(storedTextOf(analyte, text, unit, stored), value) ? text : shownTextOf(analyte, value, unit, stored));
  const def = ANALYTE_UNITS[analyte];
  return (
    <div className="flex items-center gap-1">
      <input
        type={textInput ? 'text' : 'number'}
        inputMode="decimal"
        id={id}
        required={required}
        disabled={disabled}
        step={textInput ? undefined : inStored ? step : 'any'}
        placeholder={inStored ? placeholder : undefined}
        className={className}
        data-testid={rest['data-testid']}
        value={display}
        onChange={e => {
          const t = e.target.value;
          setText(t);
          onChange(inStored ? t : storedTextOf(analyte, t, unit, stored));
        }}
      />
      <select
        aria-label={`${def.label} unit`}
        value={unitDef(analyte, unit)?.id ?? unit}
        disabled={disabled}
        data-testid={rest['data-testid'] ? `${rest['data-testid']}-unit` : `unit-${analyte}`}
        onChange={e => { const u = e.target.value; setText(shownTextOf(analyte, value, u, stored)); onUnitChange(u); }}
        className={selectClassName ?? 'shrink-0 border border-gray-300 rounded-md bg-white px-1 py-1 text-xs text-gray-700'}
      >
        {unitsOf(analyte).map(u => (
          <option key={u} value={u} title={def.units.find(x => x.id === u)?.note}>{u}</option>
        ))}
      </select>
    </div>
  );
}

/** The box with its unit kept only while the page is open (starts in the stored unit; nothing written to storage). */
export function LocalUnitNumberField(props: UnitNumberProps) {
  const [unit, setUnit] = useState(() => unitDef(props.analyte, props.storedUnit)?.id ?? props.storedUnit);
  return <UnitNumberInput {...props} unit={unit} onUnitChange={setUnit} />;
}
