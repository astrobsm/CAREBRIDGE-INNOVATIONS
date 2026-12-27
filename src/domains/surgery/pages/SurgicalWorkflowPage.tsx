/**
 * SurgicalWorkflowPage - Comprehensive End-to-End Surgical Workflow
 * 
 * 12 independently-saveable sections that flow sequentially:
 * 1. Preoperative Planning & Risk Assessment
 * 2. Investigation Requests
 * 3. Consumables & BOM
 * 4. Surgical Estimates
 * 5. Pre-op Package (investigations, counselling, post-op plan, expectations, the ONE consent: surgery/preop)
 * 6. Uploads (investigations, consent, photos, payment)
 * 7. Approve Booking
 * 8. Pre-Anaesthetic Review (booked cases)
 * 9. Pre-Surgical Conference (slideshow)
 * 10. Start Surgery & Anaesthesia Monitoring
 * 11. Post-Operative Notes with Intraop Pictures
 * 12. Post-Operative Medications
 * 
 * All documents downloadable as A4 / Font 12 / Georgia / No special chars / No color headers
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { usePrescribingSafety } from '../../medications/safety/usePrescribingSafety';
import PrescribingSafetyGate from '../../medications/safety/components/PrescribingSafetyGate';
import { DrugSafetyChip } from '../../medications/safety/components/DrugSafetyBadges';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { v4 as uuidv4 } from 'uuid';
import { format, differenceInYears } from 'date-fns';
import toast from 'react-hot-toast';
import { db } from '../../../database/db';
import { SurgeryOps, InvestigationOps, ConsumableBOMOps, PrescriptionOps } from '../../../database/operations';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { searchProcedures, formatNaira } from '../../../data/surgicalFees';
import { searchConsumables, consumableCategories, getConsumablesByCategory, getConsumableById } from '../../../data/surgicalConsumables';
import { billableConsumables, offeredProcedures } from '../../owner-signoff/overrides';
import { useSignoffOverrides } from '../../owner-signoff/overrideStore';
import jsPDF from 'jspdf';
import {
  ChevronLeft, ChevronRight, Check, Clock, FileText,
  Upload, Camera, DollarSign, ClipboardCheck, Stethoscope, Play,
  Activity, Pill, Save, Download, Trash2, Plus, X, Search,
  CheckCircle, Circle, Shield,
  Users, Syringe, ScanLine, FlaskConical, Eye, AlertTriangle, TrendingUp, Share2
} from 'lucide-react';
import { scanImageAsText, savedForLaterText, settleReadNow } from '../../scan-queue/textScan';
import { textFieldTarget } from '../../scan-queue/records';
import { FieldScanBanner } from '../../scan-queue/components/FieldScan';

import type {
  Patient, Surgery, Investigation, ConsumableBOM,
  Prescription,
  AnaesthesiaType
} from '../../../types';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import {
  addLine, buildConsumablesPdf, consumablesPdfFileName, lineKey, lineLabel, linesMissingSize, setLineSize, sizesFor,
  type ConsumableLine,
} from '../consumables/consumableList';
import { sharePDFOnWhatsApp } from '../../../utils/whatsappShareUtils';

// The WHO-aligned protocol library from the former Preoperative Planning
// module. This is the single clinical source of truth for which investigations
// a case demands and how the patient should be optimised — the workflow used to
// carry its own flat, comorbidity-blind list instead.
import {
  COMORBIDITY_PROTOCOLS,
  generateInvestigationList,
  suggestASAClass,
  getProtocolForComorbidity,
} from '../../preoperative-planning/data/protocols';
import type { ComorbidityCategory } from '../../preoperative-planning/types';
import {
  toAppInvestigation,
  toProtocolAnaesthesia,
  toProcedureCategory,
  REQUIREMENT_META,
} from '../data/preopProtocolBridge';
// The pre-op package (investigations, counselling, post-op plan and the ONE
// consent, signed on screen or printed) replaced this section's own PDFs.
import PreopPackagePanel from '../preop/components/PreopPackagePanel';
import { buildPreopPackage } from '../preop/preopPackageService';
import {
  draftKeyFor, migrateLegacyDraft, promoteNewCaseDraft, readDraft, newCaseDraftKey,
} from '../services/workflowDraft';
import {
  buildSurgeryAttachment, findSurgeryAttachment, attachmentFileName, withdrawnAttachment,
  missingAttachments, isImageDataUrl, imageToPdfDataUrl, type SurgeryAttachmentKind,
} from '../services/surgeryAttachments';
import { syncRecord } from '../../../services/cloudSyncService';
import ReadinessPanel from '../components/ReadinessPanel';
import { SurgicalFitnessButton } from '../fitness/components/SurgicalFitnessButton';
import { EcgTracingReader, ScanEcgTracingButton } from '../ecg/EcgTracingReader';
import { useSurgeryReadiness, loadReadiness } from '../journey/readinessData';
import WhoChecklistPanel from '../components/WhoChecklistPanel';
import { startSurgeryDecision, overrideRecord, MIN_OVERRIDE_REASON } from '../journey/theatreGate';
import { theatreStepBlockers } from '../journey/whoChecklist';
import { actorName } from '../journey/surgeryWrite';
import {
  savePreAnaestheticReview as savePreAnaestheticReviewRecord, saveIntraOpRecord, upsertPostOpNote,
} from '../journey/operationRecord';
import ComplicationsEditor from '../components/ComplicationsEditor';
import FollowUpPlanner from '../components/FollowUpPlanner';
import PatientPackPanel from '../../patient-pack/components/PatientPackPanel';
import { complicationText } from '../journey/clavienDindo';
import type { GradedComplication, IntraOperativeRecord } from '../../../types';
import { saveRiskAssessment } from '../../riskScores/service';
import { riskRecordId } from '../../riskScores/riskAssessments';
import { patientFullName } from '../../../utils/patientName';
import { StructuredPostOpNoteEditor } from '../structuredNote/StructuredPostOpNoteEditor';
import { emptyStructuredNote, type StructuredPostOpNote } from '../structuredNote/types';
import { blockingProblems, checkStructuredNote } from '../structuredNote/checks';
import { legacySpecimens, specimensFromLegacy, structuredNoteSections } from '../structuredNote/format';
import SurgeryShareSheet from '../../surgery-share/components/SurgeryShareSheet';
import { buildSurgerySnapshot } from '../../surgery-share/snapshot';
import { anaesthetistApplication, mergeResults, vitalRows } from '../../surgery-share/apply';
import type { SurgerySubmissionRow } from '../../surgery-share/surgeryShareService';
import type { AnaesthetistPayload, NursePayload, SurgeryShareKind } from '../../surgery-share/types';
// The patient's record, read across modules (results from investigations AND
// the Laboratory page, allergies, comorbidities, risks, current medicines).
import PatientRecordPanel from '../../patient-record/components/PatientRecordPanel';
import { useLatestRisks, usePatientFacts, usePatientLabs } from '../../patient-record/hooks';
import { saveResults } from '../../results/resultsService';
import { buildResultRows } from '../../results/labPanels';
import {
  FIELD_UNITS, capriniPrefill, comorbidityPrefill, fieldUnit, groupFingerprint, isSeeded, recordDisagreement, recordGroupsFromResults,
  seedLabel, seedResultsFromRecord, withResultUnits,
  type SeedMarks,
} from '../workflow/recordPrefill';
import UnitSelect from '../../../components/common/UnitSelect';
import { convertText, convertUnit } from '../../../utils/units';
import { estimateEgfr, egfrMissingText } from '../../renal/egfr';
import SurgeryDocumentsSection, { SurgeryLinkedDocuments } from '../components/SurgeryDocumentsSection';

// Suppress unused-import warnings for types used as type annotations only
void (undefined as unknown as ConsumableBOM);
void (undefined as unknown as Prescription);

// ========================================
// SECTION DEFINITIONS
// ========================================
const SECTIONS = [
  { id: 'planning', label: '1. Preop Planning & Risk', icon: ClipboardCheck },
  { id: 'investigations', label: '2. Investigations', icon: Search },
  { id: 'consumables', label: '3. Consumables & BOM', icon: Syringe },
  { id: 'estimates', label: '4. Surgical Estimates', icon: DollarSign },
  { id: 'documents', label: '5. Pre-op Package', icon: FileText },
  { id: 'uploads', label: '6. Uploads', icon: Upload },
  { id: 'booking', label: '7. Approve Booking', icon: CheckCircle },
  { id: 'preanaesthetic', label: '8. Pre-Anaesthetic Review', icon: Stethoscope },
  { id: 'conference', label: '9. Pre-Surgical Conference', icon: Users },
  { id: 'surgery', label: '10. Surgery & Monitoring', icon: Activity },
  { id: 'postop', label: '11. Post-Op Notes', icon: FileText },
  { id: 'medications', label: '12. Post-Op Medications', icon: Pill },
] as const;

type SectionId = typeof SECTIONS[number]['id'];

// ========================================
// CAPRINI VTE RISK FACTORS
// ========================================
const CAPRINI_FACTORS = [
  { label: 'Age 41-60', score: 1 },
  { label: 'Age 61-74', score: 2 },
  { label: 'Age 75+', score: 3 },
  { label: 'Minor surgery planned', score: 1 },
  { label: 'Major surgery (>45 min)', score: 2 },
  { label: 'BMI > 25', score: 1 },
  { label: 'Swollen legs', score: 1 },
  { label: 'Varicose veins', score: 1 },
  { label: 'History of DVT/PE', score: 3 },
  { label: 'Family history of VTE', score: 3 },
  { label: 'Oral contraceptives/HRT', score: 1 },
  { label: 'Pregnancy/postpartum', score: 1 },
  { label: 'Sepsis (< 1 month)', score: 1 },
  { label: 'Bed rest > 72 hours', score: 2 },
  { label: 'Central venous access', score: 2 },
  { label: 'Malignancy', score: 2 },
  { label: 'Stroke (< 1 month)', score: 5 },
  { label: 'Multiple trauma (< 1 month)', score: 5 },
  { label: 'Hip/knee arthroplasty', score: 5 },
];

// RCRI Cardiac Risk Factors
const RCRI_FACTORS = [
  'High-risk surgery (intraperitoneal, intrathoracic, suprainguinal vascular)',
  'History of ischemic heart disease',
  'History of congestive heart failure',
  'History of cerebrovascular disease',
  'Insulin-dependent diabetes mellitus',
  'Preoperative serum creatinine > 2.0 mg/dL',
];

// The protocol library grades ASA in Roman numerals; the workflow stores it as
// a number. Used to compare the clinician's choice with the suggestion.
const ASA_ROMAN: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };

// ASA Classification
const ASA_CLASSES = [
  { value: 1, label: 'ASA I - Normal healthy patient' },
  { value: 2, label: 'ASA II - Mild systemic disease' },
  { value: 3, label: 'ASA III - Severe systemic disease' },
  { value: 4, label: 'ASA IV - Severe systemic disease, constant threat to life' },
  { value: 5, label: 'ASA V - Moribund, not expected to survive without surgery' },
];


// ========================================
// PDF GENERATION UTILITY (A4, Georgia 12, no colors)
// ========================================
function generateWorkflowPDF(
  title: string,
  patient: Patient,
  hospital: { name: string; address?: string; phone?: string },
  sections: { heading: string; rows: [string, string][] }[]
): void {
  const doc = createSafePDF('p', 'mm', 'a4');
  const pageW = doc.internal.pageSize.getWidth();
  const marginL = 20;
  const marginR = 20;
  const contentW = pageW - marginL - marginR;
  let y = 20;

  const checkPage = (need: number) => {
    if (y + need > 275) {
      doc.addPage();
      y = 20;
    }
  };

  // Header - plain text, no colors
  doc.setFont('times', 'bold');
  doc.setFontSize(14);
  doc.text(hospital.name.toUpperCase(), pageW / 2, y, { align: 'center' });
  y += 6;
  if (hospital.address) {
    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.text(hospital.address, pageW / 2, y, { align: 'center' });
    y += 5;
  }
  if (hospital.phone) {
    doc.text(`Tel: ${hospital.phone}`, pageW / 2, y, { align: 'center' });
    y += 5;
  }

  // Line separator
  doc.setLineWidth(0.5);
  doc.line(marginL, y, pageW - marginR, y);
  y += 8;

  // Document title
  doc.setFont('times', 'bold');
  doc.setFontSize(13);
  doc.text(title.toUpperCase(), pageW / 2, y, { align: 'center' });
  y += 8;

  // Patient info
  doc.setFont('times', 'normal');
  doc.setFontSize(12);
  const patientName = `${patient.lastName}, ${patient.firstName}`.toUpperCase();
  const age = patient.dateOfBirth ? differenceInYears(new Date(), new Date(patient.dateOfBirth)) : 'N/A';
  const gender = patient.gender === 'male' ? 'Male' : 'Female';

  doc.text(`Patient: ${patientName}`, marginL, y);
  doc.text(`Hospital No: ${patient.hospitalNumber || 'N/A'}`, pageW / 2, y);
  y += 6;
  doc.text(`Age: ${age} years`, marginL, y);
  doc.text(`Gender: ${gender}`, pageW / 2, y);
  y += 6;
  doc.text(`Date: ${format(new Date(), 'dd/MM/yyyy')}`, marginL, y);
  y += 4;

  doc.setLineWidth(0.3);
  doc.line(marginL, y, pageW - marginR, y);
  y += 8;

  // Sections
  for (const section of sections) {
    checkPage(20);
    doc.setFont('times', 'bold');
    doc.setFontSize(12);
    doc.text(section.heading.toUpperCase(), marginL, y);
    y += 2;
    doc.setLineWidth(0.2);
    doc.line(marginL, y, marginL + contentW * 0.5, y);
    y += 6;

    doc.setFont('times', 'normal');
    doc.setFontSize(12);

    for (const [label, value] of section.rows) {
      checkPage(8);
      const labelW = 65;
      doc.setFont('times', 'bold');
      doc.text(`${label}:`, marginL, y);
      doc.setFont('times', 'normal');
      const lines = doc.splitTextToSize(value || 'N/A', contentW - labelW);
      doc.text(lines, marginL + labelW, y);
      y += Math.max(6, lines.length * 5.5);
    }
    y += 4;
  }

  // Footer
  checkPage(20);
  y += 5;
  doc.setLineWidth(0.3);
  doc.line(marginL, y, pageW - marginR, y);
  y += 6;
  doc.setFont('times', 'italic');
  doc.setFontSize(10);
  doc.text('This is a computer-generated document.', pageW / 2, y, { align: 'center' });
  y += 5;
  doc.text(`Generated: ${format(new Date(), 'dd/MM/yyyy HH:mm')}`, pageW / 2, y, { align: 'center' });

  const filename = `${title.replace(/\s+/g, '_')}_${patient.hospitalNumber || patient.id}_${format(new Date(), 'yyyyMMdd')}.pdf`;
  doc.save(filename);
  toast.success('PDF downloaded');
}

// ========================================
// INVESTIGATION RESULTS STATE SHAPE
// ========================================
interface InvResultsState {
  // Serology
  hiv: string; hivDate: string;
  hepatitisB: string; hepatitisBDate: string;
  hepatitisC: string; hepatitisCDate: string;
  // FBC
  haemoglobin: string; platelets: string; wbc: string; pcv: string; fbcDate: string;
  // Blood Glucose
  fastingGlucose: string; randomGlucose: string; glucoseDate: string;
  /** Units of the boxes with a selector (workflow/recordPrefill FIELD_UNITS). A draft saved before a selector existed has none: see withResultUnits. */
  glucoseUnit: string;
  hbUnit: string;
  // Urinalysis
  urineProtein: string; urineGlucose: string; urineKetones: string;
  urineBlood: string; urineLeukocytes: string; urineNitrites: string; urinalysisDate: string;
  // Blood Group
  bloodGroup: string; bloodGroupDate: string;
  // ECG
  ecg: string; ecgDate: string;
  // Coagulation
  pt: string; inr: string; aptt: string; coagDate: string;
  // Electrolytes
  sodium: string; potassium: string; chloride: string; bicarbonate: string; electrolytesDate: string;
  // Renal Function
  creatinine: string; urea: string; egfr: string; renalDate: string;
  creatinineUnit: string; ureaUnit: string;
  // Liver Function
  alt: string; ast: string; alp: string; albumin: string; tbili: string; lftsDate: string;
  albuminUnit: string; bilirubinUnit: string;
  // HbA1c
  hba1c: string; hba1cDate: string;
}

const EMPTY_INV_RESULTS: InvResultsState = {
  hiv: '', hivDate: '', hepatitisB: '', hepatitisBDate: '', hepatitisC: '', hepatitisCDate: '',
  haemoglobin: '', platelets: '', wbc: '', pcv: '', fbcDate: '',
  fastingGlucose: '', randomGlucose: '', glucoseDate: '', glucoseUnit: '', hbUnit: '',
  urineProtein: '', urineGlucose: '', urineKetones: '', urineBlood: '', urineLeukocytes: '', urineNitrites: '', urinalysisDate: '',
  bloodGroup: '', bloodGroupDate: '', ecg: '', ecgDate: '',
  pt: '', inr: '', aptt: '', coagDate: '',
  sodium: '', potassium: '', chloride: '', bicarbonate: '', electrolytesDate: '',
  creatinine: '', urea: '', egfr: '', renalDate: '', creatinineUnit: '', ureaUnit: '',
  alt: '', ast: '', alp: '', albumin: '', tbili: '', lftsDate: '', albuminUnit: '', bilirubinUnit: '',
  hba1c: '', hba1cDate: '',
};
/** An empty results form, each box with a selector in this device's preferred unit (SI unless changed). */
const emptyInvResults = (): InvResultsState => withResultUnits({ ...EMPTY_INV_RESULTS });

/** Placeholder and reference range of a box with a unit selector, by unit. */
const UNIT_HINTS: Record<string, Record<string, [string, string]>> = {
  haemoglobin: { 'g/dL': ['e.g. 12.5', '12–17 g/dL'], 'g/L': ['e.g. 125', '120–170 g/L'] },
  fastingGlucose: { 'mmol/L': ['e.g. 5.5', '4.0–7.0'], 'mg/dL': ['e.g. 99', '72–126'] },
  randomGlucose: { 'mmol/L': ['e.g. 7.0', '4.0–7.8'], 'mg/dL': ['e.g. 126', '72–140'] },
  creatinine: { 'µmol/L': ['e.g. 80', '53–106'], 'mg/dL': ['e.g. 0.9', '0.6–1.2'] },
  urea: { 'mmol/L': ['e.g. 5.0', '2.5–7.1'], 'BUN mg/dL': ['e.g. 15', '7–20'], 'mg/dL': ['e.g. 30', '15–43'] },
  albumin: { 'g/L': ['e.g. 40', '35–50'], 'g/dL': ['e.g. 4.0', '3.5–5.0'] },
  tbili: { 'µmol/L': ['e.g. 12', '5–21'], 'mg/dL': ['e.g. 0.8', '0.3–1.2'] },
};

/**
 * A box's value in the unit getResultFlag's thresholds were written for (Hb
 * g/dL; urea BUN mg/dL, the old box's unit). Other fields are passed as typed.
 */
function flagValue(field: string, results: InvResultsState): string {
  const fu = FIELD_UNITS[field];
  const target = field === 'haemoglobin' ? 'g/dL' : field === 'urea' ? 'BUN mg/dL' : null;
  const v = (results as unknown as Record<string, string>)[field];
  if (!fu || !target) return v;
  const n = String(v ?? '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(n)) return v;
  return String(convertUnit(fu.analyte, parseFloat(n), fieldUnit(field, results as unknown as Record<string, string>) ?? target, target));
}

// Flag abnormal values for surgical clearance
function getResultFlag(type: string, value: string, unit?: string): 'normal' | 'warning' | 'critical' | null {
  const n = parseFloat(value);
  if (isNaN(n) || !value) return null;
  switch (type) {
    case 'haemoglobin': return n < 7 ? 'critical' : n < 10 ? 'warning' : 'normal';
    case 'platelets': return n < 50 ? 'critical' : n < 150 ? 'warning' : n > 450 ? 'warning' : 'normal';
    case 'wbc': return n < 2 ? 'critical' : n < 4 ? 'warning' : n > 11 ? 'warning' : 'normal';
    case 'pcv': return n < 21 ? 'critical' : n < 36 ? 'warning' : 'normal';
    case 'fastingGlucose': {
      const isMgDl = unit === 'mg/dL';
      return isMgDl
        ? (n > 252 ? 'critical' : (n > 126 || n < 63) ? 'warning' : 'normal')
        : (n > 14 ? 'critical' : (n > 7 || n < 3.5) ? 'warning' : 'normal');
    }
    case 'randomGlucose': {
      const isMgDl = unit === 'mg/dL';
      return isMgDl
        ? (n > 360 ? 'critical' : n > 200 ? 'warning' : 'normal')
        : (n > 20 ? 'critical' : n > 11.1 ? 'warning' : 'normal');
    }
    case 'pt': return n > 18 ? 'critical' : n > 13.5 ? 'warning' : 'normal';
    case 'inr': return n > 2.5 ? 'critical' : n > 1.5 ? 'warning' : 'normal';
    case 'aptt': return n > 50 ? 'critical' : n > 35 ? 'warning' : 'normal';
    case 'sodium': return n < 125 || n > 155 ? 'critical' : n < 135 || n > 145 ? 'warning' : 'normal';
    case 'potassium': return n < 2.5 || n > 6.0 ? 'critical' : n < 3.5 || n > 5.0 ? 'warning' : 'normal';
    case 'creatinine': {
      const isMicro = unit === 'µmol/L';
      return isMicro
        ? (n > 265 ? 'critical' : n > 133 ? 'warning' : 'normal')
        : (n > 3.0 ? 'critical' : n > 1.5 ? 'warning' : 'normal');
    }
    case 'urea': return n > 40 ? 'critical' : n > 20 ? 'warning' : 'normal';
    case 'egfr': return n < 30 ? 'critical' : n < 60 ? 'warning' : 'normal';
    case 'hba1c': return n > 9 ? 'critical' : n > 7 ? 'warning' : 'normal';
    case 'alt': case 'ast': return n > 200 ? 'critical' : n > 60 ? 'warning' : 'normal';
    default: return null;
  }
}

// OCR Lab Result Text Parser
function parseLabResultOCR(text: string): Partial<InvResultsState> {
  const r: Partial<InvResultsState> = {};
  const clean = (s: string) => s.replace(/[,\s]+$/, '').trim();

  const num = (pattern: RegExp) => { const m = text.match(pattern); return m ? clean(m[1]) : ''; };
  const reactive = (pattern: RegExp) => {
    const section = text.match(new RegExp(`${pattern.source}[\\s\\S]{0,80}`, 'i'));
    if (!section) return '';
    const s = section[0];
    if (/non[\s-]?reactive|negative|not detected|nr\b/i.test(s)) return 'Non-Reactive';
    if (/reactive|positive|detected\b/i.test(s)) return 'Reactive';
    return '';
  };

  // Serology
  r.hiv = reactive(/hiv|human immunodeficiency|retrovirus/i) || num(/hiv\s*[1&2]*\s*[:\-=]?\s*([a-zA-Z\s-]+)/i);
  r.hepatitisB = reactive(/hbsag|hepatitis\s*b|hep\s*b/i);
  r.hepatitisC = reactive(/anti[\s-]?hcv|hepatitis\s*c|hep\s*c/i);

  // FBC
  r.haemoglobin = num(/h[ae]moglobin|hgb?|hb\s*[:\-=]\s*([\d.]+)/i) || num(/\bhb\s*[:\-=]?\s*([\d.]+)/i);
  r.platelets = num(/plat(?:elets?)?\s*[:\-=]\s*([\d.]+)/i) || num(/plt\s*[:\-=]\s*([\d.]+)/i);
  r.wbc = num(/w\.?b\.?c\.?\s*[:\-=]\s*([\d.]+)/i) || num(/white\s+blood\s+cells?\s*[:\-=]\s*([\d.]+)/i) || num(/total\s+wbc\s*[:\-=]\s*([\d.]+)/i);
  r.pcv = num(/p\.?c\.?v\.?\s*[:\-=]\s*([\d.]+)/i) || num(/h[ae]matocrit\s*[:\-=]\s*([\d.]+)/i);

  // Blood Glucose
  r.fastingGlucose = num(/fasting\s+(?:blood\s+)?glucose\s*[:\-=]\s*([\d.]+)/i) || num(/fbg\s*[:\-=]\s*([\d.]+)/i);
  r.randomGlucose = num(/random\s+(?:blood\s+)?glucose\s*[:\-=]\s*([\d.]+)/i) || num(/rbg\s*[:\-=]\s*([\d.]+)/i) || num(/rbs\s*[:\-=]\s*([\d.]+)/i);

  // Urinalysis
  r.urineProtein = num(/(?:urine\s+)?protein\s*[:\-=]\s*([+\-\d.a-zA-Z]+)/i);
  r.urineGlucose = num(/(?:urine\s+)?(?:glucose|sugar)\s*[:\-=]\s*([+\-\d.a-zA-Z]+)/i);
  r.urineKetones = num(/ketones?\s*[:\-=]\s*([+\-\d.a-zA-Z]+)/i);
  r.urineBlood = num(/(?:urine\s+)?blood\s*[:\-=]\s*([+\-\d.a-zA-Z]+)/i);
  r.urineLeukocytes = num(/leukocytes?\s*[:\-=]\s*([+\-\d.a-zA-Z]+)/i) || num(/wbc\s+urine\s*[:\-=]\s*([\d.]+)/i);
  r.urineNitrites = num(/nitrites?\s*[:\-=]\s*([+\-\d.a-zA-Z]+)/i);

  // Blood Group
  const bg = text.match(/blood\s+(?:group|type)\s*[:\-=]?\s*([ABO]{1,2}[\s\+\-]*(?:positive|negative|pos|neg)?)/i);
  if (bg) r.bloodGroup = bg[1].trim();

  // ECG
  const ecgMatch = text.match(/(?:ecg|ekg|electrocardiog(?:ram)?)[:\s-]*([^\n.]+)/i);
  if (ecgMatch) r.ecg = ecgMatch[1].slice(0, 60).trim();

  // Coagulation
  r.pt = num(/p\.?t\.?\s*[:\-=]\s*([\d.]+)/i) || num(/prothrombin\s+time\s*[:\-=]\s*([\d.]+)/i);
  r.inr = num(/\binr\b\s*[:\-=]\s*([\d.]+)/i);
  r.aptt = num(/a\.?p\.?t\.?t\.?\s*[:\-=]\s*([\d.]+)/i) || num(/activated\s+partial\s+thromboplastin\s*[:\-=]\s*([\d.]+)/i);

  // Electrolytes
  r.sodium = num(/sodium\s*[:\-=]\s*([\d.]+)/i) || num(/\bna\+?\s*[:\-=]\s*([\d.]+)/i);
  r.potassium = num(/potassium\s*[:\-=]\s*([\d.]+)/i) || num(/\bk\+?\s*[:\-=]\s*([\d.]+)/i);
  r.chloride = num(/chloride\s*[:\-=]\s*([\d.]+)/i) || num(/\bcl[-]?\s*[:\-=]\s*([\d.]+)/i);
  r.bicarbonate = num(/bicarbonate\s*[:\-=]\s*([\d.]+)/i) || num(/hco3?\s*[:\-=]\s*([\d.]+)/i) || num(/bicarb\s*[:\-=]\s*([\d.]+)/i);

  // Renal
  r.creatinine = num(/creatinine\s*[:\-=]\s*([\d.]+)/i) || num(/\bscr\b\s*[:\-=]\s*([\d.]+)/i);
  r.urea = num(/\burea\b\s*[:\-=]\s*([\d.]+)/i);
  if (!r.urea) {
    // "BUN" is blood urea nitrogen: put it in the box as BUN mg/dL (handleOCRScan sets the box's unit).
    r.urea = num(/\bbun\b\s*[:\-=]\s*([\d.]+)/i);
    if (r.urea) r.ureaUnit = 'BUN mg/dL';
  }
  r.egfr = num(/\begfr\b\s*[:\-=]\s*([\d.]+)/i) || num(/estimated\s+gfr\s*[:\-=]\s*([\d.]+)/i);

  // LFTs
  r.alt = num(/\balt\b\s*[:\-=]\s*([\d.]+)/i) || num(/alanine\s+(?:amino)?transferase\s*[:\-=]\s*([\d.]+)/i);
  r.ast = num(/\bast\b\s*[:\-=]\s*([\d.]+)/i) || num(/aspartate\s+(?:amino)?transferase\s*[:\-=]\s*([\d.]+)/i);
  r.alp = num(/\balp\b\s*[:\-=]\s*([\d.]+)/i) || num(/alkaline\s+phosphatase\s*[:\-=]\s*([\d.]+)/i);
  r.albumin = num(/albumin\s*[:\-=]\s*([\d.]+)/i);
  r.tbili = num(/total\s+bilirubin\s*[:\-=]\s*([\d.]+)/i) || num(/\bt\.?\s*bili(?:rubin)?\s*[:\-=]\s*([\d.]+)/i);

  // HbA1c
  r.hba1c = num(/hba1c?\s*[:\-=]\s*([\d.]+)/i) || num(/glycat(?:ed|ing)\s+h[ae]moglobin\s*[:\-=]\s*([\d.]+)/i);

  return r;
}

// Generate surgical clearance recommendation
function generateClearanceReport(results: InvResultsState): { issues: string[]; recommendation: string; asa: string } {
  const issues: string[] = [];
  const R = results as unknown as Record<string, string>;
  const hbRaw = parseFloat(results.haemoglobin);
  // In g/dL (the thresholds' unit); exactly the typed number when typed in g/dL.
  const hb = isNaN(hbRaw) ? NaN : Number(convertUnit('hb', hbRaw, fieldUnit('haemoglobin', R)!, 'g/dL').toPrecision(12));
  const inr = parseFloat(results.inr);
  const k = parseFloat(results.potassium);
  const na = parseFloat(results.sodium);
  const egfr = parseFloat(results.egfr);
  const hba1c = parseFloat(results.hba1c);

  // Unit-aware creatinine
  const crRaw = parseFloat(results.creatinine);
  const crUnit = fieldUnit('creatinine', R)!;
  const crMgDl = isNaN(crRaw) ? NaN : convertUnit('creatinine', crRaw, crUnit, 'mg/dL');
  const crLabel = isNaN(crRaw) ? '' : `${crRaw} ${crUnit}`;

  // Unit-aware glucose
  const rgRaw = parseFloat(results.randomGlucose);
  const rgUnit = fieldUnit('randomGlucose', R)!;
  const rgMmol = isNaN(rgRaw) ? NaN : convertUnit('glucose', rgRaw, rgUnit, 'mmol/L');
  const rgLabel = isNaN(rgRaw) ? '' : `${rgRaw} ${rgUnit}`;

  if (!isNaN(hb) && hb < 8) issues.push(`⚠ Haemoglobin critically low (${hb} g/dL) — transfuse before surgery`);
  else if (!isNaN(hb) && hb < 10) issues.push(`⚡ Anaemia present (Hb ${hb} g/dL) — optimise before elective surgery`);

  if (!isNaN(inr) && inr > 2.5) issues.push(`⚠ Significant coagulopathy (INR ${inr}) — correct before surgery`);
  else if (!isNaN(inr) && inr > 1.5) issues.push(`⚡ Mild coagulopathy (INR ${inr}) — consider FFP/Vit K`);

  if (!isNaN(k) && (k < 2.5 || k > 6.0)) issues.push(`⚠ Critical potassium (K⁺ ${k} mmol/L) — correct before anaesthesia`);
  else if (!isNaN(k) && (k < 3.5 || k > 5.0)) issues.push(`⚡ Potassium abnormal (K⁺ ${k} mmol/L)`);

  if (!isNaN(na) && (na < 125 || na > 155)) issues.push(`⚠ Critical sodium (Na⁺ ${na} mmol/L) — correct before surgery`);

  if (!isNaN(crMgDl) && crMgDl > 3.0) issues.push(`⚠ Severe renal impairment (Creatinine ${crLabel}) — renal consult required`);
  else if (!isNaN(crMgDl) && crMgDl > 1.5) issues.push(`⚡ Renal impairment (Creatinine ${crLabel}) — increased anaesthetic risk`);

  if (!isNaN(egfr) && egfr < 30) issues.push(`⚠ Severe CKD (eGFR ${egfr}) — renal consult, dose-adjust medications`);

  if (!isNaN(rgMmol) && rgMmol > 20) issues.push(`⚠ Severe hyperglycaemia (RBG ${rgLabel}) — control before surgery`);
  else if (!isNaN(rgMmol) && rgMmol > 11.1) issues.push(`⚡ Hyperglycaemia (RBG ${rgLabel}) — optimise glycaemic control`);

  if (!isNaN(hba1c) && hba1c > 9) issues.push(`⚠ Poorly controlled diabetes (HbA1c ${hba1c}%) — delay elective surgery if possible`);

  if (results.hiv === 'Reactive') issues.push(`ℹ HIV Reactive — universal precautions, inform anaesthetic team`);
  if (results.hepatitisB === 'Reactive') issues.push(`ℹ HBsAg Reactive — infection control precautions, sharps care`);
  if (results.hepatitisC === 'Reactive') issues.push(`ℹ Anti-HCV Reactive — infection control precautions`);

  const hasCritical = issues.some(i => i.startsWith('⚠'));
  const hasWarning = issues.some(i => i.startsWith('⚡'));
  const recommendation = hasCritical
    ? 'DEFER/OPTIMISE: Critical abnormalities identified — correct before proceeding with surgery'
    : hasWarning
    ? 'PROCEED WITH CAUTION: Suboptimal results noted — plan to optimise'
    : issues.length === 0
    ? 'CLEARED FOR SURGERY: All results within acceptable ranges'
    : 'PROCEED WITH AWARENESS: Informational findings — surgical team notified';

  const asa = hasCritical ? 'ASA III-IV' : hasWarning ? 'ASA II-III' : 'ASA I-II';
  return { issues, recommendation, asa };
}

// ========================================
// MAIN COMPONENT
// ========================================
const EMPTY_SECTION_COMPLETION: Record<SectionId, boolean> = {
  planning: false, investigations: false, consumables: false, estimates: false,
  documents: false, uploads: false, booking: false, preanaesthetic: false,
  conference: false, surgery: false, postop: false, medications: false,
};

export default function SurgicalWorkflowPage() {
  const { patientId, surgeryId } = useParams<{ patientId: string; surgeryId?: string }>();
  const signoffOverrides = useSignoffOverrides();
  const [searchParams] = useSearchParams();
  // Reopening an existing case: /surgery/workflow/:patientId/:surgeryId or
  // ?edit=<surgeryId> (the surgery list's Edit / Team links). Without this
  // every reopen saved as a brand-new, duplicate surgery.
  const requestedSurgeryId = surgeryId || searchParams.get('edit') || '';
  const navigate = useNavigate();
  const { user } = useAuth();

  // Current section
  // ?tab=<section id> opens that section (readiness links); ?tab=team is the estimates.
  const [activeSection, setActiveSection] = useState<SectionId>(() => {
    const tab = searchParams.get('tab');
    if (tab === 'team') return 'estimates';
    return SECTIONS.some(s => s.id === tab) ? tab as SectionId : 'planning';
  });
  const [sectionCompletion, setSectionCompletion] = useState<Record<SectionId, boolean>>({ ...EMPTY_SECTION_COMPLETION });

  // ---- Live queries ----
  const patient = useLiveQuery(() => patientId ? db.patients.get(patientId) : undefined, [patientId]);
  const surgeries = useLiveQuery(() => patientId ? db.surgeries.where('patientId').equals(patientId).reverse().sortBy('scheduledDate') : [], [patientId]);
  const investigations = useLiveQuery(() => patientId ? db.investigations.where('patientId').equals(patientId).toArray() : [], [patientId]);
  const prescriptions = useLiveQuery(() => patientId ? db.prescriptions.where('patientId').equals(patientId).toArray() : [], [patientId]);
  const hospital = useLiveQuery(() => user?.hospitalId ? db.hospitals.get(user.hospitalId) : undefined, [user?.hospitalId]);
  const allUsers = useLiveQuery(() => db.users.toArray(), []);

  // ---- Current surgery state ----
  const [currentSurgeryId, setCurrentSurgeryId] = useState<string>(requestedSurgeryId);
  const currentSurgery = surgeries?.find(s => s.id === currentSurgeryId);
  // One readiness answer from the records (journey/readiness.ts): the
  // booking gate reads the 'booking' stage, Start Surgery the full one.
  const bookingReadiness = useSurgeryReadiness(currentSurgeryId || undefined, 'booking');
  const theatreReadiness = useSurgeryReadiness(currentSurgeryId || undefined, 'theatre');
  const [redFlagNote, setRedFlagNote] = useState('');
  const [gradedComplications, setGradedComplications] = useState<GradedComplication[]>([]);
  const [showFollowUpPlanner, setShowFollowUpPlanner] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [showOverride, setShowOverride] = useState(false);

  // Follow the URL: a different patient or a different ?edit= is a different
  // case, never the one still in state.
  useEffect(() => {
    setCurrentSurgeryId(requestedSurgeryId);
  }, [patientId, requestedSurgeryId]);

  // ?edit=<id> without the patient in the path (e.g. a surgery reminder):
  // find the surgery's patient and open the full URL.
  useEffect(() => {
    if (patientId || !requestedSurgeryId) return;
    db.surgeries.get(requestedSurgeryId).then(s => {
      if (s) navigate(`/surgery/workflow/${s.patientId}?edit=${s.id}`, { replace: true });
      else toast.error('That surgery could not be found on this device');
    }).catch(console.error);
  }, [patientId, requestedSurgeryId, navigate]);

  // An ?edit= id that is not one of this patient's surgeries is not loaded,
  // and is not reused as the id of a new surgery.
  useEffect(() => {
    if (!patientId || !currentSurgeryId || !surgeries || surgeries.some(s => s.id === currentSurgeryId)) return;
    // Not in the (possibly not yet refreshed) list: ask the database.
    db.surgeries.get(currentSurgeryId).then(s => {
      if (!s || s.patientId !== patientId) {
        toast.error('That surgery does not belong to this patient');
        setCurrentSurgeryId('');
      }
    }).catch(console.error);
  }, [patientId, surgeries, currentSurgeryId]);

  // ========================================
  // SECTION 1: PREOP PLANNING & RISK
  // ========================================
  const [procedureSearch, setProcedureSearch] = useState('');
  const [selectedProcedure, setSelectedProcedure] = useState('');
  const [surgeryType, setSurgeryType] = useState<'elective' | 'emergency'>('elective');
  const [surgeryCategory, setSurgeryCategory] = useState<'minor' | 'intermediate' | 'major' | 'super_major'>('major');
  const [scheduledDate, setScheduledDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [asaClass, setAsaClass] = useState<1 | 2 | 3 | 4 | 5>(2);
  const [mallampatiScore, setMallampatiScore] = useState<1 | 2 | 3 | 4>(1);
  const [capriniFactors, setCapriniFactors] = useState<boolean[]>(new Array(CAPRINI_FACTORS.length).fill(false));
  const [rcriFactors, setRcriFactors] = useState<boolean[]>(new Array(RCRI_FACTORS.length).fill(false));
  const [riskNotes, setRiskNotes] = useState('');
  const [npoStatus, setNpoStatus] = useState(false);
  // Comorbidities drive the WHO-aligned protocol library: which investigations
  // are demanded, how the patient should be optimised, and whether it is safe
  // to proceed. Carried over from the Preoperative Planning module.
  const [comorbidities, setComorbidities] = useState<ComorbidityCategory[]>([]);
  /**
   * Step 1 values prefilled from the patient's record (Caprini ticks by index,
   * ASA, comorbidity chips), with why, so the form can mark them. Editable;
   * prefilled only into a form that has none (see the prefill effect).
   */
  const [planningPrefill, setPlanningPrefill] = useState<{ caprini?: Record<number, string>; asa?: string; comorbidities?: Partial<Record<ComorbidityCategory, string>> }>({});
  /** The surgeon chose the ASA class on this visit: the record's never replaces it. */
  const asaTouched = useRef(false);
  /** The ASA class taken from the record for a case whose surgery has none saved. */
  const recordAsaRef = useRef<1 | 2 | 3 | 4 | 5 | null>(null);
  // The patient's record (live): facts, latest results of any age, risks.
  const recordFacts = usePatientFacts(patientId);
  const recordLabs = usePatientLabs(patientId, patient?.gender ?? null, null, { anyAge: true });
  const recordRisks = useLatestRisks(patientId, currentSurgeryId || null);

  // SECTION 2: INVESTIGATIONS
  const [selectedInvestigations, setSelectedInvestigations] = useState<string[]>([]);
  const [investigationPriority, setInvestigationPriority] = useState<'routine' | 'urgent' | 'stat'>('routine');
  const [clinicalDetails, setClinicalDetails] = useState('');
  // Investigation Results (Analysis panel)
  const [invResults, setInvResults] = useState<InvResultsState>(emptyInvResults);
  /** Result fields filled from the patient's record, with source and date (a field the surgeon changes is theirs). */
  const [invSeeded, setInvSeeded] = useState<SeedMarks>({});
  /** The investigation each group of entered results was saved to, and what was saved (so a re-save updates it, never duplicates). */
  const [invRecordSaves, setInvRecordSaves] = useState<Record<string, { investigationId: string; fingerprint: string }>>({});
  const invResultsRef = useRef(invResults);
  invResultsRef.current = invResults;
  /** Height typed for a child's eGFR (bedside Schwartz) when the record has none. */
  const [egfrHeight, setEgfrHeight] = useState('');
  /** The eGFR last calculated, so a value that differs is the lab's (and is kept). */
  const egfrCalcRef = useRef('');
  /** What the record may still fill for the draft that is loaded (set when a draft loads, cleared as each is done). */
  const prefillPending = useRef<{ key: string; results: boolean; labsSeen: boolean; caprini: boolean; comorbidities: boolean; asa: boolean } | null>(null);
  const [isOCRScanning, setIsOCRScanning] = useState(false);
  const [showResultsPanel, setShowResultsPanel] = useState(false);
  const [clearanceReport, setClearanceReport] = useState<ReturnType<typeof generateClearanceReport> | null>(null);
  const ocrFileRef = useRef<HTMLInputElement>(null);

  // SECTION 3: CONSUMABLES & BOM
  const [consumableSearch, setConsumableSearch] = useState('');
  const [selectedConsumables, setSelectedConsumables] = useState<ConsumableLine[]>([]);
  /** Print the consumables list with prices (bill of materials) or without (for the nurses and the store). */
  const [consumablesPdfWithCost, setConsumablesPdfWithCost] = useState(false);

  // SECTION 4: ESTIMATES
  const [surgeonId, setSurgeonId] = useState('');
  const [assistantId, setAssistantId] = useState('');
  const [anaesthetistId, setAnaesthetistId] = useState('');
  const [scrubNurseId, setScrubNurseId] = useState('');
  const [circulatingNurseId, setCirculatingNurseId] = useState('');
  const [surgeonFee, setSurgeonFee] = useState(0);
  const [anaesthesiaFee, setAnaesthesiaFee] = useState(0);
  const [anaesthesiaType, setAnaesthesiaType] = useState<AnaesthesiaType>('general');
  const [assistantFeeIncluded, setAssistantFeeIncluded] = useState<boolean>(true);

  // SECTION 5: PRE-OP PACKAGE — its state lives on the surgery (preopPackage), see PreopPackagePanel.

  // SECTION 6: UPLOADS
  // Investigation results and clinical photos are stored on the patient's
  // record (SurgeryDocumentsSection); signed consent and payment evidence are
  // stored documents too: see attachToSurgery / consentDoc / paymentDoc below.
  const [paymentStatus, setPaymentStatus] = useState<'complete' | 'part_payment'>('complete');
  const [paymentBalance, setPaymentBalance] = useState(0);

  // SECTION 7: BOOKING
  const [bookingApproved, setBookingApproved] = useState(false);
  const approveFx = useActionStatus(); // button feedback only

  // SECTION 8: PRE-ANAESTHETIC
  const [preAnaestheticNotes, setPreAnaestheticNotes] = useState('');
  const [airwayAssessment, setAirwayAssessment] = useState('');
  const [fitnessGrade, setFitnessGrade] = useState<'fit' | 'optimize' | 'defer'>('fit');
  // PIN-protected links for the anaesthetist (step 8) and the nurses (header).
  const [shareKind, setShareKind] = useState<SurgeryShareKind | null>(null);
  /** A nurse's ECG photo opened in the ECG reader (from the nurses' link). */
  const [linkEcgImage, setLinkEcgImage] = useState<string | null>(null);

  // SECTION 9: CONFERENCE
  const [conferenceNotes, setConferenceNotes] = useState('');
  const [conferenceSlideIndex, setConferenceSlideIndex] = useState(0);

  // SECTION 10: SURGERY & MONITORING
  const [surgeryStartTime, setSurgeryStartTime] = useState('');
  const [surgeryEndTime, setSurgeryEndTime] = useState('');
  const [anaesthesiaLog, setAnaesthesiaLog] = useState<{ time: string; drug: string; dose: string; route: string }[]>([]);
  const [vitalSignsLog, setVitalSignsLog] = useState<{ time: string; bp: string; hr: string; spo2: string; etco2: string; temp: string }[]>([]);
  const [bloodLoss, setBloodLoss] = useState(0);
  const [fluidInput, setFluidInput] = useState('');

  // SECTION 11: POST-OP NOTES
  const [preOpDiagnosis, setPreOpDiagnosis] = useState('');
  const [postOpDiagnosis, setPostOpDiagnosis] = useState('');
  const [operativeFindings, setOperativeFindings] = useState('');
  const [procedurePerformed, setProcedurePerformed] = useState('');
  const [complications, setComplications] = useState('');
  const [intraopPhotos, setIntraopPhotos] = useState<{ name: string; data: string }[]>([]);
  const [specimens, setSpecimens] = useState<{ type: string; site: string; notes: string }[]>([]);
  // The structured note (owner's spec, 6 Dec 2026). Procedure performed, post-op
  // diagnosis, findings and blood loss stay in the states above (other tabs and
  // the intra-op record read them); the editor sees them through structuredView.
  const [structuredNote, setStructuredNote] = useState<StructuredPostOpNote>(emptyStructuredNote());

  // SECTION 12: POST-OP MEDS
  const [postOpMeds, setPostOpMeds] = useState<{ drug: string; dose: string; route: string; frequency: string; duration: string }[]>([]);
  // The prescribing safety check (G6PD, sulphonamide allergy, peptic ulcer…) for the post-operative medicines.
  const postOpKey = (m: { drug: string }, i: number) => `${i}:${m.drug}`;
  const postOpSafety = usePrescribingSafety(patientId, postOpMeds.map((m, i) => ({ key: postOpKey(m, i), name: m.drug, route: m.route })));
  const postOpScreenByKey = useMemo(() => new Map(postOpSafety.result.meds.map(m => [m.key, m])), [postOpSafety.result]);

  // ---- Load existing surgery data ----
  useEffect(() => {
    if (currentSurgery) {
      setSelectedProcedure(currentSurgery.procedureName || '');
      setSurgeryType(currentSurgery.type || 'elective');
      setSurgeryCategory(currentSurgery.category || 'major');
      setScheduledDate(currentSurgery.scheduledDate ? format(new Date(currentSurgery.scheduledDate), 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'));
      setAsaClass((currentSurgery.preOperativeAssessment?.asaScore as 1 | 2 | 3 | 4 | 5) || recordAsaRef.current || 2);
      setNpoStatus(currentSurgery.preOperativeAssessment?.npoStatus || false);
      setSurgeonFee(currentSurgery.surgeonFee || 0);
      setAnaesthesiaFee(currentSurgery.anaesthesiaFee || 0);
      setAnaesthesiaType(currentSurgery.anaesthesiaType || 'general');
      setAssistantFeeIncluded((currentSurgery.assistantFeePercentage ?? 20) !== 0);
      setSurgeonId(currentSurgery.surgeonId || '');
      setAssistantId(currentSurgery.assistantId || '');
      setAnaesthetistId(currentSurgery.anaesthetistId || '');
      setScrubNurseId(currentSurgery.scrubNurseId || '');
      setCirculatingNurseId(currentSurgery.circulatingNurseId || '');
      // Check completion based on status
      if (currentSurgery.status === 'scheduled' || currentSurgery.status === 'in-progress' || currentSurgery.status === 'completed') {
        setSectionCompletion(prev => ({ ...prev, planning: true, booking: true }));
      }
    }
  }, [currentSurgery]);

  // The stored pre-anaesthetic review (db.preoperativeAssessments) for this case.
  const storedPreAnaesthetic = useLiveQuery(
    async () => (currentSurgeryId && patientId
      ? (await db.preoperativeAssessments.where('patientId').equals(patientId).toArray()).find(a => a.surgeryId === currentSurgeryId) ?? null
      : null),
    [currentSurgeryId, patientId],
  );
  useEffect(() => {
    if (!storedPreAnaesthetic) return;
    setAirwayAssessment(prev => prev || storedPreAnaesthetic.airwayNotes || '');
    setPreAnaestheticNotes(prev => prev || storedPreAnaesthetic.preAnaestheticNotes || '');
    if (storedPreAnaesthetic.fitnessGrade) setFitnessGrade(storedPreAnaesthetic.fitnessGrade);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedPreAnaesthetic?.id]);

  // ---- localStorage: persist workflow draft ----
  // One draft per surgery, plus a new-case draft per patient until the first
  // save (see services/workflowDraft). It used to be one per patient, so a
  // second operation inherited the first one's findings and complications.
  const STORAGE_KEY = patientId ? draftKeyFor(patientId, currentSurgeryId || undefined) : '';
  // The key whose draft is in state. Autosave waits for it, so it never
  // writes one case's state (or the empty initial state) over another's draft.
  const [loadedDraftKey, setLoadedDraftKey] = useState<string | null>(null);
  const surgeriesLoaded = surgeries !== undefined;

  // Load the draft for this case (and reset every draft field when there is none).
  useEffect(() => {
    if (!patientId || !surgeriesLoaded || !STORAGE_KEY) return;
    try {
      migrateLegacyDraft(localStorage, patientId, (surgeries ?? []).map(s => s.id));
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d: any = readDraft(localStorage, STORAGE_KEY) ?? {};
    // Reopened on another device (no draft): fill from the stored record.
    const rec = currentSurgery?.intraOpRecord;
    // A draft saved before the unit selectors keeps the units its boxes were typed in.
    setInvResults(d.invResults ? withResultUnits({ ...EMPTY_INV_RESULTS, ...d.invResults }) : emptyInvResults());
    setInvSeeded(d.invSeeded && typeof d.invSeeded === 'object' ? d.invSeeded : {});
    setInvRecordSaves(d.invRecordSaves && typeof d.invRecordSaves === 'object' ? d.invRecordSaves : {});
    const draftCaprini: boolean[] | null = Array.isArray(d.capriniFactors) && d.capriniFactors.length === CAPRINI_FACTORS.length ? d.capriniFactors.map(Boolean) : null;
    setCapriniFactors(draftCaprini ?? new Array(CAPRINI_FACTORS.length).fill(false));
    setPlanningPrefill({});
    asaTouched.current = false;
    recordAsaRef.current = null;
    // The record fills only what this draft does not have.
    prefillPending.current = {
      key: STORAGE_KEY, results: true, labsSeen: false,
      caprini: !draftCaprini?.some(Boolean),
      comorbidities: !(Array.isArray(d.comorbidities) && d.comorbidities.length),
      asa: true,
    };
    setSelectedConsumables(Array.isArray(d.selectedConsumables) ? d.selectedConsumables : []);
    setClinicalDetails(d.clinicalDetails ?? '');
    setSelectedInvestigations(d.selectedInvestigations ?? []);
    setRiskNotes(d.riskNotes ?? '');
    setPreAnaestheticNotes(d.preAnaestheticNotes ?? '');
    setAirwayAssessment(d.airwayAssessment ?? '');
    setConferenceNotes(d.conferenceNotes ?? '');
    setPreOpDiagnosis(d.preOpDiagnosis ?? rec?.preOperativeDiagnosis ?? '');
    setPostOpDiagnosis(d.postOpDiagnosis ?? rec?.postOperativeDiagnosis ?? '');
    setOperativeFindings(d.operativeFindings ?? rec?.findings ?? '');
    setProcedurePerformed(d.procedurePerformed ?? rec?.procedurePerformed ?? '');
    setComplications(d.complications ?? '');
    setPostOpMeds(d.postOpMeds ?? []);
    setAnaesthesiaLog(d.anaesthesiaLog ?? rec?.anaesthesiaLog ?? []);
    setVitalSignsLog(d.vitalSignsLog ?? rec?.vitalSignsLog ?? []);
    setSpecimens(d.specimens ?? rec?.specimens ?? []);
    setStructuredNote(d.structuredNote ?? { ...emptyStructuredNote(), specimens: specimensFromLegacy(d.specimens ?? rec?.specimens ?? []) });
    // Reopened on another device: the saved note carries the structured fields.
    if (!d.structuredNote && currentSurgeryId) {
      void db.postOperativeNotes.where('surgeryId').equals(currentSurgeryId).toArray().then(notes => {
        const saved = notes.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0]?.structuredNote;
        if (saved) setStructuredNote(saved);
      }).catch(() => { /* keep the empty form */ });
    }
    setBloodLoss(d.bloodLoss ?? rec?.bloodLoss ?? currentSurgery?.bloodLoss ?? 0);
    setFluidInput(d.fluidInput ?? rec?.fluids ?? '');
    // Graded complications live on the surgery record, not in the draft.
    setGradedComplications((currentSurgery?.complicationEntries ?? []).filter(c => c.source === 'operation'));
    const booked = !!currentSurgery && ['scheduled', 'in-progress', 'completed'].includes(currentSurgery.status);
    setSectionCompletion(d.sectionCompletion ?? { ...EMPTY_SECTION_COMPLETION, planning: booked, booking: booked });
    setComorbidities(Array.isArray(d.comorbidities) ? d.comorbidities : []);
    setLoadedDraftKey(STORAGE_KEY);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, STORAGE_KEY, surgeriesLoaded]);

  const draftJson = () => JSON.stringify({
    invResults, invSeeded, invRecordSaves, capriniFactors, clinicalDetails, selectedInvestigations, riskNotes, comorbidities,
    preAnaestheticNotes, airwayAssessment, conferenceNotes,
    preOpDiagnosis, postOpDiagnosis, operativeFindings,
    procedurePerformed, complications, postOpMeds,
    anaesthesiaLog, vitalSignsLog, specimens, bloodLoss, fluidInput,
    sectionCompletion, structuredNote, selectedConsumables,
  });

  const saveWorkflowDraft = useCallback(() => {
    if (!patientId || !STORAGE_KEY || loadedDraftKey !== STORAGE_KEY) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        invResults, invSeeded, invRecordSaves, capriniFactors, clinicalDetails, selectedInvestigations, riskNotes, comorbidities,
        preAnaestheticNotes, airwayAssessment, conferenceNotes,
        preOpDiagnosis, postOpDiagnosis, operativeFindings,
        procedurePerformed, complications, postOpMeds,
        anaesthesiaLog, vitalSignsLog, specimens, bloodLoss, fluidInput,
        sectionCompletion, structuredNote, selectedConsumables,
      }));
    } catch { /* quota errors */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, STORAGE_KEY, loadedDraftKey, invResults, invSeeded, invRecordSaves, capriniFactors, clinicalDetails, selectedInvestigations, riskNotes, comorbidities,
    preAnaestheticNotes, airwayAssessment, conferenceNotes,
    preOpDiagnosis, postOpDiagnosis, operativeFindings,
    procedurePerformed, complications, postOpMeds,
    anaesthesiaLog, vitalSignsLog, specimens, bloodLoss, fluidInput, sectionCompletion, structuredNote, selectedConsumables]);

  // Auto-save draft on state changes
  useEffect(() => { saveWorkflowDraft(); }, [saveWorkflowDraft]);

  // ---- Scan handler for lab results ----
  // The page goes through the scan queue (saved first, read by Claude now or
  // when the network returns) under its own target; a page read later is
  // offered back in the results panel (Review) and fills empty boxes the same way.
  const labScanTarget = textFieldTarget('surgical-workflow', 'lab-results');

  /** Fill EMPTY result boxes from text read off a lab result (now, or on Review). */
  const fillFromLabText = useCallback((text: string) => {
    if (text) {
      const parsed = parseLabResultOCR(text);
      setInvResults(prev => {
        const merged = { ...prev };
        (Object.keys(parsed) as (keyof InvResultsState)[]).forEach(k => {
          if (k === 'ureaUnit') return;
          if (parsed[k] && !merged[k]) merged[k] = parsed[k] as any;
        });
        // A scanned BUN fills an empty urea box in BUN mg/dL.
        if (parsed.ureaUnit && !prev.urea && merged.urea) merged.ureaUnit = parsed.ureaUnit;
        return merged;
      });
      const fieldsFilled = Object.values(parsed).filter(v => v).length;
      toast.success(`Lab result read — ${fieldsFilled} field(s) auto-filled. Check each value.`);
      setShowResultsPanel(true);
    } else {
      toast.error('No text could be read — try a clearer image');
    }
  }, []);

  const handleOCRScan = useCallback(async (file: File) => {
    if (!user || !labScanTarget) return;
    setIsOCRScanning(true);
    toast.loading('Scanning lab result...', { id: 'ocr-scan' });
    try {
      const outcome = await scanImageAsText({
        image: file, target: labScanTarget, patient: patient ?? null, user,
        returnPath: window.location.pathname + window.location.search, label: 'Lab result (surgical workflow)',
      });
      toast.dismiss('ocr-scan');
      if (outcome.text === null) {
        toast(savedForLaterText(outcome), { icon: '🕒', duration: 7000 });
        return;
      }
      fillFromLabText(outcome.text);
      await settleReadNow(outcome, user);
    } catch (err) {
      toast.dismiss('ocr-scan');
      toast.error((err as Error)?.message || 'Scan failed — enter results manually');
      console.error(err);
    } finally {
      setIsOCRScanning(false);
    }
  }, [user, labScanTarget, patient, fillFromLabText]);

  // ---- eGFR from the creatinine (shared rules: domains/renal/egfr) ----
  // CKD-EPI 2021 from 18, bedside Schwartz under 18 (needs a height). A lab
  // eGFR typed or read in wins; clearing it returns to the calculated figure.
  const egfrEstimate = useMemo(() => {
    const cr = parseFloat(invResults.creatinine);
    const dob = patient?.dateOfBirth ? new Date(patient.dateOfBirth) : null;
    return estimateEgfr({
      creatinine: cr > 0 ? cr : null,
      creatinineUnit: fieldUnit('creatinine', invResults as unknown as Record<string, string>) ?? 'µmol/L',
      ageYears: dob && !Number.isNaN(dob.getTime()) ? differenceInYears(new Date(), dob) : null,
      sex: patient?.gender, heightCm: Number(egfrHeight) > 0 ? Number(egfrHeight) : null,
    });
  }, [invResults, patient?.dateOfBirth, patient?.gender, egfrHeight]); // eslint-disable-line react-hooks/exhaustive-deps
  const egfrCalcText = egfrEstimate.value == null ? '' : String(egfrEstimate.value);
  useEffect(() => {
    const prevCalc = egfrCalcRef.current;
    egfrCalcRef.current = egfrCalcText;
    const cur = invResults.egfr;
    // A saved whole-number figure from the old calculation is the calculated one.
    const oldCalc = egfrCalcText !== '' && cur === String(Math.round(Number(egfrCalcText)));
    if (cur !== '' && cur !== prevCalc && cur !== egfrCalcText && !oldCalc) return; // the lab's value
    if (cur !== egfrCalcText) setInvResults(prev => ({ ...prev, egfr: egfrCalcText }));
  }, [egfrCalcText, invResults.egfr]);

  // ---- Auto-generate clearance report when results change ----
  useEffect(() => {
    const hasAny = Object.values(invResults).some(v => v !== '');
    if (hasAny) setClearanceReport(generateClearanceReport(invResults));
    else setClearanceReport(null);
  }, [invResults]);

  // ---- Computed values ----
  const capriniScore = capriniFactors.reduce((sum, checked, i) => checked ? sum + CAPRINI_FACTORS[i].score : sum, 0);
  const rcriScore = rcriFactors.filter(Boolean).length;
  const capriniRisk = capriniScore <= 1 ? 'Very Low' : capriniScore <= 2 ? 'Low' : capriniScore <= 4 ? 'Moderate' : 'High';
  const rcriRisk = rcriScore === 0 ? '3.9%' : rcriScore === 1 ? '6.0%' : rcriScore === 2 ? '10.1%' : '15%+';

  // ---- WHO protocol-driven preoperative workup ----
  // Age and sex change the required workup (ECG from 40, pregnancy testing for
  // women of reproductive age), so both come from the patient record.
  const patientAge = useMemo(() => {
    if (!patient?.dateOfBirth) return 0;
    const dob = new Date(patient.dateOfBirth);
    return Number.isNaN(dob.getTime()) ? 0 : differenceInYears(new Date(), dob);
  }, [patient?.dateOfBirth]);

  const isFemaleReproductiveAge = useMemo(
    () => patient?.gender === 'female' && patientAge >= 15 && patientAge <= 50,
    [patient?.gender, patientAge],
  );

  const requiredInvestigations = useMemo(() => {
    const list = generateInvestigationList(
      comorbidities,
      toProcedureCategory(surgeryCategory, surgeryType === 'emergency'),
      toProtocolAnaesthesia(anaesthesiaType),
      patientAge,
      isFemaleReproductiveAge,
    );
    return list
      .filter(i => i.requirement !== 'not_required')
      .sort((a, b) =>
        REQUIREMENT_META[a.requirement].rank - REQUIREMENT_META[b.requirement].rank ||
        a.name.localeCompare(b.name));
  }, [comorbidities, surgeryCategory, surgeryType, anaesthesiaType, patientAge, isFemaleReproductiveAge]);

  /** Optimisation, timing, anaesthesia notes and red flags for the selected comorbidities. */
  const comorbidityGuidance = useMemo(
    () => comorbidities
      .filter(c => c !== 'none')
      .map(getProtocolForComorbidity)
      .filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [comorbidities],
  );

  const suggestedAsa = useMemo(() => suggestASAClass(comorbidities), [comorbidities]);

  // ---- Prefill from the patient's record ----
  // Only into what the loaded draft does not have, once per draft; never over
  // anything typed. Each prefilled value is marked with its source and date.
  useEffect(() => {
    const p = prefillPending.current;
    if (!p || p.key !== STORAGE_KEY || loadedDraftKey !== STORAGE_KEY || !patient || recordFacts === undefined) return;
    const now = new Date();
    // Step 2 results: the blood group as soon as the facts load; results when the labs do.
    if (p.results && (!p.labsSeen || recordLabs !== undefined)) {
      const { next, marks } = seedResultsFromRecord(invResultsRef.current as unknown as Record<string, string>, recordLabs, { now, bloodGroup: recordFacts.bloodGroup });
      if (Object.keys(marks).length) {
        setInvResults(next as unknown as InvResultsState);
        setInvSeeded(prev => ({ ...prev, ...marks }));
      }
      if (recordLabs !== undefined) p.results = false;
      p.labsSeen = true;
    }
    if (p.comorbidities) {
      p.comorbidities = false;
      const found = comorbidityPrefill(patient, recordFacts.comorbidities, COMORBIDITY_PROTOCOLS.map(c => c.category));
      if (found.length) {
        setComorbidities(prev => (prev.length ? prev : found.map(f => f.category)));
        setPlanningPrefill(x => ({ ...x, comorbidities: Object.fromEntries(found.map(f => [f.category, f.evidence])) }));
      }
    }
    if (recordRisks === undefined || !surgeriesLoaded) return;
    if (p.caprini) {
      p.caprini = false;
      const r = capriniPrefill(CAPRINI_FACTORS.map(f => f.label), recordRisks.caprini, {
        now, ageYears: patientAge || null, bmi: recordFacts.bmi, surgeryId: currentSurgeryId || null,
      });
      if (r.ticks.some(Boolean)) {
        setCapriniFactors(prev => (prev.some(Boolean) ? prev : r.ticks));
        setPlanningPrefill(x => ({ ...x, caprini: r.reasons }));
      }
    }
    if (p.asa) {
      p.asa = false;
      const asa = recordRisks.asa;
      if (!currentSurgery?.preOperativeAssessment?.asaScore && !asaTouched.current && asa && asa.value <= 5) {
        recordAsaRef.current = asa.value as 1 | 2 | 3 | 4 | 5;
        setAsaClass(asa.value as 1 | 2 | 3 | 4 | 5);
        setPlanningPrefill(x => ({ ...x, asa: `${asa.source}${asa.at ? `, ${format(new Date(asa.at), 'd MMM yyyy')}` : ''}` }));
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [STORAGE_KEY, loadedDraftKey, patient, recordFacts, recordLabs, recordRisks, surgeriesLoaded, patientAge, currentSurgeryId]);

  /**
   * Save the results the surgeon typed, changed or scanned (not the values
   * left as the record gave them) to the patient's record (investigations),
   * so the clerking, the results trends, readiness and every other module
   * see them. One investigation per group, updated on a re-save. Dexie first,
   * then the sync queue: works offline.
   */
  const saveResultsToRecord = async (): Promise<{ saved: number; problems: string[] }> => {
    if (!patient || !user) return { saved: 0, problems: [] };
    const groups = recordGroupsFromResults(invResults as unknown as Record<string, string>, invSeeded, new Date());
    const nextSaves = { ...invRecordSaves };
    const problems: string[] = [];
    let saved = 0;
    for (const g of groups) {
      const fingerprint = groupFingerprint(g);
      const prev = invRecordSaves[g.id];
      if (prev?.fingerprint === fingerprint) continue;
      const built = buildResultRows(g.rows, { sex: patient.gender, at: g.at });
      problems.push(...built.problems.map(x => `${x.name}: ${x.problem}`));
      if (!built.results.length) continue;
      try {
        const inv = await saveResults({
          patient, testName: g.testName, panelId: g.panelId, results: built.results, at: g.at, mode: 'typed',
          investigationId: prev?.investigationId,
        }, user);
        nextSaves[g.id] = { investigationId: inv.id, fingerprint };
        saved++;
      } catch (e) {
        problems.push(`${g.testName}: ${e instanceof Error ? e.message : 'not saved'}`);
      }
    }
    setInvRecordSaves(nextSaves);
    return { saved, problems };
  };


  const consumablesTotal = selectedConsumables.reduce((sum, c) => sum + c.quantity * c.unitPrice, 0);
  const assistantFee = assistantFeeIncluded ? surgeonFee * 0.2 : 0;
  const totalEstimate = surgeonFee + assistantFee + anaesthesiaFee + consumablesTotal;

  // At the owner's confirmed prices and fees (Settings -> Owner sign-off): a
  // provisional-price consumable once confirmed; not-offered procedures left out.
  const filteredProcedures = procedureSearch.length > 1 ? offeredProcedures(searchProcedures(procedureSearch), signoffOverrides) : [];
  const filteredConsumables = consumableSearch.length > 1 ? billableConsumables(searchConsumables(consumableSearch), signoffOverrides) : [];
  const [activeConsumableCategory, setActiveConsumableCategory] = useState<string | null>(null);
  const categoryConsumables = activeConsumableCategory ? billableConsumables(getConsumablesByCategory(activeConsumableCategory), signoffOverrides) : [];

  const surgeons = allUsers?.filter(u => ['surgeon', 'plastic_surgeon', 'doctor', 'consultant'].includes(u.role)) || [];
  const anaesthetists = allUsers?.filter(u => u.role === 'anaesthetist') || [];
  const nurses = allUsers?.filter(u => u.role === 'nurse') || [];

  // ---- File upload handler ----
  const handleFileUpload = (callback: (file: { name: string; data: string }) => void) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,.pdf';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        callback({ name: file.name, data: ev.target?.result as string });
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  // ========================================
  // SAVE HANDLERS (one per section)
  // ========================================
  const savePlanningSection = async () => {
    if (!patientId || !selectedProcedure) {
      toast.error('Please select a procedure');
      return;
    }
    try {
      const surgeryData: Surgery = {
        id: currentSurgeryId || uuidv4(),
        patientId,
        hospitalId: user?.hospitalId || '',
        procedureName: selectedProcedure,
        type: surgeryType,
        category: surgeryCategory,
        scheduledDate: new Date(scheduledDate),
        status: 'incomplete_preparation',
        surgeon: user?.firstName + ' ' + user?.lastName || '',
        surgeonId: surgeonId || user?.id || '',
        preOperativeAssessment: {
          asaScore: asaClass,
          capriniScore,
          mallampatiScore,
          npoStatus,
          consentSigned: false,
          bloodTyped: false,
          investigations: selectedInvestigations,
          riskFactors: [
            ...CAPRINI_FACTORS.filter((_, i) => capriniFactors[i]).map(f => f.label),
            ...RCRI_FACTORS.filter((_, i) => rcriFactors[i]),
          ],
          specialInstructions: riskNotes,
        },
        createdAt: currentSurgery?.createdAt || new Date(),
        updatedAt: new Date(),
      };

      if (currentSurgeryId && currentSurgery) {
        await SurgeryOps.update(currentSurgeryId, surgeryData);
        // Booked: build (or refresh) the pre-op package. Idempotent; a changed
        // template is offered as a diff, never applied over the clinician's edits.
        void buildPreopPackage(currentSurgeryId, { user }).catch(e => console.error('[preop package]', e));
      } else {
        // A new case: never reuse an id that is not this patient's surgery.
        const newId = uuidv4();
        surgeryData.id = newId;
        await SurgeryOps.create(surgeryData);
        // The operation is booked: its pre-op package is built now.
        void buildPreopPackage(newId, { user })
          .then(r => { if (r.created) toast.success('Pre-op package built: see section 5'); })
          .catch(e => console.error('[preop package]', e));
        // The new-case draft becomes this surgery's draft before the key
        // switches, so nothing typed is lost, and the patient's next
        // operation starts with an empty draft.
        try {
          promoteNewCaseDraft(localStorage, patientId, newId, loadedDraftKey === newCaseDraftKey(patientId) ? draftJson() : undefined);
        } catch { /* storage unavailable */ }
        setCurrentSurgeryId(newId);
        // Keep the case open on reload instead of starting another new one.
        navigate(`/surgery/workflow/${patientId}?edit=${newId}`, { replace: true });
      }
      // The pre-op Caprini in the one risk history (one row per operation, updated on a re-save).
      if (capriniFactors.some(Boolean)) {
        const opId = surgeryData.id;
        void saveRiskAssessment({
          id: riskRecordId('caprini', 'pre_op', opId), type: 'caprini', score: capriniScore, patientId, hospitalId: surgeryData.hospitalId || undefined,
          context: 'pre_op', surgeryId: opId, at: new Date().toISOString(),
          inputs: Object.fromEntries(CAPRINI_FACTORS.filter((_, i) => capriniFactors[i]).map(f => [f.label, true])),
        }, user);
      }
      setSectionCompletion(prev => ({ ...prev, planning: true }));
      toast.success('Preoperative planning saved');
    } catch (err) {
      toast.error('Failed to save planning');
      console.error(err);
    }
  };

  const saveInvestigationsSection = async () => {
    if (!patientId || selectedInvestigations.length === 0) {
      toast.error('Select at least one investigation');
      return;
    }
    try {
      for (const protocolType of selectedInvestigations) {
        const requirement = requiredInvestigations.find(i => i.type === protocolType);
        const mapped = toAppInvestigation(protocolType as never);

        // A generic test only differs from its siblings by the name written
        // into the order, so match on that too before treating it as a duplicate.
        const existing = investigations?.find(
          i => i.status !== 'cancelled' &&
            i.type === mapped.type &&
            (!mapped.isGeneric || (i.clinicalDetails || '').includes(requirement?.name || '')),
        );
        if (existing) continue;

        // The app's InvestigationType is coarser than the protocol's, so the
        // test name always leads the clinical details. Without it a mapped
        // `other` row would reach the lab as an unnamed request.
        const details = [
          requirement?.name,
          requirement?.rationale,
          clinicalDetails || (selectedProcedure ? `Pre-operative workup for ${selectedProcedure}` : ''),
        ].filter(Boolean).join(' — ');

        const inv: Investigation = {
          id: uuidv4(),
          patientId,
          hospitalId: user?.hospitalId || '',
          type: mapped.type,
          category: mapped.category as any,
          priority: requirement?.requirement === 'mandatory' && surgeryType === 'emergency'
            ? 'urgent'
            : investigationPriority,
          status: 'requested',
          clinicalDetails: details || 'Pre-operative investigation',
          requestedBy: user?.id || '',
          requestedByName: `${user?.firstName} ${user?.lastName}`,
          requestedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        await InvestigationOps.create(inv);
      }
      setSectionCompletion(prev => ({ ...prev, investigations: true }));
      toast.success(`${selectedInvestigations.length} investigation(s) requested`);
    } catch (err) {
      toast.error('Failed to request investigations');
      console.error(err);
    }
  };

  const saveConsumablesSection = async () => {
    if (!patientId || selectedConsumables.length === 0) {
      toast.error('Add at least one consumable');
      return;
    }
    const unsized = linesMissingSize(selectedConsumables);
    if (unsized.length) {
      toast.error(`Choose the size for: ${unsized.map(l => l.name).join(', ')}`);
      return;
    }
    try {
      const bom: ConsumableBOM = {
        id: uuidv4(),
        patientId,
        serviceType: 'other',
        serviceName: selectedProcedure || 'Surgical Procedure',
        consumables: selectedConsumables.map(c => {
          const meta = getConsumableById(c.id);
          return {
            id: c.id,
            name: lineLabel(c),
            category: (meta?.category || 'other') as any,
            quantity: c.quantity,
            unit: meta?.unit || 'piece',
            unitPrice: c.unitPrice,
            totalPrice: c.quantity * c.unitPrice,
            isReusable: false,
          };
        }),
        professionalFees: [],
        consumablesTotal,
        professionalFeesTotal: 0,
        grandTotal: consumablesTotal,
        performedBy: user?.id || '',
        performedAt: new Date(),
        invoiceGenerated: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      await ConsumableBOMOps.create(bom);
      setSectionCompletion(prev => ({ ...prev, consumables: true }));
      toast.success('Consumables BOM saved');
    } catch (err) {
      toast.error('Failed to save consumables');
      console.error(err);
    }
  };

  /** The consumables list as a PDF, with or without prices. */
  const consumablesPdf = () => {
    if (!patient) return null;
    const unsized = linesMissingSize(selectedConsumables);
    if (unsized.length) { toast.error(`Choose the size for: ${unsized.map(l => l.name).join(', ')}`); return null; }
    const doc = buildConsumablesPdf({
      hospital: { name: hospital?.name || 'Hospital', address: hospital?.address, phone: hospital?.phone },
      patient: { name: patientFullName(patient), hospitalNumber: patient.hospitalNumber },
      procedure: selectedProcedure, operationDate: scheduledDate || null,
      lines: selectedConsumables, includeCost: consumablesPdfWithCost, preparedBy: actorName(user),
    });
    return { doc, name: consumablesPdfFileName(patient.hospitalNumber, consumablesPdfWithCost) };
  };
  const downloadConsumablesPdf = () => {
    const out = consumablesPdf();
    if (!out) return;
    out.doc.save(out.name);
    toast.success(consumablesPdfWithCost ? 'Consumables list with costs downloaded' : 'Consumables list downloaded (no costs)');
  };
  const shareConsumablesPdf = async () => {
    const out = consumablesPdf();
    if (!out) return;
    await sharePDFOnWhatsApp(out.doc.output('blob'), out.name);
  };

  const saveEstimatesSection = async () => {
    if (!currentSurgeryId) {
      toast.error('Save planning section first');
      return;
    }
    try {
      await SurgeryOps.update(currentSurgeryId, {
        surgeonId,
        surgeonFee,
        assistantId,
        assistantFeePercentage: assistantFeeIncluded ? 20 : 0,
        assistantFee,
        anaesthetistId,
        anaesthesiaType,
        anaesthesiaFee,
        scrubNurseId,
        circulatingNurseId,
      });
      setSectionCompletion(prev => ({ ...prev, estimates: true }));
      toast.success('Surgical estimates saved');
    } catch (err) {
      toast.error('Failed to save estimates');
      console.error(err);
    }
  };

  const saveDocumentsSection = async () => {
    if (!currentSurgeryId) {
      toast.error('Save planning section first');
      return;
    }
    try {
      // Every edit in the pre-op package is saved as it is made; this makes
      // sure the package exists (idempotent) and ticks the section.
      await buildPreopPackage(currentSurgeryId, { user });
      setSectionCompletion(prev => ({ ...prev, documents: true }));
      toast.success('Pre-op package saved');
    } catch (err) {
      toast.error('Failed to save the pre-op package');
      console.error(err);
    }
  };

  // ---- Signed consent & payment evidence: stored, not just held in state ----
  const surgeryDocuments = useLiveQuery(
    () => currentSurgeryId ? db.scannedDocuments.where('encounterId').equals(currentSurgeryId).toArray() : [],
    [currentSurgeryId],
  );
  const consentDoc = findSurgeryAttachment(surgeryDocuments ?? [], currentSurgeryId, 'consent');
  const paymentDoc = findSurgeryAttachment(surgeryDocuments ?? [], currentSurgeryId, 'payment');
  const consentUpload = consentDoc ? { name: attachmentFileName(consentDoc) } : null;
  const paymentEvidence = paymentDoc ? { name: attachmentFileName(paymentDoc) } : null;

  const attachToSurgery = async (kind: SurgeryAttachmentKind, file: { name: string; data: string }) => {
    if (!currentSurgeryId || !currentSurgery || !patientId || !user) {
      toast.error('Save planning section first');
      return;
    }
    try {
      const label = kind === 'consent' ? 'Signed consent' : 'Payment evidence';
      const imagePdfDataUrl = isImageDataUrl(file.data)
        ? await imageToPdfDataUrl(file.data, `${label} - ${currentSurgery.procedureName}`)
        : undefined;
      const doc = buildSurgeryAttachment({
        id: uuidv4(),
        pageId: uuidv4(),
        kind,
        file,
        imagePdfDataUrl,
        surgery: { id: currentSurgeryId, procedureName: currentSurgery.procedureName },
        patient: {
          id: patientId,
          name: patient ? patientFullName(patient) : undefined,
          hospitalId: currentSurgery.hospitalId || user.hospitalId,
        },
        user: { id: user.id, name: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || undefined },
        extra: kind === 'payment'
          ? [
              { key: 'paymentStatus', label: 'Payment', value: paymentStatus },
              ...(paymentStatus === 'part_payment' ? [{ key: 'balance', label: 'Balance (NGN)', value: String(paymentBalance) }] : []),
            ]
          : undefined,
        now: new Date(),
      });
      await db.scannedDocuments.add(doc);
      void syncRecord('scannedDocuments', doc as unknown as Record<string, unknown>);
      toast.success(`${label} saved to the patient's documents`);
    } catch (err) {
      console.error('Attachment save failed:', err);
      toast.error(err instanceof Error ? err.message : 'Could not save the file');
    }
  };

  const withdrawAttachment = async (kind: SurgeryAttachmentKind) => {
    const doc = kind === 'consent' ? consentDoc : paymentDoc;
    if (!doc) return;
    if (!window.confirm('Withdraw this file? It stays in the patient\'s documents, marked withdrawn, and no longer counts for this booking.')) return;
    const updated = withdrawnAttachment(doc, new Date());
    await db.scannedDocuments.put(updated);
    void syncRecord('scannedDocuments', updated as unknown as Record<string, unknown>);
  };

  const saveUploadsSection = async () => {
    setSectionCompletion(prev => ({ ...prev, uploads: true }));
    // Every file on this tab is written as it is uploaded or chosen.
    toast.success(
      `Consent: ${consentDoc ? 'saved' : 'not uploaded'}. Payment evidence: ${paymentDoc ? 'saved' : 'not uploaded'}.`,
    );
  };

  const approveBooking = async () => {
    if (!currentSurgeryId) {
      toast.error('Save planning section first');
      approveFx.error();
      return;
    }
    approveFx.start();
    // The readiness model, read fresh from the records (procedure review and
    // counselling, red flags, results, stored consent and payment, estimate):
    // not the localStorage section ticks.
    const readiness = await loadReadiness(currentSurgeryId, 'booking');
    if (!readiness || !readiness.ready) {
      toast.error(`Complete these first: ${(readiness?.missing ?? ['the surgery record']).join(', ')}`);
      approveFx.error();
      return;
    }

    try {
      await SurgeryOps.update(currentSurgeryId, {
        status: 'scheduled',
        bookingApproval: { at: new Date(), by: user?.id || '', byName: `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim() },
        preOperativeAssessment: {
          ...currentSurgery?.preOperativeAssessment!,
          consentSigned: true,
        },
      });
      setBookingApproved(true);
      setSectionCompletion(prev => ({ ...prev, booking: true }));
      toast.success('Surgery booking approved');
      approveFx.done();
    } catch (err) {
      toast.error('Failed to approve booking');
      approveFx.error();
      console.error(err);
    }
  };

  const savePreAnaestheticReview = async () => {
    if (!currentSurgeryId || !currentSurgery || !patient || !user) return;
    try {
      // Stored in db.preoperativeAssessments (airway, notes, ASA, fitness),
      // linked to this surgery. "Fit" no longer books an unapproved case.
      await savePreAnaestheticReviewRecord(currentSurgery, patient, {
        asaClass, mallampati: mallampatiScore, airwayNotes: airwayAssessment, notes: preAnaestheticNotes, fitness: fitnessGrade,
      }, { id: user.id });
      setSectionCompletion(prev => ({ ...prev, preanaesthetic: true }));
      toast.success('Pre-anaesthetic review saved');
    } catch (err) {
      toast.error('Failed to save review');
    }
  };

  /** What a surgery link shows, from this page as it is now. */
  const buildShareSnapshot = async (kind: SurgeryShareKind) => {
    if (!patient || !patientId) throw new Error('The patient record is not loaded yet.');
    const vitals = await db.vitalSigns.where('patientId').equals(patientId).toArray();
    const surgeon = allUsers?.find(u => u.id === surgeonId);
    return buildSurgerySnapshot({
      kind,
      patient: { name: patientFullName(patient), dateOfBirth: patient.dateOfBirth, gender: patient.gender, hospitalNumber: patient.hospitalNumber, allergies: patient.allergies },
      surgery: {
        procedure: selectedProcedure, date: scheduledDate || null, category: surgeryCategory, anaesthesia: anaesthesiaType,
        surgeon: surgeon ? actorName(surgeon) : null,
      },
      conditions: comorbidityGuidance.map(p => p.name),
      results: invResults as unknown as Record<string, string>,
      requested: requiredInvestigations.filter(i => selectedInvestigations.includes(i.type)).map(i => i.name),
      vitals,
      // One line per item AND size (gloves 7.5 and 8.0 are two lines to prepare).
      consumables: selectedConsumables.map(c => ({ id: lineKey(c), name: lineLabel(c), quantity: c.quantity })),
      currentReview: { asaClass, mallampati: mallampatiScore, airwayNotes: airwayAssessment, notes: preAnaestheticNotes, fitness: fitnessGrade },
      hospitalName: hospital?.name ?? null,
      sharedBy: actorName(user) || 'the surgeon',
      now: new Date(),
    });
  };

  /**
   * Accept what came back through a surgery link, on this device. The
   * anaesthetist's review is saved as the pre-anaesthetic review; nurses'
   * results fill step 2's boxes; their vital-sign sets become records (ids
   * derived from the submission, so accepting twice never doubles them).
   */
  const acceptSurgeryShare = async (sub: SurgerySubmissionRow) => {
    if (!user || !patient || !currentSurgery) throw new Error('Open this operation before accepting.');
    if (sub.kind === 'anaesthetist') {
      const a = anaesthetistApplication(sub.payload as AnaesthetistPayload, new Date(sub.submitted_at));
      await savePreAnaestheticReviewRecord(currentSurgery, patient, {
        asaClass: a.asaClass, mallampati: a.mallampati, airwayNotes: a.airwayNotes, notes: a.notes, fitness: a.fitness,
      }, { id: user.id });
      setAsaClass(a.asaClass); setMallampatiScore(a.mallampati); setAirwayAssessment(a.airwayNotes);
      setPreAnaestheticNotes(a.notes); setFitnessGrade(a.fitness);
      setSectionCompletion(prev => ({ ...prev, preanaesthetic: true }));
      return;
    }
    const p = sub.payload as NursePayload;
    const rows = vitalRows(sub.id, patient.id, p.vitals ?? [], user.id, sub.reviewer_name);
    for (const r of rows) {
      await db.vitalSigns.put(r);
      void syncRecord('vitalSigns', r as unknown as Record<string, unknown>);
    }
    if (p.results && Object.keys(p.results).length) {
      setInvResults(prev => mergeResults(prev as unknown as Record<string, string>, p.results).next as unknown as InvResultsState);
      toast('Results added to step 2 — save the step to keep them', { icon: '🧪' });
    }
  };

  const saveConference = async () => {
    if (currentSurgeryId) await SurgeryOps.update(currentSurgeryId, { conferenceCompletedAt: new Date() });
    setSectionCompletion(prev => ({ ...prev, conference: true }));
    toast.success('Conference notes saved');
  };

  /** The clinician reviewed the review's red flags: who, when, why it is safe. */
  const recordRedFlagReview = async (flags: string[]) => {
    if (!currentSurgeryId || !redFlagNote.trim()) { toast.error('Write why it is safe to proceed'); return; }
    await SurgeryOps.update(currentSurgeryId, {
      redFlagReview: {
        at: new Date(), by: user?.id || '', byName: `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim(),
        note: redFlagNote.trim(), flags: [...(currentSurgery?.redFlagReview?.flags ?? []), ...flags],
      },
    });
    setRedFlagNote('');
    toast.success('Red-flag review recorded');
  };

  const startSurgery = async () => {
    if (!currentSurgeryId) return;
    // Gate: readiness (or a recorded emergency override) and the WHO Sign in.
    const fresh = await loadReadiness(currentSurgeryId, 'theatre');
    const latest = await db.surgeries.get(currentSurgeryId);
    const decision = startSurgeryDecision(fresh, latest?.whoChecklist, overrideReason);
    if (!decision.allowed) {
      if (decision.checklistMissing.length) toast.error(`Complete first: ${decision.checklistMissing.join(', ')}`);
      else { setShowOverride(true); toast.error(`Not ready: ${decision.readinessMissing.join(', ')}`); }
      return;
    }
    try {
      await SurgeryOps.update(currentSurgeryId, {
        status: 'in-progress',
        actualStartTime: new Date(),
        ...(decision.overridden ? {
          readinessOverride: overrideRecord(decision, overrideReason, { id: user?.id || '', name: actorName(user) }, new Date()),
        } : {}),
      });
      setSurgeryStartTime(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
      toast.success('Surgery started');
    } catch (err) {
      toast.error('Failed to start surgery');
    }
  };

  const endSurgery = async () => {
    if (!currentSurgeryId) return;
    const latest = await db.surgeries.get(currentSurgeryId);
    const blockers = theatreStepBlockers('end', latest?.whoChecklist, latest?.woundClass);
    if (blockers.length) { toast.error(`Complete first: ${blockers.join(', ')}`); return; }
    try {
      await SurgeryOps.update(currentSurgeryId, {
        actualEndTime: new Date(),
        bloodLoss,
      });
      await saveIntraOp(false);
      setSurgeryEndTime(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
      setSectionCompletion(prev => ({ ...prev, surgery: true }));
      toast.success('Surgery ended');
    } catch (err) {
      toast.error('Failed to end surgery');
    }
  };

  /** The intra-operative record, stored on the surgery (not only in the draft). */
  const intraOpRecordNow = (): IntraOperativeRecord => ({
    anaesthesiaLog, vitalSignsLog, fluids: fluidInput, bloodLoss, specimens,
    findings: operativeFindings, procedurePerformed: procedurePerformed || selectedProcedure,
    preOperativeDiagnosis: preOpDiagnosis, postOperativeDiagnosis: postOpDiagnosis,
    startTime: surgeryStartTime ? new Date(surgeryStartTime) : currentSurgery?.actualStartTime,
    endTime: surgeryEndTime ? new Date(surgeryEndTime) : currentSurgery?.actualEndTime,
    recordedBy: user?.id, recordedAt: new Date(),
  });
  const saveIntraOp = async (announce = true) => {
    if (!currentSurgeryId) return;
    await saveIntraOpRecord(currentSurgeryId, intraOpRecordNow());
    if (announce) toast.success('Intra-operative record saved');
  };

  /** The structured note as the editor, the checks, the save and the PDF see it. */
  const structuredView = useMemo<StructuredPostOpNote>(() => ({
    ...structuredNote,
    note: {
      ...structuredNote.note,
      procedureName: structuredNote.note.procedureName ?? (currentSurgery?.procedureName || null),
      procedurePerformed: procedurePerformed || selectedProcedure || null,
      postOpDiagnosis: postOpDiagnosis || null,
      findings: operativeFindings || null,
      estimatedBloodLossMl: bloodLoss > 0 ? bloodLoss : null,
    },
  }), [structuredNote, currentSurgery?.procedureName, procedurePerformed, selectedProcedure, postOpDiagnosis, operativeFindings, bloodLoss]);
  const structuredProblems = useMemo(() => checkStructuredNote(structuredView), [structuredView]);
  const onStructuredChange = (next: StructuredPostOpNote) => {
    const n = next.note;
    setProcedurePerformed(typeof n.procedurePerformed === 'string' ? n.procedurePerformed : '');
    setPostOpDiagnosis(typeof n.postOpDiagnosis === 'string' ? n.postOpDiagnosis : '');
    setOperativeFindings(typeof n.findings === 'string' ? n.findings : '');
    setBloodLoss(typeof n.estimatedBloodLossMl === 'number' ? n.estimatedBloodLossMl : 0);
    setSpecimens(legacySpecimens(next.specimens));
    setStructuredNote(next);
  };

  const savePostOpNotes = async () => {
    if (!currentSurgeryId || !patientId || !currentSurgery || !patient || !user) return;
    const blocking = blockingProblems(structuredProblems);
    if (blocking.length) {
      toast.error(`Cannot save yet: ${blocking[0].message}${blocking.length > 1 ? ` (+${blocking.length - 1} more)` : ''}`);
      return;
    }
    try {
      await saveIntraOp(false);
      // The SAME db.postOperativeNotes record the full post-op note form
      // writes (one per surgery); also marks the operation done.
      const fresh = (await db.surgeries.get(currentSurgeryId)) ?? currentSurgery;
      await upsertPostOpNote(fresh, patient, {
        preOperativeDiagnosis: preOpDiagnosis, postOperativeDiagnosis: postOpDiagnosis,
        procedurePerformed: procedurePerformed || selectedProcedure, findings: operativeFindings,
        complications: gradedComplications, bloodLoss, specimens,
        structured: structuredView,
      }, user.id);
      setComplications(gradedComplications.map(complicationText).join('; '));
      setSectionCompletion(prev => ({ ...prev, postop: true }));
      toast.success('Post-operative note saved');
      setShowFollowUpPlanner(true);
    } catch (err) {
      console.error(err);
      toast.error('Failed to save post-op notes');
    }
  };

  const savePostOpMeds = async () => {
    if (!patientId || postOpMeds.length === 0) {
      toast.error('Add at least one medication');
      return;
    }
    if (!postOpSafety.ready) {
      toast.error(postOpSafety.problems[0] || 'Complete the prescribing safety check first');
      return;
    }
    try {
      for (const [i, med] of postOpMeds.entries()) {
        const safetyOverrides = postOpSafety.overridesFor(postOpKey(med, i));
        const rx: Prescription = {
          id: uuidv4(),
          patientId,
          hospitalId: user?.hospitalId || '',
          encounterId: currentSurgeryId,
          medications: [{
            name: med.drug,
            dosage: med.dose,
            route: med.route as any,
            frequency: med.frequency as any,
            duration: med.duration,
            instructions: `Post-operative medication for ${selectedProcedure}`,
            ...(safetyOverrides.length ? { safetyOverrides } : {}),
          }],
          notes: postOpSafety.note(),
          diagnosis: postOpDiagnosis || selectedProcedure,
          prescribedBy: user?.id || '',
          prescribedByName: `${user?.firstName} ${user?.lastName}`,
          prescribedAt: new Date(),
          status: 'pending',
          createdAt: new Date(),
          updatedAt: new Date(),
        } as any;
        await PrescriptionOps.create(rx);
      }
      setSectionCompletion(prev => ({ ...prev, medications: true }));
      toast.success('Post-operative medications prescribed');
    } catch (err) {
      toast.error('Failed to save medications');
    }
  };

  // ========================================
  // PDF GENERATORS (per section)
  // ========================================
  /**
   * Printable preoperative workup — the required investigations with the
   * reason each is demanded and the level it must reach. This was the most
   * useful output of the old Preoperative Planning page; it survives here,
   * driven by the same protocol library.
   */
  const downloadPreopWorkupPDF = () => {
    if (!patient) return;
    const hospInfo = { name: hospital?.name || 'Hospital', address: hospital?.address, phone: hospital?.phone };
    generateWorkflowPDF('Preoperative Workup', patient, hospInfo, [
      {
        heading: 'Case',
        rows: [
          ['Procedure', selectedProcedure || 'Not yet selected'],
          ['Category', `${surgeryCategory} (${surgeryType})`],
          ['Anaesthesia', anaesthesiaType],
          ['Comorbidities', comorbidityGuidance.map(p => p.name).join(', ') || 'None recorded'],
          ['Suggested ASA', suggestedAsa],
        ],
      },
      {
        heading: 'Required Investigations',
        rows: requiredInvestigations.map(inv => [
          `${inv.name} (${REQUIREMENT_META[inv.requirement].label})`,
          `${inv.rationale}. Expected: ${inv.expectedValue}. Minimum safe: ${inv.minSafeLevel}.`,
        ] as [string, string]),
      },
      ...(comorbidityGuidance.length ? [{
        heading: 'Optimisation Before Surgery',
        rows: comorbidityGuidance.flatMap(p =>
          p.optimizations
            .filter(o => o.priority === 'critical' || o.priority === 'important')
            .map(o => [`${p.name} (${o.priority})`, o.recommendation] as [string, string])),
      }] : []),
    ]);
  };

  const downloadEstimatePDF = () => {
    if (!patient) return;
    const hospInfo = { name: hospital?.name || 'Hospital', address: hospital?.address, phone: hospital?.phone };
    const surgeon = surgeons.find(s => s.id === surgeonId);
    generateWorkflowPDF('Surgical Fee Estimate', patient, hospInfo, [
      {
        heading: 'Procedure',
        rows: [
          ['Procedure', selectedProcedure],
          ['Category', surgeryCategory],
          ['Anaesthesia', anaesthesiaType],
        ],
      },
      {
        heading: 'Fee Breakdown',
        rows: [
          ['Surgeon Fee', formatNaira(surgeonFee)],
          ...(assistantFeeIncluded ? [['Assistant Fee (20%)', formatNaira(assistantFee)] as [string, string]] : []),
          ['Anaesthesia Fee', formatNaira(anaesthesiaFee)],
          ['Consumables', formatNaira(consumablesTotal)],
          ['Total Estimate', formatNaira(totalEstimate)],
        ],
      },
      {
        heading: 'Surgical Team',
        rows: [
          ['Surgeon', surgeon ? `${surgeon.firstName} ${surgeon.lastName}` : 'TBD'],
          ['Assistant', allUsers?.find(u => u.id === assistantId) ? `${allUsers.find(u => u.id === assistantId)!.firstName} ${allUsers.find(u => u.id === assistantId)!.lastName}` : 'TBD'],
          ['Anaesthetist', allUsers?.find(u => u.id === anaesthetistId) ? `${allUsers.find(u => u.id === anaesthetistId)!.firstName} ${allUsers.find(u => u.id === anaesthetistId)!.lastName}` : 'TBD'],
        ],
      },
    ]);
  };

  const downloadPostOpNotesPDF = () => {
    if (!patient) return;
    const hospInfo = { name: hospital?.name || 'Hospital', address: hospital?.address, phone: hospital?.phone };
    generateWorkflowPDF('Post-Operative Notes', patient, hospInfo, [
      {
        heading: 'Operative Details',
        rows: [
          ['Pre-op Diagnosis', preOpDiagnosis],
          ['Post-op Diagnosis', postOpDiagnosis],
          ['Procedure Performed', procedurePerformed || selectedProcedure],
          ['Findings', operativeFindings],
          ['Complications', gradedComplications.map(complicationText).join('; ') || complications || 'None'],
          ['Blood Loss (mL)', `${bloodLoss}`],
          ['Surgery Start', surgeryStartTime ? format(new Date(surgeryStartTime), 'dd/MM/yyyy HH:mm') : 'N/A'],
          ['Surgery End', surgeryEndTime ? format(new Date(surgeryEndTime), 'dd/MM/yyyy HH:mm') : 'N/A'],
        ],
      },
      ...structuredNoteSections(structuredView, ['procedurePerformed', 'postOpDiagnosis', 'findings', 'estimatedBloodLossMl']),
      // Structured specimens print in "Closure and dressing"; say "None" only when there are none.
      ...(structuredView.specimens.length ? [] : [{ heading: 'Specimens', rows: [['Specimens', 'None']] as [string, string][] }]),
      {
        heading: 'Post-operative Medications',
        rows: postOpMeds.length > 0
          ? postOpMeds.map((m, i): [string, string] => [`Rx ${i + 1}`, `${m.drug} ${m.dose} ${m.route} ${m.frequency} x ${m.duration}`])
          : [['Medications', 'As prescribed']],
      },
    ]);
  };

  // Navigation helpers
  const currentSectionIndex = SECTIONS.findIndex(s => s.id === activeSection);
  const goNext = () => { if (currentSectionIndex < SECTIONS.length - 1) setActiveSection(SECTIONS[currentSectionIndex + 1].id); };
  const goPrev = () => { if (currentSectionIndex > 0) setActiveSection(SECTIONS[currentSectionIndex - 1].id); };

  // ---- Loading state ----
  // Patient selector when no patientId in URL
  const [patientSearch, setPatientSearch] = useState('');
  const allPatients = useLiveQuery(() => db.patients.toArray(), []);
  const filteredPatients = allPatients?.filter(p => {
    if (!patientSearch || patientSearch.length < 2) return false;
    const q = patientSearch.toLowerCase();
    return (
      p.firstName?.toLowerCase().includes(q) ||
      p.lastName?.toLowerCase().includes(q) ||
      p.hospitalNumber?.toLowerCase().includes(q)
    );
  }) || [];

  if (!patientId) {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Surgical Workflow</h1>
          <p className="text-gray-500 mb-6">Select a patient to begin the surgical workflow</p>
          <div className="bg-white rounded-xl shadow p-6">
            <label className="block text-sm font-medium text-gray-700 mb-2">Search Patient</label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
              <input
                type="text"
                value={patientSearch}
                onChange={e => setPatientSearch(e.target.value)}
                placeholder="Type patient name or hospital number..."
                className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {filteredPatients.length > 0 && (
              <div className="mt-2 border rounded-lg max-h-80 overflow-y-auto">
                {filteredPatients.slice(0, 20).map(p => (
                  <button
                    key={p.id}
                    onClick={() => navigate(`/surgery/workflow/${p.id}`)}
                    className="w-full text-left px-4 py-3 hover:bg-blue-50 border-b flex justify-between items-center"
                  >
                    <div>
                      <span className="font-medium">{patientFullName(p)}</span>
                      <span className="text-gray-400 ml-2 text-sm">({p.hospitalNumber})</span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                  </button>
                ))}
              </div>
            )}
            {patientSearch.length >= 2 && filteredPatients.length === 0 && (
              <p className="text-gray-400 text-sm mt-3">No patients found matching "{patientSearch}"</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
      </div>
    );
  }

  // ========================================
  // RENDER
  // ========================================
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Top Header */}
      <div className="bg-white border-b px-4 py-3">
        <div className="flex items-center justify-between">
          <button onClick={() => navigate(-1)} className="flex items-center text-gray-600 hover:text-gray-900">
            <ChevronLeft className="w-5 h-5 mr-1" /> Back
          </button>
          <div className="text-center">
            <h1 className="text-lg font-bold text-gray-900">Surgical Workflow</h1>
            <p className="text-sm text-gray-500">
              {patientFullName(patient)} - {patient.hospitalNumber}
            </p>
          </div>
          <div className="text-right text-sm text-gray-500 max-w-[120px] sm:max-w-xs truncate">
            {selectedProcedure || 'No procedure'}
          </div>
        </div>
      </div>

      {/* Readiness: one answer from the records, each gap linked to its section */}
      {currentSurgeryId && currentSurgery?.status !== 'completed' && (
        <div className="px-3 pt-3 lg:max-w-7xl lg:mx-auto">
          <ReadinessPanel
            readiness={theatreReadiness}
            title={currentSurgery?.bookingApproval ? 'Readiness for theatre' : 'Readiness'}
            onSection={s => setActiveSection(s as SectionId)}
            defaultOpen={false}
          />
        </div>
      )}
      {/* Surgical fitness: labs, vitals, conditions and the planned anaesthesia → proceed / optimise / postpone */}
      {patientId && currentSurgery?.status !== 'completed' && (
        <div className="px-3 pt-2 lg:max-w-7xl lg:mx-auto">
          <SurgicalFitnessButton patientId={patientId} surgeryId={currentSurgeryId || null}
            surgery={{ procedureName: selectedProcedure, category: surgeryCategory, type: surgeryType, anaesthesiaType }} />
        </div>
      )}
      {/* PIN-protected link for the nurses: results, 48 h vital signs, ECG photo, consumables to prepare */}
      {patientId && currentSurgeryId && currentSurgery?.status !== 'completed' && (
        <div className="px-3 pt-2 lg:max-w-7xl lg:mx-auto">
          <button type="button" onClick={() => setShareKind('nurse')} data-testid="share-with-nurses"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100">
            <Share2 className="w-4 h-4" aria-hidden="true" /> Share with nurses (results, vitals, consumables)
          </button>
        </div>
      )}

      {/* Section Navigation - Horizontal scroll on mobile, hidden on lg (sidebar takes over) */}
      <div className="bg-white border-b overflow-x-auto lg:hidden">
        <div className="flex min-w-max">
          {SECTIONS.map((section) => {
            const Icon = section.icon;
            const isActive = activeSection === section.id;
            const isComplete = sectionCompletion[section.id];
            return (
              <button
                key={section.id}
                onClick={() => setActiveSection(section.id)}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${
                  isActive
                    ? 'border-blue-600 text-blue-700 bg-blue-50'
                    : isComplete
                    ? 'border-green-500 text-green-700 bg-green-50'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                }`}
              >
                {isComplete ? <CheckCircle className="w-3.5 h-3.5 text-green-500" /> : <Icon className="w-3.5 h-3.5" />}
                <span>{section.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Layout: vertical sidebar (lg+) + content */}
      <div className="lg:flex lg:items-start lg:gap-4 lg:max-w-7xl lg:mx-auto lg:p-4">
        {/* Vertical Section Sidebar (lg+) */}
        <aside className="hidden lg:block lg:w-64 lg:flex-shrink-0 lg:sticky lg:top-4 lg:self-start">
          <div className="bg-white rounded-lg shadow border border-gray-200 overflow-hidden">
            <div className="px-3 py-2 border-b bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-600">
              Workflow steps
            </div>
            <nav className="flex flex-col">
              {SECTIONS.map((section) => {
                const Icon = section.icon;
                const isActive = activeSection === section.id;
                const isComplete = sectionCompletion[section.id];
                return (
                  <button
                    key={section.id}
                    onClick={() => setActiveSection(section.id)}
                    className={`flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-left border-l-4 transition-colors ${
                      isActive
                        ? 'border-blue-600 text-blue-700 bg-blue-50'
                        : isComplete
                        ? 'border-green-500 text-green-700 hover:bg-green-50'
                        : 'border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                    }`}
                  >
                    {isComplete ? (
                      <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                    ) : (
                      <Icon className="w-4 h-4 flex-shrink-0" />
                    )}
                    <span className="truncate">{section.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="px-3 py-2 border-t bg-gray-50 text-[11px] text-gray-500">
              {Object.values(sectionCompletion).filter(Boolean).length} / {SECTIONS.length} completed
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="max-w-5xl mx-auto p-3 sm:p-4 lg:p-0 lg:flex-1 lg:max-w-none lg:min-w-0">
        {/* ==================== SECTION 1: PLANNING ==================== */}
        {activeSection === 'planning' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Preoperative Planning & Risk Assessment</h2>

              {/* Procedure Search */}
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Procedure Name</label>
                <input
                  value={procedureSearch || selectedProcedure}
                  onChange={e => { setProcedureSearch(e.target.value); setSelectedProcedure(''); }}
                  placeholder="Search procedures..."
                  className="w-full border rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500"
                />
                {filteredProcedures.length > 0 && !selectedProcedure && (
                  <div className="border rounded-lg mt-1 max-h-40 overflow-y-auto bg-white shadow-lg">
                    {filteredProcedures.slice(0, 10).map(p => (
                      <button key={p.id} onClick={() => { setSelectedProcedure(p.name); setProcedureSearch(''); setSurgeonFee(p.defaultFee || 0); }}
                        className="w-full text-left px-3 py-2 hover:bg-blue-50 text-sm border-b">
                        {p.name} <span className="text-gray-400">- {p.category}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Surgery Type</label>
                  <select value={surgeryType} onChange={e => setSurgeryType(e.target.value as any)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="elective">Elective</option>
                    <option value="emergency">Emergency</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
                  <select value={surgeryCategory} onChange={e => setSurgeryCategory(e.target.value as any)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="minor">Minor</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="major">Major</option>
                    <option value="super_major">Super Major</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Scheduled Date</label>
                  <input type="date" value={scheduledDate} onChange={e => setScheduledDate(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2" />
                </div>
              </div>

              {/* Comorbidities — drive the whole WHO-aligned workup */}
              <div className="mb-4">
                <h3 className="text-sm font-bold text-gray-800 mb-1">Comorbidities</h3>
                <p className="text-xs text-gray-500 mb-2">
                  These determine the required investigations, the optimisation plan and whether
                  it is safe to proceed.
                </p>
                {(() => {
                  const fromRecord = COMORBIDITY_PROTOCOLS.filter(p => comorbidities.includes(p.category) && planningPrefill.comorbidities?.[p.category]);
                  return fromRecord.length > 0 && (
                    <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded px-2 py-1 mb-2" data-testid="comorbidity-prefill-note">
                      Prefilled from the patient&apos;s record (tap a chip to change):{' '}
                      {fromRecord.map(p => `${p.name} (${planningPrefill.comorbidities![p.category]})`).join('; ')}
                    </p>
                  );
                })()}
                <div className="flex flex-wrap gap-1.5">
                  {COMORBIDITY_PROTOCOLS.map(p => {
                    const active = comorbidities.includes(p.category);
                    return (
                      <button
                        key={p.category}
                        type="button"
                        onClick={() => setComorbidities(prev =>
                          prev.includes(p.category)
                            ? prev.filter(c => c !== p.category)
                            : [...prev.filter(c => c !== 'none'), p.category])}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-gray-600 border-gray-300 hover:border-gray-400'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Protocol guidance for the selected comorbidities */}
              {comorbidityGuidance.length > 0 && (
                <div className="mb-4 space-y-2">
                  {comorbidityGuidance.map(p => {
                    const critical = p.optimizations.filter(o => o.priority === 'critical');
                    return (
                      <div key={p.category} className="border rounded-lg p-3 bg-blue-50/50 border-blue-200">
                        <h4 className="text-sm font-bold text-gray-800">{p.name}</h4>
                        <p className="text-xs text-gray-600 mb-2">{p.description}</p>

                        {critical.length > 0 && (
                          <div className="mb-2">
                            <p className="text-xs font-semibold text-gray-700">Critical optimisation</p>
                            <ul className="text-xs text-gray-700 list-disc list-inside space-y-0.5">
                              {critical.map((o, i) => <li key={i}>{o.recommendation}</li>)}
                            </ul>
                          </div>
                        )}

                        {p.redFlags.length > 0 && (
                          <div className="mb-2">
                            <p className="text-xs font-semibold text-red-700 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" /> Red flags — do not proceed
                            </p>
                            <ul className="text-xs text-red-700 list-disc list-inside space-y-0.5">
                              {p.redFlags.map((f, i) => <li key={i}>{f}</li>)}
                            </ul>
                          </div>
                        )}

                        {p.anaesthesiaConsiderations.length > 0 && (
                          <details className="text-xs">
                            <summary className="cursor-pointer text-gray-600 font-medium">
                              Anaesthesia considerations ({p.anaesthesiaConsiderations.length})
                            </summary>
                            <ul className="list-disc list-inside space-y-0.5 mt-1 text-gray-700">
                              {p.anaesthesiaConsiderations.map((c, i) => <li key={i}>{c}</li>)}
                            </ul>
                          </details>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* ASA & Mallampati */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">ASA Classification</label>
                  <select value={asaClass} onChange={e => { asaTouched.current = true; setPlanningPrefill(x => ({ ...x, asa: undefined })); setAsaClass(Number(e.target.value) as any); }}
                    className="w-full border rounded-lg px-3 py-2">
                    {ASA_CLASSES.map(a => (
                      <option key={a.value} value={a.value}>{a.label}</option>
                    ))}
                  </select>
                  {planningPrefill.asa && (
                    <p className="text-xs text-teal-800 mt-1" data-testid="asa-prefill-note">
                      Prefilled from the patient&apos;s record ({planningPrefill.asa}): change it if the patient&apos;s state has changed.
                    </p>
                  )}
                  {/* Advisory only — the anaesthetist assigns the final class. */}
                  {comorbidities.length > 0 && ASA_ROMAN[asaClass] !== suggestedAsa && (
                    <p className="text-xs text-amber-700 mt-1">
                      Protocol suggests ASA {suggestedAsa} for the recorded comorbidities.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Mallampati Score</label>
                  <select value={mallampatiScore} onChange={e => setMallampatiScore(Number(e.target.value) as any)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value={1}>Class I - Soft palate, fauces, uvula, pillars visible</option>
                    <option value={2}>Class II - Soft palate, fauces, uvula visible</option>
                    <option value={3}>Class III - Soft palate, base of uvula visible</option>
                    <option value={4}>Class IV - Hard palate only visible</option>
                  </select>
                </div>
              </div>

              {/* Caprini VTE */}
              <div className="mb-4">
                <h3 className="text-sm font-bold text-gray-800 mb-2">
                  Caprini VTE Risk Score: <span className={`${capriniScore >= 5 ? 'text-red-600' : capriniScore >= 3 ? 'text-yellow-600' : 'text-green-600'}`}>{capriniScore} ({capriniRisk})</span>
                </h3>
                {planningPrefill.caprini && Object.keys(planningPrefill.caprini).some(i => capriniFactors[Number(i)]) && (
                  <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded px-2 py-1 mb-2" data-testid="caprini-prefill-note">
                    Items marked &quot;from record&quot; were ticked from the patient&apos;s record. Check each one; untick any that no longer applies.
                  </p>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1">
                  {CAPRINI_FACTORS.map((factor, i) => (
                    <label key={i} className="flex items-center gap-2 text-sm py-1">
                      <input type="checkbox" checked={capriniFactors[i]}
                        onChange={e => { const f = [...capriniFactors]; f[i] = e.target.checked; setCapriniFactors(f); }}
                        className="rounded border-gray-300" />
                      {factor.label} <span className="text-gray-400">(+{factor.score})</span>
                      {capriniFactors[i] && planningPrefill.caprini?.[i] && (
                        <span className="text-xs text-teal-700" title={planningPrefill.caprini[i]}>from record: {planningPrefill.caprini[i]}</span>
                      )}
                    </label>
                  ))}
                </div>
              </div>

              {/* RCRI */}
              <div className="mb-4">
                <h3 className="text-sm font-bold text-gray-800 mb-2">
                  RCRI Cardiac Risk: <span className={`${rcriScore >= 3 ? 'text-red-600' : rcriScore >= 2 ? 'text-yellow-600' : 'text-green-600'}`}>{rcriScore} factors ({rcriRisk} MACE risk)</span>
                </h3>
                <div className="space-y-1">
                  {RCRI_FACTORS.map((factor, i) => (
                    <label key={i} className="flex items-center gap-2 text-sm py-1">
                      <input type="checkbox" checked={rcriFactors[i]}
                        onChange={e => { const f = [...rcriFactors]; f[i] = e.target.checked; setRcriFactors(f); }}
                        className="rounded border-gray-300" />
                      {factor}
                    </label>
                  ))}
                </div>
              </div>

              {/* NPO & Notes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={npoStatus} onChange={e => setNpoStatus(e.target.checked)}
                    className="rounded border-gray-300" />
                  <span className="font-medium">NPO (Nil Per Os) Status Confirmed</span>
                </label>
              </div>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Special Instructions / Risk Notes</label>
                <textarea value={riskNotes} onChange={e => setRiskNotes(e.target.value)} rows={3}
                  className="w-full border rounded-lg px-3 py-2" placeholder="Any additional risk notes..." />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <button onClick={savePlanningSection} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                  <Save className="w-4 h-4" /> Save Planning
                </button>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Investigations <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 2: INVESTIGATIONS ==================== */}
        {activeSection === 'investigations' && (
          <div className="space-y-4">
            {/* Investigation Request Card */}
            <div className="bg-white rounded-lg shadow p-4 sm:p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Investigation Requests</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Priority</label>
                  <select value={investigationPriority} onChange={e => setInvestigationPriority(e.target.value as any)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="routine">Routine</option>
                    <option value="urgent">Urgent</option>
                    <option value="stat">STAT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Clinical Details</label>
                  <input value={clinicalDetails} onChange={e => setClinicalDetails(e.target.value)}
                    placeholder="Clinical indication..." className="w-full border rounded-lg px-3 py-2" />
                </div>
              </div>
              <div className="mb-4">
                <div className="flex items-start justify-between gap-3 mb-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-gray-800">Required Investigations</h3>
                    <p className="text-xs text-gray-500">
                      Derived from the comorbidities, procedure category, anaesthesia and patient
                      age recorded in section 1 — not a fixed list.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedInvestigations(
                      requiredInvestigations
                        .filter(i => i.requirement === 'mandatory')
                        .map(i => i.type),
                    )}
                    className="text-xs px-2.5 py-1.5 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50"
                  >
                    Select all mandatory
                  </button>
                </div>

                <div className="space-y-1.5">
                  {requiredInvestigations.map(inv => {
                    const mapped = toAppInvestigation(inv.type);
                    const alreadyRequested = investigations?.some(
                      i => i.status !== 'cancelled' &&
                        (i.type === mapped.type) &&
                        (!mapped.isGeneric || (i.clinicalDetails || '').includes(inv.name)),
                    );
                    const meta = REQUIREMENT_META[inv.requirement];
                    return (
                      <label
                        key={inv.type}
                        className={`flex items-start gap-2.5 text-sm p-2 rounded-lg border ${
                          alreadyRequested ? 'bg-green-50 border-green-200' : 'border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        <input type="checkbox"
                          checked={selectedInvestigations.includes(inv.type) || !!alreadyRequested}
                          disabled={!!alreadyRequested}
                          onChange={e => {
                            if (e.target.checked) setSelectedInvestigations(prev => [...prev, inv.type]);
                            else setSelectedInvestigations(prev => prev.filter(t => t !== inv.type));
                          }}
                          className="rounded border-gray-300 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-gray-800">{inv.name}</span>
                            <span className={`text-[11px] px-1.5 py-0.5 rounded border ${meta.className}`}>
                              {meta.label}
                            </span>
                            {alreadyRequested && <span className="text-xs text-green-700">requested</span>}
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5">{inv.rationale}</p>
                          <p className="text-xs text-gray-400">
                            Expected: {inv.expectedValue} · Min safe: {inv.minSafeLevel}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                  {requiredInvestigations.length === 0 && (
                    <p className="text-sm text-gray-400 py-2">
                      Record the procedure and any comorbidities in section 1 to generate the workup.
                    </p>
                  )}
                </div>
              </div>
              {investigations && investigations.length > 0 && (
                <div className="mb-4 border rounded-lg p-3 bg-gray-50">
                  <h3 className="text-sm font-bold text-gray-800 mb-2">Investigation Status</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {investigations.map(inv => (
                      <div key={inv.id} className="flex items-center justify-between text-sm py-1 border-b last:border-0">
                        <span className="text-gray-700 capitalize">{inv.type.replace(/_/g,' ')}</span>
                        <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                          inv.status === 'completed' ? 'bg-green-100 text-green-800' :
                          inv.status === 'processing' ? 'bg-yellow-100 text-yellow-800' :
                          'bg-blue-100 text-blue-800'
                        }`}>{inv.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 justify-between">
                <div className="flex gap-2 flex-wrap">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1 text-sm">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={saveInvestigationsSection} className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2 text-sm">
                    <Save className="w-4 h-4" /> Request Investigations
                  </button>
                </div>
                <button onClick={() => setShowResultsPanel(v => !v)}
                  className="bg-purple-600 text-white px-4 py-2 rounded-lg hover:bg-purple-700 flex items-center gap-2 text-sm">
                  <FlaskConical className="w-4 h-4" />
                  {showResultsPanel ? 'Hide' : 'Enter / View'} Results
                  {sectionCompletion.investigations && <CheckCircle className="w-3 h-3 text-green-300" />}
                </button>
              </div>
            </div>

            {/* ===== INVESTIGATION ANALYSIS & RESULTS PANEL ===== */}
            {showResultsPanel && (
              <div className="bg-white rounded-lg shadow overflow-hidden">
                {/* Panel Header with OCR */}
                <div className="bg-gradient-to-r from-purple-700 to-indigo-700 px-4 sm:px-6 py-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <FlaskConical className="w-5 h-5" /> Investigation Analysis &amp; Results
                      </h2>
                      <p className="text-purple-200 text-sm mt-0.5">Enter manually or scan lab result image with AI OCR</p>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <input ref={ocrFileRef} type="file" accept="image/*" className="hidden"
                        onChange={e => { const f = e.target.files?.[0]; if (f) { handleOCRScan(f); e.target.value = ''; } }} />
                      <button
                        onClick={() => ocrFileRef.current?.click()}
                        disabled={isOCRScanning}
                        className="bg-white text-purple-700 px-4 py-2 rounded-lg font-semibold text-sm hover:bg-purple-50 flex items-center gap-2 disabled:opacity-60 shadow">
                        {isOCRScanning ? (
                          <><div className="w-4 h-4 border-2 border-purple-700 border-t-transparent rounded-full animate-spin" /> Scanning...</>
                        ) : (
                          <><ScanLine className="w-4 h-4" /> Scan Lab Result</>
                        )}
                      </button>
                      <button onClick={() => setInvResults(emptyInvResults())}
                        className="bg-purple-800 text-white px-3 py-2 rounded-lg text-sm hover:bg-purple-900 flex items-center gap-1">
                        <X className="w-3 h-3" /> Clear
                      </button>
                    </div>
                  </div>
                  <p className="text-purple-200 text-xs mt-2 flex items-center gap-1">
                    <ScanLine className="w-3 h-3" />
                    Supports handwritten &amp; typed Nigerian lab reports • Read by Claude (saved first if offline) • Auto eGFR calculation
                  </p>
                  <FieldScanBanner target={labScanTarget} patientId={patient?.id ?? patientId ?? null}
                    onApply={fillFromLabText} className="mt-2" />
                </div>

                <div className="p-4 sm:p-6 space-y-6">
                  {Object.keys(invSeeded).some(f => isSeeded(f, invResults as unknown as Record<string, string>, invSeeded)) && (
                    <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded px-3 py-2" data-testid="results-seed-note">
                      Values marked &quot;from record&quot; were filled from the patient&apos;s record (Results and Laboratory, last 30 days; HbA1c 90).
                      Replace any you have newer results for: what you type is never overwritten, and only your own entries are saved back to the record.
                    </p>
                  )}
                  {/* ── Inline helper to render a result field ── */}
                  {(() => {
                    const seededNote = (field: keyof InvResultsState) => (isSeeded(field, invResults as unknown as Record<string, string>, invSeeded)
                      ? <span className="text-xs text-teal-700 block" data-testid={`seeded-${field}`}>{seedLabel(invSeeded[field])}</span>
                      : null);
                    const R = invResults as unknown as Record<string, string>;
                    /** Switch a selector: every box sharing the unit moves its number to the new unit (and a record-filled value stays marked as the record's). */
                    const changeUnit = (field: string, to: string) => {
                      const fu = FIELD_UNITS[field];
                      const from = fieldUnit(field, R);
                      if (!fu || !from || from === to) return;
                      const fields = Object.keys(FIELD_UNITS).filter(f => FIELD_UNITS[f].unitField === fu.unitField);
                      const patch: Record<string, string> = { [fu.unitField]: to };
                      const marks: SeedMarks = {};
                      for (const f of fields) {
                        patch[f] = convertText(fu.analyte, R[f] ?? '', from, to);
                        if (isSeeded(f, R, invSeeded)) marks[f] = { ...invSeeded[f], value: patch[f] };
                      }
                      setInvResults(prev => ({ ...prev, ...patch }));
                      if (Object.keys(marks).length) setInvSeeded(prev => ({ ...prev, ...marks }));
                    };
                    const ir = (field: keyof InvResultsState, label: string, fixedUnit: string, fixedPlaceholder: string, fixedRange?: string) => {
                      const fu = FIELD_UNITS[field];
                      const unit = fieldUnit(field, R) ?? fixedUnit;
                      const [placeholder, normalRange] = UNIT_HINTS[field]?.[unit] ?? [fixedPlaceholder, fixedRange];
                      const unitCtx = field === 'creatinine' || field === 'fastingGlucose' || field === 'randomGlucose' ? unit : undefined;
                      const flag = getResultFlag(field, flagValue(field, invResults), unitCtx);
                      const differs = recordDisagreement(field, R, recordLabs, invSeeded, new Date());
                      const unitEl = fu
                        ? <UnitSelect analyte={fu.analyte} value={unit} onChange={u => changeUnit(field, u)} data-testid={`unit-${field}`} />
                        : unit ? <span className="text-xs text-gray-400 whitespace-nowrap shrink-0 hidden xs:block">{unit}</span> : null;
                      return (
                        <div key={field} className="space-y-1">
                          <div className="flex items-center justify-between flex-wrap gap-x-2">
                            <label className="text-xs font-medium text-gray-600">{label}</label>
                            {normalRange && <span className="text-xs text-gray-400">Ref: {normalRange}</span>}
                          </div>
                          <div className="flex items-center gap-1">
                            <input
                              value={invResults[field]}
                              onChange={e => setInvResults(prev => ({ ...prev, [field]: e.target.value }))}
                              placeholder={placeholder}
                              className={`flex-1 min-w-0 border rounded-lg px-2 py-2 text-sm focus:ring-2 focus:ring-purple-400 ${
                                flag === 'critical' ? 'border-red-400 bg-red-50' :
                                flag === 'warning' ? 'border-yellow-400 bg-yellow-50' :
                                flag === 'normal' ? 'border-green-400 bg-green-50' : 'border-gray-300'
                              }`}
                            />
                            {unitEl}
                            {flag === 'critical' && <span title="Critical value"><AlertTriangle className="w-4 h-4 text-red-500 shrink-0" /></span>}
                            {flag === 'warning' && <span title="Abnormal"><AlertTriangle className="w-4 h-4 text-yellow-500 shrink-0" /></span>}
                            {flag === 'normal' && <span title="Normal"><CheckCircle className="w-4 h-4 text-green-500 shrink-0" /></span>}
                          </div>
                          {!fu && unit && <span className="text-xs text-gray-400 block xs:hidden">{unit}</span>}
                          {seededNote(field)}
                          {differs && (
                            <span className="text-xs text-amber-700 block" data-testid={`record-differs-${field}`}
                              title={`The patient's record (${differs.source}) has a different value. The value in the box is the one used.`}>
                              {differs.text}
                            </span>
                          )}
                        </div>
                      );
                    };

                    return (
                      <>
                        {/* ── Serology ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2 pb-1 border-b">
                            <Eye className="w-4 h-4 text-purple-600" /> Serology &amp; Infectious Disease
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            {(['hiv','hepatitisB','hepatitisC'] as const).map((field) => {
                              const labels: Record<string,string> = { hiv:'HIV 1&2 Screening', hepatitisB:'Hepatitis B (HBsAg)', hepatitisC:'Hepatitis C (Anti-HCV)' };
                              const dateFields: Record<string, keyof InvResultsState> = { hiv:'hivDate', hepatitisB:'hepatitisBDate', hepatitisC:'hepatitisCDate' };
                              return (
                                <div key={field} className="space-y-1">
                                  <label className="text-xs font-medium text-gray-600">{labels[field]}</label>
                                  <span className="text-xs text-gray-400 block">Normal: Non-Reactive</span>
                                  <select value={invResults[field]} onChange={e => setInvResults(p => ({...p, [field]: e.target.value}))}
                                    className={`w-full border rounded-lg px-3 py-2 text-sm ${invResults[field] === 'Reactive' ? 'border-yellow-400 bg-yellow-50' : invResults[field] === 'Non-Reactive' ? 'border-green-400 bg-green-50' : 'border-gray-300'}`}>
                                    <option value="">Select result...</option>
                                    <option value="Non-Reactive">Non-Reactive</option>
                                    <option value="Reactive">Reactive ⚠</option>
                                    <option value="Indeterminate">Indeterminate</option>
                                  </select>
                                  <input type="date" value={invResults[dateFields[field]]} onChange={e => setInvResults(p => ({...p, [dateFields[field]]: e.target.value}))}
                                    className="w-full border border-gray-200 rounded px-2 py-1 text-xs" />
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* ── FBC ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2 pb-1 border-b">
                            <Activity className="w-4 h-4 text-red-500" /> Full Blood Count (FBC)
                            <span className="text-red-500 text-xs font-normal">mandatory</span>
                          </h3>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {ir('haemoglobin', 'Haemoglobin (Hb)', 'g/dL', 'e.g. 12.5', '12–17 g/dL')}
                            {ir('platelets', 'Platelets', '×10⁹/L', 'e.g. 200', '150–450')}
                            {ir('wbc', 'WBC', '×10⁹/L', 'e.g. 7.5', '4–11')}
                            {ir('pcv', 'PCV/Haematocrit', '%', 'e.g. 38', '36–50')}
                          </div>
                          <div className="flex justify-end mt-2">
                            <input type="date" value={invResults.fbcDate} onChange={e => setInvResults(p => ({...p, fbcDate: e.target.value}))}
                              className="border border-gray-200 rounded px-2 py-1 text-xs" />
                          </div>
                        </div>

                        {/* ── Blood Glucose ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2 pb-1 border-b">
                            <TrendingUp className="w-4 h-4 text-orange-500" /> Blood Glucose
                            <span className="text-red-500 text-xs font-normal">mandatory</span>
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {ir('fastingGlucose', 'Fasting Blood Glucose', 'mmol/L', 'e.g. 5.5', '4.0–7.0')}
                            {ir('randomGlucose', 'Random Blood Glucose', 'mmol/L', 'e.g. 7.0', '4.0–7.8')}
                          </div>
                          <div className="flex justify-end mt-2">
                            <input type="date" value={invResults.glucoseDate} onChange={e => setInvResults(p => ({...p, glucoseDate: e.target.value}))}
                              className="border border-gray-200 rounded px-2 py-1 text-xs" />
                          </div>
                        </div>

                        {/* ── Urinalysis ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2 pb-1 border-b">
                            <FlaskConical className="w-4 h-4 text-yellow-500" /> Urinalysis (Dipstick)
                            <span className="text-red-500 text-xs font-normal">mandatory</span>
                          </h3>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {(['urineProtein','urineGlucose','urineKetones','urineBlood','urineLeukocytes','urineNitrites'] as const).map(field => {
                              const labels: Record<string,string> = {
                                urineProtein:'Protein', urineGlucose:'Glucose', urineKetones:'Ketones',
                                urineBlood:'Blood/RBC', urineLeukocytes:'Leukocytes', urineNitrites:'Nitrites'
                              };
                              const opts = ['Negative','Trace','+','++','+++','++++','Positive'];
                              return (
                                <div key={field} className="space-y-1">
                                  <label className="text-xs font-medium text-gray-600">{labels[field]}</label>
                                  <span className="text-xs text-gray-400 block">Normal: Negative</span>
                                  <select value={invResults[field]} onChange={e => setInvResults(p => ({...p, [field]: e.target.value}))}
                                    className={`w-full border rounded-lg px-2 py-2 text-sm ${invResults[field] && invResults[field] !== 'Negative' ? 'border-yellow-400 bg-yellow-50' : invResults[field] === 'Negative' ? 'border-green-400 bg-green-50' : 'border-gray-300'}`}>
                                    <option value="">Select...</option>
                                    {opts.map(v => <option key={v} value={v}>{v}</option>)}
                                  </select>
                                </div>
                              );
                            })}
                          </div>
                          <div className="flex justify-end mt-2">
                            <input type="date" value={invResults.urinalysisDate} onChange={e => setInvResults(p => ({...p, urinalysisDate: e.target.value}))}
                              className="border border-gray-200 rounded px-2 py-1 text-xs" />
                          </div>
                        </div>

                        {/* ── Blood Group & ECG ── */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <h3 className="text-sm font-bold text-gray-800 mb-2 pb-1 border-b">Blood Group &amp; Save
                              <span className="text-blue-500 text-xs font-normal ml-1">recommended</span>
                            </h3>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="text-xs text-gray-600">ABO + Rh Group</label>
                                <select value={invResults.bloodGroup} onChange={e => setInvResults(p => ({...p, bloodGroup: e.target.value}))}
                                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mt-1">
                                  <option value="">Select...</option>
                                  {['A+','A-','B+','B-','AB+','AB-','O+','O-'].map(bg => <option key={bg} value={bg}>{bg}</option>)}
                                </select>
                                {seededNote('bloodGroup')}
                              </div>
                              <div>
                                <label className="text-xs text-gray-600">Date</label>
                                <input type="date" value={invResults.bloodGroupDate} onChange={e => setInvResults(p => ({...p, bloodGroupDate: e.target.value}))}
                                  className="w-full border border-gray-200 rounded px-2 py-2 text-sm mt-1" />
                              </div>
                            </div>
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-gray-800 mb-2 pb-1 border-b">12-Lead ECG
                              <span className="text-gray-400 text-xs font-normal ml-1">if indicated</span>
                            </h3>
                            <textarea value={invResults.ecg} onChange={e => setInvResults(p => ({...p, ecg: e.target.value}))}
                              placeholder="e.g. Normal sinus rhythm, rate 72 bpm, no ST changes"
                              rows={2} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
                            <input type="date" value={invResults.ecgDate} onChange={e => setInvResults(p => ({...p, ecgDate: e.target.value}))}
                              className="w-full border border-gray-200 rounded px-2 py-1 text-xs mt-1" />
                            <ScanEcgTracingButton ageYears={patientAge || undefined} sex={patient?.gender}
                              onUse={summary => setInvResults(p => ({
                                ...p,
                                ecg: p.ecg.trim() ? `${p.ecg.trim()}\n${summary}` : summary,
                                ecgDate: p.ecgDate || format(new Date(), 'yyyy-MM-dd'),
                              }))} />
                          </div>
                        </div>

                        {/* ── Coagulation ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 pb-1 border-b">Coagulation Profile
                            <span className="text-gray-400 text-xs font-normal ml-1">if indicated</span>
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {ir('pt', 'Prothrombin Time (PT)', 'seconds', 'e.g. 12.5', '11–13.5 s')}
                            {ir('inr', 'INR', '', 'e.g. 1.1', '0.9–1.2')}
                            {ir('aptt', 'aPTT', 'seconds', 'e.g. 30', '25–35 s')}
                          </div>
                          <div className="flex justify-end mt-2">
                            <input type="date" value={invResults.coagDate} onChange={e => setInvResults(p => ({...p, coagDate: e.target.value}))}
                              className="border border-gray-200 rounded px-2 py-1 text-xs" />
                          </div>
                        </div>

                        {/* ── Electrolytes ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 pb-1 border-b">Serum Electrolytes
                            <span className="text-blue-500 text-xs font-normal ml-1">recommended</span>
                          </h3>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {ir('sodium', 'Sodium (Na⁺)', 'mmol/L', '140', '135–145')}
                            {ir('potassium', 'Potassium (K⁺)', 'mmol/L', '4.0', '3.5–5.0')}
                            {ir('chloride', 'Chloride (Cl⁻)', 'mmol/L', '102', '98–106')}
                            {ir('bicarbonate', 'Bicarbonate (HCO₃⁻)', 'mmol/L', '24', '22–28')}
                          </div>
                          <div className="flex justify-end mt-2">
                            <input type="date" value={invResults.electrolytesDate} onChange={e => setInvResults(p => ({...p, electrolytesDate: e.target.value}))}
                              className="border border-gray-200 rounded px-2 py-1 text-xs" />
                          </div>
                        </div>

                        {/* ── Renal Function ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 pb-1 border-b flex items-center gap-2">Renal Function Tests
                            <span className="text-blue-500 text-xs font-normal">recommended</span>
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {ir('creatinine', 'Creatinine', 'µmol/L', 'e.g. 80', '53–106')}
                            {ir('urea', 'Urea', 'mmol/L', 'e.g. 5.0', '2.5–7.1')}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between">
                                <label className="text-xs font-medium text-gray-600">eGFR</label>
                                <span className="text-xs text-gray-400">≥90 normal</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <input value={invResults.egfr} inputMode="decimal" data-testid="surg-egfr"
                                  onChange={e => setInvResults(p => ({ ...p, egfr: e.target.value.trim() }))}
                                  className={`flex-1 min-w-0 border rounded-lg px-2 py-2 text-sm bg-gray-50 font-semibold ${
                                    getResultFlag('egfr', invResults.egfr) === 'critical' ? 'border-red-400 bg-red-50 text-red-700' :
                                    getResultFlag('egfr', invResults.egfr) === 'warning' ? 'border-yellow-400 bg-yellow-50 text-yellow-700' :
                                    getResultFlag('egfr', invResults.egfr) === 'normal' ? 'border-green-400 bg-green-50 text-green-700' : 'border-gray-200'
                                  }`}
                                  placeholder="From creatinine, or type the lab's" />
                                <span className="text-xs text-gray-400 shrink-0 hidden xs:block">mL/min</span>
                              </div>
                              <p className="text-[11px] text-gray-500" data-testid="surg-egfr-source">
                                {invResults.egfr && invResults.egfr !== egfrCalcText
                                  ? <>From lab{egfrCalcText ? <> · <button type="button" className="underline text-purple-700" onClick={() => setInvResults(p => ({ ...p, egfr: '' }))}>Use calculated ({egfrCalcText})</button></> : null}</>
                                  : invResults.egfr ? `Calculated (${egfrEstimate.method})`
                                  : invResults.creatinine ? `${egfrMissingText(egfrEstimate.missing)} to calculate, or type the lab's eGFR.` : null}
                              </p>
                              {egfrEstimate.missing.includes('height') && (
                                <label className="flex items-center gap-1 text-[11px] text-gray-600">Height (cm)
                                  <input type="number" inputMode="decimal" value={egfrHeight} onChange={e => setEgfrHeight(e.target.value)}
                                    className="w-20 border border-gray-300 rounded px-1.5 py-1 text-xs" data-testid="surg-egfr-height" />
                                </label>
                              )}
                              {invResults.egfr && (
                                <p className="text-xs text-gray-500">
                                  {Number(invResults.egfr) >= 90 ? '✓ Normal kidney function' :
                                   Number(invResults.egfr) >= 60 ? '⚠ G2: Mildly decreased' :
                                   Number(invResults.egfr) >= 45 ? '⚠ G3a: Mild–moderately decreased' :
                                   Number(invResults.egfr) >= 30 ? '⚠ G3b: Moderately–severely decreased' :
                                   Number(invResults.egfr) >= 15 ? '🔴 G4: Severely decreased' : '🔴 G5: Kidney failure'}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex justify-end mt-2">
                            <input type="date" value={invResults.renalDate} onChange={e => setInvResults(p => ({...p, renalDate: e.target.value}))}
                              className="border border-gray-200 rounded px-2 py-1 text-xs" />
                          </div>
                        </div>

                        {/* ── LFTs ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 pb-1 border-b">Liver Function Tests
                            <span className="text-gray-400 text-xs font-normal ml-1">if indicated</span>
                          </h3>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                            {ir('alt', 'ALT', 'U/L', 'e.g. 35', '<45')}
                            {ir('ast', 'AST', 'U/L', 'e.g. 30', '<40')}
                            {ir('alp', 'ALP', 'U/L', 'e.g. 90', '44–147')}
                            {ir('albumin', 'Albumin', 'g/dL', 'e.g. 4.0', '3.5–5.0')}
                            {ir('tbili', 'Total Bilirubin', 'mg/dL', 'e.g. 0.8', '0.3–1.2')}
                          </div>
                          <div className="flex justify-end mt-2">
                            <input type="date" value={invResults.lftsDate} onChange={e => setInvResults(p => ({...p, lftsDate: e.target.value}))}
                              className="border border-gray-200 rounded px-2 py-1 text-xs" />
                          </div>
                        </div>

                        {/* ── HbA1c ── */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-800 mb-3 pb-1 border-b">HbA1c
                            <span className="text-gray-400 text-xs font-normal ml-1">if diabetic / high glucose</span>
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {ir('hba1c', 'HbA1c', '%', 'e.g. 6.5', '<7.0%')}
                            <div>
                              <label className="text-xs font-medium text-gray-600">Date</label>
                              <input type="date" value={invResults.hba1cDate} onChange={e => setInvResults(p => ({...p, hba1cDate: e.target.value}))}
                                className="w-full border border-gray-200 rounded px-2 py-2 text-sm mt-1" />
                            </div>
                          </div>
                        </div>
                      </>
                    );
                  })()}

                  {/* ── Clearance Report ── */}
                  {clearanceReport && (
                    <div className={`rounded-lg p-4 border-2 ${
                      clearanceReport.recommendation.startsWith('DEFER') ? 'border-red-400 bg-red-50' :
                      clearanceReport.recommendation.startsWith('PROCEED WITH CAUTION') ? 'border-yellow-400 bg-yellow-50' :
                      'border-green-400 bg-green-50'
                    }`}>
                      <h3 className="font-bold text-base mb-2 flex items-center gap-2">
                        {clearanceReport.recommendation.startsWith('DEFER') ? <AlertTriangle className="w-5 h-5 text-red-600" /> :
                         clearanceReport.recommendation.startsWith('CLEARED') ? <CheckCircle className="w-5 h-5 text-green-600" /> :
                         <AlertTriangle className="w-5 h-5 text-yellow-600" />}
                        Surgical Clearance Assessment
                        {clearanceReport.asa && <span className="text-sm font-normal text-gray-500 ml-2">{clearanceReport.asa}</span>}
                      </h3>
                      <p className={`font-semibold text-sm mb-3 ${
                        clearanceReport.recommendation.startsWith('DEFER') ? 'text-red-800' :
                        clearanceReport.recommendation.startsWith('PROCEED WITH CAUTION') ? 'text-yellow-800' : 'text-green-800'
                      }`}>{clearanceReport.recommendation}</p>
                      {clearanceReport.issues.length > 0 ? (
                        <ul className="space-y-1 text-sm">
                          {clearanceReport.issues.map((issue, i) => <li key={i}>{issue}</li>)}
                        </ul>
                      ) : (
                        <p className="text-green-700 text-sm">All results within acceptable ranges for surgical intervention.</p>
                      )}
                    </div>
                  )}

                  {/* ── Save Button ── */}
                  <div className="flex flex-wrap gap-3 justify-between pt-2 border-t">
                    <button
                      onClick={async () => {
                        let saved = 0;
                        const resultMap: Record<string, string> = {
                          full_blood_count: `Hb:${invResults.haemoglobin} Plt:${invResults.platelets} WBC:${invResults.wbc} PCV:${invResults.pcv}`.replace(/\s+/g,' '),
                          blood_glucose: `FBG:${invResults.fastingGlucose} RBG:${invResults.randomGlucose}`,
                          urinalysis: `Protein:${invResults.urineProtein} Glucose:${invResults.urineGlucose} Ketones:${invResults.urineKetones} Blood:${invResults.urineBlood}`,
                          electrolytes_urea_creatinine: `Na:${invResults.sodium} K:${invResults.potassium} Cl:${invResults.chloride} HCO3:${invResults.bicarbonate}`,
                          renal_function: `Cr:${invResults.creatinine}${invResults.creatinine ? ` ${invResults.creatinineUnit}` : ''} Urea:${invResults.urea}${invResults.urea ? ` ${invResults.ureaUnit}` : ''} eGFR:${invResults.egfr}`,
                          coagulation: `PT:${invResults.pt} INR:${invResults.inr} aPTT:${invResults.aptt}`,
                          liver_function: `ALT:${invResults.alt} AST:${invResults.ast} ALP:${invResults.alp} Albumin:${invResults.albumin}`,
                          hiv_screening: invResults.hiv,
                          hepatitis_b: invResults.hepatitisB,
                          hepatitis_c: invResults.hepatitisC,
                          blood_group: invResults.bloodGroup,
                          ecg: invResults.ecg,
                        };
                        for (const inv of (investigations || [])) {
                          const resText = resultMap[inv.type];
                          if (resText && resText.replace(/[^0-9A-Za-z]/g,'').length > 0) {
                            try {
                              await db.investigations.update(inv.id, {
                                status: 'completed', result: resText,
                                resultDate: new Date(), updatedAt: new Date(),
                              } as any);
                              saved++;
                            } catch {}
                          }
                        }
                        // The surgeon's own results also go to the patient's record, for every other module.
                        const toRecord = await saveResultsToRecord();
                        saveWorkflowDraft();
                        setSectionCompletion(prev => ({ ...prev, investigations: true }));
                        toast.success(`Results saved${saved > 0 ? ` — ${saved} investigation(s) updated` : ''}${toRecord.saved > 0 ? ` — ${toRecord.saved} added to the patient's record` : ''}`);
                        if (toRecord.problems.length) toast.error(`Not saved to the record: ${toRecord.problems.slice(0, 3).join('; ')}${toRecord.problems.length > 3 ? '…' : ''}`, { duration: 8000 });
                      }}
                      className="bg-purple-600 text-white px-6 py-2 rounded-lg hover:bg-purple-700 flex items-center gap-2 font-semibold text-sm shadow">
                      <Save className="w-4 h-4" /> Save All Results
                    </button>
                    <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1 text-sm">
                      Next: Consumables <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {!showResultsPanel && (
              <div className="flex justify-end">
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1 text-sm">
                  Next: Consumables <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* ==================== SECTION 3: CONSUMABLES & BOM ==================== */}
        {activeSection === 'consumables' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Consumables & Bill of Materials</h2>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Search Consumables</label>
                <input value={consumableSearch} onChange={e => setConsumableSearch(e.target.value)}
                  placeholder="Search by name..." className="w-full border rounded-lg px-3 py-2" />
                {filteredConsumables.length > 0 && (
                  <div className="border rounded-lg mt-1 max-h-40 overflow-y-auto bg-white shadow-lg">
                    {filteredConsumables.slice(0, 10).map(c => (
                      <button key={c.id} onClick={() => {
                        setSelectedConsumables(prev => addLine(prev, c));
                        setConsumableSearch('');
                      }} className="w-full text-left px-3 py-2 hover:bg-blue-50 text-sm border-b">
                        {c.name} - {formatNaira(c.unitPrice)} / {c.unit}
                        {!!c.variants?.length && <span className="ml-2 text-[10px] text-gray-500">{c.variants.length} sizes</span>}
                        {c.priceToConfirm && <span className="ml-2 text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1">price to confirm</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick-add by category */}
              <div className="mb-4">
                <h3 className="text-sm font-bold text-gray-800 mb-2">Quick Add by Category</h3>
                <div className="flex flex-wrap gap-2">
                  {consumableCategories.map(cat => (
                    <button key={cat.id} onClick={() => {
                      setActiveConsumableCategory(prev => prev === cat.id ? null : cat.id);
                      setConsumableSearch('');
                    }}
                      className={`text-xs px-3 py-1.5 rounded-full border ${activeConsumableCategory === cat.id ? 'bg-blue-600 text-white border-blue-700' : 'bg-gray-100 hover:bg-gray-200 border-gray-200'}`}>
                      {cat.name}
                    </button>
                  ))}
                </div>
                {activeConsumableCategory && categoryConsumables.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto">
                    {categoryConsumables.map(c => {
                      const already = !!selectedConsumables.find(sc => sc.id === c.id);
                      const sized = !!c.variants?.length;
                      return (
                        <button key={c.id} onClick={() => setSelectedConsumables(prev => addLine(prev, c))} disabled={already && !sized}
                          className={`text-left text-xs border rounded-lg px-3 py-2 ${already ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'hover:bg-blue-50 border-gray-200'}`}>
                          <div className="font-medium text-gray-900">{c.name}</div>
                          <div className="text-gray-600">{formatNaira(c.unitPrice)} / {c.unit}</div>
                          {c.priceToConfirm && <div className="text-[10px] font-medium text-amber-700 mt-0.5">Provisional price — confirm in Settings → Owner sign-off</div>}
                          {sized && <div className="text-[10px] text-gray-500 mt-0.5">Sizes: {c.variants!.join(', ')}</div>}
                          {already && <div className="text-[10px] text-emerald-700 mt-0.5">{sized ? 'Added — tap to add another size' : 'Added'}</div>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Selected consumables table */}
              {selectedConsumables.length > 0 && (
                <div className="mb-4">
                  <table className="w-full text-sm border">
                    <thead className="bg-gray-100">
                      <tr>
                        <th className="text-left p-2 border">Item</th>
                        <th className="text-left p-2 border w-40">Size</th>
                        <th className="text-center p-2 border w-24">Qty</th>
                        <th className="text-right p-2 border w-32">Unit Price</th>
                        <th className="text-right p-2 border w-32">Total</th>
                        <th className="p-2 border w-12"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedConsumables.map((c, i) => {
                        const sizes = sizesFor(c.id);
                        const custom = !!c.size && !sizes.includes(c.size);
                        return (
                        <tr key={`${c.id}-${i}`}>
                          <td className="p-2 border">{c.name}</td>
                          <td className="p-2 border">
                            {sizes.length > 0 && !custom ? (
                              <select value={c.size ?? ''} aria-label={`Size of ${c.name}`}
                                onChange={e => {
                                  const v = e.target.value === '__other' ? ' ' : e.target.value;
                                  setSelectedConsumables(prev => setLineSize(prev, i, v));
                                }}
                                className={`w-full border rounded px-1 py-0.5 ${c.size ? '' : 'border-amber-400 bg-amber-50 text-amber-900'}`}>
                                <option value="">Choose size…</option>
                                {sizes.map(sz => <option key={sz} value={sz}>{sz}</option>)}
                                <option value="__other">Other…</option>
                              </select>
                            ) : (
                              <input value={c.size ?? ''} aria-label={`Size of ${c.name}`} maxLength={40}
                                placeholder={sizes.length ? 'Type the size' : 'Size (optional)'}
                                onChange={e => setSelectedConsumables(prev => prev.map((l, j) => (j === i ? { ...l, size: e.target.value } : l)))}
                                onBlur={e => setSelectedConsumables(prev => setLineSize(prev, i, e.target.value.trim()))}
                                className="w-full border rounded px-1 py-0.5" />
                            )}
                          </td>
                          <td className="p-2 border text-center">
                            <input type="number" min={1} value={c.quantity}
                              onChange={e => {
                                const q = parseInt(e.target.value) || 1;
                                setSelectedConsumables(prev => prev.map((l, j) => (j === i ? { ...l, quantity: q } : l)));
                              }}
                              className="w-16 text-center border rounded px-1 py-0.5" />
                          </td>
                          <td className="p-2 border text-right">{formatNaira(c.unitPrice)}</td>
                          <td className="p-2 border text-right font-medium">{formatNaira(c.quantity * c.unitPrice)}</td>
                          <td className="p-2 border text-center">
                            <button onClick={() => setSelectedConsumables(prev => prev.filter((_, idx) => idx !== i))}
                              className="text-red-500 hover:text-red-700">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                        );
                      })}
                      <tr className="bg-gray-50 font-bold">
                        <td colSpan={4} className="p-2 border text-right">Total:</td>
                        <td className="p-2 border text-right">{formatNaira(consumablesTotal)}</td>
                        <td className="p-2 border"></td>
                      </tr>
                    </tbody>
                  </table>
                  {linesMissingSize(selectedConsumables).length > 0 && (
                    <p className="mt-2 text-xs text-amber-800">Choose the size for: {linesMissingSize(selectedConsumables).map(l => l.name).join(', ')}</p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3" data-testid="consumables-export">
                    <label className="flex items-center gap-2 text-sm text-gray-800">
                      <input type="checkbox" className="h-4 w-4" checked={consumablesPdfWithCost} onChange={e => setConsumablesPdfWithCost(e.target.checked)} />
                      Include cost in the PDF
                    </label>
                    <button type="button" onClick={downloadConsumablesPdf} className="btn btn-secondary btn-sm">
                      <Download className="w-4 h-4" /> Export list as PDF
                    </button>
                    <button type="button" onClick={() => void shareConsumablesPdf()} className="btn btn-secondary btn-sm">
                      <Share2 className="w-4 h-4" /> Share PDF
                    </button>
                    <span className="text-xs text-gray-500">{consumablesPdfWithCost ? 'Prices and totals are printed.' : 'No prices: a list to prepare, with a Prepared column to tick.'}</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={saveConsumablesSection} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Save Consumables BOM
                  </button>
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Estimates <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 4: SURGICAL ESTIMATES ==================== */}
        {activeSection === 'estimates' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Surgical Fee Estimates</h2>

              {/* Team Assignment */}
              <h3 className="text-sm font-bold text-gray-800 mb-2">Surgical Team</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Lead Surgeon</label>
                  <select value={surgeonId} onChange={e => setSurgeonId(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="">Select surgeon...</option>
                    {surgeons.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Assistant Surgeon</label>
                  <select value={assistantId} onChange={e => setAssistantId(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="">Select assistant...</option>
                    {surgeons.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Anaesthetist</label>
                  <select value={anaesthetistId} onChange={e => setAnaesthetistId(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="">Select anaesthetist...</option>
                    {anaesthetists.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Anaesthesia Type</label>
                  <select value={anaesthesiaType} onChange={e => setAnaesthesiaType(e.target.value as AnaesthesiaType)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="general">General Anaesthesia</option>
                    <option value="spinal">Spinal Anaesthesia</option>
                    <option value="epidural">Epidural</option>
                    <option value="local">Local Anaesthesia</option>
                    <option value="regional">Regional Block</option>
                    <option value="sedation">Sedation</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Scrub Nurse</label>
                  <select value={scrubNurseId} onChange={e => setScrubNurseId(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="">Select nurse...</option>
                    {nurses.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Circulating Nurse</label>
                  <select value={circulatingNurseId} onChange={e => setCirculatingNurseId(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2">
                    <option value="">Select nurse...</option>
                    {nurses.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                  </select>
                </div>
              </div>

              {/* Fees */}
              <h3 className="text-sm font-bold text-gray-800 mb-2">Fee Breakdown</h3>
              <label className="flex items-center gap-2 mb-3 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={assistantFeeIncluded}
                  onChange={e => setAssistantFeeIncluded(e.target.checked)}
                  className="h-4 w-4"
                />
                <span>Include Assistant Fee (20% of surgeon fee)</span>
              </label>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Surgeon Fee (Naira)</label>
                  <input type="number" value={surgeonFee} onChange={e => setSurgeonFee(Number(e.target.value))}
                    className="w-full border rounded-lg px-3 py-2" />
                </div>
                {assistantFeeIncluded && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Assistant Fee (20%)</label>
                    <input type="number" value={assistantFee} disabled className="w-full border rounded-lg px-3 py-2 bg-gray-100" aria-label="Assistant fee" />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Anaesthesia Fee (Naira)</label>
                  <input type="number" value={anaesthesiaFee} onChange={e => setAnaesthesiaFee(Number(e.target.value))}
                    className="w-full border rounded-lg px-3 py-2" />
                </div>
              </div>

              {/* Summary */}
              <div className="bg-gray-50 rounded-lg p-4 mb-4">
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <span>Surgeon Fee:</span><span className="text-right font-medium">{formatNaira(surgeonFee)}</span>
                  {assistantFeeIncluded && (<>
                    <span>Assistant Fee (20%):</span><span className="text-right font-medium">{formatNaira(assistantFee)}</span>
                  </>)}
                  <span>Anaesthesia Fee:</span><span className="text-right font-medium">{formatNaira(anaesthesiaFee)}</span>
                  <span>Consumables Total:</span><span className="text-right font-medium">{formatNaira(consumablesTotal)}</span>
                  <span className="font-bold text-base pt-2 border-t">TOTAL ESTIMATE:</span>
                  <span className="text-right font-bold text-base pt-2 border-t">{formatNaira(totalEstimate)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={saveEstimatesSection} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Save Estimates
                  </button>
                  <button onClick={downloadEstimatePDF} className="border border-blue-600 text-blue-600 px-4 py-2 rounded-lg hover:bg-blue-50 flex items-center gap-2">
                    <Download className="w-4 h-4" /> Download PDF
                  </button>
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Documents <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 5: PRE-OP PACKAGE ==================== */}
        {activeSection === 'documents' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Pre-op Package</h2>

              {/* Built when the operation is booked: investigations, counselling, post-op plan and the ONE consent */}
              {currentSurgeryId ? <div className="mb-6"><PreopPackagePanel surgeryId={currentSurgeryId} /></div>
                : <p className="mb-6 text-xs text-gray-500">Save the planning section: the pre-op package is built when the operation is booked.</p>}

              {/* One pack with everything, in plain English, by WhatsApp or download */}
              {currentSurgeryId ? <div className="mb-6"><PatientPackPanel surgeryId={currentSurgeryId} /></div>
                : <p className="mb-6 text-xs text-gray-500">Save the planning section to send the patient pack.</p>}

              {/* Preoperative workup (for the team) — generated, nothing to type */}
              <div className="mb-6">
                <h3 className="text-sm font-bold text-gray-800 mb-1">Preoperative Workup</h3>
                <p className="text-xs text-gray-500 mb-2">
                  The required investigations with the reason each is demanded and the level it
                  must reach, plus the optimisation plan for the recorded comorbidities.
                </p>
                <button
                  onClick={downloadPreopWorkupPDF}
                  disabled={requiredInvestigations.length === 0}
                  className="text-sm text-blue-600 hover:text-blue-800 disabled:text-gray-400 disabled:cursor-not-allowed flex items-center gap-1"
                >
                  <Download className="w-4 h-4" /> Download Preoperative Workup PDF
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={saveDocumentsSection} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Save Pre-op Package
                  </button>
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Uploads <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 6: UPLOADS ==================== */}
        {activeSection === 'uploads' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Document Uploads</h2>

              {/* Investigation Results: stored, or chosen from the patient's documents */}
              <SurgeryDocumentsSection role="investigation" surgery={currentSurgery} patientId={patientId || ''}
                patientName={patient ? patientFullName(patient) : undefined} user={user} />

              {/* Signed Consent Upload */}
              <div className="mb-6">
                <h3 className="text-sm font-bold text-gray-800 mb-1">Signed Paper Consent</h3>
                <p className="text-xs text-gray-500 mb-2">Signed on paper (the blank copy from the Pre-op Package)? Upload it here. A consent signed on screen in section 5 is saved automatically.</p>
                {consentUpload ? (
                  <div className="flex items-center justify-between bg-green-50 p-3 rounded text-sm">
                    <span className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-green-600" />{consentUpload.name}</span>
                    <button onClick={() => withdrawAttachment('consent')} className="text-red-500" title="Withdraw this file"><X className="w-4 h-4" /></button>
                  </div>
                ) : (
                  <button onClick={() => handleFileUpload(file => { void attachToSurgery('consent', file); })}
                    className="border-2 border-dashed border-gray-300 rounded-lg px-4 py-3 text-sm text-gray-600 hover:border-blue-400 hover:text-blue-600 flex items-center gap-2">
                    <Upload className="w-4 h-4" /> Upload Signed Paper Consent
                  </button>
                )}
              </div>

              {/* Clinical Photographs: stored in the patient's photos, or chosen from the record */}
              <SurgeryDocumentsSection role="clinical_photo" surgery={currentSurgery} patientId={patientId || ''}
                patientName={patient ? patientFullName(patient) : undefined} user={user} />

              {/* Payment Evidence */}
              <div className="mb-6">
                <h3 className="text-sm font-bold text-gray-800 mb-2">Evidence of Payment</h3>
                <div className="flex items-center gap-4 mb-2">
                  <label className="flex items-center gap-1 text-sm">
                    <input type="radio" name="paymentStatus" checked={paymentStatus === 'complete'}
                      onChange={() => setPaymentStatus('complete')} /> Complete Payment
                  </label>
                  <label className="flex items-center gap-1 text-sm">
                    <input type="radio" name="paymentStatus" checked={paymentStatus === 'part_payment'}
                      onChange={() => setPaymentStatus('part_payment')} /> Part Payment
                  </label>
                </div>
                {paymentStatus === 'part_payment' && (
                  <div className="mb-2">
                    <label className="block text-sm text-gray-700 mb-1">Balance to be Paid (Naira)</label>
                    <input type="number" value={paymentBalance} onChange={e => setPaymentBalance(Number(e.target.value))}
                      className="w-48 border rounded-lg px-3 py-2" />
                  </div>
                )}
                {paymentEvidence ? (
                  <div className="flex items-center justify-between bg-green-50 p-3 rounded text-sm">
                    <span className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-green-600" />{paymentEvidence.name}</span>
                    <button onClick={() => withdrawAttachment('payment')} className="text-red-500" title="Withdraw this file"><X className="w-4 h-4" /></button>
                  </div>
                ) : (
                  <button onClick={() => handleFileUpload(file => { void attachToSurgery('payment', file); })}
                    className="border-2 border-dashed border-gray-300 rounded-lg px-4 py-3 text-sm text-gray-600 hover:border-blue-400 hover:text-blue-600 flex items-center gap-2">
                    <Upload className="w-4 h-4" /> Upload Payment Receipt
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={saveUploadsSection} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Save Uploads
                  </button>
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Approve Booking <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 7: APPROVE BOOKING ==================== */}
        {activeSection === 'booking' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Approve Surgery Booking</h2>

              {/* Checklist: the readiness model's booking stage, from the records */}
              <div className="space-y-2 mb-4">
                {(bookingReadiness?.items ?? []).map(item => (
                  <button key={item.id} type="button"
                    onClick={() => item.section ? setActiveSection(item.section as SectionId) : item.link && navigate(item.link)}
                    className={`w-full text-left flex items-start gap-3 p-3 rounded-lg ${item.status === 'done' ? 'bg-green-50' : item.status === 'warning' ? 'bg-amber-50' : 'bg-red-50'}`}>
                    {item.status === 'done' ? <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0" />
                      : item.status === 'warning' ? <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0" />
                      : <Circle className="w-5 h-5 text-red-400 flex-shrink-0" />}
                    <span className="min-w-0">
                      <span className={`block text-sm font-medium ${item.status === 'done' ? 'text-green-800' : item.status === 'warning' ? 'text-amber-800' : 'text-red-800'}`}>{item.label}</span>
                      {item.detail && <span className="block text-xs text-gray-600 break-words">{item.detail}</span>}
                    </span>
                  </button>
                ))}
                {!currentSurgeryId && <p className="text-sm text-gray-500">Save the planning section first.</p>}
              </div>

              {/* Red flags from the pre-op review: record why it is safe to proceed */}
              {(() => {
                const rf = bookingReadiness?.items.find(i => i.id === 'red_flags' && i.status === 'missing');
                if (!rf) return null;
                return (
                  <div className="mb-4 border border-red-200 rounded-lg p-3 bg-white">
                    <p className="text-sm font-semibold text-red-800 mb-1">Red flags to review</p>
                    <ul className="list-disc ml-5 text-sm text-gray-700 mb-2">{(rf.values ?? []).map(f => <li key={f}>{f}</li>)}</ul>
                    <textarea value={redFlagNote} onChange={e => setRedFlagNote(e.target.value)} rows={2}
                      className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="What was done and why it is safe to proceed" />
                    <button type="button" onClick={() => recordRedFlagReview(rf.values ?? [])}
                      className="mt-2 text-sm bg-red-600 text-white px-4 py-2 rounded-lg">Record red-flag review</button>
                  </div>
                );
              })()}

              <label className="flex items-center gap-2 text-sm text-gray-700 mb-4">
                <input type="checkbox" checked={!!currentSurgery?.needsConference} disabled={!currentSurgeryId}
                  onChange={e => currentSurgeryId && SurgeryOps.update(currentSurgeryId, { needsConference: e.target.checked })} />
                This case needs a pre-surgical conference before theatre
              </label>

              {currentSurgery?.bookingApproval || bookingApproved ? (
                <div className="bg-green-100 border border-green-300 rounded-lg p-4 text-center">
                  <CheckCircle className="w-10 h-10 text-green-600 mx-auto mb-2" />
                  <p className="font-bold text-green-800">Surgery Booking Approved</p>
                  <p className="text-sm text-green-700 mt-1">Scheduled for {scheduledDate}</p>
                </div>
              ) : (
                <AsyncButton onClick={() => approveBooking().catch(e => { approveFx.error(); throw e; })} status={approveFx.status} disableWhileWorking={false}
                  workingLabel="Approving…" doneLabel="Approved" errorLabel="Booking not approved"
                  className="w-full bg-green-600 text-white py-3 rounded-lg font-bold hover:bg-green-700 flex items-center justify-center gap-2">
                  <CheckCircle className="w-5 h-5" /> Approve Surgery Booking
                </AsyncButton>
              )}

              <div className="flex flex-wrap items-center justify-between gap-y-2 mt-4">
                <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                  <ChevronLeft className="w-4 h-4" /> Previous
                </button>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Pre-Anaesthetic <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 8: PRE-ANAESTHETIC REVIEW ==================== */}
        {activeSection === 'preanaesthetic' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Pre-Anaesthetic Review</h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">ASA Class</label>
                  <p className="text-lg font-bold">{ASA_CLASSES.find(a => a.value === asaClass)?.label}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Mallampati Score</label>
                  <p className="text-lg font-bold">Class {mallampatiScore}</p>
                </div>
              </div>

              <PatientRecordPanel patientId={patientId} surgeryId={currentSurgeryId || null} className="mb-4" />

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Airway Assessment</label>
                <textarea value={airwayAssessment} onChange={e => setAirwayAssessment(e.target.value)} rows={3}
                  className="w-full border rounded-lg px-3 py-2"
                  placeholder="Mouth opening, thyromental distance, neck mobility, dental assessment, previous difficult intubation..." />
              </div>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Pre-Anaesthetic Notes</label>
                <textarea value={preAnaestheticNotes} onChange={e => setPreAnaestheticNotes(e.target.value)} rows={4}
                  className="w-full border rounded-lg px-3 py-2"
                  placeholder="Cardiovascular and respiratory assessment, fasting status, anything the record above does not show or has wrong..." />
              </div>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Fitness Grade</label>
                <select value={fitnessGrade} onChange={e => setFitnessGrade(e.target.value as any)}
                  className="w-full border rounded-lg px-3 py-2">
                  <option value="fit">Fit for Surgery</option>
                  <option value="optimize">Needs Optimization Before Surgery</option>
                  <option value="defer">Defer Surgery</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={savePreAnaestheticReview} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Save Review
                  </button>
                  {currentSurgeryId && (
                    <button type="button" onClick={() => setShareKind('anaesthetist')} data-testid="share-with-anaesthetist"
                      className="border border-indigo-300 text-indigo-800 px-4 py-2 rounded-lg hover:bg-indigo-50 flex items-center gap-2">
                      <Share2 className="w-4 h-4" aria-hidden="true" /> Share with anaesthetist
                    </button>
                  )}
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Conference <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 9: PRE-SURGICAL CONFERENCE ==================== */}
        {activeSection === 'conference' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Pre-Surgical Conference</h2>

              {/* Slideshow of patient details */}
              <div className="border rounded-lg overflow-hidden mb-4">
                <div className="bg-gray-800 text-white px-4 py-2 flex items-center justify-between">
                  <span className="text-sm font-medium">Patient Overview - Slide {conferenceSlideIndex + 1}/5</span>
                  <div className="flex gap-2">
                    <button onClick={() => setConferenceSlideIndex(Math.max(0, conferenceSlideIndex - 1))}
                      disabled={conferenceSlideIndex === 0}
                      className="px-2 py-1 bg-gray-600 rounded text-xs disabled:opacity-50">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button onClick={() => setConferenceSlideIndex(Math.min(4, conferenceSlideIndex + 1))}
                      disabled={conferenceSlideIndex === 4}
                      className="px-2 py-1 bg-gray-600 rounded text-xs disabled:opacity-50">
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="p-6 bg-white min-h-[200px]">
                  {conferenceSlideIndex === 0 && (
                    <div>
                      <h3 className="text-lg font-bold mb-3">Patient Demographics</h3>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div><span className="font-medium">Name:</span> {patientFullName(patient)}</div>
                        <div><span className="font-medium">Hospital No:</span> {patient.hospitalNumber}</div>
                        <div><span className="font-medium">Age:</span> {differenceInYears(new Date(), new Date(patient.dateOfBirth))} years</div>
                        <div><span className="font-medium">Gender:</span> {patient.gender}</div>
                        <div><span className="font-medium">Blood Group:</span> {patient.bloodGroup || 'N/A'}</div>
                        <div><span className="font-medium">Genotype:</span> {patient.genotype || 'N/A'}</div>
                      </div>
                    </div>
                  )}
                  {conferenceSlideIndex === 1 && (
                    <div>
                      <h3 className="text-lg font-bold mb-3">Procedure & Scheduling</h3>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div><span className="font-medium">Procedure:</span> {selectedProcedure}</div>
                        <div><span className="font-medium">Type:</span> {surgeryType}</div>
                        <div><span className="font-medium">Category:</span> {surgeryCategory}</div>
                        <div><span className="font-medium">Date:</span> {scheduledDate}</div>
                        <div><span className="font-medium">Anaesthesia:</span> {anaesthesiaType}</div>
                      </div>
                    </div>
                  )}
                  {conferenceSlideIndex === 2 && (
                    <div>
                      <h3 className="text-lg font-bold mb-3">Risk Assessment</h3>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div><span className="font-medium">ASA Class:</span> {asaClass}</div>
                        <div><span className="font-medium">Mallampati:</span> Class {mallampatiScore}</div>
                        <div><span className="font-medium">Caprini VTE:</span> {capriniScore} ({capriniRisk})</div>
                        <div><span className="font-medium">RCRI Cardiac:</span> {rcriScore} ({rcriRisk})</div>
                        <div><span className="font-medium">NPO:</span> {npoStatus ? 'Confirmed' : 'Not confirmed'}</div>
                      </div>
                      {riskNotes && <p className="mt-2 text-sm"><span className="font-medium">Notes:</span> {riskNotes}</p>}
                    </div>
                  )}
                  {conferenceSlideIndex === 3 && (
                    <div>
                      <h3 className="text-lg font-bold mb-3">Investigations</h3>
                      <div className="space-y-1 text-sm">
                        {investigations && investigations.length > 0 ? investigations.map(inv => (
                          <div key={inv.id} className="flex items-center justify-between py-1">
                            <span>{inv.type}</span>
                            <span className={`text-xs font-medium px-2 py-0.5 rounded ${
                              inv.status === 'completed' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                            }`}>{inv.status}</span>
                          </div>
                        )) : <p className="text-gray-500">No investigations requested</p>}
                      </div>
                    </div>
                  )}
                  {conferenceSlideIndex === 4 && (
                    <div>
                      <h3 className="text-lg font-bold mb-3">Clinical Photographs and Results</h3>
                      <SurgeryLinkedDocuments surgeryId={currentSurgeryId || undefined} patientId={patientId || ''} />
                    </div>
                  )}
                </div>
              </div>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Conference Notes</label>
                <textarea value={conferenceNotes} onChange={e => setConferenceNotes(e.target.value)} rows={4}
                  className="w-full border rounded-lg px-3 py-2"
                  placeholder="Discussion notes, team input, special considerations, plan modifications..." />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={saveConference} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Save Conference Notes
                  </button>
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Surgery <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 10: SURGERY & ANAESTHESIA MONITORING ==================== */}
        {activeSection === 'surgery' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Surgery & Anaesthesia Monitoring</h2>

              {currentSurgery && (
                <>
                  {!surgeryStartTime && <div className="mb-4"><ReadinessPanel readiness={theatreReadiness} onSection={s => setActiveSection(s as SectionId)} /></div>}
                  <WhoChecklistPanel surgery={currentSurgery} allergies={patient.allergies} />
                </>
              )}

              {/* Emergency override: start without full readiness, with the reason recorded */}
              {!surgeryStartTime && theatreReadiness && !theatreReadiness.ready && (
                <div className="mb-4">
                  {!showOverride ? (
                    <button type="button" onClick={() => setShowOverride(true)} className="text-xs text-red-700 underline">
                      Emergency: start without full readiness
                    </button>
                  ) : (
                    <div className="border border-red-300 bg-red-50 rounded-lg p-3">
                      <p className="text-sm font-semibold text-red-800">Emergency override</p>
                      <p className="text-xs text-red-700 mb-2">
                        Missing: {theatreReadiness.missing.join(', ')}. Your name, the time, this reason and the missing items are stored on the surgery.
                        The WHO Sign in is still required.
                      </p>
                      <textarea value={overrideReason} onChange={e => setOverrideReason(e.target.value)} rows={2}
                        className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Why the operation cannot wait" />
                      {overrideReason.trim().length < MIN_OVERRIDE_REASON && <p className="text-xs text-gray-500">At least {MIN_OVERRIDE_REASON} characters.</p>}
                    </div>
                  )}
                </div>
              )}
              {currentSurgery?.readinessOverride && (
                <p className="mb-4 text-xs text-red-700">
                  Started under emergency override by {currentSurgery.readinessOverride.byName || 'clinician'}: {currentSurgery.readinessOverride.reason}
                </p>
              )}

              {/* Surgery Controls */}
              <div className="flex flex-wrap gap-3 mb-6">
                {!surgeryStartTime ? (
                  <button onClick={startSurgery} className="bg-green-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-green-700 flex items-center gap-2">
                    <Play className="w-5 h-5" /> Start Surgery
                  </button>
                ) : !surgeryEndTime ? (
                  <button onClick={endSurgery} className="bg-red-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-red-700 flex items-center gap-2">
                    <Shield className="w-5 h-5" /> End Surgery
                  </button>
                ) : (
                  <div className="bg-green-50 text-green-800 px-4 py-2 rounded-lg text-sm flex items-center gap-2">
                    <CheckCircle className="w-5 h-5" /> Surgery completed
                  </div>
                )}
                {surgeryStartTime && (
                  <div className="text-sm text-gray-600 flex items-center gap-1">
                    <Clock className="w-4 h-4" /> Started: {surgeryStartTime ? format(new Date(surgeryStartTime), 'HH:mm') : ''}
                    {surgeryEndTime && <> | Ended: {format(new Date(surgeryEndTime), 'HH:mm')}</>}
                  </div>
                )}
              </div>

              {/* Anaesthesia Drug Log */}
              <div className="mb-6">
                <h3 className="text-sm font-bold text-gray-800 mb-2">Anaesthesia Drug Administration Log</h3>
                <div className="space-y-2">
                  {anaesthesiaLog.map((entry, i) => (
                    <div key={i} className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
                      <input value={entry.time} onChange={e => { const u = [...anaesthesiaLog]; u[i].time = e.target.value; setAnaesthesiaLog(u); }}
                        type="time" className="border rounded px-2 py-1" />
                      <input value={entry.drug} onChange={e => { const u = [...anaesthesiaLog]; u[i].drug = e.target.value; setAnaesthesiaLog(u); }}
                        placeholder="Drug" className="border rounded px-2 py-1" />
                      <input value={entry.dose} onChange={e => { const u = [...anaesthesiaLog]; u[i].dose = e.target.value; setAnaesthesiaLog(u); }}
                        placeholder="Dose" className="border rounded px-2 py-1" />
                      <input value={entry.route} onChange={e => { const u = [...anaesthesiaLog]; u[i].route = e.target.value; setAnaesthesiaLog(u); }}
                        placeholder="Route" className="border rounded px-2 py-1" />
                      <button onClick={() => setAnaesthesiaLog(prev => prev.filter((_, idx) => idx !== i))}
                        className="text-red-500 hover:text-red-700"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  ))}
                </div>
                <button onClick={() => setAnaesthesiaLog(prev => [...prev, { time: format(new Date(), 'HH:mm'), drug: '', dose: '', route: 'IV' }])}
                  className="mt-2 text-sm text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  <Plus className="w-4 h-4" /> Add Drug Entry
                </button>
              </div>

              {/* Vital Signs Monitoring */}
              <div className="mb-6">
                <h3 className="text-sm font-bold text-gray-800 mb-2">Vital Signs Monitoring Chart</h3>
                <div className="overflow-x-auto">
                  <table className="text-sm border w-full">
                    <thead className="bg-gray-100">
                      <tr>
                        <th className="p-2 border text-left">Time</th>
                        <th className="p-2 border">BP (mmHg)</th>
                        <th className="p-2 border">HR (bpm)</th>
                        <th className="p-2 border">SpO2 (%)</th>
                        <th className="p-2 border">EtCO2</th>
                        <th className="p-2 border">Temp (C)</th>
                        <th className="p-2 border w-10"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {vitalSignsLog.map((entry, i) => (
                        <tr key={i}>
                          <td className="p-1 border"><input type="time" value={entry.time} onChange={e => { const u = [...vitalSignsLog]; u[i].time = e.target.value; setVitalSignsLog(u); }} className="border-0 w-full px-1" /></td>
                          <td className="p-1 border"><input value={entry.bp} onChange={e => { const u = [...vitalSignsLog]; u[i].bp = e.target.value; setVitalSignsLog(u); }} className="border-0 w-full text-center px-1" placeholder="120/80" /></td>
                          <td className="p-1 border"><input value={entry.hr} onChange={e => { const u = [...vitalSignsLog]; u[i].hr = e.target.value; setVitalSignsLog(u); }} className="border-0 w-full text-center px-1" /></td>
                          <td className="p-1 border"><input value={entry.spo2} onChange={e => { const u = [...vitalSignsLog]; u[i].spo2 = e.target.value; setVitalSignsLog(u); }} className="border-0 w-full text-center px-1" /></td>
                          <td className="p-1 border"><input value={entry.etco2} onChange={e => { const u = [...vitalSignsLog]; u[i].etco2 = e.target.value; setVitalSignsLog(u); }} className="border-0 w-full text-center px-1" /></td>
                          <td className="p-1 border"><input value={entry.temp} onChange={e => { const u = [...vitalSignsLog]; u[i].temp = e.target.value; setVitalSignsLog(u); }} className="border-0 w-full text-center px-1" /></td>
                          <td className="p-1 border text-center"><button onClick={() => setVitalSignsLog(prev => prev.filter((_, idx) => idx !== i))} className="text-red-500"><Trash2 className="w-3 h-3" /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button onClick={() => setVitalSignsLog(prev => [...prev, { time: format(new Date(), 'HH:mm'), bp: '', hr: '', spo2: '', etco2: '', temp: '' }])}
                  className="mt-2 text-sm text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  <Plus className="w-4 h-4" /> Add Vitals Entry
                </button>
              </div>

              {/* Blood Loss & Fluids */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Estimated Blood Loss (mL)</label>
                  <input type="number" value={bloodLoss} onChange={e => setBloodLoss(Number(e.target.value))}
                    className="w-full border rounded-lg px-3 py-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">IV Fluids Administered</label>
                  <input value={fluidInput} onChange={e => setFluidInput(e.target.value)}
                    placeholder="e.g., Normal Saline 1500mL, Ringers Lactate 1000mL"
                    className="w-full border rounded-lg px-3 py-2" />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={() => saveIntraOp()} disabled={!currentSurgeryId}
                    className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2 disabled:opacity-50">
                    <Save className="w-4 h-4" /> Save intra-op record
                  </button>
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Post-Op Notes <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 11: POST-OP NOTES ==================== */}
        {activeSection === 'postop' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Post-Operative Notes</h2>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Pre-Operative Diagnosis</label>
                <input value={preOpDiagnosis} onChange={e => setPreOpDiagnosis(e.target.value)}
                  className="w-full border rounded-lg px-3 py-2" />
              </div>

              <div className="mb-4">
                <StructuredPostOpNoteEditor
                  value={structuredView}
                  onChange={onStructuredChange}
                  problems={structuredProblems}
                  operationDate={format(currentSurgery?.actualStartTime ? new Date(currentSurgery.actualStartTime) : currentSurgery?.scheduledDate ? new Date(currentSurgery.scheduledDate) : new Date(), 'yyyy-MM-dd')}
                  identifiers={[patient?.firstName, patient?.lastName, patient?.middleName, patient?.hospitalNumber, patient?.phone]}
                />
              </div>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Complications (Clavien–Dindo)</label>
                <ComplicationsEditor value={gradedComplications} onChange={setGradedComplications} source="operation" />
              </div>

              {/* Intraoperative Photos */}
              <div className="mb-4">
                <h3 className="text-sm font-bold text-gray-800 mb-2">Intraoperative Pictures</h3>
                <button onClick={() => handleFileUpload(file => setIntraopPhotos(prev => [...prev, file]))}
                  className="border-2 border-dashed border-gray-300 rounded-lg px-4 py-3 text-sm text-gray-600 hover:border-blue-400 hover:text-blue-600 flex items-center gap-2">
                  <Camera className="w-4 h-4" /> Upload Intraoperative Photo
                </button>
                <div className="flex flex-wrap gap-2 mt-2">
                  {intraopPhotos.map((photo, i) => (
                    <div key={i} className="relative w-24 h-24 border rounded overflow-hidden group">
                      <img src={photo.data} alt={photo.name} className="w-full h-full object-cover" />
                      <button onClick={() => setIntraopPhotos(prev => prev.filter((_, idx) => idx !== i))}
                        className="absolute top-0 right-0 bg-red-500 text-white p-0.5 opacity-0 group-hover:opacity-100">
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={savePostOpNotes} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Save Post-Op Notes
                  </button>
                  {currentSurgery?.status === 'completed' && (
                    <button type="button" onClick={() => setShowFollowUpPlanner(true)} className="border border-green-600 text-green-700 px-4 py-2 rounded-lg flex items-center gap-2">
                      <Clock className="w-4 h-4" /> Follow-up visits
                    </button>
                  )}
                  <button onClick={downloadPostOpNotesPDF} className="border border-blue-600 text-blue-600 px-4 py-2 rounded-lg hover:bg-blue-50 flex items-center gap-2">
                    <Download className="w-4 h-4" /> Download PDF
                  </button>
                </div>
                <button onClick={goNext} className="text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  Next: Medications <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SECTION 12: POST-OP MEDICATIONS ==================== */}
        {activeSection === 'medications' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-4">Post-Operative Medications</h2>

              {/* Existing prescriptions from prescription service */}
              {prescriptions && prescriptions.filter(p => p.encounterId === currentSurgeryId).length > 0 && (
                <div className="mb-4 border rounded-lg p-3 bg-green-50">
                  <h3 className="text-sm font-bold text-green-800 mb-2">Previously Prescribed (from Prescription Service)</h3>
                  {prescriptions.filter(p => p.encounterId === currentSurgeryId).map(rx => (
                    <div key={rx.id} className="text-sm py-1">
                      {rx.medications?.map((m: any, mi: number) => (
                        <span key={mi}>{m.name} {m.dosage} {m.route} {m.frequency} </span>
                      ))}
                      <span className={`text-xs px-1.5 py-0.5 rounded ${rx.status === 'dispensed' ? 'bg-green-200' : 'bg-yellow-200'}`}>{rx.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* New medications */}
              <div className="mb-4">
                <h3 className="text-sm font-bold text-gray-800 mb-2">Add Post-Operative Medications</h3>
                <datalist id="postop-med-frequencies">
                  {['STAT', 'OD', 'BD', 'TDS', 'QDS', 'PRN', 'Nocte', '4 hourly', '6 hourly', '8 hourly', '12 hourly', 'Once daily'].map(f => <option key={f} value={f} />)}
                </datalist>
                {postOpMeds.map((med, i) => (
                  <div key={i} className="grid grid-cols-2 sm:grid-cols-6 gap-2 mb-2 text-sm">
                    <div className="col-span-2">
                      <input value={med.drug} onChange={e => { const u = [...postOpMeds]; u[i].drug = e.target.value; setPostOpMeds(u); }}
                        placeholder="Drug name" className="border rounded px-2 py-1 w-full" />
                      <DrugSafetyChip screen={postOpScreenByKey.get(postOpKey(med, i))} />
                    </div>
                    <input value={med.dose} onChange={e => { const u = [...postOpMeds]; u[i].dose = e.target.value; setPostOpMeds(u); }}
                      placeholder="Dose" className="border rounded px-2 py-1" />
                    <select value={med.route} onChange={e => { const u = [...postOpMeds]; u[i].route = e.target.value; setPostOpMeds(u); }}
                      className="border rounded px-2 py-1">
                      <option value="PO">PO</option>
                      <option value="IV">IV</option>
                      <option value="IM">IM</option>
                      <option value="SC">SC</option>
                      <option value="PR">PR</option>
                      <option value="topical">Topical</option>
                    </select>
                    {/* Any frequency can be typed; the usual ones are offered (owner, 21 Dec 2026). */}
                    <input value={med.frequency} onChange={e => { const u = [...postOpMeds]; u[i].frequency = e.target.value; setPostOpMeds(u); }}
                      list="postop-med-frequencies" placeholder="Frequency" title="Type any frequency, or pick a usual one"
                      className="border rounded px-2 py-1" data-testid="workflow-postop-frequency" />
                    <div className="flex gap-1">
                      <input value={med.duration} onChange={e => { const u = [...postOpMeds]; u[i].duration = e.target.value; setPostOpMeds(u); }}
                        placeholder="Duration" className="border rounded px-2 py-1 w-full" />
                      <button onClick={() => setPostOpMeds(prev => prev.filter((_, idx) => idx !== i))}
                        className="text-red-500 flex-shrink-0"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                ))}
                <button onClick={() => setPostOpMeds(prev => [...prev, { drug: '', dose: '', route: 'IV', frequency: 'bd', duration: '5 days' }])}
                  className="text-sm text-blue-600 hover:text-blue-800 flex items-center gap-1">
                  <Plus className="w-4 h-4" /> Add Medication
                </button>
              </div>

              {/* Common post-op meds quick add */}
              <div className="mb-4">
                <h3 className="text-sm font-bold text-gray-800 mb-2">Quick Add Common Post-Op Medications</h3>
                <div className="flex flex-wrap gap-2">
                  {[
                    { drug: 'Paracetamol', dose: '1g', route: 'IV', frequency: 'tds', duration: '3 days' },
                    { drug: 'Tramadol', dose: '100mg', route: 'IV', frequency: 'bd', duration: '3 days' },
                    { drug: 'Diclofenac', dose: '75mg', route: 'IM', frequency: 'bd', duration: '2 days' },
                    { drug: 'Ceftriaxone', dose: '1g', route: 'IV', frequency: 'bd', duration: '5 days' },
                    { drug: 'Metronidazole', dose: '500mg', route: 'IV', frequency: 'tds', duration: '5 days' },
                    { drug: 'Omeprazole', dose: '40mg', route: 'IV', frequency: 'od', duration: '5 days' },
                    { drug: 'Enoxaparin', dose: '40mg', route: 'SC', frequency: 'od', duration: '7 days' },
                    { drug: 'Ondansetron', dose: '4mg', route: 'IV', frequency: 'prn', duration: '2 days' },
                  ].map((med, i) => (
                    <button key={i} onClick={() => {
                      if (!postOpMeds.some(m => m.drug === med.drug)) {
                        setPostOpMeds(prev => [...prev, med]);
                      }
                    }}
                      className={`text-xs px-3 py-1.5 rounded-full border ${
                        postOpMeds.some(m => m.drug === med.drug) ? 'bg-blue-100 border-blue-300 text-blue-700' : 'bg-gray-50 hover:bg-gray-100'
                      }`}>
                      {med.drug} {med.dose}
                    </button>
                  ))}
                </div>
              </div>

              {/* The prescribing safety check and each medicine's findings, before prescribing. */}
              <PrescribingSafetyGate safety={postOpSafety} className="mb-4" />

              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex gap-2">
                  <button onClick={goPrev} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button onClick={savePostOpMeds} className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2">
                    <Save className="w-4 h-4" /> Prescribe Medications
                  </button>
                </div>
                <button onClick={() => navigate(-1)} className="text-gray-600 hover:text-gray-800 flex items-center gap-1">
                  Finish Workflow <Check className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom navigation */}
        <div className="mt-4 bg-white rounded-lg shadow p-3 flex items-center justify-between text-sm text-gray-500">
          <span>Section {currentSectionIndex + 1} of {SECTIONS.length}</span>
          <span>{Object.values(sectionCompletion).filter(Boolean).length}/{SECTIONS.length} completed</span>
        </div>
      </div>
      </div>

      {/* Follow-up confirmation list, shown when the operation is done */}
      <Sheet open={showFollowUpPlanner && !!currentSurgeryId} onClose={() => setShowFollowUpPlanner(false)} label="Follow-up visits" size="lg" closeOnBackdrop={false}>
        {() => currentSurgeryId && (
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-bold text-gray-900">Follow-up visits</h2>
              <button type="button" onClick={() => setShowFollowUpPlanner(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <FollowUpPlanner surgeryId={currentSurgeryId} onDone={() => setShowFollowUpPlanner(false)} />
          </div>
        )}
      </Sheet>

      {/* PIN-protected links: the anaesthetist (step 8) and the nurses (header) */}
      {shareKind && currentSurgeryId && patientId && (
        <SurgeryShareSheet
          open={!!shareKind}
          kind={shareKind}
          surgeryId={currentSurgeryId}
          patientId={patientId}
          hospitalId={currentSurgery?.hospitalId || user?.hospitalId || null}
          patientName={patientFullName(patient, 'Patient')}
          procedureName={selectedProcedure}
          operationDate={scheduledDate || null}
          buildSnapshot={() => buildShareSnapshot(shareKind)}
          warning={shareKind === 'nurse' && selectedConsumables.length === 0 ? 'No consumables are listed in step 3 yet, so the nurses will see none to prepare. Add them first if you want the nurses to prepare them.' : null}
          currentResults={invResults as unknown as Record<string, string>}
          onAccept={sub => acceptSurgeryShare(sub)}
          onReadEcg={src => { setShareKind(null); setLinkEcgImage(src); }}
          onClose={() => setShareKind(null)}
        />
      )}
      {/* A nurse's ECG photo, read like a scanned tracing; the confirmed line goes into step 2's ECG box */}
      <Sheet open={!!linkEcgImage} onClose={() => setLinkEcgImage(null)} label="Read the nurses' ECG photo" size="lg" closeOnBackdrop={false}>
        {() => linkEcgImage && (
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-bold text-gray-900">ECG photo from the nurses</h2>
              <button type="button" onClick={() => setLinkEcgImage(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <EcgTracingReader ageYears={patientAge || undefined} sex={patient?.gender} initialImage={linkEcgImage}
              onUse={summary => {
                setInvResults(p => ({ ...p, ecg: p.ecg.trim() ? `${p.ecg.trim()}\n${summary}` : summary, ecgDate: p.ecgDate || format(new Date(), 'yyyy-MM-dd') }));
                setLinkEcgImage(null);
                toast.success('ECG reading added to step 2 — save the step to keep it');
              }} />
          </div>
        )}
      </Sheet>
    </div>
  );
}
