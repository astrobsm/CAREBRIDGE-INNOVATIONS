/**
 * "Measure several wounds": photograph and name each wound first, then trace
 * and measure them one after another.
 *
 * A patient often presents with several wounds in one area. Registering and
 * measuring each in turn means going back to the camera between tracings;
 * here every photo is taken (marker in frame) and named up front, then the
 * queue is walked: set the scale, trace, confirm the figures, Save and next.
 *
 * Nothing captured is lost to a page reload (Android browsers often reload
 * when the camera app takes over): the batch — photos, names, wound choices,
 * and the tracing and figures of the item being measured — is kept on the
 * device in its own IndexedDB database (services/batchDraftStore) and offered
 * back when the batch is reopened. Saved items stay saved whatever happens to
 * the rest.
 *
 * The tracing, the figures it fills and the saved photo are the single
 * assessment's own: measurementFromTraces, AssessmentFieldsForm,
 * buildTracedPhoto, NewWoundFields and newWoundRecord are shared with it.
 */

import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, Check, ChevronRight, Copy, Loader2, Pencil, Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../../contexts/AuthContext';
import type { Patient } from '../../../types';
import type { TracerCalibration } from '../../../components/clinical/WoundTracer';
import type { SurfaceKind, TissueRemainder, Trace } from '../../../services/planimetry';
import { WOUND_TISSUES } from '../../../services/planimetry';
import { detectCalibrationMarker } from '../../../services/woundMeasurementEngine';
import { addAssessment, createWound } from '../services/woundMonitorService';
import type { MonitoredWound, WoundAssessment } from '../monitorTypes';
import { TRACE_FRAME_MAX_PX, decodeImageToCanvas, prepareTraceFrame } from '../services/capturedFrame';
import { buildRawFramePhoto, buildTracedPhoto, tracingKey, type LiveTracing } from '../services/assessmentEdit';
import { assessmentFieldValues, measurementFromTraces } from '../services/assessmentForm';
import { blankNewWound, newWoundProblem, newWoundRecord, type NewWoundDetails } from '../services/woundRegistration';
import {
  addItemForPhoto, addPhoto, backToList, canStartMeasuring, captureProblems, createDraft,
  defaultTarget, guessSiteFromLabel, isBatchComplete, itemsOnPhoto, markSaved, measureItem,
  photoOf, queuePosition, removeItem, saveProblems, savedTimeLabel, skipItem, startMeasuring, summariseDraft,
  updateItem,
  type BatchDraft, type BatchItem, type BatchPhoto, type BatchSavedRecord, type BatchTarget,
  type BatchTraceState,
} from '../services/batchCapture';
import { deleteBatchDraft, loadBatchDraft, saveBatchDraft } from '../services/batchDraftStore';
import { PhotoSourceButtons } from './PhotoSourceButtons';
import { StoredWoundImage } from './StoredWoundImage';
import { AssessmentFieldsForm } from './AssessmentFieldsForm';
import { NewWoundFields } from './NewWoundFields';
import { Field, Modal } from './monitorUi';
import { useWoundPhotoConsent } from './WoundPhotoConsent';

const WoundTracer = lazy(() => import('../../../components/clinical/WoundTracer'));

/** The tissues traced on a wound bed, as in the single assessment. */
const WOUND_TRACE_KINDS: SurfaceKind[] = [...WOUND_TISSUES];

/** JPEG quality of the stored frame (the single assessment keeps its frame at the same). */
const SOURCE_FRAME_QUALITY = 0.8;

/** Wait this long after a change before writing the draft (flushed at once when the page is hidden). */
const PERSIST_DELAY_MS = 500;

const NEW_WOUND = '__new__';

const round = (v: number) => Math.round(v * 10) / 10;
const uid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

const woundName = (w?: Pick<MonitoredWound, 'label' | 'woundType'> | null) => w?.label || w?.woundType || 'Wound';

/**
 * Read a photograph into the batch: downscaled to the traced frame (the same
 * limit as the single assessment) and its marker looked for on the full frame.
 */
async function readBatchPhoto(file: File): Promise<BatchPhoto> {
  const bitmap = await createImageBitmap(file);
  const full = document.createElement('canvas');
  full.width = bitmap.width;
  full.height = bitmap.height;
  const ctx = full.getContext('2d');
  if (!ctx) throw new Error('Could not read the photograph.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();

  let detected: BatchPhoto['detected'] = null;
  const frame = prepareTraceFrame(full, TRACE_FRAME_MAX_PX);
  try {
    const c = await detectCalibrationMarker(full);
    if (c?.pixelsPerCm) {
      const ratio = frame.width / full.width;
      detected = { pixelsPerCm: round(c.pixelsPerCm * ratio), method: c.method, label: 'detected green marker' };
    }
  } catch (e) {
    console.warn('[WoundBatch] Marker detection failed:', e);
  }
  // Release the full-size frame before the next photo arrives.
  full.width = 0;
  full.height = 0;
  return {
    id: uid(),
    dataUrl: frame.canvas.toDataURL('image/jpeg', SOURCE_FRAME_QUALITY),
    width: frame.width,
    height: frame.height,
    takenAt: nowIso(),
    detected,
  };
}

// ════════════════════════════════════════════════════════════════════════════

export interface BatchMeasureFlowProps {
  patient: Patient;
  /** The patient's monitored wounds (refreshed by the caller after each save). */
  wounds: MonitoredWound[];
  /** Go straight back into an unfinished batch, without asking. */
  resume?: boolean;
  onClose: () => void;
  /** An assessment was saved (refresh the list). */
  onSaved: () => void;
  onOpenWound: (wound: MonitoredWound) => void;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'offer'; draft: BatchDraft }
  | { kind: 'work' }
  | { kind: 'finished'; records: Array<BatchSavedRecord & { label: string }>; leftOut: number };

export default function BatchMeasureFlow({ patient, wounds, resume, onClose, onSaved, onOpenWound }: BatchMeasureFlowProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [draft, setDraftState] = useState<BatchDraft | null>(null);
  const draftRef = useRef<BatchDraft | null>(null);
  const [reading, setReading] = useState(false);
  const [storageProblem, setStorageProblem] = useState(false);
  // Wounds created by this batch, until the caller's list catches up.
  const [created, setCreated] = useState<MonitoredWound[]>([]);
  // Consent for clinical photography: asked once per patient, before the first photo.
  const consent = useWoundPhotoConsent(patient.id);

  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const allWounds = useMemo(() => {
    const byId = new Map<string, MonitoredWound>();
    for (const w of [...wounds, ...created]) byId.set(w.id, w);
    return [...byId.values()];
  }, [wounds, created]);
  const woundIds = useMemo(() => new Set(allWounds.map(w => w.id)), [allWounds]);

  // ── Keeping the draft on the device ──────────────────────────────────────
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistNow = useCallback(async () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    const d = draftRef.current;
    if (!d || !d.items.length) return;
    const ok = await saveBatchDraft(d);
    setStorageProblem(!ok);
  }, []);

  /** Change the batch; kept on the device shortly after, or at once with `flush`. */
  const commit = useCallback((update: (d: BatchDraft) => BatchDraft, flush = false) => {
    const current = draftRef.current ?? createDraft(patient.id, nowIso());
    const next = update(current);
    draftRef.current = next;
    setDraftState(next);
    if (flush) { void persistNow(); return; }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { void persistNow(); }, PERSIST_DELAY_MS);
  }, [patient.id, persistNow]);

  // The camera app taking over hides the page first: write everything then.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') void persistNow(); };
    const onHide = () => { void persistNow(); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', onHide);
      void persistNow();
    };
  }, [persistNow]);

  // ── Opening: offer back an unfinished batch ──────────────────────────────
  useEffect(() => {
    let cancelled = false;
    void loadBatchDraft(patient.id).then(saved => {
      if (cancelled) return;
      if (saved && resume) {
        draftRef.current = saved;
        setDraftState(saved);
        setPhase({ kind: 'work' });
      } else if (saved) {
        setPhase({ kind: 'offer', draft: saved });
      } else {
        setPhase({ kind: 'work' });
      }
    });
    return () => { cancelled = true; };
  }, [patient.id, resume]);

  const continueSaved = (saved: BatchDraft) => {
    draftRef.current = saved;
    setDraftState(saved);
    setPhase({ kind: 'work' });
  };

  const discardSaved = async () => {
    if (!window.confirm('Discard the unfinished batch? Its photos and anything typed for them will be deleted from this phone. Wounds already saved stay saved.')) return;
    await deleteBatchDraft(patient.id);
    draftRef.current = null;
    setDraftState(null);
    setPhase({ kind: 'work' });
  };

  /** End the batch: the draft is deleted and what was saved is listed. */
  const finish = useCallback(async (d: BatchDraft) => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    draftRef.current = null;
    await deleteBatchDraft(patient.id);
    setDraftState(null);
    setPhase({
      kind: 'finished',
      records: d.items.filter(i => i.saved).map(i => ({ ...i.saved!, label: i.label })),
      leftOut: d.items.filter(i => i.status !== 'saved').length,
    });
  }, [patient.id]);

  const finishEarly = () => {
    const d = draftRef.current;
    if (!d) { onClose(); return; }
    const left = d.items.filter(i => i.status !== 'saved').length;
    if (left && !window.confirm(`${left} photo${left === 1 ? ' has' : 's have'} not been measured. Finish anyway and delete ${left === 1 ? 'it' : 'them'} from this phone?`)) return;
    void finish(d);
  };

  // ── Capture stage ────────────────────────────────────────────────────────
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const addFile = async (file: File) => {
    setReading(true);
    try {
      const photo = await readBatchPhoto(file);
      const itemId = uid();
      commit(d => addPhoto(d, photo, itemId, nowIso(), defaultTarget(allWounds.length)), true);
      setExpandedId(itemId);
    } catch (e: any) {
      toast.error(e?.message || 'Could not read the photograph.');
    } finally {
      setReading(false);
    }
  };

  const changeItem = useCallback((itemId: string, patch: Partial<BatchItem>) => {
    commit(d => {
      const it = d.items.find(i => i.id === itemId);
      return it && it.status !== 'saved' ? updateItem(d, itemId, patch, nowIso()) : d;
    });
  }, [commit]);

  // ── Measure stage ────────────────────────────────────────────────────────
  const onWork = useCallback((itemId: string, work: { fields: Partial<WoundAssessment>; trace: BatchTraceState }) => {
    changeItem(itemId, work);
  }, [changeItem]);

  const onWoundCreated = useCallback((itemId: string, wound: MonitoredWound) => {
    setCreated(c => [...c, wound]);
    // Kept at once: a retried save must add to this wound, not create another.
    commit(d => updateItem(d, itemId, { createdWoundId: wound.id }, nowIso()), true);
  }, [commit]);

  const onItemSaved = useCallback((itemId: string, record: BatchSavedRecord) => {
    const current = draftRef.current;
    if (!current) return;
    const next = markSaved(current, itemId, record, nowIso());
    onSavedRef.current();
    // All saved: nothing left to keep, so the draft is deleted rather than written again.
    if (isBatchComplete(next)) { void finish(next); return; }
    commit(() => next, true);
  }, [commit, finish]);

  // ── Render ───────────────────────────────────────────────────────────────
  const title = 'Measure several wounds';

  if (phase.kind === 'loading') {
    return (
      <Modal title={title} onClose={onClose} wide hasUnsavedInput={false}>
        <div className="h-32 bg-gray-50 rounded-xl animate-pulse" />
      </Modal>
    );
  }

  if (phase.kind === 'offer') {
    const s = summariseDraft(phase.draft);
    return (
      <Modal title={title} onClose={onClose} wide hasUnsavedInput={false}>
        <div className="space-y-3">
          <p className="text-sm text-gray-700">
            There is an unfinished batch for this patient on this phone.
          </p>
          <ul className="text-xs text-gray-500 space-y-0.5">
            <li>{s.photos} photo{s.photos === 1 ? '' : 's'} kept, {s.items} wound{s.items === 1 ? '' : 's'} named</li>
            {s.saved > 0 && <li>{s.saved} already saved (those stay saved)</li>}
            <li>Last kept at {savedTimeLabel(s.updatedAt)}</li>
          </ul>
          <button
            onClick={() => continueSaved(phase.draft)}
            className="w-full py-3 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium"
          >
            Continue the unfinished batch ({s.photos} photo{s.photos === 1 ? '' : 's'}, saved {savedTimeLabel(s.updatedAt)})
          </button>
          <button
            onClick={() => void discardSaved()}
            className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-sm font-medium"
          >
            Discard it and start again
          </button>
        </div>
      </Modal>
    );
  }

  if (phase.kind === 'finished') {
    return (
      <Modal title={title} onClose={onClose} wide hasUnsavedInput={false}>
        <FinishScreen
          records={phase.records}
          leftOut={phase.leftOut}
          wounds={allWounds}
          onOpenWound={onOpenWound}
          onClose={onClose}
        />
      </Modal>
    );
  }

  const measuring = draft?.stage === 'measure' ? draft.items.find(i => i.id === draft.currentItemId) : undefined;

  return (
    <Modal title={title} onClose={onClose} wide hasUnsavedInput={false}>
      {storageProblem && (
        <p className="mb-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex gap-1.5" role="alert">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
          This phone could not keep the batch (its storage may be full). Measure and save the wounds
          now; if the page reloads, unsaved photos would be lost.
        </p>
      )}
      {draft && measuring ? (
        <MeasureItemScreen
          key={measuring.id}
          patient={patient}
          draft={draft}
          item={measuring}
          consentGranted={consent.grantedNow}
          wounds={allWounds}
          onWork={onWork}
          onChangeTarget={target => changeItem(measuring.id, { target })}
          onWoundCreated={onWoundCreated}
          onSaved={onItemSaved}
          onSkip={() => commit(d => skipItem(d, measuring.id, nowIso()), true)}
          onBack={() => commit(d => backToList(d, nowIso()), true)}
        />
      ) : (
        <CaptureStage
          draft={draft}
          wounds={allWounds}
          woundIds={woundIds}
          reading={reading}
          expandedId={expandedId}
          onExpand={setExpandedId}
          onAddFile={f => { void addFile(f); }}
          beforePick={consent.ensure}
          onChangeItem={changeItem}
          onRemove={id => {
            if (!window.confirm('Remove this photo from the batch?')) return;
            commit(d => removeItem(d, id, nowIso()), true);
          }}
          onAnotherWound={photoId => {
            const itemId = uid();
            commit(d => addItemForPhoto(d, photoId, itemId, nowIso(), defaultTarget(allWounds.length)), true);
            setExpandedId(itemId);
          }}
          onStart={() => commit(d => startMeasuring(d, nowIso()), true)}
          onMeasure={id => commit(d => measureItem(d, id, nowIso()), true)}
          onFinish={finishEarly}
        />
      )}
      {consent.sheet}
    </Modal>
  );
}

// ── Capture stage: photos, names and which wound ───────────────────────────

const CaptureStage: React.FC<{
  draft: BatchDraft | null;
  wounds: MonitoredWound[];
  woundIds: ReadonlySet<string>;
  reading: boolean;
  expandedId: string | null;
  onExpand: (id: string | null) => void;
  onAddFile: (f: File) => void;
  /** Asks for consent for photography first, when it is not yet known. */
  beforePick: (open: () => void) => void;
  onChangeItem: (id: string, patch: Partial<BatchItem>) => void;
  onRemove: (id: string) => void;
  onAnotherWound: (photoId: string) => void;
  onStart: () => void;
  onMeasure: (id: string) => void;
  onFinish: () => void;
}> = ({
  draft, wounds, woundIds, reading, expandedId, onExpand, onAddFile, beforePick, onChangeItem, onRemove,
  onAnotherWound, onStart, onMeasure, onFinish,
}) => {
  const items = draft?.items ?? [];
  const unsaved = items.filter(i => i.status !== 'saved');
  const ready = !!draft && canStartMeasuring(draft, woundIds);
  const anySaved = items.some(i => i.status === 'saved');

  return (
    <div className="space-y-3">
      <div className="text-xs text-gray-600 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2 space-y-1">
        <p>
          <strong>1.</strong> Photograph each wound with the <strong>reference marker</strong> (the green
          bar, a ruler or a card) flat beside it, and give each photo a short name.{' '}
          <strong>2.</strong> Then trace and measure them one after another.
        </p>
        <p className="text-gray-500">
          Each photo is kept on this phone as soon as it is added, so nothing is lost if the page reloads.
        </p>
      </div>

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item, i) => (
            <QueueItemCard
              key={item.id}
              n={i + 1}
              item={item}
              photo={draft ? photoOf(draft, item) : undefined}
              sharedPhoto={draft ? itemsOnPhoto(draft, item.photoId) > 1 : false}
              wounds={wounds}
              problems={captureProblems(item, woundIds)}
              expanded={expandedId === item.id}
              onExpand={() => onExpand(expandedId === item.id ? null : item.id)}
              onChange={patch => onChangeItem(item.id, patch)}
              onRemove={() => onRemove(item.id)}
              onAnotherWound={() => onAnotherWound(item.photoId)}
              onMeasure={() => onMeasure(item.id)}
            />
          ))}
        </ul>
      )}

      <div>
        <p className="text-xs font-medium text-gray-600 mb-1.5">
          {items.length ? 'Add another photo' : 'Add the first photo'}
        </p>
        <PhotoSourceButtons
          onFile={onAddFile}
          beforePick={beforePick}
          busy={reading}
          busyText="Reading the photo and the marker…"
          takeLabel={items.length ? 'Take another photo' : 'Take photo'}
          uploadLabel="Upload from device"
          hint="Keep the reference marker in frame, beside the wound."
        />
      </div>

      {unsaved.length > 0 && (
        <div className="pt-1 space-y-1.5">
          <button
            onClick={onStart}
            disabled={!ready}
            className="w-full py-3 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2"
          >
            {anySaved ? 'Continue measuring' : 'Start measuring'} ({unsaved.length} wound{unsaved.length === 1 ? '' : 's'})
            <ChevronRight className="w-4 h-4" />
          </button>
          {!ready && (
            <p className="text-xs text-amber-700 text-center">Name every photo and say which wound it is.</p>
          )}
        </div>
      )}
      {items.length > 0 && (
        <button onClick={onFinish} className="w-full py-2 text-sm text-gray-500 hover:text-gray-700">
          {unsaved.length ? 'Finish without the rest' : 'Finish'}
        </button>
      )}
    </div>
  );
};

const targetSummary = (target: BatchTarget | null, wounds: MonitoredWound[]): string => {
  if (!target) return 'Which wound? Not chosen yet';
  if (target.kind === 'new') return 'New wound';
  const w = wounds.find(x => x.id === target.woundId);
  return w ? woundName(w) : 'Wound not found';
};

const QueueItemCard: React.FC<{
  n: number;
  item: BatchItem;
  photo?: BatchPhoto;
  sharedPhoto: boolean;
  wounds: MonitoredWound[];
  problems: string[];
  expanded: boolean;
  onExpand: () => void;
  onChange: (patch: Partial<BatchItem>) => void;
  onRemove: () => void;
  onAnotherWound: () => void;
  onMeasure: () => void;
}> = ({ n, item, photo, sharedPhoto, wounds, problems, expanded, onExpand, onChange, onRemove, onAnotherWound, onMeasure }) => {
  const saved = item.status === 'saved';
  const [showDetails, setShowDetails] = useState(false);

  /** A new wound's site and side, suggested from its name when not yet chosen. */
  const prefillFromName = (label: string, target: BatchTarget | null): BatchTarget | null => {
    if (target?.kind !== 'new') return target;
    const guess = guessSiteFromLabel(label);
    const w = target.wound;
    const touched = w.anatomicalLocation || w.bodySide;
    if (touched || (!guess.anatomicalLocation && !guess.bodySide)) return target;
    return { kind: 'new', wound: { ...blankNewWound(), ...w, ...guess } };
  };

  const chooseTarget = (value: string) => {
    if (value === NEW_WOUND) {
      const base: BatchTarget = { kind: 'new', wound: blankNewWound() };
      onChange({ target: prefillFromName(item.label, base) });
    } else if (value) {
      onChange({ target: { kind: 'existing', woundId: value } });
    } else {
      onChange({ target: null });
    }
  };

  const selectValue = item.target?.kind === 'existing' ? item.target.woundId : item.target?.kind === 'new' ? NEW_WOUND : '';
  const newWound = item.target?.kind === 'new' ? item.target.wound : null;
  const regProblem = newWound ? newWoundProblem(newWound) : null;

  const thumb = (size: string) => (
    <div className={`${size} shrink-0 rounded-lg overflow-hidden border bg-gray-50`}>
      <StoredWoundImage src={photo?.dataUrl} alt={item.label || `Photo ${n}`} className="w-full h-full object-cover" loading="eager" />
    </div>
  );

  if (!expanded || saved) {
    return (
      <li className="bg-white border rounded-xl p-2.5 flex items-center gap-3">
        {thumb('w-14 h-14')}
        <button onClick={saved ? undefined : onExpand} disabled={saved} className="min-w-0 flex-1 text-left">
          <div className="text-sm font-medium text-gray-900 truncate">
            {n}. {item.label || <span className="text-gray-400 font-normal">No name yet</span>}
          </div>
          <div className="text-xs text-gray-500 truncate">{targetSummary(item.target, wounds)}</div>
          {saved ? (
            <div className="text-xs text-green-700 flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> Saved{item.saved?.areaCm2 != null ? ` · ${item.saved.areaCm2.toFixed(1)} cm²` : ''}
            </div>
          ) : problems.length ? (
            <div className="text-xs text-amber-700">{problems.join(' · ')}</div>
          ) : item.status === 'skipped' ? (
            <div className="text-xs text-gray-500">Skipped — to measure</div>
          ) : (
            <div className="text-xs text-gray-500">Ready to measure</div>
          )}
        </button>
        {!saved && (
          problems.length ? (
            <button onClick={onExpand} className="p-2 rounded-lg text-teal-700 hover:bg-teal-50" aria-label={`Edit photo ${n}`}>
              <Pencil className="w-4 h-4" />
            </button>
          ) : (
            <button onClick={onMeasure} className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-teal-700 border border-teal-600 hover:bg-teal-50">
              Measure
            </button>
          )
        )}
      </li>
    );
  }

  return (
    <li className="bg-white border-2 border-teal-300 rounded-xl p-3 space-y-3">
      <div className="flex gap-3">
        {thumb('w-24 h-24')}
        <div className="min-w-0 flex-1 text-xs space-y-1">
          <div className="font-medium text-gray-700">Photo {n}{sharedPhoto ? ' (shared photo)' : ''}</div>
          {photo?.detected ? (
            <p className="text-green-700">Marker found — the scale can be set with one tap.</p>
          ) : (
            <p className="text-amber-700">
              No green marker found. Make sure a marker of known length is in the photo; you will tap its
              two ends to set the scale.
            </p>
          )}
        </div>
      </div>

      <Field label="Name *">
        <input
          value={item.label}
          onChange={e => onChange({ label: e.target.value })}
          onBlur={e => {
            const next = prefillFromName(e.target.value, item.target);
            if (next !== item.target) onChange({ target: next });
          }}
          placeholder="e.g. Left heel – medial, or Wound A"
          className="w-full border rounded-lg px-3 py-2 text-sm"
          maxLength={80}
        />
      </Field>

      <Field label="Which wound is it? *">
        <select value={selectValue} onChange={e => chooseTarget(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm">
          <option value="">Choose…</option>
          {wounds.map(w => (
            <option key={w.id} value={w.id}>
              {[woundName(w), w.anatomicalLocation, w.bodySide].filter(Boolean).join(' · ')}
              {w.status && w.status !== 'active' ? ` (${w.status})` : ''}
            </option>
          ))}
          <option value={NEW_WOUND}>New wound (register it)</option>
        </select>
      </Field>

      {newWound && (
        <div className="rounded-lg border bg-gray-50 p-2.5">
          <button
            type="button"
            onClick={() => setShowDetails(s => !s)}
            className="w-full flex items-center justify-between text-left text-xs font-medium text-gray-700"
            aria-expanded={showDetails}
          >
            <span>
              New wound details{' '}
              <span className={regProblem ? 'text-amber-700 font-normal' : 'text-green-700 font-normal'}>
                {regProblem ? '— can also be completed when measuring' : '— complete'}
              </span>
            </span>
            <ChevronRight className={`w-4 h-4 transition-transform ${showDetails ? 'rotate-90' : ''}`} />
          </button>
          {showDetails && (
            <div className="space-y-3 mt-3">
              <NewWoundFields
                form={newWound}
                onChange={patch => onChange({ target: { kind: 'new', wound: { ...newWound, ...patch } } })}
              />
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button onClick={onAnotherWound} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium text-gray-700 hover:bg-gray-50">
          <Copy className="w-3.5 h-3.5" /> Use this photo for another wound too
        </button>
        <button onClick={onRemove} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50">
          <Trash2 className="w-3.5 h-3.5" /> Remove
        </button>
        <button onClick={onExpand} className="ml-auto px-3 py-2 rounded-lg bg-gray-100 text-xs font-medium text-gray-700 hover:bg-gray-200">
          Done
        </button>
      </div>
    </li>
  );
};

// ── Measure stage: one wound at a time ──────────────────────────────────────

const emptyTrace = (): BatchTraceState => ({
  traces: [], remainder: undefined, scaleLine: null, pxPerCm: null,
  calibrationMethod: 'none', scaleReliable: false, annotated: null, annotatedKey: null,
});

const hasOutline = (traces: Trace[]) => traces.some(t => t.role === 'total');

/** The drawn-on frame shows the tracing as it now stands (confirmed with Done, unchanged since). */
const isConfirmed = (t: BatchTraceState) =>
  !!t.annotated && t.annotatedKey === tracingKey({ traces: t.traces, remainder: t.remainder, pxPerCm: t.pxPerCm });

const MeasureItemScreen: React.FC<{
  patient: Patient;
  draft: BatchDraft;
  item: BatchItem;
  /** Consent for photography is known for the patient: the saved frame carries it. */
  consentGranted: () => boolean;
  wounds: MonitoredWound[];
  onWork: (itemId: string, work: { fields: Partial<WoundAssessment>; trace: BatchTraceState }) => void;
  onChangeTarget: (target: BatchTarget) => void;
  onWoundCreated: (itemId: string, wound: MonitoredWound) => void;
  onSaved: (itemId: string, record: BatchSavedRecord) => void;
  onSkip: () => void;
  onBack: () => void;
}> = ({ patient, draft, item, consentGranted, wounds, onWork, onChangeTarget, onWoundCreated, onSaved, onSkip, onBack }) => {
  const { user } = useAuth();
  const photo = photoOf(draft, item);
  const { index, total } = queuePosition(draft, item.id);
  const savedCount = draft.items.filter(i => i.status === 'saved').length;

  // The work on this item, restored from the draft once; reported back as it changes.
  const [m, setM] = useState<Partial<WoundAssessment>>(() => item.fields ?? {});
  const [trace, setTrace] = useState<BatchTraceState>(() => ({ ...emptyTrace(), ...item.trace }));
  // Open unless the tracing was already confirmed with Done (and not changed since).
  const [tracerOpen, setTracerOpen] = useState(() => !isConfirmed({ ...emptyTrace(), ...item.trace }));
  const [tracerKey, setTracerKey] = useState(0);
  const [frame, setFrame] = useState<HTMLCanvasElement | null>(null);
  const [frameError, setFrameError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // The latest scale, read by the tracer callbacks (which stay stable).
  const pxRef = useRef(trace.pxPerCm);
  pxRef.current = trace.pxPerCm;
  // The tracing on screen, with a way to draw it on the frame.
  const liveRef = useRef<(LiveTracing & { snapshot: () => string | null }) | null>(null);
  // What to go back to if tracing is cancelled.
  const openedFromRef = useRef<{ m: Partial<WoundAssessment>; trace: BatchTraceState }>({ m, trace });

  const onWorkRef = useRef(onWork);
  onWorkRef.current = onWork;
  const firstReport = useRef(true);
  useEffect(() => {
    if (firstReport.current) { firstReport.current = false; return; }
    onWorkRef.current(item.id, { fields: m, trace });
  }, [item.id, m, trace]);

  const dataUrl = photo?.dataUrl;
  useEffect(() => {
    if (!dataUrl) { setFrameError('This photo is no longer on this phone. Go back to the list and remove it.'); return; }
    let cancelled = false;
    decodeImageToCanvas(dataUrl)
      .then(c => { if (!cancelled) setFrame(c); })
      .catch(e => { if (!cancelled) setFrameError(e?.message || 'The photograph could not be opened for tracing.'); });
    return () => { cancelled = true; };
  }, [dataUrl]);

  const onTraceProgress = useCallback(
    ({ traces, remainder, snapshot }: { traces: Trace[]; remainder: TissueRemainder; snapshot: () => string | null }) => {
      liveRef.current = { traces, remainder, pxPerCm: pxRef.current, snapshot };
      setTrace(t => ({ ...t, traces, remainder }));
      const measured = measurementFromTraces(traces, remainder, pxRef.current);
      if (measured) setM(measured.apply);
    },
    [],
  );

  const applyTracerScale = useCallback((c: TracerCalibration) => {
    setTrace(t => ({
      ...t,
      // Two decimals, as the single assessment keeps it.
      pxPerCm: Math.round(c.pixelsPerCm * 100) / 100,
      scaleLabel: c.label,
      scaleLine: c.line ?? null,
      scaleReliable: true,
      calibrationMethod: c.method,
    }));
  }, []);

  const onTraceComplete = useCallback(({ traces, annotatedDataUrl, remainder, tissuesReviewed }: {
    traces: Trace[]; annotatedDataUrl: string; remainder?: TissueRemainder; tissuesReviewed?: boolean;
  }) => {
    const measured = measurementFromTraces(traces, remainder, pxRef.current, tissuesReviewed);
    if (!measured) return;
    setM(measured.apply);
    setTrace(t => ({
      ...t, traces, remainder,
      annotated: annotatedDataUrl,
      annotatedKey: tracingKey({ traces, remainder, pxPerCm: pxRef.current }),
    }));
    liveRef.current = null;
    setTracerOpen(false);
  }, []);

  const onTraceCancel = useCallback(() => {
    const before = openedFromRef.current;
    setM(before.m);
    setTrace(before.trace);
    liveRef.current = null;
    setTracerOpen(false);
  }, []);

  const openTracer = () => {
    openedFromRef.current = { m, trace };
    liveRef.current = null;
    setTracerKey(k => k + 1);
    setTracerOpen(true);
  };

  const target = item.target;
  const existing = target?.kind === 'existing' ? wounds.find(w => w.id === target.woundId) : undefined;
  const pending = saveProblems(item, m);

  const save = async () => {
    if (saving || !photo) return;
    // A tracing on screen not yet confirmed with Done is taken as it is, as
    // the single assessment does on Save.
    let fields = m;
    let t = trace;
    const live = tracerOpen ? liveRef.current : null;
    if (live && hasOutline(live.traces) && tracingKey(live) !== t.annotatedKey) {
      const measured = measurementFromTraces(live.traces, live.remainder, t.pxPerCm);
      if (measured) fields = measured.apply(fields);
      const snap = live.snapshot();
      t = { ...t, traces: live.traces, remainder: live.remainder, annotated: snap, annotatedKey: snap ? tracingKey(live) : null };
    } else if (!isConfirmed(t)) {
      // Never save a drawn-on frame that shows an older outline.
      t = { ...t, annotated: null, annotatedKey: null };
    }
    const problems = saveProblems(item, fields);
    if (problems.length) { setError(problems.join(' ')); return; }
    if (!target) return;

    setSaving(true);
    setError('');
    try {
      let woundId = item.createdWoundId ?? (target.kind === 'existing' ? target.woundId : undefined);
      let label = existing ? woundName(existing) : item.label;
      if (!woundId && target.kind === 'new') {
        // Registered only now, complete (saveProblems checked it), named as the photo was.
        const wound = await createWound(newWoundRecord(patient, target.wound, { createdBy: user?.id, label: item.label }));
        onWoundCreated(item.id, wound);
        woundId = wound.id;
        label = woundName(wound);
      }
      if (!woundId) throw new Error('Say which wound this is.');

      // The same stored photo as the single assessment: the frame with the
      // outline drawn on, the plain frame, the traces and the scale.
      const photoRecord = hasOutline(t.traces)
        ? buildTracedPhoto({
          id: uid(),
          takenAt: photo.takenAt || nowIso(),
          traces: t.traces,
          remainder: t.remainder,
          annotatedDataUrl: t.annotated ?? null,
          sourceImageData: photo.dataUrl,
          widthPx: photo.width,
          heightPx: photo.height,
          pixelsPerCm: t.pxPerCm,
          calibrationMethod: t.calibrationMethod,
          scaleReliable: t.scaleReliable,
          scaleLine: t.scaleLine,
        })
        : buildRawFramePhoto({
          id: uid(),
          takenAt: photo.takenAt || nowIso(),
          sourceImageData: photo.dataUrl,
          widthPx: photo.width,
          heightPx: photo.height,
          pixelsPerCm: t.pxPerCm,
          calibrationMethod: t.calibrationMethod,
          scaleReliable: t.scaleReliable,
        });

      const area = Number(fields.areaCm2);
      const saved = await addAssessment({
        ...assessmentFieldValues(fields, { areaCm2: area, calibrationType: t.calibrationMethod, scaleReliable: t.scaleReliable }),
        woundId,
        patientId: patient.id,
        assessedBy: user?.id,
        aiConfidence: Number(fields.aiConfidence) || 0,
        photos: [consentGranted() ? { ...photoRecord, consentForPhotography: true } : photoRecord],
        assessedAt: nowIso(),
      });
      toast.success(`Saved: ${item.label} — ${area.toFixed(1)} cm²`);
      onSaved(item.id, { woundId, woundLabel: label, assessmentId: saved.id, areaCm2: area, savedAt: nowIso() });
    } catch (e: any) {
      setError(e?.message || 'Could not save the assessment.');
      setSaving(false);
    }
  };

  const last = draft.items.filter(i => i.status !== 'saved').length <= 1;

  return (
    <div>
      <div className="mb-3">
        <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 mb-2">
          <ArrowLeft className="w-4 h-4" /> Back to the list
        </button>
        <h4 className="text-base font-semibold text-gray-900">Wound {index} of {total} — {item.label}</h4>
        {(savedCount > 0 || item.status === 'skipped') && (
          <div className="text-xs text-gray-500">
            {[savedCount ? `${savedCount} saved` : '', item.status === 'skipped' ? 'skipped earlier' : ''].filter(Boolean).join(' · ')}
          </div>
        )}
        <p className="text-xs text-gray-500">
          {target?.kind === 'new'
            ? (item.createdWoundId ? 'New wound (registered)' : 'New wound — registered when you save')
            : existing ? `Existing wound: ${[woundName(existing), existing.anatomicalLocation, existing.bodySide].filter(Boolean).join(' · ')}` : 'Wound not chosen'}
        </p>
      </div>

      {target?.kind === 'new' && !item.createdWoundId && (
        <div className="mb-4 rounded-lg border bg-gray-50 p-3 space-y-3">
          <div className="text-sm font-medium text-gray-800">New wound details</div>
          <NewWoundFields
            form={target.wound}
            onChange={patch => onChangeTarget({ kind: 'new', wound: { ...target.wound, ...patch } as NewWoundDetails })}
          />
        </div>
      )}

      <div className="mb-4">
        {frameError ? (
          <p className="text-sm text-red-600">{frameError}</p>
        ) : !frame || !photo ? (
          <div className="h-48 bg-gray-50 rounded-xl animate-pulse" />
        ) : tracerOpen ? (
          <div className="space-y-2">
            <p className="text-[11px] text-gray-500">
              1. Set the scale: tap both ends of the marker and enter its length. 2. Trace this wound's
              margin{draft.items.filter(i => i.photoId === item.photoId).length > 1 ? ' (only this wound — the others on this photo have their own turn)' : ''}.
              3. Trace any patches of slough, granulation and so on, and say what each is. 4. Say what the
              untraced rest mostly is. The figures below fill in as you go.
            </p>
            <Suspense fallback={<div className="h-48 bg-gray-50 rounded-xl animate-pulse" />}>
              <WoundTracer
                key={tracerKey}
                source={frame}
                imageSrc={photo.dataUrl}
                pixelsPerCm={trace.pxPerCm}
                surfaceKinds={WOUND_TRACE_KINDS}
                calibration={{ detected: photo.detected ?? null, onCalibrated: applyTracerScale }}
                initialScaleLine={trace.scaleLine ?? null}
                initialTraces={trace.traces.length ? trace.traces : undefined}
                guided
                assignRemainder
                initialRemainder={trace.remainder ?? 'unassigned'}
                onProgress={onTraceProgress}
                onCancel={onTraceCancel}
                onComplete={onTraceComplete}
              />
            </Suspense>
          </div>
        ) : (
          <div className="flex gap-3 items-start">
            <div className="w-28 h-28 shrink-0 rounded-lg overflow-hidden border bg-gray-50">
              <StoredWoundImage src={isConfirmed(trace) ? trace.annotated : photo.dataUrl} alt={`${item.label}, photograph to be saved`} className="w-full h-full object-cover" />
            </div>
            <div className="text-xs space-y-1.5 min-w-0">
              {isConfirmed(trace) ? (
                <p className="text-teal-700">Margin traced — check the outline follows the wound edge.</p>
              ) : hasOutline(trace.traces) ? (
                <p className="text-amber-700">The outline is not confirmed: open the tracing and press Done, so the photo is saved with it drawn on.</p>
              ) : (
                <p className="text-amber-700">Not traced. Trace the margin, or type the area below.</p>
              )}
              <p className={trace.scaleReliable ? 'text-green-700' : 'text-amber-700'}>
                {trace.scaleReliable ? `Scale set (${trace.scaleLabel || trace.calibrationMethod})` : 'No scale set'}
              </p>
              <button
                type="button"
                onClick={openTracer}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-teal-600 text-teal-700 hover:bg-teal-50 inline-flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" /> {hasOutline(trace.traces) ? 'Adjust the outline' : 'Trace the margin'}
              </button>
            </div>
          </div>
        )}
      </div>

      <AssessmentFieldsForm m={m} onChange={setM} />

      {pending.length > 0 && !error && (
        <ul className="mt-2 space-y-0.5">
          {pending.map(p => <li key={p} className="text-xs text-amber-700">Still needed: {p}</li>)}
        </ul>
      )}
      {error && <p className="text-sm text-red-600 mt-2" role="alert">{error}</p>}

      <div className="flex flex-col-reverse sm:flex-row gap-2 pt-3">
        <button onClick={onSkip} disabled={saving} className="sm:flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium disabled:opacity-50">
          Skip for now
        </button>
        <button
          onClick={() => void save()}
          disabled={saving || !frame}
          className="sm:flex-1 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {last ? 'Save and finish' : 'Save and next'}
        </button>
      </div>
    </div>
  );
};

// ── Finish ──────────────────────────────────────────────────────────────────

const FinishScreen: React.FC<{
  records: Array<BatchSavedRecord & { label: string }>;
  leftOut: number;
  wounds: MonitoredWound[];
  onOpenWound: (w: MonitoredWound) => void;
  onClose: () => void;
}> = ({ records, leftOut, wounds, onOpenWound, onClose }) => (
  <div className="space-y-3">
    <p className="text-sm text-gray-700">
      {records.length
        ? `Saved ${records.length} assessment${records.length === 1 ? '' : 's'}.`
        : 'Nothing was saved from this batch.'}
      {leftOut > 0 && ` ${leftOut} photo${leftOut === 1 ? ' was' : 's were'} not measured and ${leftOut === 1 ? 'has' : 'have'} been removed from this phone.`}
    </p>
    {records.length > 0 && (
      <ul className="divide-y border rounded-xl bg-white">
        {records.map(r => {
          const wound = wounds.find(w => w.id === r.woundId);
          return (
            <li key={r.assessmentId}>
              <button
                onClick={() => wound && onOpenWound(wound)}
                disabled={!wound}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50 disabled:cursor-default"
              >
                <Check className="w-4 h-4 text-green-600 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-gray-900 truncate">{r.label}</div>
                  <div className="text-xs text-gray-500 truncate">{r.woundLabel}</div>
                </div>
                <span className="text-sm tabular-nums text-gray-700">{r.areaCm2 != null ? `${r.areaCm2.toFixed(1)} cm²` : '—'}</span>
                {wound && <ChevronRight className="w-4 h-4 text-gray-300 shrink-0" />}
              </button>
            </li>
          );
        })}
      </ul>
    )}
    <button onClick={onClose} className="w-full py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium">
      Done
    </button>
  </div>
);
