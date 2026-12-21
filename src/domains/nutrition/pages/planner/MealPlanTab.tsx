/**
 * The 7-day meal plan on the engine: targets from buildPlanTargets, the week
 * from the optimiser (planWeeklyMeals), every item with grams, household
 * measure and nutrients, recipe ingredients for preparation, totals against
 * targets, the shopping list, and the PDF. The clinician can swap an item,
 * lock a day and re-solve; the plan is saved as a draft NutritionPlan. A doctor
 * or dietitian approves it with "Approve this plan" (persist.approveMealPlan):
 * the PDF then prints it as an approved plan, without the draft wording.
 *
 * Children, pregnancy, lactation, dialysis and parenteral nutrition get the
 * engine's referral message and no plan.
 */

import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { Lock, Unlock, RefreshCw, Repeat, FileDown, Share2, Save, CheckCircle2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../../database/db';
import type { ClinicalContext, NutritionPatient } from '../../engine/types';
import type { AllergyTag, PlanItem, PlanRestrictions, ReligiousRestriction, TextureLevel, WeeklyMealPlan } from '../../planner/types';
import { approvalOf, approveMealPlan, mayApproveMealPlan, saveDraftMealPlan } from '../../planner/persist';
import { checkPopulation, REFER_MESSAGE } from '../../engine/guards';
import { FOOD_COMPOSITION_ACKNOWLEDGEMENT } from '../../data/foodSourceAcknowledgement';
import { generateWeek, proteinReductionNote, NO_EDITS, swapItem, toggleDayLock, type PlanEdits, type PlannerForm, type WeekResult } from '../../mealPlan/weeklyPlan';
import { itemFibreG, recipeCards, recipeIngredientsFor, shoppingList } from '../../mealPlan/shopping';
import { buildMealPlanPdfModel } from '../../mealPlan/pdfModel';
import type { NutritionPlan } from '../../types';
import UnitNumberField from '../../../../components/common/UnitNumberField';
import { FeedingRouteFields } from './FeedingRouteFields';
import { feedingSections, feedingSummary, restoreFeeding, textureForFeeding, tubeDayLines, tubeDayOf, tubeFeedOf } from '../../planner/feeding';
import { applyConditions, conditionSources, conditionsFromPrefill, CONDITION_LIST, type PlanConditions } from '../../mealPlan/conditions';
import type { PrefillNote } from '../../mealPlan/patientPrefill';
import type { SupplementConditions } from '../../supplements/plan';
import { ConditionsPanel } from './ConditionsPanel';

const ALLERGIES: [AllergyTag, string][] = [['fish', 'Fish'], ['shellfish', 'Shellfish / crayfish'], ['egg', 'Egg'], ['milk', 'Milk'], ['groundnut', 'Groundnut'], ['tree_nut', 'Tree nuts / coconut'], ['gluten', 'Gluten / wheat']];
const RELIGIOUS: [ReligiousRestriction, string][] = [['no_pork', 'No pork'], ['halal', 'Halal'], ['no_beef', 'No beef'], ['vegetarian', 'Vegetarian']];
const num = (v: string) => (v.trim() === '' ? null : Number(v));
const f1 = (n: number | null) => (n === null ? '—' : String(Math.round(n * 10) / 10));
const pctClass = (p: number) => (Math.abs(p - 100) <= 5 ? 'text-emerald-700' : 'text-amber-700');

interface Props {
  patientId: string;
  userId: string;
  userName: string;
  /** The signed-in user's role: doctors and dietitians approve. */
  userRole?: string;
  hospitalId?: string;
  practice: { name: string; phone?: string };
  patient: NutritionPatient;
  context: ClinicalContext;
  initialRestrictions: PlanRestrictions;
  display: { name: string; hospitalNumber: string; phone: string; diagnoses: string[]; allergies: string[] };
  plans: NutritionPlan[];
  onEditContext: () => void;
  /** Changes the clinical context (the feeding route is chosen here too). */
  onContext: (c: ClinicalContext) => void;
  /** Conditions found in the record, and where (they prefill the conditions panel). */
  prefillConditions?: SupplementConditions | null;
  diagnoses?: PrefillNote[];
  /** Targets handed over from another module (the surgical fitness sheet). */
  preset?: { energyKcal: number | null; proteinG: number | null; fluidMl: number | null; indication: string | null; restrictions: string[]; source: string } | null;
}

export default function MealPlanTab(props: Props) {
  const [goal, setGoal] = useState<PlannerForm['goal']>('maintain');
  const [targetWeight, setTargetWeight] = useState<number | null>(null);
  const [overrideBy, setOverrideBy] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [energyKcal, setEnergyKcal] = useState<number | null>(props.preset?.energyKcal ?? null);
  const [proteinG, setProteinG] = useState<number | null>(props.preset?.proteinG ?? null);
  const [restrictions, setRestrictions] = useState<PlanRestrictions>(props.initialRestrictions);
  const [snacks, setSnacks] = useState<2 | 3 | undefined>(undefined);
  const [ons, setOns] = useState({ use: false, product: '', kcal: '', protein: '', unit: '200 mL bottle', max: '2' });
  const [start, setStart] = useState(() => format(new Date(Date.now() + 86_400_000), 'yyyy-MM-dd'));
  const [igbo, setIgbo] = useState(true);
  const [edits, setEdits] = useState<PlanEdits>(NO_EDITS);
  const [result, setResult] = useState<WeekResult | null>(null);
  const [day, setDay] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<NutritionPlan | null>(null);
  const [approving, setApproving] = useState(false);
  // Approval decisions for the saved plan (append-only nutritionApprovals).
  const approvals = useLiveQuery(() => (saved ? db.nutritionApprovals.where('planId').equals(saved.id).toArray() : []), [saved?.id]) ?? [];
  const approval = approvalOf(saved, approvals);
  // Tube feeding with a commercial feed: label values.
  const [formula, setFormula] = useState({ product: '', kcal: '', protein: '', water: '' });

  const [conds, setConds] = useState<PlanConditions>(() => conditionsFromPrefill(props.prefillConditions, props.context, props.diagnoses));
  const condSources = useMemo(() => conditionSources(props.diagnoses), [props.diagnoses]);
  const applied = useMemo(() => applyConditions(conds, { context: props.context, restrictions }), [conds, props.context, restrictions]);

  const plan: WeeklyMealPlan | null = result?.status === 'draft' ? result.plan : null;
  const feeding = restoreFeeding(props.context.feeding);
  const tubeFeed = tubeFeedOf(feeding);
  // By mouth: the texture follows chewing and swallowing (still changeable below).
  useEffect(() => {
    const t = textureForFeeding(feeding);
    if (t) setRestrictions(r => ({ ...r, texture: t }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feeding?.route, feeding?.eating]);

  const form = (): PlannerForm => ({
    patient: props.patient, context: applied.context, goal, targetWeightKg: targetWeight,
    clinicianOverride: overrideBy && overrideReason ? { by: overrideBy, reason: overrideReason } : null,
    energyKcal, proteinG, restrictions: applied.restrictions, snacksPerDay: snacks ?? applied.snacksPerDay, startDate: new Date(`${start}T00:00:00`),
    energyFactors: applied.energyFactors,
    formula: tubeFeed === 'formula' ? {
      product: formula.product.trim(), kcalPerMl: Number(formula.kcal), proteinGPerMl: formula.protein.trim() === '' ? Number.NaN : Number(formula.protein),
      waterMlPer100Ml: formula.water.trim() === '' ? null : Number(formula.water),
    } : null,
    supplements: !tubeFeed && ons.use && Number(ons.kcal) > 0
      ? { mode: 'if_needed', ons: { product: ons.product || 'Oral nutritional supplement', kcalPerUnit: Number(ons.kcal), proteinGPerUnit: Number(ons.protein) || 0, unitLabel: ons.unit, maxUnitsPerDay: Number(ons.max) || 1 } }
      : undefined,
  });

  const run = (nextEdits: PlanEdits, keepFrom: WeeklyMealPlan | null) => {
    setBusy(true);
    // Let the button show "Planning…" before the solver blocks the thread.
    setTimeout(() => {
      try {
        const r = generateWeek(form(), nextEdits, keepFrom);
        setResult(r);
        setEdits(nextEdits);
        if (r.status === 'draft') setSaved(null);
      } catch (e) { toast.error(e instanceof Error ? e.message : 'Planning failed'); }
      setBusy(false);
    }, 30);
  };

  const pdfModel = () => plan && buildMealPlanPdfModel({
    plan, startDate: new Date(`${start}T00:00:00`), igboLabels: igbo,
    patient: { name: props.display.name, hospitalNumber: props.display.hospitalNumber, ageYears: props.patient.ageYears, sex: props.patient.sex,
      weightKg: props.patient.weightKg, heightCm: props.patient.heightCm, diagnoses: props.display.diagnoses, allergies: props.display.allergies },
    practice: props.practice, clinician: { name: props.userName }, approval,
  });
  const download = async () => { const m = pdfModel(); if (!m) return; const { downloadMealPlanPdf } = await import('../../mealPlan/pdfRender'); downloadMealPlanPdf(m); };
  const share = async () => { const m = pdfModel(); if (!m) return; const { shareMealPlanPdf } = await import('../../mealPlan/pdfRender'); await shareMealPlanPdf(m, props.display.phone || undefined); };
  const save = async (quiet = false): Promise<NutritionPlan | null> => {
    if (result?.status !== 'draft') return null;
    try {
      const rec = await saveDraftMealPlan(result.plan, result.request, {
        patientId: props.patientId, createdBy: props.userId, hospitalId: props.hospitalId,
        weightKg: props.patient.weightKg ?? undefined, heightCm: props.patient.heightCm ?? undefined,
        revisionOf: saved ?? props.plans.find(p => p.optimiser) ?? null,
      });
      setSaved(rec);
      if (!quiet) toast.success(`Draft meal plan saved (version ${rec.version})`);
      return rec;
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); return null; }
  };
  const canApprove = mayApproveMealPlan(props.userRole);
  const approve = async () => {
    if (!canApprove || approving) return;
    if (!window.confirm(`Approve this 7-day plan for ${props.display.name}? Approve only after checking the targets, the foods and the amounts.`)) return;
    setApproving(true);
    try {
      // Approval refers to a saved version: save first if needed.
      const rec = saved ?? await save(true);
      if (!rec) return;
      const done = await approveMealPlan(rec, { id: props.userId, name: props.userName, role: props.userRole! });
      setSaved(done);
      toast.success('Plan approved: the PDF now prints it as an approved plan');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not approve'); }
    finally { setApproving(false); }
  };

  const setR = (patch: Partial<PlanRestrictions>) => setRestrictions(r => ({ ...r, ...patch }));
  const toggleIn = <T,>(list: T[] | undefined, v: T, on: boolean) => (on ? [...new Set([...(list ?? []), v])] : (list ?? []).filter(x => x !== v));

  if (!props.patientId) return <p className="text-gray-500 text-sm p-6 text-center">Choose a patient to plan for.</p>;
  const p = props.patient; const c = applied.context;
  // Scope guard first: children, pregnancy, lactation, dialysis and PN are referred, never planned.
  const population = checkPopulation(p);
  if (population.status === 'refer') {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-800 space-y-2">
        <p className="font-semibold">{REFER_MESSAGE}</p>
        <p className="text-sm">{population.reason} The planner does not make meal plans for this patient: refer to a dietitian.</p>
        <button type="button" className="underline text-sm" onClick={props.onEditContext}>Check the patient details</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {props.preset && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-sm">
          <b>Targets from the {props.preset.source.toLowerCase()}:</b> {props.preset.energyKcal ?? '—'} kcal · {props.preset.proteinG ?? '—'} g protein{props.preset.fluidMl ? ` · ${props.preset.fluidMl} mL fluid` : ''} per day{props.preset.restrictions.length ? ` · ${props.preset.restrictions.join(', ')}` : ''}. Filled in below; change them if needed.
        </div>
      )}
      <div className="bg-white rounded-xl border p-4 space-y-3 text-sm">
        <div className="flex flex-wrap justify-between gap-2">
          <p>
            <b>{props.display.name}</b> · {p.ageYears ?? '?'} y · {p.sex ?? '?'} · {p.weightKg ?? '?'} kg{p.weightKg != null && p.weightSource === 'estimated' ? ' (est.)' : ''} · {p.heightCm ?? '?'} cm{p.heightCm != null && p.heightSource === 'estimated' ? ' (est.)' : ''}
            {CONDITION_LIST.filter(x => conds.on[x.key]).map(x => ` · ${x.label.toLowerCase()}`).join('')}{c.burns?.tbsaPercent ? ` ${c.burns.tbsaPercent}%` : ''}
          </p>
          <button type="button" className="text-emerald-700 underline" onClick={props.onEditContext}>Edit patient and context</button>
        </div>
        {(p.weightKg == null || p.heightCm == null) && (
          <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-amber-900" data-testid="body-missing">
            {p.weightKg == null && p.heightCm == null ? 'No weight or height' : p.weightKg == null ? 'No weight' : 'No height'} on record.
            If the patient cannot be weighed or stood, enter the MUAC and knee height (or tibial length) on the{' '}
            <button type="button" className="underline font-medium" onClick={props.onEditContext}>Assessment tab</button>: the estimates are used here.
          </p>
        )}
        <FeedingRouteFields value={feeding} preparation onChange={fd => props.onContext({ ...props.context, feeding: fd })} />
        <p className={`rounded-lg px-3 py-2 ${tubeFeed ? 'bg-indigo-50 border border-indigo-200 text-indigo-900' : 'bg-gray-50 border text-gray-700'}`} data-testid="feeding-summary">
          <b>Feeding:</b> {feeding ? feedingSummary(feeding) : 'by mouth (not recorded yet: choose above)'}.
          {tubeFeed && ' The plan is 6 tube feeds a day (06:00 to 21:00).'}
        </p>
        <ConditionsPanel value={conds} onChange={setConds} applied={applied} sources={condSources} />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label>Goal
            <select className="input w-full" value={goal} onChange={e => setGoal(e.target.value as PlannerForm['goal'])}>
              <option value="maintain">Maintain / heal</option><option value="gain">Weight gain</option><option value="loss">Weight loss</option>
            </select>
          </label>
          {/* Target weight kept in kg as always; typed in kg or lb. */}
          {goal !== 'maintain' && <label>Target weight<UnitNumberField analyte="weight" storedUnit="kg" className="input w-full" value={targetWeight} onChange={t => setTargetWeight(num(t))} /></label>}
          <label>Energy kcal/day <span className="text-gray-400">(blank = engine)</span><input type="number" className="input w-full" value={energyKcal ?? ''} onChange={e => setEnergyKcal(num(e.target.value))} /></label>
          <label>Protein g/day <span className="text-gray-400">(blank = engine)</span><input type="number" className="input w-full" value={proteinG ?? ''} onChange={e => setProteinG(num(e.target.value))} /></label>
          <label>Start date<input type="date" className="input w-full" value={start} onChange={e => setStart(e.target.value)} /></label>
          {!tubeFeed && (
            <label>Snacks per day
              <select className="input w-full" value={snacks ?? ''} onChange={e => setSnacks((num(e.target.value) as 2 | 3) ?? undefined)}>
                <option value="">Engine default</option><option value="2">2 (mid-morning, afternoon)</option><option value="3">3 (+ evening)</option>
              </select>
            </label>
          )}
          {!tubeFeed && (
            <label>Texture
              <select className="input w-full" value={restrictions.texture ?? 'regular'} data-testid="plan-texture" onChange={e => setR({ texture: e.target.value as TextureLevel })}>
                {['regular', 'soft', 'minced', 'pureed', 'liquid'].map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          <label>Budget
            <select className="input w-full" value={restrictions.budget ?? 'high'} onChange={e => setR({ budget: e.target.value as PlanRestrictions['budget'] })}>
              <option value="low">Low cost only</option><option value="medium">Up to medium</option><option value="high">No limit</option>
            </select>
          </label>
          <label>Prepared by
            <select className="input w-full" value={restrictions.preparer ?? 'family'} onChange={e => setR({ preparer: e.target.value as PlanRestrictions['preparer'] })}>
              <option value="family">Family (home / market)</option><option value="hospital_kitchen">Hospital kitchen</option>
            </select>
          </label>
          <label>Sodium limit mg/day<input type="number" className="input w-full" value={applied.restrictions.sodiumMgMax ?? ''} onChange={e => setR({ sodiumMgMax: num(e.target.value) })} /></label>
        </div>
        {goal === 'loss' && (c.majorWound || c.sepsis || c.burns?.tbsaPercent || c.malignancy) && (
          <div className="grid grid-cols-2 gap-3 bg-amber-50 p-2 rounded">
            <p className="col-span-2 text-amber-800">Weight loss in a catabolic state needs a recorded clinician override.</p>
            <label>Override by<input className="input w-full" value={overrideBy} onChange={e => setOverrideBy(e.target.value)} /></label>
            <label>Reason<input className="input w-full" value={overrideReason} onChange={e => setOverrideReason(e.target.value)} /></label>
          </div>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span className="text-gray-500">Food allergies:</span>
          {ALLERGIES.map(([tag, label]) => (
            <label key={tag} className="flex items-center gap-1"><input type="checkbox" checked={!!restrictions.allergies?.includes(tag)} onChange={e => setR({ allergies: toggleIn(restrictions.allergies, tag, e.target.checked) })} />{label}</label>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span className="text-gray-500">Diet:</span>
          {RELIGIOUS.map(([tag, label]) => (
            <label key={tag} className="flex items-center gap-1"><input type="checkbox" checked={!!restrictions.religious?.includes(tag)} onChange={e => setR({ religious: toggleIn(restrictions.religious, tag, e.target.checked) })} />{label}</label>
          ))}
          <label className="flex items-center gap-1"><input type="checkbox" checked={igbo} onChange={e => setIgbo(e.target.checked)} />Igbo food names</label>
        </div>
        {tubeFeed === 'formula' && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3 space-y-2" data-testid="formula-fields">
            <p className="font-medium text-indigo-900">Commercial feed: values from the label</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label>Product<input className="input w-full" value={formula.product} onChange={e => setFormula({ ...formula, product: e.target.value })} placeholder="Name on the pack" /></label>
              <label>Energy kcal per mL<input className="input w-full" type="number" step="0.1" value={formula.kcal} onChange={e => setFormula({ ...formula, kcal: e.target.value })} placeholder="e.g. 1.0" data-testid="formula-kcal" /></label>
              <label>Protein g per mL<input className="input w-full" type="number" step="0.01" value={formula.protein} onChange={e => setFormula({ ...formula, protein: e.target.value })} placeholder="e.g. 0.04" data-testid="formula-protein" /></label>
              <label>Water mL per 100 mL <span className="text-gray-400">(if on the label)</span><input className="input w-full" type="number" value={formula.water} onChange={e => setFormula({ ...formula, water: e.target.value })} placeholder="e.g. 84" /></label>
            </div>
          </div>
        )}
        {!tubeFeed && <details>
          <summary className="cursor-pointer text-gray-600">Oral nutritional supplement (if food alone cannot meet the targets)</summary>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-2">
            <label className="flex items-center gap-1 col-span-2 sm:col-span-5"><input type="checkbox" checked={ons.use} onChange={e => setOns({ ...ons, use: e.target.checked })} />Allow an ONS, values from the product label:</label>
            <input className="input" placeholder="Product" value={ons.product} onChange={e => setOns({ ...ons, product: e.target.value })} />
            <input className="input" placeholder="kcal per unit" type="number" value={ons.kcal} onChange={e => setOns({ ...ons, kcal: e.target.value })} />
            <input className="input" placeholder="protein g per unit" type="number" value={ons.protein} onChange={e => setOns({ ...ons, protein: e.target.value })} />
            <input className="input" placeholder="unit" value={ons.unit} onChange={e => setOns({ ...ons, unit: e.target.value })} />
            <input className="input" placeholder="max units/day" type="number" value={ons.max} onChange={e => setOns({ ...ons, max: e.target.value })} />
          </div>
        </details>}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(NO_EDITS, null)}>{busy ? 'Planning…' : tubeFeed ? 'Generate 7-day feeding plan' : 'Generate 7-day plan'}</button>
          {plan && <button type="button" className="btn btn-secondary flex items-center gap-1" disabled={busy} onClick={() => run({ ...edits, seed: edits.seed + 1 }, plan)}><RefreshCw size={16} />New menu (keep locked days)</button>}
        </div>
        {edits.avoid.length > 0 && (
          <p className="text-xs text-gray-600">Swapped out: {edits.avoid.join(', ')}{' '}
            <button type="button" className="underline" onClick={() => run({ ...edits, avoid: [] }, plan)}>bring back</button></p>
        )}
      </div>

      {result && result.status === 'refer' && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-800">
          <p className="font-semibold">{result.message}</p>
          <p className="text-sm">{result.reason} No meal plan is generated: refer to a dietitian.</p>
        </div>
      )}
      {result && result.status === 'blocked' && <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-900 text-sm">{result.reason}</div>}
      {result && result.status === 'not_computable' && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-900 text-sm">Targets cannot be calculated yet. Missing: {result.missing.join(', ')}. Record them (or enter energy and protein yourself).</div>
      )}
      {result && result.status === 'infeasible' && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-900 text-sm space-y-2">
          <p className="font-semibold">The foods cannot meet these targets on every day.</p>
          <p>{result.summary}</p>
          <ul className="list-disc pl-5">{[...new Set(result.conflicts.flatMap(x => x.suggestions))].map((s, i) => <li key={i}>{s}</li>)}</ul>
          {result.engineTargets.protein.low !== null && result.engineTargets.protein.low < result.engineTargets.protein.planned && (
            <button type="button" className="btn btn-secondary" onClick={() => { setProteinG(result.engineTargets.protein.low); toast('Protein set to the low end of the engine range; generate again.'); }}>
              Plan protein at {result.engineTargets.protein.low} g (low end of the engine range {result.engineTargets.protein.low}–{result.engineTargets.protein.high} g)
            </button>
          )}
        </div>
      )}

      {plan && proteinReductionNote(plan) && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-sm text-amber-900 font-medium">{proteinReductionNote(plan)}</div>
      )}
      {plan && result?.status === 'draft' && (
        approval ? (
          <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 flex flex-wrap items-center gap-3" data-testid="meal-plan-approved">
            <CheckCircle2 className="text-emerald-600 shrink-0" size={28} />
            <div className="flex-1 min-w-[12rem]">
              <p className="font-semibold text-emerald-900">Approved by {approval.byName} on {format(approval.at, 'd MMM yyyy, HH:mm')}</p>
              <p className="text-sm text-emerald-800">The PDF prints it as an approved plan, without the draft notice. Generating or swapping foods makes a new draft that needs approval again.</p>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 flex flex-wrap items-center gap-3" data-testid="meal-plan-unapproved">
            <div className="flex-1 min-w-[12rem]">
              <p className="font-semibold text-amber-900">Not yet approved: the PDF will say “Draft for clinician review”</p>
              <p className="text-sm text-amber-800">{canApprove ? 'Check the targets, foods and amounts, then approve. Approval saves the plan to the patient.' : 'A doctor or a dietitian approves the plan.'}</p>
            </div>
            {canApprove && (
              <button type="button" className="btn bg-emerald-600 hover:bg-emerald-700 text-white text-base px-6 py-3 flex items-center gap-2 shadow" disabled={approving} onClick={approve} data-testid="meal-plan-approve">
                <CheckCircle2 size={20} />{approving ? 'Approving…' : 'Approve this plan'}
              </button>
            )}
          </div>
        )
      )}
      {plan && result?.status === 'draft' && (
        <WeekView plan={plan} edits={edits} day={day} setDay={setDay} igbo={igbo}
          onSwap={it => run(swapItem(edits, it.componentId), plan)}
          onLock={d => setEdits(toggleDayLock(edits, d))}
          actions={(
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary flex items-center gap-1" onClick={() => void save()}><Save size={16} />{saved ? `Saved (v${saved.version})` : 'Save to patient'}</button>
              <button type="button" className="btn btn-secondary flex items-center gap-1" onClick={download} data-testid="meal-plan-pdf"><FileDown size={16} />{approval ? 'PDF (approved)' : 'PDF (draft)'}</button>
              <button type="button" className="btn btn-secondary flex items-center gap-1" onClick={share}><Share2 size={16} />Share (WhatsApp)</button>
            </div>
          )}
          warnings={result.warnings}
        />
      )}

      <SavedPlans plans={props.plans} onOpen={pl => {
        const o = pl.optimiser;
        if (!o) return;
        setResult({ status: 'draft', plan: o.plan, request: o.request, warnings: [], engineTargets: { energyKcal: o.plan.targets.energyKcal, protein: { planned: o.plan.targets.protein.min, low: null, high: null, method: null }, derivation: o.plan.targets.derivation } });
        setSaved(pl); setEdits(NO_EDITS); setDay(0);
        if (pl.startDate) setStart(format(new Date(pl.startDate), 'yyyy-MM-dd'));
      }} />
    </div>
  );
}

function WeekView({ plan, edits, day, setDay, igbo, onSwap, onLock, actions, warnings }: {
  plan: WeeklyMealPlan; edits: PlanEdits; day: number; setDay: (d: number) => void; igbo: boolean;
  onSwap: (it: PlanItem) => void; onLock: (day: number) => void; actions: React.ReactNode; warnings: string[];
}) {
  const d = plan.days[Math.min(day, plan.days.length - 1)];
  const shopping = useMemo(() => shoppingList(plan), [plan]);
  const recipes = useMemo(() => recipeCards(plan), [plan]);
  const w = plan.weekly;
  const locked = edits.lockedDays.includes(d.day);
  return (
    <div className="space-y-3">
      <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 text-sm flex flex-wrap justify-between gap-2">
        <div>
          <p className="font-semibold">Week: {w.averages.kcal} kcal/day (<span className={pctClass(w.vsTargets.energyPercent)}>{w.vsTargets.energyPercent}%</span> of {plan.targets.energyKcal}) · protein {w.averages.proteinG} g (<span className={pctClass(Math.min(100, w.vsTargets.proteinPercent))}>{w.vsTargets.proteinPercent}%</span> of {plan.targets.protein.min} g)</p>
          {plan.feedingProduct
            ? <p className="text-gray-600">Commercial feed: carbohydrate, fat and fibre are as on the feed's label.</p>
            : <p className="text-gray-600">Carbohydrate {w.vsTargets.carbohydratePercentEnergy}% · fat {w.vsTargets.fatPercentEnergy}% · protein {w.vsTargets.proteinPercentEnergy}% of energy · fibre {w.averages.fibreG} g/day</p>}
          <p className="text-xs text-amber-800 mt-1">{plan.notice}</p>
        </div>
        {actions}
      </div>
      <div className="flex flex-wrap gap-1">
        {plan.days.map((x, i) => (
          <button key={x.day} type="button" onClick={() => setDay(i)}
            className={`px-3 py-1.5 rounded-full text-sm border flex items-center gap-1 ${i === day ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white'}`}>
            {edits.lockedDays.includes(x.day) && <Lock size={12} />}{x.label}
          </button>
        ))}
      </div>
      <TubeDayPanel plan={plan} day={d} />
      <div className="bg-white rounded-xl border overflow-x-auto">
        <div className="flex justify-between items-center p-3 border-b">
          <p className="font-semibold">{d.label}: {d.totals.kcal} kcal (<span className={pctClass(d.checks.energyPercentOfTarget)}>{d.checks.energyPercentOfTarget}%</span>) · protein {d.totals.proteinG} g (<span className={pctClass(Math.min(100, d.checks.proteinPercentOfTarget))}>{d.checks.proteinPercentOfTarget}%</span>)</p>
          <button type="button" className="btn btn-secondary text-sm flex items-center gap-1" onClick={() => onLock(d.day)}>{locked ? <><Lock size={14} />Locked</> : <><Unlock size={14} />Lock day</>}</button>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-600 text-left">
            <tr><th className="p-2">Food</th><th className="p-2">Amount</th><th className="p-2">Weight</th><th className="p-2">Household measure</th><th className="p-2 text-right">kcal</th><th className="p-2 text-right">Prot g</th><th className="p-2 text-right">Carb g</th><th className="p-2 text-right">Fat g</th><th className="p-2 text-right">Fibre g</th><th /></tr>
          </thead>
          <tbody>
            {d.meals.filter(m => m.items.length).map(m => (
              <MealRows key={m.slot} meal={m} igbo={igbo} locked={locked} onSwap={onSwap} />
            ))}
            <tr className="bg-emerald-50 font-semibold border-t">
              <td className="p-2" colSpan={4}>Day total (target {d.energyTargetKcal} kcal, protein ≥ {d.protein.min} g)</td>
              <td className="p-2 text-right">{d.totals.kcal}</td><td className="p-2 text-right">{d.totals.proteinG}</td><td className="p-2 text-right">{d.totals.carbohydrateG}</td><td className="p-2 text-right">{d.totals.fatG}</td><td className="p-2 text-right">{d.totals.fibreG}</td><td />
            </tr>
          </tbody>
        </table>
        {d.drinkingWaterMl > 0 && !tubeFeedOf(plan.restrictions.feeding) && <p className="p-3 text-sm text-gray-600">Drinking water: about {d.drinkingWaterMl} mL across the day.</p>}
        {d.checks.failures.length > 0 && <ul className="p-3 text-sm text-amber-800 list-disc pl-8">{d.checks.failures.map((f, i) => <li key={i}>{f}</li>)}</ul>}
      </div>
      <FeedingInstructions plan={plan} />
      {shopping.length > 0 && <details className="bg-white rounded-xl border p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Shopping list for the week ({shopping.length} items)</summary>
        <table className="w-full mt-2">
          <tbody>{shopping.map(s => (
            <tr key={s.key} className="border-t"><td className="py-1 pr-2">{s.name}{s.standIn ? <span className="text-gray-500"> (WAFCT stand-in: {s.standIn})</span> : null}</td><td className="py-1 pr-2 whitespace-nowrap">{s.quantity}{s.basis === 'cooked' ? ' cooked' : ''}</td><td className="py-1 text-gray-600">{[s.pieces, s.marketUnit].filter(Boolean).join('; ')}</td></tr>
          ))}</tbody>
        </table>
        <p className="text-xs text-gray-500 mt-1">Edible weights; buy extra for peel, bones and waste.</p>
      </details>}
      <details className="bg-white rounded-xl border p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Recipes: raw ingredients for one portion ({recipes.length})</summary>
        {recipes.map(r => (
          <div key={r.id} className="border-t py-1"><b>{r.name}</b> · {r.portionLabel} · {r.portionsInWeek} portion(s) this week<br />
            <span className="text-gray-600">{r.perPortion.map(i => `${i.name} ${i.grams} g`).join('; ')}</span></div>
        ))}
      </details>
      {(warnings.length > 0 || plan.warnings.length > 0) && (
        <details className="bg-white rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Notes and how the targets were set</summary>
          <ul className="list-disc pl-5 text-gray-700">{[...new Set([...warnings, ...plan.warnings, ...plan.targets.derivation])].map((x, i) => <li key={i}>{x}</li>)}</ul>
        </details>
      )}
      <p className="text-xs text-gray-500 italic">{FOOD_COMPOSITION_ACKNOWLEDGEMENT}</p>
    </div>
  );
}

/** A tube plan's day: what to blend (or how much feed), the feeds, and the fluid. */
function TubeDayPanel({ plan, day }: { plan: WeeklyMealPlan; day: WeeklyMealPlan['days'][number] }) {
  const t = tubeDayOf(plan, day);
  if (!t) return null;
  return (
    <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-sm space-y-2" data-testid="tube-day">
      <p className="font-semibold text-indigo-900">{day.label}: tube feeds</p>
      {t.kind === 'blended' && (
        <table className="w-full bg-white rounded border text-sm">
          <thead className="bg-gray-50 text-xs text-gray-600 text-left">
            <tr><th className="p-2">The day's food (cook and blend)</th><th className="p-2">For the day</th><th className="p-2">One feed's share</th><th className="p-2">First</th></tr>
          </thead>
          <tbody>
            {t.blend.foods.map(f => (
              <tr key={f.name} className="border-t align-top">
                <td className="p-2">{f.name}</td>
                <td className="p-2 whitespace-nowrap">{f.amount}{f.grams !== null && !f.amount.endsWith(' g') ? <span className="text-gray-500"> (≈{f.grams} g)</span> : null}</td>
                <td className="p-2 whitespace-nowrap">{f.perFeedGrams !== null ? `≈${f.perFeedGrams} g` : '—'}</td>
                <td className="p-2 text-xs text-gray-600">{f.note ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ul className="list-disc pl-5" data-testid="tube-day-lines">{tubeDayLines(t).map(l => <li key={l}>{l}</li>)}</ul>
      <div className="flex flex-wrap gap-1.5">
        {(t.kind === 'blended' ? t.blend.feeds : t.feeds).map(f => (
          <span key={f.feed} className="px-2 py-1 rounded bg-white border text-xs">Feed {f.feed} · {f.time} · {f.volumeMl} mL</span>
        ))}
      </div>
    </div>
  );
}

/** How to prepare and give the feeds, care for the tube, and when to call (or the swallowing advice). */
function FeedingInstructions({ plan }: { plan: WeeklyMealPlan }) {
  const sections = feedingSections(plan.restrictions.feeding);
  if (!sections.length) return null;
  return (
    <details className="bg-white rounded-xl border p-3 text-sm" open data-testid="feeding-instructions">
      <summary className="cursor-pointer font-semibold">{tubeFeedOf(plan.restrictions.feeding) ? 'How to prepare and give the feeds, and care for the tube' : 'Preparing the food and eating safely'}</summary>
      {sections.map(s => (
        <div key={s.heading} className="mt-2">
          <p className="font-medium">{s.heading}{s.draft && <span className="ml-2 text-xs font-normal text-amber-700">Draft wording, awaiting clinical sign-off.</span>}</p>
          <ul className="list-disc pl-5 text-gray-700">{s.lines.map(l => <li key={l}>{l}</li>)}</ul>
        </div>
      ))}
    </details>
  );
}

function MealRows({ meal, igbo, locked, onSwap }: { meal: WeeklyMealPlan['days'][number]['meals'][number]; igbo: boolean; locked: boolean; onSwap: (it: PlanItem) => void }) {
  return (
    <>
      <tr className="bg-gray-50 border-t"><td className="p-2 font-semibold" colSpan={10}>{meal.label} <span className="text-gray-500 font-normal">{meal.time} · {meal.totals.kcal} kcal · protein {meal.totals.proteinG} g · carbohydrate {meal.totals.carbohydrateG} g</span></td></tr>
      {meal.items.map((it, i) => {
        const ing = recipeIngredientsFor(it);
        const weight = it.rawGrams !== null && it.cookedGrams !== null && it.rawGrams !== it.cookedGrams ? `raw ${it.rawGrams} g / cooked ${it.cookedGrams} g`
          : it.rawGrams !== null ? `${it.rawGrams} g${it.source.kind === 'recipe' ? ' raw ingredients' : ''}` : it.cookedGrams !== null ? `cooked ${it.cookedGrams} g` : '—';
        return (
          <tr key={`${it.componentId}-${i}`} className="border-t align-top">
            <td className="p-2">{it.name}{igbo && it.igboName && it.igboName !== it.name ? <span className="text-emerald-700"> ({it.igboName})</span> : null}
              {ing.length > 0 && <span className="block text-xs text-gray-500">{ing.map(g => `${g.name} ${g.grams} g`).join(', ')}</span>}</td>
            <td className="p-2 whitespace-nowrap">{it.amount.label}</td>
            <td className="p-2 text-xs">{weight}</td>
            <td className="p-2 text-xs">{it.householdMeasure}</td>
            <td className="p-2 text-right">{it.kcal}</td><td className="p-2 text-right">{it.proteinG}</td><td className="p-2 text-right">{it.carbohydrateG}</td><td className="p-2 text-right">{it.fatG}</td><td className="p-2 text-right">{f1(itemFibreG(it))}</td>
            <td className="p-2">{!locked && it.source.kind !== 'product' && (
              <button type="button" title="Swap this food out and re-solve the week (locked days stay)" className="text-gray-500 hover:text-emerald-700" onClick={() => onSwap(it)}><Repeat size={16} /></button>
            )}</td>
          </tr>
        );
      })}
    </>
  );
}

function SavedPlans({ plans, onOpen }: { plans: NutritionPlan[]; onOpen: (p: NutritionPlan) => void }) {
  if (!plans.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Saved meal plans</h3>
      {plans.map(pl => (
        <div key={pl.id} className="bg-white rounded-lg border p-3 text-sm flex flex-wrap items-center gap-x-6 gap-y-1">
          <span className="font-medium">{pl.createdAt ? format(new Date(pl.createdAt), 'd MMM yyyy') : '—'}</span>
          <span>{pl.calorieTarget} kcal · protein {pl.proteinTarget} g</span>
          <span>{pl.planType}{pl.version ? ` · v${pl.version}` : ''} · {pl.approvalStatus ?? pl.status}</span>
          {pl.optimiser
            ? <button type="button" className="text-emerald-700 underline" onClick={() => onOpen(pl)}>Open (PDF, re-solve)</button>
            : <span className="text-gray-500">older plan: {pl.mealPlans?.length ?? 0} day(s), read-only</span>}
        </div>
      ))}
    </div>
  );
}
