/**
 * One item-based risk tool (paediatric VTE, Braden Q, neonatal skin check,
 * STRONGkids, MNA-SF, Morse, Humpty Dumpty): its items as radio groups, the
 * answers suggested from the comorbidities marked "from comorbidities —
 * confirm", the total, the band and the plan. Definitions and scoring are in
 * ../risk/tools.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { ITEM_TOOLS, scoreItemTool, toolRange, type ItemToolId, type ToolAnswers, type ToolContext } from '../risk/tools';
import { itemToolResult, type ItemToolResult } from '../risk/summary';

interface Props {
  toolId: ItemToolId;
  /** Answers already given (kept when switching tabs). */
  initialAnswers?: ToolAnswers;
  /** Suggestions from the comorbidities and the record, with the reason for each. */
  prefill?: ToolAnswers;
  prefillReasons?: Record<string, string>;
  ctx: ToolContext;
  /** Comorbidity notes for this domain. */
  notes?: string[];
  onChange?: (result: ItemToolResult) => void;
}

const SEVERITY_STYLE = {
  low: 'bg-green-50 border-green-300 text-green-800',
  moderate: 'bg-amber-50 border-amber-300 text-amber-800',
  high: 'bg-red-50 border-red-300 text-red-800',
} as const;

export default function ItemToolAssessment({ toolId, initialAnswers, prefill = {}, prefillReasons = {}, ctx, notes = [], onChange }: Props) {
  const tool = ITEM_TOOLS[toolId];
  const [answers, setAnswers] = useState<ToolAnswers>(() => (initialAnswers && Object.keys(initialAnswers).length ? { ...initialAnswers } : { ...prefill }));
  const s = useMemo(() => scoreItemTool(tool, answers, ctx), [tool, answers, ctx]);
  const [, max] = toolRange(tool);

  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    const prefilled = Object.keys(prefill).filter(k => prefillReasons[k] && answers[k] === prefill[k]);
    cb.current?.(itemToolResult(toolId, answers, ctx, prefilled));
    // ctx and prefill are read when the answers change; the answers drive this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, toolId]);

  const yesNoItems = tool.items.filter(i => i.options.length === 2 && i.options[0].value === 0 && i.options[0].label === 'No');
  const unansweredYesNo = yesNoItems.filter(i => answers[i.id] == null);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold text-gray-900">{tool.name}</h3>
        <p className="text-xs text-gray-500">{tool.ages}</p>
        <details className="mt-1 text-xs text-gray-600">
          <summary className="cursor-pointer select-none inline-flex items-center gap-1"><Info size={12} /> Basis and thresholds</summary>
          <p className="mt-1">{tool.basis}</p>
          <p className="mt-1">{tool.thresholds}</p>
        </details>
      </div>

      <div className={`p-3 rounded-lg border-2 ${s.band ? SEVERITY_STYLE[s.band.severity] : 'bg-gray-50 border-gray-200 text-gray-700'}`} aria-live="polite">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {s.band?.severity === 'high' ? <AlertTriangle className="w-5 h-5" /> : s.band ? <CheckCircle2 className="w-5 h-5" /> : null}
            <span className="text-2xl font-bold">{s.score}</span>
            <span className="text-sm">/ {max}</span>
          </div>
          <p className="text-sm font-medium text-right">{s.band ? s.band.label : `${s.missing.length} item${s.missing.length === 1 ? '' : 's'} to answer`}</p>
        </div>
      </div>

      {notes.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
          <p className="text-xs font-semibold text-blue-800 mb-1">From comorbidities — risks this tool does not score</p>
          <ul className="text-xs text-blue-800 space-y-0.5">{notes.map(n => <li key={n}>• {n}</li>)}</ul>
        </div>
      )}

      {unansweredYesNo.length > 0 && (
        <button
          type="button"
          onClick={() => setAnswers(a => ({ ...a, ...Object.fromEntries(unansweredYesNo.map(i => [i.id, 0])) }))}
          className="text-sm text-blue-700 hover:underline"
        >
          Answer the {unansweredYesNo.length} remaining yes/no item{unansweredYesNo.length === 1 ? '' : 's'} “No”
        </button>
      )}

      <div className="space-y-3">
        {tool.items.map(item => {
          const v = answers[item.id];
          const suggested = prefillReasons[item.id] && prefill[item.id] === v && v != null;
          return (
            <fieldset key={item.id} className={`border rounded-lg p-3 ${v == null ? 'border-amber-200' : 'border-gray-200'}`}>
              <legend className="px-1 text-sm font-medium text-gray-800">{item.label}</legend>
              {item.help && <p className="text-xs text-gray-500 mb-1">{item.help}</p>}
              {suggested && (
                <p className="text-xs text-blue-700 bg-blue-50 rounded px-2 py-0.5 mb-1 inline-block">
                  {prefillReasons[item.id]} — confirm
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {item.options.map(o => (
                  <label key={o.value} className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-sm cursor-pointer ${v === o.value ? 'bg-primary-50 border-primary-400' : 'bg-white border-gray-200 hover:border-gray-300'}`}>
                    <input
                      type="radio"
                      name={`${toolId}-${item.id}`}
                      checked={v === o.value}
                      onChange={() => setAnswers(a => ({ ...a, [item.id]: o.value }))}
                      className="w-4 h-4"
                    />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>

      {s.band && (
        <div className="border rounded-lg p-3">
          <p className="text-sm font-medium text-gray-800 mb-1">Plan</p>
          <ul className="text-sm text-gray-700 space-y-1">
            {s.band.recommendations.map(r => <li key={r} className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />{r}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
