/**
 * The assessment form: the measurements (filled by tracing or typed), then
 * the bedside clinical assessment and the description.
 *
 * Moved out of CaptureAssessmentModal unchanged, so the single assessment and
 * the batch flow ("Measure several wounds") record exactly the same fields.
 * `onChange` receives an updater; the caller marks the form as edited.
 */

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { tissuePercentTotal, tissueTotalWarning } from '../../../services/guidedTrace';
import {
  INFECTION_SIGNS,
  type ExudateAmount, type ExudateType, type TissueType, type WoundAssessment,
} from '../monitorTypes';
import { Chip, Field, NumField } from './monitorUi';
import { WOUND_TISSUE_FIELDS } from '../tissueFields';
import { DressingQuickPicks } from './DressingQuickPicks';

const TISSUE_TYPES: TissueType[] = ['epithelial', 'granulation', 'slough', 'necrotic', 'eschar'];
const EXUDATE_AMOUNTS: ExudateAmount[] = ['none', 'light', 'moderate', 'heavy'];
const EXUDATE_TYPES: ExudateType[] = ['serous', 'sanguineous', 'serosanguineous', 'purulent'];

type Form = Partial<WoundAssessment>;

export const AssessmentFieldsForm: React.FC<{
  m: Form;
  onChange: (update: (prev: Form) => Form) => void;
}> = ({ m, onChange }) => {
  const setField = (k: keyof WoundAssessment, v: string) => {
    onChange(prev => ({ ...prev, [k]: v === '' ? undefined : Number(v) }));
  };

  /** Set a non-numeric field. */
  const setValue = <K extends keyof WoundAssessment>(k: K, v: WoundAssessment[K]) => {
    onChange(prev => ({ ...prev, [k]: v }));
  };

  /** Toggle membership of one of the multi-select clinical lists. */
  const toggleIn = (k: 'tissueTypes' | 'infectionSigns', value: string) => {
    onChange(prev => {
      const current = (prev[k] as string[] | undefined) ?? [];
      const next = current.includes(value)
        ? current.filter(x => x !== value)
        : [...current, value];
      return { ...prev, [k]: next.length ? next : undefined };
    });
  };

  return (
    <>
      {/* Editable measurements (shared by every mode) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <NumField label="Length (cm)" value={m.lengthCm} onChange={v => setField('lengthCm', v)} />
        <NumField label="Width (cm)" value={m.widthCm} onChange={v => setField('widthCm', v)} />
        <NumField label="Area (cm²) *" value={m.areaCm2} onChange={v => setField('areaCm2', v)} />
        <NumField label="Perimeter (cm)" value={m.perimeterCm} onChange={v => setField('perimeterCm', v)} />
        {WOUND_TISSUE_FIELDS.map(t => (
          <NumField key={t.field} label={`${t.label} %`} value={m[t.field]} onChange={v => setField(t.field, v)} />
        ))}
      </div>
      {tissueTotalWarning(tissuePercentTotal(m)) && (
        <p className="-mt-2 mb-4 text-xs text-amber-700 flex gap-1.5" role="alert">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
          {tissueTotalWarning(tissuePercentTotal(m))}
        </p>
      )}

      {/* ── Bedside clinical assessment (merged in from the Wounds module) ── */}
      <div className="border-t pt-4 mb-4">
        <h4 className="text-sm font-semibold text-gray-800 mb-3">Clinical assessment</h4>

        <div className="mb-3">
          <span className="text-xs font-medium text-gray-600 mb-1.5 block">Tissue types present</span>
          <div className="flex flex-wrap gap-1.5">
            {TISSUE_TYPES.map(t => (
              <Chip key={t} active={!!m.tissueTypes?.includes(t)} onClick={() => toggleIn('tissueTypes', t)}>
                {t}
              </Chip>
            ))}
          </div>
        </div>

        {/* Foreign body: a tick-box finding with what it is (owner's choice, 16 Dec 2026). */}
        <div className="mb-3">
          <label className="inline-flex items-center gap-2 text-sm text-gray-800">
            <input
              type="checkbox"
              checked={!!m.foreignBody}
              onChange={e => onChange(prev => ({
                ...prev,
                foreignBody: e.target.checked || undefined,
                foreignBodyNote: e.target.checked ? prev.foreignBodyNote : undefined,
              }))}
              data-testid="foreign-body"
            />
            Foreign body in the wound
          </label>
          {m.foreignBody && (
            <input
              type="text"
              value={m.foreignBodyNote ?? ''}
              onChange={e => setValue('foreignBodyNote', e.target.value || undefined)}
              placeholder="What it is, e.g. retained suture, gravel, dressing fibre"
              className="mt-1.5 w-full border rounded-lg px-3 py-2 text-sm"
              data-testid="foreign-body-note"
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 mb-3">
          <Field label="Exudate amount">
            <select
              value={m.exudateAmount || ''}
              onChange={e => setValue('exudateAmount', (e.target.value || undefined) as ExudateAmount | undefined)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            >
              <option value="">Not recorded</option>
              {EXUDATE_AMOUNTS.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Exudate type">
            <select
              value={m.exudateType || ''}
              onChange={e => setValue('exudateType', (e.target.value || undefined) as ExudateType | undefined)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            >
              <option value="">Not recorded</option>
              {EXUDATE_TYPES.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-3">
          <Field label={`Pain score — ${m.painLevel ?? 0}/10`}>
            <input
              type="range" min={0} max={10} step={1}
              value={m.painLevel ?? 0}
              onChange={e => setValue('painLevel', Number(e.target.value))}
              className="w-full"
            />
          </Field>
          <label className="flex items-end gap-2 pb-2">
            <input
              type="checkbox" checked={!!m.odor}
              onChange={e => setValue('odor', e.target.checked)}
              className="w-4 h-4 rounded border-gray-300"
            />
            <span className="text-sm text-gray-700">Malodour present</span>
          </label>
        </div>

        <div className="mb-3">
          <span className="text-xs font-medium text-gray-600 mb-1.5 block">Signs of infection</span>
          <div className="flex flex-wrap gap-1.5">
            {INFECTION_SIGNS.map(s => (
              <Chip key={s} tone="red" active={!!m.infectionSigns?.includes(s)} onClick={() => toggleIn('infectionSigns', s)}>
                {s}
              </Chip>
            ))}
          </div>
        </div>

        <Field label="Peri-wound skin">
          <input
            value={m.periWoundCondition || ''}
            onChange={e => setValue('periWoundCondition', e.target.value || undefined)}
            className="w-full border rounded-lg px-3 py-2 text-sm"
            placeholder="Intact / macerated / erythematous / excoriated…"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3 mt-3">
          <Field label="Dressing in use">
            <input
              value={m.dressingType || ''}
              onChange={e => setValue('dressingType', e.target.value || undefined)}
              className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Tap the unit formulary below, or type"
            />
          </Field>
          <Field label="Change frequency">
            <input
              value={m.dressingFrequency || ''}
              onChange={e => setValue('dressingFrequency', e.target.value || undefined)}
              className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="e.g. Daily"
            />
          </Field>
        </div>
        <DressingQuickPicks m={m} value={m.dressingType} onPick={v => setValue('dressingType', v)} />
      </div>

      <Field label="Clinical description (optional)">
        <textarea
          value={m.clinicalDescription || ''}
          onChange={e => { const v = e.target.value; onChange(prev => ({ ...prev, clinicalDescription: v })); }}
          rows={2} className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Wound bed, edges, exudate, periwound skin…"
        />
      </Field>
    </>
  );
};

export default AssessmentFieldsForm;
