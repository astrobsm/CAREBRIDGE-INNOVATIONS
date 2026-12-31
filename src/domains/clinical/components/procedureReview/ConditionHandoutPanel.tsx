/**
 * The patient handout on a condition review's Plan step (diabetic foot
 * ulcer, pressure sore, hand infection, tendon injuries): built from the plan
 * as it stands (after the clinician's unticks) in the language chosen, and
 * printed by the sickle cell handout's PDF renderer, with the embedded Noto
 * Sans subset so Igbo, Yoruba and Hausa letters print in full.
 *
 * Doses print only after the clinician ticks that they are checked; the meal
 * plan pages only when the clinician adds them (the planner is heavy).
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, Languages } from 'lucide-react';
import type { PlanContext } from '../../procedureReview/types';
import type { ScribePlan } from '../../scribe/scribePlan';
import { filterPlan } from '../../scribe/approval';
import { FLUENT_SPEAKER_CHECK, HANDOUT_LANGUAGES, type HandoutLanguage } from '../../../wounds/sickleUlcer/draft';
import { useTranslationChecks } from '../../../translation-check/useTranslationChecks';
import { buildConditionHandout, conditionHandoutKey, handoutCups } from '../../procedureReview/condition/handout';
import { CONDITION_HANDOUT_LARGE_PRINT } from '../../procedureReview/condition/handoutText';
import { readConditionInputs } from '../../procedureReview/condition/inputs';
import { conditionFluidRequirement } from '../../procedureReview/condition/hydration';
import type { ConditionMeals } from '../../procedureReview/condition/nutrition';
import { conditionMealPlan } from './ConditionMealPlan';

export interface ConditionHandoutPanelProps {
  moduleId: string;
  context: PlanContext;
  plan: ScribePlan;
  excluded: Set<string>;
  reasons: Record<string, string>;
  meals: ConditionMeals | null;
}

export const ConditionHandoutPanel: React.FC<ConditionHandoutPanelProps> = ({ moduleId, context, plan, excluded, reasons, meals }) => {
  const [language, setLanguage] = useState<HandoutLanguage>('en');
  const [confirmed, setConfirmed] = useState(false);
  // The 7-day meal plan goes with the handout by default when it can be built (owner 30 Dec 2026); untick to leave it out.
  const [mealsChoice, setWithMeals] = useState<boolean | null>(null);
  const withMeals = mealsChoice ?? !!meals?.allowed;
  const [largePrint, setLargePrint] = useState(() => { const k = conditionHandoutKey(moduleId); return !!k && CONDITION_HANDOUT_LARGE_PRINT.has(k); });

  const cups = useMemo(() => {
    const i = readConditionInputs(context, moduleId);
    const req = conditionFluidRequirement(context, i);
    return handoutCups({ fluidLimitMl: i.fluidLimitMl, targetMlPerDay: req.targetMlPerDay, intake: i.intake });
  }, [context, moduleId]);
  const mealKey = meals ? JSON.stringify(meals) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mealShown = useMemo(() => (withMeals && meals ? conditionMealPlan(meals) : null), [withMeals, mealKey]);
  const mealDays = mealShown?.days ?? null;
  const shown = useMemo(() => filterPlan(plan, excluded, '', reasons), [plan, excluded, reasons]);
  const checks = useTranslationChecks();
  const handout = useMemo(
    () => buildConditionHandout({
      moduleId, language, plan: shown, cups, dosesConfirmed: confirmed, mealDays,
      mealTube: mealShown?.tube ?? null, mealChildNote: mealShown?.childNote ?? null, largePrint,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moduleId, language, shown, cups, confirmed, mealDays, mealShown, largePrint, checks],
  );
  if (!handout) return null;

  const download = async () => {
    try {
      const { renderHandoutPdf, handoutFileName } = await import('../../../wounds/sickleUlcer/handoutPdf');
      renderHandoutPdf(handout).save(handoutFileName(handout));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not make the handout'); }
  };

  return (
    <div className="border rounded-lg p-2.5 space-y-2 bg-white" data-testid="condition-handout">
      <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Languages className="w-4 h-4 text-teal-600" /> Patient handout</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">
          <span className="block text-gray-600 mb-0.5">Language</span>
          <select value={language} onChange={e => setLanguage(e.target.value as HandoutLanguage)} className="border rounded-lg px-2 py-1.5 text-sm" data-testid="condition-handout-language">
            {HANDOUT_LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={download} className="px-3 py-2 rounded-lg bg-teal-700 text-white text-sm inline-flex items-center gap-1.5" data-testid="condition-handout-pdf">
          <Download className="w-4 h-4" /> Print handout (PDF)
        </button>
      </div>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-0.5" data-testid="condition-handout-confirm" />
        <span>I have checked the medicines and doses in the plan. Without this tick the handout lists the medicines without doses.</span>
      </label>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={largePrint} onChange={e => setLargePrint(e.target.checked)} className="mt-0.5" data-testid="condition-handout-large-print" />
        <span>Large print (for low vision).</span>
      </label>
      {meals?.allowed ? (
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" checked={withMeals} onChange={e => setWithMeals(e.target.checked)} className="mt-0.5" data-testid="condition-handout-meals" />
          <span>Add the 7-day meal plan and shopping list (on a new page).</span>
        </label>
      ) : meals ? <p className="text-xs text-gray-500">No meal plan pages: {meals.withheld}</p> : null}
      {handout.notes.includes(FLUENT_SPEAKER_CHECK) && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-1.5">{FLUENT_SPEAKER_CHECK}</p>}
      <div className="border rounded-lg p-2 text-xs space-y-1.5 bg-gray-50 max-h-72 overflow-y-auto" data-testid="condition-handout-preview">
        <p className="font-semibold text-sm">{handout.title}</p>
        <p>{handout.intro}</p>
        {handout.sections.map((s, i) => (
          <div key={i}>
            <p className="font-semibold">{s.title}</p>
            {s.lead && <p className="text-gray-600">{s.lead}</p>}
            <ul className="list-disc pl-4">{s.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
            {i === (handout.chartAfter ?? 1) && handout.chartCups != null && <p className="text-gray-600">{handout.chartTitle}: {handout.chartCups} × 7</p>}
          </div>
        ))}
        <p className="font-semibold">{handout.contact}</p>
        <p className="font-semibold">{handout.nextVisit}</p>
        {handout.notes.map(n => <p key={n} className="text-gray-500">{n}</p>)}
      </div>
    </div>
  );
};

export default ConditionHandoutPanel;
