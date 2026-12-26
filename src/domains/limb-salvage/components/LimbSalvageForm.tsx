// Main Limb Salvage Assessment Form - Multi-step Wizard
import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { 
  X, 
  ChevronLeft, 
  ChevronRight, 
  Save, 
  Check,
  User,
  Activity,
  Heart,
  Bug,
  Pill,
  FileText
} from 'lucide-react';
import toast from 'react-hot-toast';

import PatientSelectionStep from './PatientSelectionStep';
import WoundClassificationStep from './WoundClassificationStep';
import VascularAssessmentStep from './VascularAssessmentStep';
import InfectionOsteoStep from './InfectionOsteoStep';
import ComorbiditiesStep from './ComorbiditiesStep';
import ScoreSummaryStep from './ScoreSummaryStep';

import { db } from '../../../database';
import { ageInYears } from '../../../utils/safeDate';
import { useAuth } from '../../../contexts/AuthContext';
import { calculateLimbSalvageScore, generateRecommendations, recommendAmputationLevel, determineManagement, generateConsentOptions } from '../../../services/limbSalvageService';
import { syncRecord } from '../../../services/cloudSyncService';

import type { 
  LimbSalvageAssessment,
  WagnerGrade,
  TexasClassification,
  WIFIClassification,
  SINBADScore,
  DopplerFindings,
  OsteomyelitisAssessment,
  SepsisAssessment,
  RenalStatus,
  DiabeticFootComorbidities,
  LimbSalvageScore,
  LimbSalvageRecommendation,
  AmputationLevel,
} from '../../../types';
import { Sheet } from '../../../components/motion';
import RequestedTestsPanel from '../../investigations/components/RequestedTestsPanel';
import type { StatusMap } from '../../investigations/components/MapFieldChips';

interface LimbSalvageFormProps {
  onClose: () => void;
  onSave: () => void;
  existingAssessment?: LimbSalvageAssessment;
  /** Start a new assessment with this patient selected (ignored when editing). */
  initialPatientId?: string | null;
}

// Initial state for form
const getInitialFormData = (): Partial<LimbSalvageAssessment> => ({
  patientId: '',
  patientAge: 0,
  patientGender: 'male',
  affectedSide: 'left',
  wagnerGrade: 0 as WagnerGrade,
  texasClassification: { grade: 0, stage: 'A' } as TexasClassification,
  wifiClassification: { wound: 0, ischemia: 0, footInfection: 0 } as WIFIClassification,
  sinbadScore: { site: 0, ischemia: 0, neuropathy: 0, bacterialInfection: 0, area: 0, depth: 0, total: 0 } as SINBADScore,
  woundLocation: '',
  woundSize: { length: 0, width: 0, depth: 0, area: 0 },
  woundShape: 'ellipse' as const,
  woundDuration: 0,
  wounds: [], // Multiple wounds support
  previousDebridement: false,
  debridementCount: 0,
  dopplerFindings: {
    arterial: {
      femoralArtery: 'not_assessed',
      poplitealArtery: 'not_assessed',
      anteriorTibialArtery: 'not_assessed',
      posteriorTibialArtery: 'not_assessed',
      dorsalisPedisArtery: 'not_assessed',
      peronealArtery: 'not_assessed',
      // ABI and the waveform are left unrecorded until measured (they defaulted to 1.0 and triphasic).
      calcification: false,
    },
    venous: {
      greatSaphenousVein: 'not_assessed',
      smallSaphenousVein: 'not_assessed',
      poplitealVein: 'not_assessed',
      femoralVein: 'not_assessed',
      deepVeinThrombosis: false,
      chronicVenousInsufficiency: false,
    },
  } as DopplerFindings,
  angiogramPerformed: false,
  angiogramFindings: '',
  previousRevascularization: false,
  revascularizationDetails: '',
  monofilamentTest: false,
  vibrationSense: false,
  ankleReflexes: 'present',
  neuropathySymptoms: [],
  ankleJointIntegrity: {
    assessed: false,
    stable: true,
    rangeOfMotion: 'full',
    deformity: 'none',
    swelling: false,
    effusion: false,
    warmth: false,
    tenderness: false,
    crepitus: false,
    septicArthritis: false,
    jointInvolvedInOsteomyelitis: false,
    charcotNeuroarthropathy: false,
    ligamentInjury: false,
    malleolarFracture: false,
    ulcerOverJoint: false,
    weightBearing: 'full',
  },
  osteomyelitis: {
    suspected: false,
    probeToBone: false,
    radiographicChanges: false,
    affectedBones: [],
  } as OsteomyelitisAssessment,
  sepsis: {
    clinicalFeatures: {
      alteredMentalStatus: false,
      // Vitals are left blank until entered (they were pre-filled with normal values).
      qsofaScore: 0,
    },
    laboratoryFeatures: {},
    sirsScore: 0,
    sepsisSeverity: 'none',
  } as SepsisAssessment,
  renalStatus: {
    // Creatinine, eGFR and CKD stage are left unrecorded until entered.
    onDialysis: false,
  } as RenalStatus,
  comorbidities: {
    diabetesType: 'type2',
    onInsulin: false,
    oralHypoglycemics: [],
    hypertension: false,
    coronaryArteryDisease: false,
    heartFailure: false,
    previousMI: false,
    previousStroke: false,
    peripheralVascularDisease: false,
    chronicKidneyDisease: false,
    retinopathy: false,
    neuropathy: false,
    previousAmputation: false,
    smoking: false,
  } as DiabeticFootComorbidities,
  // Albumin is left unrecorded until entered: a default of 4.0 made a missing
  // albumin score as normal.
  albumin: undefined,
  // Prealbumin likewise: a default of 20 looked measured.
  prealbumin: undefined,
  // BMI is left unrecorded until entered (it defaulted to 25).
  mustScore: 0,
  limbSalvageScore: {
    woundScore: 0,
    ischemiaScore: 0,
    infectionScore: 0,
    renalScore: 0,
    comorbidityScore: 0,
    ageScore: 0,
    nutritionalScore: 0,
    ankleJointScore: 0,
    totalScore: 0,
    maxScore: 110,
    percentage: 0,
    riskCategory: 'low',
    salvageProbability: 'excellent',
  } as LimbSalvageScore,
  recommendedManagement: 'conservative',
  recommendedAmputationLevel: 'none' as AmputationLevel,
  recommendations: [] as LimbSalvageRecommendation[],
  treatmentPlan: '',
  treatmentConsent: undefined,
  status: 'draft',
});

const steps = [
  { id: 1, name: 'Patient', icon: User },
  { id: 2, name: 'Wound', icon: Activity },
  { id: 3, name: 'Vascular', icon: Heart },
  { id: 4, name: 'Infection', icon: Bug },
  { id: 5, name: 'Comorbidities', icon: Pill },
  { id: 6, name: 'Results', icon: FileText },
];

export default function LimbSalvageForm({ onClose, onSave, existingAssessment, initialPatientId }: LimbSalvageFormProps) {
  const { user } = useAuth();
  const [currentStep, setCurrentStep] = useState(1);
  const [formData, setFormData] = useState<Partial<LimbSalvageAssessment>>(
    existingAssessment || getInitialFormData()
  );
  const [isSaving, setIsSaving] = useState(false);
  // One id for the whole session, so saving for the requests and then
  // completing updates the same assessment instead of adding a second.
  const [assessmentId] = useState(() => existingAssessment?.id || uuidv4());
  const [createdAt] = useState(() => existingAssessment?.createdAt || new Date());
  // "Not available" / "Request" marks; saved inside comorbidities (a JSON column).
  const [fieldStatus, setFieldStatus] = useState<StatusMap>(() => existingAssessment?.comorbidities?.fieldStatus ?? {});
  // A completed or reviewed assessment only reprints its requests (owner, 25 Dec 2026: signed = reprint only).
  const finalised = existingAssessment?.status === 'completed' || existingAssessment?.status === 'reviewed';

  // Update form data
  const updateFormData = (data: Partial<LimbSalvageAssessment>) => {
    setFormData(prev => ({ ...prev, ...data }));
  };

  // Opened for one patient: select them, with age and sex, unless a patient
  // is already chosen.
  useEffect(() => {
    if (existingAssessment || !initialPatientId) return;
    void db.patients.get(initialPatientId).then(p => {
      if (!p) return;
      const age = ageInYears(p.dateOfBirth);
      setFormData(prev => prev.patientId ? prev : {
        ...prev,
        patientId: p.id,
        ...(age != null ? { patientAge: age } : {}),
        patientGender: p.gender,
      });
    });
  }, [existingAssessment, initialPatientId]);

  // Calculate scores when moving to results step
  useEffect(() => {
    if (currentStep === 6) {
      // Calculate limb salvage score
      const score = calculateLimbSalvageScore(formData);
      const management = determineManagement(formData);
      const amputationLevel = recommendAmputationLevel(formData);
      const recommendations = generateRecommendations(formData);

      // Seed treatment consent with auto-generated care plan options
      // (clinician can re-generate after editing the plan)
      let treatmentConsent = formData.treatmentConsent;
      if (!treatmentConsent || !treatmentConsent.optionsPresented || treatmentConsent.optionsPresented.length === 0) {
        const options = generateConsentOptions({
          ...formData,
          limbSalvageScore: score,
          recommendedManagement: management,
          recommendedAmputationLevel: amputationLevel,
        });
        treatmentConsent = {
          optionsPresented: options,
          patientUnderstands: false,
          questionsAnswered: false,
          alternativesDiscussed: false,
          risksExplained: false,
          interpreterUsed: false,
          refusedTreatment: false,
          consentObtained: false,
        };
      }

      updateFormData({
        limbSalvageScore: score,
        recommendedManagement: management,
        recommendedAmputationLevel: amputationLevel,
        recommendations,
        treatmentConsent,
      });
    }
  }, [currentStep]);

  // Validate step before moving forward
  const validateStep = (): boolean => {
    switch (currentStep) {
      case 1:
        if (!formData.patientId) {
          toast.error('Please select a patient');
          return false;
        }
        break;
      case 2:
        if (!formData.woundLocation) {
          toast.error('Please enter wound location');
          return false;
        }
        break;
    }
    return true;
  };

  // Navigation
  const goNext = () => {
    if (validateStep() && currentStep < 6) {
      setCurrentStep(prev => prev + 1);
    }
  };

  const goPrev = () => {
    if (currentStep > 1) {
      setCurrentStep(prev => prev - 1);
    }
  };

  /** The assessment as it stands, with the given status. */
  const buildAssessment = (status: LimbSalvageAssessment['status']): LimbSalvageAssessment => ({
        id: assessmentId,
        patientId: formData.patientId!,
        encounterId: formData.encounterId,
        admissionId: formData.admissionId,
        hospitalId: user?.hospitalId,
        assessmentDate: new Date(),
        assessedBy: user?.id || '',
        assessedByName: user ? `${user.firstName} ${user.lastName}` : '',
        patientAge: formData.patientAge!,
        patientGender: formData.patientGender!,
        affectedSide: formData.affectedSide!,
        wagnerGrade: formData.wagnerGrade!,
        texasClassification: formData.texasClassification!,
        wifiClassification: formData.wifiClassification!,
        sinbadScore: formData.sinbadScore!,
        woundLocation: formData.woundLocation!,
        woundSize: formData.woundSize!,
        woundDuration: formData.woundDuration!,
        previousDebridement: formData.previousDebridement!,
        debridementCount: formData.debridementCount,
        dopplerFindings: formData.dopplerFindings!,
        angiogramPerformed: formData.angiogramPerformed!,
        angiogramFindings: formData.angiogramFindings,
        previousRevascularization: formData.previousRevascularization!,
        revascularizationDetails: formData.revascularizationDetails,
        monofilamentTest: formData.monofilamentTest!,
        vibrationSense: formData.vibrationSense!,
        ankleReflexes: formData.ankleReflexes!,
        neuropathySymptoms: formData.neuropathySymptoms!,
        ankleJointIntegrity: formData.ankleJointIntegrity,
        osteomyelitis: formData.osteomyelitis!,
        sepsis: formData.sepsis!,
        renalStatus: formData.renalStatus!,
        comorbidities: { ...formData.comorbidities!, fieldStatus },
        albumin: formData.albumin,
        prealbumin: formData.prealbumin,
        bmi: formData.bmi,
        mustScore: formData.mustScore,
        limbSalvageScore: formData.limbSalvageScore!,
        recommendedManagement: formData.recommendedManagement!,
        recommendedAmputationLevel: formData.recommendedAmputationLevel,
        recommendations: formData.recommendations!,
        treatmentPlan: formData.treatmentPlan,
        treatmentConsent: formData.treatmentConsent,
        followUpDate: formData.followUpDate,
        gateOverrideReason: formData.gateOverrideReason,
        status,
        createdAt,
        updatedAt: new Date(),
  });

  /** Write the assessment (new or existing, same id) and sync it. */
  const persist = async (assessment: LimbSalvageAssessment) => {
    await db.limbSalvageAssessments.put(assessment);
    const saved = await db.limbSalvageAssessments.get(assessment.id);
    if (saved) syncRecord('limbSalvageAssessments', saved as unknown as Record<string, unknown>);
  };

  /** For the "Tests requested" panel: save (as a draft unless already finalised) without closing. */
  const ensureSavedForRequests = async () => {
    if (!formData.patientId) { toast.error('Please select a patient'); return null; }
    try {
      await persist(buildAssessment(existingAssessment?.status ?? 'draft'));
      return { encounterId: formData.encounterId, sourceKey: `limb:${assessmentId}` };
    } catch (error) {
      console.error('Error saving assessment for requests:', error);
      toast.error('Could not save the assessment, so no requests were made');
      return null;
    }
  };

  // Save assessment
  const handleSave = async (status: 'draft' | 'completed') => {
    if (!formData.patientId) {
      toast.error('Please select a patient');
      return;
    }

    setIsSaving(true);
    try {
      await persist(buildAssessment(status));
      toast.success(existingAssessment ? 'Assessment updated successfully' : 'Assessment saved successfully');

      onSave();
      onClose();
    } catch (error) {
      console.error('Error saving assessment:', error);
      toast.error('Failed to save assessment');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Sheet onClose={onClose} label="Limb Salvage Assessment" size="5xl" scroll="content" closeOnBackdrop={false}>
      {close => (
      <div className="flex flex-col min-h-0 flex-1">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b">
          <h2 className="text-xl font-bold text-gray-900">
            {existingAssessment ? 'Edit' : 'New'} Limb Salvage Assessment
          </h2>
          <button
            onClick={close}
            className="p-2 hover:bg-gray-100 rounded-full"
            title="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 py-4 border-b bg-gray-50">
          <div className="flex items-center justify-between max-w-3xl mx-auto">
            {steps.map((step, idx) => (
              <div key={step.id} className="flex items-center">
                <button
                  onClick={() => step.id < currentStep && setCurrentStep(step.id)}
                  className={`flex flex-col items-center ${
                    step.id <= currentStep ? 'cursor-pointer' : 'cursor-not-allowed'
                  }`}
                  disabled={step.id > currentStep}
                >
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    step.id === currentStep 
                      ? 'bg-blue-600 text-white' 
                      : step.id < currentStep 
                        ? 'bg-green-500 text-white'
                        : 'bg-gray-200 text-gray-500'
                  }`}>
                    {step.id < currentStep ? (
                      <Check className="h-5 w-5" />
                    ) : (
                      <step.icon className="h-5 w-5" />
                    )}
                  </div>
                  <span className={`text-xs mt-1 ${
                    step.id === currentStep ? 'text-blue-600 font-medium' : 'text-gray-500'
                  }`}>
                    {step.name}
                  </span>
                </button>
                {idx < steps.length - 1 && (
                  <div className={`w-12 h-0.5 mx-2 ${
                    step.id < currentStep ? 'bg-green-500' : 'bg-gray-200'
                  }`} />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {currentStep === 1 && (
            <PatientSelectionStep
              selectedPatientId={formData.patientId || ''}
              patientAge={formData.patientAge || 0}
              patientGender={formData.patientGender || 'male'}
              affectedSide={formData.affectedSide || 'left'}
              onUpdate={updateFormData}
            />
          )}
          {currentStep === 2 && (
            <WoundClassificationStep
              wagnerGrade={formData.wagnerGrade || 0}
              texasClassification={formData.texasClassification || { grade: 0, stage: 'A' }}
              wifiClassification={formData.wifiClassification || { wound: 0, ischemia: 0, footInfection: 0 }}
              sinbadScore={formData.sinbadScore || { site: 0, ischemia: 0, neuropathy: 0, bacterialInfection: 0, area: 0, depth: 0, total: 0 }}
              woundLocation={formData.woundLocation || ''}
              woundSize={formData.woundSize || { length: 0, width: 0, depth: 0, area: 0 }}
              woundShape={formData.woundShape || 'ellipse'}
              woundDuration={formData.woundDuration || 0}
              wounds={formData.wounds || []}
              previousDebridement={formData.previousDebridement || false}
              debridementCount={formData.debridementCount || 0}
              onUpdate={updateFormData}
            />
          )}
          {currentStep === 3 && (
            <VascularAssessmentStep
              dopplerFindings={formData.dopplerFindings!}
              angiogramPerformed={formData.angiogramPerformed || false}
              angiogramFindings={formData.angiogramFindings || ''}
              previousRevascularization={formData.previousRevascularization || false}
              revascularizationDetails={formData.revascularizationDetails || ''}
              onUpdate={updateFormData}
              fieldStatus={fieldStatus}
              onFieldStatus={setFieldStatus}
            />
          )}
          {currentStep === 4 && (
            <InfectionOsteoStep
              osteomyelitis={formData.osteomyelitis!}
              sepsis={formData.sepsis!}
              monofilamentTest={formData.monofilamentTest || false}
              vibrationSense={formData.vibrationSense || false}
              ankleReflexes={formData.ankleReflexes || 'present'}
              neuropathySymptoms={formData.neuropathySymptoms || []}
              ankleJointIntegrity={formData.ankleJointIntegrity!}
              onUpdate={updateFormData}
              fieldStatus={fieldStatus}
              onFieldStatus={setFieldStatus}
            />
          )}
          {currentStep === 5 && (
            <ComorbiditiesStep
              renalStatus={formData.renalStatus!}
              comorbidities={formData.comorbidities!}
              albumin={formData.albumin}
              prealbumin={formData.prealbumin}
              bmi={formData.bmi}
              mustScore={formData.mustScore || 0}
              patientAge={formData.patientAge || 0}
              patientGender={(formData.patientGender as 'male' | 'female') || 'male'}
              onUpdate={updateFormData}
              fieldStatus={fieldStatus}
              onFieldStatus={setFieldStatus}
            />
          )}
          {currentStep === 6 && (
            <ScoreSummaryStep
              limbSalvageScore={formData.limbSalvageScore!}
              recommendations={formData.recommendations || []}
              recommendedManagement={formData.recommendedManagement || 'conservative'}
              recommendedAmputationLevel={formData.recommendedAmputationLevel || 'none'}
              treatmentPlan={formData.treatmentPlan || ''}
              followUpDate={formData.followUpDate || null}
              osteomyelitis={formData.osteomyelitis}
              treatmentConsent={formData.treatmentConsent}
              patientId={formData.patientId || ''}
              gateOverrideReason={formData.gateOverrideReason}
              onUpdate={updateFormData}
            />
          )}
          {currentStep === 6 && formData.patientId && (
            <div className="mt-6">
              <RequestedTestsPanel
                patientId={formData.patientId}
                answers={fieldStatus}
                sourceKey={`limb:${assessmentId}`}
                ensureSaved={ensureSavedForRequests}
                context="Requested during: Limb salvage (diabetic foot) assessment"
                diagnosis={formData.woundLocation ? `Diabetic foot: ${formData.woundLocation}` : 'Diabetic foot'}
                hospitalId={user?.hospitalId}
                signed={finalised}
                sourceModule="limb_salvage"
                sourceLabel="assessment"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t bg-gray-50">
          <button
            onClick={goPrev}
            disabled={currentStep === 1}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg ${
              currentStep === 1
                ? 'text-gray-400 cursor-not-allowed'
                : 'text-gray-700 hover:bg-gray-200'
            }`}
          >
            <ChevronLeft className="h-5 w-5" />
            Previous
          </button>

          <div className="flex gap-3">
            {currentStep === 6 && (
              <>
                <button
                  onClick={() => handleSave('draft')}
                  disabled={isSaving}
                  className="flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-100"
                >
                  <Save className="h-5 w-5" />
                  Save Draft
                </button>
                <button
                  onClick={() => handleSave('completed')}
                  disabled={isSaving}
                  className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                >
                  <Check className="h-5 w-5" />
                  Complete Assessment
                </button>
              </>
            )}
            {currentStep < 6 && (
              <button
                onClick={goNext}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Next
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      </div>
      )}
    </Sheet>
  );
}
