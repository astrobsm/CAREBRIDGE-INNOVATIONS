/**
 * WoundProgress Monitor — longitudinal wound tracking & healing analytics.
 *
 * A CONSOLIDATING module, not a re-implementation. It adds the one thing the
 * existing wound suite lacked — a first-class wound identity followed over time
 * — and reuses everything already built:
 *   - aiWoundMeasurement (on-device CV) for photo measurement
 *   - WoundHealingMap for the serial spatial overlay
 *   - MonitorTrendChart + aiWoundMeasurement.generateProgressReport for trends
 *   - the shared Dexie + Supabase sync layer for offline-first storage
 *
 * Views:
 *   dashboard  → aggregate across all monitored wounds, worsening surfaced first
 *   patient    → a patient's wounds; register a new wound
 *   wound      → three-panel detail: map | timeline+capture | analytics
 */

import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowLeft, Camera, ChevronLeft, ChevronRight, Download, FileText,
  Image as ImageIcon,
  LineChart, Plus, Printer, RefreshCw, Ruler, Search, TrendingDown, TrendingUp,
  Minus, Loader2, Pencil, Sparkles, X,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { safeReturnPath } from '../services/returnPath';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import toast from 'react-hot-toast';
import type { Patient } from '../../../types';
import { aiWoundMeasurement, type WoundProgressEntry, type AiWoundAssessment, type WoundMeasurementResult } from '../services/aiWoundMeasurement';
// Claude's reading of a wound photo runs through the scan queue (offline-first
// scanning, Stage C): the photo is saved on the device first, read now or when
// the network returns, and reaches the record only when this form is saved.
import { capturePhoto, type CapturedPhoto } from '../../photos/photoService';
import { enqueueScan, loadJobPages, markScanJobApplied, runScanJob, setScanJobReturnPath, watchScanJob } from '../../scan-queue/queue';
import { fetchCloudPage } from '../../scan-queue/cloud';
import { isFinal, normaliseJob, type ScanJob } from '../../scan-queue/records';
import { SavedOnDevice } from '../../scan-queue/components/ScanParts';
import {
  WOUND_SCAN_TARGET, formAfterReading, normaliseWoundReading, parseWoundScanPath,
  suggestionText, withWoundScanContext, woundScanReturnPath, type ReadingSuggestion,
} from '../services/woundPhotoScan';
import { useWoundPhotoConsent } from '../components/WoundPhotoConsent';
import {
  REFERENCE_PHOTO_MAX_PX, TRACE_FRAME_MAX_PX,
  renderReferencePhoto, downscaleDataUrl, prepareTraceFrame,
  dataUrlBytes, formatBytes,
} from '../services/capturedFrame';
import { toProgressEntries } from '../services/woundAnalytics';
import {
  printDressingProtocol,
  exportDressingProtocolPDF,
  determineWoundPhase as getDressingPhase,
  type DressingProtocolData,
} from '../../../utils/dressingProtocolPrint';
import { generateCalibrationRulerPDF } from '../../../utils/calibrationRulerPdf';
import {
  generateWoundAssessmentPDF,
  type WoundAssessmentPDFOptions,
} from '../../../utils/clinicalPdfGenerators';
import type { CalibratedMeasurement } from '../../../services/woundMeasurementEngine';
import { detectCalibrationMarker } from '../../../services/woundMeasurementEngine';
import type { TracerCalibration } from '../../../components/clinical/WoundTracer';
import type { Point, Trace, TissueRemainder, SurfaceKind } from '../../../services/planimetry';
import { WOUND_TISSUE_FIELDS, hasTissueSplit } from '../tissueFields';
import { chronicityOf, woundClassLabel, type WoundChronicity } from '../../../data/woundClassification';
import {
  listWounds, getWoundTimeline, getMonitorDashboard, createWound, addAssessment, updateAssessment,
  importLegacyWounds,
  computeHealingAnalytics, healingAlerts, HEALING_STATUS_META,
  type MonitoredWound, type WoundAssessment, type HealingStatus, type MonitoredWoundSummary,
  type MonitorDashboard, type TissueType,
  type WoundAssessmentPhoto,
  type HealingAnalytics,
} from '../services/woundMonitorService';
import { HospitalNumberField, type NumberCheck } from '../../patients/components/HospitalNumberField';
import { registerNewPatient } from '../../patients/services/registration';
import { useRegistrationHospital } from '../../patients/components/useRegistrationHospital';

import { StoredWoundImage, pickImageSrc } from '../components/StoredWoundImage';
import { PhotoSourceButtons } from '../components/PhotoSourceButtons';
import { loadPatientPhotoLibrary } from '../photoLibraryLoad';
import { AssessmentPhotoThumb } from '../components/AssessmentPhotoThumb';
import {
  buildRawFramePhoto, buildTracedPhoto, canRetrace, decideTracePhoto, describeChange,
  lastRevision, latestAssessment, photoRecordIndex, primaryPhoto, tracingKey,
  type AssessmentPatch, type LiveTracing,
} from '../services/assessmentEdit';
import { assessmentFieldValues, measurementFromTraces } from '../services/assessmentForm';
import { blankNewWound, newWoundProblem, newWoundRecord, type NewWoundDetails } from '../services/woundRegistration';
import { listBatchDrafts, loadBatchDraft } from '../services/batchDraftStore';
import { capturingSetId, listClinicSets } from '../services/clinicPhotoStore';
import { takenTimeLabel, woundPhotosOf, type ClinicSet } from '../services/clinicPhotos';
import { savedTimeLabel, summariseDraft, type DraftSummary } from '../services/batchCapture';
import { Field, Modal } from '../components/monitorUi';
import { AssessmentFieldsForm } from '../components/AssessmentFieldsForm';
import { NewWoundFields } from '../components/NewWoundFields';
import { patientFullName } from '../../../utils/patientName';
import { AssistedReviewBadge, AssistedReviewSheet, useCurrentReviews, type AssistedReviewTarget } from '../assisted/AssistedReviewSheet';
import { woundMonitorTarget } from '../assisted/targets';
import { REVIEW_SECTIONS, type WoundReview } from '../assisted/core';

/** An APPROVED assisted review, as the assessment PDF prints it; a draft prints nothing. */
function approvedReviewForPdf(r?: WoundReview) {
  if (!r || r.status !== 'approved' || !r.approvedAt) return undefined;
  return {
    sections: REVIEW_SECTIONS.map(x => ({ label: x.label, body: (r.review[x.key] ?? '').trim() })).filter(x => x.body),
    approvedByName: r.approvedByName || 'the approving doctor', approvedRole: r.approvedRole, approvedAt: new Date(r.approvedAt),
  };
}

const WoundHealingMap = lazy(() => import('../components/WoundHealingMap'));
const MonitorTrendChart = lazy(() => import('../components/MonitorTrendChart'));
// Heavy (pulls TensorFlow via the measurement engine) and only needed when the
// clinician chooses the guided path, so it stays out of the main chunk.
const CalibratedWoundCapture = lazy(() => import('../components/CalibratedWoundCapture'));
// Only loaded when the clinician chooses to trace. The scale is set inside
// it, by tapping the two ends of the reference marker.
const WoundTracer = lazy(() => import('../../../components/clinical/WoundTracer'));
// "Measure several wounds": only loaded when the batch is opened.
const BatchMeasureFlow = lazy(() => import('../components/BatchMeasureFlow'));
// "Clinic photos": photograph now, identify and measure later. Only loaded when opened.
const ClinicCaptureSheet = lazy(() => import('../components/ClinicPhotosFlow').then(m => ({ default: m.ClinicCaptureSheet })));
const ClinicPhotosWaiting = lazy(() => import('../components/ClinicPhotosFlow').then(m => ({ default: m.ClinicPhotosWaiting })));

/**
 * The tissues traced on a wound bed — the four the assessment records as
 * percentages. (Raw / epithelialised-only palettes suit donor sites instead.)
 */
// Eschar and the exposed structures added 16 Dec 2026 (owner's choice).
const WOUND_TRACE_KINDS: SurfaceKind[] = [
  'granulation', 'slough', 'necrotic', 'eschar', 'epithelialised', 'exposed_bone', 'exposed_tendon', 'exposed_hardware',
];

/**
 * A frame prepared for tracing: the decoded, downscaled photograph the tracing
 * and scale screens draw from directly, and the scale read from it.
 */
interface TraceSource {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  width: number;
  height: number;
  pxPerCm: number | null;
  /** How the scale was set, shown beside it. */
  scaleLabel?: string;
  /**
   * A green marker the detector found in this frame. Offered as a one-tap
   * shortcut beside the two-point calibration, never applied unasked when
   * the frame came straight to tracing.
   */
  detected?: { pixelsPerCm: number; method: string; label: string } | null;
  /** The automatic outline, in this frame's pixels, offered as a starting point. */
  suggestedOutline?: Point[] | null;
  /** The two-point scale line set on this frame, redrawn when tracing is reopened. */
  scaleLine?: { a: Point; b: Point; cm: number } | null;
  /**
   * The tracing last used for the form: the outline and the labelled patches.
   * Reopening "Trace the margin" starts from it, so the patches can be
   * relabelled or added to.
   */
  traced?: { traces: Trace[]; remainder?: TissueRemainder } | null;
  /**
   * The frame as a JPEG without anything drawn on it, when it was reopened
   * from a saved photo: reused as is rather than re-encoded on every save.
   */
  sourceImageData?: string;
  /** When a reopened saved photo was taken, kept on the re-traced copy. */
  takenAt?: string;
}

/** JPEG quality of the stored unannotated frame (the traced copy uses the same). */
const SOURCE_FRAME_QUALITY = 0.8;

/** A datetime-local value (local time, to the minute) for an ISO time. */
function toLocalInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const fmtDateTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

// Wound types come from src/data/woundClassification.ts: Acute or Chronic
// first, then the type for that choice (WoundClassificationPicker, inside
// NewWoundFields). The form's option lists live with AssessmentFieldsForm.

type View =
  | { kind: 'dashboard' }
  /** openBatch: go straight into the patient's "Measure several wounds" batch. */
  | { kind: 'patient'; patient: Patient; openBatch?: boolean }
  | { kind: 'wound'; patient: Patient; wound: MonitoredWound; scanJobId?: string };

const fmtArea = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? '—' : `${Number(v).toFixed(1)} cm²`;

const patientName = (p?: { firstName?: string; lastName?: string } | null) =>
  patientFullName(p) || 'Patient';

// ════════════════════════════════════════════════════════════════════════════

const WoundProgressMonitorPage: React.FC = () => {
  const [view, setView] = useState<View>({ kind: 'dashboard' });

  // Opened from a patient (e.g. the patient hub with ?patientId=): go straight
  // to that patient's wounds. Applied once, so it never fights later navigation.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedPatientId = searchParams.get('patientId');
  // ?woundId= (with the patient): open that wound directly (a review's "Measure now").
  const linkedWoundId = searchParams.get('woundId');
  const linkedApplied = useRef(false);
  useEffect(() => {
    if (!linkedPatientId || linkedApplied.current) return;
    linkedApplied.current = true;
    void (async () => {
      const p = await db.patients.get(linkedPatientId);
      if (!p) return;
      const w = linkedWoundId ? await db.monitoredWounds.get(linkedWoundId) : undefined;
      setView(v => (v.kind !== 'dashboard' ? v
        : w && w.patientId === p.id ? { kind: 'wound', patient: p, wound: w } : { kind: 'patient', patient: p }));
    })();
  }, [linkedPatientId, linkedWoundId]);
  // ?returnTo=: where the clinician came from (an in-app path only), offered as "Back to the review".
  const returnTo = safeReturnPath(searchParams.get('returnTo'));

  // A wound photo read by Claude, to confirm (?scanJob=: the toast's Open, the
  // scan tray, the patient's Scanned documents): open its wound and its form.
  const scanJobParam = searchParams.get('scanJob');
  useEffect(() => {
    if (!scanJobParam) return;
    let live = true;
    void (async () => {
      const stored = await db.scanJobs.get(scanJobParam);
      if (!live) return;
      if (!stored || stored.target !== WOUND_SCAN_TARGET) { toast.error('That wound photo is not on this device yet. Try again after the next sync.'); return; }
      const ctx = parseWoundScanPath(stored.returnPath);
      const wound = ctx.woundId ? await db.monitoredWounds.get(ctx.woundId) : undefined;
      const patient = wound ? await db.patients.get(wound.patientId) : undefined;
      if (!live) return;
      if (!wound || !patient) { toast.error('The wound for this photo is not on this device yet. Try again after the next sync.'); return; }
      setView({ kind: 'wound', patient, wound, scanJobId: stored.id });
    })();
    return () => { live = false; };
  }, [scanJobParam]);

  /** The scan was dealt with (saved, or the form closed): leave the link, so a reload does not reopen it. */
  const scanHandled = useCallback(() => {
    setView(v => (v.kind === 'wound' && v.scanJobId ? { ...v, scanJobId: undefined } : v));
    if (searchParams.get('scanJob')) {
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        for (const k of ['scanJob', 'wound', 'assessment', 'calib']) next.delete(k);
        return next;
      }, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  return (
    <div className="min-h-screen bg-gray-50 -m-4 sm:-m-6 p-4 md:p-6">
      <div className="max-w-7xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-sm">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900">WoundProgress Monitor</h1>
              <p className="text-sm text-gray-500">Assisted wound assessment & longitudinal healing analytics</p>
            </div>
          </div>
        </header>

        {returnTo && (
          <Link to={returnTo} data-testid="wound-monitor-return"
            className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm font-medium text-indigo-900 hover:bg-indigo-100">
            <span>Measured? Go back to the review: it reads the new measurement.</span>
            <span className="shrink-0 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs text-white">Back to the review</span>
          </Link>
        )}

        {view.kind === 'dashboard' && (
          <DashboardView
            onOpenWound={(patient, wound) => setView({ kind: 'wound', patient, wound })}
            onPickPatient={(patient, openBatch) => setView({ kind: 'patient', patient, openBatch })}
          />
        )}
        {view.kind === 'patient' && (
          <PatientView
            patient={view.patient}
            openBatch={view.openBatch}
            onBack={() => setView({ kind: 'dashboard' })}
            onOpenWound={wound => setView({ kind: 'wound', patient: view.patient, wound })}
          />
        )}
        {view.kind === 'wound' && (
          <WoundDetailView
            patient={view.patient}
            wound={view.wound}
            scanJobId={view.scanJobId}
            onScanHandled={scanHandled}
            onBack={() => setView({ kind: 'patient', patient: view.patient })}
          />
        )}
      </div>
    </div>
  );
};

// ── Dashboard ───────────────────────────────────────────────────────────────

const DashboardView: React.FC<{
  onOpenWound: (patient: Patient, wound: MonitoredWound) => void;
  onPickPatient: (patient: Patient, openBatch?: boolean) => void;
}> = ({ onOpenWound, onPickPatient }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<MonitorDashboard | null>(null);
  const [showPicker, setShowPicker] = useState(false);

  const [imported, setImported] = useState(0);
  // Unfinished "Measure several wounds" batches kept on this phone (e.g. after a reload).
  const [batches, setBatches] = useState<Array<DraftSummary & { patient: Patient }>>([]);
  // "Clinic photos" taken but not yet assigned to a patient.
  const [clinicSets, setClinicSets] = useState<ClinicSet[]>([]);
  // Photographing: reopened on the same patient's set after a reload (the camera app often causes one).
  const [capture, setCapture] = useState<{ continueSetId: string | null } | null>(() => {
    const id = capturingSetId();
    return id ? { continueSetId: id } : null;
  });
  const [identifying, setIdentifying] = useState(false);

  const loadOnPhone = useCallback(async () => {
    const list = await listBatchDrafts();
    const withPatients = await Promise.all(list.map(async s => {
      const patient = await db.patients.get(s.patientId);
      return patient ? { ...s, patient } : null;
    }));
    setBatches(withPatients.filter(Boolean) as Array<DraftSummary & { patient: Patient }>);
    setClinicSets(await listClinicSets());
  }, []);

  useEffect(() => { void loadOnPhone(); }, [loadOnPhone]);
  const clinicPhotoCount = clinicSets.reduce((t, s) => t + woundPhotosOf(s).length, 0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      // Pull across anything still sitting in the old Wounds module — including
      // legacy rows that only arrive later via cloud sync. Idempotent, so a
      // failure here must never block the dashboard.
      try {
        const n = await importLegacyWounds();
        if (n) setImported(n);
      } catch (e) {
        console.warn('[WoundMonitor] Legacy import skipped:', e);
      }
      setData(await getMonitorDashboard());
    } catch (e: any) {
      setError(e?.message || 'Could not load the monitor dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const stats = [
    { label: 'Active wounds', value: data?.totalActive ?? 0, tone: 'text-gray-900', Icon: Ruler },
    { label: 'Improving', value: data?.improving ?? 0, tone: 'text-green-600', Icon: TrendingDown },
    { label: 'Stalled', value: data?.stagnant ?? 0, tone: 'text-amber-600', Icon: Minus },
    { label: 'Worsening', value: data?.worsening ?? 0, tone: 'text-red-600', Icon: TrendingUp },
  ];

  return (
    <div className="space-y-6">
      {imported > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2.5 text-sm text-blue-800">
          Brought {imported} wound{imported === 1 ? '' : 's'} across from the previous Wounds
          module. Each opens with its recorded measurements as the first assessment.
        </div>
      )}
      {clinicSets.length > 0 && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2.5 text-sm text-indigo-900 flex flex-wrap items-center gap-2" data-testid="clinic-waiting-banner">
          <span className="flex-1 min-w-[12rem]">
            Clinic photos to identify: <strong>{clinicSets.length} patient{clinicSets.length === 1 ? '' : 's'}</strong>,
            {' '}{clinicPhotoCount} wound photo{clinicPhotoCount === 1 ? '' : 's'}
            {' '}(taken {takenTimeLabel({ ...clinicSets[0], photos: clinicSets.flatMap(s => s.photos) })}), kept on this phone.
          </span>
          <button
            onClick={() => setIdentifying(true)}
            data-testid="clinic-identify"
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium"
          >
            Identify and measure
          </button>
        </div>
      )}
      {batches.map(b => (
        <div key={b.patientId} className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 text-sm text-amber-900 flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[12rem]">
            Unfinished wound batch for <strong>{patientName(b.patient)}</strong>: {b.remaining} wound
            {b.remaining === 1 ? '' : 's'} still to measure, kept on this phone ({savedTimeLabel(b.updatedAt)}).
          </span>
          <button
            onClick={() => onPickPatient(b.patient)}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-medium"
          >
            Open patient
          </button>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800">Monitored wounds</h2>
        <div className="flex items-center gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-gray-100 text-gray-500" title="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => setCapture({ continueSetId: null })}
            data-testid="open-clinic-photos"
            className="flex items-center gap-2 px-3 py-2 border border-teal-600 text-teal-700 hover:bg-teal-50 rounded-lg text-sm font-medium transition-colors"
            title="Photograph wounds of several patients now; identify and measure them later"
          >
            <Camera className="w-4 h-4" /> Clinic photos
          </button>
          <button
            onClick={() => setShowPicker(true)}
            className="flex items-center gap-2 px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" /> New wound
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map(({ label, value, tone, Icon }) => (
          <div key={label} className="bg-white rounded-xl border p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">{label}</span>
              <Icon className={`w-4 h-4 ${tone}`} />
            </div>
            <div className={`text-2xl font-bold mt-1 tabular-nums ${tone}`}>{value}</div>
          </div>
        ))}
      </div>

      {data?.avgVelocityCm2PerWeek != null && (
        <div className="bg-white rounded-xl border p-4 text-sm text-gray-600">
          Mean healing velocity across active wounds:{' '}
          <strong className={data.avgVelocityCm2PerWeek < 0 ? 'text-green-600' : 'text-red-600'}>
            {data.avgVelocityCm2PerWeek < 0 ? '' : '+'}{data.avgVelocityCm2PerWeek.toFixed(2)} cm²/week
          </strong>{' '}
          {data.avgVelocityCm2PerWeek < 0 ? '(shrinking — healing)' : '(growing — review)'}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">{[0, 1, 2].map(i => <div key={i} className="h-16 rounded-xl bg-gray-100 animate-pulse" />)}</div>
      ) : error ? (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {error}
          <button onClick={load} className="ml-auto underline">Retry</button>
        </div>
      ) : !data?.wounds.length ? (
        <div className="bg-white rounded-xl border p-10 text-center text-gray-500">
          <Ruler className="w-10 h-10 mx-auto mb-3 text-gray-300" />
          No wounds are currently being monitored. Register a wound to begin tracking healing.
        </div>
      ) : (
        <ul className="space-y-2">
          {data.wounds.map(w => (
            <WoundRow
              key={w.id}
              wound={w}
              onClick={async () => {
                const patient = await db.patients.get(w.patientId);
                if (patient) onOpenWound(patient, w);
              }}
            />
          ))}
        </ul>
      )}

      {showPicker && (
        <PatientPickerModal
          onClose={() => setShowPicker(false)}
          onPick={patient => { setShowPicker(false); onPickPatient(patient); }}
        />
      )}

      {capture && (
        <Suspense fallback={null}>
          <ClinicCaptureSheet
            continueSetId={capture.continueSetId}
            onClose={() => { setCapture(null); void loadOnPhone(); }}
          />
        </Suspense>
      )}
      {identifying && (
        <Suspense fallback={null}>
          <ClinicPhotosWaiting
            onClose={() => { setIdentifying(false); void loadOnPhone(); }}
            renderPatientPicker={props => <PatientPickerModal {...props} />}
            onMeasure={patient => { setIdentifying(false); onPickPatient(patient, true); }}
          />
        </Suspense>
      )}
    </div>
  );
};

const StatusBadge: React.FC<{ status?: HealingStatus }> = ({ status }) => {
  const meta = HEALING_STATUS_META[status || 'insufficient_data'];
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${meta.color}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} /> {meta.label}
    </span>
  );
};

/** Acute or chronic, read from the type for wounds recorded before the choice existed. */
const woundChronicityOf = (w: Pick<MonitoredWound, 'woundChronicity' | 'woundType'>): WoundChronicity | null =>
  w.woundChronicity ?? chronicityOf(w.woundType);

/** "Acute" or "Chronic" for the reports; empty when it cannot be told. */
const classificationText = (w: Pick<MonitoredWound, 'woundChronicity' | 'woundType'>): string => {
  const c = woundChronicityOf(w);
  return c ? woundClassLabel(c, '') : '';
};

const ChronicityBadge: React.FC<{ wound: Pick<MonitoredWound, 'woundChronicity' | 'woundType'> }> = ({ wound }) => {
  const c = woundChronicityOf(wound);
  if (!c) return null;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
      c === 'acute' ? 'bg-orange-50 text-orange-700 border-orange-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200'
    }`}>
      {c === 'acute' ? 'Acute' : 'Chronic'}
    </span>
  );
};

const WoundRow: React.FC<{ wound: MonitoredWoundSummary; onClick: () => void }> = ({ wound, onClick }) => {
  const name = patientName(wound);
  return (
    <li>
      <button
        onClick={onClick}
        className="w-full flex items-center gap-4 bg-white rounded-xl border p-4 hover:border-teal-300 hover:shadow-sm transition text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-gray-900 truncate">{wound.label || wound.woundType || 'Wound'}</span>
            <ChronicityBadge wound={wound} />
            <StatusBadge status={wound.healingStatus} />
          </div>
          <div className="text-xs text-gray-500 mt-0.5 truncate">
            {name}{wound.hospitalNumber ? ` • ${wound.hospitalNumber}` : ''}
            {wound.anatomicalLocation ? ` • ${wound.anatomicalLocation}` : ''}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-sm font-semibold text-gray-900 tabular-nums">{fmtArea(wound.latestAreaCm2)}</div>
          <div className="text-xs text-gray-400 tabular-nums">
            {wound.healingVelocityCm2PerWeek != null
              ? `${Number(wound.healingVelocityCm2PerWeek) < 0 ? '' : '+'}${Number(wound.healingVelocityCm2PerWeek).toFixed(2)}/wk`
              : `${wound.assessmentCount || 0} assessment${(wound.assessmentCount || 0) === 1 ? '' : 's'}`}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-gray-300 shrink-0" />
      </button>
    </li>
  );
};

// ── Patient view ────────────────────────────────────────────────────────────

const PatientView: React.FC<{
  patient: Patient;
  /** Open the unfinished batch at once (clinic photos just assigned to this patient). */
  openBatch?: boolean;
  onBack: () => void;
  onOpenWound: (wound: MonitoredWound) => void;
}> = ({ patient, openBatch, onBack, onOpenWound }) => {
  const [wounds, setWounds] = useState<MonitoredWound[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  // "Measure several wounds": open, and whether to go straight back into an unfinished batch.
  const [batch, setBatch] = useState<{ resume: boolean } | null>(openBatch ? { resume: true } : null);
  // An unfinished batch kept on this phone for this patient.
  const [pendingBatch, setPendingBatch] = useState<DraftSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setWounds(await listWounds(patient.id));
    setLoading(false);
  }, [patient.id]);

  useEffect(() => { load(); }, [load]);

  const checkBatch = useCallback(async () => {
    const d = await loadBatchDraft(patient.id);
    setPendingBatch(d ? summariseDraft(d) : null);
  }, [patient.id]);

  useEffect(() => { if (!batch) void checkBatch(); }, [batch, checkBatch]);

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="w-4 h-4" /> Monitor dashboard
      </button>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">{patientName(patient)}</h2>
          {patient.hospitalNumber && <p className="text-sm text-gray-500">{patient.hospitalNumber}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            onClick={() => setBatch({ resume: false })}
            className="flex items-center gap-2 px-3 py-2 border border-teal-600 text-teal-700 hover:bg-teal-50 rounded-lg text-sm font-medium"
          >
            <Camera className="w-4 h-4" /> Measure several wounds
          </button>
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium"
          >
            <Plus className="w-4 h-4" /> Register wound
          </button>
        </div>
      </div>

      {pendingBatch && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 text-sm text-amber-900 flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[12rem]">
            Unfinished batch on this phone: {pendingBatch.remaining} of {pendingBatch.items} wound
            {pendingBatch.items === 1 ? '' : 's'} still to measure ({pendingBatch.photos} photo
            {pendingBatch.photos === 1 ? '' : 's'}, saved {savedTimeLabel(pendingBatch.updatedAt)}).
          </span>
          <button
            onClick={() => setBatch({ resume: true })}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-medium"
          >
            Continue
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-24 rounded-xl bg-gray-100 animate-pulse" />
      ) : !wounds.length ? (
        <div className="bg-white rounded-xl border p-8 text-center text-gray-500">
          No wounds recorded for this patient yet.
          <p className="text-xs mt-2">
            Several wounds to record? Use <strong>Measure several wounds</strong>: photograph and name
            each, then trace them one after another.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {wounds.map(w => <WoundRow key={w.id} wound={w as MonitoredWoundSummary} onClick={() => onOpenWound(w)} />)}
        </ul>
      )}

      {showForm && (
        <NewWoundModal
          patient={patient}
          onClose={() => setShowForm(false)}
          onCreated={w => { setShowForm(false); load(); onOpenWound(w); }}
        />
      )}

      {batch && (
        <Suspense fallback={null}>
          <BatchMeasureFlow
            patient={patient}
            wounds={wounds}
            resume={batch.resume}
            onClose={() => setBatch(null)}
            onSaved={load}
            onOpenWound={onOpenWound}
          />
        </Suspense>
      )}
    </div>
  );
};

// ── Wound detail: three panels + trend ──────────────────────────────────────

const WoundDetailView: React.FC<{
  patient: Patient;
  wound: MonitoredWound;
  /** A wound photo read by Claude, to review in the assessment form. */
  scanJobId?: string;
  onScanHandled?: () => void;
  onBack: () => void;
}> = ({ patient, wound, scanJobId, onScanHandled, onBack }) => {
  const [assessments, setAssessments] = useState<WoundAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [capturing, setCapturing] = useState(false);
  // The recorded assessment being adjusted, if any (same modal, edit mode).
  const [editing, setEditing] = useState<WoundAssessment | null>(null);
  // The scanned photo the form is opened on (a new assessment from it, or the
  // assessment saved before its reading came back).
  const [reviewJob, setReviewJob] = useState<ScanJob | null>(null);
  const { user } = useAuth();
  const scanHandledRef = useRef(onScanHandled);
  scanHandledRef.current = onScanHandled;

  useEffect(() => {
    if (!scanJobId) return;
    let live = true;
    void (async () => {
      const stored = await db.scanJobs.get(scanJobId);
      if (!live || !stored) return;
      const job = normaliseJob(stored);
      if (isFinal(job.status)) {
        toast(job.status === 'applied' ? 'This photo\'s reading has already been confirmed.' : 'This photo\'s reading was discarded.');
        scanHandledRef.current?.();
        return;
      }
      const ctx = parseWoundScanPath(job.returnPath);
      const saved = ctx.assessmentId ? await db.woundAssessments.get(ctx.assessmentId) : undefined;
      if (!live) return;
      setReviewJob(job);
      if (saved) { setCapturing(false); setEditing(saved); } else { setEditing(null); setCapturing(true); }
    })();
    return () => { live = false; };
  }, [scanJobId]);

  const load = useCallback(async () => {
    setLoading(true);
    setAssessments(await getWoundTimeline(wound.id));
    setLoading(false);
  }, [wound.id]);

  useEffect(() => { load(); }, [load]);

  const entries = useMemo(() => toProgressEntries(assessments), [assessments]);
  const analytics = useMemo(() => computeHealingAnalytics(assessments), [assessments]);
  const report = useMemo(
    () => (entries.length >= 2 ? aiWoundMeasurement.generateProgressReport(entries) : null),
    [entries],
  );
  const alerts = healingAlerts(analytics);
  const latest = latestAssessment(assessments);

  // Every photograph across the wound's timeline, oldest first, each still
  // paired with the assessment it was measured from.
  const photoRecords = useMemo<PhotoRecord[]>(() => {
    const out: PhotoRecord[] = [];
    for (const a of assessments) {
      for (const photo of a.photos || []) {
        if (photo?.imageData || photo?.url) out.push({ photo, assessment: a });
      }
    }
    return out.sort((x, y) =>
      new Date(x.assessment.assessedAt || x.assessment.createdAt).getTime() -
      new Date(y.assessment.assessedAt || y.assessment.createdAt).getTime());
  }, [assessments]);

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  // Assisted review of an assessment's photo (draft → edited → approved by a doctor).
  const [assistTarget, setAssistTarget] = useState<AssistedReviewTarget | null>(null);
  const reviewOf = useCurrentReviews(patient.id);
  const openAssisted = (a: WoundAssessment) => {
    const t = woundMonitorTarget(patient, wound, assessments, a, analytics);
    if (t) setAssistTarget(t); else toast.error('This assessment has no photo to review.');
  };

  /** Open the viewer on this assessment's photo. */
  const openPhotoOf = (a: WoundAssessment) => {
    const photo = primaryPhoto(a);
    if (!photo) return;
    const i = photoRecordIndex(photoRecords, a.id, photo.id);
    if (i >= 0) setViewerIndex(i);
  };

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="w-4 h-4" /> {patientName(patient)}
      </button>

      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-semibold text-gray-900">{wound.label || wound.woundType || 'Wound'}</h2>
            <ChronicityBadge wound={wound} />
            <StatusBadge status={analytics.status} />
          </div>
          <p className="text-sm text-gray-500">
            {[wound.woundType, wound.anatomicalLocation, wound.bodySide].filter(Boolean).join(' • ')}
          </p>
        </div>
        <button
          onClick={() => setCapturing(true)}
          className="flex items-center gap-2 px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium"
        >
          <Camera className="w-4 h-4" /> New assessment
        </button>
      </div>

      {alerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1">
          {alerts.map((a, i) => (
            <div key={i} className="flex items-start gap-2 text-sm text-amber-800">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> <span>{a}</span>
            </div>
          ))}
        </div>
      )}

      {/* Three panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left: serial healing map */}
        <div className="bg-white rounded-xl border p-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
            <Ruler className="w-4 h-4 text-teal-600" /> Serial healing map
          </h3>
          {loading ? (
            <div className="h-64 bg-gray-50 rounded animate-pulse" />
          ) : entries.length ? (
            <Suspense fallback={<div className="h-64 bg-gray-50 rounded animate-pulse" />}>
              <WoundHealingMap measurements={entries} height={280} />
            </Suspense>
          ) : (
            <div className="h-64 flex items-center justify-center text-sm text-gray-400 text-center px-4">
              Capture the first assessment to start the healing map.
            </div>
          )}
        </div>

        {/* Center: analytics */}
        <div className="bg-white rounded-xl border p-4 space-y-3">
          <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
            <LineChart className="w-4 h-4 text-teal-600" /> Healing analytics
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <Metric label="Current area" value={fmtArea(latest?.areaCm2)} />
            <Metric label="Baseline" value={fmtArea(entries[0]?.area)} />
            <Metric
              label="Area reduction"
              value={`${analytics.percentAreaReduction >= 0 ? '' : '+'}${analytics.percentAreaReduction.toFixed(0)}%`}
              tone={analytics.percentAreaReduction > 0 ? 'text-green-600' : analytics.percentAreaReduction < 0 ? 'text-red-600' : undefined}
            />
            <Metric
              label="Velocity"
              value={`${analytics.velocityCm2PerWeek < 0 ? '' : '+'}${analytics.velocityCm2PerWeek.toFixed(2)} cm²/wk`}
              tone={analytics.velocityCm2PerWeek < 0 ? 'text-green-600' : analytics.velocityCm2PerWeek > 0 ? 'text-red-600' : undefined}
            />
            <Metric
              label="Projected closure"
              value={analytics.projectedDaysToClosure != null ? `${analytics.projectedDaysToClosure} days` : '—'}
            />
            <Metric label="Assessments" value={String(analytics.assessmentCount)} />
          </div>
          {latest && hasTissueSplit(latest) && (
            <TissueBar latest={latest} />
          )}
          {latest?.foreignBody && (
            <p className="mt-2 text-xs text-red-700" data-testid="foreign-body-flag">
              Foreign body in the wound{latest.foreignBodyNote ? `: ${latest.foreignBodyNote}` : ''}
            </p>
          )}
        </div>

        {/* Right: latest clinical assessment */}
        <div className="bg-white rounded-xl border p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-gray-700">Latest clinical assessment</h3>
            {latest && (
              <button
                onClick={() => setEditing(latest)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-teal-700 hover:bg-teal-50"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit
              </button>
            )}
          </div>
          {latest ? (
            <div className="space-y-2.5">
              {/* The photograph the figures were measured from. */}
              <AssessmentPhotoThumb
                photo={primaryPhoto(latest)}
                alt={`Wound photograph, ${fmtDateTime(latest.assessedAt)}`}
                onOpen={() => openPhotoOf(latest)}
                size="lg"
              />
              {latest.infectionSigns?.length ? (
                <div className="flex items-start gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                  <span>Infection signs: {latest.infectionSigns.join(', ')}</span>
                </div>
              ) : null}

              <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                <ClinicalFact label="Exudate" value={
                  [latest.exudateAmount, latest.exudateType].filter(Boolean).join(' · ')
                } />
                <ClinicalFact label="Pain" value={latest.painLevel != null ? `${latest.painLevel}/10` : ''} />
                <ClinicalFact label="Odour" value={latest.odor === undefined ? '' : latest.odor ? 'Present' : 'Absent'} />
                <ClinicalFact label="Peri-wound" value={latest.periWoundCondition} />
                <ClinicalFact label="Dressing" value={latest.dressingType} />
                <ClinicalFact label="Frequency" value={latest.dressingFrequency} />
              </dl>

              {latest.tissueTypes?.length ? (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {latest.tissueTypes.map(t => (
                    <span key={t} className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[11px] capitalize">{t}</span>
                  ))}
                </div>
              ) : null}

              {latest.clinicalDescription && (
                <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap pt-1 border-t">
                  {latest.clinicalDescription}
                </p>
              )}
              {latest.assessedAt && (
                <p className="text-xs text-gray-400">Assessed {fmtDateTime(latest.assessedAt)}</p>
              )}
              <EditedNote assessment={latest} />
            </div>
          ) : (
            <p className="text-sm text-gray-400">No assessment recorded yet.</p>
          )}
        </div>
      </div>

      {/* Clinical outputs — carried over from the Wounds module */}
      <div className="bg-white rounded-xl border p-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">Clinical documents</h3>
        <div className="flex flex-wrap gap-2">
          <DocButton icon={<Printer className="w-4 h-4" />} disabled={!latest}
            onClick={() => latest && printDressingProtocol(dressingData(patient, wound, latest, user))}>
            Print dressing protocol
          </DocButton>
          <DocButton icon={<Download className="w-4 h-4" />} disabled={!latest}
            onClick={() => latest && exportDressingProtocolPDF(dressingData(patient, wound, latest, user))}>
            Dressing protocol PDF
          </DocButton>
          <DocButton icon={<FileText className="w-4 h-4" />} disabled={!latest}
            onClick={() => latest && generateWoundAssessmentPDF({
              ...woundReportOptions(patient, wound, latest, analytics, user),
              assistedReview: approvedReviewForPdf(reviewOf.get(latest.id)),
            })}>
            Assessment report PDF
          </DocButton>
          <DocButton icon={<Ruler className="w-4 h-4" />} onClick={() => generateCalibrationRulerPDF()}>
            Print calibration markers
          </DocButton>
        </div>
        <p className="text-xs text-gray-500 mt-2">
          Page 1 carries the green markers the photo measurement calibrates from. Print at 100%
          scale, cut one out, and lay it flat beside the wound when photographing.
        </p>
        {!latest && (
          <p className="text-xs text-gray-400 mt-2">
            Capture an assessment to generate a dressing protocol.
          </p>
        )}
      </div>

      {/* Serial photographs — the evidence behind the numbers */}
      {photoRecords.length > 0 && (
        <PhotoStrip records={photoRecords} onOpen={setViewerIndex} />
      )}

      {/* Trend chart */}
      {report && (
        <Suspense fallback={<div className="h-72 bg-white rounded-xl border animate-pulse" />}>
          <MonitorTrendChart measurements={entries} report={report} />
        </Suspense>
      )}

      {/* Timeline */}
      <div className="bg-white rounded-xl border p-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">Assessment history</h3>
        {loading ? (
          <div className="h-20 bg-gray-50 rounded animate-pulse" />
        ) : !assessments.length ? (
          <p className="text-sm text-gray-400">No assessments yet.</p>
        ) : (
          <ul className="divide-y">
            {assessments.map(a => (
              <li key={a.id} className="py-2.5 flex items-start justify-between gap-3">
                <AssessmentPhotoThumb
                  photo={primaryPhoto(a)}
                  alt={`Wound photograph, ${fmtDateTime(a.assessedAt)}`}
                  onOpen={() => openPhotoOf(a)}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-gray-800 tabular-nums">{fmtArea(a.areaCm2)}</div>
                  <div className="text-xs text-gray-400">
                    {fmtDateTime(a.assessedAt)}
                    {a.scaleReliable === false && ' • uncalibrated'}
                  </div>
                  {/* Clinical shorthand, so the timeline reads as a record of
                      care and not just a column of areas. */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {a.exudateAmount && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                        {a.exudateAmount} exudate
                      </span>
                    )}
                    {a.painLevel != null && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                        pain {a.painLevel}/10
                      </span>
                    )}
                    {a.odor && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">odour</span>
                    )}
                    {!!a.infectionSigns?.length && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                        infection ×{a.infectionSigns.length}
                      </span>
                    )}
                    {!!a.photos?.length && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">
                        {a.photos.length} photo{a.photos.length === 1 ? '' : 's'}
                      </span>
                    )}
                    <AssistedReviewBadge review={reviewOf.get(a.id)} />
                  </div>
                  <EditedNote
                    assessment={a}
                    expanded={openHistory === a.id}
                    onToggle={() => setOpenHistory(openHistory === a.id ? null : a.id)}
                  />
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {a.lengthCm != null && a.widthCm != null && (
                    <div className="text-xs text-gray-500 tabular-nums">
                      {Number(a.lengthCm).toFixed(1)} × {Number(a.widthCm).toFixed(1)} cm
                    </div>
                  )}
                  <button
                    onClick={() => setEditing(a)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-teal-700 hover:bg-teal-50"
                    aria-label={`Edit the assessment of ${fmtDateTime(a.assessedAt)}`}
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  {primaryPhoto(a) && (
                    <button
                      onClick={() => openAssisted(a)}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                      aria-label={`Assisted review of the photo of ${fmtDateTime(a.assessedAt)}`}
                      data-testid={`wound-assisted-review-${a.id}`}
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Assisted review
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(capturing || editing) && (
        <CaptureAssessmentModal
          key={`${editing?.id ?? 'new'}:${reviewJob?.id ?? ''}`}
          wound={wound}
          existing={editing ?? undefined}
          scanJob={reviewJob}
          onClose={() => { setCapturing(false); setEditing(null); if (reviewJob) { setReviewJob(null); onScanHandled?.(); } }}
          onSaved={() => { setCapturing(false); setEditing(null); if (reviewJob) { setReviewJob(null); onScanHandled?.(); } load(); }}
        />
      )}

      {assistTarget && <AssistedReviewSheet target={assistTarget} onClose={() => setAssistTarget(null)} />}

      {viewerIndex !== null && (
        <PhotoViewer
          records={photoRecords}
          index={viewerIndex}
          onIndex={setViewerIndex}
          onClose={() => setViewerIndex(null)}
        />
      )}
    </div>
  );
};

/** One photograph plus the assessment it belongs to, for the gallery. */
interface PhotoRecord {
  photo: WoundAssessmentPhoto;
  assessment: WoundAssessment;
}

/**
 * Serial photographs for a wound, oldest first.
 *
 * The visual counterpart to the trend chart: the chart says the area fell from
 * 9 cm2 to 4, and these show the wound bed that produced those numbers, with
 * the calibration marker still in frame.
 */
const PhotoStrip: React.FC<{
  records: PhotoRecord[];
  onOpen: (index: number) => void;
}> = ({ records, onOpen }) => (
  <div className="bg-white rounded-xl border p-4">
    <div className="flex items-baseline justify-between gap-3 mb-3">
      <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
        <ImageIcon className="w-4 h-4 text-teal-600" /> Photographs
      </h3>
      <span className="text-xs text-gray-400">
        {records.length} image{records.length === 1 ? '' : 's'} · oldest first
      </span>
    </div>

    <div className="flex gap-3 overflow-x-auto pb-1">
      {records.map((r, i) => (
        <button
          key={r.photo.id}
          onClick={() => onOpen(i)}
          className="group shrink-0 w-32 text-left rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
        >
          <div className="relative w-32 h-32 rounded-lg overflow-hidden border bg-gray-50">
            <StoredWoundImage
              src={pickImageSrc(r.photo.imageData, r.photo.url)}
              alt={`Wound on ${r.assessment.assessedAt ? new Date(r.assessment.assessedAt).toLocaleDateString() : 'an unknown date'}`}
              className="w-full h-full object-cover group-hover:opacity-90 transition-opacity"
            />
            {/* Whether the frame was calibrated decides how far the measurement
                drawn from it can be trusted, so it sits on the thumbnail rather
                than a click away. */}
            <span className={`absolute bottom-1 left-1 text-[10px] px-1.5 py-0.5 rounded ${
              r.photo.scaleReliable ? 'bg-green-600/90 text-white' : 'bg-amber-500/90 text-white'
            }`}>
              {r.photo.scaleReliable ? 'calibrated' : 'uncalibrated'}
            </span>
            {/* A frame with no traced margin produced an area from nothing
                identifiable, so it is flagged separately from calibration. */}
            {r.photo.hasContourOverlay === false && (
              <span className="absolute top-1 left-1 text-[10px] px-1.5 py-0.5 rounded bg-red-600/90 text-white">
                no outline
              </span>
            )}
          </div>
          <div className="mt-1.5">
            <div className="text-xs font-medium text-gray-700 tabular-nums">{fmtArea(r.assessment.areaCm2)}</div>
            <div className="text-[11px] text-gray-400">
              {r.assessment.assessedAt ? new Date(r.assessment.assessedAt).toLocaleDateString() : '—'}
            </div>
          </div>
        </button>
      ))}
    </div>
  </div>
);

/** Full-size photograph with the measurement and calibration it produced. */
const PhotoViewer: React.FC<{
  records: PhotoRecord[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}> = ({ records, index, onIndex, onClose }) => {
  // Arrow keys step through the series, which is how the images are actually
  // reviewed — one visit against the next.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      if (e.key === 'ArrowRight' && index < records.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, records.length, onIndex, onClose]);

  const record = records[index];
  if (!record) return null;
  const { photo, assessment } = record;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex flex-col" role="dialog" aria-modal="true">
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
        <div className="min-w-0">
          <div className="text-sm font-medium">
            {assessment.assessedAt ? new Date(assessment.assessedAt).toLocaleString() : 'Undated'}
          </div>
          <div className="text-xs text-white/60">Image {index + 1} of {records.length}</div>
        </div>
        <button onClick={onClose} className="p-2 rounded-lg hover:bg-white/10" aria-label="Close">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center px-2 relative">
        <button
          onClick={() => onIndex(index - 1)} disabled={index === 0}
          className="absolute left-2 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white disabled:opacity-0"
          aria-label="Previous photograph"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
        <StoredWoundImage
          src={pickImageSrc(photo.imageData, photo.url)}
          alt="Wound photograph with calibration marker"
          className="max-h-full max-w-full object-contain rounded-lg"
          loading="eager"
        />
        <button
          onClick={() => onIndex(index + 1)} disabled={index === records.length - 1}
          className="absolute right-2 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white disabled:opacity-0"
          aria-label="Next photograph"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      </div>

      {/* Provenance. A photograph is only evidence if it says what was measured
          from it and how the scale was obtained. */}
      <div className="bg-black/60 text-white px-4 py-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <ViewerFact label="Area" value={fmtArea(assessment.areaCm2)} />
          <ViewerFact
            label="Dimensions"
            value={assessment.lengthCm != null && assessment.widthCm != null
              ? `${Number(assessment.lengthCm).toFixed(1)} x ${Number(assessment.widthCm).toFixed(1)} cm`
              : '—'}
          />
          <ViewerFact label="Calibration" value={(photo.calibrationMethod || '—').replace(/_/g, ' ')} />
          <ViewerFact
            label="Scale"
            value={photo.pixelsPerCm ? `${photo.pixelsPerCm} px/cm` : '—'}
            tone={photo.scaleReliable ? 'text-green-300' : 'text-amber-300'}
          />
        </div>

        {photo.hasContourOverlay && (
          <p className="text-[11px] text-cyan-300 mt-2 flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 bg-cyan-300 rounded" aria-hidden />
            The cyan outline is the margin this area was measured from
            {photo.contourPointCount ? ` (${photo.contourPointCount} points)` : ''}.
          </p>
        )}
        {photo.hasContourOverlay === false && (
          <p className="text-[11px] text-red-300 mt-2">
            No wound margin was detected in this frame — its dimensions cannot be relied on.
          </p>
        )}
        {!photo.scaleReliable && (
          <p className="text-[11px] text-amber-300 mt-2">
            This frame was not reliably calibrated — treat its dimensions as approximate.
          </p>
        )}
        {assessment.clinicalDescription && (
          <p className="text-xs text-white/70 mt-2">{assessment.clinicalDescription}</p>
        )}
      </div>
    </div>
  );
};

const ViewerFact: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone }) => (
  <div>
    <div className="text-white/50 uppercase tracking-wide text-[10px]">{label}</div>
    <div className={`capitalize ${tone || 'text-white'}`}>{value}</div>
  </div>
);

/**
 * "Edited <date> by <name>", for an assessment changed after it was saved,
 * with the list of changes when expanded. Nothing for one never edited.
 */
const EditedNote: React.FC<{ assessment: WoundAssessment; expanded?: boolean; onToggle?: () => void }> = ({
  assessment, expanded, onToggle,
}) => {
  const last = lastRevision(assessment);
  if (!last) return null;
  const revisions = assessment.revisions || [];
  return (
    <div className="mt-1 text-[11px] text-gray-500">
      <span>
        Edited {fmtDateTime(last.at)}{last.byName ? ` by ${last.byName}` : ''}
        {revisions.length > 1 ? ` (${revisions.length} edits)` : ''}
      </span>
      {onToggle && (
        <button onClick={onToggle} className="ml-1.5 text-teal-700 hover:underline" aria-expanded={!!expanded}>
          {expanded ? 'Hide changes' : 'Show changes'}
        </button>
      )}
      {expanded && (
        <ol className="mt-1 space-y-1.5 border-l-2 border-gray-200 pl-2">
          {[...revisions].reverse().map((r, i) => (
            <li key={`${r.at}-${i}`}>
              <div className="text-gray-600">
                {fmtDateTime(r.at)}{r.byName ? ` — ${r.byName}` : ''}
                {r.reason ? <span className="italic">: “{r.reason}”</span> : null}
              </div>
              <ul className="mt-0.5 space-y-0.5">
                {r.changes.map((c, j) => {
                  const d = describeChange(c);
                  return (
                    <li key={j}>
                      <span className="text-gray-600">{d.label}:</span> {d.from} → {d.to}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

const ClinicalFact: React.FC<{ label: string; value?: string | null }> = ({ label, value }) => (
  <div>
    <dt className="text-[11px] uppercase tracking-wide text-gray-400">{label}</dt>
    <dd className={`text-sm capitalize ${value ? 'text-gray-800' : 'text-gray-300'}`}>{value || '—'}</dd>
  </div>
);

const DocButton: React.FC<{
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ icon, onClick, disabled, children }) => (
  <button
    onClick={onClick} disabled={disabled}
    className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
  >
    {icon} {children}
  </button>
);

/**
 * Build the dressing-protocol payload from a monitored wound + its latest
 * assessment. The phase is derived from the tissue actually recorded, falling
 * back to the granulation percentage when the clinician did not tick tissue
 * types — so a photo-only assessment still yields the right protocol.
 */
function dressingData(
  patient: Patient,
  wound: MonitoredWound,
  a: WoundAssessment,
  user: { firstName?: string; lastName?: string } | null,
): DressingProtocolData {
  const tissues = a.tissueTypes?.length
    ? a.tissueTypes
    : inferTissueTypes(a);
  return {
    patientName: patientName(patient),
    hospitalNumber: patient.hospitalNumber || wound.hospitalNumber || '',
    woundLocation: [wound.anatomicalLocation, wound.bodySide].filter(Boolean).join(' ') || '—',
    woundType: wound.woundType || '—',
    woundClassification: classificationText(wound),
    woundDimensions: {
      length: Number(a.lengthCm) || 0,
      width: Number(a.widthCm) || 0,
      depth: a.depthCm ?? undefined,
      area: a.areaCm2 ?? undefined,
    },
    tissueTypes: tissues,
    exudateAmount: a.exudateAmount || 'Not recorded',
    exudateType: a.exudateType,
    phase: getDressingPhase(tissues, a.granulationPct ?? undefined),
    painLevel: a.painLevel ?? undefined,
    assessedBy: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Clinician',
    assessedAt: a.assessedAt ? new Date(a.assessedAt) : new Date(),
  };
}

/**
 * Build the wound assessment report from the monitored wound, its latest
 * assessment and the derived healing picture. Rendered through the shared
 * generator, which builds on createSafePDF — so no unencodable glyph reaches
 * the page.
 */
function woundReportOptions(
  patient: Patient,
  wound: MonitoredWound,
  a: WoundAssessment,
  analytics: HealingAnalytics,
  user: { firstName?: string; lastName?: string } | null,
): WoundAssessmentPDFOptions {
  const tissues = a.tissueTypes?.length ? a.tissueTypes : inferTissueTypes(a);
  return {
    woundId: wound.id,
    assessmentDate: a.assessedAt ? new Date(a.assessedAt) : new Date(),
    patient: {
      name: patientName(patient),
      hospitalNumber: patient.hospitalNumber || wound.hospitalNumber || 'N/A',
      age: ageFrom(patient.dateOfBirth),
      gender: patient.gender,
    },
    hospitalName: 'AstroHEALTH',
    assessedBy: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Clinical Staff',
    woundType: wound.woundType || 'Not recorded',
    classification: classificationText(wound) || 'Not recorded',
    location: [wound.anatomicalLocation, wound.bodySide].filter(Boolean).join(' ') || 'Not recorded',
    etiology: wound.etiology || 'Not recorded',
    dimensions: {
      length: Number(a.lengthCm) || 0,
      width: Number(a.widthCm) || 0,
      depth: a.depthCm ?? undefined,
      area: a.areaCm2 ?? undefined,
    },
    phase: getDressingPhase(tissues, a.granulationPct ?? undefined),
    tissueTypes: tissues,
    exudateAmount: a.exudateAmount || 'Not recorded',
    exudateType: a.exudateType,
    odor: Boolean(a.odor),
    periWoundCondition: a.periWoundCondition,
    painLevel: Number(a.painLevel) || 0,
    dressingType: a.dressingType,
    dressingFrequency: a.dressingFrequency,
    // The report states the trend the timeline actually shows, rather than a
    // clinician's impression typed at a single visit.
    healingProgress: HEALING_TO_REPORT[analytics.status],
    notes: a.clinicalDescription,
  };
}

/** Map the Monitor's healing status onto the report's narrower vocabulary. */
const HEALING_TO_REPORT: Record<HealingStatus, 'improving' | 'static' | 'deteriorating' | undefined> = {
  improving: 'improving',
  healed: 'improving',
  stagnant: 'static',
  worsening: 'deteriorating',
  insufficient_data: undefined,
};

/** Whole years between a date of birth and today, or undefined if unknown. */
function ageFrom(dob?: Date | string): number | undefined {
  if (!dob) return undefined;
  const d = dob instanceof Date ? dob : new Date(dob);
  if (Number.isNaN(d.getTime())) return undefined;
  const years = (Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  return years >= 0 ? Math.floor(years) : undefined;
}

/** Derive tissue types from the measured percentages when none were ticked. */
function inferTissueTypes(a: WoundAssessment): TissueType[] {
  const present: TissueType[] = [];
  if (Number(a.necroticPct) > 0) present.push('necrotic');
  if (Number(a.escharPct) > 0) present.push('eschar');
  if (Number(a.sloughPct) > 0) present.push('slough');
  if (Number(a.granulationPct) > 0) present.push('granulation');
  if (Number(a.epithelialPct) > 0) present.push('epithelial');
  return present;
}

const Metric: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone }) => (
  <div>
    <div className="text-xs text-gray-500">{label}</div>
    <div className={`text-base font-semibold tabular-nums ${tone || 'text-gray-900'}`}>{value}</div>
  </div>
);

const TissueBar: React.FC<{ latest: WoundAssessment }> = ({ latest }) => {
  const seg = WOUND_TISSUE_FIELDS
    .map(t => ({ pct: Number(latest[t.field]) || 0, color: t.bar, label: t.label }))
    .filter(s => s.pct > 0);
  const total = seg.reduce((s, x) => s + x.pct, 0) || 1;
  return (
    <div>
      <div className="text-xs text-gray-500 mb-1">Wound bed composition</div>
      <div className="flex h-3 rounded-full overflow-hidden bg-gray-100">
        {seg.map((s, i) => <div key={i} className={s.color} style={{ width: `${(s.pct / total) * 100}%` }} title={`${s.label} ${s.pct}%`} />)}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
        {seg.map((s, i) => (
          <span key={i} className="inline-flex items-center gap-1 text-[11px] text-gray-500">
            <span className={`w-2 h-2 rounded-full ${s.color}`} /> {s.label} {Math.round(s.pct)}%
          </span>
        ))}
      </div>
    </div>
  );
};

// ── Patient picker ──────────────────────────────────────────────────────────

const PatientPickerModal: React.FC<{ onClose: () => void; onPick: (p: Patient) => void }> = ({ onClose, onPick }) => {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [registering, setRegistering] = useState(false);
  const all = useLiveQuery(() => db.patients.toArray(), []);
  const loading = all === undefined;

  const filtered = useMemo(() => {
    const list = (all || []).filter(p => p.isActive !== false);
    const term = q.trim().toLowerCase();
    if (!term) return list.slice(0, 30);
    return list.filter(p =>
      [p.firstName, p.lastName, p.hospitalNumber].filter(Boolean).join(' ').toLowerCase().includes(term)
    ).slice(0, 30);
  }, [q, all]);

  if (registering) {
    return (
      <QuickRegisterPatient
        initialName={q}
        hospitalId={user?.hospitalId}
        onCancel={() => setRegistering(false)}
        onCreated={onPick}
      />
    );
  }

  return (
    <Modal title="Select patient" onClose={onClose} picker>
      <div className="relative mb-3">
        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          autoFocus value={q} onChange={e => setQ(e.target.value)}
          placeholder="Search name or hospital number…"
          className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
        />
      </div>

      {/* Registering from here keeps the clinician in the flow. A wound is
          often the reason a patient is first entered at all, and being sent
          away to the full registration form loses the wound they came to
          record. The rest of the profile can be completed later. */}
      <button
        onClick={() => setRegistering(true)}
        className="w-full mb-3 flex items-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-teal-300 text-teal-700 hover:bg-teal-50 text-sm font-medium"
      >
        <Plus className="w-4 h-4" />
        {q.trim() ? `Register "${q.trim()}" as a new patient` : 'Register a new patient'}
      </button>

      {loading ? (
        <div className="h-40 bg-gray-50 rounded animate-pulse" />
      ) : (
        <ul className="max-h-72 overflow-y-auto divide-y">
          {filtered.map(p => (
            <li key={p.id}>
              <button onClick={() => onPick(p)} className="w-full text-left px-2 py-2.5 hover:bg-gray-50 rounded flex items-center justify-between">
                <span className="text-sm text-gray-800">{patientName(p)}</span>
                <span className="text-xs text-gray-400">{p.hospitalNumber}</span>
              </button>
            </li>
          ))}
          {!filtered.length && (
            <li className="py-6 text-center text-sm text-gray-400">
              No patients match “{q.trim()}”.
            </li>
          )}
        </ul>
      )}
    </Modal>
  );
};

/**
 * Minimal patient registration: name, folder number, sex (optional).
 *
 * Saved exactly as the New Patient page saves (registerNewPatient); everything
 * else on the Patient record is completed later from the patient's profile.
 */
const QuickRegisterPatient: React.FC<{
  initialName: string;
  hospitalId?: string;
  onCancel: () => void;
  onCreated: (p: Patient) => void;
}> = ({ initialName, hospitalId: contextHospitalId, onCancel, onCreated }) => {
  const { user, hospitalId } = useRegistrationHospital(contextHospitalId);
  // A typed search term is usually "SURNAME Firstname" or just a name; seed the
  // first field with it so nothing is retyped.
  const seeded = initialName.trim();
  const [firstName, setFirstName] = useState(seeded.split(/\s+/)[0] || '');
  const [lastName, setLastName] = useState(seeded.split(/\s+/).slice(1).join(' '));
  const [hospitalNumber, setHospitalNumber] = useState('');
  const [numberCheck, setNumberCheck] = useState<NumberCheck>({ state: 'empty' });
  const [gender, setGender] = useState<'male' | 'female' | ''>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (saving) return;
    if (!firstName.trim() || !lastName.trim()) { setError('Enter the patient’s first name and surname.'); return; }

    setSaving(true);
    setError('');
    try {
      if (numberCheck.state === 'duplicate') {
        setError(`Folder number ${numberCheck.matches[0].hospitalNumber} already belongs to ${numberCheck.matches[0].name || 'another patient'}.`);
        setSaving(false);
        return;
      }

      // A folder number is how staff find the patient, so a duplicate would
      // create two records that look identical on every list in the app.
      // registerPatient (inside registerNewPatient) refuses one.
      const { patient, message } = await registerNewPatient({
        firstName,
        lastName,
        gender,
        folderNumber: hospitalNumber,
        hospitalId,
      }, user);
      toast.success(message);
      onCreated(patient);
    } catch (e: any) {
      console.error('[WoundMonitor] Quick registration failed:', e);
      setError(e?.message || 'Could not register the patient.');
      setSaving(false);
    }
  };

  return (
    <Modal title="Register a new patient" onClose={onCancel}>
      <p className="text-xs text-gray-500 mb-3">
        Just enough to record a wound now. The rest of the profile can be completed later
        from the patient’s record.
      </p>

      <div className="grid grid-cols-2 gap-3 mb-3">
        <Field label="First name">
          <input
            autoFocus value={firstName} onChange={e => setFirstName(e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Given name"
          />
        </Field>
        <Field label="Surname">
          <input
            value={lastName} onChange={e => setLastName(e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Family name"
          />
        </Field>
      </div>

      <HospitalNumberField
        value={hospitalNumber}
        onChange={setHospitalNumber}
        hospitalId={hospitalId || ''}
        onCheck={setNumberCheck}
        onUseExisting={async (m) => {
          const existing = await db.patients.get(m.id);
          if (existing) onCreated(existing);
          else setError('That patient is registered on another device and has not synced here yet.');
        }}
        label="Folder number"
        hint="Leave blank to generate one"
        labelClassName="text-xs font-medium text-gray-600 mb-1 block"
        inputClassName="w-full border rounded-lg px-3 py-2 text-sm"
      />

      <div className="mt-3">
        <span className="text-xs font-medium text-gray-600 mb-1.5 block">Sex (optional)</span>
        <div className="flex gap-2">
          {(['female', 'male'] as const).map(g => (
            <button
              key={g} type="button" aria-pressed={gender === g} onClick={() => setGender(gender === g ? '' : g)}
              className={`flex-1 py-2 rounded-lg text-sm font-medium border capitalize transition-colors ${
                gender === g
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-white text-gray-600 border-gray-300 hover:border-gray-400'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-red-600 mt-3">{error}</p>}

      <div className="flex gap-2 pt-4">
        <button onClick={onCancel} className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium">
          Back
        </button>
        <button
          onClick={save} disabled={saving}
          className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Register &amp; continue
        </button>
      </div>
    </Modal>
  );
};

// ── New wound ───────────────────────────────────────────────────────────────

const NewWoundModal: React.FC<{ patient: Patient; onClose: () => void; onCreated: (w: MonitoredWound) => void }> = ({ patient, onClose, onCreated }) => {
  const { user } = useAuth();
  const [form, setForm] = useState<NewWoundDetails>(() => blankNewWound());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<NewWoundDetails>) => setForm(f => ({ ...f, ...patch }));

  const submit = async () => {
    if (saving) return;
    // What must be filled in, and the record written, are shared with the
    // batch flow (services/woundRegistration).
    const problem = newWoundProblem(form);
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError('');
    try {
      const wound = await createWound(newWoundRecord(patient, form, { createdBy: user?.id }));
      onCreated(wound);
    } catch (e: any) {
      setError(e?.message || 'Could not create the wound.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Register wound" onClose={onClose}>
      <div className="space-y-3">
        <NewWoundFields form={form} onChange={set} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium">Cancel</button>
          <button onClick={submit} disabled={saving} className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Register
          </button>
        </div>
      </div>
    </Modal>
  );
};

// ── Capture assessment (reuses aiWoundMeasurement) ──────────────────────────

/**
 * New assessment, or — given `existing` — edit a recorded one: the same form,
 * prefilled with everything saved, the saved photo kept, and "Trace the margin"
 * reopened on the saved frame so the outline can be adjusted.
 */
const CaptureAssessmentModal: React.FC<{
  wound: MonitoredWound;
  existing?: WoundAssessment;
  /**
   * A wound photo read (or still to be read) by Claude, opened from the toast,
   * the scan tray or the patient's Scanned documents. With `existing` it is the
   * assessment saved before the reading came back; without, the photo is
   * measured here as if just taken.
   */
  scanJob?: ScanJob | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ wound, existing, scanJob, onClose, onSaved }) => {
  const { user } = useAuth();
  const editing = !!existing;
  // Consent for clinical photography: asked once per patient, before the
  // first photo (Trace, Auto measure, Guided capture). Manual entry stores no
  // photo and does not ask.
  const consent = useWoundPhotoConsent(wound.patientId);
  // The photo saved with the assessment being edited (the first one; any
  // others, e.g. from an imported record, are kept as they are).
  const savedPhoto = existing?.photos?.[0] ?? null;
  const [mode, setMode] = useState<'trace' | 'photo' | 'guided' | 'manual'>(editing ? 'manual' : scanJob ? 'photo' : 'trace');
  // Edit mode: when the visit happened, and why it is being changed.
  const initialAssessedLocal = useMemo(
    () => (existing ? toLocalInput(existing.assessedAt || existing.createdAt) : ''),
    [existing],
  );
  const [assessedLocal, setAssessedLocal] = useState(initialAssessedLocal);
  const [reason, setReason] = useState(existing && scanJob ? 'Claude\'s reading of the wound photo, checked' : '');

  // Tracing: the captured frame and the scale read from its marker.
  const [traceSource, setTraceSource] = useState<TraceSource | null>(null);
  // The tracing as last reported by the tracer, with a way to export it drawn
  // on the frame — so leaving "Trace the margin" without Done keeps it.
  const liveTraceRef = useRef<(LiveTracing & { snapshot: () => string | null }) | null>(null);
  // The tracing the current photo already shows (set by Done, or applied on leaving).
  const appliedTraceKeyRef = useRef<string | null>(null);
  // A guided-capture photo still being downscaled; Save waits for it.
  const pendingPhotoRef = useRef<Promise<WoundAssessmentPhoto | null> | null>(null);
  // The saved frame is reopened for tracing once by itself; after that, on request.
  const savedTraceOpenedRef = useRef(false);
  // The unannotated frame as JPEG, encoded once per captured frame.
  const frameJpegCache = useRef(new WeakMap<HTMLCanvasElement, string>());
  // A frame was captured for tracing after the current photo was set: the
  // photo no longer stands for it, so Save keeps the new frame instead.
  const newFrameRef = useRef(false);
  const tracingPixelsPerCm = traceSource?.pxPerCm ?? null;
  // The figures as they were before tracing began, restored if it is cancelled:
  // the fields fill live while tracing, and a cancelled tracing leaves no trace.
  const preTraceRef = useRef<Partial<WoundAssessment> | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Editable measurement fields (auto-filled by AI, clinician confirms).
  const [m, setM] = useState<Partial<WoundAssessment>>(() => (existing ? { ...existing } : {}));
  const mRef = useRef(m);
  mRef.current = m;
  const [scaleReliable, setScaleReliable] = useState(existing?.scaleReliable ?? false);
  const [calibType, setCalibType] = useState(existing ? (existing.calibrationType ?? '') : 'reference-card');
  // Optional Vision enrichment layer — supplements the on-device measurement.
  const [visionState, setVisionState] = useState<'idle' | 'running' | 'done' | 'unavailable'>('idle');
  const [vision, setVision] = useState<AiWoundAssessment | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  // The captured frame, kept as the reference behind the measurement.
  const [photo, setPhoto] = useState<WoundAssessmentPhoto | null>(savedPhoto);
  // Set once the clinician edits a field, so the async enrichment never
  // overwrites something a human has already typed. A recorded assessment
  // being edited counts as typed from the start.
  const editedRef = useRef(editing);

  // ── The photo's scan job (offline-first scanning) ─────────────────────────
  // Claude's reading comes from the job. Saving the form confirms the reading
  // it shows; a reading not back yet is linked to the saved assessment, and
  // offered for it (toast, tray) when it is.
  const [jobId, setJobId] = useState<string | null>(scanJob?.id ?? null);
  // Claude's reading is in this form (shown; filled where the rule allows).
  const [readingShown, setReadingShown] = useState(false);
  const [deferred, setDeferred] = useState<{ reason: string | null; failed: boolean } | null>(null);
  const [filledByReading, setFilledByReading] = useState<string[]>([]);
  // A reading that came back after the assessment was saved: what it offered
  // for fields it did not fill (the saved values are kept).
  const [readingSuggestions, setReadingSuggestions] = useState<ReadingSuggestion[]>([]);
  // The on-device result the reading is merged with (mergeAiAssessment).
  const measuredRef = useRef<Pick<WoundMeasurementResult, 'area' | 'scaleReliable' | 'tissue' | 'warnings'> | null>(null);
  // Reviewing a saved assessment: the reading arrived after it was saved, so it
  // only fills what is still empty and never replaces a saved value.
  const reviewingSaved = !!(scanJob && existing);
  const mounted = useRef(true);
  const unwatch = useRef<() => void>(() => {});
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; unwatch.current(); };
  }, []);

  /** Claude's reading into the form: shown, merged with the on-device result, filled where allowed. */
  const applyReading = (raw: unknown) => {
    let ai: AiWoundAssessment;
    try {
      ai = normaliseWoundReading(raw);
    } catch {
      setVisionState('unavailable');
      return;
    }
    const cur = mRef.current;
    const base = measuredRef.current ?? { area: Number(cur.areaCm2) || 0, scaleReliable, tissue: tissueOf(cur), warnings: [] };
    // Geometry stays with the calibrated on-device result; mergeAiAssessment
    // takes only the qualitative read and flags any size disagreement.
    const merged = aiWoundMeasurement.mergeAiAssessment({ ...base, warnings: [...(base.warnings || [])] } as WoundMeasurementResult, ai);
    setVision(ai);
    setWarnings(merged.warnings || []);
    setVisionState('done');
    setDeferred(null);
    setReadingShown(true);

    // The Vision pass already reads exudate, peri-wound skin and infection
    // signs; they pre-fill the clinical fields, which stay fully editable. A
    // saved assessment is only filled where it is empty; for the other fields
    // the form shows what the reading suggested, to apply by hand.
    const out = formAfterReading({ reviewingSaved, edited: editedRef.current, form: mRef.current, ai, tissue: merged.tissue });
    if (!out) return;
    setM(out.next);
    setFilledByReading(out.filled);
    setReadingSuggestions(out.suggestions);
  };

  /**
   * Take the job's reading if it is back; otherwise read it now. A read that
   * cannot finish (offline, slow network) leaves the photo saved on the device
   * and the job queued: it is read in the background and announced.
   */
  const readJob = async (id: string) => {
    const stored = await db.scanJobs.get(id);
    if (!stored || !mounted.current) return;
    const job = normaliseJob(stored);
    if (job.status === 'ready') { applyReading(job.fields); return; }
    if (isFinal(job.status)) return;
    if (job.status === 'failed') { setDeferred({ reason: job.lastError ?? null, failed: true }); return; }
    setVisionState('running');
    const stop = watchScanJob(id);
    let stopped = false;
    unwatch.current = () => { if (!stopped) { stopped = true; stop(); } };
    let after: ScanJob | undefined;
    try {
      after = await runScanJob(id);
    } finally {
      unwatch.current();
    }
    if (!mounted.current) return; // closed while reading: the toast announces it
    if (after?.status === 'ready') { applyReading(after.fields); return; }
    setVisionState('idle');
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    setDeferred({
      reason: after?.lastError ?? (offline ? 'You are offline: it will be read when the network returns.' : null),
      failed: after?.status === 'failed',
    });
  };

  const analyzePhoto = async (file: File, fromJob?: { job: ScanJob; page: CapturedPhoto }) => {
    setAnalyzing(true);
    setError('');
    setVision(null);
    setVisionState('idle');
    setWarnings([]);
    setDeferred(null);
    setReadingShown(false);
    setFilledByReading([]);
    setReadingSuggestions([]);
    measuredRef.current = null;
    // Editing a recorded assessment: the Vision pass must not overwrite it.
    editedRef.current = editing;

    // First, before anything is sent: the photo is saved on this device (a
    // patient photo, <= 1600 px, synced through patient_photos) with a scan
    // job for Claude to read now or when the network returns.
    let job: ScanJob | null = fromJob?.job ?? null;
    let page: CapturedPhoto | null = fromJob?.page ?? null;
    if (!job) {
      try {
        if (!user) throw new Error('sign in first');
        page = await capturePhoto(file);
        const patient = await db.patients.get(wound.patientId);
        const where = wound.label || wound.anatomicalLocation || wound.woundType || 'wound';
        job = await enqueueScan({
          target: WOUND_SCAN_TARGET,
          label: `Wound photo: ${where}`,
          documentType: WOUND_SCAN_TARGET,
          patient: patient ?? null,
          returnPath: woundScanReturnPath({ woundId: wound.id, assessmentId: existing?.id }),
          pages: [page],
          user,
          photoKind: 'wound',
          // Confirmed before the camera opened (consent.ensure); the gallery's
          // consent rule applies to it like any other wound photo.
          consentForPhotography: consent.grantedNow(),
          caption: `Wound monitor photo: ${where}`,
        });
      } catch (e: any) {
        job = null;
        toast.error(`The photo could not be kept for Claude to read (${e?.message || 'unknown error'}). The on-device measurement still runs.`);
      }
    }
    if (!mounted.current) return;
    setJobId(job?.id ?? null);

    let result: Awaited<ReturnType<typeof aiWoundMeasurement.measureWound>>;
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      await aiWoundMeasurement.initialize();
      // measureWound auto-detects the calibration marker internally (green
      // marker → grid → ruler → fallback) and reports scaleReliable, so no
      // manual calibration step is needed here.
      result = await aiWoundMeasurement.measureWound(imageData);
      setScaleReliable(Boolean(result.scaleReliable));
      setCalibType(result.calibrationMethod || 'reference-card');
      setWarnings(result.warnings || []);

      // Keep the frame as the evidence behind the number: the marker that set
      // the scale, and the margin the area was computed from, drawn on top.
      // Downscaled, because the raw frame is several megabytes of base64 and
      // this rides a synced JSONB column.
      const shot = renderReferencePhoto(
        canvas,
        result.contourPoints,
        result.measurements?.calibrationFactor ?? null,
        REFERENCE_PHOTO_MAX_PX,
      );
      const ratio = shot.width / canvas.width;

      // The same frame, ready to trace on: the detected outline is offered as
      // a starting point, and the scale carried over only when a marker was
      // reliably found — tracing on a guessed scale would give a guessed area.
      const traceFrame = prepareTraceFrame(canvas, TRACE_FRAME_MAX_PX);
      const tRatio = traceFrame.width / canvas.width;
      const autoScale = result.scaleReliable && result.measurements?.calibrationFactor
        ? result.measurements.calibrationFactor * tRatio
        : null;
      liveTraceRef.current = null;
      appliedTraceKeyRef.current = null;
      newFrameRef.current = false; // the photo set below is this frame's
      setTraceSource({
        ...traceFrame,
        pxPerCm: autoScale ? round(autoScale) : null,
        scaleLabel: autoScale ? (result.calibrationMethod || 'detected marker') : undefined,
        detected: autoScale
          ? { pixelsPerCm: round(autoScale), method: result.calibrationMethod || 'green_marker', label: 'detected green marker' }
          : null,
        suggestedOutline: result.contourPoints?.length > 2
          ? result.contourPoints.map(p => ({ x: p.x * tRatio, y: p.y * tRatio }))
          : null,
      });

      setPhoto({
        id: crypto.randomUUID(),
        imageData: shot.dataUrl,
        takenAt: new Date().toISOString(),
        widthPx: shot.width,
        heightPx: shot.height,
        pixelsPerCm: result.measurements?.calibrationFactor
          ? round(result.measurements.calibrationFactor * ratio)
          : null,
        calibrationMethod: result.calibrationMethod,
        scaleReliable: Boolean(result.scaleReliable),
        hasContourOverlay: shot.contourDrawn,
        contourPointCount: shot.points,
      });
      const measured: Partial<WoundAssessment> = {
        lengthCm: round(result.length),
        widthCm: round(result.width),
        areaCm2: round(result.area),
        perimeterCm: round(result.perimeter),
        granulationPct: result.tissue ? round(result.tissue.granulation) : undefined,
        sloughPct: result.tissue ? round(result.tissue.slough) : undefined,
        necroticPct: result.tissue ? round(result.tissue.necrotic) : undefined,
        epithelialPct: result.tissue ? round(result.tissue.epithelial) : undefined,
        aiConfidence: result.confidence,
        contourCm: result.contourCm,
      };
      // Editing keeps the recorded clinical layer; only the measurement is new.
      setM(prev => (editing ? { ...prev, ...measured } : measured));
    } catch (e: any) {
      setError(e?.message || 'Could not analyse the image. Try manual entry.');
      // The photo is still kept with the assessment, as a plain frame: no
      // outline and no scale, so it is not relied on for the size.
      if (page) {
        setPhoto({
          id: crypto.randomUUID(), imageData: page.dataUrl, takenAt: new Date().toISOString(),
          widthPx: page.width || undefined, heightPx: page.height || undefined,
          pixelsPerCm: null, scaleReliable: false, hasContourOverlay: false,
        });
      }
      setMode('manual');
      setAnalyzing(false);
      // Claude's reading is still wanted (it is saved and queued either way).
      if (job) await readJob(job.id);
      return;
    }
    // The measurement is complete and editable from here — the enrichment pass
    // below must never block the clinician.
    measuredRef.current = { area: result.area, scaleReliable: result.scaleReliable, tissue: result.tissue, warnings: result.warnings || [] };
    setAnalyzing(false);
    if (!job) { setVisionState('unavailable'); return; }

    // The calibration the measurement relied on goes into Claude's prompt, as
    // it always did; it travels with the job, for a read made later.
    if (result.scaleReliable && result.calibrationMethod) {
      try {
        await setScanJobReturnPath(job.id, withWoundScanContext(job.returnPath, { calibration: result.calibrationMethod }));
      } catch { /* read without it */ }
    }
    await readJob(job.id);
  };

  // Opened on a scanned photo: a saved assessment takes the reading when it is
  // ready; otherwise the photo is measured on the device, as if just taken.
  useEffect(() => {
    if (!scanJob) return;
    if (existing) { void readJob(scanJob.id); return; }
    void (async () => {
      const ref = scanJob.pageRefs[0];
      const local = (await loadJobPages(scanJob))[0];
      const cloud = !local && ref?.store === 'patientPhotos' ? await fetchCloudPage(ref.id) : null;
      const dataUrl = local?.dataUrl ?? cloud?.dataUrl;
      if (!mounted.current) return;
      if (!ref || !dataUrl) { setError('The photo is not on this device yet. Try again after the next sync.'); return; }
      const page: CapturedPhoto = {
        id: ref.id, dataUrl, thumbDataUrl: local?.thumbDataUrl ?? cloud?.thumbDataUrl ?? dataUrl,
        width: local?.width ?? 0, height: local?.height ?? 0, bytes: local?.bytes ?? 0,
      };
      void analyzePhoto(dataUrlToFile(dataUrl), { job: scanJob, page });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * After the assessment is saved: the reading shown in the form is confirmed
   * (the job is applied); a reading not back yet is linked to this assessment,
   * so it is offered for it when it is. Never fails the save.
   */
  const settleScan = async (assessmentId: string) => {
    if (!jobId || !user) return;
    try {
      if (readingShown) { await markScanJobApplied(jobId, user); return; }
      const j = await db.scanJobs.get(jobId);
      if (!j || isFinal(normaliseJob(j).status)) return;
      await setScanJobReturnPath(jobId, withWoundScanContext(j.returnPath, { assessmentId }));
      toast('The photo is saved on this device. When Claude has read it, you will be asked to confirm the reading for this assessment.');
    } catch (e) {
      console.warn('[WoundMonitor] The photo scan was not updated:', e);
    }
  };

  const save = async () => {
    if (saving) return;
    const area = Number(m.areaCm2);
    // Zero is what an uncalibrated photo now yields, and a wound recorded as
    // 0 cm² would read as healed on the trend. Require a real number.
    if (!Number.isFinite(area) || area <= 0) {
      setError('A wound area is required. Photograph with the green marker, use Guided capture, or enter the size manually.');
      return;
    }
    if (editing && !assessedLocal) {
      setError('Enter the date and time of the assessment.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      // The photograph is taken from what is on screen NOW. A tracing not yet
      // confirmed with Done is applied here, before the tracer closes with the
      // modal; a guided frame still being prepared is waited for.
      const guidedPhoto = pendingPhotoRef.current ? await pendingPhotoRef.current : null;
      const framed = keepTracedFrame(guidedPhoto ?? photo);
      // A photo taken now carries the patient's consent, so it is remembered
      // on every device (wound_assessments.photos JSONB). The photo already
      // saved with the assessment is left as it was.
      const photoToSave = framed && framed.id !== savedPhoto?.id && consent.grantedNow()
        ? { ...framed, consentForPhotography: true }
        : framed;

      // The measured and bedside values, as the batch flow saves them too.
      const fields = assessmentFieldValues(m, { areaCm2: area, calibrationType: calibType, scaleReliable });

      let savedId: string;
      if (existing) {
        // The first photo is the one shown and edited; any others stay.
        const otherPhotos = (existing.photos ?? []).slice(1);
        const photos = photoToSave ? [photoToSave, ...otherPhotos] : otherPhotos;
        const patch: AssessmentPatch = {
          ...fields,
          aiConfidence: m.aiConfidence == null ? undefined : Number(m.aiConfidence),
          photos: photos.length ? photos : undefined,
          // Unchanged to the minute keeps the stored time exactly.
          assessedAt: assessedLocal === initialAssessedLocal
            ? existing.assessedAt
            : new Date(assessedLocal).toISOString(),
        };
        const { changes } = await updateAssessment(existing.id, patch, {
          by: user?.id,
          byName: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || undefined,
          reason,
        });
        if (changes.length) toast.success(`Assessment updated (${changes.length} change${changes.length === 1 ? '' : 's'}).`);
        else toast('Nothing was changed.');
        savedId = existing.id;
      } else {
        const saved = await addAssessment({
          ...fields,
          woundId: wound.id,
          patientId: wound.patientId,
          assessedBy: user?.id,
          aiConfidence: Number(m.aiConfidence) || 0,
          photos: photoToSave ? [photoToSave] : undefined,
          assessedAt: new Date().toISOString(),
        });
        savedId = saved.id;
      }
      await settleScan(savedId);
      onSaved();
    } catch (e: any) {
      setError(e?.message || 'Could not save the assessment.');
    } finally {
      setSaving(false);
    }
  };

  /**
   * Fold a guided-capture result into the form. The clinician calibrated and
   * outlined this one by hand, so it is treated as edited — the async Vision
   * pass must not overwrite it — and the calibration is taken as reliable.
   */
  const applyGuidedMeasurement = useCallback((result: CalibratedMeasurement) => {
    editedRef.current = true;
    newFrameRef.current = false;
    const t = result.tissueComposition;
    setScaleReliable(true);
    setCalibType(result.calibration?.method || 'manual_points');
    setM(prev => ({
      ...prev,
      lengthCm: round(result.lengthCm),
      widthCm: round(result.widthCm),
      areaCm2: round(result.areaCm2),
      perimeterCm: round(result.perimeterCm),
      depthCm: result.depthCm != null ? round(result.depthCm) : prev.depthCm,
      granulationPct: t ? round(t.granulationPercent) : prev.granulationPct,
      sloughPct: t ? round(t.sloughPercent) : prev.sloughPct,
      necroticPct: t ? round(t.necroticPercent) : prev.necroticPct,
      epithelialPct: t ? round(t.epithelialPercent) : prev.epithelialPct,
    }));

    // Keep the guided frame too, on the same terms as the AI path: the
    // annotated copy already carries the traced margin, so the evidence behind
    // a hand-calibrated measurement is preserved exactly like an automatic one.
    const source = result.annotatedImageDataUrl || result.imageDataUrl;
    if (source) {
      // Kept as a promise too: Save waits for it, so pressing Save at once
      // cannot store the assessment without its frame.
      const job: Promise<WoundAssessmentPhoto | null> = downscaleDataUrl(source, REFERENCE_PHOTO_MAX_PX)
        .then(shot => {
          if (!shot) return null;
          const ratio = shot.width / Math.max(1, shot.originalWidth);
          const kept: WoundAssessmentPhoto = {
            id: crypto.randomUUID(),
            imageData: shot.dataUrl,
            takenAt: new Date().toISOString(),
            widthPx: shot.width,
            heightPx: shot.height,
            pixelsPerCm: result.calibration?.pixelsPerCm
              ? round(result.calibration.pixelsPerCm * ratio)
              : null,
            calibrationMethod: result.calibration?.method || 'manual_points',
            scaleReliable: true,
            // The outline is baked into annotatedImageDataUrl by the guided
            // component itself; the unannotated fallback carries none.
            hasContourOverlay: Boolean(result.annotatedImageDataUrl),
          };
          setPhoto(kept);
          return kept;
        })
        .catch(e => { console.warn('[WoundMonitor] Could not keep guided frame:', e); return null; });
      pendingPhotoRef.current = job;
      void job.then(() => { if (pendingPhotoRef.current === job) pendingPhotoRef.current = null; });
    }

    // Drop back to the form so the clinician confirms and adds the clinical layer.
    setMode('manual');
  }, []);

  /**
   * Capture a frame for tracing and read its calibration marker.
   *
   * Only calibration is automatic here. The boundary is the clinician's, so the
   * frame is not segmented — which is the point: a colour threshold's guess at
   * where the wound ends is exactly what tracing replaces.
   */
  const prepareTraceImage = useCallback(async (file: File) => {
    setAnalyzing(true);
    setError('');
    setWarnings([]);
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not read the photograph.');
      ctx.drawImage(bitmap, 0, 0);

      let pxPerCm: number | null = null;
      let method = 'none';
      try {
        const calibration = await detectCalibrationMarker(canvas);
        if (calibration?.pixelsPerCm) {
          pxPerCm = calibration.pixelsPerCm;
          method = calibration.method;
        }
      } catch (e) {
        console.warn('[WoundMonitor] Calibration failed on traced frame:', e);
      }

      // The scale is set by tapping the two ends of the marker; a detected
      // green marker is only offered as a shortcut. Until one or the other is
      // chosen there is no scale.
      setScaleReliable(false);
      setCalibType('none');

      // Downscaled for tracing: a 4000px frame is slow to redraw on every
      // pointer move, and 1600px is more than enough to follow a wound edge.
      // The decoded frame itself is kept: the tracing and scale screens draw
      // from it rather than re-loading the photo.
      const frame = prepareTraceFrame(canvas, TRACE_FRAME_MAX_PX);
      const ratio = frame.width / canvas.width;

      // A new frame: nothing traced on it has been kept yet, and it replaces
      // the photo held so far (kept even if it is never traced).
      liveTraceRef.current = null;
      appliedTraceKeyRef.current = null;
      newFrameRef.current = true;
      setTraceSource({
        ...frame,
        pxPerCm: null,
        detected: pxPerCm
          ? { pixelsPerCm: round(pxPerCm * ratio), method, label: 'detected green marker' }
          : null,
      });
    } catch (e: any) {
      setError(e?.message || 'Could not read the photograph.');
    } finally {
      setAnalyzing(false);
    }
  }, []);

  /**
   * Fold a traced measurement into the assessment.
   *
   * Area, perimeter and the derived dimensions all come from the outline the
   * clinician drew, measured against the marker — so these are the one set of
   * numbers in the module that rest on geometry rather than estimation.
   */
  const fillFromTraces = useCallback(
    (traces: Trace[], remainder: TissueRemainder | undefined, tissuesReviewed = false) => {
      // The geometry is measurementFromTraces (services/assessmentForm), shared
      // with the batch flow so both measure a tracing identically.
      const measured = measurementFromTraces(traces, remainder, tracingPixelsPerCm, tissuesReviewed);
      if (!measured) return null;
      editedRef.current = true;
      setM(measured.apply);
      return measured.total;
    },
    [tracingPixelsPerCm],
  );

  /** Live figures while tracing: the fields fill as each part is traced. */
  const onTraceProgress = useCallback(
    ({ traces, remainder, snapshot }: { traces: Trace[]; remainder: TissueRemainder; snapshot: () => string | null }) => {
      // Remembered whatever was traced, so leaving tracing without Done keeps it.
      liveTraceRef.current = { traces, remainder, pxPerCm: tracingPixelsPerCm, snapshot };
      if (!traces.some(t => t.role === 'total')) return;
      if (!preTraceRef.current) {
        setM(prev => { preTraceRef.current = prev; return prev; });
      }
      fillFromTraces(traces, remainder);
    },
    [fillFromTraces, tracingPixelsPerCm],
  );

  const cancelTracing = useCallback(() => {
    if (preTraceRef.current) {
      const before = preTraceRef.current;
      setM(before);
      preTraceRef.current = null;
    }
    liveTraceRef.current = null;
    appliedTraceKeyRef.current = null;
    newFrameRef.current = false;
    setTraceSource(null);
  }, []);

  /** The current frame as an unannotated JPEG, the pixel space its traces are in. */
  const frameJpeg = (ts: TraceSource): string => {
    if (ts.sourceImageData) return ts.sourceImageData;
    const cached = frameJpegCache.current.get(ts.canvas);
    if (cached) return cached;
    const url = ts.canvas.toDataURL('image/jpeg', SOURCE_FRAME_QUALITY);
    frameJpegCache.current.set(ts.canvas, url);
    return url;
  };

  /**
   * The stored photo for a tracing on the current frame: the frame with the
   * outline and patches drawn on (`annotated`), the same frame without them,
   * the traces, the scale and the scale line — everything needed to show the
   * evidence now and to re-trace it later.
   */
  const tracedPhotoFor = (
    traces: Trace[], remainder: TissueRemainder | undefined, annotated: string | null,
  ): WoundAssessmentPhoto | null => {
    if (!traceSource) return null;
    return buildTracedPhoto({
      id: crypto.randomUUID(),
      takenAt: traceSource.takenAt ?? new Date().toISOString(),
      traces,
      remainder,
      annotatedDataUrl: annotated,
      sourceImageData: frameJpeg(traceSource),
      widthPx: traceSource.width,
      heightPx: traceSource.height,
      pixelsPerCm: tracingPixelsPerCm,
      calibrationMethod: calibType,
      scaleReliable,
      scaleLine: traceSource.scaleLine,
    });
  };

  /** Record that `photo` now shows this tracing, and reopen tracing from it. */
  const markTracingKept = (traces: Trace[], remainder: TissueRemainder | undefined, kept: WoundAssessmentPhoto) => {
    preTraceRef.current = null;
    newFrameRef.current = false;
    appliedTraceKeyRef.current = tracingKey({ traces, remainder, pxPerCm: tracingPixelsPerCm });
    setPhoto(kept);
    // Kept, with the tracing, so "Trace the margin" reopens it as it was.
    setTraceSource(prev => (prev ? { ...prev, traced: { traces, remainder } } : prev));
  };

  /**
   * Keep what is on the tracing screen before it closes (another tab, or
   * Save): a wound outline not yet confirmed with Done is applied exactly as
   * Done would, and a captured frame with nothing traced is still kept rather
   * than lost. Returns the photo to save — computed here, not read back from
   * state, so Save never stores a stale one.
   */
  const keepTracedFrame = (current: WoundAssessmentPhoto | null): WoundAssessmentPhoto | null => {
    const live = mode === 'trace' && traceSource ? liveTraceRef.current : null;
    const decision = decideTracePhoto({
      live,
      appliedKey: appliedTraceKeyRef.current,
      hasFrame: !!traceSource,
      hasPhoto: !!current && !newFrameRef.current,
    });
    if (decision === 'apply-trace' && live && traceSource) {
      fillFromTraces(live.traces, live.remainder);
      const kept = tracedPhotoFor(live.traces, live.remainder, live.snapshot());
      if (!kept) return current;
      markTracingKept(live.traces, live.remainder, kept);
      return kept;
    }
    if (decision === 'raw-frame' && traceSource) {
      const kept = buildRawFramePhoto({
        id: crypto.randomUUID(),
        takenAt: traceSource.takenAt ?? new Date().toISOString(),
        sourceImageData: frameJpeg(traceSource),
        widthPx: traceSource.width,
        heightPx: traceSource.height,
        pixelsPerCm: tracingPixelsPerCm,
        calibrationMethod: calibType,
        scaleReliable,
      });
      newFrameRef.current = false;
      setPhoto(kept);
      return kept;
    }
    return current;
  };

  /** Change tab, keeping any tracing on screen first (see keepTracedFrame). */
  const switchMode = (next: typeof mode) => {
    if (next === mode) return;
    if (mode === 'trace') keepTracedFrame(photo);
    setMode(next);
  };

  const applyTracedMeasurement = ({ traces, annotatedDataUrl, remainder, tissuesReviewed }: {
    traces: Trace[]; annotatedDataUrl: string; remainder?: TissueRemainder; tissuesReviewed?: boolean;
  }) => {
    const total = fillFromTraces(traces, remainder, tissuesReviewed);
    if (!total) return;
    // The outline is drawn into the saved frame by the tracer itself; the
    // outline, the labelled patches and the remainder are kept too, in this
    // frame's pixels, so the split can be re-measured or reopened.
    const kept = tracedPhotoFor(traces, remainder, annotatedDataUrl);
    if (kept) markTracingKept(traces, remainder, kept);
    // Back to the form to confirm and add the clinical layer.
    setMode('manual');
  };

  /** Reopen the photo saved with the assessment being edited, for re-tracing. */
  const openSavedForTracing = useCallback(async () => {
    const p = savedPhoto;
    if (!p?.sourceImageData) return;
    setAnalyzing(true);
    setError('');
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('The saved photograph could not be opened for tracing.'));
        el.src = p.sourceImageData!;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('The saved photograph could not be opened for tracing.');
      ctx.drawImage(img, 0, 0);
      const traces = p.traces ?? [];
      const pxPerCm = p.pixelsPerCm ?? null;
      liveTraceRef.current = null;
      newFrameRef.current = false;
      // Reopened as saved: unless the tracing is changed, the saved photo stands.
      appliedTraceKeyRef.current = traces.length
        ? tracingKey({ traces, remainder: p.tissueRemainder, pxPerCm })
        : null;
      setTraceSource({
        canvas,
        dataUrl: p.sourceImageData,
        width: canvas.width,
        height: canvas.height,
        pxPerCm,
        scaleLabel: p.calibrationMethod ? p.calibrationMethod.replace(/_/g, ' ') : undefined,
        detected: null,
        scaleLine: p.scaleLine ?? null,
        traced: traces.length ? { traces, remainder: p.tissueRemainder } : null,
        sourceImageData: p.sourceImageData,
        takenAt: p.takenAt,
      });
    } catch (e: any) {
      setError(e?.message || 'The saved photograph could not be opened for tracing.');
    } finally {
      setAnalyzing(false);
    }
  }, [savedPhoto]);

  // Editing: "Trace the margin" opens on the saved frame, with its tracing.
  useEffect(() => {
    if (mode !== 'trace' || traceSource || savedTraceOpenedRef.current || !canRetrace(savedPhoto)) return;
    savedTraceOpenedRef.current = true;
    void openSavedForTracing();
  }, [mode, traceSource, savedPhoto, openSavedForTracing]);

  /**
   * The scale was set on the tracing canvas: by tapping the two ends of the
   * reference marker and stating its length ('two_point'), or by accepting the
   * detected green marker.
   */
  const applyTracerScale = useCallback((c: TracerCalibration) => {
    setTraceSource(prev => (prev ? {
      ...prev,
      // Two decimals: px/cm rounded to one decimal is up to 0.3% off on a
      // short line, and area carries that error twice.
      pxPerCm: Math.round(c.pixelsPerCm * 100) / 100,
      scaleLabel: c.label,
      scaleLine: c.line ?? null,
    } : prev));
    setScaleReliable(true);
    setCalibType(c.method);
    setWarnings([]);
  }, []);

  /** A change typed into the form, marking the record as clinician-edited. */
  const editForm = (update: (prev: Partial<WoundAssessment>) => Partial<WoundAssessment>) => {
    // (Reviewing a saved assessment, a reading arriving later fills only what
    // is still empty, so it cannot overwrite what was typed either.)
    editedRef.current = true;
    setM(update);
  };

  return (
    <Modal
      title={existing ? `Edit assessment — ${fmtDateTime(existing.assessedAt || existing.createdAt)}` : 'New assessment'}
      onClose={onClose}
      wide
    >
      {existing && (
        <div className="mb-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Date and time of assessment *">
            <input
              type="datetime-local"
              value={assessedLocal}
              max={toLocalInput()}
              onChange={e => setAssessedLocal(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </Field>
          <p className="text-xs text-gray-500 sm:self-end sm:pb-2">
            Changes are saved to this assessment with your name and the time, and listed under it.
            The healing analytics, map, chart and reports use the corrected figures.
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2 mb-4">
        {(['trace', 'photo', 'guided', 'manual'] as const).map(t => (
          <button key={t} onClick={() => (t === 'guided' && mode !== 'guided' ? consent.ensure(() => switchMode(t)) : switchMode(t))} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${mode === t ? 'bg-teal-600 text-white' : 'bg-gray-100 text-gray-600'}`}>
            {t === 'trace' ? 'Trace the margin'
              : t === 'photo' ? 'Auto measure'
                : t === 'guided' ? 'Guided capture' : 'Manual entry'}
          </button>
        ))}
      </div>

      {/* Trace the margin: photograph, then draw round the wound edge. The area
          is exact geometry over what the clinician outlined, rather than a
          colour threshold's guess at where the wound ends — which is why this
          is offered first. */}
      {mode === 'trace' && (
        traceSource ? (
          <div className="mb-4 space-y-3">
            {warnings.length > 0 && (
              <ul className="space-y-1">
                {warnings.map((w, i) => (
                  <li key={i} className="text-xs text-amber-700 flex gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />{w}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-gray-500">
              1. Set the scale: tap both ends of the marker and enter its length. 2. Trace the whole
              wound margin. 3. Trace any patches of slough, granulation and so on, in any order, and
              say what each is. 4. Say what the untraced rest mostly is. Area, length, width, perimeter
              and the tissue percentages fill in below as you go. The photo with your outline is kept
              when you press Done, change tab or save.
            </p>
            <Suspense fallback={<div className="h-48 bg-gray-50 rounded-xl animate-pulse" />}>
              <WoundTracer
                source={traceSource.canvas}
                imageSrc={traceSource.dataUrl}
                pixelsPerCm={tracingPixelsPerCm}
                surfaceKinds={WOUND_TRACE_KINDS}
                suggestedOutline={traceSource.suggestedOutline}
                calibration={{ detected: traceSource.detected, onCalibrated: applyTracerScale }}
                initialScaleLine={traceSource.scaleLine}
                initialTraces={traceSource.traced?.traces}
                guided
                assignRemainder
                initialRemainder={traceSource.traced?.remainder ?? 'unassigned'}
                onProgress={onTraceProgress}
                onCancel={cancelTracing}
                onComplete={applyTracedMeasurement}
              />
            </Suspense>
          </div>
        ) : (
          <div className="mb-4">
            {editing && savedPhoto && (
              canRetrace(savedPhoto) ? (
                <button
                  type="button"
                  onClick={() => void openSavedForTracing()}
                  disabled={analyzing}
                  className="mb-2 w-full px-3 py-2 rounded-lg text-sm font-medium border border-teal-600 text-teal-700 hover:bg-teal-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Pencil className="w-4 h-4" /> Adjust the outline on the saved photo
                </button>
              ) : (
                <p className="mb-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  This photo was saved with the outline drawn on it; take or upload the photo again to
                  re-trace. The figures below can still be edited by hand.
                </p>
              )
            )}
            <PhotoSourceButtons
              onFile={prepareTraceImage}
              beforePick={consent.ensure}
              patientId={wound.patientId}
              loadPatientPhotos={loadPatientPhotoLibrary}
              busy={analyzing}
              busyText="Reading the marker…"
              takeLabel={editing && savedPhoto ? 'Take a new photo' : 'Take photo'}
              uploadLabel="Upload from device"
              hint="The photo must show a marker of known length (the green bar, a ruler or a card) beside the wound, to set the scale."
            />
            {warnings.length > 0 && (
              <ul className="mt-2 space-y-1">
                {warnings.map((w, i) => (
                  <li key={i} className="text-xs text-amber-700 flex gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />{w}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      )}

      {/* Guided capture: step-by-step calibration and manual tracing, for when
          the one-shot AI pass cannot find a marker or gets the outline wrong. */}
      {mode === 'guided' && (
        <div className="mb-4">
          <Suspense fallback={<div className="h-48 bg-gray-50 rounded-xl animate-pulse" />}>
            <CalibratedWoundCapture
              patientId={wound.patientId}
              loadPatientPhotos={loadPatientPhotoLibrary}
              woundId={wound.id}
              onCancel={() => setMode('photo')}
              onMeasurementComplete={applyGuidedMeasurement}
            />
          </Suspense>
        </div>
      )}

      {mode === 'photo' && (
        <div className="mb-4">
          <PhotoSourceButtons
            onFile={f => { void analyzePhoto(f); }}
            beforePick={consent.ensure}
            patientId={wound.patientId}
            loadPatientPhotos={loadPatientPhotoLibrary}
            busy={analyzing}
            busyText="Analysing…"
            hint="The photo must show the printed green marker flat beside the wound: it is what gives an accurate size."
          />
          {!analyzing && traceSource && (
            <button
              type="button"
              onClick={() => setMode('trace')}
              className="mt-2 w-full sm:w-auto px-3 py-1.5 rounded-lg text-xs font-medium border border-teal-600 text-teal-700 hover:bg-teal-50 inline-flex items-center justify-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              {traceSource.suggestedOutline ? 'Check or correct the outline by tracing' : 'Trace the wound on this photo'}
            </button>
          )}
          {!analyzing && m.areaCm2 != null && (
            <p className={`text-xs mt-2 ${
              scaleReliable ? 'text-green-600' : Number(m.areaCm2) > 0 ? 'text-amber-600' : 'text-red-600'
            }`}>
              {scaleReliable
                ? '✓ Calibrated measurement'
                : Number(m.areaCm2) > 0
                  ? '⚠ Weak calibration — size is approximate. Confirm below.'
                  : '✗ No scale reference found. The outline was measured but its real size is unknown — re-shoot with the green marker, switch to Guided capture, or enter the size yourself.'}
            </p>
          )}

          {warnings.length > 0 && (
            <ul className="mt-2 space-y-1">
              {warnings.map((w, i) => (
                <li key={i} className="text-xs text-amber-700 flex gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />{w}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Claude's reading of the photo (the scan queue). The photo is saved on
          this device before it is sent; a reading that cannot finish now is
          read later and announced, and nothing reaches the record until this
          form is saved. */}
      {(mode === 'photo' || mode === 'manual') && (visionState !== 'idle' || vision || deferred) && (
        <div className="mb-4 space-y-2" data-testid="wound-photo-reading">
          {visionState === 'running' && (
            <p className="text-xs text-gray-500 flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" /> Claude is reading the photo (already saved on this device)…
            </p>
          )}
          {visionState === 'unavailable' && (
            <p className="text-xs text-gray-400">
              Claude's reading is not available for this photo — on-device measurement only.
            </p>
          )}
          {deferred && (
            <>
              <SavedOnDevice reason={deferred.reason} failed={deferred.failed} onClose={() => setDeferred(null)} />
              {!deferred.failed && (
                <p className="text-xs text-gray-600">
                  You can save the measurement now. When Claude has read the photo you will be asked to confirm
                  the reading for this assessment.
                </p>
              )}
            </>
          )}
          {vision && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-3 space-y-1" data-testid="wound-photo-reading-panel">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-teal-800">Clinical assessment (assisted draft — confirm before saving)</span>
                {vision.confidence != null && (
                  <span className="text-xs text-teal-700">{Math.round(Number(vision.confidence) * 100)}% confidence</span>
                )}
              </div>
              {vision.healing_stage && <VisionRow label="Healing stage" value={vision.healing_stage} />}
              {vision.edges && <VisionRow label="Edges" value={vision.edges} />}
              {vision.exudate && <VisionRow label="Exudate" value={[vision.exudate, vision.exudate_type].filter(Boolean).join(' · ')} />}
              {vision.surrounding_skin && <VisionRow label="Periwound skin" value={vision.surrounding_skin} />}
              {!!vision.signs_of_infection?.length && (
                <p className="text-xs text-red-700 flex gap-1.5 pt-0.5">
                  <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                  Possible infection: {vision.signs_of_infection.join(', ')}
                </p>
              )}
              {filledByReading.length > 0 && (
                <p className="text-xs text-teal-900 pt-1">
                  Filled in below from this reading — check before saving: {filledByReading.join(', ')}.
                </p>
              )}
              {readingSuggestions.length > 0 && (
                <div className="pt-1" data-testid="wound-reading-suggestions">
                  <p className="text-xs text-gray-700">
                    Your saved values are kept. Change a field below by hand if you agree with the reading:
                  </p>
                  <ul className="mt-0.5 space-y-0.5">
                    {readingSuggestions.map(sg => (
                      <li key={sg.field} className="text-xs text-gray-800">{suggestionText(sg)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* What will be kept, whichever way it was captured. Shown so it is
          obvious whether the marker made it into frame and the outline follows
          the wound edge — what decides if this measurement can be trusted or
          re-checked later. (The tracing and guided screens show the frame
          themselves.) */}
      {(mode === 'photo' || mode === 'manual') && (
        photo ? (
          <div className="mb-4 flex gap-3 items-start">
            <AssessmentPhotoThumb photo={photo} alt="Photograph that will be saved with this assessment" />
            <div className="text-xs text-gray-500 space-y-0.5">
              <p className="text-gray-700 font-medium">Saved with this assessment</p>
              {photo.widthPx && photo.heightPx ? (
                <p>{photo.widthPx}×{photo.heightPx} px{photo.imageData ? ` · ${formatBytes(dataUrlBytes(photo.imageData))}` : ''}</p>
              ) : null}
              {photo.pixelsPerCm ? <p>{photo.pixelsPerCm} px/cm</p> : null}
              <p className={photo.scaleReliable ? 'text-green-600' : 'text-amber-600'}>
                {photo.scaleReliable
                  ? 'Calibrated against a marker in frame'
                  : 'No reliable marker in frame'}
              </p>
              {/* The outline is the thing to check before saving: if the cyan
                  line does not follow the wound edge, the area is wrong no
                  matter how good the calibration was. */}
              {photo.hasContourOverlay === true && (
                <p className="text-teal-600">
                  Margin traced ({photo.contourPointCount} points) — check it follows the wound edge
                </p>
              )}
              {photo.hasContourOverlay === false && (
                <p className="text-red-600">No wound margin drawn on this photo — do not rely on it for the size</p>
              )}
            </div>
          </div>
        ) : editing ? (
          <div className="mb-4 flex gap-3 items-center">
            <AssessmentPhotoThumb photo={null} alt="" emptyText="No photo" />
            <p className="text-xs text-gray-500">
              No photo is saved with this assessment. Use Trace the margin or Auto measure to add one.
            </p>
          </div>
        ) : null
      )}

      {/* The measurements and the bedside clinical layer, shared with the batch flow. */}
      <AssessmentFieldsForm m={m} onChange={editForm} />

      {existing && (
        <div className="mt-3">
          <Field label="Reason for change (optional)">
            <input
              value={reason}
              onChange={e => setReason(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
              placeholder="e.g. Outline re-traced to include the undermined edge"
            />
          </Field>
        </div>
      )}

      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
      {consent.sheet}
      <div className="flex gap-2 pt-3">
        <button onClick={onClose} className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium">Cancel</button>
        <button onClick={save} disabled={saving} className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {existing ? 'Save changes' : 'Save assessment'}
        </button>
      </div>
    </Modal>
  );
};

// Chip, Field, NumField and Modal live in components/monitorUi (shared with the batch flow).

const VisionRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <p className="text-xs text-gray-700"><span className="text-gray-500">{label}:</span> {value}</p>
);

// The form-filling rule and the Vision → clinical field matchers live in
// services/woundPhotoScan, shared by the live read and a later review.

/** The tissue split in the form, as the on-device result shape (for mergeAiAssessment). */
function tissueOf(m: Partial<WoundAssessment>): WoundMeasurementResult['tissue'] {
  if (m.granulationPct == null && m.sloughPct == null && m.necroticPct == null && m.epithelialPct == null) return undefined;
  return {
    granulation: Number(m.granulationPct) || 0,
    slough: Number(m.sloughPct) || 0,
    necrotic: Number(m.necroticPct) || 0,
    epithelial: Number(m.epithelialPct) || 0,
  };
}

/** A stored photo (data URL) back into a File, to measure it as if just taken. */
function dataUrlToFile(dataUrl: string, name = 'wound-photo.jpg'): File {
  const comma = dataUrl.indexOf(',');
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] || 'image/jpeg';
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

function round(v: number): number { return Math.round(v * 10) / 10; }

export default WoundProgressMonitorPage;
