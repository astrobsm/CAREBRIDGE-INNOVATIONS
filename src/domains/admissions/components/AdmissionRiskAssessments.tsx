/**
 * Integrated Risk Assessments for Admission Form
 * AstroHEALTH Innovations in Healthcare
 *
 * Step 2 of New Patient Admission. The tool for each risk is chosen from the
 * patient's age (../risk/ageGroups.ts — shown with the reason, and can be
 * changed), and the comorbidities (step 1 plus the patient record) pre-fill
 * the matching items in every tool (../risk/comorbidityRiskMap.ts), marked
 * "from comorbidities — confirm":
 *   - VTE: Caprini (adults) or paediatric VTE risk factors (under 18)
 *   - Pressure injury: Braden (8+), Braden Q (21 days–8 years) or the
 *     neonatal skin and device check (under 21 days)
 *   - Nutrition: MUST (adults; plus MNA-SF from 65) or STRONGkids (under 18)
 *   - Falls: Morse (adults) or Humpty Dumpty (under 18)
 *   - 7-day meal plan and drug allergies, as before
 *   - Summary: every tool's score, band and key recommendations
 *
 * Everything is saved with the admission in Admission.riskAssessments (the
 * cloud admissions.risk_assessments JSONB) — the existing dvtCaprini /
 * pressureSore / nutritional / mealPlan / drugAllergies keys unchanged, plus
 * toolSelection, itemTools, comorbiditiesConsidered and summary.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Pill,
  Apple,
  Heart,
  ChevronRight,
  CheckCircle2,
  Footprints,
  ClipboardList,
  Info,
} from 'lucide-react';

// Import individual assessment components
import DVTCapriniAssessment, { type DVTAssessmentResult } from './DVTCapriniAssessment';
import PressureSoreAssessment, { type PressureSoreAssessmentResult } from './PressureSoreAssessment';
import NutritionalRiskAssessment, { type NutritionalAssessmentResult } from './NutritionalRiskAssessment';
import MealPlanGenerator, { type WeeklyMealPlan } from './MealPlanGenerator';
import DrugAllergyAssessment, { type AllergyAssessmentResult } from './DrugAllergyAssessment';
import ItemToolAssessment from './ItemToolAssessment';
import {
  AGE_GROUP_LABEL, ageText, selectTools, TOOL_ALTERNATIVES,
  type AgeGroup, type FallsTool, type NutritionTool, type PatientAge, type PressureTool, type VteTool,
} from '../risk/ageGroups';
import { prefillFromComorbidities } from '../risk/comorbidityRiskMap';
import type { ItemToolId, RiskDomain, ToolContext } from '../risk/tools';
import { buildRiskSummary, DOMAIN_LABEL, highRiskAlerts, type ItemToolResult, type RiskSummaryRow } from '../risk/summary';

// ============================================
// TYPES
// ============================================

export interface PatientBasicInfo {
  id: string;
  name: string;
  hospitalNumber: string;
  age: number;
  gender: 'Male' | 'Female';
  weight?: number;
  height?: number;
  bmi?: number;
  /** Age from the date of birth in days / months / years (chooses the tools); null when unknown. */
  ageDetail?: PatientAge | null;
}

export interface AdmissionToolSelection {
  ageGroup: AgeGroup;
  ageText: string;
  vte: VteTool;
  pressure: PressureTool;
  nutrition: NutritionTool;
  nutritionExtra?: 'mnaSf';
  falls: FallsTool;
  /** Domains where the clinician changed the tool chosen from the age. */
  overridden: RiskDomain[];
}

export interface AdmissionRiskAssessments {
  dvtCaprini?: DVTAssessmentResult;
  pressureSore?: PressureSoreAssessmentResult;
  nutritional?: NutritionalAssessmentResult;
  mealPlan?: WeeklyMealPlan;
  drugAllergies?: AllergyAssessmentResult;
  /** The tools used, from the age (and any override). */
  toolSelection?: AdmissionToolSelection;
  /** Paediatric VTE, Braden Q, neonatal check, STRONGkids, MNA-SF, Morse, Humpty Dumpty. */
  itemTools?: Partial<Record<ItemToolId, ItemToolResult>>;
  /** The comorbidities the tools were pre-filled from. */
  comorbiditiesConsidered?: string[];
  /** One row per chosen tool: score, band, key recommendations. */
  summary?: RiskSummaryRow[];
  completedAt?: Date;
}

type AssessmentTab = 'vte' | 'pressure' | 'nutrition' | 'nutritionExtra' | 'falls' | 'mealplan' | 'allergies' | 'summary';

interface Props {
  patientInfo: PatientBasicInfo;
  onAssessmentsComplete?: (assessments: AdmissionRiskAssessments) => void;
  initialAssessments?: AdmissionRiskAssessments;
  compact?: boolean;
  /** Comorbidities from step 1 and the patient record (labels or free text). */
  comorbidities?: string[];
  /** Allergies ticked in step 1. */
  allergies?: string[];
}

const TOOL_LABEL: Record<string, string> = {
  caprini: 'Caprini (adults)', paedVte: 'Paediatric VTE risk factors',
  braden: 'Braden (8 years and over)', bradenQ: 'Braden Q (21 days–8 years)', neonatalSkin: 'Neonatal skin and device check',
  must: 'MUST (adults)', strongKids: 'STRONGkids (children)', mnaSf: 'MNA-SF (65 and over)',
  morse: 'Morse Fall Scale (adults)', humptyDumpty: 'Humpty Dumpty (children)',
};

const SEVERITY_BADGE: Record<RiskSummaryRow['severity'], string> = {
  high: 'bg-red-100 text-red-700', moderate: 'bg-amber-100 text-amber-800', low: 'bg-green-100 text-green-700', not_done: 'bg-gray-100 text-gray-600',
};

// ============================================
// COMPONENT
// ============================================

export default function AdmissionRiskAssessments({
  patientInfo,
  onAssessmentsComplete,
  initialAssessments = {},
  compact = false,
  comorbidities = [],
  allergies = [],
}: Props) {
  const [activeTab, setActiveTab] = useState<AssessmentTab>('vte');
  const [assessments, setAssessments] = useState<AdmissionRiskAssessments>(initialAssessments);

  // ── Tool choice from the age, with overrides ──
  // Keyed on primitives: the parent passes new arrays / objects each render,
  // and the save effect below must only run when something really changed.
  const ageKey = patientInfo.ageDetail ? patientInfo.ageDetail.days : -1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const auto = useMemo(() => selectTools(patientInfo.ageDetail ?? null), [ageKey]);
  const [override, setOverride] = useState<Partial<{ vte: VteTool; pressure: PressureTool; nutrition: NutritionTool; falls: FallsTool }>>(() => {
    const s = initialAssessments.toolSelection;
    if (!s) return {};
    const o: Partial<{ vte: VteTool; pressure: PressureTool; nutrition: NutritionTool; falls: FallsTool }> = {};
    for (const d of s.overridden ?? []) (o as Record<string, string>)[d] = (s as unknown as Record<string, string>)[d];
    return o;
  });
  const chosen = {
    vte: override.vte ?? auto.vte.tool,
    pressure: override.pressure ?? auto.pressure.tool,
    nutrition: override.nutrition ?? auto.nutrition.tool,
    falls: override.falls ?? auto.falls.tool,
  };
  const reasonOf = (d: 'vte' | 'pressure' | 'nutrition' | 'falls') =>
    override[d] && override[d] !== auto[d].tool ? `Changed by the clinician (the age suggests ${TOOL_LABEL[auto[d].tool]}).` : auto[d].reason;

  const ageYears = patientInfo.ageDetail?.years ?? (patientInfo.age || null);
  const ctx: ToolContext = useMemo(() => ({ ageYears, ageMonths: patientInfo.ageDetail?.months ?? null }), [ageYears, patientInfo.ageDetail?.months]);

  // ── Pre-fill from the comorbidities ──
  const comorbidityKey = comorbidities.join('\u0001');
  const prefill = useMemo(
    () => prefillFromComorbidities(comorbidities, { ageYears, sex: patientInfo.gender, bmi: patientInfo.bmi }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [comorbidityKey, ageYears, patientInfo.gender, patientInfo.bmi],
  );

  // ── Tabs ──
  const tabs: { id: AssessmentTab; label: string; icon: typeof Activity; color: string }[] = [
    { id: 'vte', label: chosen.vte === 'caprini' ? 'VTE (Caprini)' : 'VTE (paediatric)', icon: Heart, color: 'text-red-600' },
    { id: 'pressure', label: chosen.pressure === 'braden' ? 'Pressure (Braden)' : chosen.pressure === 'bradenQ' ? 'Pressure (Braden Q)' : 'Pressure (neonatal)', icon: Activity, color: 'text-orange-600' },
    { id: 'nutrition', label: chosen.nutrition === 'must' ? 'Nutrition (MUST)' : 'Nutrition (STRONGkids)', icon: Apple, color: 'text-green-600' },
    ...(auto.nutritionExtra ? [{ id: 'nutritionExtra' as const, label: 'Nutrition (MNA-SF)', icon: Apple, color: 'text-green-700' }] : []),
    { id: 'falls', label: chosen.falls === 'morse' ? 'Falls (Morse)' : 'Falls (Humpty Dumpty)', icon: Footprints, color: 'text-indigo-600' },
    { id: 'mealplan', label: 'Meal Plan', icon: Apple, color: 'text-emerald-600' },
    { id: 'allergies', label: 'Drug Allergies', icon: Pill, color: 'text-purple-600' },
    { id: 'summary', label: 'Summary', icon: ClipboardList, color: 'text-blue-600' },
  ];

  // ── Summary and saving ──
  const summary = useMemo(() => buildRiskSummary({
    selection: { vte: { tool: chosen.vte, reason: '' }, pressure: { tool: chosen.pressure, reason: '' }, nutrition: { tool: chosen.nutrition, reason: '' }, falls: { tool: chosen.falls, reason: '' }, ...(auto.nutritionExtra ? { nutritionExtra: auto.nutritionExtra } : {}) },
    dvtCaprini: assessments.dvtCaprini, pressureSore: assessments.pressureSore, nutritional: assessments.nutritional,
    itemTools: assessments.itemTools, notes: prefill.notes,
  }), [assessments, chosen.vte, chosen.pressure, chosen.nutrition, chosen.falls, auto.nutritionExtra, prefill.notes]);

  const done = (tab: AssessmentTab): boolean => {
    switch (tab) {
      case 'vte': return chosen.vte === 'caprini' ? !!assessments.dvtCaprini : !!assessments.itemTools?.paedVte?.complete;
      case 'pressure': return chosen.pressure === 'braden' ? !!assessments.pressureSore : !!assessments.itemTools?.[chosen.pressure as ItemToolId]?.complete;
      case 'nutrition': return chosen.nutrition === 'must' ? !!assessments.nutritional : !!assessments.itemTools?.strongKids?.complete;
      case 'nutritionExtra': return !!assessments.itemTools?.mnaSf?.complete;
      case 'falls': return !!assessments.itemTools?.[chosen.falls]?.complete;
      case 'mealplan': return !!assessments.mealPlan;
      case 'allergies': return !!assessments.drugAllergies;
      case 'summary': return false;
    }
  };
  const scoredTabs = tabs.filter(t => t.id !== 'summary');
  const completedCount = scoredTabs.filter(t => done(t.id)).length;

  // Hand the parent the whole record whenever anything changes (ref: no loop).
  const cb = useRef(onAssessmentsComplete);
  cb.current = onAssessmentsComplete;
  const anyResult = !!(assessments.dvtCaprini || assessments.pressureSore || assessments.nutritional || assessments.mealPlan || assessments.drugAllergies
    || Object.keys(assessments.itemTools ?? {}).length);
  useEffect(() => {
    if (!anyResult) return;
    const overridden = (['vte', 'pressure', 'nutrition', 'falls'] as const).filter(d => override[d] && override[d] !== auto[d].tool);
    cb.current?.({
      ...assessments,
      toolSelection: {
        ageGroup: auto.ageGroup, ageText: ageText(patientInfo.ageDetail ?? null),
        vte: chosen.vte, pressure: chosen.pressure, nutrition: chosen.nutrition, falls: chosen.falls,
        ...(auto.nutritionExtra ? { nutritionExtra: 'mnaSf' as const } : {}),
        overridden: [...overridden],
      },
      comorbiditiesConsidered: prefill.recognised.map(r => r.label).concat(prefill.unrecognised),
      summary,
      completedAt: new Date(),
    });
    // The summary is derived from the rest; the inputs below drive this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assessments, summary, chosen.vte, chosen.pressure, chosen.nutrition, chosen.falls, anyResult]);

  const setItemTool = (r: ItemToolResult) =>
    setAssessments(prev => ({ ...prev, itemTools: { ...(prev.itemTools ?? {}), [r.toolId]: r } }));

  const alerts = [
    ...highRiskAlerts(summary),
    ...(assessments.drugAllergies?.highRiskPatient ? ['Drug allergy alert'] : []),
  ];

  const toolPicker = (domain: 'vte' | 'pressure' | 'nutrition' | 'falls') => (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
      <p className="text-slate-700 flex items-start gap-1.5">
        <Info size={14} className="mt-0.5 flex-shrink-0" />
        <span><strong>{TOOL_LABEL[chosen[domain]]}</strong> — {reasonOf(domain)}</span>
      </p>
      <label className="flex items-center gap-2 text-xs text-slate-600">
        Use instead
        <select
          className="input py-1 text-xs w-auto"
          value={chosen[domain]}
          onChange={e => setOverride(o => ({ ...o, [domain]: e.target.value }))}
        >
          {(TOOL_ALTERNATIVES[domain] as string[]).map(t => <option key={t} value={t}>{TOOL_LABEL[t]}</option>)}
        </select>
      </label>
    </div>
  );

  const itemTool = (toolId: ItemToolId, domain: RiskDomain) => (
    <ItemToolAssessment
      key={toolId}
      toolId={toolId}
      initialAnswers={assessments.itemTools?.[toolId]?.answers}
      prefill={prefill.answers[toolId]}
      prefillReasons={prefill.reasons[toolId]}
      ctx={ctx}
      notes={prefill.notes[domain]}
      onChange={setItemTool}
    />
  );

  return (
    <div className="space-y-4">
      {/* Age group and the comorbidities the tools were filled from */}
      <div className="text-xs text-gray-600 space-y-1">
        <p><strong>{AGE_GROUP_LABEL[auto.ageGroup]}</strong>{patientInfo.ageDetail ? ` · ${ageText(patientInfo.ageDetail)}` : ''}</p>
        {prefill.recognised.length + prefill.unrecognised.length > 0 ? (
          <p>
            Pre-filled from comorbidities: {prefill.recognised.map(r => r.label).join(', ') || 'none recognised'}
            {prefill.unrecognised.length > 0 && <span className="text-gray-500"> · not on the list, no score effect: {prefill.unrecognised.join(', ')}</span>}
          </p>
        ) : <p>No comorbidities recorded: nothing pre-filled.</p>}
      </div>

      {/* Risk Summary Alert (if any high risks) */}
      {alerts.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0" />
            <div>
              <p className="font-medium text-red-800">High Risk Alerts</p>
              <ul className="text-sm text-red-700 mt-1">
                {alerts.map((risk, i) => (
                  <li key={i}>• {risk}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-2 border-b pb-3" role="tablist">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isComplete = done(tab.id);
          const isActive = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all ${
                isActive
                  ? 'bg-blue-100 text-blue-700 font-medium'
                  : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Icon size={16} className={isActive ? tab.color : 'text-gray-400'} />
              <span className={compact ? 'hidden sm:inline' : ''}>{tab.label}</span>
              {isComplete && (
                <CheckCircle2 size={14} className="text-green-500" />
              )}
            </button>
          );
        })}
      </div>

      {/* Progress Indicator */}
      <div className="flex items-center justify-between text-sm">
        <span className="text-gray-500">
          {completedCount} of {scoredTabs.length} assessments completed
        </span>
        <div className="flex gap-1">
          {scoredTabs.map((tab) => (
            <div
              key={tab.id}
              className={`w-6 h-1 rounded-full ${
                done(tab.id) ? 'bg-green-500' : 'bg-gray-200'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Tab Content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${activeTab}-${activeTab === 'vte' ? chosen.vte : activeTab === 'pressure' ? chosen.pressure : activeTab === 'nutrition' ? chosen.nutrition : activeTab === 'falls' ? chosen.falls : ''}`}
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -10 }}
          className="min-h-[400px] space-y-3"
        >
          {activeTab === 'vte' && toolPicker('vte')}
          {activeTab === 'vte' && chosen.vte === 'caprini' && (
            <DVTCapriniAssessment
              patientAge={ageYears ?? undefined}
              patientBMI={patientInfo.bmi}
              patientInfo={{
                name: patientInfo.name,
                hospitalNumber: patientInfo.hospitalNumber,
                gender: patientInfo.gender,
              }}
              onAssessmentComplete={(result) => setAssessments(prev => ({ ...prev, dvtCaprini: result }))}
              initialSelectedFactors={assessments.dvtCaprini?.selectedFactors}
              prefillFactors={prefill.caprini.factors}
              prefillReasons={prefill.caprini.reasons}
              notes={prefill.notes.vte}
            />
          )}
          {activeTab === 'vte' && chosen.vte === 'paedVte' && itemTool('paedVte', 'vte')}

          {activeTab === 'pressure' && toolPicker('pressure')}
          {activeTab === 'pressure' && chosen.pressure === 'braden' && (
            <PressureSoreAssessment
              patientInfo={{
                name: patientInfo.name,
                hospitalNumber: patientInfo.hospitalNumber,
                gender: patientInfo.gender,
              }}
              onAssessmentComplete={(result) => setAssessments(prev => ({ ...prev, pressureSore: result }))}
              initialScores={assessments.pressureSore?.categoryScores}
              prefillScores={prefill.answers.braden}
              prefillReasons={prefill.reasons.braden}
              notes={prefill.notes.pressure}
            />
          )}
          {activeTab === 'pressure' && chosen.pressure !== 'braden' && itemTool(chosen.pressure as ItemToolId, 'pressure')}

          {activeTab === 'nutrition' && toolPicker('nutrition')}
          {activeTab === 'nutrition' && chosen.nutrition === 'must' && (
            <NutritionalRiskAssessment
              patientWeight={patientInfo.weight}
              patientHeight={patientInfo.height}
              patientInfo={{
                name: patientInfo.name,
                hospitalNumber: patientInfo.hospitalNumber,
                gender: patientInfo.gender,
                age: ageYears ?? undefined,
              }}
              onAssessmentComplete={(result) => setAssessments(prev => ({ ...prev, nutritional: result }))}
              initialScores={assessments.nutritional?.categoryScores}
              notes={prefill.notes.nutrition}
            />
          )}
          {activeTab === 'nutrition' && chosen.nutrition === 'strongKids' && itemTool('strongKids', 'nutrition')}

          {activeTab === 'nutritionExtra' && (
            <>
              <p className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm text-slate-700">{auto.nutritionExtra?.reason}</p>
              {itemTool('mnaSf', 'nutrition')}
            </>
          )}

          {activeTab === 'falls' && toolPicker('falls')}
          {activeTab === 'falls' && itemTool(chosen.falls, 'falls')}

          {activeTab === 'mealplan' && (
            <MealPlanGenerator
              patientInfo={{
                name: patientInfo.name,
                hospitalNumber: patientInfo.hospitalNumber,
              }}
              targetCalories={assessments.nutritional?.caloricTarget || 2000}
              targetProtein={assessments.nutritional?.proteinTarget || 60}
              mustScore={assessments.nutritional?.mustScore}
              onMealPlanGenerated={(plan) => setAssessments(prev => ({ ...prev, mealPlan: plan }))}
            />
          )}

          {activeTab === 'allergies' && (
            <DrugAllergyAssessment
              patientInfo={{
                name: patientInfo.name,
                hospitalNumber: patientInfo.hospitalNumber,
                gender: patientInfo.gender,
              }}
              onAssessmentComplete={(result) => setAssessments(prev => ({ ...prev, drugAllergies: result }))}
              initialAllergies={assessments.drugAllergies?.allergies}
              recordedAllergies={allergies}
            />
          )}

          {activeTab === 'summary' && (
            <div className="space-y-3">
              <h3 className="font-semibold text-gray-900">Risk assessment summary</h3>
              <p className="text-xs text-gray-500">Saved with the admission. Tools not yet assessed are listed so nothing is missed.</p>
              <div className="divide-y border rounded-lg">
                {summary.map(r => (
                  <div key={`${r.domain}-${r.toolId}`} className="p-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-gray-500">{DOMAIN_LABEL[r.domain]}</p>
                        <p className="font-medium text-gray-900">{r.toolName}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{r.scoreText}</span>
                        <span className={`px-2 py-0.5 rounded-full text-xs ${SEVERITY_BADGE[r.severity]}`}>{r.bandLabel}</span>
                      </div>
                    </div>
                    {r.recommendations.length > 0 && (
                      <ul className="text-sm text-gray-700">{r.recommendations.map(x => <li key={x}>• {x}</li>)}</ul>
                    )}
                    {r.notes.length > 0 && (
                      <ul className="text-xs text-blue-800">{r.notes.map(x => <li key={x}>• {x}</li>)}</ul>
                    )}
                  </div>
                ))}
                <div className="p-3 flex items-center justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-gray-500">Drug allergies</p>
                    <p className="font-medium text-gray-900">Drug allergy assessment</p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-xs ${assessments.drugAllergies ? (assessments.drugAllergies.highRiskPatient ? SEVERITY_BADGE.high : SEVERITY_BADGE.low) : SEVERITY_BADGE.not_done}`}>
                    {assessments.drugAllergies ? (assessments.drugAllergies.nkda ? 'NKDA' : `${assessments.drugAllergies.allergies.length} recorded`) : 'Not yet assessed'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Next Tab Button */}
      {activeTab !== 'summary' && (
        <div className="flex justify-end pt-4 border-t">
          <button
            type="button"
            onClick={() => {
              const currentIndex = tabs.findIndex(t => t.id === activeTab);
              if (currentIndex < tabs.length - 1) {
                setActiveTab(tabs[currentIndex + 1].id);
              }
            }}
            className="flex items-center gap-2 px-4 py-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
          >
            Next Assessment
            <ChevronRight size={18} />
          </button>
        </div>
      )}

      {completedCount === scoredTabs.length && (
        <div className="bg-green-50 border border-green-200 rounded-lg p-4 text-center">
          <CheckCircle2 className="w-8 h-8 text-green-600 mx-auto mb-2" />
          <p className="font-medium text-green-800">All Risk Assessments Completed</p>
          <p className="text-sm text-green-600 mt-1">
            Assessment data will be saved with the admission record
          </p>
        </div>
      )}
    </div>
  );
}
