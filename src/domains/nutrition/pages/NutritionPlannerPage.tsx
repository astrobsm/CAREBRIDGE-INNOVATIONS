/**
 * Nutrition planner (stage 5 of docs/NUTRITION_ENGINE.md): assessment,
 * food database, 7-day meal plans and target calculators, all on the adult
 * nutrition engine and the WAFCT 2019 data. The page's old food list, MUST
 * calculator and empty meal-plan generator are retired.
 *
 * Opened for one patient (?patientId=, from the patient's Quick actions or the
 * "Open with this patient" chips) it fills in the patient's demographics,
 * latest weight and height, conditions, allergies and assessments, and shows
 * the latest results a renal or diabetic diet depends on (RecordLabStrip),
 * with the options they point to as suggestions the clinician applies.
 */

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Apple, Calculator, Scale, Utensils } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { PatientSelector } from '../../../components/patient';
import { FOOD_COMPOSITION_ACKNOWLEDGEMENT } from '../data/foodSourceAcknowledgement';
import { listRecipes } from '../services/foodRepository';
import { loadFullFoodTable } from '../data/foods';
import { plannerCatalogue } from '../planner/catalogue';
import { buildPlanTargets } from '../planner/targets';
import { assessNutrition } from '../engine/assess';
import type { ClinicalContext, NutritionPatient } from '../engine/types';
import type { Range } from '../engine/estimate';
import AssessmentTab from './planner/AssessmentTab';
import FoodDatabaseTab from './planner/FoodDatabaseTab';
import MealPlanTab from './planner/MealPlanTab';
import { usePlannerPatient } from './planner/usePlannerPatient';
import RecordLabStrip from './planner/RecordLabStrip';
import RequestedTestsPanel from '../../investigations/components/RequestedTestsPanel';
import { useCalcRequestState } from '../../calculators/requests/calcRequests';
import { readMealPlanPreset } from '../../surgery/fitness/mealPlanHandoff';

type TabType = 'assessment' | 'foods' | 'meal-plans' | 'calculator';

const TABS: { id: TabType; label: string; icon: typeof Scale }[] = [
  { id: 'assessment', label: 'Assessment', icon: Scale },
  { id: 'foods', label: 'Food Database', icon: Apple },
  { id: 'meal-plans', label: 'Meal Plans', icon: Utensils },
  { id: 'calculator', label: 'Calculators', icon: Calculator },
];

export default function NutritionPlannerPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedPatientId = searchParams.get('patientId') ?? '';
  const tabParam = searchParams.get('tab') as TabType | null;
  // Targets handed over from the surgical fitness sheet (read once, on arrival).
  const [preset] = useState(() => readMealPlanPreset(searchParams));
  const [activeTab, setActiveTab] = useState<TabType>(tabParam ?? (linkedPatientId ? 'meal-plans' : 'assessment'));
  const [patientId, setPatientId] = useState(linkedPatientId);
  const [foodCount, setFoodCount] = useState<number | null>(null);

  useEffect(() => { setPatientId(linkedPatientId); }, [linkedPatientId]);
  useEffect(() => { loadFullFoodTable().then(t => setFoodCount(t.foods.length)).catch(() => setFoodCount(null)); }, []);

  const data = usePlannerPatient(patientId);
  const [patient, setPatient] = useState<NutritionPatient>({});
  const [context, setContext] = useState<ClinicalContext>({ setting: 'ward' });
  // Prefill once per patient; the clinician's edits are kept afterwards.
  const [filledFor, setFilledFor] = useState('');
  useEffect(() => {
    if (data && data.patient.id !== filledFor) {
      setPatient(data.prefill.patient);
      setContext(data.prefill.context);
      setFilledFor(data.patient.id);
    }
  }, [data, filledFor]);

  const choosePatient = (id: string | undefined) => {
    setPatientId(id ?? '');
    const next = new URLSearchParams(searchParams);
    if (id) next.set('patientId', id); else next.delete('patientId');
    setSearchParams(next, { replace: true });
  };

  const stats = useMemo(() => ({
    recipes: listRecipes().length,
    planner: plannerCatalogue().list.length,
  }), []);
  const ready = !!data && filledFor === data.patient.id;
  // "Request" marks for results the plan needs: kept for the browser session per patient
  // (a plan is not one saved form), as the calculators keep theirs.
  const labRequests = useCalcRequestState(patientId || null, 'nutrition-planner');

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Nutrition Planner</h1>
        <p className="text-gray-500 text-sm">Adult nutrition assessment and 7-day meal plans from the West African food composition data, for Enugu kitchens and markets.</p>
      </div>

      <div className="bg-white rounded-xl border p-4">
        <PatientSelector value={patientId || undefined} onChange={choosePatient} label="Patient" />
        {patientId && data === null && <p className="text-sm text-red-600 mt-2">This patient is not on this device.</p>}
      </div>

      {ready && data && (
        <>
          <RecordLabStrip labs={data.labs} patient={patient} context={context}
            onApply={option => setContext(c => ({ ...c, [option]: true }))} requests={labRequests} />
          <RequestedTestsPanel
            patientId={data.patient.id}
            patient={data.patient}
            answers={labRequests.map}
            sourceKey={labRequests.sourceKey}
            ensureSaved={async () => ({ sourceKey: labRequests.sourceKey })}
            context="Requested from the nutrition planner"
            sourceLabel="nutrition plan"
          />
        </>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat value={foodCount ?? '…'} label="WAFCT 2019 foods" />
        <Stat value={stats.recipes} label="Enugu / Nigerian recipes" />
        <Stat value={stats.planner} label="Foods and dishes the planner uses" />
        <Stat value={data ? `${data.assessments.length} / ${data.plans.length}` : '—'} label="This patient: assessments / plans" />
      </div>

      <div className="bg-white rounded-xl shadow-sm border">
        <div className="border-b overflow-x-auto">
          <div className="flex min-w-max">
            {TABS.map(tab => (
              <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-3 font-medium border-b-2 transition-colors ${activeTab === tab.id ? 'border-green-600 text-green-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
                <tab.icon size={18} />{tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="p-4 sm:p-6">
          {activeTab === 'foods' && <FoodDatabaseTab />}
          {activeTab === 'assessment' && (patientId && !ready ? <Loading /> : (
            <AssessmentTab patientId={patientId} userId={user?.id ?? ''} hospitalId={data?.patient.registeredHospitalId}
              patient={patient} context={context} onPatient={setPatient} onContext={setContext}
              prefill={data?.prefill ?? null} assessments={data?.assessments ?? []} labs={data?.labs} />
          ))}
          {activeTab === 'meal-plans' && (patientId && !ready ? <Loading /> : (
            <MealPlanTab key={patientId} patientId={patientId} userId={user?.id ?? ''}
              userName={user ? `${user.firstName} ${user.lastName}`.trim() : ''}
              userRole={user?.role}
              hospitalId={data?.patient.registeredHospitalId}
              practice={{ name: data?.hospitalName ?? 'AstroHEALTH clinic', phone: data?.hospitalPhone }}
              patient={patient} context={context} onContext={setContext}
              initialRestrictions={data?.prefill.restrictions ?? {}}
              prefillConditions={data?.prefill.conditions ?? null}
              diagnoses={data?.prefill.diagnoses ?? []}
              display={{
                name: data?.prefill.display.name ?? '', hospitalNumber: data?.prefill.display.hospitalNumber ?? '', phone: data?.prefill.display.phone ?? '',
                diagnoses: [...new Set((data?.prefill.diagnoses ?? []).map(d => d.value))],
                allergies: (data?.patient.allergies ?? []).filter(Boolean),
              }}
              plans={data?.plans ?? []}
              preset={preset && preset.energyKcal != null && patientId === linkedPatientId ? preset : null}
              onEditContext={() => setActiveTab('assessment')} />
          ))}
          {activeTab === 'calculator' && <CalculatorsTab patient={patient} context={context} />}
        </div>
      </div>
      <p className="text-xs text-gray-500 italic">{FOOD_COMPOSITION_ACKNOWLEDGEMENT} Decision support: every result needs clinician or dietitian review.</p>
    </div>
  );
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm border">
      <p className="text-2xl font-bold text-green-700">{value}</p>
      <p className="text-sm text-gray-500">{label}</p>
    </div>
  );
}

function Loading() {
  return <p className="text-sm text-gray-500 p-6 text-center">Reading the patient's record…</p>;
}

const show = (v: number | Range | null | undefined, unit = '') =>
  v === null || v === undefined ? '—' : typeof v === 'number' ? `${Math.round(v * 10) / 10}${unit}` : `${v.low}–${v.high}${unit}`;

/** Engine estimates for the patient and context on the Assessment tab (no formulas here). */
function CalculatorsTab({ patient, context }: { patient: NutritionPatient; context: ClinicalContext }) {
  const a = useMemo(() => assessNutrition({ patient, context }), [patient, context]);
  const t = useMemo(() => buildPlanTargets({ patient, context }), [patient, context]);
  if (a.status === 'refer') return <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-800 text-sm">{a.population.reason}</div>;
  return (
    <div className="space-y-4 text-sm">
      <p className="text-gray-600">From the patient and context on the Assessment tab. All coefficients are pending verification: review before use.</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat value={show(a.bmi.value)} label="BMI" />
        <Stat value={show(a.ibw.value, ' kg')} label="Ideal body weight" />
        <Stat value={a.adjustedBodyWeight.indicated ? show(a.adjustedBodyWeight.value, ' kg') : '—'} label="Adjusted body weight" />
        <Stat value={show(a.fluid.value, ' mL')} label="Fluid per day" />
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border p-3">
          <p className="font-semibold mb-1">Energy estimates (kcal/day)</p>
          <ul>{a.energy.map(e => <li key={e.id}>{e.method}: <b>{show(e.value)}</b>{e.status !== 'computed' ? <span className="text-gray-400"> ({e.missing.join(', ') || e.status})</span> : null}</li>)}</ul>
        </div>
        <div className="bg-white rounded-xl border p-3">
          <p className="font-semibold mb-1">Protein estimates (g/day)</p>
          <ul>{a.protein.map(e => <li key={e.id}>{e.method}: <b>{show(e.value)}</b></li>)}</ul>
        </div>
      </div>
      <div className="bg-white rounded-xl border p-3">
        <p className="font-semibold mb-1">Meal-plan targets</p>
        {t.status === 'ok' ? <ul className="list-disc pl-5">{t.targets.derivation.map((d, i) => <li key={i}>{d}</li>)}</ul>
          : t.status === 'not_computable' ? <p>Missing: {t.missing.join(', ')}</p> : <p>{t.reason}</p>}
      </div>
    </div>
  );
}
