/**
 * A small unit selector for a value box, and the hook that remembers the
 * chosen unit per analyte on this device (src/utils/units/preferences).
 *
 * Pattern for a calculator input:
 *
 *   const [unit, setUnit] = useAnalyteUnit('creatinine');
 *   <input value={text} onChange={…} />
 *   <UnitSelect analyte="creatinine" value={unit}
 *     onChange={u => { setText(t => convertText('creatinine', t, unit, u)); setUnit(u); }} />
 *   …formula(convertUnit('creatinine', parseFloat(text), unit, 'mg/dL'))
 *
 * The typed number moves with the unit (so it keeps its meaning), and the
 * formula always receives the unit it was written for.
 */
import { useCallback, useState } from 'react';
import {
  ANALYTE_UNITS, convertText, preferredUnit, setPreferredUnit, textInUnit, unitsOf, type AnalyteId,
} from '../../utils/units';

/**
 * The remembered unit for an analyte, and a setter that remembers a new choice.
 * The unit is read once: a box keeps its unit until the clinician changes it
 * there, so a choice made in another box never reinterprets a number already
 * typed in this one.
 */
export function useAnalyteUnit(analyte: AnalyteId): [string, (unit: string) => void] {
  const [unit, setUnit] = useState(() => preferredUnit(analyte));
  const choose = useCallback((u: string) => {
    setUnit(u);
    setPreferredUnit(analyte, u);
  }, [analyte]);
  return [unit, choose];
}

/**
 * A typed value with its unit, for a calculator whose formula takes
 * `nativeUnit`. `native` is the typed text in that unit (exactly the typed
 * text when the units match); switching the unit moves the typed number.
 * `initialNative` (e.g. the patient's weight in kg) is shown in the chosen unit.
 */
export function useUnitValue(analyte: AnalyteId, nativeUnit: string, initialNative = '') {
  const [unit, chooseUnit] = useAnalyteUnit(analyte);
  const [text, setText] = useState(() => convertText(analyte, initialNative, nativeUnit, unit));
  const changeUnit = useCallback((u: string) => {
    setText(t => convertText(analyte, t, unit, u));
    chooseUnit(u);
  }, [analyte, unit, chooseUnit]);
  return { text, setText, unit, changeUnit, native: textInUnit(analyte, text, unit, nativeUnit) };
}

interface Props {
  analyte: AnalyteId;
  value: string;
  onChange: (unit: string) => void;
  className?: string;
  /** Remember the choice as this device's default for the analyte (default true). */
  remember?: boolean;
  disabled?: boolean;
  'data-testid'?: string;
}

export default function UnitSelect({ analyte, value, onChange, className, remember = true, disabled, ...rest }: Props) {
  const def = ANALYTE_UNITS[analyte];
  return (
    <select
      aria-label={`${def.label} unit`}
      value={value}
      disabled={disabled}
      data-testid={rest['data-testid'] ?? `unit-${analyte}`}
      onChange={e => {
        const u = e.target.value;
        if (remember) setPreferredUnit(analyte, u);
        onChange(u);
      }}
      className={className ?? 'shrink-0 border border-gray-300 rounded-md bg-white px-1 py-1 text-xs text-gray-700'}
    >
      {unitsOf(analyte).map(u => (
        <option key={u} value={u} title={def.units.find(x => x.id === u)?.note}>{u}</option>
      ))}
    </select>
  );
}

/**
 * A number box bound to a STORED value (in the unit its store has always kept:
 * the analyte's canonical unit unless `storedUnit` says otherwise), typed in the
 * unit the clinician chooses. In the stored unit it behaves exactly like a
 * plain number box; in another unit each keystroke is converted.
 * When the stored value changes from elsewhere, the box shows it in its unit.
 */
export function UnitValueInput({
  analyte, value, onChange, className, selectClassName, storedUnit,
}: {
  analyte: AnalyteId;
  /** The stored value (null / undefined: empty). */
  value: number | null | undefined;
  /** The value in the stored unit, or null when the box is emptied. */
  onChange: (stored: number | null) => void;
  /** The unit the store keeps (default: the analyte's canonical unit). Never reinterpreted. */
  storedUnit?: string;
  className?: string;
  selectClassName?: string;
}) {
  const [unit, chooseUnit] = useAnalyteUnit(analyte);
  const canonical = storedUnit ?? ANALYTE_UNITS[analyte].canonical;
  const shown = (v: number | null | undefined, u: string) => (v == null || !Number.isFinite(v) ? '' : convertText(analyte, String(v), canonical, u));
  const [text, setText] = useState(() => shown(value, unit));
  const typed = text.trim() === '' ? null : parseFloat(textInUnit(analyte, text, unit, canonical));
  // Stored value changed elsewhere (record value restored, another input): show it.
  const inSync = (typed == null && value == null) || (typed != null && value != null && Math.abs(typed - value) < 1e-9);
  const display = inSync ? text : shown(value, unit);
  return (
    <>
      <input
        type="number" inputMode="decimal" step="any" className={className} value={unit === canonical ? (value ?? '') : display}
        onChange={e => {
          const t = e.target.value;
          setText(t);
          if (t === '') { onChange(null); return; }
          onChange(unit === canonical ? Number(t) : parseFloat(textInUnit(analyte, t, unit, canonical)));
        }}
      />
      <UnitSelect analyte={analyte} value={unit} className={selectClassName}
        onChange={u => { setText(shown(value, u)); chooseUnit(u); }} />
    </>
  );
}
