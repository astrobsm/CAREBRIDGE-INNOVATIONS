/**
 * MultiCheckSelect: a dropdown of grouped checkboxes with a search box and
 * an "Add other" box for anything not on the list. The value is a plain
 * string[] of labels (list items as the list spells them, typed items as
 * typed), so it stores exactly what the comma-separated boxes stored.
 *
 * The list opens in the page flow under the button (not a floating popover),
 * so it is never clipped inside a scrolling sheet and works on a phone. It
 * closes on a click outside, on Escape (focus returns to the button) and on
 * "Done". Native checkboxes in a fieldset per group give screen readers the
 * group name, the item and its state.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Search, X } from 'lucide-react';
import type { ConditionGroup, ConditionOption } from '../../data/conditionLists';
import { addOther, filterOptions, removeValue, splitKnownOther, summaryText, toggleValue } from './multiCheckSelectLogic';

interface Props {
  label: string;
  options: ConditionOption[];
  groups: ConditionGroup[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  otherPlaceholder?: string;
  /** Shown under the label. */
  hint?: string;
  disabled?: boolean;
  /** Tone of the chips (allergies are shown in red elsewhere in the app). */
  tone?: 'default' | 'danger';
}

export default function MultiCheckSelect({
  label, options, groups, value, onChange,
  placeholder = 'Select…', otherPlaceholder = 'Not on the list? Type it here', hint, disabled, tone = 'default',
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [other, setOther] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  const panelId = `${uid}-panel`;
  const labelId = `${uid}-label`;

  const groupLabel = useMemo(() => {
    const m = new Map(groups.map(g => [g.id, g.label]));
    return (id: string) => m.get(id) ?? id;
  }, [groups]);
  const visible = useMemo(() => filterOptions(options, query, groupLabel), [options, query, groupLabel]);
  const { other: typed } = useMemo(() => splitKnownOther(value, options), [value, options]);
  const chosen = useMemo(() => new Set(value.map(v => v.trim().toLowerCase())), [value]);

  // Close on a click outside.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open]);

  useEffect(() => { if (open) searchRef.current?.focus(); }, [open]);

  // Escape closes the list, not the dialog around it: the shared Sheet's focus
  // trap listens on document in the capture phase, so this listens on window
  // in the capture phase (which runs first) and stops the event there.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !rootRef.current?.contains(e.target as Node)) return;
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
      setQuery('');
      buttonRef.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  const close = () => { setOpen(false); setQuery(''); buttonRef.current?.focus(); };

  const submitOther = () => {
    if (!other.trim()) return;
    onChange(addOther(value, other, options));
    setOther('');
  };

  const chipClass = tone === 'danger'
    ? 'bg-red-50 text-red-700 border-red-200'
    : 'bg-emerald-50 text-emerald-800 border-emerald-200';

  return (
    <div ref={rootRef} className="relative">
      <span id={labelId} className="label">{label}</span>
      {hint && <p className="text-xs text-gray-500 -mt-1 mb-1">{hint}</p>}
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-labelledby={labelId}
        aria-describedby={`${uid}-summary`}
        onClick={() => (open ? close() : setOpen(true))}
        className="input w-full flex items-center justify-between text-left min-h-[42px]"
      >
        <span id={`${uid}-summary`} className={`truncate ${value.length ? 'text-gray-900' : 'text-gray-400'}`}>
          {summaryText(value, placeholder)}
        </span>
        {open ? <ChevronUp size={16} className="flex-shrink-0 text-gray-500" /> : <ChevronDown size={16} className="flex-shrink-0 text-gray-500" />}
      </button>

      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 mt-2" aria-label={`${label}: chosen`}>
          {value.map(v => {
            const isOther = typed.includes(v);
            return (
              <li key={v} className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border text-xs ${chipClass}`}>
                <span>{v}</span>
                {isOther && <span className="text-[10px] uppercase tracking-wide opacity-70">other</span>}
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => onChange(removeValue(value, v))}
                    className="p-0.5 rounded-full hover:bg-black/10"
                    aria-label={`Remove ${v}`}
                  >
                    <X size={12} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <div
          id={panelId}
          role="group"
          aria-labelledby={labelId}
          className="mt-2 border border-gray-200 rounded-lg bg-white shadow-sm"
          // No implicit form submission from any input in the list (checkboxes included).
          onKeyDown={e => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); }}
        >
          <div className="p-2 border-b border-gray-100">
            <label className="relative block">
              <span className="sr-only">Search {label.toLowerCase()}</span>
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                // Enter must not submit the form around it (the admission form).
                onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                placeholder="Search the list"
                className="input pl-8 py-1.5 text-sm w-full"
              />
            </label>
          </div>

          <div className="max-h-72 overflow-y-auto overscroll-contain p-2 space-y-3">
            {groups.map(g => {
              const items = visible.filter(o => o.group === g.id);
              if (!items.length) return null;
              return (
                <fieldset key={g.id}>
                  <legend className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1">{g.label}</legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {items.map(o => {
                      const checked = chosen.has(o.label.toLowerCase());
                      return (
                        <label
                          key={o.id}
                          className={`flex items-start gap-2 px-2 py-1.5 rounded-md cursor-pointer text-sm ${checked ? 'bg-emerald-50' : 'hover:bg-gray-50'}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onChange(toggleValue(value, o.label, options))}
                            className="mt-0.5 w-4 h-4 rounded flex-shrink-0"
                          />
                          <span>{o.label}{o.exclusive && <span className="text-xs text-gray-500"> (clears the others)</span>}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}
            {visible.length === 0 && (
              <p className="text-sm text-gray-500 px-2 py-3">Nothing on the list matches “{query}”. Add it below.</p>
            )}
          </div>

          <div className="p-2 border-t border-gray-100 flex flex-col sm:flex-row gap-2">
            <label className="flex-1">
              <span className="sr-only">Add other</span>
              <input
                type="text"
                value={other}
                onChange={e => setOther(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitOther(); } }}
                placeholder={otherPlaceholder}
                className="input py-1.5 text-sm w-full"
              />
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={submitOther} disabled={!other.trim()} className="btn btn-secondary text-sm flex items-center gap-1">
                <Plus size={14} /> Add other
              </button>
              <button type="button" onClick={close} className="btn btn-primary text-sm">Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
