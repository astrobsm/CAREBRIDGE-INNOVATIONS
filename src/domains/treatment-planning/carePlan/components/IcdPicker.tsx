/**
 * Diagnosis search over the full ICD-10-CM list (owner decision 19 Dec
 * 2026). The list loads the first time the box is used; until then, and if it
 * cannot load, the diagnosis can still be typed in without a code.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { loadIcd10cm, searchIcd, type IcdEntry, type IcdIndex } from '../../../../data/icd10cm/icd10cm';
import { inputCls } from './ui';

export function IcdPicker({ onPick }: { onPick: (e: { code: string; title: string }) => void }) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState<IcdIndex | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [debounced, setDebounced] = useState('');
  const started = useRef(false);

  const start = () => {
    if (started.current) return;
    started.current = true;
    setState('loading');
    loadIcd10cm().then(i => { setIndex(i); setState('idle'); }, () => setState('failed'));
  };
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 180); return () => clearTimeout(t); }, [q]);
  const hits: IcdEntry[] = useMemo(() => (index && debounced.trim().length >= 2 ? searchIcd(index, debounced, 40) : []), [index, debounced]);

  const pick = (code: string, title: string) => { onPick({ code, title }); setQ(''); setDebounced(''); };

  return (
    <div className="space-y-1.5" data-testid="cp-icd">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-gray-400" />
        <input className={`${inputCls} pl-8`} value={q} onFocus={start} onChange={e => { start(); setQ(e.target.value); }}
          placeholder="Search ICD-10 by words or code (e.g. sacral pressure ulcer stage 4, L89.15)" aria-label="Search ICD-10" data-testid="cp-icd-search" />
      </div>
      {state === 'loading' && <p className="text-xs text-gray-500">Loading the ICD-10 list…</p>}
      {state === 'failed' && <p className="text-xs text-amber-700">The ICD-10 list did not load. You can still add the diagnosis as typed.</p>}
      {q.trim().length >= 2 && (
        <div className="max-h-72 overflow-y-auto rounded-md border border-gray-200" role="listbox" aria-label="ICD-10 results">
          {hits.map(h => (
            <button key={h.code} type="button" role="option" aria-selected={false} onClick={() => pick(h.code, h.title)} data-testid="cp-icd-hit"
              className="flex w-full items-start gap-2 border-b border-gray-100 px-2.5 py-1.5 text-left text-sm last:border-b-0 hover:bg-primary-50">
              <span className="w-16 shrink-0 font-mono text-xs font-semibold text-primary-700">{h.code}</span>
              <span className="min-w-0 flex-1">{h.title}{!h.billable && <span className="ml-1 text-[11px] text-gray-500">(category: a more specific code may fit)</span>}</span>
            </button>
          ))}
          {index && debounced === q && !hits.length && <p className="px-2.5 py-1.5 text-xs text-gray-500">No ICD-10 match.</p>}
          <button type="button" onClick={() => pick('', q.trim())} data-testid="cp-icd-free"
            className="w-full px-2.5 py-1.5 text-left text-xs font-medium text-gray-700 hover:bg-gray-50">
            + Add "{q.trim()}" as typed (no code)
          </button>
        </div>
      )}
      {index && <p className="text-[11px] text-gray-400">ICD-10-CM FY{index.year} (CDC / NCHS), {index.entries.length.toLocaleString()} codes.</p>}
    </div>
  );
}
