/**
 * Edits any part of the website from its schema (content/schema.ts): text,
 * longer text, on/off, a choice, a picture or video, a list of short lines,
 * or a list of items (services, steps, FAQs, gallery ...) that can be added,
 * removed and moved up and down.
 */
import { useId } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { Field, MediaRef } from '../../content/schema';
import { emptyValue } from '../../content/merge';
import MediaField, { editBtn } from './MediaField';

type Obj = Record<string, unknown>;
const inputCls = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base disabled:bg-gray-50';
const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40';

function move<T>(a: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= a.length) return a;
  const b = a.slice();
  [b[i], b[j]] = [b[j], b[i]];
  return b;
}

function Counter({ n, max }: { n: number; max: number }) {
  return <span className={`text-xs ${n > max ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>{n}/{max}</span>;
}

function OneField({ f, value, onChange, disabled, testId }: { f: Field; value: unknown; onChange: (v: unknown) => void; disabled: boolean; testId: string }) {
  const id = useId();
  switch (f.type) {
    case 'text': {
      const v = typeof value === 'string' ? value : '';
      return (
        <div>
          <div className="flex items-baseline justify-between gap-2"><label htmlFor={id} className="text-sm font-medium text-gray-800">{f.label}</label><Counter n={v.length} max={f.max} /></div>
          <input id={id} className={inputCls} value={v} placeholder={f.placeholder} disabled={disabled} maxLength={f.max + 50}
            type={f.format === 'email' ? 'email' : f.format === 'phone' ? 'tel' : f.format === 'url' ? 'url' : 'text'}
            inputMode={f.format === 'phone' ? 'tel' : f.format === 'email' ? 'email' : undefined}
            onChange={e => onChange(e.target.value)} data-testid={testId} />
          {f.help && <p className="mt-0.5 text-xs text-gray-500">{f.help}</p>}
        </div>
      );
    }
    case 'textarea': {
      const v = typeof value === 'string' ? value : '';
      return (
        <div>
          <div className="flex items-baseline justify-between gap-2"><label htmlFor={id} className="text-sm font-medium text-gray-800">{f.label}</label><Counter n={v.length} max={f.max} /></div>
          <textarea id={id} className={inputCls} rows={f.rows ?? 3} value={v} placeholder={f.placeholder} disabled={disabled} maxLength={f.max + 200} onChange={e => onChange(e.target.value)} data-testid={testId} />
          {f.help && <p className="mt-0.5 text-xs text-gray-500">{f.help}</p>}
        </div>
      );
    }
    case 'toggle':
      return (
        <label className="flex items-center gap-3 min-h-[44px]">
          <input type="checkbox" className="h-5 w-5" checked={value !== false} disabled={disabled} onChange={e => onChange(e.target.checked)} data-testid={testId} />
          <span className="text-sm font-medium text-gray-800">{f.label}</span>
        </label>
      );
    case 'select':
      return (
        <div>
          <label htmlFor={id} className="text-sm font-medium text-gray-800">{f.label}</label>
          <select id={id} className={inputCls} value={typeof value === 'string' ? value : ''} disabled={disabled} onChange={e => onChange(e.target.value)} data-testid={testId}>
            {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      );
    case 'media':
      return <MediaField label={f.label} help={f.help} kind={f.accept} value={(value as MediaRef | null) ?? null} onChange={onChange} testId={testId} />;
    case 'strings': {
      const a = Array.isArray(value) ? (value as string[]) : [];
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-gray-800">{f.label}</legend>
          {a.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <input className={inputCls} value={s} disabled={disabled} aria-label={`${f.itemLabel ?? 'Item'} ${i + 1}`} maxLength={f.itemMax + 20}
                onChange={e => onChange(a.map((x, j) => (j === i ? e.target.value : x)))} data-testid={`${testId}-${i}`} />
              <button type="button" className={iconBtn} disabled={disabled || i === 0} onClick={() => onChange(move(a, i, -1))} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
              <button type="button" className={iconBtn} disabled={disabled || i === a.length - 1} onClick={() => onChange(move(a, i, 1))} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
              <button type="button" className={iconBtn} disabled={disabled} onClick={() => onChange(a.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          {a.length < f.maxItems && <button type="button" className={editBtn} disabled={disabled} onClick={() => onChange([...a, ''])}><Plus className="h-4 w-4" aria-hidden="true" />Add {(f.itemLabel ?? 'item').toLowerCase()}</button>}
          {f.help && <p className="text-xs text-gray-500">{f.help}</p>}
        </fieldset>
      );
    }
    case 'list': {
      const a = Array.isArray(value) ? (value as Obj[]) : [];
      const blank = () => Object.fromEntries(f.fields.map(sf => [sf.key, emptyValue(sf)]));
      return (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-gray-800">{f.label} <span className="text-gray-400 font-normal">({a.length}/{f.maxItems})</span></legend>
          {a.map((item, i) => (
            <div key={i} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 space-y-3" data-testid={`${testId}-${i}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-700">{f.itemLabel} {i + 1}</p>
                <div className="flex gap-1.5">
                  <button type="button" className={iconBtn} disabled={disabled || i === 0} onClick={() => onChange(move(a, i, -1))} aria-label={`Move ${f.itemLabel} ${i + 1} up`}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" className={iconBtn} disabled={disabled || i === a.length - 1} onClick={() => onChange(move(a, i, 1))} aria-label={`Move ${f.itemLabel} ${i + 1} down`}><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" className={iconBtn} disabled={disabled} onClick={() => { if (window.confirm(`Remove ${f.itemLabel.toLowerCase()} ${i + 1}?`)) onChange(a.filter((_, j) => j !== i)); }} aria-label={`Remove ${f.itemLabel} ${i + 1}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              <FieldsEditor fields={f.fields} value={item} onChange={v => onChange(a.map((x, j) => (j === i ? v : x)))} disabled={disabled} testId={`${testId}-${i}`} />
            </div>
          ))}
          {a.length < f.maxItems && <button type="button" className={editBtn} disabled={disabled} onClick={() => onChange([...a, blank()])} data-testid={`${testId}-add`}><Plus className="h-4 w-4" aria-hidden="true" />Add {f.itemLabel.toLowerCase()}</button>}
          {f.help && <p className="text-xs text-gray-500">{f.help}</p>}
        </fieldset>
      );
    }
  }
}

export default function FieldsEditor({ fields, value, onChange, disabled, testId }: { fields: Field[]; value: Obj; onChange: (v: Obj) => void; disabled: boolean; testId: string }) {
  return (
    <div className="space-y-4">
      {fields.map(f => (
        <OneField key={f.key} f={f} value={value[f.key]} disabled={disabled} testId={`${testId}-${f.key}`} onChange={v => onChange({ ...value, [f.key]: v })} />
      ))}
    </div>
  );
}
