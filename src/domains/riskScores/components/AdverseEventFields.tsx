/**
 * The side effect / reaction capture: quick picks (the medicine's common and
 * serious side effects from the drug database, or the intervention's usual
 * reactions), free text, severity, the action taken and any treatment.
 * Controlled; used by the MAR and by the adverse events panel.
 */
import React from 'react';
import { AE_ACTIONS, AE_ACTION_LABEL, AE_SEVERITIES, AE_SEVERITY_LABEL, type AeAction, type AeSeverity } from '../records';

export interface AeFieldsValue {
  effects: string[];
  description: string;
  severity: AeSeverity;
  action: AeAction;
  treatment: string;
  /** datetime-local value. */
  onsetLocal: string;
}

export const emptyAeFields = (): AeFieldsValue => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return { effects: [], description: '', severity: 'mild', action: 'continued', treatment: '', onsetLocal: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` };
};

interface Props {
  value: AeFieldsValue;
  onChange: (v: AeFieldsValue) => void;
  common?: string[];
  serious?: string[];
}

export const AdverseEventFields: React.FC<Props> = ({ value, onChange, common = [], serious = [] }) => {
  const toggle = (e: string) => onChange({ ...value, effects: value.effects.includes(e) ? value.effects.filter(x => x !== e) : [...value.effects, e] });
  const chip = (e: string, danger?: boolean) => (
    <button key={e} type="button" onClick={() => toggle(e)} aria-pressed={value.effects.includes(e)}
      className={`px-2 py-0.5 rounded-full border text-[11px] ${value.effects.includes(e) ? (danger ? 'bg-red-600 text-white border-red-600' : 'bg-amber-600 text-white border-amber-600') : danger ? 'border-red-300 text-red-700' : 'border-gray-300 text-gray-700'}`}>
      {e}
    </button>
  );
  const severe = value.severity === 'severe' || value.severity === 'life_threatening';
  return (
    <div className="space-y-2" data-testid="adverse-event-fields">
      {(common.length > 0 || serious.length > 0) && (
        <div className="space-y-1">
          {common.length > 0 && <div className="flex flex-wrap gap-1">{common.slice(0, 14).map(e => chip(e))}</div>}
          {serious.length > 0 && <div className="flex flex-wrap gap-1"><span className="text-[10px] text-red-700 self-center">Serious:</span>{serious.slice(0, 10).map(e => chip(e, true))}</div>}
        </div>
      )}
      <textarea rows={2} className="input text-sm" placeholder="Describe what happened (e.g. generalised itchy rash 20 minutes after the dose)"
        value={value.description} onChange={e => onChange({ ...value, description: e.target.value })} />
      <div className="grid sm:grid-cols-3 gap-2">
        <label className="text-xs text-gray-700">Severity
          <select className="input text-sm" value={value.severity} onChange={e => onChange({ ...value, severity: e.target.value as AeSeverity })}>
            {AE_SEVERITIES.map(s => <option key={s} value={s}>{AE_SEVERITY_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-700">Action taken
          <select className="input text-sm" value={value.action} onChange={e => onChange({ ...value, action: e.target.value as AeAction })}>
            {AE_ACTIONS.map(a => <option key={a} value={a}>{AE_ACTION_LABEL[a]}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-700">Started
          <input type="datetime-local" className="input text-sm" value={value.onsetLocal} onChange={e => onChange({ ...value, onsetLocal: e.target.value })} />
        </label>
      </div>
      <input className="input text-sm" placeholder="Treatment given (e.g. chlorphenamine 4 mg oral)" value={value.treatment} onChange={e => onChange({ ...value, treatment: e.target.value })} />
      {severe && <p className="text-xs text-red-800 bg-red-50 rounded px-2 py-1">⚠ Severe reaction: tell the doctor now. It is flagged on the ward round and Today until a doctor confirms it.</p>}
    </div>
  );
};

export default AdverseEventFields;
