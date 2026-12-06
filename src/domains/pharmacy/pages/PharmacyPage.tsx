import React, { useState, useMemo, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  Pill,
  Search,
  Clock,
  CheckCircle,
  AlertTriangle,
  User,
  X,
  Save,
  Trash2,
  Info,
  AlertCircle,
  Activity,
  MessageCircle,
  Download,
  Share2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { syncRecord } from '../../../services/cloudSyncService';
import { format } from 'date-fns';
import { getPrescriptionPDFDoc, getDispensingSlipPDFDoc, type PrescriptionPDFOptions, type DispensingSlipPDFOptions } from '../../../utils/prescriptionPdfGenerator';
import { downloadDrugInformationPDF } from '../../../utils/drugInformationPdfGenerator';
import { createSimpleThermalPDF } from '../../../utils/thermalPdfGenerator';
import { ExportButtonWithModal } from '../../../components/common/ExportOptionsModal';
import ClinicalCommentsSection from '../../../components/clinical/ClinicalCommentsSection';
import type { Prescription, Medication, MedicationRoute } from '../../../types';
import { PatientSelector } from '../../../components/patient';
import { usePatientMap } from '../../../services/patientHooks';
import { getGFRForPatient, type GFRResult } from '../../../services/gfrCalculationService';
import { getDrugDosingRecommendation, type RenalDosingResult } from '../../../services/renalDosingService';
import MedicationTypeahead from '../../../components/pharmacy/MedicationTypeahead';
import PatientOrdersReview from '../../../components/clinical/PatientOrdersReview';
import type { BNFMedication } from '../../../data/bnfMedicationDatabase';
import { Sheet } from '../../../components/motion';
// The drug catalogue, its categories, the routes and the quantity calculation are shared with the patient's Medications tab.
import { medicationDatabase, calculateQuantity, PRESCRIPTION_ROUTES } from '../../../data/prescribingCatalogue';
// Dose suggestions from the patient's age and weight: the same engine as the Medications tab.
import { dailyDoseWarning, drugRecord, routeLabel, suggestDose, type DoseSuggestion } from '../../../data/dosing';
import { patientFacts } from '../../medications/autofill';
import { dispensableLines, isWithdrawn, withdrawnText } from '../../medications/withdrawal';
// Allergies and drug reactions (same drug or a related one) and the tracked override of a warning: the shared engine.
import { relatedReactionWarnings } from '../../medications/reactionAlerts';
import { MIN_REASON, missingReasons, needsOverride, overrideText, overridesFor, prescribeSafety, reasonOk } from '../../medications/prescribe';
import { usePrescribingSafety } from '../../medications/safety/usePrescribingSafety';
import PrescribingSafetyGate from '../../medications/safety/components/PrescribingSafetyGate';
import { DrugSafetyChip } from '../../medications/safety/components/DrugSafetyBadges';
import { isScreenFlag, mergeScreenFlags, screenFlags } from '../../medications/safety/drugRules';
import { confirmNote } from '../../medications/safety/gate';
import { prescribingAlertsText } from '../../medications/safety/safetyItems';
import { patientLines } from '../../medications/lines';
import { loadMedContext, type MedContext } from '../../mdt/service';
import { actorOf } from '../../clinical/services/clerkingService';
import type { SafetyFlag } from '../../mdt/records';
// Consumable requests (cannulas, giving sets, dressings...) and lines the patient is buying outside.
import ConsumablesQueue from '../components/ConsumablesQueue';
import { toDispenseCount } from '../../consumables/requests';
import { isBuyingOutside } from '../../medications/sourcing';
import { patientFullName } from '../../../utils/patientName';
// Category quick-pick: the drugs of the chosen category, filled for this patient's age and weight (shared dosing engine).
import { bnfCategoryOptions, chipDoseText, drugsInBnfCategory, groupBySubcategory, lineDoseBasis, NO_CHILD_DOSE, patientDosingLine, pdfWeightText, quickPickFill, startRoute, type QuickPickFill } from '../categoryQuickPick';
import { harmonisationBasis } from '../../mdt/currentMeds';
import { sharePDFOnWhatsApp } from '../../../utils/whatsappShareUtils';

/** A line's instructions on the prescription PDFs, with any warning prescribed through and its reason. */
const pdfInstructions = (med: Medication) => [med.instructions, ...(med.safetyOverrides ?? []).map(o => `Prescribed despite: ${o.message} Reason: ${o.reason} (${o.byName || 'prescriber'})`)].filter(Boolean).join(' | ') || undefined;

const routes = PRESCRIPTION_ROUTES;

const prescriptionSchema = z.object({
  patientId: z.string().min(1, 'Patient is required'),
  notes: z.string().optional(),
});

type PrescriptionFormData = z.infer<typeof prescriptionSchema>;

interface MedicationEntry {
  id: string;
  category: string;
  name: string;
  genericName: string;
  dosage: string;
  frequency: string;
  route: MedicationRoute;
  duration: string;
  quantity: number;
  instructions: string;
  // BNF medication reference
  bnfMedication?: BNFMedication | null;
  /** How the suggested dose was worked out, kept while the dose is the suggested one (printed on the PDF). */
  doseBasis?: string;
  dosingWeightKg?: number;
}

export default function PharmacyPage() {
  const { user } = useAuth();
  const [showModal, setShowModal] = useState(false);
  // Prescriptions or consumables: both queues come to the in-hospital pharmacy.
  const [view, setView] = useState<'prescriptions' | 'consumables'>('prescriptions');
  const consumableRequests = useLiveQuery(() => db.consumableRequests.where('status').anyOf('pending', 'partially_dispensed').toArray(), []);
  const consumablesToDispense = useMemo(() => toDispenseCount(consumableRequests ?? []), [consumableRequests]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [medications, setMedications] = useState<MedicationEntry[]>([]);
  const [expandedPrescriptionId, setExpandedPrescriptionId] = useState<string | null>(null);
  const [currentMed, setCurrentMed] = useState<Partial<MedicationEntry>>({
    category: '',
    route: 'oral',
    quantity: 1,
  });
  // Track selected BNF medication from typeahead
  const [selectedBNFMed, setSelectedBNFMed] = useState<BNFMedication | null>(null);
  const [medicationSearchValue, setMedicationSearchValue] = useState('');
  // The safety checks of the shared engine on the lines added, and the typed reason for each warning prescribed through.
  const [medCtx, setMedCtx] = useState<MedContext | null>(null);
  const [overrideReasons, setOverrideReasons] = useState<Record<string, string>>({});
  // Category quick-pick: the category chosen in "Filter by Category", a search within it, and the fill of the drug picked.
  const [quickCategory, setQuickCategory] = useState('');
  const [quickFilter, setQuickFilter] = useState('');
  const [pickFill, setPickFill] = useState<QuickPickFill | null>(null);
  // The prescription just created: Download PDF / Share.
  const [createdRx, setCreatedRx] = useState<Prescription | null>(null);
  useEffect(() => {
    if (!showModal) { setQuickCategory(''); setQuickFilter(''); setPickFill(null); }
  }, [showModal]);

  const prescriptions = useLiveQuery(() => db.prescriptions.orderBy('prescribedAt').reverse().toArray(), []);
  
  // Use the new patient map hook for efficient lookups
  const patientMap = usePatientMap();

  // ?patientId= (the patient page's "Pharmacy" quick action): this patient's prescriptions and consumables only.
  const [searchParams, setSearchParams] = useSearchParams();
  const patientFilter = searchParams.get('patientId') || '';
  const filterPatient = patientFilter ? patientMap.get(patientFilter) : undefined;
  const showAllPatients = () => { const next = new URLSearchParams(searchParams); next.delete('patientId'); setSearchParams(next, { replace: true }); };

  // Track selected patient's GFR for renal dosing
  const [patientGFR, setPatientGFR] = useState<GFRResult | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_renalDosingWarnings, _setRenalDosingWarnings] = useState<RenalDosingResult[]>([]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<PrescriptionFormData>({
    resolver: zodResolver(prescriptionSchema),
  });

  // Watch patientId to fetch GFR
  const selectedPatientId = watch('patientId');
  
  // Fetch patient GFR when patient is selected
  useEffect(() => {
    const fetchPatientGFR = async () => {
      if (!selectedPatientId) {
        setPatientGFR(null);
        return;
      }
      try {
        const gfr = await getGFRForPatient(selectedPatientId);
        setPatientGFR(gfr);
      } catch (error) {
        console.error('Error fetching patient GFR:', error);
        setPatientGFR(null);
      }
    };
    fetchPatientGFR();
  }, [selectedPatientId]);

  const availableMeds = useMemo(() => {
    if (!currentMed.category) return [];
    return medicationDatabase[currentMed.category as keyof typeof medicationDatabase] || [];
  }, [currentMed.category]);

  const selectedMedInfo = useMemo(() => {
    return availableMeds.find(m => m.name === currentMed.name);
  }, [availableMeds, currentMed.name]);

  // Get renal dosing recommendation for selected medication (using BNF med now)
  const currentRenalDosing = useMemo((): RenalDosingResult | null => {
    if (!selectedBNFMed || !patientGFR) return null;
    try {
      const drugName = selectedBNFMed.genericName || selectedBNFMed.name;
      return getDrugDosingRecommendation(drugName.toLowerCase().replace(/\s+/g, '_'), patientGFR.gfrCKDEPI);
    } catch {
      return null;
    }
  }, [selectedBNFMed, patientGFR]);

  const addMedication = () => {
    if (!currentMed.name || !currentMed.dosage || !currentMed.frequency || !currentMed.duration) {
      toast.error('Please fill in all medication fields');
      return;
    }

    const med: MedicationEntry = {
      id: uuidv4(),
      category: currentMed.category || 'others',
      name: currentMed.name,
      genericName: selectedBNFMed?.genericName || currentMed.genericName || currentMed.name,
      dosage: currentMed.dosage,
      frequency: currentMed.frequency,
      route: currentMed.route || 'oral',
      duration: currentMed.duration,
      quantity: currentMed.quantity || 1,
      instructions: currentMed.instructions || '',
      bnfMedication: selectedBNFMed,
    };
    // The dose basis only while the dose is still the suggested one.
    const fill = pickFill && pickFill.name === currentMed.name ? pickFill : null;
    const basis = lineDoseBasis(fill, med.dosage);
    if (basis) {
      med.doseBasis = basis;
      if (fill?.weightKg) med.dosingWeightKg = fill.weightKg;
    }

    setMedications([...medications, med]);
    // Reset form including typeahead
    setCurrentMed({
      category: '',
      route: 'oral',
      quantity: 1,
    });
    setSelectedBNFMed(null);
    setMedicationSearchValue('');
    setRxSuggestion(null);
    setPickFill(null);
    toast.success(`${med.name} added to prescription`);
  };

  const removeMedication = (id: string) => {
    setMedications(medications.filter(m => m.id !== id));
  };

  // The patient's drug reactions (confirmed and reported) and the safety context, for the warnings.
  const rxEvents = useLiveQuery(() => (selectedPatientId ? db.adverseEvents.where('patientId').equals(selectedPatientId).toArray() : []), [selectedPatientId]);
  const rxPatientAllergies = selectedPatientId ? patientMap.get(selectedPatientId)?.allergies ?? [] : [];
  const rxPrescriptions = useLiveQuery(() => (selectedPatientId ? db.prescriptions.where('patientId').equals(selectedPatientId).toArray() : []), [selectedPatientId]);
  useEffect(() => {
    let live = true;
    setMedCtx(null);
    if (selectedPatientId) loadMedContext(selectedPatientId).then(c => { if (live) setMedCtx(c); }).catch(() => undefined);
    return () => { live = false; };
  }, [selectedPatientId]);
  // The prescribing safety check (G6PD, sulphonamide allergy, peptic ulcer…): its findings join the safety checks.
  const rxSafety = usePrescribingSafety(selectedPatientId, medications.map(m => ({ key: `new:${m.id}`, name: m.name, route: m.route })));
  const rxScreenByKey = useMemo(() => new Map(rxSafety.result.meds.map(m => [m.key, m])), [rxSafety.result]);
  const rxFlags: SafetyFlag[] = useMemo(() => mergeScreenFlags(medCtx ? prescribeSafety(
    medications.map(m => ({ id: m.id, category: m.category, name: m.name, genericName: m.genericName, dosage: m.dosage, frequency: m.frequency, route: m.route, duration: m.duration, quantity: m.quantity, instructions: m.instructions })),
    patientLines(rxPrescriptions ?? []).active, medCtx.basis,
  ) : [], screenFlags(rxSafety.result)), [medCtx, medications, rxPrescriptions, rxSafety.result]);
  const rxUnackedCautions = rxFlags.filter(f => isScreenFlag(f) && f.severity === 'caution' && !rxSafety.acknowledged.has(f.id));
  const pickedWarnings = currentMed.name ? relatedReactionWarnings(currentMed.name, { allergies: rxPatientAllergies, events: rxEvents ?? [] }) : [];

  // The dose suggestion from the shared dosing data (data/dosing), as on the patient's Medications tab.
  const [rxSuggestion, setRxSuggestion] = useState<DoseSuggestion | null>(null);
  /**
   * The line with the suggestion for its drug and route written in. A field
   * the prescriber changed from the previous suggestion is kept.
   */
  const withSuggestion = (base: Partial<MedicationEntry>, prev: DoseSuggestion | null): Partial<MedicationEntry> => {
    const r = drugRecord(base.name, base.genericName);
    if (!r || !medCtx || !base.route || !r.routes.some(x => x.route === base.route)) { setRxSuggestion(null); return base; }
    const sug = suggestDose(r, base.route, patientFacts(medCtx.basis));
    setRxSuggestion(sug);
    const typed = (cur?: string, before?: string) => !!cur && cur !== before;
    const out = { ...base };
    if (sug.dose && !typed(base.dosage, prev?.dose)) out.dosage = sug.dose;
    if (sug.frequency && !typed(base.frequency, prev?.frequency)) out.frequency = sug.frequency;
    if (sug.duration && !typed(base.duration, prev?.duration)) out.duration = sug.duration;
    if (sug.instructions && !typed(base.instructions, prev?.instructions)) out.instructions = sug.instructions;
    const q = calculateQuantity(out.frequency || '', out.duration || '');
    return q > 0 ? { ...out, quantity: q } : out;
  };
  const changeRoute = (route: MedicationRoute) => {
    setCurrentMed(withSuggestion({ ...currentMed, route }, rxSuggestion));
    if (selectedBNFMed && medCtx) setPickFill(quickPickFill(selectedBNFMed, patientFacts(medCtx.basis), { route }));
  };
  // This patient's age, weight and eGFR, for the doses.
  const rxFacts = useMemo(() => patientFacts(medCtx?.basis), [medCtx]);
  /**
   * A drug picked from the category list or the search: the line filled with
   * the drug, dose, how often, route, duration and quantity for this patient
   * (every field stays editable). Without a patient yet, only the drug and route.
   */
  const pickMedication = (med: BNFMedication & { categoryId?: string }) => {
    setSelectedBNFMed(med);
    setMedicationSearchValue(med.name);
    const category = med.categoryId || '';
    if (!medCtx) {
      setPickFill(null);
      setRxSuggestion(null);
      setCurrentMed({ ...currentMed, name: med.name, genericName: med.genericName, category, dosage: '', frequency: '', duration: '', instructions: med.specialInstructions || '', route: startRoute(med), quantity: 1 });
      return;
    }
    const f = quickPickFill(med, rxFacts);
    setPickFill(f);
    setRxSuggestion(f.suggestion);
    setCurrentMed({ ...currentMed, name: f.name, genericName: f.genericName, category, dosage: f.dosage, frequency: f.frequency, duration: f.duration, instructions: f.instructions, route: f.route, quantity: f.quantity });
  };
  const quickCategoryLabel = useMemo(() => bnfCategoryOptions().find(c => c.value === quickCategory)?.label ?? '', [quickCategory]);
  const quickDrugs = useMemo(() => (quickCategory ? drugsInBnfCategory(quickCategory, quickFilter) : []), [quickCategory, quickFilter]);
  const quickGroups = useMemo(() => groupBySubcategory(quickDrugs), [quickDrugs]);
  // Each chip's dose for this patient (shown on the chip).
  const quickFills = useMemo(() => {
    const m = new Map<string, QuickPickFill>();
    if (medCtx) for (const d of quickDrugs) m.set(d.name, quickPickFill(d, rxFacts));
    return m;
  }, [quickDrugs, rxFacts, medCtx]);
  const rxDaily = useMemo(() => {
    const r = drugRecord(currentMed.name, currentMed.genericName);
    if (!r || !medCtx || !currentMed.dosage || !currentMed.frequency || !currentMed.route) return null;
    return dailyDoseWarning(currentMed.dosage, currentMed.frequency, r, currentMed.route, patientFacts(medCtx.basis));
  }, [currentMed.name, currentMed.genericName, currentMed.dosage, currentMed.frequency, currentMed.route, medCtx]);

  const filteredPrescriptions = useMemo(() => {
    if (!prescriptions) return [];
    return prescriptions.filter((rx) => {
      if (patientFilter && rx.patientId !== patientFilter) return false;
      const patient = patientMap.get(rx.patientId);
      const matchesSearch = searchQuery === '' ||
        (patient && patientFullName(patient).toLowerCase().includes(searchQuery.toLowerCase()));
      const matchesStatus = statusFilter === 'all' || rx.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [prescriptions, searchQuery, statusFilter, patientMap, patientFilter]);

  const onSubmit = async (data: PrescriptionFormData) => {
    if (!user || medications.length === 0) {
      toast.error('Please add at least one medication');
      return;
    }
    // The prescribing safety check answered and confirmed in this session.
    if (rxSafety.checkProblems.length) {
      toast.error(rxSafety.checkProblems[0]);
      return;
    }
    // Never refused outright: a warning needs the prescriber's typed reason, kept on the line.
    if (missingReasons(rxFlags, overrideReasons).length) {
      toast.error(`Type the reason for each safety warning you prescribe through (at least ${MIN_REASON} characters)`);
      return;
    }
    if (rxUnackedCautions.length) {
      toast.error('Tick each prescribing safety caution to acknowledge it');
      return;
    }

    try {
      const now = new Date();
      const meds: Medication[] = medications.map(med => ({
        ...(() => { const o = overridesFor(`new:${med.id}`, rxFlags, overrideReasons, actorOf(user), now); return o.length ? { safetyOverrides: o } : {}; })(),
        id: med.id,
        name: med.name,
        genericName: med.genericName,
        dosage: med.dosage,
        frequency: med.frequency,
        route: med.route,
        duration: med.duration,
        quantity: med.quantity,
        instructions: med.instructions,
        isDispensed: false,
        ...(med.doseBasis ? { doseBasis: med.doseBasis } : {}),
        ...(med.dosingWeightKg ? { dosingWeightKg: med.dosingWeightKg } : {}),
      }));

      const prescription: Prescription = {
        id: uuidv4(),
        patientId: data.patientId,
        hospitalId: user.hospitalId || 'hospital-1',
        medications: meds,
        status: 'pending',
        prescribedBy: user.id,
        prescribedAt: new Date(),
        notes: [data.notes?.trim(), confirmNote(rxSafety.alerts.filter(a => !a.uncertain).map(a => a.text))].filter(Boolean).join('\n'),
      };

      await db.prescriptions.add(prescription);
      await syncRecord('prescriptions', prescription as unknown as Record<string, unknown>);
      toast.success('Prescription created successfully!');
      setShowModal(false);
      setCreatedRx(prescription);
      setMedications([]);
      rxSafety.reset();
      reset();
    } catch (error) {
      console.error('Error creating prescription:', error);
      toast.error('Failed to create prescription');
    }
  };

  const getStatusBadge = (status: Prescription['status']) => {
    switch (status) {
      case 'pending':
        return <span className="badge badge-warning"><Clock size={12} /> Pending</span>;
      case 'dispensed':
        return <span className="badge badge-success"><CheckCircle size={12} /> Dispensed</span>;
      case 'partially_dispensed':
        return <span className="badge badge-info"><AlertTriangle size={12} /> Partial</span>;
      case 'cancelled':
        return <span className="badge badge-danger"><X size={12} /> Cancelled</span>;
      default:
        return null;
    }
  };

  // Generate PDF options for a prescription
  const getPrescriptionPDFOptions = async (prescription: Prescription): Promise<PrescriptionPDFOptions> => {
    const patient = patientMap.get(prescription.patientId);
    if (!patient) throw new Error('Patient information not found');
    
    const prescriber = await db.users.get(prescription.prescribedBy);
    // The weight the doses used, else the latest recorded at the time of prescribing.
    const vitals = await db.vitalSigns.where('patientId').equals(patient.id).toArray();
    const latest = harmonisationBasis({ patient, vitals: vitals.filter(v => new Date(v.recordedAt).getTime() <= new Date(prescription.prescribedAt).getTime()), now: new Date(prescription.prescribedAt) });
    
    return {
      prescriptionId: prescription.id,
      prescribedDate: new Date(prescription.prescribedAt),
      weightText: pdfWeightText(dispensableLines(prescription), latest),
      patient: {
        name: patientFullName(patient),
        hospitalNumber: patient.hospitalNumber,
        age: patient.dateOfBirth ? Math.floor((Date.now() - new Date(patient.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000)) : undefined,
        gender: patient.gender,
        phone: patient.phone,
        address: patient.address,
      },
      hospitalName: 'AstroHEALTH Innovations in Healthcare',
      hospitalPhone: '+234 902 872 4839',
      hospitalEmail: 'info.astrohealth@gmail.com',
      prescribedBy: prescriber ? `${prescriber.firstName} ${prescriber.lastName}` : 'Unknown',
      prescriberTitle: prescriber?.role || 'Doctor',
      medications: dispensableLines(prescription).map(med => ({
        name: med.name,
        genericName: med.genericName,
        dosage: med.dosage,
        frequency: med.frequency,
        route: med.route,
        duration: med.duration,
        quantity: med.quantity,
        instructions: pdfInstructions(med),
        isDispensed: med.isDispensed,
        doseBasis: med.doseBasis,
      })),
      status: prescription.status,
      notes: prescription.notes,
      prescribingAlerts: prescribingAlertsText(patient) || undefined,
    };
  };

  // Generate dispensing slip PDF options
  const getDispensingSlipPDFOptions = async (prescription: Prescription): Promise<DispensingSlipPDFOptions> => {
    const patient = patientMap.get(prescription.patientId);
    if (!patient) throw new Error('Patient information not found');
    
    const prescriber = await db.users.get(prescription.prescribedBy);
    
    return {
      prescriptionId: prescription.id,
      prescribedDate: new Date(prescription.prescribedAt),
      patient: {
        name: patientFullName(patient),
        hospitalNumber: patient.hospitalNumber,
      },
      hospitalName: 'AstroHEALTH Innovations in Healthcare',
      prescribedBy: prescriber ? `${prescriber.firstName} ${prescriber.lastName}` : 'Unknown',
      medications: dispensableLines(prescription).map(med => ({
        name: med.name,
        genericName: med.genericName,
        dosage: med.dosage,
        frequency: med.frequency,
        route: med.route,
        duration: med.duration,
        quantity: med.quantity,
        instructions: pdfInstructions(med),
        isDispensed: med.isDispensed,
      })),
      status: prescription.status,
      dispensedBy: user ? `${user.firstName} ${user.lastName}` : undefined,
      dispensedAt: prescription.dispensedAt ? new Date(prescription.dispensedAt) : undefined,
    };
  };

  // Generate thermal PDF for prescription
  const generatePrescriptionThermalPDF = async (prescription: Prescription) => {
    const patient = patientMap.get(prescription.patientId);
    if (!patient) throw new Error('Patient information not found');
    
    const prescriber = await db.users.get(prescription.prescribedBy);
    const prescriberName = prescriber ? `${prescriber.firstName} ${prescriber.lastName}` : 'Unknown';
    
    const items: { label: string; value: string }[] = [
      { label: 'Rx #', value: prescription.id.slice(0, 8).toUpperCase() },
      { label: 'Date', value: format(new Date(prescription.prescribedAt), 'dd/MM/yyyy h:mm a') },
      { label: 'Prescriber', value: prescriberName },
      { label: 'Status', value: prescription.status.toUpperCase() },
      { label: '---', value: '---' }, // Divider
    ];
    
    // Add medications - each medication on separate lines to avoid overlap
    dispensableLines(prescription).forEach((med, idx) => {
      // Medication name on its own line
      items.push({
        label: `${idx + 1}.`,
        value: med.name
      });
      // Dosage details on next line (indented)
      items.push({
        label: '',
        value: `  ${med.dosage} ${med.frequency}`
      });
      // Duration and quantity on another line
      items.push({
        label: '',
        value: `  x${med.duration} | Qty: ${med.quantity}`
      });
      // A warning prescribed through, with the reason and the prescriber.
      for (const o of med.safetyOverrides ?? []) items.push({ label: '', value: `  ! Despite: ${o.message} Reason: ${o.reason} (${o.byName || 'prescriber'})` });
    });
    
    return createSimpleThermalPDF({
      title: 'PRESCRIPTION',
      subtitle: patientFullName(patient),
      patientName: patientFullName(patient),
      patientId: patient.hospitalNumber,
      date: new Date(prescription.prescribedAt),
      items,
    });
  };

  // Generate thermal PDF for dispensing slip
  const generateDispensingThermalPDF = async (prescription: Prescription) => {
    const patient = patientMap.get(prescription.patientId);
    if (!patient) throw new Error('Patient information not found');
    
    const items: { label: string; value: string }[] = [
      { label: 'Rx #', value: prescription.id.slice(0, 8).toUpperCase() },
      { label: 'Date', value: format(new Date(prescription.prescribedAt), 'dd/MM/yyyy') },
      { label: '---', value: '---' }, // Divider
    ];
    
    dispensableLines(prescription).forEach((med, idx) => {
      const dispensedMark = med.isDispensed ? '✓ DISPENSED' : '☐ PENDING';
      // Medication name on its own line
      items.push({
        label: `${idx + 1}.`,
        value: med.name
      });
      // Quantity and status on next line
      items.push({
        label: '',
        value: `  Qty: ${med.quantity} | ${dispensedMark}`
      });
    });
    
    const dispenserName = user ? `${user.firstName} ${user.lastName}` : undefined;
    
    return createSimpleThermalPDF({
      title: 'DISPENSING SLIP',
      subtitle: patientFullName(patient),
      patientName: patientFullName(patient),
      patientId: patient.hospitalNumber,
      date: new Date(prescription.prescribedAt),
      items,
      preparedBy: dispenserName,
    });
  };

  /** The prescription's A4 PDF and its file name. */
  const prescriptionPDF = async (prescription: Prescription) => {
    const doc = getPrescriptionPDFDoc(await getPrescriptionPDFOptions(prescription));
    const first = patientMap.get(prescription.patientId)?.firstName || 'Patient';
    return { doc, fileName: `Prescription_${first}_${format(new Date(prescription.prescribedAt), 'yyyyMMdd_HHmm')}.pdf` };
  };
  const downloadPrescriptionPDF = async (prescription: Prescription) => {
    try {
      const { doc, fileName } = await prescriptionPDF(prescription);
      doc.save(fileName);
    } catch (error) {
      console.error('Error creating prescription PDF:', error);
      toast.error('Could not create the prescription PDF');
    }
  };
  /** Shares the PDF file (the phone's share sheet: WhatsApp, email...); where that is not supported, opens it to download. */
  const sharePrescriptionPDF = async (prescription: Prescription) => {
    try {
      const { doc, fileName } = await prescriptionPDF(prescription);
      await sharePDFOnWhatsApp(doc.output('blob'), fileName);
    } catch (error) {
      console.error('Error sharing prescription PDF:', error);
      toast.error('Could not share the prescription PDF');
    }
  };

  const handleExportDrugInformation = async (prescription: Prescription) => {
    const patient = patientMap.get(prescription.patientId);
    if (!patient) {
      toast.error('Patient information not found');
      return;
    }

    try {
      const prescriber = await db.users.get(prescription.prescribedBy);
      
      // Build comprehensive drug information data
      await downloadDrugInformationPDF({
        patientName: patientFullName(patient),
        hospitalNumber: patient.hospitalNumber,
        hospitalName: 'AstroHEALTH Innovations in Healthcare',
        prescribedBy: prescriber ? `${prescriber.firstName} ${prescriber.lastName}` : 'Unknown',
        prescriptionDate: new Date(prescription.prescribedAt),
        medications: dispensableLines(prescription).map(med => ({
          genericName: (med.genericName || med.name) as string,
          brandName: med.name,
          dosage: med.dosage,
          route: med.route,
          frequency: med.frequency,
          duration: med.duration || 'As directed',
          indication: med.instructions || 'As prescribed by your doctor',
          
          // Common side effects based on medication category
          commonSideEffects: getCommonSideEffects(med.name),
          
          // Serious side effects that require immediate medical attention
          seriousSideEffects: getSeriousSideEffects(med.name),
          
          // Warnings and precautions
          warnings: getWarnings(med.name),
          precautions: getPrecautions(med.name),
          contraindications: getContraindications(med.name),
          
          // Drug and food interactions
          drugInteractions: getDrugInteractions(med.name),
          foodInteractions: getFoodInteractions(med.name),
          
          // Patient instructions
          howToTake: getHowToTake(med.route, med.name),
          whatToAvoid: getWhatToAvoid(med.name),
          whenToSeekHelp: getWhenToSeekHelp(med.name),
          
          // Storage instructions
          storage: getStorageInstructions(med.name),
          
          // Refill guidelines
          refillGuidelines: [
            'Do not refill without consulting your doctor',
            'Schedule follow-up before medication runs out',
            'Report any side effects to your healthcare provider',
            'Bring empty containers to your appointment',
          ],
        })),
      });

      toast.success('Drug information sheet downloaded successfully');
    } catch (error) {
      console.error('Error generating drug information PDF:', error);
      toast.error('Failed to generate drug information sheet');
    }
  };

  // Helper functions for drug information
  const getCommonSideEffects = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    
    if (lowerName.includes('paracetamol') || lowerName.includes('acetaminophen')) {
      return ['Mild nausea', 'Stomach upset (rare)'];
    } else if (lowerName.includes('ibuprofen') || lowerName.includes('diclofenac')) {
      return ['Stomach upset', 'Heartburn', 'Nausea', 'Dizziness', 'Headache'];
    } else if (lowerName.includes('tramadol')) {
      return ['Dizziness', 'Drowsiness', 'Nausea', 'Constipation', 'Headache', 'Dry mouth'];
    } else if (lowerName.includes('morphine')) {
      return ['Drowsiness', 'Constipation', 'Nausea', 'Vomiting', 'Dizziness'];
    } else if (lowerName.includes('amoxicillin') || lowerName.includes('clavulanate')) {
      return ['Diarrhea', 'Nausea', 'Skin rash', 'Stomach upset'];
    } else if (lowerName.includes('ceftriaxone') || lowerName.includes('cefuroxime')) {
      return ['Diarrhea', 'Nausea', 'Injection site reactions', 'Headache'];
    } else if (lowerName.includes('ciprofloxacin')) {
      return ['Nausea', 'Diarrhea', 'Dizziness', 'Headache', 'Trouble sleeping'];
    } else if (lowerName.includes('metronidazole')) {
      return ['Metallic taste', 'Nausea', 'Loss of appetite', 'Headache'];
    } else if (lowerName.includes('gentamicin')) {
      return ['Injection site pain', 'Nausea', 'Vomiting'];
    } else if (lowerName.includes('azithromycin')) {
      return ['Diarrhea', 'Nausea', 'Abdominal pain', 'Headache'];
    } else if (lowerName.includes('prednisolone') || lowerName.includes('dexamethasone')) {
      return ['Increased appetite', 'Weight gain', 'Mood changes', 'Insomnia', 'Indigestion'];
    } else if (lowerName.includes('omeprazole') || lowerName.includes('pantoprazole')) {
      return ['Headache', 'Nausea', 'Diarrhea', 'Abdominal pain'];
    } else if (lowerName.includes('metoclopramide')) {
      return ['Drowsiness', 'Fatigue', 'Restlessness'];
    } else if (lowerName.includes('ondansetron')) {
      return ['Headache', 'Constipation', 'Dizziness'];
    } else if (lowerName.includes('enoxaparin') || lowerName.includes('heparin')) {
      return ['Injection site reactions', 'Easy bruising', 'Minor bleeding'];
    } else if (lowerName.includes('warfarin')) {
      return ['Easy bruising', 'Minor bleeding from gums or nose'];
    }
    
    return ['Nausea', 'Headache', 'Dizziness', 'Stomach upset'];
  };

  const getSeriousSideEffects = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    
    if (lowerName.includes('paracetamol') || lowerName.includes('acetaminophen')) {
      return [
        'Severe skin reactions (rash, blistering)',
        'Yellowing of skin or eyes (jaundice)',
        'Dark urine or pale stools',
        'Severe abdominal pain',
      ];
    } else if (lowerName.includes('ibuprofen') || lowerName.includes('diclofenac')) {
      return [
        'Severe stomach pain or black/tarry stools',
        'Chest pain or difficulty breathing',
        'Severe allergic reaction (swelling, difficulty breathing)',
        'Unusual bleeding or bruising',
      ];
    } else if (lowerName.includes('tramadol') || lowerName.includes('morphine')) {
      return [
        'Slow or difficult breathing',
        'Severe drowsiness or confusion',
        'Seizures',
        'Severe allergic reaction',
      ];
    } else if (lowerName.includes('amoxicillin') || lowerName.includes('clavulanate') || lowerName.includes('ceftriaxone')) {
      return [
        'Severe allergic reaction (difficulty breathing, swelling)',
        'Severe diarrhea or bloody stools',
        'Severe skin rash or blistering',
        'Yellowing of skin or eyes',
      ];
    } else if (lowerName.includes('ciprofloxacin')) {
      return [
        'Tendon pain or swelling',
        'Severe joint or muscle pain',
        'Irregular heartbeat',
        'Severe allergic reaction',
        'Confusion or mood changes',
      ];
    } else if (lowerName.includes('metronidazole')) {
      return [
        'Numbness or tingling in hands/feet',
        'Seizures',
        'Severe dizziness',
        'Unusual weakness',
      ];
    } else if (lowerName.includes('gentamicin')) {
      return [
        'Hearing loss or ringing in ears',
        'Dizziness or balance problems',
        'Decreased urination',
        'Severe allergic reaction',
      ];
    } else if (lowerName.includes('prednisolone') || lowerName.includes('dexamethasone') || lowerName.includes('hydrocortisone')) {
      return [
        'Severe mood changes or depression',
        'Vision problems',
        'Severe swelling',
        'Unusual weight gain',
        'Signs of infection (fever, persistent sore throat)',
      ];
    } else if (lowerName.includes('warfarin') || lowerName.includes('enoxaparin') || lowerName.includes('heparin')) {
      return [
        'Severe bleeding (coughing blood, vomit that looks like coffee grounds)',
        'Severe headache or dizziness',
        'Black or bloody stools',
        'Unusual bruising or prolonged bleeding',
      ];
    }
    
    return [
      'Severe allergic reaction (difficulty breathing, swelling)',
      'Severe skin rash or blistering',
      'Unusual bleeding or bruising',
      'Severe dizziness or fainting',
    ];
  };

  const getWarnings = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    
    if (lowerName.includes('paracetamol')) {
      return ['Do not exceed 4g (4000mg) in 24 hours', 'Overdose can cause severe liver damage'];
    } else if (lowerName.includes('ibuprofen') || lowerName.includes('diclofenac')) {
      return ['May increase risk of heart attack or stroke', 'Can cause stomach ulcers', 'Not recommended in late pregnancy'];
    } else if (lowerName.includes('tramadol') || lowerName.includes('morphine')) {
      return ['Risk of addiction and dependence', 'Can cause drowsiness - do not drive', 'May cause constipation'];
    } else if (lowerName.includes('warfarin')) {
      return ['Regular blood tests required', 'Many drug and food interactions', 'Increased bleeding risk'];
    } else if (lowerName.includes('metronidazole')) {
      return ['AVOID ALCOHOL - causes severe reaction', 'Complete full course'];
    } else if (lowerName.includes('ciprofloxacin')) {
      return ['May cause tendon damage', 'Avoid excessive sun exposure', 'Can affect blood sugar in diabetics'];
    } else if (lowerName.includes('prednisolone') || lowerName.includes('dexamethasone')) {
      return ['Do not stop suddenly', 'May mask signs of infection', 'Can affect blood sugar'];
    }
    
    return ['Take exactly as prescribed', 'Do not share with others', 'Store safely away from children'];
  };

  const getPrecautions = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    
    const precautions: string[] = [];
    
    if (lowerName.includes('ibuprofen') || lowerName.includes('diclofenac')) {
      precautions.push('Take with food to reduce stomach upset', 'Inform doctor if you have kidney problems');
    }
    
    if (lowerName.includes('tramadol') || lowerName.includes('morphine')) {
      precautions.push('Do not drive or operate machinery', 'Avoid alcohol');
    }
    
    if (lowerName.includes('antibiotic') || lowerName.includes('cillin') || lowerName.includes('mycin')) {
      precautions.push('Complete the full course', 'Take at evenly spaced intervals');
    }
    
    if (lowerName.includes('warfarin')) {
      precautions.push('Maintain consistent vitamin K intake', 'Inform all healthcare providers');
    }
    
    if (precautions.length === 0) {
      precautions.push('Inform doctor of all medications you are taking', 'Report any unusual symptoms');
    }
    
    return precautions;
  };

  const getContraindications = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    
    if (lowerName.includes('ibuprofen') || lowerName.includes('diclofenac')) {
      return ['History of stomach ulcers', 'Severe heart failure', 'Severe kidney disease', 'Allergy to NSAIDs'];
    } else if (lowerName.includes('amoxicillin') || lowerName.includes('penicillin')) {
      return ['Allergy to penicillin antibiotics'];
    } else if (lowerName.includes('warfarin')) {
      return ['Active bleeding', 'Recent surgery', 'Severe liver disease'];
    }
    
    return ['Allergy to this medication', 'Pregnancy (consult doctor)', 'Breastfeeding (consult doctor)'];
  };

  const getDrugInteractions = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    
    if (lowerName.includes('warfarin')) {
      return ['Many antibiotics', 'NSAIDs (aspirin, ibuprofen)', 'Other blood thinners', 'Some vitamins'];
    } else if (lowerName.includes('metronidazole')) {
      return ['Warfarin', 'Lithium', 'Alcohol (severe reaction)'];
    } else if (lowerName.includes('ciprofloxacin')) {
      return ['Antacids', 'Iron supplements', 'Dairy products', 'Caffeine'];
    }
    
    return ['Inform doctor of ALL medications including over-the-counter drugs and supplements'];
  };

  const getFoodInteractions = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    
    if (lowerName.includes('ciprofloxacin')) {
      return ['Avoid taking with dairy products', 'Limit caffeine intake'];
    } else if (lowerName.includes('metronidazole')) {
      return ['AVOID ALCOHOL completely during treatment and for 48 hours after'];
    } else if (lowerName.includes('warfarin')) {
      return ['Maintain consistent intake of leafy green vegetables', 'Limit alcohol'];
    } else if (lowerName.includes('paracetamol')) {
      return ['Avoid excessive alcohol'];
    }
    
    return ['Can be taken with or without food unless otherwise directed'];
  };

  const getHowToTake = (route: string, medicationName: string): string[] => {
    const instructions: string[] = [];
    const lowerName = medicationName.toLowerCase();
    
    if (route === 'oral') {
      instructions.push('Swallow tablet/capsule whole with water');
      
      if (lowerName.includes('ibuprofen') || lowerName.includes('diclofenac')) {
        instructions.push('Take with food or milk to reduce stomach upset');
      }
      
      if (lowerName.includes('antibiotic') || lowerName.includes('cillin')) {
        instructions.push('Take at evenly spaced times (e.g., 8am, 4pm, 12am for 8-hourly)');
        instructions.push('Complete the full course even if you feel better');
      }
    } else if (route === 'intravenous' || route === 'intramuscular') {
      instructions.push('Will be administered by healthcare professional');
    } else if (route === 'subcutaneous') {
      instructions.push('Inject under the skin as demonstrated by your nurse');
      instructions.push('Rotate injection sites');
    } else if (route === 'topical') {
      instructions.push('Apply to clean, dry affected area');
      instructions.push('Wash hands before and after application');
    }
    
    return instructions;
  };

  const getWhatToAvoid = (medicationName: string): string[] => {
    const lowerName = medicationName.toLowerCase();
    const toAvoid: string[] = [];
    
    if (lowerName.includes('tramadol') || lowerName.includes('morphine')) {
      toAvoid.push('Do not drive or operate heavy machinery');
      toAvoid.push('Avoid alcohol');
    }
    
    if (lowerName.includes('metronidazole')) {
      toAvoid.push('STRICTLY AVOID ALCOHOL');
    }
    
    if (lowerName.includes('ibuprofen') || lowerName.includes('diclofenac')) {
      toAvoid.push('Avoid taking other NSAIDs simultaneously');
    }
    
    if (lowerName.includes('ciprofloxacin')) {
      toAvoid.push('Avoid excessive sun exposure');
    }
    
    if (toAvoid.length === 0) {
      toAvoid.push('Follow your doctor\'s instructions carefully');
    }
    
    return toAvoid;
  };

  const getWhenToSeekHelp = (_medicationName: string): string[] => {
    return [
      'Difficulty breathing or swallowing',
      'Severe skin rash or itching',
      'Swelling of face, lips, or tongue',
      'Signs of severe allergic reaction',
      'Symptoms that worsen or don\'t improve',
      'Any unexpected severe side effects',
    ];
  };

  const getStorageInstructions = (medicationName: string): string => {
    const lowerName = medicationName.toLowerCase();
    
    if (lowerName.includes('insulin')) {
      return 'Store in refrigerator (2-8°C). Do not freeze. Once in use, can be kept at room temperature for up to 28 days.';
    } else if (lowerName.includes('liquid') || lowerName.includes('suspension')) {
      return 'Store at room temperature. Shake well before use. Discard after expiry date.';
    }
    
    return 'Store at room temperature (15-30°C) away from heat, moisture, and direct sunlight. Keep out of reach of children.';
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-3">
            <Pill className="w-7 h-7 text-violet-500" />
            Pharmacy
          </h1>
          <p className="text-sm sm:text-base text-gray-600 mt-1">
            Prescription management with BNF-adapted dosing
          </p>
        </div>
        <button onClick={() => { if (patientFilter) setValue('patientId', patientFilter); setShowModal(true); }} className="btn btn-primary w-full sm:w-auto">
          <Plus size={18} />
          New Prescription
        </button>
      </div>

      {/* Opened from a patient: only their prescriptions and consumables, until "Show all". */}
      {patientFilter && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900" data-testid="pharmacy-patient-filter">
          <span>Showing <Link to={`/patients/${encodeURIComponent(patientFilter)}`} className="font-semibold underline">{filterPatient ? patientFullName(filterPatient) : 'one patient'}</Link>{filterPatient?.hospitalNumber ? ` (${filterPatient.hospitalNumber})` : ''} only</span>
          <button type="button" onClick={showAllPatients} className="ml-auto px-3 py-1 rounded-full border border-violet-300 bg-white text-violet-800 text-xs font-medium">Show all patients</button>
        </div>
      )}

      {/* Prescriptions and consumables: the in-hospital pharmacy's two queues */}
      <div className="flex gap-2" role="tablist" aria-label="Pharmacy queues">
        <button type="button" role="tab" aria-selected={view === 'prescriptions'} onClick={() => setView('prescriptions')}
          className={`flex-1 sm:flex-none px-4 py-2.5 rounded-lg border text-sm font-medium ${view === 'prescriptions' ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-gray-200 bg-white text-gray-700'}`}>
          Prescriptions
        </button>
        <button type="button" role="tab" aria-selected={view === 'consumables'} onClick={() => setView('consumables')}
          className={`flex-1 sm:flex-none px-4 py-2.5 rounded-lg border text-sm font-medium ${view === 'consumables' ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-gray-200 bg-white text-gray-700'}`}>
          Consumables{consumablesToDispense > 0 ? ` (${consumablesToDispense} to dispense)` : ''}
        </button>
      </div>

      {view === 'prescriptions' && (
      <>
      {/* Filters */}
      <div className="card p-4">
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by patient name..."
              className="input pl-10"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input w-auto"
            title="Filter by status"
          >
            <option value="all">All Status</option>
            <option value="pending">Pending</option>
            <option value="dispensed">Dispensed</option>
            <option value="partially_dispensed">Partially Dispensed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {/* Prescriptions List */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Patient</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Medications</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Prescribed</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredPrescriptions.length > 0 ? (
                filteredPrescriptions.map((rx) => {
                  const patient = patientMap.get(rx.patientId);
                  return (
                    <React.Fragment key={rx.id}>
                    <tr className="hover:bg-gray-50">
                      <td className="px-6 py-4">
                        {patient ? (
                          <div className="flex items-center gap-2">
                            <User className="w-4 h-4 text-gray-400" />
                            <div>
                              <p className="font-medium">{patientFullName(patient)}</p>
                              <p className="text-sm text-gray-500">{patient.hospitalNumber}</p>
                            </div>
                          </div>
                        ) : 'Unknown'}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {rx.medications.slice(0, 3).map((med) => (
                            // A withdrawn medicine is never dispensed: struck through, with when and why.
                            isWithdrawn(med) ? (
                              <span key={med.id} className="badge badge-secondary text-xs opacity-70" title={withdrawnText(med)}>
                                <s>{med.name} {med.dosage}</s>&nbsp;<span className="not-italic">{withdrawnText(med)}</span>
                              </span>
                            ) : isBuyingOutside(med) && !med.isDispensed ? (
                            // A doctor marked it for the patient to buy outside: not to dispense here.
                            <span key={med.id} className="badge text-xs bg-orange-100 text-orange-800" title={med.sourcingMarkedByName ? `Marked by ${med.sourcingMarkedByName}` : undefined}>
                              {med.name} {med.dosage} · patient buying outside
                            </span>
                            ) : (
                            <span key={med.id} className="badge badge-secondary text-xs">
                              {med.name} {med.dosage}
                            </span>
                            )
                          ))}
                          {rx.medications.length > 3 && (
                            <span className="badge badge-info text-xs">
                              +{rx.medications.length - 3} more
                            </span>
                          )}
                        </div>
                        {(() => {
                          const out = rx.medications.filter(m => isBuyingOutside(m) && !m.isDispensed && !isWithdrawn(m));
                          return out.length > 0 && (
                            <p className="mt-1 text-xs font-semibold text-orange-800 max-w-xs">Patient buying outside (do not dispense): {out.map(m => m.name).join(', ')}</p>
                          );
                        })()}
                        {/* Prescribed despite a warning: the reason and the prescriber, before dispensing. */}
                        {rx.medications.flatMap(m => (m.safetyOverrides ?? []).map(o => (
                          <p key={`${m.id}-${o.flagId}`} className="mt-1 text-xs text-orange-800 max-w-xs">{m.name}: {overrideText(o)}</p>
                        )))}
                      </td>
                      <td className="px-6 py-4">{getStatusBadge(rx.status)}</td>
                      <td className="px-6 py-4 text-sm text-gray-500">
                        {format(new Date(rx.prescribedAt), 'MMM d, yyyy h:mm a')}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <ExportButtonWithModal
                            generateA4PDF={async () => {
                              const options = await getPrescriptionPDFOptions(rx);
                              return getPrescriptionPDFDoc(options);
                            }}
                            generateThermalPDF={() => generatePrescriptionThermalPDF(rx)}
                            fileNamePrefix={`Prescription_${patientMap.get(rx.patientId)?.firstName || 'Patient'}`}
                            buttonText=""
                            buttonClassName="p-2 text-violet-600 hover:bg-violet-50 rounded-lg transition-colors"
                            modalTitle="Export Prescription"
                          />
                          <button
                            onClick={() => handleExportDrugInformation(rx)}
                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Download Drug Information Sheet (Side Effects & Warnings)"
                          >
                            <Info size={18} />
                          </button>
                          {(rx.status === 'dispensed' || rx.status === 'partially_dispensed') && (
                            <ExportButtonWithModal
                              generateA4PDF={async () => {
                                const options = await getDispensingSlipPDFOptions(rx);
                                return getDispensingSlipPDFDoc(options);
                              }}
                              generateThermalPDF={() => generateDispensingThermalPDF(rx)}
                              fileNamePrefix={`Dispensing_Slip_${patientMap.get(rx.patientId)?.firstName || 'Patient'}`}
                              buttonText=""
                              buttonClassName="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                              modalTitle="Export Dispensing Slip"
                            />
                          )}
                          <button
                            onClick={() => setExpandedPrescriptionId(expandedPrescriptionId === rx.id ? null : rx.id)}
                            className={`p-2 rounded-lg transition-colors ${
                              expandedPrescriptionId === rx.id 
                                ? 'bg-primary text-white' 
                                : 'text-gray-600 hover:bg-gray-100'
                            }`}
                            title="Add/View Comments"
                          >
                            <MessageCircle size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {/* Expanded Comments Section */}
                    {expandedPrescriptionId === rx.id && (
                      <tr>
                        <td colSpan={5} className="px-6 py-4 bg-gray-50">
                          <ClinicalCommentsSection
                            entityType="prescription"
                            entityId={rx.id}
                            patientId={rx.patientId}
                            hospitalId={rx.hospitalId}
                            title="Prescription Notes & Comments"
                            placeholder="Add notes about this prescription (e.g., patient education provided, special instructions, dispensing notes)..."
                            collapsed={false}
                          />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center">
                    <Pill className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                    <p className="text-gray-500">No prescriptions found</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </motion.div>
      </>
      )}

      {/* Consumables queue (every consumable request comes here) */}
      {view === 'consumables' && <ConsumablesQueue patientId={patientFilter || undefined} />}

      {/* New Prescription Modal */}
      <Sheet open={showModal} onClose={() => setShowModal(false)} label="New prescription" size="4xl">
        {() => (
            <div onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between p-6 border-b">
                <h2 className="text-xl font-bold text-gray-900">New Prescription</h2>
                <button onClick={() => setShowModal(false)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col max-h-[calc(90vh-80px)]">
                <div className="p-6 overflow-y-auto flex-1 space-y-6">
                  {/* Patient Selection */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <PatientSelector
                        value={watch('patientId')}
                        onChange={(patientId) => setValue('patientId', patientId || '')}
                        label="Patient"
                        required
                        error={errors.patientId?.message}
                      />
                    </div>
                    <div>
                      <label className="label">Notes</label>
                      <input {...register('notes')} className="input" placeholder="Additional instructions..." />
                    </div>
                  </div>

                  {/* The prescribing safety check, before any medicine is added for this patient. */}
                  {selectedPatientId && <PrescribingSafetyGate safety={rxSafety} autoOpen showFindings={false} />}

                  {/* Patient Orders History - shows previous prescriptions/investigations before making new one */}
                  {selectedPatientId && (
                    <PatientOrdersReview
                      patientId={selectedPatientId}
                      patientName={(() => {
                        const p = patientMap.get(selectedPatientId);
                        return p ? patientFullName(p) : undefined;
                      })()}
                      hospitalNumber={patientMap.get(selectedPatientId)?.hospitalNumber}
                      hospitalId={user?.hospitalId}
                      orderTypes={['prescription', 'investigation', 'lab_request', 'treatment_plan']}
                      focusType="prescription"
                      onContinueOrder={(order) => {
                        if (order.orderType === 'prescription' && order.source) {
                          const src = order.source as Prescription;
                          if (src.medications?.length > 0) {
                            toast.success(`Carried forward ${src.medications.length} medication(s) — review and adjust below`);
                          }
                        }
                      }}
                      defaultCollapsed
                      maxHeight="350px"
                    />
                  )}

                  {/* GFR Display - Shows when patient is selected */}
                  {selectedPatientId && patientGFR && (
                    <div className={`p-4 rounded-lg border ${
                      patientGFR.gfrCKDEPI < 30 ? 'bg-red-50 border-red-200' :
                      patientGFR.gfrCKDEPI < 60 ? 'bg-amber-50 border-amber-200' :
                      'bg-green-50 border-green-200'
                    }`}>
                      <div className="flex items-start gap-3">
                        <AlertCircle className={`w-5 h-5 flex-shrink-0 ${
                          patientGFR.gfrCKDEPI < 30 ? 'text-red-600' :
                          patientGFR.gfrCKDEPI < 60 ? 'text-amber-600' :
                          'text-green-600'
                        }`} />
                        <div>
                          <p className="font-medium text-gray-900">
                            Patient Renal Function: GFR {Math.round(patientGFR.gfrCKDEPI)} mL/min/1.73m²
                          </p>
                          <p className={`text-sm ${
                            patientGFR.gfrCKDEPI < 30 ? 'text-red-700' :
                            patientGFR.gfrCKDEPI < 60 ? 'text-amber-700' :
                            'text-green-700'
                          }`}>
                            {patientGFR.stageDescription}
                            {patientGFR.gfrCKDEPI < 60 && ' - Renal dose adjustments may be required'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedPatientId && !patientGFR && (
                    <div className="p-4 rounded-lg border bg-gray-50 border-gray-200">
                      <div className="flex items-start gap-3">
                        <Info className="w-5 h-5 flex-shrink-0 text-gray-500" />
                        <div>
                          <p className="font-medium text-gray-700">No GFR Available</p>
                          <p className="text-sm text-gray-500">
                            Patient does not have recent creatinine results for GFR calculation. 
                            Consider ordering renal function tests for renally excreted medications.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Add Medication Form */}
                  <div className="card border-2 border-dashed border-gray-200 p-4">
                    <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                      <Search size={16} className="text-violet-500" />
                      Add Medication (Type to Search)
                    </h3>
                    
                    {/* Medication Typeahead Search */}
                    <div className="mb-4">
                      <label className="label text-xs">Search Medication</label>
                      <MedicationTypeahead
                        value={medicationSearchValue}
                        onChange={(med, customName) => {
                          if (med) {
                            // The same fill as a drug picked from the category list.
                            pickMedication(med);
                          } else if (customName) {
                            setPickFill(null);
                            setSelectedBNFMed(null);
                            setMedicationSearchValue(customName);
                            setCurrentMed({
                              ...currentMed,
                              name: customName,
                              genericName: customName,
                              category: 'others',
                            });
                          } else {
                            setSelectedBNFMed(null);
                            setMedicationSearchValue('');
                            setCurrentMed({
                              ...currentMed,
                              name: '',
                              genericName: '',
                            });
                          }
                        }}
                        placeholder="Type medication name to search (e.g., Paracetamol, Amoxicillin)..."
                        showCategoryFilter={true}
                        onCategoryFilterChange={(c) => { setQuickCategory(c); setQuickFilter(''); }}
                      />
                    </div>

                    {/* The drugs of the chosen category: tap one to fill the line for this patient (as the post-op quick add). */}
                    {quickCategory && (
                      <div className="mb-4 rounded-lg border border-violet-200 bg-violet-50/40 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <p className="text-sm font-semibold text-gray-800">{quickCategoryLabel}: tap a drug to fill the line</p>
                          <input
                            value={quickFilter}
                            onChange={(e) => setQuickFilter(e.target.value)}
                            className="input text-sm sm:max-w-xs"
                            placeholder="Search this category..."
                            aria-label="Search this category"
                          />
                        </div>
                        {!selectedPatientId ? (
                          <p className="mb-2 text-xs text-amber-700">Choose the patient first, so the doses fit their age and weight.</p>
                        ) : !medCtx ? (
                          <p className="mb-2 text-xs text-gray-500">Reading the patient's age and weight...</p>
                        ) : (
                          <p className="mb-2 text-xs text-gray-600">{patientDosingLine(rxFacts)}. Every field stays editable before you press Add.</p>
                        )}
                        <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                          {quickGroups.length === 0 && <p className="text-xs text-gray-500">No drug in this category matches.</p>}
                          {quickGroups.map(g => (
                            <div key={g.id}>
                              <p className="text-xs font-medium text-gray-500 mb-1">{g.name}</p>
                              <div className="flex flex-wrap gap-2">
                                {g.drugs.map(d => {
                                  const f = quickFills.get(d.name);
                                  const picked = currentMed.name === d.name;
                                  return (
                                    <button
                                      type="button"
                                      key={`${g.id}-${d.name}`}
                                      disabled={!selectedPatientId || !medCtx}
                                      onClick={() => pickMedication(d)}
                                      title={f ? f.basis : d.genericName}
                                      className={`text-xs px-3 py-1.5 rounded-full border text-left disabled:opacity-50 ${picked ? 'bg-violet-100 border-violet-400 text-violet-900' : 'bg-white border-gray-200 hover:bg-violet-50'}`}
                                    >
                                      <span className="font-medium">{d.name}</span>
                                      {f && <span className={`ml-1 ${f.dosage ? 'text-gray-500' : 'text-amber-700'}`}>{chipDoseText(f)}</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* How the picked drug's dose was filled, or why it was left blank, and what was assumed. */}
                    {pickFill && pickFill.name === currentMed.name && (pickFill.assumption || !pickFill.dosage) && (
                      <div className="mb-3 text-xs rounded-lg px-3 py-2 border bg-amber-50 border-amber-200 text-amber-900">
                        {pickFill.status === 'no_child_dose' && <p className="font-semibold">{NO_CHILD_DOSE}</p>}
                        {pickFill.status === 'not_in_dosing_list' && <p className="font-semibold">{pickFill.basis}</p>}
                        {pickFill.assumption && <p>{pickFill.assumption}</p>}
                      </div>
                    )}

                    {/* An allergy or reaction to this drug or a related one, the moment it is picked. */}
                    {pickedWarnings.map(w => (
                      <p key={w.key} className={`mb-3 text-sm rounded-lg px-3 py-2 border ${w.source === 'reported' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-red-50 border-red-200 text-red-800'}`}>⚠ {w.text}</p>
                    ))}

                    {/* Selected Medication Info */}
                    {selectedBNFMed && (
                      <div className="mb-4 p-3 bg-violet-50 rounded-lg border border-violet-200">
                        <div className="flex items-start justify-between">
                          <div>
                            <p className="font-medium text-violet-900">{selectedBNFMed.name}</p>
                            <p className="text-sm text-violet-700">{selectedBNFMed.genericName}</p>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {selectedBNFMed.renalAdjust && (
                                <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded">Renal Adjust</span>
                              )}
                              {selectedBNFMed.controlledDrug && (
                                <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded">Controlled Drug</span>
                              )}
                              {selectedBNFMed.maxDaily && (
                                <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded">Max: {selectedBNFMed.maxDaily}</span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBNFMed(null);
                              setPickFill(null);
                              setMedicationSearchValue('');
                              setCurrentMed({ ...currentMed, name: '', genericName: '', dosage: '', frequency: '' });
                              setRxSuggestion(null);
                            }}
                            className="text-violet-500 hover:text-violet-700"
                            title="Clear selected medication"
                          >
                            <X size={16} />
                          </button>
                        </div>
                        {selectedBNFMed.specialInstructions && (
                          <p className="text-xs text-violet-600 mt-2 italic">{selectedBNFMed.specialInstructions}</p>
                        )}
                      </div>
                    )}

                    {/* The dose suggested for this patient (shared dosing data), or why there is none. */}
                    {currentMed.name && !medCtx && drugRecord(currentMed.name, currentMed.genericName) && (
                      <p className="mb-3 text-xs text-gray-500">Choose the patient first for a dose suggested by age and weight.</p>
                    )}
                    {rxSuggestion && (
                      <div className={`mb-3 text-xs rounded-lg px-3 py-2 border ${rxSuggestion.status === 'ok' ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                        <p>{rxSuggestion.basis}{rxSuggestion.status === 'needs_weight' && selectedPatientId && <> <a href={`/patients/${selectedPatientId}/vitals`} className="underline font-medium">Record vitals</a></>}</p>
                        {rxSuggestion.maxDailyText && <p className="mt-0.5">{rxSuggestion.maxDailyText}</p>}
                        {rxSuggestion.notes.map(x => <p key={x} className="mt-0.5">{x}</p>)}
                        {currentMed.instructions && <p className="mt-0.5">How to take it: {currentMed.instructions}</p>}
                      </div>
                    )}
                    {rxDaily && <p className="mb-3 text-sm rounded-lg px-3 py-2 border bg-orange-50 border-orange-300 text-orange-900">⚠ {rxDaily} Check the dose (you can still prescribe it).</p>}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="label text-xs">Dose</label>
                        {selectedBNFMed && selectedBNFMed.doses.length > 0 ? (
                          <select
                            value={currentMed.dosage || ''}
                            onChange={(e) => setCurrentMed({ ...currentMed, dosage: e.target.value })}
                            className="input text-sm"
                            title="Select dose"
                          >
                            <option value="">Select dose...</option>
                            {currentMed.dosage && currentMed.dosage !== 'OTHER' && !selectedBNFMed.doses.includes(currentMed.dosage) && (
                              <option value={currentMed.dosage}>{currentMed.dosage}{currentMed.dosage === rxSuggestion?.dose ? ' (suggested)' : ''}</option>
                            )}
                            {selectedBNFMed.doses.map((dose) => (
                              <option key={dose} value={dose}>{dose}</option>
                            ))}
                            <option value="OTHER">Other (type below)</option>
                          </select>
                        ) : (
                          <input
                            value={currentMed.dosage || ''}
                            onChange={(e) => setCurrentMed({ ...currentMed, dosage: e.target.value })}
                            className="input text-sm"
                            placeholder="e.g., 500mg"
                          />
                        )}
                        {currentMed.dosage === 'OTHER' && (
                          <input
                            value=""
                            onChange={(e) => setCurrentMed({ ...currentMed, dosage: e.target.value })}
                            className="input text-sm mt-1"
                            placeholder="Enter custom dose"
                          />
                        )}
                      </div>
                      <div>
                        <label className="label text-xs">Frequency</label>
                        {selectedBNFMed && selectedBNFMed.frequency.length > 0 ? (
                          <select
                            value={currentMed.frequency || ''}
                            onChange={(e) => {
                              const newFrequency = e.target.value;
                              const newDuration = currentMed.duration || '';
                              const autoQty = calculateQuantity(newFrequency, newDuration);
                              setCurrentMed({ 
                                ...currentMed, 
                                frequency: newFrequency,
                                quantity: autoQty > 0 ? autoQty : currentMed.quantity
                              });
                            }}
                            className="input text-sm"
                            title="Select frequency"
                          >
                            <option value="">Select frequency...</option>
                            {currentMed.frequency && !selectedBNFMed.frequency.includes(currentMed.frequency) && (
                              <option value={currentMed.frequency}>{currentMed.frequency}{currentMed.frequency === rxSuggestion?.frequency ? ' (suggested)' : ''}</option>
                            )}
                            {selectedBNFMed.frequency.map((freq) => (
                              <option key={freq} value={freq}>{freq}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            value={currentMed.frequency || ''}
                            onChange={(e) => {
                              const newFrequency = e.target.value;
                              const newDuration = currentMed.duration || '';
                              const autoQty = calculateQuantity(newFrequency, newDuration);
                              setCurrentMed({ 
                                ...currentMed, 
                                frequency: newFrequency,
                                quantity: autoQty > 0 ? autoQty : currentMed.quantity
                              });
                            }}
                            className="input text-sm"
                            placeholder="e.g., 8 hourly"
                          />
                        )}
                      </div>
                      <div>
                        <label className="label text-xs">Route</label>
                        {selectedBNFMed && selectedBNFMed.routes.length > 0 ? (
                          <select
                            value={currentMed.route}
                            onChange={(e) => changeRoute(e.target.value as MedicationRoute)}
                            className="input text-sm"
                            title="Select route"
                          >
                            {[...new Set([...(drugRecord(selectedBNFMed.name, selectedBNFMed.genericName)?.routes.map(x => x.route) ?? []), ...selectedBNFMed.routes])].map((route) => (
                              <option key={route} value={route}>
                                {routes.find(r => r.value === route)?.label || routeLabel(route)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            value={currentMed.route}
                            onChange={(e) => changeRoute(e.target.value as MedicationRoute)}
                            className="input text-sm"
                            title="Select route"
                          >
                            {routes.map((route) => (
                              <option key={route.value} value={route.value}>{route.label}</option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div>
                        <label className="label text-xs">Duration</label>
                        <input
                          value={currentMed.duration || ''}
                          onChange={(e) => {
                            const newDuration = e.target.value;
                            const newFrequency = currentMed.frequency || '';
                            const autoQty = calculateQuantity(newFrequency, newDuration);
                            setCurrentMed({ 
                              ...currentMed, 
                              duration: newDuration,
                              quantity: autoQty > 0 ? autoQty : currentMed.quantity
                            });
                          }}
                          className="input text-sm"
                          placeholder="e.g., 5 days"
                        />
                      </div>
                      <div>
                        <label className="label text-xs">Quantity {currentMed.frequency && currentMed.duration && <span className="text-violet-600 font-normal">(auto-calculated)</span>}</label>
                        <input
                          type="number"
                          value={currentMed.quantity || ''}
                          onChange={(e) => setCurrentMed({ ...currentMed, quantity: Number(e.target.value) })}
                          className="input text-sm"
                          min="1"
                          title="Quantity"
                          placeholder="Qty"
                        />
                      </div>
                      <div className="flex items-end">
                        <button type="button" onClick={addMedication} className="btn btn-primary w-full">
                          <Plus size={16} /> Add
                        </button>
                      </div>
                    </div>

                    {selectedMedInfo && (
                      <div className="mt-3 p-2 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2">
                        <Info className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-700">
                          <p><strong>Max daily:</strong> {selectedMedInfo.maxDaily}</p>
                          {selectedMedInfo.renalAdjust && <p className="text-red-600">⚠️ Requires renal dose adjustment</p>}
                        </div>
                      </div>
                    )}

                    {/* Renal Dosing Warning - Shows when medication requires adjustment and patient has impaired renal function */}
                    {selectedMedInfo?.renalAdjust && patientGFR && patientGFR.gfrCKDEPI < 60 && currentRenalDosing && (
                      <div className="mt-3 p-3 bg-red-50 border border-red-300 rounded-lg">
                        <div className="flex items-start gap-2">
                          <Activity className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                          <div className="flex-1">
                            <h4 className="font-semibold text-red-800 text-sm flex items-center gap-2">
                              <AlertCircle className="w-4 h-4" />
                              Renal Dosing Adjustment Required
                            </h4>
                            <div className="mt-2 space-y-1 text-xs text-red-700">
                              <p><strong>Patient GFR:</strong> {patientGFR.gfrCKDEPI.toFixed(1)} mL/min/1.73m² ({patientGFR.ckdStage})</p>
                              <p><strong>Normal Dose:</strong> {currentRenalDosing.originalDose}</p>
                              <p><strong>Recommended Adjusted Dose:</strong> <span className="font-semibold text-red-900">{currentRenalDosing.recommendedDose}</span></p>
                              {currentRenalDosing.adjustmentType && (
                                <p><strong>Adjustment:</strong> {currentRenalDosing.adjustmentType}</p>
                              )}
                              {currentRenalDosing.warnings && currentRenalDosing.warnings.length > 0 && (
                                <p className="italic mt-1 p-2 bg-red-100 rounded">{currentRenalDosing.warnings.join('; ')}</p>
                              )}
                              {currentRenalDosing.monitoringRequired && currentRenalDosing.monitoringRequired.length > 0 && (
                                <p className="flex items-center gap-1 mt-1 font-medium">
                                  <AlertCircle className="w-3 h-3" /> Therapeutic drug monitoring recommended
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Warning for medications that need renal adjustment but patient GFR not available */}
                    {selectedMedInfo?.renalAdjust && !patientGFR && (
                      <div className="mt-3 p-3 bg-amber-50 border border-amber-300 rounded-lg">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                          <div className="text-xs text-amber-700">
                            <p className="font-semibold">GFR Not Available</p>
                            <p className="mt-1">This medication requires renal dose adjustment. Please ensure recent creatinine levels are available to calculate GFR before prescribing.</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Safety checks on the lines added: never refused, a warning needs a typed reason. */}
                  {rxFlags.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="font-semibold text-gray-900">Safety checks</h3>
                      {rxFlags.map(f => (
                        <div key={f.id} className={`rounded-lg border p-2 text-sm ${f.severity === 'contraindicated' ? 'bg-red-50 border-red-300 text-red-900' : f.severity === 'major' ? 'bg-orange-50 border-orange-300 text-orange-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                          <p>{f.message}</p>
                          {f.action && <p className="text-xs">{f.action}</p>}
                          {needsOverride(f) && (
                            <input value={overrideReasons[f.id] ?? ''} onChange={e => setOverrideReasons(r => ({ ...r, [f.id]: e.target.value }))}
                              className={`input text-sm mt-1 ${overrideReasons[f.id] && !reasonOk(overrideReasons[f.id]) ? 'border-red-400' : ''}`}
                              placeholder={`To prescribe anyway, your reason (at least ${MIN_REASON} characters): kept with your name`} />
                          )}
                          {isScreenFlag(f) && f.severity === 'caution' && (
                            <label className="mt-1 flex items-center gap-2 text-xs font-medium">
                              <input type="checkbox" className="h-4 w-4" checked={rxSafety.acknowledged.has(f.id)} onChange={() => rxSafety.toggleAck(f.id)} />
                              I have read this caution
                            </label>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Medications List */}
                  {medications.length > 0 && (
                    <div>
                      <h3 className="font-semibold text-gray-900 mb-3">Prescribed Medications ({medications.length})</h3>
                      <div className="space-y-2">
                        {medications.map((med, index) => (
                          <div key={med.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                            <div className="flex items-center gap-3">
                              <span className="w-6 h-6 bg-violet-100 text-violet-600 rounded-full flex items-center justify-center text-sm font-medium">
                                {index + 1}
                              </span>
                              <div>
                                <p className="font-medium text-gray-900">
                                  {med.name} {med.dosage} <span className="text-gray-500">({med.genericName})</span> <DrugSafetyChip screen={rxScreenByKey.get(`new:${med.id}`)} />
                                </p>
                                <p className="text-sm text-gray-500">
                                  {med.route.toUpperCase()} • {med.frequency} • {med.duration} • Qty: {med.quantity}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeMedication(med.id)}
                              className="p-2 text-gray-400 hover:text-red-500 transition-colors"
                              title="Remove medication"
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center gap-4 p-6 border-t bg-gray-50">
                  <p className="text-sm text-gray-500">
                    {medications.length} medication(s) added
                  </p>
                  <div className="flex gap-4">
                    <button type="button" onClick={() => setShowModal(false)} className="btn btn-secondary">
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={medications.length === 0}>
                      <Save size={18} />
                      Create Prescription
                    </button>
                  </div>
                </div>
              </form>
            </div>
        )}
      </Sheet>

      {/* The prescription just created: download or share it as a PDF. */}
      <Sheet open={!!createdRx} onClose={() => setCreatedRx(null)} label="Prescription created" size="md">
        {() => createdRx && (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2"><CheckCircle size={20} className="text-emerald-600" /> Prescription created</h2>
              <button type="button" onClick={() => setCreatedRx(null)} className="p-2 hover:bg-gray-100 rounded-lg" title="Close"><X size={18} /></button>
            </div>
            <p className="text-sm text-gray-700">
              {(() => { const p = patientMap.get(createdRx.patientId); return p ? patientFullName(p) : 'Patient'; })()} · {createdRx.medications.length} medication(s)
            </p>
            <ul className="text-sm text-gray-600 space-y-1">
              {createdRx.medications.map(m => (
                <li key={m.id}>
                  <span className="font-medium text-gray-800">{m.name}</span> {m.dosage} · {m.route} · {m.frequency} · {m.duration} · Qty {m.quantity}
                  {m.doseBasis && <span className="block text-xs text-gray-500">{m.doseBasis}</span>}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn btn-primary" onClick={() => downloadPrescriptionPDF(createdRx)}>
                <Download size={16} /> Download PDF
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => sharePrescriptionPDF(createdRx)}>
                <Share2 size={16} /> Share
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
