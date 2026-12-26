/**
 * Bedside calculators for the Clinician Assistant.
 *
 * The arithmetic lives in services/clinicianAssistant/calculators.ts as pure,
 * tested functions — this file is only the form around them. That separation is
 * the point: the numbers a clinician acts on are verified independently of the
 * markup, which is what the original Critical Care Calculator could not do
 * because its maths was embedded in JSX.
 *
 * All fifteen categories from that app are here. Four are implemented in
 * calculators.ts; the rest are forms over logic this codebase already had —
 * the acid-base and electrolyte engines, the burn care service, the risk
 * assessment service, the food composition data. Nothing clinical is
 * reimplemented, so a number shown here cannot drift from the module that owns
 * it.
 */

import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import ScoredToolPicker from '../../../components/clinical/ScoredToolPicker';
import { GCS_TOOL, type ToolAnswers } from '../../../components/clinical/scoredTools';
import {
  Activity, Apple, Bed, Droplet, Flame, FlaskConical, Heart, HeartPulse, Loader2,
  Pill, Soup, TrendingDown, TrendingUp, UtensilsCrossed, Zap,
} from 'lucide-react';
import {
  weightGainPlan, weightReductionPlan, assessSepsis, fluidDeficitMl,
  maintenanceFluidMlPerHour, sickleCrisisPlan,
  type ActivityLevel, type Sex, type DehydrationSeverity,
} from '../services/calculators';
import {
  AcidBasePanel, ElectrolytePanel, GfrPanel, BurnsPanel, DvtPanel,
  PressureSorePanel, MustPanel, WoundMealPlanPanel, NutritionPanel, MealPlanDays,
} from './CalculatorPanels';
import { generateMealPlan, type DayPlan } from '../../../data/nigerianFoods';
import CalculatorReportActions from '../../calculators/report/components/CalculatorReportActions';
import type { ReportPatient } from '../../calculators/report/types';
import { resuscitationReport, sickleReport, weightPlanReport } from '../services/bedsideReports';
import UnitSelect, { useAnalyteUnit, useUnitValue } from '../../../components/common/UnitSelect';
import { convertText, textInUnit } from '../../../utils/units';

// The BNF database is several thousand drug records. Loading it with the tab
// would make every other calculator wait for data most of them never touch.
const BnfDrugPanel = lazy(() => import('./panels/BnfDrugPanel'));

/** Values carried over from the selected patient, so nothing is re-typed. */
export interface PatientPrefill {
  weightKg?: number | null;
  heightCm?: number | null;
  ageYears?: number | null;
  sex?: Sex;
  /** Identity, for the PDF only — never sent to the AI. */
  name?: string;
  hospitalNumber?: string;
  comorbidities?: string[];
  diagnosis?: string;
}

type Tool =
  | 'resuscitation' | 'sickle' | 'gain' | 'reduction'
  | 'sodium' | 'potassium' | 'acidbase' | 'gfr' | 'bnf'
  | 'burns' | 'nutrition' | 'dvt' | 'pressuresore' | 'must' | 'woundmeal';

type ToolDef = {
  id: Tool;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Which of the shared demographic fields this calculator actually uses. */
  needs?: ('weight' | 'height' | 'age' | 'sex')[];
};

const TOOLS: ToolDef[] = [
  { id: 'resuscitation', label: 'Emergency & sepsis', icon: Activity, needs: ['weight'] },
  { id: 'sodium', label: 'Sodium', icon: Droplet, needs: ['weight', 'age', 'sex'] },
  { id: 'potassium', label: 'Potassium', icon: Zap, needs: ['weight', 'age', 'sex'] },
  { id: 'acidbase', label: 'Acid-base', icon: FlaskConical, needs: [] },
  { id: 'gfr', label: 'GFR', icon: Activity, needs: ['age', 'sex'] },
  { id: 'bnf', label: 'BNF drugs', icon: Pill, needs: ['weight', 'age', 'sex'] },
  { id: 'burns', label: 'Burns', icon: Flame, needs: ['weight', 'age'] },
  { id: 'nutrition', label: 'Nutrition', icon: UtensilsCrossed, needs: ['weight'] },
  { id: 'dvt', label: 'DVT risk', icon: Heart, needs: ['weight', 'height', 'age'] },
  { id: 'pressuresore', label: 'Pressure sore', icon: Bed, needs: [] },
  { id: 'must', label: 'MUST score', icon: Apple, needs: ['weight', 'height'] },
  { id: 'woundmeal', label: 'Wound meal plan', icon: Soup, needs: ['weight'] },
  { id: 'reduction', label: 'Weight loss', icon: TrendingDown, needs: ['weight', 'height', 'age', 'sex'] },
  { id: 'gain', label: 'Weight gain', icon: TrendingUp, needs: ['weight', 'height', 'age', 'sex'] },
  { id: 'sickle', label: 'Sickle cell', icon: HeartPulse, needs: ['weight'] },
];

const num = (v: string): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
/** Empty means "not recorded", which must stay distinct from zero. */
const numOrNull = (v: string): number | null => {
  if (v.trim() === '') return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <div>
    <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
    {children}
    {hint && <p className="text-xs text-gray-500 mt-0.5">{hint}</p>}
  </div>
);

const Stat = ({ label, value, unit, tone }: { label: string; value: React.ReactNode; unit?: string; tone?: string }) => (
  <div className={`rounded-lg border p-3 ${tone || 'bg-gray-50 border-gray-200'}`}>
    <div className="text-xs text-gray-600">{label}</div>
    <div className="text-lg font-bold text-gray-900">
      {value}{unit && <span className="text-sm font-normal text-gray-600 ml-1">{unit}</span>}
    </div>
  </div>
);

export default function BedsideCalculators({ prefill }: { prefill?: PatientPrefill }) {
  const [tool, setTool] = useState<Tool>('resuscitation');

  // Shared demographics, seeded from the patient record where available.
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  // Typed in the unit this device last used (kg / cm unless changed); every calculator below receives kg and cm.
  const [weightUnit, setWeightUnit] = useAnalyteUnit('weight');
  const [heightUnit, setHeightUnit] = useAnalyteUnit('height');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<Sex>('unspecified');

  // Lifted so the BNF tab can warn on renal dosing using a GFR the clinician
  // has already calculated, rather than asking for the creatinine twice.
  const [gfr, setGfr] = useState<number | null>(null);

  useEffect(() => {
    if (prefill?.weightKg) setWeight(convertText('weight', String(prefill.weightKg), 'kg', weightUnit));
    if (prefill?.heightCm) setHeight(convertText('height', String(prefill.heightCm), 'cm', heightUnit));
    if (prefill?.ageYears) setAge(String(prefill.ageYears));
    if (prefill?.sex) setSex(prefill.sex);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const active = TOOLS.find(t => t.id === tool);
  const baseNeeds = active?.needs ?? ['weight', 'height', 'age', 'sex'];
  // A child's eGFR is the bedside Schwartz equation, which needs the height.
  const childGfr = tool === 'gfr' && Number(age) > 0 && Number(age) < 18;
  const needs: ('weight' | 'height' | 'age' | 'sex')[] = childGfr && !baseNeeds.includes('height') ? [...baseNeeds, 'height'] : baseNeeds;
  const showDemographics = needs.length > 0;

  const w = num(textInUnit('weight', weight, weightUnit, 'kg')), h = num(textInUnit('height', height, heightUnit, 'cm')), a = num(age);

  // What the reports (PDF, AI) know about the patient: the values on the
  // form now, plus identity when a patient record is selected.
  const patient = useMemo<ReportPatient | undefined>(() => {
    const p: ReportPatient = {
      name: prefill?.name || undefined,
      hospitalNumber: prefill?.hospitalNumber || undefined,
      comorbidities: prefill?.comorbidities?.length ? prefill.comorbidities : undefined,
      diagnosis: prefill?.diagnosis || undefined,
      ageYears: a > 0 ? a : null,
      sex: sex === 'unspecified' ? undefined : sex,
      weightKg: w > 0 ? w : null,
      heightCm: h > 0 ? h : null,
    };
    return p.name || p.hospitalNumber || p.ageYears || p.sex || p.weightKg || p.heightCm ? p : undefined;
  }, [prefill, a, sex, w, h]);

  // Out-of-range demographics are flagged, not silently used.
  const demographicWarnings = [
    weight !== '' && !(w > 0 && w <= 400) ? 'Weight should be between 1 and 400 kg.' : null,
    height !== '' && !(h >= 40 && h <= 250) ? 'Height should be between 40 and 250 cm.' : null,
    age !== '' && !(a > 0 && a <= 120) ? 'Age should be between 0 and 120 years.' : null,
  ].filter((x): x is string => x !== null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {TOOLS.map(t => (
          <button
            key={t.id}
            onClick={() => setTool(t.id)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 ${
              tool === t.id ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      <div className="bg-white border rounded-lg p-4">
        {/* Only the fields the selected calculator actually uses. A form that
            asks for a height it will not use invites someone to believe the
            result depended on it. */}
        {showDemographics && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 pb-4 border-b">
            {needs.includes('weight') && (
              <Field label="Weight">
                <div className="flex gap-1">
                  <input type="number" value={weight} onChange={e => setWeight(e.target.value)} className="input min-w-0 flex-1" />
                  <UnitSelect analyte="weight" value={weightUnit} className="input w-16"
                    onChange={u => { setWeight(v => convertText('weight', v, weightUnit, u)); setWeightUnit(u); }} />
                </div>
              </Field>
            )}
            {needs.includes('height') && (
              <Field label="Height">
                <div className="flex gap-1">
                  <input type="number" value={height} onChange={e => setHeight(e.target.value)} className="input min-w-0 flex-1" />
                  <UnitSelect analyte="height" value={heightUnit} className="input w-16"
                    onChange={u => { setHeight(v => convertText('height', v, heightUnit, u)); setHeightUnit(u); }} />
                </div>
              </Field>
            )}
            {needs.includes('age') && (
              <Field label="Age (years)">
                <input type="number" value={age} onChange={e => setAge(e.target.value)} className="input" />
              </Field>
            )}
            {needs.includes('sex') && (
              <Field label="Sex">
                <select value={sex} onChange={e => setSex(e.target.value as Sex)} className="input">
                  <option value="unspecified">Not specified</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </Field>
            )}
            {demographicWarnings.length > 0 && (
              <p className="col-span-2 sm:col-span-4 text-xs text-amber-700">{demographicWarnings.join(' ')}</p>
            )}
          </div>
        )}

        {tool === 'resuscitation' && <Resuscitation weightKg={w} patient={patient} />}
        {tool === 'sickle' && <SickleCell weightKg={w} patient={patient} />}
        {tool === 'gain' && <WeightPlan mode="gain" weightKg={w} heightCm={h} ageYears={a} sex={sex} patient={patient} />}
        {tool === 'reduction' && <WeightPlan mode="reduction" weightKg={w} heightCm={h} ageYears={a} sex={sex} patient={patient} />}

        {tool === 'sodium' && <ElectrolytePanel analyte="sodium" weightKg={w} ageYears={a} sex={sex} patient={patient} />}
        {tool === 'potassium' && <ElectrolytePanel analyte="potassium" weightKg={w} ageYears={a} sex={sex} patient={patient} />}
        {tool === 'acidbase' && <AcidBasePanel patient={patient} />}
        {tool === 'gfr' && <GfrPanel ageYears={a} sex={sex} onGfr={setGfr} patient={patient} heightCm={h > 0 ? h : null} />}
        {tool === 'burns' && <BurnsPanel weightKg={w} ageYears={a} patient={patient} />}
        {tool === 'nutrition' && <NutritionPanel weightKg={w} patient={patient} />}
        {tool === 'dvt' && <DvtPanel weightKg={w} heightCm={h} ageYears={a} patient={patient} />}
        {tool === 'pressuresore' && <PressureSorePanel patient={patient} />}
        {tool === 'must' && <MustPanel weightKg={w} heightCm={h} patient={patient} />}
        {tool === 'woundmeal' && <WoundMealPlanPanel weightKg={w} patient={patient} />}

        {tool === 'bnf' && (
          <Suspense fallback={
            <div className="py-8 flex items-center justify-center gap-2 text-sm text-gray-600">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading the drug database…
            </div>
          }>
            <BnfDrugPanel weightKg={w} ageYears={a} sex={sex} gfr={gfr} patient={patient} />
          </Suspense>
        )}
      </div>
    </div>
  );
}

// ── Resuscitation & sepsis ────────────────────────────────────────────────

function Resuscitation({ weightKg, patient }: { weightKg: number; patient?: ReportPatient }) {
  const [sbp, setSbp] = useState('');
  const [dbp, setDbp] = useState('');
  const [hr, setHr] = useState('');
  const [rr, setRr] = useState('');
  // Typed in the chosen unit; assessSepsis takes °C and mmol/L (unchanged text when those are chosen).
  const tempBox = useUnitValue('temperature', '°C');
  const temp = tempBox.native;
  const [gcs, setGcs] = useState('');
  const [gcsItems, setGcsItems] = useState<ToolAnswers>({});
  const [wbc, setWbc] = useState('');
  const lactateBox = useUnitValue('lactate', 'mmol/L');
  const lactate = lactateBox.native;
  const [dehydration, setDehydration] = useState<DehydrationSeverity>('moderate');

  const result = useMemo(() => assessSepsis(
    {
      systolicBP: numOrNull(sbp), diastolicBP: numOrNull(dbp), heartRate: numOrNull(hr),
      respiratoryRate: numOrNull(rr), temperature: numOrNull(temp), gcs: numOrNull(gcs),
    },
    { wbc: numOrNull(wbc), lactate: numOrNull(lactate) }
  ), [sbp, dbp, hr, rr, temp, gcs, wbc, lactate]);

  const report = useMemo(() => resuscitationReport({
    weightKg, dehydration,
    vitals: {
      systolicBP: numOrNull(sbp), diastolicBP: numOrNull(dbp), heartRate: numOrNull(hr),
      respiratoryRate: numOrNull(rr), temperature: numOrNull(temp), gcs: numOrNull(gcs),
    },
    labs: { wbc: numOrNull(wbc), lactate: numOrNull(lactate) },
  }, patient), [weightKg, dehydration, sbp, dbp, hr, rr, temp, gcs, wbc, lactate, patient]);

  const vitalWarnings = [
    gcs !== '' && !(num(gcs) >= 3 && num(gcs) <= 15) ? 'GCS must be 3–15.' : null,
    temp !== '' && !(num(temp) >= 25 && num(temp) <= 45) ? 'Temperature should be 25–45 °C.' : null,
    sbp !== '' && dbp !== '' && num(dbp) >= num(sbp) ? 'Diastolic is not below systolic — check the blood pressure.' : null,
  ].filter((x): x is string => x !== null);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Systolic BP"><input type="number" value={sbp} onChange={e => setSbp(e.target.value)} className="input" /></Field>
        <Field label="Diastolic BP"><input type="number" value={dbp} onChange={e => setDbp(e.target.value)} className="input" /></Field>
        <Field label="Heart rate"><input type="number" value={hr} onChange={e => setHr(e.target.value)} className="input" /></Field>
        <Field label="Respiratory rate"><input type="number" value={rr} onChange={e => setRr(e.target.value)} className="input" /></Field>
        <Field label="Temperature"><div className="flex gap-1"><input type="number" step="0.1" value={tempBox.text} onChange={e => tempBox.setText(e.target.value)} className="input min-w-0 flex-1" /><UnitSelect analyte="temperature" value={tempBox.unit} onChange={tempBox.changeUnit} className="input w-20" data-testid="unit-temperature-sepsis" /></div></Field>
        <Field label="WBC (×10⁹/L)"><input type="number" step="0.1" value={wbc} onChange={e => setWbc(e.target.value)} className="input" /></Field>
        <Field label="Lactate"><div className="flex gap-1"><input type="number" step="0.1" value={lactateBox.text} onChange={e => lactateBox.setText(e.target.value)} className="input min-w-0 flex-1" /><UnitSelect analyte="lactate" value={lactateBox.unit} onChange={lactateBox.changeUnit} className="input w-20" data-testid="unit-lactate-sepsis" /></div></Field>
      </div>

      <ScoredToolPicker tool={GCS_TOOL} answers={gcsItems} testId="bedside-gcs"
        intro="Pick eye, verbal and motor: the GCS total feeds qSOFA. Leave blank if not assessed."
        onChange={(a, r) => { setGcsItems(a); setGcs(r.complete ? String(r.score) : ''); }} />

      {vitalWarnings.length > 0 && <p className="text-xs text-amber-700">{vitalWarnings.join(' ')}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="MAP" value={result.map ?? '—'} unit={result.map ? 'mmHg' : ''}
          tone={result.map != null && result.map < 65 ? 'bg-red-50 border-red-300' : undefined} />
        <Stat label="qSOFA" value={`${result.qSOFA}/3`}
          tone={result.qSOFA >= 2 ? 'bg-red-50 border-red-300' : undefined} />
        <Stat label="SIRS" value={`${result.sirs}/4`}
          tone={result.sirs >= 2 ? 'bg-amber-50 border-amber-300' : undefined} />
        <Stat label="Maintenance fluid" value={maintenanceFluidMlPerHour(weightKg) || '—'} unit="mL/hr" />
      </div>

      {(result.sepsisSuspected || result.septicShock) && (
        <div className={`rounded-lg border p-3 ${result.septicShock ? 'bg-red-50 border-red-300' : 'bg-amber-50 border-amber-300'}`}>
          <p className="font-semibold text-sm">
            {result.septicShock
              ? 'Septic shock likely — MAP < 65 and lactate > 2 (Sepsis-3: confirm vasopressor need after fluids)'
              : result.hypoperfusion ? 'Sepsis with hypoperfusion — resuscitate now' : 'Sepsis suspected'}
          </p>
          <p className="text-xs mt-1">
            Start the sepsis bundle: cultures before antibiotics, broad-spectrum antibiotics within one hour,
            fluid resuscitation, and lactate measurement with a repeat if raised.
          </p>
        </div>
      )}

      {/* The components are shown, not just the score: a number whose inputs
          cannot be checked gets trusted when a value was simply never entered. */}
      {(result.qSOFAComponents.length > 0 || result.sirsComponents.length > 0) && (
        <div className="text-xs text-gray-600 space-y-1">
          {result.qSOFAComponents.length > 0 && <p><span className="font-medium">qSOFA scored on:</span> {result.qSOFAComponents.join('; ')}</p>}
          {result.sirsComponents.length > 0 && <p><span className="font-medium">SIRS scored on:</span> {result.sirsComponents.join('; ')}</p>}
          <p className="text-gray-500">Parameters left blank are not scored, so an incomplete set understates the score.</p>
        </div>
      )}

      <div className="pt-3 border-t">
        <Field label="Dehydration severity" hint="Estimated deficit is 3 / 6 / 9 % of body weight.">
          <select value={dehydration} onChange={e => setDehydration(e.target.value as DehydrationSeverity)} className="input max-w-xs">
            <option value="mild">Mild (3%)</option>
            <option value="moderate">Moderate (6%)</option>
            <option value="severe">Severe (9%)</option>
          </select>
        </Field>
        <div className="mt-3 grid grid-cols-2 gap-3 max-w-md">
          <Stat label="Estimated deficit" value={fluidDeficitMl(weightKg, dehydration) || '—'} unit="mL" />
          <Stat label="Maintenance" value={maintenanceFluidMlPerHour(weightKg) || '—'} unit="mL/hr" />
        </div>
        {!weightKg && <p className="text-xs text-amber-700 mt-2">Enter a weight — fluid volumes cannot be estimated without it.</p>}
      </div>

      <CalculatorReportActions report={report} />
    </div>
  );
}

// ── Sickle cell crisis ────────────────────────────────────────────────────

function SickleCell({ weightKg, patient }: { weightKg: number; patient?: ReportPatient }) {
  const [pain, setPain] = useState('7');
  const [hbRaw, setHb] = useState('');
  const [baselineRaw, setBaseline] = useState('');
  // Both Hb boxes share one unit; sickleCrisisPlan takes g/dL.
  const [hbUnit, setHbUnit] = useAnalyteUnit('hb');
  const hb = textInUnit('hb', hbRaw, hbUnit, 'g/dL');
  const baseline = textInUnit('hb', baselineRaw, hbUnit, 'g/dL');
  const [spo2, setSpo2] = useState('');
  const tempBox = useUnitValue('temperature', '°C'); // sickleCrisisPlan takes °C
  const temp = tempBox.native;
  const [chest, setChest] = useState(false);
  const [stroke, setStroke] = useState(false);

  const plan = useMemo(() => sickleCrisisPlan({
    weightKg,
    painScore: num(pain),
    haemoglobinGdL: numOrNull(hb),
    baselineHbGdL: numOrNull(baseline),
    spo2: numOrNull(spo2),
    temperatureC: numOrNull(temp),
    chestSymptoms: chest,
    priorStroke: stroke,
  }), [weightKg, pain, hb, baseline, spo2, temp, chest, stroke]);

  const report = useMemo(() => sickleReport({
    weightKg, painScore: num(pain), haemoglobinGdL: numOrNull(hb), baselineHbGdL: numOrNull(baseline),
    spo2: numOrNull(spo2), temperatureC: numOrNull(temp), chestSymptoms: chest, priorStroke: stroke,
  }, patient), [weightKg, pain, hb, baseline, spo2, temp, chest, stroke, patient]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Field label="Pain score (0-10)"><input type="number" min="0" max="10" value={pain} onChange={e => setPain(e.target.value)} className="input" /></Field>
        <Field label="Haemoglobin">
          <div className="flex gap-1">
            <input type="number" step="0.1" value={hbRaw} onChange={e => setHb(e.target.value)} className="input min-w-0 flex-1" />
            <UnitSelect analyte="hb" value={hbUnit} className="input w-20"
              onChange={u => { setHb(v => convertText('hb', v, hbUnit, u)); setBaseline(v => convertText('hb', v, hbUnit, u)); setHbUnit(u); }} />
          </div>
        </Field>
        <Field label={`Baseline Hb (${hbUnit})`}><input type="number" step="0.1" value={baselineRaw} onChange={e => setBaseline(e.target.value)} className="input" /></Field>
        <Field label="SpO₂ (%)"><input type="number" value={spo2} onChange={e => setSpo2(e.target.value)} className="input" /></Field>
        <Field label="Temperature"><div className="flex gap-1"><input type="number" step="0.1" value={tempBox.text} onChange={e => tempBox.setText(e.target.value)} className="input min-w-0 flex-1" /><UnitSelect analyte="temperature" value={tempBox.unit} onChange={tempBox.changeUnit} className="input w-20" data-testid="unit-temperature-sickle" /></div></Field>
      </div>

      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={chest} onChange={e => setChest(e.target.checked)} /> Chest symptoms</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={stroke} onChange={e => setStroke(e.target.checked)} /> Previous stroke</label>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Stat label="Pain severity" value={plan.painSeverity}
          tone={plan.painSeverity === 'severe' ? 'bg-red-50 border-red-300' : undefined} />
        <Stat label="Crisis fluid (1.5× maintenance)" value={plan.fluidMlPerHour || '—'} unit="mL/hr" />
        <Stat label="Transfusion / exchange"
          value={plan.exchangeConsidered ? 'Exchange' : plan.transfusionConsidered ? 'Consider' : 'Not indicated'}
          tone={plan.exchangeConsidered ? 'bg-red-50 border-red-300' : plan.transfusionConsidered ? 'bg-amber-50 border-amber-300' : undefined} />
      </div>

      {plan.redFlags.length > 0 && (
        <div className="bg-red-50 border border-red-300 rounded-lg p-3">
          <p className="font-semibold text-sm text-red-900">Red flags</p>
          <ul className="list-disc pl-5 text-sm text-red-900 mt-1 space-y-0.5">
            {plan.redFlags.map((f, i) => <li key={i}>{f}</li>)}
          </ul>
        </div>
      )}

      <div>
        <p className="font-semibold text-sm text-gray-900 mb-1">Analgesia</p>
        <ul className="list-disc pl-5 text-sm text-gray-700 space-y-0.5">
          {plan.analgesia.map((a, i) => <li key={i}>{a}</li>)}
        </ul>
      </div>

      <div>
        <p className="font-semibold text-sm text-gray-900 mb-1">Investigations</p>
        <ul className="list-disc pl-5 text-sm text-gray-700 space-y-0.5">
          {plan.investigations.map((a, i) => <li key={i}>{a}</li>)}
        </ul>
      </div>

      {!weightKg && <p className="text-xs text-amber-700">Enter a weight for fluid and opioid dosing.</p>}
      {pain !== '' && !(num(pain) >= 0 && num(pain) <= 10) && <p className="text-xs text-amber-700">Pain score must be 0–10.</p>}
      {spo2 !== '' && !(num(spo2) > 50 && num(spo2) <= 100) && <p className="text-xs text-amber-700">SpO₂ should be 50–100%.</p>}

      <CalculatorReportActions report={report} />
    </div>
  );
}

// ── Weight gain / reduction ───────────────────────────────────────────────

function WeightPlan({
  mode, weightKg, heightCm, ageYears, sex, patient,
}: { mode: 'gain' | 'reduction'; weightKg: number; heightCm: number; ageYears: number; sex: Sex; patient?: ReportPatient }) {
  const [activity, setActivity] = useState<ActivityLevel>('moderate');
  const [targetChange, setTargetChange] = useState('');
  const [weeks, setWeeks] = useState('');

  const plan = useMemo(() => {
    const input = {
      weightKg, heightCm, ageYears, sex, activity,
      targetChangeKg: numOrNull(targetChange) ?? undefined,
      weeks: numOrNull(weeks) ?? undefined,
    };
    return mode === 'gain' ? weightGainPlan(input) : weightReductionPlan(input);
  }, [mode, weightKg, heightCm, ageYears, sex, activity, targetChange, weeks]);

  const ready = weightKg > 0 && heightCm > 0 && ageYears > 0;

  // The meal plan is built only when opened (the optimiser is not free), and
  // goes into the PDF once it has been.
  const [mealOpen, setMealOpen] = useState(false);
  const days = useMemo(
    () => (mealOpen && ready ? generateMealPlan(plan.targetCalories, plan.proteinG, { goal: mode === 'gain' ? 'gain' : 'loss' }) : null),
    [mealOpen, ready, plan.targetCalories, plan.proteinG, mode]
  );

  const report = useMemo(() => weightPlanReport({
    mode, weightKg, heightCm, ageYears, sex, activity,
    targetChangeKg: numOrNull(targetChange) ?? undefined, weeks: numOrNull(weeks) ?? undefined, days,
  }, patient), [mode, weightKg, heightCm, ageYears, sex, activity, targetChange, weeks, days, patient]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="Activity level">
          <select value={activity} onChange={e => setActivity(e.target.value as ActivityLevel)} className="input">
            <option value="sedentary">Sedentary (×1.2)</option>
            <option value="light">Light (×1.375)</option>
            <option value="moderate">Moderate (×1.55)</option>
            <option value="active">Active (×1.725)</option>
            <option value="very-active">Very active (×1.9)</option>
          </select>
        </Field>
        <Field label={`Target ${mode === 'gain' ? 'gain' : 'loss'} (kg)`}>
          <input type="number" step="0.5" value={targetChange} onChange={e => setTargetChange(e.target.value)} className="input" />
        </Field>
        <Field label="Over (weeks)">
          <input type="number" value={weeks} onChange={e => setWeeks(e.target.value)} className="input" />
        </Field>
      </div>

      {!ready ? (
        <p className="text-sm text-amber-700">Weight, height and age are all required to estimate energy requirement.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="BMR" value={plan.bmr} unit="kcal/day" />
            <Stat label="Maintenance (TDEE)" value={plan.tdee} unit="kcal/day" />
            <Stat label="Target intake" value={plan.targetCalories} unit="kcal/day"
              tone={mode === 'gain' ? 'bg-green-50 border-green-200' : 'bg-blue-50 border-blue-200'} />
            <Stat label={mode === 'gain' ? 'Surplus' : 'Deficit'} value={Math.abs(plan.calorieDelta)} unit="kcal/day" />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Stat label="Protein" value={plan.proteinG} unit="g/day" />
            <Stat label="Carbohydrate" value={plan.carbG} unit="g/day" />
            <Stat label="Fat" value={plan.fatG} unit="g/day" />
          </div>

          {plan.notes.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
              <ul className="list-disc pl-5 text-sm text-amber-900 space-y-0.5">
                {plan.notes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            </div>
          )}

          <p className="text-xs text-gray-500">
            Energy requirement from the Harris-Benedict equation.
          </p>

          <MealPlanSection
            mode={mode}
            targetCalories={plan.targetCalories}
            proteinG={plan.proteinG}
            open={mealOpen}
            onToggle={() => setMealOpen(o => !o)}
            days={days}
          />

          <CalculatorReportActions report={report} />
        </>
      )}
    </div>
  );
}

/**
 * A seven-day plan against the targets just calculated, built from the app's
 * West African food composition data — the same generator the wound-healing
 * plan uses. It is collapsed by default because the numbers above are what
 * most consultations need; the plan is what the patient goes home with.
 */
function MealPlanSection({
  mode, targetCalories, proteinG, open, onToggle, days,
}: {
  mode: 'gain' | 'reduction'; targetCalories: number; proteinG: number;
  open: boolean; onToggle: () => void; days: DayPlan[] | null;
}) {
  return (
    <div className="pt-3 border-t">
      <button
        onClick={onToggle}
        className="text-sm font-medium text-primary-700 hover:underline"
      >
        {open ? 'Hide' : 'Show'} seven-day {mode === 'gain' ? 'weight gain' : 'weight loss'} meal plan
      </button>

      {days && (
        <div className="mt-3">
          <p className="text-xs text-gray-600 mb-2">
            Built to {targetCalories.toLocaleString()} kcal and {proteinG} g protein per day using local
            foods and household measures.
            {mode === 'reduction' && ' Protein is held high so the deficit comes off fat rather than muscle.'}
          </p>
          {days.length ? <MealPlanDays days={days} /> : <p className="text-sm text-amber-700">No feasible meal plan for these targets.</p>}
        </div>
      )}
    </div>
  );
}
