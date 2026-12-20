/**
 * The patient's conditions on the meal planner, ticked from the record
 * (where each came from is shown) and changeable, with the metabolic load
 * they add: activity and stress factors, the protein basis, the limits and
 * the foods left out. See mealPlan/conditions.ts.
 */

import { ACTIVE_NUTRITION_CONFIG } from '../../engine/config';
import {
  CANCER_STRESS_KEYS, CONDITION_LIST, automaticStress,
  type AppliedConditions, type ConditionKey, type Mobility, type PlanConditions,
} from '../../mealPlan/conditions';
import { OWNER_CONFIRMED as CANCER_RULES_CONFIRMED } from '../../data/cancerDiet';

interface Props {
  value: PlanConditions;
  onChange: (c: PlanConditions) => void;
  applied: AppliedConditions;
  /** Where each tick came from in the record. */
  sources: Partial<Record<ConditionKey, string[]>>;
}

export function ConditionsPanel({ value: c, onChange, applied, sources }: Props) {
  const E = ACTIVE_NUTRITION_CONFIG.energy;
  const set = (patch: Partial<PlanConditions>) => onChange({ ...c, ...patch });
  const tick = (k: ConditionKey, on: boolean) => onChange({ ...c, on: { ...c.on, [k]: on } });
  const auto = automaticStress(c);
  const autoF = E.stressFactors[auto.key];
  const ticked = CONDITION_LIST.filter(x => c.on[x.key]);

  return (
    <section className="rounded-xl border border-violet-200 bg-violet-50/40 p-3 space-y-3" data-testid="plan-conditions">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-violet-900">Conditions</h3>
        <span className="text-xs text-gray-500">Ticked from the record; untick or add. Each one changes the targets or the foods.</span>
      </div>
      <div className="grid sm:grid-cols-2 gap-x-4 gap-y-2">
        {CONDITION_LIST.map(x => (
          <div key={x.key}>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={!!c.on[x.key]} onChange={e => tick(x.key, e.target.checked)} data-testid={`cond-${x.key}`} />
              <span>
                <span className="font-medium text-gray-900">{x.label}</span>
                <span className="block text-xs text-gray-500">{x.effect}</span>
                {c.on[x.key] && sources[x.key]?.length ? (
                  <span className="block text-[11px] text-violet-800">From the record — {sources[x.key]!.slice(0, 2).join('; ')}</span>
                ) : null}
              </span>
            </label>
            {x.key === 'liver' && c.on.liver && (
              <label className="ml-6 mt-1 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={!!c.ascites} onChange={e => set({ ascites: e.target.checked })} />Fluid in the belly (ascites): salt limit
              </label>
            )}
            {x.key === 'cancer' && c.on.cancer && (
              <div className="ml-6 mt-1 space-y-1 text-xs" data-testid="cancer-options">
                <label className="block">Stress factor
                  <select className="input w-full text-xs" value={c.cancerStress ?? 'cancer_stable'} onChange={e => set({ cancerStress: e.target.value as PlanConditions['cancerStress'] })} data-testid="cancer-stress">
                    {CANCER_STRESS_KEYS.filter(k => E.stressFactors[k]).map(k => <option key={k} value={k}>{E.stressFactors[k].label} ×{E.stressFactors[k].factor}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={!!c.cancerFoodSafety} onChange={e => set({ cancerFoodSafety: e.target.checked })} data-testid="cancer-food-safety" />
                  On chemotherapy / radiotherapy, or a low white count: food-safety rules
                </label>
                {!CANCER_RULES_CONFIRMED && <p className="text-amber-700">Cancer food rules and stress factors are a draft, awaiting clinical sign-off.</p>}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        <label>Mobility
          <select className="input w-full" value={c.mobility} onChange={e => set({ mobility: e.target.value as Mobility })} data-testid="plan-mobility">
            {Object.entries(E.activityFactors).map(([k, f]) => <option key={k} value={k}>{f.label} ×{f.factor}</option>)}
          </select>
        </label>
        <label>Metabolic stress
          <select className="input w-full" value={c.stressOverride ?? ''} onChange={e => set({ stressOverride: e.target.value || null })} data-testid="plan-stress">
            <option value="">Automatic: {autoF ? `${autoF.label} ×${autoF.factor}` : 'none ×1.0'}</option>
            {Object.entries(E.stressFactors).map(([k, f]) => <option key={k} value={k}>{f.label} ×{f.factor}</option>)}
          </select>
        </label>
      </div>
      <div className="rounded-lg bg-white border border-violet-100 px-3 py-2" data-testid="metabolic-load">
        <p className="font-semibold text-gray-900 text-sm">Metabolic load{ticked.length ? `: ${ticked.map(x => x.label.toLowerCase()).join(', ')}` : ''}</p>
        <ul className="mt-1 list-disc pl-5 text-[13px] leading-relaxed text-gray-700">
          {applied.load.map((l, i) => <li key={i}>{l}</li>)}
        </ul>
        <p className="mt-1 text-[11px] text-gray-500">Energy = Harris–Benedict × activity × stress (only the highest stress factor counts). The engine's exact figures and method are listed under the plan.</p>
      </div>
    </section>
  );
}

export default ConditionsPanel;
