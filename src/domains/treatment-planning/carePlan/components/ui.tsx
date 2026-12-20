import React from 'react';

export const inputCls = 'w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500';
export const btnCls = 'inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';
export const primaryBtnCls = 'inline-flex items-center gap-1 rounded-md bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-700 disabled:opacity-50';

export function Field({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-0.5 block text-[11px] font-medium text-gray-600">{label}</span>
      {children}
    </label>
  );
}

export function SectionCard({ title, hint, count, children, testId }: { title: string; hint?: string; count?: number; children: React.ReactNode; testId?: string }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4" data-testid={testId}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-900">{title}{count ? <span className="ml-1.5 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">{count}</span> : null}</h2>
      </div>
      {hint && <p className="mb-2 text-xs text-gray-500">{hint}</p>}
      <div className="space-y-2">{children}</div>
    </section>
  );
}

/** A toggle chip (several can be on). */
export function Chip({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testId}
      className={`rounded-full border px-2.5 py-1 text-xs transition ${on ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-primary-400'}`}>
      {children}
    </button>
  );
}

export function Select({ value, onChange, options, label, placeholder = '— select —', testId }: {
  value: string; onChange: (v: string) => void; options: readonly { id: string; label: string }[]; label: string; placeholder?: string | null; testId?: string;
}) {
  const known = options.some(o => o.id === value);
  return (
    <select className={inputCls} aria-label={label} value={value} onChange={e => onChange(e.target.value)} data-testid={testId}>
      {placeholder !== null && <option value="">{placeholder}</option>}
      {value && !known && <option value={value}>{value}</option>}
      {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

export const asOptions = (xs: readonly string[]) => xs.map(x => ({ id: x, label: x }));
