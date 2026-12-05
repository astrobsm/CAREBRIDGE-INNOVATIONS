/** Small phone-first form pieces shared by the home-care screens. */
import { useId, type ReactNode } from 'react';

export const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base disabled:bg-gray-50';
export const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50';
export const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50';

export function Text({ label, value, onChange, placeholder, type = 'text', inputMode, help, disabled, testId }: {
  label: string; value: string | undefined; onChange: (v: string) => void; placeholder?: string; type?: string;
  inputMode?: 'numeric' | 'tel' | 'decimal' | 'email' | 'text'; help?: string; disabled?: boolean; testId?: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="block">
      <span className="text-sm font-medium text-gray-800">{label}</span>
      <input id={id} className={input} type={type} inputMode={inputMode} value={value ?? ''} placeholder={placeholder} disabled={disabled}
        onChange={e => onChange(e.target.value)} data-testid={testId} />
      {help && <span className="block text-xs text-gray-500 mt-0.5">{help}</span>}
    </label>
  );
}

export function Area({ label, value, onChange, placeholder, rows = 3, help, disabled }: {
  label: string; value: string | undefined; onChange: (v: string) => void; placeholder?: string; rows?: number; help?: string; disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="block">
      <span className="text-sm font-medium text-gray-800">{label}</span>
      <textarea id={id} className={input} rows={rows} value={value ?? ''} placeholder={placeholder} disabled={disabled} onChange={e => onChange(e.target.value)} />
      {help && <span className="block text-xs text-gray-500 mt-0.5">{help}</span>}
    </label>
  );
}

/** A string list edited as one item per line. */
export function Lines({ label, value, onChange, placeholder, rows = 3, help, disabled }: {
  label: string; value: string[] | undefined; onChange: (v: string[]) => void; placeholder?: string; rows?: number; help?: string; disabled?: boolean;
}) {
  return (
    <Area label={label} rows={rows} placeholder={placeholder} disabled={disabled} help={help ?? 'One per line.'}
      value={(value ?? []).join('\n')} onChange={v => onChange(v.split('\n').map(x => x.replace(/\s+$/, '')).filter((x, i, a) => x.trim() || i === a.length - 1))} />
  );
}

/** Lines() keeps a trailing empty line while typing; strip empties before saving. */
export const cleanLines = (xs: string[] | undefined) => (xs ?? []).map(x => x.trim()).filter(Boolean);

export function Num({ label, value, onChange, help, disabled, placeholder, testId }: {
  label: string; value: number | undefined; onChange: (v: number | undefined) => void; help?: string; disabled?: boolean; placeholder?: string; testId?: string;
}) {
  return (
    <Text label={label} inputMode="decimal" value={value == null ? '' : String(value)} help={help} disabled={disabled} placeholder={placeholder} testId={testId}
      onChange={v => { const t = v.replace(/[,\s₦]/g, ''); if (!t) onChange(undefined); else if (/^\d*\.?\d*$/.test(t)) onChange(Number(t)); }} />
  );
}

export function Toggle({ checked, onChange, children, disabled, testId }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean; testId?: string }) {
  return (
    <label className="flex items-start gap-3 py-1.5 cursor-pointer">
      <input type="checkbox" className="mt-0.5 h-5 w-5 flex-none" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} data-testid={testId} />
      <span className="text-sm text-gray-800">{children}</span>
    </label>
  );
}

export function Select<T extends string>({ label, value, onChange, options, disabled }: {
  label: string; value: T | '' | undefined; onChange: (v: T) => void; options: readonly { id: T; label: string }[]; disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="block">
      <span className="text-sm font-medium text-gray-800">{label}</span>
      <select id={id} className={input} value={value ?? ''} disabled={disabled} onChange={e => onChange(e.target.value as T)}>
        <option value="">—</option>
        {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** A collapsible section of the enrolment page. */
export function Section({ title, summary, children, open, tone, id }: { title: string; summary?: ReactNode; children: ReactNode; open?: boolean; tone?: 'amber' | 'red'; id?: string }) {
  const t = tone === 'amber' ? 'border-amber-300' : tone === 'red' ? 'border-red-300' : 'border-gray-200';
  return (
    <details id={id} open={open} className={`rounded-xl border bg-white ${t}`}>
      <summary className="cursor-pointer select-none px-3 py-3 flex items-center justify-between gap-2">
        <span className="font-semibold text-gray-900">{title}</span>
        {summary && <span className="text-xs text-gray-500 text-right">{summary}</span>}
      </summary>
      <div className="px-3 pb-3 space-y-3">{children}</div>
    </details>
  );
}
