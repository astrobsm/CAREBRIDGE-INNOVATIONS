/**
 * Small pieces shared by the manual plan builder and the medicine picker
 * (the procedure review uses the picker too): labelled fields, the
 * pick-or-type dropdown, the preview, the duplicate warning, the add button.
 */
import React, { useState } from 'react';
import type { PlanLine } from '../types';

export const OTHER = '__other__';
export const SHORT: Record<string, string> = { protocol: 'Protocol', template: 'Template', guideline: 'Guideline', engine: 'Nutrition engine', clerking: 'Clerking', ai: 'Assisted draft', clinician: 'Clinician' };

export const inputCls = 'w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white';
export const Label: React.FC<{ text: string; children: React.ReactNode }> = ({ text, children }) => (
  <label className="block text-xs text-gray-700 space-y-0.5"><span className="font-medium">{text}</span>{children}</label>
);

/** A dropdown with the catalogue's options and "Other…", which opens a text box. */
export const PickOrOther: React.FC<{
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; group?: string }[]; placeholder?: string; testId?: string;
}> = ({ label, value, onChange, options, placeholder, testId }) => {
  const known = options.some(o => o.value === value);
  const [other, setOther] = useState(!!value && !known);
  const groups = [...new Set(options.map(o => o.group ?? ''))];
  return (
    <Label text={label}>
      <select className={inputCls} value={other ? OTHER : value} data-testid={testId}
        onChange={e => { if (e.target.value === OTHER) { setOther(true); onChange(''); } else { setOther(false); onChange(e.target.value); } }}>
        <option value="">{placeholder ?? 'Choose…'}</option>
        {groups.map(g => {
          const opts = options.filter(o => (o.group ?? '') === g).map(o => <option key={o.value} value={o.value}>{o.label}</option>);
          return g ? <optgroup key={g} label={g}>{opts}</optgroup> : <React.Fragment key="_">{opts}</React.Fragment>;
        })}
        <option value={OTHER}>Other…</option>
      </select>
      {other && <input className={inputCls} autoFocus value={value} onChange={e => onChange(e.target.value)} placeholder={`Type the ${label.toLowerCase()}`} />}
    </Label>
  );
};

export const Dups: React.FC<{ lines: PlanLine[] }> = ({ lines }) => lines.length ? (
  <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900" data-testid="manual-duplicate">
    <p className="font-semibold">Already in the plan:</p>
    <ul className="list-disc pl-4">{lines.map(l => <li key={l.id}>{l.text} <span className="text-amber-700">({SHORT[l.source.kind]}{l.withheld ? `, not recommended: ${l.withheld}` : ''})</span></li>)}</ul>
  </div>
) : null;

export const Preview: React.FC<{ line: PlanLine | null }> = ({ line }) => line ? (
  <div className="rounded-lg bg-gray-50 border p-2 text-[11px] space-y-0.5" data-testid="manual-preview">
    <p><span className="font-semibold text-gray-700">Plan line:</span> {line.text}</p>
    {line.medication?.weightBasis && <p className="text-indigo-700">Dose basis: {line.medication.weightBasis}</p>}
    {line.medication?.cautions.length ? <p className="text-amber-800">⚠ {line.medication.cautions.join(' ')}</p> : null}
    <p><span className="font-semibold text-gray-700">Patient copy:</span> {line.patient ?? <em className="text-gray-500">not printed on the patient copy</em>}</p>
  </div>
) : null;

export const AddButton: React.FC<{ onClick: () => void; disabled?: boolean; dup?: boolean; children: React.ReactNode; testId?: string }> = ({ onClick, disabled, dup, children, testId }) => (
  <button type="button" onClick={onClick} disabled={disabled} data-testid={testId}
    className={`w-full sm:w-auto px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-40 ${dup ? 'bg-amber-600' : 'bg-indigo-600'}`}>
    {dup ? 'Add anyway' : children}
  </button>
);
