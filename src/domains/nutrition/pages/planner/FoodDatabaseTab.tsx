/**
 * The food database is WAFCT 2019 itself (the whole table, loaded lazily as
 * its own chunk) and the standard Enugu recipes calculated from it. Values per
 * 100 g as WAFCT describes the food; Igbo names only where certain; household
 * measures where one is defined. The FAO/INFOODS acknowledgement is shown.
 */

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { FOOD_COMPOSITION_ACKNOWLEDGEMENT } from '../../data/foodSourceAcknowledgement';
import { loadFullFoodTable, type FoodTable } from '../../data/foods';
import { SEED_HOUSEHOLD_MEASURES } from '../../data/householdMeasures';
import { listRecipes, recipeNutrients, round } from '../../services/foodRepository';
import { plannerCatalogue } from '../../planner/catalogue';
import { recipeIngredientsFor } from '../../mealPlan/shopping';
import type { Food } from '../../types';

const igboByCode = (() => {
  const m = new Map<string, string>();
  for (const c of plannerCatalogue().list) if (c.source.kind === 'food' && c.igboName) m.set(c.source.ref, c.igboName);
  return m;
})();

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const v = (x: number | null | undefined, dp = 1) => (x === null || x === undefined ? '—' : String(round(x, dp)));

export default function FoodDatabaseTab() {
  const [table, setTable] = useState<FoodTable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'foods' | 'recipes'>('foods');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => { loadFullFoodTable().then(setTable).catch(e => setError(String(e))); }, []);

  const groups = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of table?.foods ?? []) if (!m.has(f.groupCode)) m.set(f.groupCode, f.foodGroup ?? f.groupCode);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [table]);

  const foods = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const out: Food[] = [];
    for (const f of table?.foods ?? []) {
      if (group && f.groupCode !== group) continue;
      const hay = norm([f.code, f.name, f.scientificName ?? '', ...(f.localNames ?? []), f.igboName ?? '', igboByCode.get(f.code) ?? ''].join(' '));
      if (words.every(w => hay.includes(w))) out.push(f);
      if (out.length >= 200) break;
    }
    return out;
  }, [table, q, group]);

  const recipes = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    return listRecipes().filter(r => words.every(w => norm([r.name, r.igboName ?? '', ...r.localNames].join(' ')).includes(w)));
  }, [q]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border overflow-hidden text-sm">
          <button type="button" className={`px-3 py-1.5 ${view === 'foods' ? 'bg-emerald-600 text-white' : 'bg-white'}`} onClick={() => setView('foods')}>WAFCT foods</button>
          <button type="button" className={`px-3 py-1.5 ${view === 'recipes' ? 'bg-emerald-600 text-white' : 'bg-white'}`} onClick={() => setView('recipes')}>Enugu recipes</button>
        </div>
        <div className="relative flex-1 min-w-[12rem]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input className="input w-full pl-9" placeholder="Search by name, Igbo or local name, code" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        {view === 'foods' && (
          <select className="input" value={group} onChange={e => setGroup(e.target.value)} title="Food group">
            <option value="">All food groups</option>
            {groups.map(([code, name]) => <option key={code} value={code}>{code} {name}</option>)}
          </select>
        )}
      </div>
      <p className="text-xs text-gray-500 italic">{FOOD_COMPOSITION_ACKNOWLEDGEMENT} Per 100 g edible portion, as WAFCT describes the food (raw or cooked as named).</p>

      {view === 'foods' && !table && !error && <p className="text-sm text-gray-500">Loading the food composition table…</p>}
      {error && <p className="text-sm text-red-600">Could not load the food table: {error}</p>}
      {view === 'foods' && table && (
        <div className="overflow-x-auto bg-white rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-600">
              <tr><th className="p-2">Food</th><th className="p-2 text-right">kcal</th><th className="p-2 text-right">Protein g</th><th className="p-2 text-right">Carb g</th><th className="p-2 text-right">Fat g</th><th className="p-2 text-right">Fibre g</th></tr>
            </thead>
            <tbody>
              {foods.map(f => {
                const igbo = f.igboName || igboByCode.get(f.code);
                const measures = SEED_HOUSEHOLD_MEASURES.filter(m => m.appliesTo === f.code);
                const p = f.per100g;
                return (
                  <tr key={f.code} className="border-t align-top cursor-pointer hover:bg-gray-50" onClick={() => setOpen(open === f.code ? null : f.code)}>
                    <td className="p-2">
                      <span className="font-medium">{f.name}</span>{igbo ? <span className="text-emerald-700"> ({igbo})</span> : null}
                      <span className="block text-xs text-gray-500">{f.code} · {f.foodGroup}</span>
                      {open === f.code && (
                        <span className="block text-xs text-gray-600 mt-1">
                          {f.localNames?.length ? <>Local names: {f.localNames.join(', ')}<br /></> : null}
                          {f.scientificName ? <>Scientific name: {f.scientificName}<br /></> : null}
                          Water {v(p.water)} g · Sodium {v(p.sodium, 0)} mg · Potassium {v(p.potassium, 0)} mg · Phosphorus {v(p.phosphorus, 0)} mg · Iron {v(p.iron)} mg · Zinc {v(p.zinc)} mg · Vitamin C {v(p.vitaminC)} mg
                          {measures.length ? <><br />Household measures: {measures.map(m => `${m.name} ≈ ${m.grams} g`).join('; ')}</> : null}
                          {f.yieldFactor ? <><br />Yield factor (cooked/raw): {f.yieldFactor}</> : null}
                        </span>
                      )}
                    </td>
                    <td className="p-2 text-right">{v(p.energyKcal, 0)}</td>
                    <td className="p-2 text-right">{v(p.protein)}</td>
                    <td className="p-2 text-right">{v(p.carbohydrate)}</td>
                    <td className="p-2 text-right">{v(p.fat)}</td>
                    <td className="p-2 text-right">{v(p.fibre)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {foods.length >= 200 && <p className="text-xs text-gray-500 p-2">Showing the first 200 matches: refine the search.</p>}
        </div>
      )}

      {view === 'recipes' && (
        <div className="space-y-2">
          {recipes.map(r => {
            const n = recipeNutrients(r);
            const lines = recipeIngredientsFor({ componentId: r.id, source: { kind: 'recipe', ref: r.id }, amount: { value: 1, unit: 'portion', label: r.portionLabel } } as never);
            return (
              <details key={r.id} className="bg-white rounded-xl border p-3 text-sm">
                <summary className="cursor-pointer">
                  <span className="font-medium">{r.name}</span>{r.igboName ? <span className="text-emerald-700"> ({r.igboName})</span> : null}
                  <span className="text-gray-500"> · {r.portionLabel}: {v(n.values.energyKcal, 0)} kcal, protein {v(n.values.protein)} g, carbohydrate {v(n.values.carbohydrate)} g, fat {v(n.values.fat)} g, fibre {v(n.values.fibre)} g</span>
                </summary>
                <ul className="mt-2 list-disc pl-5 text-gray-700">
                  {lines.map((l, i) => <li key={i}>{l.name} {l.grams} g raw{l.standIn ? ` (WAFCT stand-in: ${l.standIn})` : ''}</li>)}
                </ul>
                <p className="text-xs text-gray-500 mt-1">{r.estimateNote}{n.incomplete.length ? ` Lower bound for: ${n.incomplete.join(', ')}.` : ''}</p>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
