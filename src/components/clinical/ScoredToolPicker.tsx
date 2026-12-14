/**
 * One scoring tool, item by item: each component is a drop-down, the app adds
 * up the total and shows the band and what to do. Used wherever staff used to
 * type a total (Braden, MUST, MNA-SF, STRONGkids, GCS, 4AT, DASI…).
 *
 * An older record that holds only a typed total (no components) still shows
 * that total, with a note to pick the items to re-score it.
 */

import { scoreTool, scoredRange, type ScoredContext, type ScoredResult, type ScoredTool, type ToolAnswers } from './scoredTools';

const TONE: Record<'low' | 'moderate' | 'high', string> = {
  low: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  moderate: 'bg-amber-50 border-amber-200 text-amber-900',
  high: 'bg-red-50 border-red-200 text-red-900',
};

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));

export interface ScoredToolPickerProps {
  tool: ScoredTool;
  answers: ToolAnswers | null | undefined;
  onChange: (answers: ToolAnswers, result: ScoredResult) => void;
  ctx?: ScoredContext;
  /** A total recorded before the components were (old records). */
  legacyTotal?: number | null;
  /** How to name that total (default "Recorded earlier as a total"). */
  legacyLabel?: string;
  /** Shown under the title (why this tool, for whom). */
  intro?: string;
  readOnly?: boolean;
  testId?: string;
  /** Hide the tool name (when the surrounding section already shows it). */
  hideTitle?: boolean;
}

export default function ScoredToolPicker({ tool, answers, onChange, ctx, legacyTotal, legacyLabel, intro, readOnly, testId, hideTitle }: ScoredToolPickerProps) {
  const a = answers ?? {};
  const result = scoreTool(tool, a, ctx);
  const [lo, hi] = scoredRange(tool);
  const answered = tool.items.length - result.missing.length;
  const legacyOnly = answered === 0 && legacyTotal != null;
  const tid = testId ?? `score-${tool.id}`;

  const pick = (itemId: string, raw: string) => {
    const next: ToolAnswers = { ...a };
    if (raw === '') delete next[itemId]; else next[itemId] = Number(raw);
    onChange(next, scoreTool(tool, next, ctx));
  };

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3" data-testid={tid}>
      {!hideTitle && <p className="text-sm font-semibold text-gray-900">{tool.name}</p>}
      {intro && <p className="text-xs text-gray-600">{intro}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {tool.items.map(item => (
          <label key={item.id} className="block text-xs text-gray-700">
            <span className="font-medium">{item.label}</span>
            {item.help && <span className="block text-[11px] text-gray-500">{item.help}</span>}
            <select
              disabled={readOnly}
              className={`mt-0.5 w-full min-h-[40px] rounded-lg border px-2 py-1.5 text-sm ${a[item.id] == null ? 'border-amber-300' : 'border-gray-300'}`}
              value={a[item.id] != null ? String(a[item.id]) : ''}
              onChange={e => pick(item.id, e.target.value)}
              data-testid={`${tid}-${item.id}`}
            >
              <option value="">— choose —</option>
              {item.options.map(o => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
            </select>
          </label>
        ))}
      </div>

      <div className={`rounded-lg border p-2 text-sm ${result.band ? TONE[result.band.severity] : 'bg-gray-50 border-gray-200 text-gray-800'}`} data-testid={`${tid}-result`}>
        {result.band ? (
          <>
            <p><strong>{tool.name.split(' (')[0]} {fmt(result.score)}</strong> <span className="text-xs">(range {fmt(lo)}–{fmt(hi)})</span> — <strong>{result.band.label}</strong></p>
            {result.band.recommendations.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs space-y-0.5" data-testid={`${tid}-recs`}>
                {result.band.recommendations.map(r => <li key={r}>{r}</li>)}
              </ul>
            )}
          </>
        ) : legacyOnly ? (
          <p className="text-xs">{legacyLabel ?? 'Recorded earlier as a total'}: <strong>{fmt(legacyTotal!)}</strong> (the items were not recorded). Pick each item above to re-score it.</p>
        ) : (
          <p className="text-xs">{answered === 0 ? 'Pick each item to calculate the score.' : `Running total ${fmt(result.score)} — ${result.missing.length} item${result.missing.length === 1 ? '' : 's'} still to pick.`}</p>
        )}
      </div>
      <p className="text-[11px] text-gray-500">{tool.thresholds}</p>
    </div>
  );
}
