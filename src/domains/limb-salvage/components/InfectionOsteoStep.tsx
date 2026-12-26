// Step 4: Infection & Osteomyelitis Assessment
import { Bug, Bone, AlertTriangle, Activity } from 'lucide-react';
import { MapFieldChips, type StatusMap } from '../../investigations/components/MapFieldChips';
import type { OsteomyelitisAssessment, SepsisAssessment, AnkleJointIntegrity } from '../../../types';

interface InfectionOsteoStepProps {
  osteomyelitis: OsteomyelitisAssessment;
  sepsis: SepsisAssessment;
  monofilamentTest: boolean;
  vibrationSense: boolean;
  ankleReflexes: 'present' | 'diminished' | 'absent';
  neuropathySymptoms: string[];
  ankleJointIntegrity: AnkleJointIntegrity;
  onUpdate: (data: Partial<{
    osteomyelitis: OsteomyelitisAssessment;
    sepsis: SepsisAssessment;
    monofilamentTest: boolean;
    vibrationSense: boolean;
    ankleReflexes: 'present' | 'diminished' | 'absent';
    neuropathySymptoms: string[];
    ankleJointIntegrity: AnkleJointIntegrity;
  }>) => void;
  /** "Not available" / "Request" marks (LimbSalvageForm keeps them); no chips when absent. */
  fieldStatus?: StatusMap;
  onFieldStatus?: (next: StatusMap) => void;
}

/** A recorded WBC outside 4-12 counts for SIRS; a missing one (not available) does not. */
/** A vital counts only when it was entered: a blank box is never read as normal or abnormal. */
const has = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

const wbcAbnormal = (wbc: number | undefined) => typeof wbc === 'number' && wbc > 0 && (wbc > 12 || wbc < 4);

const commonBones = [
  '1st Metatarsal Head',
  '2nd Metatarsal',
  '3rd Metatarsal',
  '4th Metatarsal',
  '5th Metatarsal Head',
  'Great Toe (Hallux)',
  '2nd Toe',
  '3rd Toe',
  '4th Toe',
  '5th Toe',
  'Calcaneus (Heel)',
  'Cuboid',
  'Navicular',
  'Cuneiforms',
];

const neuropathySymptomOptions = [
  'Burning sensation',
  'Tingling/Pins and needles',
  'Numbness',
  'Sharp/Shooting pain',
  'Cramping',
  'Hypersensitivity',
  'Loss of balance',
  'Weakness',
];

export default function InfectionOsteoStep({
  osteomyelitis,
  sepsis,
  monofilamentTest,
  vibrationSense,
  ankleReflexes,
  neuropathySymptoms,
  ankleJointIntegrity,
  onUpdate,
  fieldStatus,
  onFieldStatus,
}: InfectionOsteoStepProps) {

  const updateAnkle = (field: keyof AnkleJointIntegrity, value: any) => {
    onUpdate({ ankleJointIntegrity: { ...ankleJointIntegrity, [field]: value } });
  };

  const updateOsteo = (field: string, value: any) => {
    onUpdate({
      osteomyelitis: {
        ...osteomyelitis,
        [field]: value,
      },
    });
  };

  const updateSepsisClinical = (field: string, value: any) => {
    const newClinical = { ...sepsis.clinicalFeatures, [field]: value };
    // Calculate qSOFA score
    let qsofa = 0;
    if (newClinical.alteredMentalStatus) qsofa++;
    if (has(newClinical.respiratoryRate) && newClinical.respiratoryRate >= 22) qsofa++;
    if (has(newClinical.systolicBP) && newClinical.systolicBP <= 100) qsofa++;
    newClinical.qsofaScore = qsofa;

    // Calculate SIRS
    let sirs = 0;
    if (has(newClinical.temperature) && (newClinical.temperature > 38 || newClinical.temperature < 36)) sirs++;
    if (has(newClinical.heartRate) && newClinical.heartRate > 90) sirs++;
    if (has(newClinical.respiratoryRate) && newClinical.respiratoryRate > 20) sirs++;
    // WBC from lab will add to SIRS

    onUpdate({
      sepsis: {
        ...sepsis,
        clinicalFeatures: newClinical,
        sirsScore: sirs + (wbcAbnormal(sepsis.laboratoryFeatures.wbc) ? 1 : 0),
      },
    });
  };

  const updateSepsisLab = (field: string, value: number | undefined) => {
    const newLab = { ...sepsis.laboratoryFeatures, [field]: value };
    
    // Recalculate SIRS with WBC
    let sirs = 0;
    const cf = sepsis.clinicalFeatures;
    if (has(cf.temperature) && (cf.temperature > 38 || cf.temperature < 36)) sirs++;
    if (has(cf.heartRate) && cf.heartRate > 90) sirs++;
    if (has(cf.respiratoryRate) && cf.respiratoryRate > 20) sirs++;
    if (wbcAbnormal(newLab.wbc)) sirs++;

    onUpdate({
      sepsis: {
        ...sepsis,
        laboratoryFeatures: newLab,
        sirsScore: sirs,
      },
    });
  };

  const updateSepsisSeverity = (severity: typeof sepsis.sepsisSeverity) => {
    onUpdate({
      sepsis: {
        ...sepsis,
        sepsisSeverity: severity,
      },
    });
  };

  const toggleBone = (bone: string) => {
    const current = osteomyelitis.affectedBones || [];
    const updated = current.includes(bone)
      ? current.filter(b => b !== bone)
      : [...current, bone];
    updateOsteo('affectedBones', updated);
  };

  const toggleNeuropathySymptom = (symptom: string) => {
    const current = neuropathySymptoms || [];
    const updated = current.includes(symptom)
      ? current.filter(s => s !== symptom)
      : [...current, symptom];
    onUpdate({ neuropathySymptoms: updated });
  };

  return (
    <div className="space-y-6">
      <div className="text-center mb-6">
        <h3 className="text-lg font-semibold text-gray-900">Step 4: Infection & Osteomyelitis</h3>
        <p className="text-sm text-gray-600">Assess infection severity and bone involvement</p>
      </div>

      {/* Sepsis Assessment */}
      <div className="bg-white border rounded-lg p-4">
        <div className="flex items-center justify-between mb-4">
          <h4 className="font-medium text-gray-900 flex items-center gap-2">
            <Bug className="h-5 w-5 text-red-500" />
            Sepsis Assessment
          </h4>
          <div className="flex gap-2">
            <span className="px-2 py-1 bg-orange-100 text-orange-800 rounded text-sm">
              qSOFA: {sepsis.clinicalFeatures.qsofaScore}/3
            </span>
            <span className="px-2 py-1 bg-red-100 text-red-800 rounded text-sm">
              SIRS: {sepsis.sirsScore}/4
            </span>
          </div>
        </div>

        {/* Clinical Features */}
        <div className="mb-4">
          <h5 className="text-sm font-medium text-gray-700 mb-3">Clinical Features (qSOFA)</h5>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-gray-600 mb-1">Temperature (°C)</label>
              <input
                type="number"
                step="0.1"
                value={sepsis.clinicalFeatures.temperature ?? ''}
                onChange={(e) => updateSepsisClinical('temperature', e.target.value === '' ? undefined : parseFloat(e.target.value))}
                className="w-full px-3 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Heart Rate (bpm)</label>
              <input
                type="number"
                value={sepsis.clinicalFeatures.heartRate ?? ''}
                onChange={(e) => updateSepsisClinical('heartRate', e.target.value === '' ? undefined : parseInt(e.target.value))}
                className="w-full px-3 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Respiratory Rate</label>
              <input
                type="number"
                value={sepsis.clinicalFeatures.respiratoryRate ?? ''}
                onChange={(e) => updateSepsisClinical('respiratoryRate', e.target.value === '' ? undefined : parseInt(e.target.value))}
                className="w-full px-3 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Systolic BP (mmHg)</label>
              <input
                type="number"
                value={sepsis.clinicalFeatures.systolicBP ?? ''}
                onChange={(e) => updateSepsisClinical('systolicBP', e.target.value === '' ? undefined : parseInt(e.target.value))}
                className="w-full px-3 py-2 border rounded-lg"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 mt-3 p-2 border rounded cursor-pointer hover:bg-gray-50">
            <input
              type="checkbox"
              checked={sepsis.clinicalFeatures.alteredMentalStatus}
              onChange={(e) => updateSepsisClinical('alteredMentalStatus', e.target.checked)}
              className="w-4 h-4 text-red-600 rounded"
            />
            <span className="text-sm">Altered Mental Status (GCS &lt;15)</span>
          </label>
        </div>

        {/* Laboratory Features */}
        <div className="mb-4">
          <h5 className="text-sm font-medium text-gray-700 mb-3">Laboratory Features</h5>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-gray-600 mb-1">WBC (×10⁹/L)</label>
              <input
                type="number"
                step="0.1"
                value={sepsis.laboratoryFeatures.wbc || ''}
                onChange={(e) => { const v = parseFloat(e.target.value); updateSepsisLab('wbc', Number.isFinite(v) && v > 0 ? v : undefined); }}
                className="w-full px-3 py-2 border rounded-lg"
              />
              {onFieldStatus && <MapFieldChips map={fieldStatus ?? {}} onMap={onFieldStatus} field={{ id: 'limb_salvage.wbc', label: 'WBC', kind: 'number', }} hasValue={(sepsis.laboratoryFeatures.wbc ?? 0) > 0} onClearValue={() => updateSepsisLab('wbc', undefined)} />}
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">CRP (mg/L)</label>
              <input
                type="number"
                step="0.1"
                value={sepsis.laboratoryFeatures.crp || ''}
                onChange={(e) => updateSepsisLab('crp', parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 border rounded-lg"
              />
              {onFieldStatus && <MapFieldChips map={fieldStatus ?? {}} onMap={onFieldStatus} field={{ id: 'limb_salvage.crp', label: 'CRP', kind: 'number', }} hasValue={(sepsis.laboratoryFeatures.crp ?? 0) > 0} onClearValue={() => updateSepsisLab('crp', undefined)} />}
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Procalcitonin (ng/mL)</label>
              <input
                type="number"
                step="0.01"
                value={sepsis.laboratoryFeatures.procalcitonin || ''}
                onChange={(e) => updateSepsisLab('procalcitonin', parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 border rounded-lg"
              />
              {onFieldStatus && <MapFieldChips map={fieldStatus ?? {}} onMap={onFieldStatus} field={{ id: 'limb_salvage.procalcitonin', label: 'Procalcitonin', kind: 'number', }} hasValue={(sepsis.laboratoryFeatures.procalcitonin ?? 0) > 0} onClearValue={() => updateSepsisLab('procalcitonin', undefined)} />}
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Lactate (mmol/L)</label>
              <input
                type="number"
                step="0.1"
                value={sepsis.laboratoryFeatures.lactate || ''}
                onChange={(e) => updateSepsisLab('lactate', parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 border rounded-lg"
              />
              {onFieldStatus && <MapFieldChips map={fieldStatus ?? {}} onMap={onFieldStatus} field={{ id: 'limb_salvage.lactate', label: 'Lactate', kind: 'number', }} hasValue={(sepsis.laboratoryFeatures.lactate ?? 0) > 0} onClearValue={() => updateSepsisLab('lactate', undefined)} />}
            </div>
          </div>
        </div>

        {/* Sepsis Severity */}
        <div>
          <h5 className="text-sm font-medium text-gray-700 mb-2">Sepsis Severity</h5>
          <div className="flex flex-wrap gap-2">
            {(['none', 'sirs', 'sepsis', 'severe_sepsis', 'septic_shock'] as const).map((severity) => (
              <button
                key={severity}
                onClick={() => updateSepsisSeverity(severity)}
                className={`px-3 py-1 rounded-full text-sm font-medium transition-colors ${
                  sepsis.sepsisSeverity === severity
                    ? severity === 'none' ? 'bg-green-500 text-white' :
                      severity === 'sirs' ? 'bg-yellow-500 text-white' :
                      severity === 'sepsis' ? 'bg-orange-500 text-white' :
                      'bg-red-500 text-white'
                    : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                }`}
              >
                {severity === 'none' ? 'None' :
                 severity === 'sirs' ? 'SIRS' :
                 severity === 'sepsis' ? 'Sepsis' :
                 severity === 'severe_sepsis' ? 'Severe Sepsis' : 'Septic Shock'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Osteomyelitis Assessment */}
      <div className="bg-white border rounded-lg p-4">
        <div className="flex items-center justify-between mb-4">
          <h4 className="font-medium text-gray-900 flex items-center gap-2">
            <Bone className="h-5 w-5 text-gray-600" />
            Osteomyelitis Assessment
          </h4>
          {osteomyelitis.suspected && (
            <span className={`px-2 py-1 rounded text-sm ${
              osteomyelitis.chronicity === 'chronic' 
                ? 'bg-red-100 text-red-800 font-semibold' 
                : 'bg-orange-100 text-orange-800'
            }`}>
              {osteomyelitis.chronicity === 'chronic' ? '⚠️ CHRONIC Osteomyelitis' : 'Osteomyelitis Suspected'}
            </span>
          )}
        </div>

        <div className="space-y-4">
          <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
            <input
              type="checkbox"
              checked={osteomyelitis.suspected}
              onChange={(e) => updateOsteo('suspected', e.target.checked)}
              className="w-5 h-5 text-orange-600 rounded"
            />
            <span className="font-medium">Osteomyelitis Suspected</span>
          </label>

          {osteomyelitis.suspected && (
            <>
              {/* CHRONICITY ASSESSMENT - CRITICAL SECTION */}
              <div className="bg-amber-50 border-2 border-amber-300 rounded-lg p-4">
                <div className="flex items-start gap-2 mb-3">
                  <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5" />
                  <div>
                    <h5 className="font-semibold text-amber-800">Chronicity Assessment - CRITICAL for Amputation Decision</h5>
                    <p className="text-xs text-amber-700">Chronic osteomyelitis (&gt;6 weeks) has significantly worse prognosis. Studies show cure rates drop to 60-80% vs &gt;90% for acute cases.</p>
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Chronicity Classification</label>
                    <select
                      value={osteomyelitis.chronicity || 'acute'}
                      onChange={(e) => updateOsteo('chronicity', e.target.value)}
                      className={`w-full px-3 py-2 border rounded-lg ${
                        osteomyelitis.chronicity === 'chronic' ? 'border-red-500 bg-red-50' : ''
                      }`}
                    >
                      <option value="acute">Acute (&lt;2 weeks)</option>
                      <option value="subacute">Subacute (2-6 weeks)</option>
                      <option value="chronic">CHRONIC (&gt;6 weeks) - Poor Prognosis</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Duration (weeks)</label>
                    <input
                      type="number"
                      value={osteomyelitis.durationInWeeks || ''}
                      onChange={(e) => updateOsteo('durationInWeeks', parseInt(e.target.value) || 0)}
                      placeholder="Enter weeks"
                      min="0"
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>
                </div>

                {/* Treatment History - Critical for prognosis */}
                <div className="space-y-2 mb-4">
                  <p className="text-sm font-medium text-gray-700">Previous Treatment (Treatment Failure = Strong Amputation Indicator)</p>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    <label className={`flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-gray-50 ${
                      osteomyelitis.previousAntibiotic ? 'border-orange-400 bg-orange-50' : ''
                    }`}>
                      <input
                        type="checkbox"
                        checked={osteomyelitis.previousAntibiotic || false}
                        onChange={(e) => updateOsteo('previousAntibiotic', e.target.checked)}
                        className="w-4 h-4 text-orange-600 rounded"
                      />
                      <span className="text-sm">Prior Antibiotics</span>
                    </label>
                    <label className={`flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-gray-50 ${
                      osteomyelitis.previousDebridement ? 'border-orange-400 bg-orange-50' : ''
                    }`}>
                      <input
                        type="checkbox"
                        checked={osteomyelitis.previousDebridement || false}
                        onChange={(e) => updateOsteo('previousDebridement', e.target.checked)}
                        className="w-4 h-4 text-orange-600 rounded"
                      />
                      <span className="text-sm">Prior Debridement</span>
                    </label>
                    <label className={`flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-gray-50 ${
                      osteomyelitis.recurrent ? 'border-red-400 bg-red-50' : ''
                    }`}>
                      <input
                        type="checkbox"
                        checked={osteomyelitis.recurrent || false}
                        onChange={(e) => updateOsteo('recurrent', e.target.checked)}
                        className="w-4 h-4 text-red-600 rounded"
                      />
                      <span className="text-sm font-medium">⚠️ Recurrent</span>
                    </label>
                  </div>
                </div>

                {/* Warning for recurrent/failed treatment */}
                {(osteomyelitis.recurrent || (osteomyelitis.previousAntibiotic && osteomyelitis.previousDebridement)) && (
                  <div className="bg-red-100 border border-red-300 rounded p-3 mt-2">
                    <p className="text-sm text-red-800 font-medium">
                      ⚠️ HIGH AMPUTATION LIKELIHOOD: {osteomyelitis.recurrent && 'Recurrent osteomyelitis '} 
                      {osteomyelitis.previousAntibiotic && osteomyelitis.previousDebridement && 'Failed combined antibiotic + surgical treatment '}
                      indicates very poor prognosis for limb salvage. Strongly consider definitive amputation.
                    </p>
                  </div>
                )}
              </div>

              {/* Chronic Bone Changes Section */}
              {(osteomyelitis.chronicity === 'chronic' || (osteomyelitis.durationInWeeks && osteomyelitis.durationInWeeks > 6)) && (
                <div className="bg-gray-50 border rounded-lg p-4">
                  <h5 className="font-medium text-gray-800 mb-3">Chronic Bone Changes (Pathognomonic Signs)</h5>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                    <label className={`flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-white ${
                      osteomyelitis.sequestrum ? 'border-red-400 bg-red-50' : ''
                    }`}>
                      <input
                        type="checkbox"
                        checked={osteomyelitis.sequestrum || false}
                        onChange={(e) => updateOsteo('sequestrum', e.target.checked)}
                        className="w-4 h-4 text-red-600 rounded"
                      />
                      <div>
                        <span className="text-sm font-medium">Sequestrum</span>
                        <p className="text-xs text-gray-500">Dead bone</p>
                      </div>
                    </label>
                    <label className={`flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-white ${
                      osteomyelitis.involucrum ? 'border-orange-400 bg-orange-50' : ''
                    }`}>
                      <input
                        type="checkbox"
                        checked={osteomyelitis.involucrum || false}
                        onChange={(e) => updateOsteo('involucrum', e.target.checked)}
                        className="w-4 h-4 text-orange-600 rounded"
                      />
                      <div>
                        <span className="text-sm font-medium">Involucrum</span>
                        <p className="text-xs text-gray-500">New bone shell</p>
                      </div>
                    </label>
                    <label className={`flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-white ${
                      osteomyelitis.cloacae ? 'border-orange-400 bg-orange-50' : ''
                    }`}>
                      <input
                        type="checkbox"
                        checked={osteomyelitis.cloacae || false}
                        onChange={(e) => updateOsteo('cloacae', e.target.checked)}
                        className="w-4 h-4 text-orange-600 rounded"
                      />
                      <div>
                        <span className="text-sm font-medium">Cloacae</span>
                        <p className="text-xs text-gray-500">Sinus tracts</p>
                      </div>
                    </label>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Cortex Involvement</label>
                      <select
                        value={osteomyelitis.involvedCortex || 'superficial'}
                        onChange={(e) => updateOsteo('involvedCortex', e.target.value)}
                        className="w-full px-2 py-1 border rounded text-sm"
                      >
                        <option value="superficial">Superficial</option>
                        <option value="deep">Deep</option>
                        <option value="full_thickness">Full Thickness</option>
                      </select>
                    </div>
                  </div>

                  {osteomyelitis.sequestrum && (
                    <div className="bg-red-100 border border-red-300 rounded p-2 text-sm text-red-800">
                      <strong>⚠️ Sequestrum Present:</strong> Dead bone acts as foreign body and biofilm nidus. Antibiotics cannot penetrate - surgical removal or amputation required.
                    </div>
                  )}
                </div>
              )}

              {/* Clinical Signs */}
              <div className="grid grid-cols-2 gap-4">
                <label className="flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-gray-50">
                  <input
                    type="checkbox"
                    checked={osteomyelitis.probeToBone}
                    onChange={(e) => updateOsteo('probeToBone', e.target.checked)}
                    className="w-4 h-4 text-orange-600 rounded"
                  />
                  <span className="text-sm">Positive Probe-to-Bone Test</span>
                </label>
                <label className="flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-gray-50">
                  <input
                    type="checkbox"
                    checked={osteomyelitis.radiographicChanges}
                    onChange={(e) => updateOsteo('radiographicChanges', e.target.checked)}
                    className="w-4 h-4 text-orange-600 rounded"
                  />
                  <span className="text-sm">X-ray Changes</span>
                </label>
              </div>
              {/* An X-ray of the foot can be requested from here; the tick records what it showed. */}
              {onFieldStatus && <MapFieldChips map={fieldStatus ?? {}} onMap={onFieldStatus} field={{ id: 'limb_salvage.xray', label: 'X-ray of the foot', kind: 'check', }} hasValue={true} />}

              {/* Imaging & Biopsy */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">MRI Findings</label>
                  <select
                    value={osteomyelitis.mriFindings || 'not_done'}
                    onChange={(e) => updateOsteo('mriFindings', e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    <option value="not_done">Not Done</option>
                    <option value="negative">Negative</option>
                    <option value="suspicious">Suspicious</option>
                    <option value="positive">Positive</option>
                  </select>
                  {onFieldStatus && <MapFieldChips map={fieldStatus ?? {}} onMap={onFieldStatus} field={{ id: 'limb_salvage.mri', label: 'MRI (osteomyelitis)', kind: 'select', options: ['Not Done', 'Negative', 'Suspicious', 'Positive'], }} hasValue={!!osteomyelitis.mriFindings && osteomyelitis.mriFindings !== 'not_done'} onClearValue={() => updateOsteo('mriFindings', 'not_done')} />}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Bone Biopsy</label>
                  <select
                    value={osteomyelitis.boneBiopsy || 'not_done'}
                    onChange={(e) => updateOsteo('boneBiopsy', e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    <option value="not_done">Not Done</option>
                    <option value="negative">Negative</option>
                    <option value="positive">Positive</option>
                  </select>
                  {onFieldStatus && <MapFieldChips map={fieldStatus ?? {}} onMap={onFieldStatus} field={{ id: 'limb_salvage.bone_biopsy', label: 'Bone biopsy', kind: 'select', options: ['Not Done', 'Negative', 'Positive'], }} hasValue={!!osteomyelitis.boneBiopsy && osteomyelitis.boneBiopsy !== 'not_done'} onClearValue={() => updateOsteo('boneBiopsy', 'not_done')} />}
                </div>
              </div>

              {/* Affected Bones */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Affected Bones</label>
                <div className="flex flex-wrap gap-2">
                  {commonBones.map((bone) => (
                    <button
                      key={bone}
                      onClick={() => toggleBone(bone)}
                      className={`px-2 py-1 rounded text-sm transition-colors ${
                        osteomyelitis.affectedBones?.includes(bone)
                          ? 'bg-orange-500 text-white'
                          : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                      }`}
                    >
                      {bone}
                    </button>
                  ))}
                </div>
                {osteomyelitis.affectedBones && osteomyelitis.affectedBones.length >= 3 && (
                  <p className="text-sm text-red-600 mt-2 font-medium">
                    ⚠️ Multiple bones involved ({osteomyelitis.affectedBones.length}) - consider more proximal amputation level
                  </p>
                )}
              </div>

              {/* Duration & Notes */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Duration (Text)</label>
                  <input
                    type="text"
                    value={osteomyelitis.duration || ''}
                    onChange={(e) => updateOsteo('duration', e.target.value)}
                    placeholder="e.g., 2 weeks"
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                  <input
                    type="text"
                    value={osteomyelitis.notes || ''}
                    onChange={(e) => updateOsteo('notes', e.target.value)}
                    placeholder="Additional findings..."
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Neuropathy Assessment */}
      <div className="bg-white border rounded-lg p-4">
        <h4 className="font-medium text-gray-900 mb-4">Neuropathy Assessment</h4>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
            <input
              type="checkbox"
              checked={monofilamentTest}
              onChange={(e) => onUpdate({ monofilamentTest: e.target.checked })}
              className="w-5 h-5 text-blue-600 rounded"
            />
            <div>
              <span className="font-medium text-sm">Monofilament Test</span>
              <p className="text-xs text-gray-500">Checked = sensation absent</p>
            </div>
          </label>
          
          <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
            <input
              type="checkbox"
              checked={vibrationSense}
              onChange={(e) => onUpdate({ vibrationSense: e.target.checked })}
              className="w-5 h-5 text-blue-600 rounded"
            />
            <div>
              <span className="font-medium text-sm">Vibration Sense</span>
              <p className="text-xs text-gray-500">Checked = absent</p>
            </div>
          </label>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Ankle Reflexes</label>
            <select
              value={ankleReflexes}
              onChange={(e) => onUpdate({ ankleReflexes: e.target.value as 'present' | 'diminished' | 'absent' })}
              className="w-full px-3 py-2 border rounded-lg"
            >
              <option value="present">Present</option>
              <option value="diminished">Diminished</option>
              <option value="absent">Absent</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Neuropathy Symptoms</label>
          <div className="flex flex-wrap gap-2">
            {neuropathySymptomOptions.map((symptom) => (
              <button
                key={symptom}
                onClick={() => toggleNeuropathySymptom(symptom)}
                className={`px-2 py-1 rounded text-sm transition-colors ${
                  neuropathySymptoms?.includes(symptom)
                    ? 'bg-blue-500 text-white'
                    : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                }`}
              >
                {symptom}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Warning for severe sepsis */}
      {(sepsis.sepsisSeverity === 'severe_sepsis' || sepsis.sepsisSeverity === 'septic_shock') && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-5 w-5 text-red-600 mt-0.5" />
            <div className="text-sm text-red-800">
              <p className="font-medium">Critical: {sepsis.sepsisSeverity === 'septic_shock' ? 'Septic Shock' : 'Severe Sepsis'}</p>
              <p>Immediate resuscitation, IV antibiotics, and source control required. Consider ICU admission.</p>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          ANKLE JOINT INTEGRITY ASSESSMENT
          ============================================================ */}
      <div className="bg-white border-2 border-purple-200 rounded-lg p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-purple-900 flex items-center gap-2">
            <Activity className="h-5 w-5 text-purple-600" />
            Ankle Joint Integrity
          </h3>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={ankleJointIntegrity.assessed}
              onChange={(e) => updateAnkle('assessed', e.target.checked)}
              className="w-4 h-4 text-purple-600 rounded"
            />
            <span className="font-medium">Ankle assessed</span>
          </label>
        </div>
        <p className="text-xs text-gray-600 mb-4">
          The integrity of the tibio-talar joint is critical for limb-salvage decisions. A destroyed,
          septic or unstable ankle dramatically reduces the chance that a foot-preserving operation will
          produce a weight-bearing limb and may push the decision toward below-knee amputation.
        </p>

        {ankleJointIntegrity.assessed && (
          <div className="space-y-4">
            {/* Stability / ROM / Deformity / Weight bearing */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={ankleJointIntegrity.stable}
                  onChange={(e) => updateAnkle('stable', e.target.checked)}
                  className="w-5 h-5 text-purple-600 rounded"
                />
                <div>
                  <span className="font-medium text-sm">Joint stable on stress testing</span>
                  <p className="text-xs text-gray-500">Uncheck if unstable / ligamentous laxity</p>
                </div>
              </label>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Range of motion</label>
                <select
                  value={ankleJointIntegrity.rangeOfMotion}
                  onChange={(e) => updateAnkle('rangeOfMotion', e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  <option value="full">Full</option>
                  <option value="reduced">Reduced</option>
                  <option value="fixed">Fixed (ankylosis / fused)</option>
                  <option value="flail">Flail (no useful motion)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Deformity</label>
                <select
                  value={ankleJointIntegrity.deformity}
                  onChange={(e) => updateAnkle('deformity', e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  <option value="none">None</option>
                  <option value="varus">Varus</option>
                  <option value="valgus">Valgus</option>
                  <option value="equinus">Equinus</option>
                  <option value="calcaneus">Calcaneus</option>
                  <option value="rocker_bottom">Rocker-bottom</option>
                  <option value="charcot">Charcot collapse</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Weight bearing</label>
                <select
                  value={ankleJointIntegrity.weightBearing}
                  onChange={(e) => updateAnkle('weightBearing', e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  <option value="full">Full</option>
                  <option value="partial">Partial</option>
                  <option value="non_weight_bearing">Non-weight bearing</option>
                  <option value="unable">Unable</option>
                </select>
              </div>
            </div>

            {/* Inflammatory / pathology checkboxes */}
            <div>
              <p className="text-sm font-medium text-gray-700 mb-2">Clinical findings (tick all that apply)</p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {[
                  { key: 'swelling', label: 'Swelling' },
                  { key: 'effusion', label: 'Effusion' },
                  { key: 'warmth', label: 'Warmth' },
                  { key: 'tenderness', label: 'Tenderness' },
                  { key: 'crepitus', label: 'Crepitus' },
                  { key: 'ligamentInjury', label: 'Ligament injury' },
                  { key: 'malleolarFracture', label: 'Malleolar #' },
                  { key: 'ulcerOverJoint', label: 'Ulcer over joint' },
                  { key: 'charcotNeuroarthropathy', label: 'Charcot neuro-arthropathy' },
                ].map((f) => (
                  <label key={f.key} className="flex items-center gap-2 text-sm p-2 border rounded hover:bg-gray-50">
                    <input
                      type="checkbox"
                      checked={!!(ankleJointIntegrity as any)[f.key]}
                      onChange={(e) => updateAnkle(f.key as keyof AnkleJointIntegrity, e.target.checked)}
                      className="w-4 h-4 text-purple-600 rounded"
                    />
                    {f.label}
                  </label>
                ))}
              </div>
            </div>

            {/* Critical red-flag checkboxes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 p-3 border-2 border-red-200 bg-red-50 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={ankleJointIntegrity.septicArthritis}
                  onChange={(e) => updateAnkle('septicArthritis', e.target.checked)}
                  className="w-5 h-5 text-red-600 rounded"
                />
                <div>
                  <span className="font-medium text-sm text-red-900">Septic arthritis of ankle</span>
                  <p className="text-xs text-red-700">Surgical emergency — urgent ortho referral</p>
                </div>
              </label>
              <label className="flex items-center gap-2 p-3 border-2 border-red-200 bg-red-50 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={ankleJointIntegrity.jointInvolvedInOsteomyelitis}
                  onChange={(e) => updateAnkle('jointInvolvedInOsteomyelitis', e.target.checked)}
                  className="w-5 h-5 text-red-600 rounded"
                />
                <div>
                  <span className="font-medium text-sm text-red-900">OM extending into joint</span>
                  <p className="text-xs text-red-700">Foot-preserving surgery rarely succeeds</p>
                </div>
              </label>
            </div>

            {/* Imaging + notes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">X-ray findings</label>
                <input
                  type="text"
                  value={ankleJointIntegrity.xrayFindings || ''}
                  onChange={(e) => updateAnkle('xrayFindings', e.target.value)}
                  placeholder="e.g. talar collapse, joint space loss"
                  className="w-full px-3 py-2 border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">MRI findings</label>
                <input
                  type="text"
                  value={ankleJointIntegrity.mriFindings || ''}
                  onChange={(e) => updateAnkle('mriFindings', e.target.value)}
                  placeholder="e.g. effusion, bone oedema"
                  className="w-full px-3 py-2 border rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
              <textarea
                value={ankleJointIntegrity.notes || ''}
                onChange={(e) => updateAnkle('notes', e.target.value)}
                rows={2}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>

            {/* Red-flag banner */}
            {(ankleJointIntegrity.septicArthritis || ankleJointIntegrity.jointInvolvedInOsteomyelitis) && (
              <div className="bg-red-50 border border-red-300 rounded-lg p-3 flex items-start gap-2">
                <AlertTriangle className="h-5 w-5 text-red-600 mt-0.5" />
                <div className="text-sm text-red-800">
                  <p className="font-semibold">Ankle joint red flag</p>
                  <p>This finding may override the otherwise-recommended management and push the decision toward below-knee amputation. Confirm with imaging and urgent orthopaedic / vascular review.</p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
