/**
 * New STI Assessment Form Tab
 * Allows clinicians to create a new soft tissue infection assessment
 * with classification, severity, red flags, comorbidities, and auto-generate treatment plan.
 * The LRINEC results each offer "Not available" / "Request"; LRINEC scores only the
 * results entered and lists the rest (never read as normal). Requested tests become
 * one real request, with the request PDF, when the assessment is saved.
 */

import React, { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { v4 as uuidv4 } from 'uuid';
import toast from 'react-hot-toast';
import {
  Search, AlertTriangle, CheckCircle2, Save, Zap, User
} from 'lucide-react';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import {
  STI_CLASSIFICATIONS_DETAIL,
  LOCATION_CONSIDERATIONS,
  TREATMENT_PROTOCOLS,
} from '../data/stiProtocolData';
import type { STIAssessment } from '../../../types';
import { patientFullName } from '../../../utils/patientName';
import { MapFieldChips, type StatusMap } from '../../investigations/components/MapFieldChips';
import RequestedTestsPanel, { requestAndPrint } from '../../investigations/components/RequestedTestsPanel';
import type { RequestLine } from '../../investigations/reviewRequests';
import { scoreLRINECPartial, lrinecLabsToSI, LRINEC_ITEMS, LRINEC_ITEM_LABEL, LRINEC_ITEM_ANALYTE, type LRINECItem, type LRINECUnits } from '../services/scoringService';
import UnitSelect, { useAnalyteUnit } from '../../../components/common/UnitSelect';
import { convertText } from '../../../utils/units/analytes';

type BoolComorbidity = Exclude<keyof STIAssessment['comorbidities'], 'lrinecLabs' | 'lrinecMissing' | 'fieldStatus'>;

/**
 * The LRINEC results. CRP, Hb, creatinine and glucose have unit switches (as
 * the LRINEC calculator; SI by default) and are scored in the unit typed;
 * they are saved in the SI units. WBC and sodium have one number in any unit.
 */
const LRINEC_FIELDS: { item: LRINECItem; fixedUnit?: string }[] = [
  { item: 'crp' },
  { item: 'wbc', fixedUnit: '×10⁹/L' },
  { item: 'hemoglobin' },
  { item: 'sodium', fixedUnit: 'mmol/L' },
  { item: 'creatinine' },
  { item: 'glucose' },
];
const emptyLabs = (): Record<LRINECItem, string> => ({ crp: '', wbc: '', hemoglobin: '', sodium: '', creatinine: '', glucose: '' });
const fieldId = (item: LRINECItem | 'hba1c') => `nsti.${item}`;

const RED_FLAG_LABELS: { key: keyof STIAssessment['redFlags']; label: string }[] = [
  { key: 'painOutOfProportion', label: 'Pain out of proportion' },
  { key: 'crepitus', label: 'Crepitus' },
  { key: 'skinNecrosis', label: 'Skin necrosis' },
  { key: 'hemorrhagicBullae', label: 'Hemorrhagic bullae' },
  { key: 'dishwaterDrainage', label: 'Dishwater drainage' },
  { key: 'rapidProgression', label: 'Rapid progression' },
  { key: 'systemicToxicity', label: 'Systemic toxicity' },
  { key: 'failureToRespond', label: 'Failure to respond to IV antibiotics' },
];

const COMORBIDITY_LABELS: { key: BoolComorbidity; label: string }[] = [
  { key: 'diabetesMellitus', label: 'Diabetes Mellitus' },
  { key: 'renalImpairment', label: 'Renal Impairment' },
  { key: 'hepaticImpairment', label: 'Jaundice / Hepatic' },
  { key: 'immunosuppressed', label: 'Immunosuppressed' },
  { key: 'peripheralVascular', label: 'Peripheral Vascular Disease' },
  { key: 'obesity', label: 'Obesity' },
  { key: 'alcoholism', label: 'Alcoholism' },
  { key: 'hivPositive', label: 'HIV Positive' },
];

const emptyRedFlags = (): STIAssessment['redFlags'] => ({
  painOutOfProportion: false,
  crepitus: false,
  skinNecrosis: false,
  hemorrhagicBullae: false,
  dishwaterDrainage: false,
  rapidProgression: false,
  systemicToxicity: false,
  failureToRespond: false,
});

const emptyComorbidities = (): STIAssessment['comorbidities'] => ({
  diabetesMellitus: false,
  renalImpairment: false,
  hepaticImpairment: false,
  immunosuppressed: false,
  peripheralVascular: false,
  obesity: false,
  alcoholism: false,
  hivPositive: false,
});

export default function NewAssessmentTab({ initialPatientId }: { initialPatientId?: string } = {}) {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(initialPatientId ?? null);
  const [saving, setSaving] = useState(false);

  // Form state
  const [classification, setClassification] = useState('');
  const [location, setLocation] = useState('');
  const [onsetDate, setOnsetDate] = useState('');
  const [durationHours, setDurationHours] = useState('');
  const [painScore, setPainScore] = useState('');
  const [redFlags, setRedFlags] = useState<STIAssessment['redFlags']>(emptyRedFlags());
  const [comorbidities, setComorbidities] = useState<STIAssessment['comorbidities']>(emptyComorbidities());
  const [hba1c, setHba1c] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [labs, setLabs] = useState<Record<LRINECItem, string>>(emptyLabs());
  const [marks, setMarks] = useState<StatusMap>({});
  const [requestLines, setRequestLines] = useState<RequestLine[]>([]);

  // The unit each switchable result is typed in (shared preference with the other calculators).
  const [crpUnit, setCrpUnit] = useAnalyteUnit('crp');
  const [hbUnit, setHbUnit] = useAnalyteUnit('hb');
  const [crUnit, setCrUnit] = useAnalyteUnit('creatinine');
  const [gluUnit, setGluUnit] = useAnalyteUnit('glucose');
  const units: LRINECUnits = useMemo(() => ({ crp: crpUnit, hemoglobin: hbUnit, creatinine: crUnit, glucose: gluUnit }), [crpUnit, hbUnit, crUnit, gluUnit]);
  const unitSetter: Partial<Record<LRINECItem, (u: string) => void>> = { crp: setCrpUnit, hemoglobin: setHbUnit, creatinine: setCrUnit, glucose: setGluUnit };
  const typedLabs = useMemo(() => Object.fromEntries(
    LRINEC_ITEMS.map(i => [i, labs[i] === '' ? undefined : Number(labs[i])]),
  ) as Partial<Record<LRINECItem, number>>, [labs]);
  const lrinec = useMemo(() => scoreLRINECPartial(typedLabs, units), [typedLabs, units]);

  // Patient search
  const patients = useLiveQuery(async () => {
    if (!searchQuery || searchQuery.length < 2) return [];
    const q = searchQuery.toLowerCase();
    const all = await db.patients.toArray();
    return all.filter(p =>
      p.firstName?.toLowerCase().includes(q) ||
      p.lastName?.toLowerCase().includes(q) ||
      p.hospitalNumber?.toLowerCase().includes(q)
    ).slice(0, 10);
  }, [searchQuery]);

  const selectedPatient = useLiveQuery(
    () => selectedPatientId ? db.patients.get(selectedPatientId) : undefined,
    [selectedPatientId]
  );

  // Derive classification details
  const selectedClassification = useMemo(
    () => STI_CLASSIFICATIONS_DETAIL.find(c => c.id === classification),
    [classification]
  );

  const severity = selectedClassification?.severity || '';
  const eronClass = selectedClassification?.eronClass || '';

  // Count active red flags
  const activeRedFlags = Object.values(redFlags).filter(Boolean).length;

  // Generate treatment plan based on classification + comorbidities
  const generateTreatmentPlan = () => {
    if (!selectedClassification) return null;

    // Find matching treatment protocol by severity
    let protocol = TREATMENT_PROTOCOLS.find(p => p.severity === selectedClassification.severity);
    // Fallback to most severe if critical
    if (!protocol && selectedClassification.severity === 'critical') {
      protocol = TREATMENT_PROTOCOLS.find(p => p.severity === 'severe');
    }
    if (!protocol) return null;

    const antibiotics = protocol.antibiotics.map(abx => ({
      drug: abx.drug,
      dose: abx.dose,
      route: abx.route,
      frequency: abx.frequency,
      duration: abx.duration,
    }));

    const surgicalPlan = protocol.surgicalInterventions.map(si => `${si.procedure} — ${si.timing}`);
    const supportiveCare = [...protocol.supportiveCare];
    const monitoring = [...protocol.monitoring];
    const escalationCriteria = [...protocol.escalationCriteria];

    // Auto-generate lab orders based on severity
    const labOrders: string[] = [
      'CBC (FBC)', 'BMP (Na, K, Creatinine, Glucose)', 'CRP', 'Blood Lactate',
    ];
    if (selectedClassification.severity === 'severe' || selectedClassification.severity === 'critical') {
      labOrders.push('ABG', 'CK (Creatine Kinase)', 'Blood Culture x2', 'Coagulation (PT, aPTT, INR)', 'D-dimer', 'Blood Group & Crossmatch', 'Wound/Tissue Culture');
    }
    if (comorbidities.diabetesMellitus) {
      labOrders.push('HbA1c', '4-hourly Blood Sugar');
    }
    if (comorbidities.renalImpairment) {
      labOrders.push('Daily U&E', 'Urine Myoglobin');
    }
    if (comorbidities.hivPositive || comorbidities.immunosuppressed) {
      labOrders.push('HIV Screen', 'Hepatitis B & C');
    }

    return { antibiotics, surgicalPlan, supportiveCare, monitoring, labOrders, escalationCriteria };
  };

  const handleSave = async () => {
    if (!selectedPatientId || !selectedPatient || !classification || !selectedClassification) {
      toast.error('Please select a patient and classification');
      return;
    }

    setSaving(true);
    try {
      const treatmentPlan = generateTreatmentPlan();
      const now = new Date();
      // Saved in the SI units, whatever unit each was typed in.
      const lrinecLabs = lrinecLabsToSI(Object.fromEntries(LRINEC_ITEMS.filter(i => lrinec.points[i] !== null).map(i => [i, typedLabs[i]])), units);
      const assessment: STIAssessment = {
        id: uuidv4(),
        patientId: selectedPatientId,
        patientName: patientFullName(selectedPatient),
        hospitalId: user?.hospitalId || '',
        classification,
        classificationName: selectedClassification.name,
        severity: selectedClassification.severity,
        eronClass: selectedClassification.eronClass,
        location,
        onsetDate: onsetDate || undefined,
        durationHours: durationHours ? parseInt(durationHours) : undefined,
        painScore: painScore ? parseInt(painScore) : undefined,
        clinicalFeatures: selectedClassification.clinicalFeatures,
        redFlags,
        comorbidities: { ...comorbidities, lrinecLabs, lrinecMissing: lrinec.missing, fieldStatus: marks },
        hba1c: hba1c ? parseFloat(hba1c) : undefined,
        lrinecScore: lrinec.complete ? lrinec.scoreSoFar : undefined,
        lrinecRisk: lrinec.riskCategory ? (lrinec.riskCategory.charAt(0).toUpperCase() + lrinec.riskCategory.slice(1)) as 'Low' | 'Moderate' | 'High' : undefined,
        generatedTreatmentPlan: treatmentPlan || undefined,
        status: 'active',
        additionalNotes: additionalNotes || undefined,
        assessedBy: user?.id || '',
        assessedByName: user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '',
        createdAt: now,
        updatedAt: now,
      };

      await db.stiAssessments.add(assessment);
      toast.success('Assessment saved & treatment plan generated!');

      // The tests requested on the LRINEC results: one request, the request PDF downloads.
      // A failure here never undoes the saved assessment.
      if (requestLines.length && user) {
        try {
          await requestAndPrint({
            patientId: selectedPatientId, hospitalId: assessment.hospitalId || undefined,
            sourceKey: `nsti:${assessment.id}`, diagnosis: selectedClassification.name,
            context: 'Requested during: Soft tissue infection assessment', lines: requestLines,
          }, user, { patient: selectedPatient });
        } catch (e) {
          console.error('NSTI requests failed:', e);
          toast.error('The assessment is saved, but the tests could not be requested. Request them from the Investigations page.');
        }
      }

      // Reset form
      setSelectedPatientId(null);
      setSearchQuery('');
      setClassification('');
      setLocation('');
      setOnsetDate('');
      setDurationHours('');
      setPainScore('');
      setRedFlags(emptyRedFlags());
      setComorbidities(emptyComorbidities());
      setHba1c('');
      setAdditionalNotes('');
      setLabs(emptyLabs());
      setMarks({});
    } catch (err) {
      console.error('Failed to save STI assessment:', err);
      toast.error('Failed to save assessment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Patient Selection */}
      <div className="bg-white border rounded-lg p-4">
        <h3 className="font-bold text-sm text-gray-800 mb-3 flex items-center gap-2">
          <User size={16} /> Select Patient
        </h3>
        {selectedPatient ? (
          <div className="flex items-center justify-between bg-blue-50 rounded-lg p-3">
            <div>
              <p className="font-semibold text-blue-900">
                {patientFullName(selectedPatient)}
              </p>
              <p className="text-sm text-blue-700">{selectedPatient.hospitalNumber}</p>
            </div>
            <button onClick={() => { setSelectedPatientId(null); setSearchQuery(''); }}
              className="text-sm text-blue-600 hover:underline">Change</button>
          </div>
        ) : (
          <div className="relative">
            <Search className="absolute left-3 top-2.5 text-gray-400" size={16} />
            <input
              type="text"
              placeholder="Search by name or hospital number..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input pl-9 w-full"
            />
            {patients && patients.length > 0 && (
              <div className="absolute z-10 mt-1 w-full bg-white border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                {patients.map(p => (
                  <button key={p.id}
                    onClick={() => { setSelectedPatientId(p.id); setSearchQuery(''); }}
                    className="w-full text-left px-4 py-2 hover:bg-blue-50 text-sm border-b last:border-b-0">
                    <span className="font-medium">{patientFullName(p)}</span>
                    <span className="text-gray-500 ml-2">({p.hospitalNumber})</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Classification & Severity */}
      <div className="bg-white border rounded-lg p-4">
        <h3 className="font-bold text-sm text-gray-800 mb-3">Classification & Severity</h3>
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Classification *</label>
            <select value={classification} onChange={(e) => setClassification(e.target.value)}
              className="input w-full">
              <option value="">Select classification...</option>
              {STI_CLASSIFICATIONS_DETAIL.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} (Class {c.eronClass})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Severity *</label>
            <input type="text" readOnly value={severity ? severity.charAt(0).toUpperCase() + severity.slice(1) : ''}
              className="input w-full bg-gray-50" placeholder="Auto-filled from classification" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Location</label>
            <select value={location} onChange={(e) => setLocation(e.target.value)} className="input w-full">
              <option value="">Select location...</option>
              {LOCATION_CONSIDERATIONS.map(loc => (
                <option key={loc.location} value={loc.location}>{loc.location}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Onset Date</label>
            <input type="date" value={onsetDate} onChange={(e) => setOnsetDate(e.target.value)}
              className="input w-full" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Duration (hours)</label>
            <input type="number" value={durationHours} onChange={(e) => setDurationHours(e.target.value)}
              className="input w-full" placeholder="e.g. 48" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Pain Score (0-10)</label>
            <input type="number" min="0" max="10" value={painScore}
              onChange={(e) => setPainScore(e.target.value)} className="input w-full" placeholder="0-10" />
          </div>
        </div>

        {/* Eron Class display */}
        {eronClass && (
          <div className={`mt-3 p-3 rounded-lg text-sm ${
            eronClass === 'IV' ? 'bg-red-50 text-red-800 border border-red-200' :
            eronClass === 'III' ? 'bg-orange-50 text-orange-800 border border-orange-200' :
            eronClass === 'II' ? 'bg-yellow-50 text-yellow-800 border border-yellow-200' :
            'bg-green-50 text-green-800 border border-green-200'
          }`}>
            <strong>Eron Class {eronClass}</strong> — {
              eronClass === 'IV' ? 'Sepsis / Life-threatening — ICU required' :
              eronClass === 'III' ? 'Significant systemic toxicity' :
              eronClass === 'II' ? 'Systemic illness or comorbidities' :
              'No systemic toxicity, no comorbidities'
            }
          </div>
        )}
      </div>

      {/* Clinical Features & Red Flags */}
      <div className="bg-white border rounded-lg p-4">
        <h3 className="font-bold text-sm text-gray-800 mb-3 flex items-center gap-2">
          <AlertTriangle size={16} className="text-red-500" /> Clinical Features & Red Flags
        </h3>
        {activeRedFlags > 0 && (
          <div className="bg-red-50 border border-red-200 rounded p-3 mb-3 text-sm text-red-800">
            <strong>⚠️ {activeRedFlags} Red Flag{activeRedFlags > 1 ? 's' : ''} Present</strong>
            {(redFlags.crepitus || redFlags.skinNecrosis || redFlags.hemorrhagicBullae) && (
              <p className="mt-1 font-bold text-red-900">
                HARD SIGNS OF NSTI — Emergent surgical exploration warranted regardless of LRINEC score!
              </p>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {RED_FLAG_LABELS.map(({ key, label }) => (
            <label key={key} className={`flex items-center gap-2 p-2 rounded border cursor-pointer text-sm ${
              redFlags[key] ? 'bg-red-50 border-red-300' : 'border-gray-200 hover:border-gray-300'
            }`}>
              <input type="checkbox" checked={redFlags[key]}
                onChange={(e) => setRedFlags({ ...redFlags, [key]: e.target.checked })}
                className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500" />
              {label}
            </label>
          ))}
        </div>
      </div>

      {/* LRINEC results */}
      <div className="bg-white border rounded-lg p-4" data-testid="nsti-labs">
        <h3 className="font-bold text-sm text-gray-800 mb-1">Laboratory results (LRINEC)</h3>
        <p className="text-xs text-gray-500 mb-3">Leave a result blank, or mark it Not available or Request, when it is not back. A blank result is never scored as normal.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {LRINEC_FIELDS.map(({ item, fixedUnit }) => {
            const analyte = LRINEC_ITEM_ANALYTE[item];
            const unit = units[item as keyof LRINECUnits];
            return (
            <div key={item}>
              <label htmlFor={`nsti-lab-${item}`} className="block text-sm font-medium text-gray-700 mb-1">{LRINEC_ITEM_LABEL[item]}{fixedUnit ? ` (${fixedUnit})` : ''}</label>
              <div className="flex gap-2">
                <input id={`nsti-lab-${item}`} type="number" step="any" min="0" inputMode="decimal" value={labs[item]} data-testid={`nsti-lab-${item}`}
                  onChange={(e) => setLabs({ ...labs, [item]: e.target.value })} className="input w-full min-w-0" />
                {analyte && unit && (
                  // Switching a unit moves the number already typed, so it keeps its meaning.
                  <UnitSelect analyte={analyte} value={unit} data-testid={`nsti-unit-${item}`}
                    onChange={u => { setLabs(l => ({ ...l, [item]: convertText(analyte, l[item], unit, u) })); unitSetter[item]?.(u); }} />
                )}
              </div>
              <MapFieldChips map={marks} onMap={setMarks} field={{ id: fieldId(item), label: LRINEC_ITEM_LABEL[item], kind: 'number' }}
                hasValue={labs[item] !== ''} onClearValue={() => setLabs(l => ({ ...l, [item]: '' }))} allowRequest={!!selectedPatientId} />
              {lrinec.points[item] !== null && <p className="text-[11px] text-gray-500 mt-0.5">{lrinec.points[item]} point{lrinec.points[item] === 1 ? '' : 's'}</p>}
            </div>
            );
          })}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">HbA1c (%)</label>
            <input type="number" step="0.1" min="0" value={hba1c} onChange={(e) => setHba1c(e.target.value)}
              className="input w-full" placeholder="e.g. 8.5" data-testid="nsti-lab-hba1c" />
            <MapFieldChips map={marks} onMap={setMarks} field={{ id: fieldId('hba1c'), label: 'HbA1c', kind: 'number' }}
              hasValue={hba1c !== ''} onClearValue={() => setHba1c('')} allowRequest={!!selectedPatientId} />
          </div>
        </div>
        <div className={`mt-3 p-3 rounded-lg text-sm border ${
          lrinec.riskCategory === 'high' ? 'bg-red-50 text-red-800 border-red-200' :
          lrinec.riskCategory === 'moderate' ? 'bg-orange-50 text-orange-800 border-orange-200' :
          lrinec.riskCategory === 'low' ? 'bg-green-50 text-green-800 border-green-200' :
          'bg-gray-50 text-gray-800 border-gray-200'}`} data-testid="nsti-lrinec">
          <strong>{lrinec.complete ? `LRINEC ${lrinec.scoreSoFar}` : `LRINEC so far: ${lrinec.scoreSoFar} (${6 - lrinec.missing.length} of 6 results)`}</strong>
          <p className="mt-1">{lrinec.interpretation}</p>
        </div>
      </div>

      {/* Comorbidities */}
      <div className="bg-white border rounded-lg p-4">
        <h3 className="font-bold text-sm text-gray-800 mb-3">Comorbidities</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          {COMORBIDITY_LABELS.map(({ key, label }) => (
            <label key={key} className={`flex items-center gap-2 p-2 rounded border cursor-pointer text-sm ${
              comorbidities[key] ? 'bg-purple-50 border-purple-300' : 'border-gray-200 hover:border-gray-300'
            }`}>
              <input type="checkbox" checked={comorbidities[key]}
                onChange={(e) => setComorbidities({ ...comorbidities, [key]: e.target.checked })}
                className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500" />
              {label}
            </label>
          ))}
        </div>
      </div>

      {/* Additional Notes */}
      <div className="bg-white border rounded-lg p-4">
        <h3 className="font-bold text-sm text-gray-800 mb-3">Additional Notes</h3>
        <textarea value={additionalNotes} onChange={(e) => setAdditionalNotes(e.target.value)}
          className="input w-full h-24" placeholder="Clinical notes, relevant history..." />
      </div>

      {selectedPatientId && (
        <RequestedTestsPanel patientId={selectedPatientId} patient={selectedPatient} answers={marks} sourceKey={null}
          requestOn="Save Assessment & Generate Treatment Plan" onLines={setRequestLines} sourceLabel="assessment"
          context="Requested during: Soft tissue infection assessment" disabled={saving} />
      )}

      {/* Action Buttons */}
      <div className="flex gap-3">
        <button onClick={handleSave} disabled={saving || !selectedPatientId || !classification}
          className="btn btn-primary flex items-center gap-2">
          <Save size={16} />
          {saving ? 'Saving...' : 'Save Assessment & Generate Treatment Plan'}
        </button>
      </div>
    </div>
  );
}
