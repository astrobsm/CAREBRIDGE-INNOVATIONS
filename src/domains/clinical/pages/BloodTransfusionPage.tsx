/**
 * Blood Transfusion Page
 * AstroHEALTH Innovations in Healthcare
 * 
 * Comprehensive blood transfusion management interface
 */

import { useEffect, useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  X,
  Droplets,
  AlertTriangle,
  CheckCircle2,
  Activity,
  Thermometer,
  Heart,
  FileText,
  AlertCircle,
  Play,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Download,
  Upload,
  ClipboardList,
  Eye,
  BarChart3,
  PlusCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import {
  completeBaselineVitals,
  missingBaselineVitals,
  missingVitalsMessage,
  readVitalInput,
  type BaselineVitalsDraft,
} from '../transfusionBaselineVitals';
import {
  BLOOD_GROUPS,
  SCREENING_TESTS,
  orderFactsProblems,
  readPositiveNumber,
  estimatedDurationText,
  recordedBloodGroup,
  splitBloodGroup,
  unreportedScreening,
  wardBedFromAdmission,
  type BloodGroup,
  type OrderFactsDraft,
} from '../transfusionOrderFacts';
import {
  addMonitoringVitals,
  completeTransfusionChanges,
  isSameDay,
  reactionChanges,
  recordProducts,
  requestToRecord,
  startTransfusionChanges,
  REACTION_SEVERITIES,
  reactionProblems,
  startProblems,
} from '../transfusionRecord';
import type { BloodTransfusion, ScreeningTestResult, TransfusionReactionType } from '../../../types';
import { useAuth } from '../../../contexts/AuthContext';
import { PatientSelector } from '../../../components/patient';
import {
  bloodTransfusionService,
  bloodProductInfo,
  reactionProtocols,
  type BloodType,
  type BloodProduct,
  type TransfusionUrgency,
  type ReactionType,
} from '../../../services/bloodTransfusionService';
import {
  downloadTransfusionOrderPDF,
  downloadMonitoringChartPDF,
  type TransfusionOrderData,
  type TransfusionMonitoringChartData,
} from '../../../utils/transfusionPdfGenerator';
import TransfusionMonitoringChartView from '../components/TransfusionMonitoringChartView';
import TransfusionChartScanSheet, { TRANSFUSION_SCAN_PATH } from '../components/TransfusionChartScanSheet';
import { useFormScanJobs } from '../../scan-queue/hooks';
import { SCAN_DRAFT_PARAM } from '../../results/slipTrayDraft';
import { ScanBanner } from '../../scan-queue/components/ScanParts';
import type { TransfusionOrder, TransfusionMonitoringChart, TransfusionMonitoringEntry, Patient } from '../../../types';
import { Sheet } from '../../../components/motion';
import { patientFullName } from '../../../utils/patientName';
import { MapFieldChips, type StatusMap } from '../../investigations/components/MapFieldChips';
import { UnitValueInput } from '../../../components/common/UnitSelect';
import RequestedTestsPanel, { requestAndPrint } from '../../investigations/components/RequestedTestsPanel';
import type { RequestLine } from '../../investigations/reviewRequests';

type TabType = 'requests' | 'active' | 'orders' | 'charts' | 'inventory' | 'reactions' | 'mtp';

const bloodTypeColors: Record<BloodType, string> = {
  'O-': 'bg-gray-100 text-gray-800',
  'O+': 'bg-gray-200 text-gray-900',
  'A-': 'bg-blue-100 text-blue-800',
  'A+': 'bg-blue-200 text-blue-900',
  'B-': 'bg-green-100 text-green-800',
  'B+': 'bg-green-200 text-green-900',
  'AB-': 'bg-purple-100 text-purple-800',
  'AB+': 'bg-purple-200 text-purple-900',
};

// The reaction choices offered, with the protocol each one's name is taken from.
const REACTION_CHOICES: { type: TransfusionReactionType; protocol: ReactionType }[] = [
  { type: 'febrile', protocol: 'febrile_non_hemolytic' },
  { type: 'allergic', protocol: 'allergic_urticarial' },
  { type: 'hemolytic_acute', protocol: 'acute_hemolytic' },
  { type: 'taco', protocol: 'transfusion_associated_circulatory_overload' },
  { type: 'trali', protocol: 'transfusion_related_acute_lung_injury' },
  { type: 'anaphylactic', protocol: 'anaphylactic' },
];

const urgencyColors: Record<TransfusionUrgency, string> = {
  routine: 'bg-gray-100 text-gray-700',
  urgent: 'bg-yellow-100 text-yellow-700',
  emergency: 'bg-orange-100 text-orange-700',
  massive_transfusion: 'bg-red-100 text-red-700',
};

export default function BloodTransfusionPage() {
  const { user } = useAuth();
  // A scanned chart to review (?scanJob=: the toast's Open, the tray, the banner) opens the Charts tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const scanJobParam = searchParams.get('scanJob');
  // Chart pages taken but not yet sent, and the app reloaded (?scanDraft=): the sheet reopens with them.
  const scanDraftParam = searchParams.get(SCAN_DRAFT_PARAM);
  const [activeTab, setActiveTab] = useState<TabType>(() => (searchParams.get('tab') === 'charts' || scanJobParam || scanDraftParam ? 'charts' : 'requests'));
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [showStartModal, setShowStartModal] = useState(false);
  const [showReactionModal, setShowReactionModal] = useState(false);
  const [showChartUploadModal, setShowChartUploadModal] = useState(!!scanJobParam || !!scanDraftParam);
  const chartScanJobs = useFormScanJobs('transfusion_chart', { path: TRANSFUSION_SCAN_PATH });
  useEffect(() => {
    if (!scanJobParam) return;
    setActiveTab('charts');
    setShowChartUploadModal(true);
  }, [scanJobParam]);
  const reviewChartScan = (jobId: string | null) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'charts');
    if (jobId) next.set('scanJob', jobId); else next.delete('scanJob');
    setSearchParams(next, { replace: true });
    setShowChartUploadModal(true);
  };
  const [showVitalsModal, setShowVitalsModal] = useState(false);
  const [selectedTransfusionForVitals, setSelectedTransfusionForVitals] = useState<BloodTransfusion | null>(null);
  const [selectedOrderForView, setSelectedOrderForView] = useState<TransfusionOrder | null>(null);
  const [selectedChartForView, setSelectedChartForView] = useState<TransfusionMonitoringChart | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<BloodTransfusion | null>(null);
  const [reactionTransfusionId, setReactionTransfusionId] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<string[]>(['checklist']);

  // Requests and transfusions are saved records (bloodTransfusions, synced to
  // the cloud): they survive a reload and arrive from other devices.
  const transfusionRows = useLiveQuery(() => db.bloodTransfusions.orderBy('createdAt').reverse().toArray(), []);
  const requests: BloodTransfusion[] = transfusionRows ?? [];
  const activeTransfusions: BloodTransfusion[] = transfusionRows ?? [];
  const [selectedPatientId, setSelectedPatientId] = useState('');
  
  
  // Digital monitoring chart states
  const [showCreateDigitalChartModal, setShowCreateDigitalChartModal] = useState(false);
  const [showDigitalChartView, setShowDigitalChartView] = useState(false);
  const [selectedDigitalChart, setSelectedDigitalChart] = useState<TransfusionMonitoringChart | null>(null);
  const [digitalChartPatientId, setDigitalChartPatientId] = useState('');
  const [digitalChartProductType, setDigitalChartProductType] = useState('');
  const [digitalChartUnitNumber, setDigitalChartUnitNumber] = useState('');
  const [digitalChartWardBed, setDigitalChartWardBed] = useState('');

  // Form states. The blood type shown on the request starts unset: it is the
  // patient's recorded group when there is one, never a default.
  const [patientBloodType, setPatientBloodType] = useState<BloodType | ''>('');
  const [urgency, setUrgency] = useState<TransfusionUrgency>('routine');
  const [indication, setIndication] = useState('');
  const [hemoglobin, setHemoglobin] = useState<number | ''>('');
  const [platelets, setPlatelets] = useState<number | ''>('');
  const [inr, setInr] = useState<number | ''>('');
  /**
   * "Not available" / "Request" on Hb, platelets and INR (owner, 26 Dec 2026).
   * The request form saves once, so the tests are requested when it is
   * submitted; the marks themselves are not stored (a blank value is saved as
   * not recorded, as before).
   */
  const [labMarks, setLabMarks] = useState<StatusMap>({});
  const [labRequestLines, setLabRequestLines] = useState<RequestLine[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<{ type: BloodProduct; units: number }[]>([]);

  // Vital signs for starting transfusion: measured, never pre-filled.
  const [preVitals, setPreVitals] = useState<BaselineVitalsDraft>({});

  // Data queries
  const patients = useLiveQuery(() => db.patients.filter(p => p.isActive === true).toArray(), []);
  const hospitals = useLiveQuery(() => db.hospitals.toArray(), []);
  const transfusionOrders = useLiveQuery(() => db.transfusionOrders.orderBy('createdAt').reverse().toArray(), []);
  const transfusionCharts = useLiveQuery(() => db.transfusionMonitoringCharts.orderBy('createdAt').reverse().toArray(), []);
  // Requests still waiting for an order (an order keeps the request's id in requestId).
  const awaitingOrder = requests.filter(r => r.status === 'requested' && !transfusionOrders?.some(o => o.requestId === r.id));
  
  // Get default hospital
  const defaultHospital = useMemo(() => {
    if (!hospitals || hospitals.length === 0) return null;
    return hospitals[0];
  }, [hospitals]);
  
  // Selected patient details
  const selectedPatient = useMemo(() => {
    if (!selectedPatientId || !patients) return null;
    return patients.find(p => p.id === selectedPatientId) || null;
  }, [selectedPatientId, patients]);
  
  // Auto-populate blood type when patient is selected
  const handlePatientSelect = (patientId: string) => {
    setSelectedPatientId(patientId);
    const patient = patients?.find(p => p.id === patientId);
    // The recorded group, or unset when none is recorded (never carried over from another patient).
    setPatientBloodType(recordedBloodGroup(patient?.bloodGroup));
  };

  // Completing an order: facts come from the record or the clinician, never assumed.
  const [orderRequest, setOrderRequest] = useState<BloodTransfusion | null>(null);
  const [orderFacts, setOrderFacts] = useState<OrderFactsDraft>({
    bloodGroup: '', screening: unreportedScreening(), wardBed: '', consentObtained: false, rate: '', volumePerUnit: '',
  });
  const [orderConsentWitness, setOrderConsentWitness] = useState('');

  // Verification staff
  const [verifyingNurse1, setVerifyingNurse1] = useState('');
  const [verifyingNurse2, setVerifyingNurse2] = useState('');
  const [startUnitNumber, setStartUnitNumber] = useState('');
  // Reaction report: type and severity are required; management is optional.
  const [reactionType, setReactionType] = useState<TransfusionReactionType | null>(null);
  const [reactionSeverity, setReactionSeverity] = useState<NonNullable<BloodTransfusion['reactionSeverity']> | null>(null);
  const [reactionManagement, setReactionManagement] = useState('');

  // Get compatible blood types
  const compatibleTypes = useMemo(() => {
    return patientBloodType ? bloodTransfusionService.getCompatibleTypes(patientBloodType, 'rbc') : [];
  }, [patientBloodType]);

  // Assess transfusion need
  const transfusionAssessment = useMemo(() => {
    if (!hemoglobin) return null;
    return bloodTransfusionService.assessTransfusionNeed(
      hemoglobin as number,
      platelets as number | undefined,
      inr as number | undefined,
      'stable'
    );
  }, [hemoglobin, platelets, inr]);

  const toggleSection = (section: string) => {
    setExpandedSections(prev =>
      prev.includes(section) ? prev.filter(s => s !== section) : [...prev, section]
    );
  };

  // Handle request creation
  // Save a transfusion record on this device, then send it to the cloud.
  const saveTransfusionChanges = async (id: string, changes: Partial<BloodTransfusion>) => {
    await db.bloodTransfusions.update(id, changes);
    const saved = await db.bloodTransfusions.get(id);
    if (saved) syncRecord('bloodTransfusions', saved as unknown as Record<string, unknown>);
    return saved;
  };

  const handleCreateRequest = async () => {
    if (!selectedPatientId || !indication || selectedProducts.length === 0) {
      toast.error('Please fill in all required fields');
      return;
    }

    // Consent is not asked here, so none is recorded: the order sheet asks.
    const row = requestToRecord({
      id: uuidv4(),
      patientId: selectedPatientId,
      hospitalId: defaultHospital?.id,
      requestedBy: user?.id || '',
      urgency,
      indication,
      hemoglobinLevel: hemoglobin === '' ? undefined : hemoglobin,
      plateletCount: platelets === '' ? undefined : platelets,
      inr: inr === '' ? undefined : inr,
      products: selectedProducts.map(p => ({ productType: p.type, units: p.units })),
      crossmatchType: bloodTransfusionService.determineCrossmatchType(urgency),
      patientRecordedBloodGroup: selectedPatient?.bloodGroup,
    }, new Date());

    try {
      await db.bloodTransfusions.add(row);
      syncRecord('bloodTransfusions', row as unknown as Record<string, unknown>);
    } catch (error) {
      console.error('Error saving transfusion request:', error);
      toast.error('Failed to save the transfusion request');
      return;
    }
    toast.success('Transfusion request submitted');
    // Tests marked "Request" beside Hb / platelets / INR: one request, PDF downloads.
    if (user && labRequestLines.length) {
      try {
        await requestAndPrint({
          patientId: selectedPatientId, hospitalId: defaultHospital?.id, sourceKey: `transfusion:${row.id}`,
          diagnosis: indication ? `Transfusion: ${indication}`.slice(0, 120) : 'Transfusion request',
          context: 'Requested during: Blood transfusion request', lines: labRequestLines,
        }, user, { patient: selectedPatient ?? undefined, hospitalName: defaultHospital?.name });
      } catch (e) {
        console.error('Transfusion lab requests failed:', e);
        toast.error('The transfusion request is saved, but the tests could not be requested. Request them from the Investigations page.');
      }
    }
    setShowRequestModal(false);
    resetRequestForm();
  };

  const resetRequestForm = () => {
    setSelectedPatientId('');
    setPatientBloodType('');
    setIndication('');
    setHemoglobin('');
    setPlatelets('');
    setInr('');
    setLabMarks({});
    setLabRequestLines([]);
    setSelectedProducts([]);
    setUrgency('routine');
  };

  // Generate and download transfusion order PDF
  const handleGenerateOrderPDF = async (order: TransfusionOrder) => {
    const patient = patients?.find(p => p.id === order.patientId);
    if (!patient) {
      toast.error('Patient not found');
      return;
    }
    
    const orderData: TransfusionOrderData = {
      orderId: order.orderId,
      orderDate: new Date(order.orderDate),
      orderedBy: order.orderedBy,
      ordererDesignation: order.ordererDesignation,
      patientName: patientFullName(patient),
      hospitalNumber: patient.hospitalNumber,
      dateOfBirth: patient.dateOfBirth ? new Date(patient.dateOfBirth) : undefined,
      age: patient.dateOfBirth ? Math.floor((new Date().getTime() - new Date(patient.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000)) : undefined,
      gender: patient.gender || 'Unknown',
      wardBed: order.wardBed,
      diagnosis: order.diagnosis,
      patientBloodGroup: order.patientBloodGroup,
      patientRhFactor: order.patientRhFactor,
      patientGenotype: order.patientGenotype,
      antibodyScreenResult: order.antibodyScreenResult,
      crossmatchResult: order.crossmatchResult,
      crossmatchDate: order.crossmatchDate ? new Date(order.crossmatchDate) : undefined,
      indication: order.indication,
      hemoglobinLevel: order.hemoglobinLevel,
      plateletCount: order.plateletCount,
      inr: order.inr,
      urgency: order.urgency,
      productType: order.productType,
      productCode: order.productCode,
      numberOfUnits: order.numberOfUnits,
      volumePerUnit: order.volumePerUnit,
      bloodGroupOfProduct: order.bloodGroupOfProduct,
      donorId: order.donorId,
      collectionDate: order.collectionDate ? new Date(order.collectionDate) : undefined,
      expiryDate: order.expiryDate ? new Date(order.expiryDate) : undefined,
      bloodBankName: order.bloodBankName,
      bloodBankAddress: order.bloodBankAddress,
      bloodBankPhone: order.bloodBankPhone,
      screeningTests: order.screeningTests,
      rateOfTransfusion: order.rateOfTransfusion,
      estimatedDuration: order.estimatedDuration,
      preTransfusionVitals: order.preTransfusionVitals,
      consentObtained: order.consentObtained,
      consentDate: order.consentDate ? new Date(order.consentDate) : undefined,
      consentWitness: order.consentWitness,
      verifyingNurse1: order.verifyingNurse1,
      verifyingNurse2: order.verifyingNurse2,
      hospitalName: defaultHospital?.name || 'AstroHEALTH Hospital',
      hospitalAddress: defaultHospital?.address,
      hospitalPhone: defaultHospital?.phone,
      hospitalEmail: defaultHospital?.email,
    };
    
    try {
      await downloadTransfusionOrderPDF(orderData);
      toast.success('Transfusion order PDF downloaded');
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast.error('Failed to generate PDF');
    }
  };
  
  // Generate monitoring chart template PDF
  const handleGenerateChartTemplate = async () => {
    const chartData: TransfusionMonitoringChartData = {
      chartId: `CHART-${Date.now()}`,
      patientName: '',
      hospitalNumber: '',
      wardBed: '',
      date: new Date(),
      productType: '',
      unitNumber: '',
      entries: [],
      hospitalName: defaultHospital?.name || 'AstroHEALTH Hospital',
      hospitalAddress: defaultHospital?.address,
      hospitalPhone: defaultHospital?.phone,
      hospitalEmail: defaultHospital?.email,
    };
    
    try {
      await downloadMonitoringChartPDF(chartData, true);
      toast.success('Monitoring chart template downloaded');
    } catch (error) {
      console.error('Error generating chart template:', error);
      toast.error('Failed to generate chart template');
    }
  };
  
  // Create a new digital monitoring chart
  const handleCreateDigitalChart = async () => {
    const patient = patients?.find(p => p.id === digitalChartPatientId);
    if (!patient) {
      toast.error('Please select a patient');
      return;
    }
    
    if (!digitalChartProductType) {
      toast.error('Please enter the blood product type');
      return;
    }
    
    const newChart: TransfusionMonitoringChart = {
      id: uuidv4(),
      chartId: `CHART-${Date.now()}`,
      patientId: patient.id,
      hospitalId: defaultHospital?.id,
      patientName: patientFullName(patient),
      hospitalNumber: patient.hospitalNumber,
      wardBed: digitalChartWardBed || '',
      chartDate: new Date(),
      productType: digitalChartProductType,
      unitNumber: digitalChartUnitNumber,
      startTime: format(new Date(), 'HH:mm'),
      entries: [],
      status: 'in_progress',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    try {
      await db.transfusionMonitoringCharts.add(newChart);
      syncRecord('transfusionMonitoringCharts', newChart as unknown as Record<string, unknown>);
      toast.success('Digital monitoring chart created');
      setShowCreateDigitalChartModal(false);
      setDigitalChartPatientId('');
      setDigitalChartProductType('');
      setDigitalChartUnitNumber('');
      setDigitalChartWardBed('');
      
      // Open the chart for monitoring
      setSelectedDigitalChart(newChart);
      setShowDigitalChartView(true);
    } catch (error) {
      console.error('Error creating digital chart:', error);
      toast.error('Failed to create monitoring chart');
    }
  };
  
  // Add monitoring entry to digital chart
  const handleAddMonitoringEntry = async (entry: TransfusionMonitoringEntry) => {
    if (!selectedDigitalChart) return;
    
    const updatedEntries = [...(selectedDigitalChart.entries || []), entry];
    const totalVolume = updatedEntries.reduce((sum, e) => sum + (e.volumeInfused || 0), 0);
    
    try {
      await db.transfusionMonitoringCharts.update(selectedDigitalChart.id, {
        entries: updatedEntries,
        totalVolumeTransfused: totalVolume,
        updatedAt: new Date(),
      });
      
      // Refresh the chart
      const updatedChart = await db.transfusionMonitoringCharts.get(selectedDigitalChart.id);
      if (updatedChart) {
        setSelectedDigitalChart(updatedChart);
      }
      
      toast.success('Monitoring record added');
    } catch (error) {
      console.error('Error adding monitoring entry:', error);
      toast.error('Failed to add monitoring record');
    }
  };
  
  // Complete the monitoring chart
  const handleCompleteDigitalChart = async (
    outcome: 'completed_uneventful' | 'completed_with_reaction' | 'stopped_due_to_reaction',
    complications?: string
  ) => {
    if (!selectedDigitalChart) return;
    
    try {
      await db.transfusionMonitoringCharts.update(selectedDigitalChart.id, {
        status: 'completed',
        outcome,
        complications,
        endTime: format(new Date(), 'HH:mm'),
        updatedAt: new Date(),
      });
      
      const updatedChart = await db.transfusionMonitoringCharts.get(selectedDigitalChart.id);
      if (updatedChart) {
        setSelectedDigitalChart(updatedChart);
      }
      
      toast.success('Transfusion monitoring completed');
    } catch (error) {
      console.error('Error completing chart:', error);
      toast.error('Failed to complete monitoring chart');
    }
  };
  
  // Open "Complete the order", pre-filled only with what the record holds.
  const openOrderSheet = async (request: BloodTransfusion) => {
    const patient = patients?.find(p => p.id === request.patientId);
    if (!patient) {
      toast.error('Patient not found');
      return;
    }
    let wardBed = '';
    try {
      const admissions = await db.admissions.where('patientId').equals(request.patientId).toArray();
      wardBed = wardBedFromAdmission(admissions.find(a => a.status === 'active'));
    } catch {
      wardBed = '';
    }
    setOrderFacts({
      bloodGroup: recordedBloodGroup(patient.bloodGroup),
      screening: unreportedScreening(),
      wardBed,
      consentObtained: false,
      rate: '',
      volumePerUnit: '',
    });
    setOrderConsentWitness('');
    setOrderRequest(request);
  };

  // Create transfusion order from request
  const handleCreateOrderFromRequest = async (request: BloodTransfusion) => {
    const patient = patients?.find(p => p.id === request.patientId);
    if (!patient) {
      toast.error('Patient not found');
      return;
    }
    const problems = orderFactsProblems(orderFacts);
    if (problems.length > 0) {
      toast.error(problems[0]);
      return;
    }
    const bloodGroup = splitBloodGroup(orderFacts.bloodGroup as BloodGroup);
    const orderBaseline = completeBaselineVitals(preVitals as BaselineVitalsDraft);
    const requestedProducts = recordProducts(request);
    const firstProduct = requestedProducts[0]?.productType;

    const newOrder: TransfusionOrder = {
      id: uuidv4(),
      orderId: `ORD-${Date.now().toString().slice(-8)}`,
      patientId: request.patientId,
      hospitalId: defaultHospital?.id || '',
      requestId: request.id,
      orderDate: new Date(),
      orderedBy: user?.email || 'Unknown',
      ordererDesignation: user?.role,
      urgency: request.urgency as TransfusionOrder['urgency'],
      patientBloodGroup: bloodGroup.group,
      patientRhFactor: bloodGroup.rh,
      patientGenotype: patient.genotype,
      indication: request.indication,
      hemoglobinLevel: request.hemoglobinLevel,
      plateletCount: request.plateletCount,
      inr: request.inr,
      productType: firstProduct ? (bloodProductInfo[firstProduct]?.name ?? firstProduct) : 'Packed Red Blood Cells',
      productCode: `PROD-${Date.now().toString().slice(-6)}`,
      numberOfUnits: requestedProducts.reduce((sum, p) => sum + (p.units ?? 0), 0),
      // Known only when the blood bank issues the unit: blank stays blank.
      volumePerUnit: readPositiveNumber(orderFacts.volumePerUnit),
      // The product's own group is known only when the blood bank issues a unit.
      bloodGroupOfProduct: undefined,
      screeningTests: { ...orderFacts.screening },
      // As prescribed on the order sheet (required there; no default).
      rateOfTransfusion: readPositiveNumber(orderFacts.rate) as number,
      // Worked out from the entered volume and rate; never a fixed guess.
      estimatedDuration: estimatedDurationText(
        requestedProducts.reduce((sum, p) => sum + (p.units ?? 0), 0),
        readPositiveNumber(orderFacts.volumePerUnit),
        readPositiveNumber(orderFacts.rate),
      ),
      // Only vitals that were actually measured go on the order.
      preTransfusionVitals: orderBaseline
        ? {
            temperature: orderBaseline.temperature,
            pulse: orderBaseline.pulse,
            bp: `${orderBaseline.bloodPressure.systolic}/${orderBaseline.bloodPressure.diastolic}`,
            respiratoryRate: orderBaseline.respiratoryRate,
            spo2: orderBaseline.oxygenSaturation,
          }
        : undefined,
      consentObtained: orderFacts.consentObtained,
      consentDate: orderFacts.consentObtained ? new Date() : undefined,
      consentWitness: orderFacts.consentObtained && orderConsentWitness.trim() ? orderConsentWitness.trim() : undefined,
      verifyingNurse1: verifyingNurse1,
      verifyingNurse2: verifyingNurse2,
      wardBed: orderFacts.wardBed.trim(),
      diagnosis: request.indication,
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    try {
      await db.transfusionOrders.add(newOrder);
      syncRecord('transfusionOrders', newOrder as unknown as Record<string, unknown>);
      // Consent recorded on the order sheet is recorded on the request too.
      if (newOrder.consentObtained) {
        await saveTransfusionChanges(request.id, {
          consentObtained: true,
          consentDate: newOrder.consentDate,
          ...(newOrder.consentWitness ? { consentWitness: newOrder.consentWitness } : {}),
          updatedAt: new Date(),
        });
      }
      toast.success('Transfusion order created');
      setOrderRequest(null);
      
      // Auto-generate PDF
      await handleGenerateOrderPDF(newOrder);
    } catch (error) {
      console.error('Error creating order:', error);
      toast.error('Failed to create order');
    }
  };

  // Handle starting transfusion
  const handleStartTransfusion = async () => {
    if (!selectedRequest || !verifyingNurse1.trim() || !verifyingNurse2.trim()) {
      toast.error('Two staff members must verify');
      return;
    }
    const baseline = completeBaselineVitals(preVitals as BaselineVitalsDraft);
    if (!baseline) {
      toast.error(missingVitalsMessage(missingBaselineVitals(preVitals as BaselineVitalsDraft)));
      return;
    }

    const unitIssue = startProblems(startUnitNumber);
    if (unitIssue.length) {
      toast.error(unitIssue[0]);
      return;
    }

    try {
      await saveTransfusionChanges(selectedRequest.id, startTransfusionChanges({
        baseline,
        administeredBy: verifyingNurse1,
        witnessedBy: verifyingNurse2,
        unitNumber: startUnitNumber,
      }, new Date()));
    } catch (error) {
      console.error('Error starting transfusion:', error);
      toast.error('Failed to save the transfusion start');
      return;
    }
    toast.success('Transfusion started');
    setShowStartModal(false);
    setSelectedRequest(null);
  };

  // Handle completing transfusion
  const handleCompleteTransfusion = async (recordId: string) => {
    try {
      await saveTransfusionChanges(recordId, completeTransfusionChanges(new Date()));
    } catch (error) {
      console.error('Error completing transfusion:', error);
      toast.error('Failed to save the completion');
      return;
    }
    toast.success('Transfusion completed');
  };

  // Handle reporting reaction: the transfusion is stopped, with the type,
  // severity and (if entered) the management recorded.
  const handleReportReaction = async (recordId: string) => {
    const problems = reactionProblems({ type: reactionType, severity: reactionSeverity });
    if (problems.length || !reactionType || !reactionSeverity) {
      toast.error(problems[0]);
      return;
    }
    try {
      await saveTransfusionChanges(recordId, reactionChanges({
        type: reactionType, severity: reactionSeverity, management: reactionManagement,
      }, new Date()));
    } catch (error) {
      console.error('Error reporting reaction:', error);
      toast.error('Failed to save the reaction');
      return;
    }
    toast.error('Transfusion stopped - Reaction reported');
    setShowReactionModal(false);
    setReactionTransfusionId(null);
  };

  // Add product to request
  const addProduct = (type: BloodProduct) => {
    const existing = selectedProducts.find(p => p.type === type);
    if (existing) {
      setSelectedProducts(prev =>
        prev.map(p => p.type === type ? { ...p, units: p.units + 1 } : p)
      );
    } else {
      setSelectedProducts(prev => [...prev, { type, units: 1 }]);
    }
  };

  // Remove product from request
  const removeProduct = (type: BloodProduct) => {
    setSelectedProducts(prev => prev.filter(p => p.type !== type));
  };

  // Render checklist
  const renderChecklist = () => {
    const checklist = bloodTransfusionService.getPreTransfusionChecklist();
    return (
      <div className="space-y-2">
        {checklist.map((item, idx) => (
          <label
            key={idx}
            className={`flex items-start gap-3 p-2 rounded-lg ${
              item.critical ? 'bg-red-50' : 'bg-gray-50'
            }`}
          >
            <input type="checkbox" className="mt-1" />
            <span className={`text-sm ${item.critical ? 'font-medium' : ''}`}>
              {item.item}
              {item.critical && <span className="text-red-600 ml-1">*</span>}
            </span>
          </label>
        ))}
      </div>
    );
  };

  // Render tab content
  const renderTabContent = () => {
    switch (activeTab) {
      case 'requests':
        return (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold">Transfusion Requests</h3>
              <button
                onClick={() => setShowRequestModal(true)}
                className="btn btn-primary flex items-center gap-2"
              >
                <Plus size={18} />
                New Request
              </button>
            </div>

            {requests.length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center text-gray-500 border">
                <Droplets className="mx-auto mb-4 text-gray-300" size={48} />
                <p>No transfusion requests</p>
              </div>
            ) : (
              <div className="space-y-3">
                {requests.map(request => (
                  <div key={request.id} className="bg-white rounded-xl p-4 border shadow-sm">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-2">
                          <Droplets className="text-red-600" size={18} />
                          <span className="font-medium">
                            {recordProducts(request).map(p =>
                              `${p.units ?? ''} ${bloodProductInfo[p.productType]?.name ?? p.productType}`.trim()
                            ).join(', ')}
                          </span>
                        </div>
                        <p className="text-sm text-gray-500 mt-1">
                          {patientFullName(patients?.find(p => p.id === request.patientId))} · {request.indication}
                        </p>
                        <div className="flex items-center gap-4 text-sm text-gray-500 mt-2">
                          {request.hemoglobinLevel !== undefined && <span>Hb: {request.hemoglobinLevel} g/dL</span>}
                          {request.plateletCount !== undefined && <span>Plt: {request.plateletCount}/µL</span>}
                          {request.inr !== undefined && <span>INR: {request.inr}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${urgencyColors[request.urgency]}`}>
                          {request.urgency.replace('_', ' ')}
                        </span>
                        <span className={`px-2 py-1 rounded-full text-xs ${
                          request.status === 'completed' ? 'bg-green-100 text-green-700' :
                          request.status === 'in_progress' ? 'bg-blue-100 text-blue-700' :
                          'bg-yellow-100 text-yellow-700'
                        }`}>
                          {request.status.replace('_', ' ')}
                        </span>
                      </div>
                    </div>
                    {request.status === 'requested' && (
                      <div className="mt-3 pt-3 border-t flex gap-2">
                        <button
                          onClick={() => {
                            setSelectedRequest(request);
                            setStartUnitNumber('');
                            setShowStartModal(true);
                          }}
                          className="px-3 py-1 bg-green-600 text-white rounded-lg text-sm flex items-center gap-1"
                        >
                          <Play size={14} />
                          Start Transfusion
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'active':
        return (
          <div className="space-y-4">
            <h3 className="text-lg font-semibold">Active Transfusions</h3>

            {activeTransfusions.filter(t => t.status === 'in_progress').length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center text-gray-500 border">
                <Activity className="mx-auto mb-4 text-gray-300" size={48} />
                <p>No active transfusions</p>
              </div>
            ) : (
              <div className="space-y-4">
                {activeTransfusions.filter(t => t.status === 'in_progress').map(transfusion => (
                  <div key={transfusion.id} className="bg-white rounded-xl border shadow-sm overflow-hidden">
                    <div className="p-4 bg-gradient-to-r from-red-50 to-orange-50">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-semibold flex items-center gap-2">
                            <Droplets className="text-red-600" />
                            {bloodProductInfo[transfusion.productType]?.name ?? transfusion.productType}
                          </h4>
                          <p className="text-sm text-gray-600">{patientFullName(patients?.find(p => p.id === transfusion.patientId))}</p>
                          <p className="text-sm text-gray-600">Unit: {transfusion.unitNumber || 'Not recorded'}</p>
                          {transfusion.transfusionStart && (
                            <p className="text-sm text-gray-500">
                              Started: {format(new Date(transfusion.transfusionStart), 'HH:mm')}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-3 py-1 bg-blue-100 text-blue-700 rounded-full text-sm animate-pulse">
                            In Progress
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Vitals Monitoring */}
                    <div className="p-4 border-t">
                      <h5 className="font-medium mb-3">Pre-transfusion Vitals</h5>
                      <div className="grid grid-cols-3 gap-3 text-center sm:grid-cols-5">
                        <div className="p-2 bg-gray-50 rounded-lg">
                          <Thermometer className="mx-auto text-orange-500 mb-1" size={18} />
                          <p className="text-lg font-semibold">{transfusion.preVitals?.temperature ?? '—'}°C</p>
                          <p className="text-xs text-gray-500">Temp</p>
                        </div>
                        <div className="p-2 bg-gray-50 rounded-lg">
                          <Heart className="mx-auto text-red-500 mb-1" size={18} />
                          <p className="text-lg font-semibold">{transfusion.preVitals?.pulse ?? '—'}</p>
                          <p className="text-xs text-gray-500">Pulse</p>
                        </div>
                        <div className="p-2 bg-gray-50 rounded-lg">
                          <Activity className="mx-auto text-blue-500 mb-1" size={18} />
                          <p className="text-lg font-semibold">
                            {transfusion.preVitals?.bloodPressureSystolic ?? '—'}/{transfusion.preVitals?.bloodPressureDiastolic ?? '—'}
                          </p>
                          <p className="text-xs text-gray-500">BP</p>
                        </div>
                        <div className="p-2 bg-gray-50 rounded-lg">
                          <p className="text-lg font-semibold">{transfusion.preVitals?.respiratoryRate ?? '—'}</p>
                          <p className="text-xs text-gray-500">RR</p>
                        </div>
                        <div className="p-2 bg-gray-50 rounded-lg">
                          <p className="text-lg font-semibold">{transfusion.preVitals?.oxygenSaturation ?? '—'}%</p>
                          <p className="text-xs text-gray-500">SpO2</p>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="p-4 border-t bg-gray-50 flex gap-2">
                      <button
                        onClick={() => { void handleCompleteTransfusion(transfusion.id); }}
                        className="px-4 py-2 bg-green-600 text-white rounded-lg flex items-center gap-2"
                      >
                        <CheckCircle2 size={16} />
                        Complete
                      </button>
                      <button
                        onClick={() => {
                          setSelectedRequest(null);
                          setReactionTransfusionId(transfusion.id);
                          setReactionType(null);
                          setReactionSeverity(null);
                          setReactionManagement('');
                          setShowReactionModal(true);
                        }}
                        className="px-4 py-2 bg-red-600 text-white rounded-lg flex items-center gap-2"
                      >
                        <AlertTriangle size={16} />
                        Report Reaction
                      </button>
                      <button
                        onClick={() => {
                          setSelectedTransfusionForVitals(transfusion);
                          setPreVitals({});
                          setShowVitalsModal(true);
                        }}
                        className="px-4 py-2 border border-gray-300 rounded-lg flex items-center gap-2 hover:bg-gray-50"
                      >
                        <RefreshCw size={16} />
                        Record Vitals
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'inventory':
        return (
          <div className="space-y-4">
            <h3 className="text-lg font-semibold">Blood Products Reference</h3>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {Object.entries(bloodProductInfo).map(([key, info]) => (
                <div key={key} className="bg-white rounded-xl p-4 border shadow-sm">
                  <h4 className="font-semibold text-red-600 mb-2">{info.name}</h4>
                  <p className="text-sm text-gray-600 mb-3">{info.description}</p>
                  
                  <div className="space-y-2 text-sm">
                    <div>
                      <span className="font-medium">Dose:</span> {info.dose}
                    </div>
                    <div>
                      <span className="font-medium">Expected Response:</span> {info.expectedResponse}
                    </div>
                    <div>
                      <span className="font-medium">Storage:</span> {info.storage}
                    </div>
                    <div>
                      <span className="font-medium">Shelf Life:</span> {info.shelfLife}
                    </div>
                    <div>
                      <span className="font-medium">Infusion Time:</span> {info.infusionTime}
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t">
                    <span className="font-medium text-sm">Indications:</span>
                    <ul className="text-xs text-gray-600 mt-1 list-disc list-inside">
                      {info.indications.map((ind, i) => (
                        <li key={i}>{ind}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );

      case 'reactions':
        return (
          <div className="space-y-4">
            <h3 className="text-lg font-semibold">Transfusion Reaction Protocols</h3>

            <div className="space-y-4">
              {Object.entries(reactionProtocols).slice(0, 6).map(([key, protocol]) => (
                <div key={key} className="bg-white rounded-xl border shadow-sm overflow-hidden">
                  <button
                    onClick={() => toggleSection(key)}
                    className="w-full p-4 flex justify-between items-center text-left"
                  >
                    <div>
                      <h4 className="font-semibold">{protocol.name}</h4>
                      <p className="text-sm text-gray-500">
                        {protocol.symptoms.slice(0, 3).join(', ')}
                      </p>
                    </div>
                    {expandedSections.includes(key) ? <ChevronUp /> : <ChevronDown />}
                  </button>

                  {expandedSections.includes(key) && (
                    <div className="p-4 border-t bg-gray-50 space-y-4">
                      <div>
                        <h5 className="font-medium text-red-600 mb-2">Immediate Actions</h5>
                        <ol className="list-decimal list-inside text-sm space-y-1">
                          {protocol.immediateActions.map((action, i) => (
                            <li key={i}>{action}</li>
                          ))}
                        </ol>
                      </div>

                      <div>
                        <h5 className="font-medium text-blue-600 mb-2">Investigations</h5>
                        <ul className="list-disc list-inside text-sm">
                          {protocol.investigations.map((inv, i) => (
                            <li key={i}>{inv}</li>
                          ))}
                        </ul>
                      </div>

                      <div>
                        <h5 className="font-medium text-green-600 mb-2">Treatment</h5>
                        <ul className="list-disc list-inside text-sm">
                          {protocol.treatment.map((tx, i) => (
                            <li key={i}>{tx}</li>
                          ))}
                        </ul>
                      </div>

                      <div>
                        <h5 className="font-medium text-purple-600 mb-2">Prevention</h5>
                        <ul className="list-disc list-inside text-sm">
                          {protocol.preventionStrategies.map((prev, i) => (
                            <li key={i}>{prev}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        );

      case 'orders':
        return (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold">Transfusion Orders</h3>
              <p className="text-sm text-gray-500">Orders are created from approved requests</p>
            </div>
            
            {/* Pending Requests for Order Creation */}
            {awaitingOrder.length > 0 && (
              <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
                <h4 className="font-medium text-yellow-800 mb-3">Pending Requests - Click to Generate Order</h4>
                <div className="space-y-2">
                  {awaitingOrder.map(request => {
                    const patient = patients?.find(p => p.id === request.patientId);
                    return (
                      <button
                        key={request.id}
                        onClick={() => { void openOrderSheet(request); }}
                        className="w-full p-3 bg-white rounded-lg border border-yellow-300 hover:border-yellow-500 hover:bg-yellow-50 text-left transition-colors flex justify-between items-center"
                      >
                        <div>
                          <span className="font-medium">{patientFullName(patient)}</span>
                          <span className="text-sm text-gray-500 ml-2">
                            {recordProducts(request).map(p => bloodProductInfo[p.productType]?.name ?? p.productType).join(', ')}
                          </span>
                        </div>
                        <span className="text-sm text-yellow-600 flex items-center gap-1">
                          <Plus size={14} /> Generate Order
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!transfusionOrders || transfusionOrders.length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center text-gray-500 border">
                <FileText className="mx-auto mb-4 text-gray-300" size={48} />
                <p>No transfusion orders yet</p>
                <p className="text-sm mt-2">Create a request first, then generate an order</p>
              </div>
            ) : (
              <div className="space-y-3">
                {transfusionOrders.map(order => {
                  const patient = patients?.find(p => p.id === order.patientId);
                  return (
                    <motion.div
                      key={order.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="bg-white rounded-xl p-4 border shadow-sm"
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="flex items-center gap-2">
                            <FileText className="text-red-600" size={18} />
                            <span className="font-medium">
                              {order.orderId} - {order.productType}
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 mt-1">
                            Patient: {patientFullName(patient)} ({patient?.hospitalNumber})
                          </p>
                          <p className="text-sm text-gray-500">
                            {order.numberOfUnits} unit(s) • {order.bloodGroupOfProduct} • Rate: {order.rateOfTransfusion} mL/hr
                          </p>
                          <div className="flex items-center gap-4 text-xs text-gray-500 mt-2">
                            <span>Ordered: {format(new Date(order.orderDate), 'dd/MM/yyyy HH:mm')}</span>
                            <span>By: {order.orderedBy}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-1 rounded-full text-xs font-medium ${urgencyColors[order.urgency]}`}>
                            {order.urgency.replace('_', ' ')}
                          </span>
                          <span className={`px-2 py-1 rounded-full text-xs ${
                            order.status === 'completed' ? 'bg-green-100 text-green-700' :
                            order.status === 'in_progress' ? 'bg-blue-100 text-blue-700' :
                            order.status === 'approved' ? 'bg-yellow-100 text-yellow-700' :
                            'bg-gray-100 text-gray-700'
                          }`}>
                            {order.status.replace('_', ' ')}
                          </span>
                        </div>
                      </div>
                      
                      {/* Screening Tests */}
                      <div className="mt-3 pt-3 border-t">
                        <p className="text-xs font-medium text-gray-600 mb-2">Screening Tests:</p>
                        <div className="flex gap-2 flex-wrap">
                          {Object.entries(order.screeningTests).map(([test, result]) => (
                            <span
                              key={test}
                              className={`px-2 py-0.5 rounded text-xs ${
                                result === 'negative' ? 'bg-green-100 text-green-700' :
                                result === 'positive' ? 'bg-red-100 text-red-700' :
                                'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {test.toUpperCase()}: {result}
                            </span>
                          ))}
                        </div>
                      </div>
                      
                      {/* Actions */}
                      <div className="mt-3 pt-3 border-t flex gap-2">
                        <button
                          onClick={() => handleGenerateOrderPDF(order)}
                          className="px-3 py-1 bg-red-600 text-white rounded-lg text-sm flex items-center gap-1 hover:bg-red-700"
                        >
                          <Download size={14} />
                          Download PDF
                        </button>
                        <button
                          onClick={() => setSelectedOrderForView(order)}
                          className="px-3 py-1 border border-gray-300 rounded-lg text-sm flex items-center gap-1 hover:bg-gray-50"
                        >
                          <Eye size={14} />
                          View Details
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        );

      case 'charts':
        return (
          <div className="space-y-4">
            <div className="flex justify-between items-center flex-wrap gap-3">
              <h3 className="text-lg font-semibold">Monitoring Charts</h3>
              <div className="flex gap-2">
                <button
                  onClick={handleGenerateChartTemplate}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg flex items-center gap-2 hover:bg-blue-700"
                >
                  <Download size={18} />
                  Download Template
                </button>
                <button
                  onClick={() => setShowCreateDigitalChartModal(true)}
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg flex items-center gap-2 hover:bg-purple-700"
                >
                  <PlusCircle size={18} />
                  New Digital Chart
                </button>
                <button
                  onClick={() => setShowChartUploadModal(true)}
                  className="px-4 py-2 bg-green-600 text-white rounded-lg flex items-center gap-2 hover:bg-green-700"
                >
                  <Upload size={18} />
                  Upload Chart
                </button>
              </div>
            </div>

            {/* Scanned charts saved on a device and read (or waiting) on the scan queue */}
            <ScanBanner jobs={chartScanJobs} onReview={j => reviewChartScan(j.status === 'ready' ? j.id : null)} />

            {/* Two options info boxes */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="bg-purple-50 border border-purple-200 rounded-xl p-4">
                <h4 className="font-semibold text-purple-700 mb-2 flex items-center gap-2">
                  <BarChart3 size={18} />
                  Digital Monitoring (Recommended)
                </h4>
                <ul className="text-sm space-y-1 list-disc list-inside text-purple-800">
                  <li>Record vitals directly in the app</li>
                  <li>View real-time vital signs graphs</li>
                  <li>Automatic trend analysis and alerts</li>
                  <li>Export completed chart with graphs as PDF</li>
                </ul>
                <button
                  onClick={() => setShowCreateDigitalChartModal(true)}
                  className="mt-3 w-full px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 text-sm"
                >
                  Start Digital Monitoring
                </button>
              </div>
              
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                <h4 className="font-semibold text-blue-700 mb-2 flex items-center gap-2">
                  <FileText size={18} />
                  Paper-Based Workflow
                </h4>
                <ol className="text-sm space-y-1 list-decimal list-inside text-blue-800">
                  <li>Download the blank monitoring chart template</li>
                  <li>Print and fill during transfusion</li>
                  <li>Scan or photograph the filled chart</li>
                  <li>Upload here: Claude reads it into pre-, during- and post-transfusion readings for you to check</li>
                </ol>
                <button
                  onClick={handleGenerateChartTemplate}
                  className="mt-3 w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm"
                >
                  Download Template
                </button>
              </div>
            </div>

            {!transfusionCharts || transfusionCharts.length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center text-gray-500 border">
                <ClipboardCheck className="mx-auto mb-4 text-gray-300" size={48} />
                <p>No uploaded charts yet</p>
                <p className="text-sm mt-2">Download a template, fill it during transfusion, then upload</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {transfusionCharts.map(chart => (
                  <motion.div
                    key={chart.id}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="bg-white rounded-xl border shadow-sm overflow-hidden"
                  >
                    {chart.uploadedChartBase64 && (
                      <div className="h-40 bg-gray-100 overflow-hidden">
                        <img
                          src={chart.uploadedChartBase64}
                          alt="Uploaded chart"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    {/* Show monitoring entries count for digital charts */}
                    {!chart.uploadedChartBase64 && chart.entries && chart.entries.length > 0 && (
                      <div className="h-32 bg-gradient-to-br from-purple-50 to-blue-50 flex items-center justify-center">
                        <div className="text-center">
                          <BarChart3 className="mx-auto text-purple-500 mb-2" size={32} />
                          <p className="text-sm font-medium text-purple-700">{chart.entries.length} Records</p>
                          <p className="text-xs text-purple-500">Digital Chart</p>
                        </div>
                      </div>
                    )}
                    <div className="p-4">
                      <div className="flex items-center justify-between">
                        <h4 className="font-medium">{chart.chartId}</h4>
                        <span className={`px-2 py-0.5 rounded text-xs ${
                          chart.status === 'completed' ? 'bg-green-100 text-green-700' :
                          chart.status === 'in_progress' ? 'bg-purple-100 text-purple-700' :
                          chart.status === 'uploaded' ? 'bg-blue-100 text-blue-700' :
                          'bg-gray-100 text-gray-600'
                        }`}>
                          {chart.status === 'in_progress' ? 'In Progress' : chart.status}
                        </span>
                      </div>
                      <p className="text-sm text-gray-600 mt-1">
                        {chart.patientName} ({chart.hospitalNumber})
                      </p>
                      <p className="text-xs text-gray-500 mt-1">
                        {chart.productType && <span className="mr-2">Product: {chart.productType}</span>}
                        Date: {format(new Date(chart.chartDate), 'dd/MM/yyyy')}
                      </p>
                      
                      {chart.entries && chart.entries.length > 0 && (
                        <div className="mt-2 p-2 bg-purple-50 rounded text-xs">
                          <p className="font-medium text-purple-700">
                            {chart.entries.length} monitoring records
                            {chart.totalVolumeTransfused && ` • ${chart.totalVolumeTransfused} mL total`}
                          </p>
                        </div>
                      )}
                      
                      {chart.ocrText && (
                        <div className="mt-2 p-2 bg-gray-50 rounded text-xs max-h-20 overflow-y-auto">
                          <p className="font-medium text-gray-600 mb-1">Extracted Text:</p>
                          <p className="text-gray-500 whitespace-pre-wrap">{chart.ocrText.slice(0, 200)}...</p>
                        </div>
                      )}
                      
                      {chart.outcome && (
                        <div className={`mt-2 p-2 rounded text-xs ${
                          chart.outcome === 'completed_uneventful' ? 'bg-green-50 text-green-700' :
                          chart.outcome === 'completed_with_reaction' ? 'bg-yellow-50 text-yellow-700' :
                          'bg-red-50 text-red-700'
                        }`}>
                          <p className="font-medium">
                            {chart.outcome === 'completed_uneventful' ? '✓ Completed Uneventful' :
                             chart.outcome === 'completed_with_reaction' ? '⚠ Completed with Reaction' :
                             '✕ Stopped due to Reaction'}
                          </p>
                        </div>
                      )}
                      
                      <div className="mt-3 flex gap-2">
                        {(chart.entries && chart.entries.length > 0) || chart.status === 'in_progress' ? (
                          <button
                            onClick={() => {
                              setSelectedDigitalChart(chart);
                              setShowDigitalChartView(true);
                            }}
                            className="px-3 py-1 bg-purple-600 text-white rounded-lg text-sm flex items-center gap-1 hover:bg-purple-700"
                          >
                            <BarChart3 size={14} />
                            {chart.status === 'in_progress' ? 'Continue' : 'View Charts'}
                          </button>
                        ) : (
                          <button
                            onClick={() => setSelectedChartForView(chart)}
                            className="px-3 py-1 border border-gray-300 rounded-lg text-sm flex items-center gap-1 hover:bg-gray-50"
                          >
                            <Eye size={14} />
                            View
                          </button>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </div>
        );

      case 'mtp':
        return (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold">Massive Transfusion Protocol</h3>
              <button className="btn btn-primary bg-red-600 hover:bg-red-700 flex items-center gap-2">
                <AlertCircle size={18} />
                Activate MTP
              </button>
            </div>

            <div className="bg-red-50 border border-red-200 rounded-xl p-4">
              <h4 className="font-semibold text-red-700 mb-2">MTP Activation Criteria</h4>
              <ul className="text-sm space-y-1">
                <li>• Anticipated need for &gt;10 units PRBC in 24 hours</li>
                <li>• Transfusion of &gt;4 units PRBC in 1 hour with ongoing bleeding</li>
                <li>• Replacement of &gt;50% blood volume in 3 hours</li>
                <li>• ABC Score ≥2 (mechanism, SBP, HR, FAST)</li>
              </ul>
            </div>

            <div className="bg-white rounded-xl p-4 border">
              <h4 className="font-semibold mb-3">Standard MTP Pack (Per Round)</h4>
              <div className="grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
                <div className="p-3 bg-red-100 rounded-lg">
                  <p className="text-2xl font-bold text-red-700">6</p>
                  <p className="text-sm">PRBC</p>
                </div>
                <div className="p-3 bg-yellow-100 rounded-lg">
                  <p className="text-2xl font-bold text-yellow-700">6</p>
                  <p className="text-sm">FFP</p>
                </div>
                <div className="p-3 bg-blue-100 rounded-lg">
                  <p className="text-2xl font-bold text-blue-700">1</p>
                  <p className="text-sm">Platelets</p>
                </div>
                <div className="p-3 bg-purple-100 rounded-lg">
                  <p className="text-2xl font-bold text-purple-700">10</p>
                  <p className="text-sm">Cryo</p>
                </div>
              </div>
              <p className="text-xs text-gray-500 mt-2 text-center">Ratio 1:1:1 (PRBC:FFP:Platelets)</p>
            </div>

            <div className="bg-white rounded-xl p-4 border">
              <h4 className="font-semibold mb-3">Lab Monitoring During MTP</h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <h5 className="font-medium text-sm mb-2">Every 30-60 minutes:</h5>
                  <ul className="text-sm text-gray-600 list-disc list-inside">
                    <li>Hemoglobin</li>
                    <li>Platelet count</li>
                    <li>PT/INR, APTT</li>
                    <li>Fibrinogen</li>
                  </ul>
                </div>
                <div>
                  <h5 className="font-medium text-sm mb-2">Every 4-6 units:</h5>
                  <ul className="text-sm text-gray-600 list-disc list-inside">
                    <li>Ionized Calcium</li>
                    <li>Potassium</li>
                    <li>Core temperature</li>
                  </ul>
                </div>
                <div>
                  <h5 className="font-medium text-sm mb-2">Targets:</h5>
                  <ul className="text-sm text-gray-600 list-disc list-inside">
                    <li>Hb &gt; 8 g/dL</li>
                    <li>Platelets &gt; 50,000</li>
                    <li>INR &lt; 1.5</li>
                    <li>Fibrinogen &gt; 150</li>
                    <li>Ca²⁺ &gt; 1.0 mmol/L</li>
                    <li>Temp &gt; 35°C</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="p-6 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Droplets className="text-red-600" />
            Blood Transfusion
          </h1>
          <p className="text-sm sm:text-base text-gray-600 mt-1">Manage blood products, transfusions, and reactions</p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <div className="bg-white rounded-xl p-4 shadow-sm border">
          <p className="text-2xl font-bold text-yellow-600">{requests.filter(r => r.status === 'requested').length}</p>
          <p className="text-sm text-gray-500">Pending Requests</p>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm border">
          <p className="text-2xl font-bold text-blue-600">{activeTransfusions.filter(t => t.status === 'in_progress').length}</p>
          <p className="text-sm text-gray-500">Active Transfusions</p>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm border">
          <p className="text-2xl font-bold text-green-600">{activeTransfusions.filter(t => t.status === 'completed' && isSameDay(t.transfusionEnd, new Date())).length}</p>
          <p className="text-sm text-gray-500">Completed Today</p>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm border">
          <p className="text-2xl font-bold text-red-600">{activeTransfusions.filter(t => t.reactionOccurred).length}</p>
          <p className="text-sm text-gray-500">Reactions</p>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm border">
          <p className="text-2xl font-bold text-purple-600">0</p>
          <p className="text-sm text-gray-500">Active MTP</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-xl shadow-sm border">
        <div className="border-b overflow-x-auto">
          <div className="flex min-w-max">
            {[
              { id: 'requests', label: 'Requests', icon: FileText },
              { id: 'active', label: 'Active', icon: Activity },
              { id: 'orders', label: 'Orders', icon: ClipboardList },
              { id: 'charts', label: 'Charts', icon: ClipboardCheck },
              { id: 'inventory', label: 'Products', icon: Droplets },
              { id: 'reactions', label: 'Reactions', icon: AlertTriangle },
              { id: 'mtp', label: 'MTP', icon: AlertCircle },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={`flex items-center gap-2 px-5 py-4 font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'border-red-600 text-red-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <tab.icon size={18} />
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6">
          {renderTabContent()}
        </div>
      </div>

      {/* Request Modal */}
      <Sheet open={showRequestModal} onClose={() => setShowRequestModal(false)} label="New Transfusion Request" size="3xl">
        {() => (
            <div>
              <div className="flex items-center justify-between p-4 border-b">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <Droplets className="text-red-600" />
                  New Transfusion Request
                </h2>
                <button onClick={() => setShowRequestModal(false)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 overflow-y-auto max-h-[calc(90vh-8rem)] space-y-6">
                {/* Patient Selection */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Patient *</label>
                  <PatientSelector
                    value={selectedPatientId}
                    onChange={(patientId) => handlePatientSelect(patientId || '')}
                    placeholder="Search patient by name or hospital number..."
                  />
                </div>
                
                {/* Selected Patient Details Card */}
                {selectedPatient && (
                  <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                    <h4 className="font-medium text-blue-900 mb-3 flex items-center gap-2">
                      <Activity size={18} />
                      Patient Information
                    </h4>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                      <div>
                        <span className="text-gray-500">Name:</span>
                        <p className="font-medium">{patientFullName(selectedPatient)}</p>
                      </div>
                      <div>
                        <span className="text-gray-500">Hospital No:</span>
                        <p className="font-medium">{selectedPatient.hospitalNumber}</p>
                      </div>
                      <div>
                        <span className="text-gray-500">Gender:</span>
                        <p className="font-medium capitalize">{selectedPatient.gender}</p>
                      </div>
                      <div>
                        <span className="text-gray-500">Age:</span>
                        <p className="font-medium">
                          {selectedPatient.dateOfBirth 
                            ? Math.floor((new Date().getTime() - new Date(selectedPatient.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000)) + ' years'
                            : 'N/A'}
                        </p>
                      </div>
                      <div>
                        <span className="text-gray-500">Blood Group:</span>
                        <p className="font-medium">
                          {selectedPatient.bloodGroup ? (
                            <span className={`px-2 py-0.5 rounded ${bloodTypeColors[selectedPatient.bloodGroup as BloodType] || 'bg-gray-100'}`}>
                              {selectedPatient.bloodGroup}
                            </span>
                          ) : 'Unknown'}
                        </p>
                      </div>
                      <div>
                        <span className="text-gray-500">Genotype:</span>
                        <p className="font-medium">{selectedPatient.genotype || 'N/A'}</p>
                      </div>
                      <div>
                        <span className="text-gray-500">Allergies:</span>
                        <p className="font-medium text-red-600">{selectedPatient.allergies || 'None known'}</p>
                      </div>
                      <div>
                        <span className="text-gray-500">Phone:</span>
                        <p className="font-medium">{selectedPatient.phone || 'N/A'}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Blood Type Selection */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Patient Blood Type</label>
                    <select
                      value={patientBloodType}
                      onChange={(e) => setPatientBloodType(e.target.value as BloodType | '')}
                      className="w-full px-4 py-2 border border-gray-200 rounded-lg"
                      title="Patient blood type"
                    >
                      <option value="">Not recorded</option>
                      {(['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as BloodType[]).map(type => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                    {selectedPatient?.bloodGroup && patientBloodType && selectedPatient.bloodGroup !== patientBloodType && (
                      <p className="text-xs text-orange-600 mt-1">
                        ⚠️ Different from patient record ({selectedPatient.bloodGroup})
                      </p>
                    )}
                  </div>
                  <div className="flex items-end">
                    {selectedPatient?.bloodGroup ? (
                      <div className="p-3 bg-green-50 border border-green-200 rounded-lg w-full">
                        <p className="text-xs text-green-700">Blood type auto-populated from patient record</p>
                      </div>
                    ) : (
                      <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg w-full">
                        <p className="text-xs text-yellow-700">⚠️ No blood type in patient record - verify before transfusion</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Compatible Types */}
                <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
                  <p className="text-sm font-medium text-green-700">Compatible RBC Types:</p>
                  {compatibleTypes.length === 0 && (
                    <p className="text-xs text-gray-600 mt-1">Select the patient's blood type to see compatible types.</p>
                  )}
                  <div className="flex gap-2 mt-1">
                    {compatibleTypes.map(type => (
                      <span key={type} className={`px-2 py-1 rounded text-sm ${bloodTypeColors[type]}`}>
                        {type}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Urgency */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Urgency</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(['routine', 'urgent', 'emergency', 'massive_transfusion'] as TransfusionUrgency[]).map(u => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setUrgency(u)}
                        className={`px-3 py-2 rounded-lg text-sm font-medium border ${
                          urgency === u ? urgencyColors[u] + ' border-current' : 'border-gray-200'
                        }`}
                      >
                        {u.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Clinical Indication */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Indication *</label>
                  <textarea
                    value={indication}
                    onChange={(e) => setIndication(e.target.value)}
                    rows={2}
                    className="w-full px-4 py-2 border border-gray-200 rounded-lg"
                    placeholder="Clinical indication for transfusion..."
                  />
                </div>

                {/* Lab Values */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Haemoglobin</label>
                    {/* Typed in g/dL or g/L; kept in g/dL as before (owner 27 Dec 2026). */}
                    <div className="flex items-center gap-2">
                      <UnitValueInput analyte="hb" storedUnit="g/dL" value={hemoglobin === '' ? null : hemoglobin}
                        onChange={v => setHemoglobin(v == null || !Number.isFinite(v) ? '' : v)}
                        className="w-full min-w-0 px-4 py-2 border border-gray-200 rounded-lg"
                        selectClassName="shrink-0 border border-gray-200 rounded-lg px-1 py-2 text-xs" />
                    </div>
                    <MapFieldChips map={labMarks} onMap={setLabMarks} allowRequest={!!selectedPatientId}
                      field={{ id: 'transfusion.hb', label: 'Haemoglobin', kind: 'number', unit: 'g/dL' }}
                      hasValue={hemoglobin !== ''} onClearValue={() => setHemoglobin('')} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Platelets (/µL)</label>
                    <input
                      type="number"
                      value={platelets}
                      onChange={(e) => setPlatelets(e.target.value ? Number(e.target.value) : '')}
                      className="w-full px-4 py-2 border border-gray-200 rounded-lg"
                      placeholder="e.g., 50000"
                    />
                    <MapFieldChips map={labMarks} onMap={setLabMarks} allowRequest={!!selectedPatientId}
                      field={{ id: 'transfusion.platelets', label: 'Platelets', kind: 'number', unit: '/µL' }}
                      hasValue={platelets !== ''} onClearValue={() => setPlatelets('')} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">INR</label>
                    <input
                      type="number"
                      step="0.1"
                      value={inr}
                      onChange={(e) => setInr(e.target.value ? Number(e.target.value) : '')}
                      className="w-full px-4 py-2 border border-gray-200 rounded-lg"
                      placeholder="e.g., 1.2"
                    />
                    <MapFieldChips map={labMarks} onMap={setLabMarks} allowRequest={!!selectedPatientId}
                      field={{ id: 'transfusion.inr', label: 'INR', kind: 'number' }}
                      hasValue={inr !== ''} onClearValue={() => setInr('')} />
                  </div>
                </div>

                {/* Transfusion Assessment */}
                {transfusionAssessment && (
                  <div className={`p-3 rounded-lg border ${
                    transfusionAssessment.needsRBC || transfusionAssessment.needsPlatelets || transfusionAssessment.needsPlasma
                      ? 'bg-yellow-50 border-yellow-200'
                      : 'bg-green-50 border-green-200'
                  }`}>
                    <h4 className="font-medium text-sm mb-2">Assessment:</h4>
                    <ul className="text-sm space-y-1">
                      {transfusionAssessment.recommendations.map((rec, i) => (
                        <li key={i}>• {rec}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Blood Products */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Blood Products *</label>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(bloodProductInfo).slice(0, 6).map(([key, info]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => addProduct(key as BloodProduct)}
                        className="p-3 text-left border border-gray-200 rounded-lg hover:border-red-300 hover:bg-red-50"
                      >
                        <div className="font-medium text-sm">{info.name}</div>
                        <div className="text-xs text-gray-500">{info.dose}</div>
                      </button>
                    ))}
                  </div>

                  {selectedProducts.length > 0 && (
                    <div className="mt-3 p-3 bg-gray-50 rounded-lg">
                      <h5 className="font-medium text-sm mb-2">Selected Products:</h5>
                      <div className="space-y-2">
                        {selectedProducts.map(p => (
                          <div key={p.type} className="flex justify-between items-center">
                            <span className="text-sm">{bloodProductInfo[p.type].name}</span>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => setSelectedProducts(prev =>
                                  prev.map(pr => pr.type === p.type ? { ...pr, units: Math.max(1, pr.units - 1) } : pr)
                                )}
                                className="w-6 h-6 rounded bg-gray-200"
                                title="Decrease units"
                              >
                                -
                              </button>
                              <span className="font-medium">{p.units}</span>
                              <button
                                onClick={() => setSelectedProducts(prev =>
                                  prev.map(pr => pr.type === p.type ? { ...pr, units: pr.units + 1 } : pr)
                                )}
                                className="w-6 h-6 rounded bg-gray-200"
                                title="Increase units"
                              >
                                +
                              </button>
                              <button
                                onClick={() => removeProduct(p.type)}
                                className="ml-2 text-red-500"
                                title="Remove product"
                              >
                                <X size={16} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {selectedPatientId && (
                <div className="px-4 pb-4">
                  <RequestedTestsPanel patientId={selectedPatientId} patient={selectedPatient ?? undefined} answers={labMarks}
                    sourceKey={null} requestOn="Submit Request" onLines={setLabRequestLines} sourceLabel="transfusion request"
                    context="Requested during: Blood transfusion request" hospitalId={defaultHospital?.id} hospitalName={defaultHospital?.name} />
                </div>
              )}
              <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
                <button
                  onClick={() => setShowRequestModal(false)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateRequest}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
                >
                  Submit Request
                </button>
              </div>
            </div>
        )}
      </Sheet>

      {/* Complete the transfusion order */}
      <Sheet open={!!orderRequest} onClose={() => setOrderRequest(null)} label="Complete the transfusion order" size="md">
        {() => orderRequest && (
          <div>
            <div className="flex items-center justify-between p-4 border-b">
              <h2 className="text-lg font-semibold">Complete the transfusion order</h2>
              <button onClick={() => setOrderRequest(null)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
                <X size={20} />
              </button>
            </div>
            <div className="p-6 space-y-5 overflow-y-auto max-h-[calc(90vh-8rem)]">
              <p className="text-sm text-gray-600">
                {patientFullName(patients?.find(p => p.id === orderRequest.patientId))}. Nothing here is assumed: enter what is known.
              </p>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="order-blood-group">Patient blood group</label>
                <select
                  id="order-blood-group"
                  value={orderFacts.bloodGroup}
                  onChange={(e) => setOrderFacts(f => ({ ...f, bloodGroup: e.target.value as BloodGroup | '' }))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                >
                  <option value="">Select the blood group</option>
                  {BLOOD_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
                {!recordedBloodGroup(patients?.find(p => p.id === orderRequest.patientId)?.bloodGroup) && (
                  <p className="text-xs text-amber-700 mt-1">No blood group is recorded for this patient. Enter it from the grouping result.</p>
                )}
              </div>

              <div>
                <p className="block text-sm font-medium text-gray-700 mb-1">Screening tests on the product</p>
                <div className="space-y-2">
                  {SCREENING_TESTS.map(t => (
                    <label key={t.key} className="flex items-center justify-between gap-2 text-sm">
                      <span>{t.label}</span>
                      <select
                        value={orderFacts.screening[t.key]}
                        onChange={(e) => setOrderFacts(f => ({ ...f, screening: { ...f.screening, [t.key]: e.target.value as ScreeningTestResult } }))}
                        className="w-56 px-2 py-1 border border-gray-200 rounded-lg"
                        title={`${t.label} result`}
                      >
                        <option value="not_done">Not done / not reported</option>
                        <option value="negative">Negative</option>
                        <option value="positive">Positive</option>
                      </select>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="order-ward-bed">Ward and bed</label>
                <input
                  id="order-ward-bed"
                  value={orderFacts.wardBed}
                  onChange={(e) => setOrderFacts(f => ({ ...f, wardBed: e.target.value }))}
                  placeholder="e.g. Male surgical ward, Bed 4"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="order-rate">Rate (mL/hour)</label>
                  <input
                    id="order-rate"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    value={orderFacts.rate}
                    onChange={(e) => setOrderFacts(f => ({ ...f, rate: e.target.value }))}
                    placeholder="As prescribed"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="order-volume">Volume per unit (mL)</label>
                  <input
                    id="order-volume"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    value={orderFacts.volumePerUnit}
                    onChange={(e) => setOrderFacts(f => ({ ...f, volumePerUnit: e.target.value }))}
                    placeholder="Optional"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                  <p className="text-xs text-gray-500 mt-1">Leave blank until the unit is issued.</p>
                </div>
              </div>
              <p className="text-sm text-gray-600" data-testid="order-duration">
                Estimated duration: {estimatedDurationText(
                  recordProducts(orderRequest).reduce((sum, p) => sum + (p.units ?? 0), 0),
                  readPositiveNumber(orderFacts.volumePerUnit),
                  readPositiveNumber(orderFacts.rate),
                )}
              </p>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={orderFacts.consentObtained}
                    onChange={(e) => setOrderFacts(f => ({ ...f, consentObtained: e.target.checked }))}
                  />
                  Consent for transfusion has been obtained
                </label>
                {orderFacts.consentObtained && (
                  <input
                    value={orderConsentWitness}
                    onChange={(e) => setOrderConsentWitness(e.target.value)}
                    placeholder="Witness (optional)"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                    title="Consent witness"
                  />
                )}
                {!orderFacts.consentObtained && (
                  <p className="text-xs text-amber-700">The order will show consent as not yet obtained.</p>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
              <button onClick={() => setOrderRequest(null)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg">
                Cancel
              </button>
              <button
                onClick={() => { void handleCreateOrderFromRequest(orderRequest); }}
                disabled={orderFactsProblems(orderFacts).length > 0}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                Create order
              </button>
            </div>
          </div>
        )}
      </Sheet>

      {/* Start Transfusion Modal */}
      <Sheet open={!!(showStartModal && selectedRequest)} onClose={() => setShowStartModal(false)} label="Start Transfusion" size="2xl">
        {() => showStartModal && selectedRequest && (
            <div>
              <div className="flex items-center justify-between p-4 border-b bg-green-50">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <Play className="text-green-600" />
                  Start Transfusion
                </h2>
                <button onClick={() => setShowStartModal(false)} className="p-2 hover:bg-green-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 overflow-y-auto max-h-[calc(90vh-8rem)] space-y-6">
                {/* Pre-transfusion Checklist */}
                <div>
                  <button
                    onClick={() => toggleSection('checklist')}
                    className="flex items-center justify-between w-full text-left"
                  >
                    <h3 className="font-semibold flex items-center gap-2">
                      <ClipboardCheck className="text-green-600" />
                      Pre-Transfusion Checklist
                    </h3>
                    {expandedSections.includes('checklist') ? <ChevronUp /> : <ChevronDown />}
                  </button>
                  {expandedSections.includes('checklist') && (
                    <div className="mt-3">
                      {renderChecklist()}
                    </div>
                  )}
                </div>

                {/* Verification */}
                <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
                  <h4 className="font-medium mb-3">Two-Person Verification Required</h4>
                  <div className="mb-4">
                    <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="start-unit-number">Unit number (from the blood bag label) *</label>
                    <input
                      id="start-unit-number"
                      type="text"
                      value={startUnitNumber}
                      onChange={(e) => setStartUnitNumber(e.target.value)}
                      className="w-full px-4 py-2 border border-gray-200 rounded-lg"
                      placeholder="As printed on the bag"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Verifying Staff 1 *</label>
                      <input
                        type="text"
                        value={verifyingNurse1}
                        onChange={(e) => setVerifyingNurse1(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-200 rounded-lg"
                        placeholder="Name and designation"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Verifying Staff 2 *</label>
                      <input
                        type="text"
                        value={verifyingNurse2}
                        onChange={(e) => setVerifyingNurse2(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-200 rounded-lg"
                        placeholder="Name and designation"
                      />
                    </div>
                  </div>
                </div>

                {/* Pre-transfusion Vitals */}
                <div>
                  <h4 className="font-medium mb-3">Baseline Vital Signs</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Temp (°C)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={preVitals.temperature ?? ''}
                        onChange={(e) => setPreVitals(prev => ({ ...prev, temperature: readVitalInput(e.target.value) }))}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                        title="Temperature"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Pulse</label>
                      <input
                        type="number"
                        value={preVitals.pulse ?? ''}
                        onChange={(e) => setPreVitals(prev => ({ ...prev, pulse: readVitalInput(e.target.value) }))}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                        title="Pulse"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">BP (sys/dia)</label>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          value={preVitals.bloodPressure?.systolic ?? ''}
                          onChange={(e) => setPreVitals(prev => ({
                            ...prev,
                            bloodPressure: { ...prev.bloodPressure, systolic: readVitalInput(e.target.value) } as { systolic: number; diastolic: number }
                          }))}
                          className="w-full px-2 py-2 border border-gray-200 rounded-lg"
                          title="Systolic Blood Pressure"
                        />
                        <input
                          type="number"
                          value={preVitals.bloodPressure?.diastolic ?? ''}
                          onChange={(e) => setPreVitals(prev => ({
                            ...prev,
                            bloodPressure: { ...prev.bloodPressure, diastolic: readVitalInput(e.target.value) } as { systolic: number; diastolic: number }
                          }))}
                          className="w-full px-2 py-2 border border-gray-200 rounded-lg"
                          title="Diastolic Blood Pressure"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">RR</label>
                      <input
                        type="number"
                        value={preVitals.respiratoryRate ?? ''}
                        onChange={(e) => setPreVitals(prev => ({ ...prev, respiratoryRate: readVitalInput(e.target.value) }))}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                        title="Respiratory Rate"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">SpO2 (%)</label>
                      <input
                        type="number"
                        value={preVitals.oxygenSaturation ?? ''}
                        onChange={(e) => setPreVitals(prev => ({ ...prev, oxygenSaturation: readVitalInput(e.target.value) }))}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                        title="Oxygen Saturation"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
                <button
                  onClick={() => setShowStartModal(false)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={() => { void handleStartTransfusion(); }}
                  className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center gap-2"
                >
                  <Play size={16} />
                  Start Transfusion
                </button>
              </div>
            </div>
        )}
      </Sheet>

      {/* Reaction Modal */}
      <Sheet open={showReactionModal} onClose={() => setShowReactionModal(false)} label="Report Transfusion Reaction" size="md">
        {() => (
            <div>
              <div className="flex items-center justify-between p-4 border-b bg-red-50">
                <h2 className="text-xl font-semibold flex items-center gap-2 text-red-700">
                  <AlertTriangle />
                  Report Transfusion Reaction
                </h2>
                <button onClick={() => setShowReactionModal(false)} className="p-2 hover:bg-red-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="p-3 bg-red-100 border border-red-200 rounded-lg text-sm text-red-700">
                  <strong>Stop the transfusion immediately!</strong>
                  <br />
                  Keep IV line open with saline.
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Reaction Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    {REACTION_CHOICES.map(({ type, protocol }) => (
                      <button
                        key={type}
                        type="button"
                        aria-pressed={reactionType === type}
                        onClick={() => setReactionType(type)}
                        className={`p-2 text-left border rounded-lg text-sm ${reactionType === type ? 'border-red-500 bg-red-50 font-medium' : 'border-gray-200 hover:border-red-300 hover:bg-red-50'}`}
                      >
                        {reactionProtocols[protocol]?.name || type}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Severity</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {REACTION_SEVERITIES.map(s => (
                      <button
                        key={s.value}
                        type="button"
                        aria-pressed={reactionSeverity === s.value}
                        onClick={() => setReactionSeverity(s.value)}
                        className={`p-2 border rounded-lg text-sm ${reactionSeverity === s.value ? 'border-red-500 bg-red-50 font-medium' : 'border-gray-200 hover:border-red-300 hover:bg-red-50'}`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="reaction-management">Management given (optional)</label>
                  <textarea
                    id="reaction-management"
                    value={reactionManagement}
                    onChange={(e) => setReactionManagement(e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                    placeholder="What was done, e.g. drugs given, bag and samples sent to the lab"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
                <button
                  onClick={() => setShowReactionModal(false)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={() => { if (reactionTransfusionId) void handleReportReaction(reactionTransfusionId); }}
                  disabled={reactionProblems({ type: reactionType, severity: reactionSeverity }).length > 0}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
                >
                  Stop transfusion and report
                </button>
              </div>
            </div>
        )}
      </Sheet>

      {/* Chart upload: saved on the device first, read by Claude on the scan queue, confirmed here */}
      <TransfusionChartScanSheet
        open={showChartUploadModal}
        onClose={() => { setShowChartUploadModal(false); if (scanJobParam) setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('scanJob'); next.delete(SCAN_DRAFT_PARAM); return next; }, { replace: true }); }}
        hospitalId={defaultHospital?.id}
        initialJobId={scanJobParam}
      />

      {/* Order View Modal */}
      <Sheet open={!!selectedOrderForView} onClose={() => setSelectedOrderForView(null)} label="Order details" size="2xl" dragToDismiss>
        {() => selectedOrderForView && (
            <div>
              <div className="flex items-center justify-between p-4 border-b">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <FileText className="text-red-600" />
                  Order Details - {selectedOrderForView.orderId}
                </h2>
                <button onClick={() => setSelectedOrderForView(null)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 overflow-y-auto max-h-[calc(90vh-12rem)] space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-gray-50 rounded-lg">
                    <p className="text-xs text-gray-500">Patient Blood Group</p>
                    <p className="font-medium">{selectedOrderForView.patientBloodGroup} {selectedOrderForView.patientRhFactor}</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-lg">
                    <p className="text-xs text-gray-500">Product</p>
                    <p className="font-medium">{selectedOrderForView.productType}</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-lg">
                    <p className="text-xs text-gray-500">Units</p>
                    <p className="font-medium">{selectedOrderForView.numberOfUnits}</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-lg">
                    <p className="text-xs text-gray-500">Transfusion Rate</p>
                    <p className="font-medium">{selectedOrderForView.rateOfTransfusion} mL/hr</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-lg col-span-2">
                    <p className="text-xs text-gray-500">Indication</p>
                    <p className="font-medium">{selectedOrderForView.indication}</p>
                  </div>
                </div>
                
                <div className="p-3 bg-blue-50 rounded-lg">
                  <p className="text-xs text-blue-600 font-medium mb-2">Blood Bank Source</p>
                  <p className="text-sm">{selectedOrderForView.bloodBankName || 'Not specified'}</p>
                  <p className="text-xs text-gray-500">{selectedOrderForView.bloodBankAddress}</p>
                </div>
                
                <div className="p-3 bg-green-50 rounded-lg">
                  <p className="text-xs text-green-600 font-medium mb-2">Screening Tests</p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {Object.entries(selectedOrderForView.screeningTests).map(([test, result]) => (
                      <div key={test} className="text-center">
                        <p className="text-xs text-gray-500 uppercase">{test}</p>
                        <p className={`text-sm font-medium ${result === 'negative' ? 'text-green-600' : result === 'positive' ? 'text-red-600' : 'text-gray-500'}`}>
                          {result}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
                <button
                  onClick={() => handleGenerateOrderPDF(selectedOrderForView)}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 flex items-center gap-2"
                >
                  <Download size={16} />
                  Download PDF
                </button>
                <button
                  onClick={() => setSelectedOrderForView(null)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Close
                </button>
              </div>
            </div>
        )}
      </Sheet>

      {/* Chart View Modal */}
      <Sheet open={!!selectedChartForView} onClose={() => setSelectedChartForView(null)} label="Monitoring chart" size="3xl" dragToDismiss>
        {() => selectedChartForView && (
            <div>
              <div className="flex items-center justify-between p-4 border-b">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <ClipboardCheck className="text-blue-600" />
                  Chart - {selectedChartForView.chartId}
                </h2>
                <button onClick={() => setSelectedChartForView(null)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 overflow-y-auto max-h-[calc(90vh-8rem)] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div>
                    <p className="text-gray-500">Patient</p>
                    <p className="font-medium">{selectedChartForView.patientName}</p>
                  </div>
                  <div>
                    <p className="text-gray-500">Hospital No</p>
                    <p className="font-medium">{selectedChartForView.hospitalNumber}</p>
                  </div>
                  <div>
                    <p className="text-gray-500">Date</p>
                    <p className="font-medium">{format(new Date(selectedChartForView.chartDate), 'dd/MM/yyyy')}</p>
                  </div>
                </div>
                
                {selectedChartForView.uploadedChartBase64 && (
                  <div className="border rounded-lg overflow-hidden">
                    <img
                      src={selectedChartForView.uploadedChartBase64}
                      alt="Chart"
                      className="w-full"
                    />
                  </div>
                )}
                
                {selectedChartForView.ocrText && (
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <h4 className="font-medium text-sm mb-2">Extracted Text</h4>
                    <pre className="text-xs font-mono whitespace-pre-wrap text-gray-700">
                      {selectedChartForView.ocrText}
                    </pre>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
                <button
                  onClick={() => setSelectedChartForView(null)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Close
                </button>
              </div>
            </div>
        )}
      </Sheet>

      {/* Vitals Recording Modal */}
      <Sheet open={!!(showVitalsModal && selectedTransfusionForVitals)} onClose={() => setShowVitalsModal(false)} label="Record Transfusion Vitals" size="md">
        {() => showVitalsModal && selectedTransfusionForVitals && (
            <div>
              <div className="flex items-center justify-between p-4 border-b">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <Activity className="text-blue-600" />
                  Record Transfusion Vitals
                </h2>
                <button onClick={() => setShowVitalsModal(false)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="p-3 bg-blue-50 rounded-lg">
                  <p className="text-sm text-blue-800">
                    Patient: <strong>{patientFullName(patients?.find(p => p.id === selectedTransfusionForVitals.patientId))}</strong>
                  </p>
                  <p className="text-xs text-blue-600 mt-1">
                    Product: {bloodProductInfo[selectedTransfusionForVitals.productType]?.name ?? selectedTransfusionForVitals.productType}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="label">Temperature (°C)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={preVitals.temperature || ''}
                      onChange={(e) => setPreVitals({ ...preVitals, temperature: readVitalInput(e.target.value) })}
                      className="input"
                      title="Temperature in Celsius"
                    />
                  </div>
                  <div>
                    <label className="label">Pulse (bpm)</label>
                    <input
                      type="number"
                      value={preVitals.pulse || ''}
                      onChange={(e) => setPreVitals({ ...preVitals, pulse: readVitalInput(e.target.value) })}
                      className="input"
                      title="Pulse rate"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="label">Systolic BP</label>
                    <input
                      type="number"
                      value={preVitals.bloodPressure?.systolic || ''}
                      onChange={(e) => setPreVitals({
                        ...preVitals,
                        bloodPressure: {
                          systolic: readVitalInput(e.target.value),
                          diastolic: preVitals.bloodPressure?.diastolic,
                        } as { systolic: number; diastolic: number },
                      })}
                      className="input"
                      title="Systolic blood pressure"
                    />
                  </div>
                  <div>
                    <label className="label">Diastolic BP</label>
                    <input
                      type="number"
                      value={preVitals.bloodPressure?.diastolic || ''}
                      onChange={(e) => setPreVitals({
                        ...preVitals,
                        bloodPressure: {
                          systolic: preVitals.bloodPressure?.systolic,
                          diastolic: readVitalInput(e.target.value),
                        } as { systolic: number; diastolic: number },
                      })}
                      className="input"
                      title="Diastolic blood pressure"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="label">Respiratory Rate</label>
                    <input
                      type="number"
                      value={preVitals.respiratoryRate || ''}
                      onChange={(e) => setPreVitals({ ...preVitals, respiratoryRate: readVitalInput(e.target.value) })}
                      className="input"
                      title="Respiratory rate"
                    />
                  </div>
                  <div>
                    <label className="label">SpO2 (%)</label>
                    <input
                      type="number"
                      value={preVitals.oxygenSaturation || ''}
                      onChange={(e) => setPreVitals({ ...preVitals, oxygenSaturation: readVitalInput(e.target.value) })}
                      className="input"
                      title="Oxygen saturation"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
                <button
                  onClick={() => setShowVitalsModal(false)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    if (missingBaselineVitals(preVitals as BaselineVitalsDraft).length === 5) {
                      toast.error('Enter at least one measured reading.');
                      return;
                    }
                    try {
                      // Append the reading (only the boxes filled) to the saved record,
                      // read fresh so a reading from another device is kept.
                      const current = await db.bloodTransfusions.get(selectedTransfusionForVitals.id);
                      if (!current) throw new Error('Transfusion record not found');
                      const changes = addMonitoringVitals(current, preVitals, new Date());
                      if (!changes) {
                        toast.error('Enter at least one measured reading.');
                        return;
                      }
                      await saveTransfusionChanges(current.id, changes);
                      
                      toast.success('Vitals recorded successfully');
                      setShowVitalsModal(false);
                      setSelectedTransfusionForVitals(null);
                    } catch (error) {
                      console.error('Error recording vitals:', error);
                      toast.error('Failed to record vitals');
                    }
                  }}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                >
                  Save Vitals
                </button>
              </div>
            </div>
        )}
      </Sheet>

      {/* Create Digital Monitoring Chart Modal */}
      <Sheet open={showCreateDigitalChartModal} onClose={() => setShowCreateDigitalChartModal(false)} label="New Digital Monitoring Chart" size="md">
        {() => (
            <div>
              <div className="flex items-center justify-between p-4 border-b bg-purple-50">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <BarChart3 className="text-purple-600" />
                  New Digital Monitoring Chart
                </h2>
                <button onClick={() => setShowCreateDigitalChartModal(false)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg">
                  <p className="text-sm text-purple-800">
                    Create a digital monitoring chart to record vital signs directly in the app with real-time graphs and PDF export.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Patient *</label>
                  <PatientSelector
                    value={digitalChartPatientId}
                    onChange={(patientId) => setDigitalChartPatientId(patientId || '')}
                    placeholder="Search patient for digital monitoring chart..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Blood Product Type *</label>
                  <select
                    value={digitalChartProductType}
                    onChange={(e) => setDigitalChartProductType(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                    title="Select blood product type"
                  >
                    <option value="">Select product type</option>
                    <option value="Packed Red Blood Cells (PRBC)">Packed Red Blood Cells (PRBC)</option>
                    <option value="Fresh Frozen Plasma (FFP)">Fresh Frozen Plasma (FFP)</option>
                    <option value="Platelets">Platelets</option>
                    <option value="Cryoprecipitate">Cryoprecipitate</option>
                    <option value="Whole Blood">Whole Blood</option>
                    <option value="Albumin">Albumin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Unit/Bag Number</label>
                  <input
                    type="text"
                    value={digitalChartUnitNumber}
                    onChange={(e) => setDigitalChartUnitNumber(e.target.value)}
                    placeholder="e.g., UNIT-12345"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Ward/Bed</label>
                  <input
                    type="text"
                    value={digitalChartWardBed}
                    onChange={(e) => setDigitalChartWardBed(e.target.value)}
                    placeholder="e.g., Ward A, Bed 5"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 p-4 border-t bg-gray-50">
                <button
                  onClick={() => setShowCreateDigitalChartModal(false)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateDigitalChart}
                  disabled={!digitalChartPatientId || !digitalChartProductType}
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50"
                >
                  Create & Start Monitoring
                </button>
              </div>
            </div>
        )}
      </Sheet>

      {/* Digital Chart View with Graphs */}
      {showDigitalChartView && selectedDigitalChart && (
        <TransfusionMonitoringChartView
          chart={selectedDigitalChart}
          onAddEntry={handleAddMonitoringEntry}
          onCompleteChart={handleCompleteDigitalChart}
          onClose={() => {
            setShowDigitalChartView(false);
            setSelectedDigitalChart(null);
          }}
        />
      )}
    </div>
  );
}
