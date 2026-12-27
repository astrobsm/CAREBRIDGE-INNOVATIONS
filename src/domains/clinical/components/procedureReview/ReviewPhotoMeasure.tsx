/**
 * "Measure from a photograph" in the wound review's measurements.
 *
 * Opens the app's one wound tracer (components/clinical/WoundTracer): set the
 * scale by tapping both ends of the ruler or marker, trace the margin, then any
 * tissue patches. On Done the review's length, width, traced area, "Photograph
 * taken" and (when patches were traced) tissue percentages are filled for the
 * clinician to check (photoMeasure.answersFromTracing). The annotated photo and
 * the scale are kept with the review and shown beside the numbers.
 *
 * The kept photo is a compressed JPEG (longest edge 1024 px): it rides the
 * review's procedure_review JSON to the cloud, inside the review's 512 KB cap.
 *
 * The photograph can be taken now or chosen from the photos the app already
 * holds for this patient (clinical, wound, document and visit photos), through
 * the same picker the WoundProgress Monitor uses.
 */
import React, { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { Camera, Image as ImageIcon, Ruler, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import type { TracerCalibration } from '../../../../components/clinical/WoundTracer';
import type { SurfaceKind, Trace, TissueRemainder } from '../../../../services/planimetry';
import { TRACE_FRAME_MAX_PX, decodeImageToCanvas, prepareTraceFrame } from '../../../wounds/services/capturedFrame';
import type { EncounterAnswers } from '../../data/encounterModel';
import { answersFromTracing, tracedFigures, type ReviewMeasurementPhoto } from '../../procedureReview/photoMeasure';
import { libraryPhotoFile, type LibraryPhoto, type LoadPatientPhotos } from '../../../wounds/photoLibrary';
import { loadPatientPhotoLibrary } from '../../../wounds/photoLibraryLoad';

const WoundTracer = lazy(() => import('../../../../components/clinical/WoundTracer'));
const PatientPhotoPicker = lazy(() => import('../../../wounds/components/PatientPhotoPicker'));

const WOUND_TRACE_KINDS: SurfaceKind[] = ['granulation', 'slough', 'necrotic', 'epithelialised'];
/** Longest edge of the photo kept with the review, and its JPEG quality. */
const KEPT_MAX_PX = 1024;
const KEPT_QUALITY = 0.72;
/** Above this (characters of data URL) the kept photo is reduced again. */
const KEPT_MAX_CHARS = 220 * 1024;

interface Frame { canvas: HTMLCanvasElement; dataUrl: string; width: number; height: number }

/** Re-encode a data URL at most `maxEdge` px on its longest side. */
async function compress(dataUrl: string, maxEdge: number, quality: number): Promise<{ dataUrl: string; width: number; height: number; ratio: number }> {
  const src = await decodeImageToCanvas(dataUrl);
  const longest = Math.max(src.width, src.height);
  const ratio = longest > maxEdge ? maxEdge / longest : 1;
  const out = document.createElement('canvas');
  out.width = Math.round(src.width * ratio);
  out.height = Math.round(src.height * ratio);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('The photograph could not be compressed.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, out.width, out.height);
  return { dataUrl: out.toDataURL('image/jpeg', quality), width: out.width, height: out.height, ratio };
}

/** The annotated frame, small enough to sync with the review. */
export async function keptPhoto(annotated: string): Promise<{ dataUrl: string; width: number; height: number; ratio: number }> {
  let shot = await compress(annotated, KEPT_MAX_PX, KEPT_QUALITY);
  if (shot.dataUrl.length > KEPT_MAX_CHARS) {
    const smaller = await compress(annotated, 800, 0.6);
    shot = smaller;
  }
  return shot;
}

export const ReviewPhotoMeasure: React.FC<{
  photo?: ReviewMeasurementPhoto | null;
  disabled?: boolean;
  /** Called on Done with the answers to fill and the photo to keep. */
  onMeasured: (answers: EncounterAnswers, photo: ReviewMeasurementPhoto) => void;
  onRemovePhoto?: () => void;
  /** The patient: offers "From this patient's photos" beside the camera. */
  patientId?: string;
  /** Loads the patient's photos (the app's photo library by default). */
  loadPatientPhotos?: LoadPatientPhotos;
}> = ({ photo, disabled, onMeasured, onRemovePhoto, patientId, loadPatientPhotos = loadPatientPhotoLibrary }) => {
  const [library, setLibrary] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [scale, setScale] = useState<TracerCalibration | null>(null);
  const [busy, setBusy] = useState(false);
  const pxRef = useRef<number | null>(null);
  pxRef.current = scale ? Math.round(scale.pixelsPerCm * 100) / 100 : null;

  const readFile = async (file: File) => {
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      const full = document.createElement('canvas');
      full.width = bitmap.width;
      full.height = bitmap.height;
      const ctx = full.getContext('2d');
      if (!ctx) throw new Error('Could not read the photograph.');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      const f = prepareTraceFrame(full, TRACE_FRAME_MAX_PX);
      full.width = 0; full.height = 0;
      setScale(null);
      setFrame(f);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read the photograph.');
    } finally {
      setBusy(false);
    }
  };

  /** A photo the app already holds for this patient: opened in the tracer like a new one. */
  const pickLibraryPhoto = async (p: LibraryPhoto) => {
    setLibrary(false);
    try {
      await readFile(await libraryPhotoFile(p));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open that photograph.');
    }
  };

  const onComplete = useCallback(async ({ traces, annotatedDataUrl, remainder, tissuesReviewed }: {
    traces: Trace[]; annotatedDataUrl: string; remainder?: TissueRemainder; tissuesReviewed?: boolean;
  }) => {
    const px = pxRef.current;
    const figures = tracedFigures(traces, remainder, px, tissuesReviewed);
    if (!figures || !px || !frame) {
      toast.error('Set the scale and trace the wound margin first.');
      return;
    }
    setBusy(true);
    try {
      const shot = await keptPhoto(annotatedDataUrl);
      const kept: ReviewMeasurementPhoto = {
        id: crypto.randomUUID(),
        takenAt: new Date().toISOString(),
        annotatedDataUrl: shot.dataUrl,
        widthPx: shot.width,
        heightPx: shot.height,
        // The scale in the KEPT frame's pixels (it was set on the tracing frame).
        pixelsPerCm: Math.round(px * (shot.width / frame.width) * 100) / 100,
        scale: { method: scale?.method ?? 'two_point', label: scale?.label ?? 'two-point line' },
        areaCm2: figures.areaCm2 ?? null,
        lengthCm: figures.lengthCm ?? null,
        widthCm: figures.widthCm ?? null,
      };
      onMeasured(answersFromTracing(figures, { patchesTraced: traces.some(t => t.role !== 'total') }), kept);
      setFrame(null);
      toast.success('Measurements filled in from the photograph — check them');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not keep the photograph.');
    } finally {
      setBusy(false);
    }
  }, [frame, onMeasured, scale]);

  return (
    <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-3 space-y-2" data-testid="review-photo-measure">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-teal-900 flex items-center gap-1.5"><Ruler className="w-4 h-4" /> Measure from a photograph</p>
        {!frame && (
          <button type="button" disabled={disabled || busy} onClick={() => fileRef.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs flex items-center gap-1.5 disabled:opacity-50">
            <Camera className="w-4 h-4" /> {photo ? 'Measure again' : 'Measure from a photograph'}
          </button>
        )}
        {!frame && patientId && (
          <button type="button" disabled={disabled || busy} onClick={() => setLibrary(true)} data-testid="review-measure-from-patient-photos"
            className="px-3 py-1.5 rounded-lg border border-teal-700 text-teal-800 bg-white text-xs flex items-center gap-1.5 disabled:opacity-50">
            <ImageIcon className="w-4 h-4" /> From this patient's photos
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Wound photograph to measure"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readFile(f); }} />
      </div>
      {!frame && !photo && (
        <p className="text-xs text-teal-800">Photograph the wound with a ruler or the green marker beside it, or choose one of this patient's photos that shows a ruler or marker. Tap both ends of the ruler to set the scale, trace the margin, then any patches of slough, granulation, necrosis or new skin. Length, width, area and tissue percentages fill in below; depth stays yours to measure.</p>
      )}
      {library && patientId && (
        <Suspense fallback={null}>
          <PatientPhotoPicker patientId={patientId} load={loadPatientPhotos} onClose={() => setLibrary(false)} onPick={p => { void pickLibraryPhoto(p); }} />
        </Suspense>
      )}
      {frame && (
        <Suspense fallback={<div className="h-48 bg-white rounded-xl animate-pulse" />}>
          <WoundTracer
            source={frame.canvas}
            imageSrc={frame.dataUrl}
            pixelsPerCm={pxRef.current}
            surfaceKinds={WOUND_TRACE_KINDS}
            calibration={{ detected: null, onCalibrated: c => setScale(c) }}
            guided
            assignRemainder
            initialRemainder="unassigned"
            onCancel={() => { setFrame(null); setScale(null); }}
            onComplete={r => { void onComplete(r); }}
          />
        </Suspense>
      )}
      {photo && !frame && (
        <div className="flex gap-3 items-start" data-testid="review-measurement-photo">
          <a href={photo.annotatedDataUrl} target="_blank" rel="noreferrer" className="w-32 h-32 shrink-0 rounded-lg overflow-hidden border bg-white block">
            <img src={photo.annotatedDataUrl} alt="Wound photograph with the traced margin" className="w-full h-full object-cover" />
          </a>
          <div className="text-xs text-gray-700 space-y-0.5 min-w-0">
            <p><b>Scale:</b> {photo.scale.label} ({photo.pixelsPerCm} px/cm on the kept photo)</p>
            <p><b>Traced area:</b> {photo.areaCm2 != null ? `${photo.areaCm2.toFixed(2)} cm²` : '—'}</p>
            <p><b>Length × width:</b> {photo.lengthCm != null && photo.widthCm != null ? `${photo.lengthCm} × ${photo.widthCm} cm` : '—'}</p>
            <p className="text-gray-500">Taken {new Date(photo.takenAt).toLocaleString()}. Kept with this review.</p>
            {onRemovePhoto && !disabled && (
              <button type="button" onClick={onRemovePhoto} className="text-red-700 hover:underline inline-flex items-center gap-1 mt-1">
                <Trash2 className="w-3.5 h-3.5" /> Remove photo
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ReviewPhotoMeasure;
