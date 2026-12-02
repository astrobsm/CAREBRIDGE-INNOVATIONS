/**
 * Classify a wound: Acute or Chronic first, then the wound type from the list
 * for that choice (src/data/woundClassification.ts). Used by every module that
 * classifies a wound, so the same wound is described the same way everywhere.
 *
 * Switching between Acute and Chronic clears a type that belongs to the other
 * list; a typed "Other" description is kept.
 */
import { useId } from 'react';
import GroupedSelect from './GroupedSelect';
import {
  WOUND_CHRONICITIES, chronicityOf, woundTypesFor, type WoundChronicity,
} from '../../data/woundClassification';

export interface WoundClassificationPickerProps {
  chronicity: WoundChronicity | '' | undefined;
  woundType: string | undefined;
  onChange: (next: { chronicity: WoundChronicity; woundType: string }) => void;
  /** Field labels. */
  classLabel?: string;
  typeLabel?: string;
  required?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

export default function WoundClassificationPicker({
  chronicity, woundType, onChange,
  classLabel = 'Classification', typeLabel = 'Wound type',
  required, compact, disabled,
}: WoundClassificationPickerProps) {
  const id = useId();
  // An older record has a type but no chronicity: read it from the type.
  const current: WoundChronicity | '' = chronicity || chronicityOf(woundType) || '';
  const type = woundType ?? '';

  const pick = (c: WoundChronicity) => {
    if (c === current) return;
    const belongs = chronicityOf(type);
    // Keep free text (unknown chronicity); drop a listed type from the other list.
    onChange({ chronicity: c, woundType: belongs && belongs !== c ? '' : type });
  };

  const labelCls = compact ? 'text-xs text-gray-500' : 'block text-sm font-medium text-gray-700 mb-1';
  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div>
        <span id={`${id}-class`} className={labelCls}>{classLabel}{required ? ' *' : ''}</span>
        <div role="radiogroup" aria-labelledby={`${id}-class`} className="grid grid-cols-2 gap-2 mt-1">
          {WOUND_CHRONICITIES.map(c => {
            const on = current === c.value;
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                title={c.hint}
                onClick={() => pick(c.value)}
                className={`rounded-lg border px-3 ${compact ? 'py-1.5 text-sm' : 'py-2 text-sm'} font-medium transition-colors ${
                  on
                    ? c.value === 'acute' ? 'border-orange-600 bg-orange-600 text-white shadow-sm' : 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                } disabled:opacity-50`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        {!compact && current && (
          <p className="mt-1 text-xs text-gray-500">{WOUND_CHRONICITIES.find(c => c.value === current)?.hint}</p>
        )}
      </div>
      <div>
        <label htmlFor={`${id}-type`} className={labelCls}>{typeLabel}{required ? ' *' : ''}</label>
        {current ? (
          <GroupedSelect
            id={`${id}-type`}
            value={type}
            onChange={v => onChange({ chronicity: current, woundType: v })}
            groups={woundTypesFor(current)}
            placeholder={current === 'acute' ? 'Select the acute wound type…' : 'Select the chronic wound type…'}
            otherPlaceholder="Describe the wound type"
            disabled={disabled}
          />
        ) : (
          <p className="text-sm text-gray-500 border border-dashed rounded-lg px-3 py-2">Choose Acute or Chronic first.</p>
        )}
      </div>
    </div>
  );
}
