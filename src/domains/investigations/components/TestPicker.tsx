/**
 * "Request tests" picker: search the investigations catalogue and add tests,
 * for forms with no lab value boxes (ward round, teleconsultation note).
 *
 * The picked tests are kept as one `__fs:` answer (`pickerAnswers`), so the
 * same "Tests requested" panel (RequestedTestsPanel) lists them with urgency
 * and notes and makes ONE real request with the existing request PDF. No
 * second request system.
 */
import React, { useMemo, useState } from 'react';
import { FlaskConical, Plus, X } from 'lucide-react';
import { INVESTIGATION_CATALOG } from '../../../services/investigationRequestService';
import { catalogEntry } from '../fieldRequests';
import { encodeStatus, statusKey } from '../fieldStatus';

/** The field id the picker's requests are filed under. */
export const PICKER_FIELD_ID = 'picked_tests';

/** The picked codes as answers the "Tests requested" panel can collect. */
export function pickerAnswers(codes: readonly string[]): Record<string, string> {
  const s = encodeStatus(codes.length ? { kind: 'req', codes: [...codes] } : null);
  return s ? { [statusKey(PICKER_FIELD_ID)]: s } : {};
}

export interface PickerOption { code: string; name: string; group: string }

let ALL: PickerOption[] | null = null;
/** Every catalogue test once, by code. */
export function pickerOptions(): PickerOption[] {
  if (!ALL) {
    const seen = new Set<string>();
    ALL = [];
    for (const c of INVESTIGATION_CATALOG) for (const g of c.groups) for (const it of g.items) {
      if (seen.has(it.code)) continue;
      seen.add(it.code);
      ALL.push({ code: it.code, name: it.name, group: g.group });
    }
  }
  return ALL;
}

/** Catalogue tests matching every word of the query (name, group or code), best first. */
export function searchTests(query: string, exclude: readonly string[] = [], limit = 8): PickerOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: { o: PickerOption; rank: number }[] = [];
  for (const o of pickerOptions()) {
    if (exclude.includes(o.code)) continue;
    const name = o.name.toLowerCase();
    const hay = `${name} ${o.group.toLowerCase()} ${o.code.toLowerCase()}`;
    if (!words.every(w => hay.includes(w))) continue;
    const rank = name.startsWith(words[0]) ? 0 : name.includes(words[0]) ? 1 : 2;
    out.push({ o, rank });
  }
  return out.sort((a, b) => a.rank - b.rank || a.o.name.localeCompare(b.o.name)).slice(0, limit).map(x => x.o);
}

export const TestPicker: React.FC<{
  value: string[];
  onChange: (codes: string[]) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const [q, setQ] = useState('');
  const matches = useMemo(() => searchTests(q, value), [q, value]);
  const add = (code: string) => { onChange([...value, code]); setQ(''); };
  return (
    <div className="space-y-2" data-testid="test-picker">
      <p className="text-sm font-medium text-gray-800 flex items-center gap-1.5">
        <FlaskConical className="w-4 h-4 text-teal-700" /> Request tests
      </p>
      <input type="search" value={q} onChange={e => setQ(e.target.value)} disabled={disabled}
        placeholder="Search tests, e.g. FBC, CRP, chest X-ray" aria-label="Search tests to request"
        className="w-full min-w-0 border rounded-lg px-3 py-2 text-sm" data-testid="test-picker-search" />
      {matches.length > 0 && (
        <ul className="border rounded-lg divide-y bg-white max-h-64 overflow-y-auto" role="listbox" aria-label="Matching tests">
          {matches.map(m => (
            <li key={m.code}>
              <button type="button" onClick={() => add(m.code)} disabled={disabled}
                className="w-full text-left px-3 py-2 text-sm hover:bg-teal-50 flex items-center gap-2 min-h-[44px]" data-testid={`test-picker-add-${m.code}`}>
                <Plus className="w-4 h-4 text-teal-700 flex-shrink-0" />
                <span className="min-w-0 break-words">{m.name}</span>
                <span className="ml-auto text-[11px] text-gray-500 flex-shrink-0">{m.group}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && !matches.length && <p className="text-xs text-gray-500">No test in the catalogue matches “{q.trim()}”.</p>}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map(code => (
            <span key={code} className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 px-2 py-1 text-xs text-teal-900">
              {catalogEntry(code)?.item.name ?? code}
              {!disabled && (
                <button type="button" onClick={() => onChange(value.filter(c => c !== code))} aria-label={`Remove ${catalogEntry(code)?.item.name ?? code}`}
                  className="p-0.5 rounded-full hover:bg-teal-100" data-testid={`test-picker-remove-${code}`}>
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export default TestPicker;
