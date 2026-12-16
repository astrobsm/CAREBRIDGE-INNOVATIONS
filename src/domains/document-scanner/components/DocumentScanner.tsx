import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import jsPDF from 'jspdf';
import toast from 'react-hot-toast';
import {
  Camera,
  ImagePlus,
  Upload,
  X,
  Loader2,
  Trash2,
  FileText,
  Save,
  ScanLine,
  ScanSearch,
} from 'lucide-react';
import { captureFromCamera, selectFromGalleryMultiple } from '../../../services/imagePicker';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { syncRecord } from '../../../services/cloudSyncService';
import type {
  ScannedDocument,
  ScannedDocumentPage,
  ScannedDocumentType,
  ScannedDocumentField,
} from '../../../types';
import {
  classifyDocument,
  extractFields,
  DOCUMENT_TYPE_LABELS,
} from '../utils/documentClassifier';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import { Sheet } from '../../../components/motion';
import type { CapturedPhoto } from '../../photos/photoService';
import { enqueueScan, loadJobPages, markScanJobApplied, runScanJob, watchScanJob } from '../../scan-queue/queue';
import { useFormScanJobs } from '../../scan-queue/hooks';
import { captureDataUrl } from '../../scan-queue/capture';
import { EarlierScans, SavedOnDevice } from '../../scan-queue/components/ScanParts';
import type { ScanJob } from '../../scan-queue/records';
import type { DocumentFields } from '../../scan-queue/readers';
import { documentDraftKey, documentScanContext, documentScanReturnPath, pagesWithRead } from '../utils/documentScan';
import { useSearchParams } from 'react-router-dom';
import { SCAN_DRAFT_PARAM, clearPageDraft, loadPageDraft, savePageDraft } from '../../results/slipTrayDraft';

interface Props {
  patientId?: string;
  patientName?: string;
  hospitalId?: string;
  wardRoundId?: string;
  admissionId?: string;
  encounterId?: string;
  /** Open this scan job for review (a scan read in the background). */
  initialJobId?: string | null;
  onClose: () => void;
  onSaved?: (doc: ScannedDocument) => void;
}

/** An image staged for scanning but not yet processed (compressed as it is taken). */
interface QueuedImage {
  id: string;
  dataUrl: string;
  /** The compressed page, kept on the device until it is sent. */
  captured?: CapturedPhoto;
}

/** Load an image data URL and return its natural dimensions. */
function imageSize(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve({ w: 1000, h: 1414 });
    img.src = dataUrl;
  });
}

async function buildPdf(
  title: string,
  pages: ScannedDocumentPage[],
  fields: ScannedDocumentField[],
  fullText: string
): Promise<string> {
  const doc = createSafePDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 10;

  // Cover with metadata + extracted fields
  doc.setFontSize(14);
  doc.text(title || 'Scanned Document', margin, 16);
  doc.setFontSize(9);
  let y = 26;
  if (fields.length) {
    doc.text('Detected fields:', margin, y);
    y += 5;
    fields.forEach((f) => {
      doc.text(`• ${f.label}: ${f.value}`.slice(0, 110), margin, y);
      y += 5;
      if (y > pageH - margin) {
        doc.addPage();
        y = margin + 6;
      }
    });
  }

  // One image per page, scaled to fit
  for (const page of pages) {
    const { w, h } = await imageSize(page.imageDataUrl);
    doc.addPage();
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;
    const ratio = Math.min(maxW / w, maxH / h);
    const drawW = w * ratio;
    const drawH = h * ratio;
    const format = page.imageDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
    try {
      doc.addImage(page.imageDataUrl, format, margin, margin, drawW, drawH);
    } catch {
      /* skip unrenderable page image */
    }
  }

  // Appendix: full OCR text
  if (fullText.trim()) {
    doc.addPage();
    doc.setFontSize(11);
    doc.text('Extracted text (OCR)', margin, 16);
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(fullText, pageW - margin * 2);
    doc.text(lines, margin, 24);
  }

  return doc.output('datauristring');
}

export default function DocumentScanner({
  patientId,
  patientName,
  hospitalId,
  wardRoundId,
  admissionId,
  encounterId,
  initialJobId,
  onClose,
  onSaved,
}: Props) {
  const { user } = useAuth();
  const [pages, setPages] = useState<ScannedDocumentPage[]>([]);
  /** Images staged for scanning but not yet saved. */
  const [queue, setQueue] = useState<QueuedImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<ScannedDocumentType>('other');
  const [fullText, setFullText] = useState('');
  const [fields, setFields] = useState<ScannedDocumentField[]>([]);
  const [autoApplied, setAutoApplied] = useState(false);
  /** The scan jobs behind the pages on screen (marked applied when the document is saved). */
  const [jobIds, setJobIds] = useState<string[]>([]);
  const [deferred, setDeferred] = useState<{ reason: string | null; failed: boolean } | null>(null);
  /** The round's context of a scan reopened later (from its return path). */
  const [ctx, setCtx] = useState<{ admissionId?: string; encounterId?: string; wardRoundId?: string }>({});
  const here = typeof window !== 'undefined' ? window.location.pathname : '/';
  const earlier = useFormScanJobs('document', patientId ? { patientId } : { path: here });
  const mounted = useRef(true);
  const unwatch = useRef<() => void>(() => {});
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; unwatch.current(); }; }, []);

  // Pages taken but not yet sent are kept on the device as they are taken: a
  // phone short of memory may reload the app while the camera is open, and the
  // pages then come back (16 Dec 2026). The address carries ?scanDraft= so the
  // reloaded page reopens this scanner.
  const draftKey = documentDraftKey(patientId, here);
  const [, setParams] = useSearchParams();
  const [restored, setRestored] = useState(0);
  const draftLoaded = useRef(false);
  useEffect(() => {
    if (initialJobId) { draftLoaded.current = true; return; }
    let live = true;
    void loadPageDraft(draftKey).then(({ pages: kept }) => {
      if (live && kept.length) {
        setQueue((q) => (q.length ? q : kept.map((c) => ({ id: c.id, dataUrl: c.dataUrl, captured: c }))));
        setRestored(kept.length);
      }
    }).finally(() => { draftLoaded.current = true; });
    return () => { live = false; };
  }, [draftKey, initialJobId]);
  useEffect(() => {
    if (!draftLoaded.current) return;
    const kept = queue.map((q) => q.captured).filter((c): c is CapturedPhoto => !!c);
    void savePageDraft(draftKey, kept);
    const want = kept.length ? (patientId || '1') : null;
    setParams((prev) => {
      if ((prev.get(SCAN_DRAFT_PARAM) ?? null) === want) return prev;
      const next = new URLSearchParams(prev);
      if (want) next.set(SCAN_DRAFT_PARAM, want); else next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
  }, [queue, draftKey, patientId, setParams]);

  /** Closing the scanner on purpose drops the unsent pages (it asks first when there are any). */
  const closeScanner = useCallback(() => {
    void clearPageDraft(draftKey);
    setParams((prev) => {
      if (!prev.has(SCAN_DRAFT_PARAM)) return prev;
      const next = new URLSearchParams(prev);
      next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
    onClose();
  }, [draftKey, setParams, onClose]);

  /** Closing drops the pages not yet sent: ask first (a slip of the thumb would lose them). */
  const askThenClose = (close: () => void) => {
    if (queue.length && !window.confirm(`Discard the ${queue.length} page${queue.length === 1 ? '' : 's'} you took? They have not been saved or read yet.`)) return;
    close();
  };

  /** Stage one or more images (data URLs) for later batch scanning, compressed now (less memory, kept on the device). */
  const enqueue = useCallback(async (dataUrls: string[]) => {
    const items: QueuedImage[] = [];
    for (const dataUrl of dataUrls.filter(Boolean)) {
      try {
        const c = await captureDataUrl(dataUrl);
        items.push({ id: c.id, dataUrl: c.dataUrl, captured: c });
      } catch { /* not an image: left out */ }
    }
    if (items.length && mounted.current) setQueue((prev) => [...prev, ...items]);
    else if (!items.length && dataUrls.length) toast.error('That is not an image.');
  }, []);

  const handleCamera = async () => {
    try {
      const dataUrl = await captureFromCamera();
      if (dataUrl) await enqueue([dataUrl]);
    } catch {
      toast.error('Camera unavailable on this device.');
    }
  };

  const handleGallery = async () => {
    try {
      const dataUrls = await selectFromGalleryMultiple();
      await enqueue(dataUrls);
    } catch {
      /* user cancelled */
    }
  };

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const dataUrls = await Promise.all(
      files.map(
        (file) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          })
      )
    );
    await enqueue(dataUrls);
    e.target.value = '';
  };

  const removeQueued = (id: string) => {
    setQueue((prev) => prev.filter((q) => q.id !== id));
  };

  /** What Claude read → the pages' text, the type and the fields (until the user edits them). */
  const fill = useCallback((read: DocumentFields) => {
    setPages((prev) => {
      const next = pagesWithRead(prev, read);
      if (!autoApplied) {
        const combined = next.map((p) => p.ocrText).filter(Boolean).join('\n\n');
        setFullText(combined);
        setDocType(classifyDocument(combined));
        setFields(extractFields(combined));
      }
      return next;
    });
    const failed = read.pages.filter((p) => p.error).length;
    if (failed) toast(`${read.pages.length - failed} page${read.pages.length - failed === 1 ? '' : 's'} read, ${failed} could not be read — add the text by hand.`, { icon: '⚠️' });
  }, [autoApplied]);

  /**
   * Save every staged page and a scan job on this device FIRST (offline-first
   * scan queue), then read them with Claude now, or later in the background.
   * Nothing is read on the device (no on-device OCR fallback).
   */
  const processQueue = useCallback(async () => {
    if (queue.length === 0 || busy) return;
    if (!user) { toast.error('Sign in to scan'); return; }
    const items = [...queue];
    setBusy(true);
    setDeferred(null);
    try {
      const captured: CapturedPhoto[] = [];
      for (const item of items) {
        try { captured.push(item.captured ?? await captureDataUrl(item.dataUrl)); } catch { /* not an image: left out */ }
      }
      if (!captured.length) { toast.error('Those files are not images.'); return; }
      const patient = patientId ? (await db.patients.get(patientId)) ?? null : null;
      const job = await enqueueScan({
        target: 'document',
        label: captured.length > 1 ? `Document, ${captured.length} pages` : 'Document',
        documentType: 'document',
        patient: patientId
          ? (patient ?? { id: patientId, firstName: patientName || '', lastName: '', hospitalNumber: '', hospitalId: hospitalId ?? '', registeredHospitalId: hospitalId ?? '' })
          : null,
        returnPath: documentScanReturnPath({ patientId, admissionId, encounterId, wardRoundId }, here),
        pages: captured,
        user,
        photoKind: 'document',
        caption: 'Document, scanned for reading',
      });
      if (!mounted.current) return;
      setQueue([]);
      setJobIds((ids) => [...ids, job.id]);
      setPages((prev) => [...prev, ...captured.map((c) => ({ id: c.id, imageDataUrl: c.dataUrl, ocrText: '' }))]);
      unwatch.current = watchScanJob(job.id);
      const after = await runScanJob(job.id);
      unwatch.current();
      if (!mounted.current) return; // closed while reading: the toast announces it
      if (after?.status === 'ready' && after.fields) {
        fill(after.fields as DocumentFields);
        toast.success(`${captured.length} page${captured.length === 1 ? '' : 's'} read by Claude. Check the text before saving.`);
        return;
      }
      setDeferred({ reason: after?.lastError ?? null, failed: after?.status === 'failed' });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The pages could not be saved');
    } finally {
      if (mounted.current) { unwatch.current(); setBusy(false); }
    }
  }, [queue, busy, user, patientId, patientName, hospitalId, admissionId, encounterId, wardRoundId, here, fill]);

  /** Open a scan that has been read: its pages back, the text filled to check. */
  const reviewJob = useCallback(async (job: ScanJob) => {
    const stored = await loadJobPages(job);
    if (!mounted.current) return;
    if (!stored.length) { toast.error('The scanned pages are not on this device yet. Try again after the next sync.'); return; }
    setQueue([]);
    setDeferred(null);
    setAutoApplied(false);
    setJobIds([job.id]);
    setCtx(documentScanContext(job.returnPath));
    setPages(pagesWithRead(stored.map((p) => ({ id: p.id, imageDataUrl: p.dataUrl, ocrText: '' })), job.fields as DocumentFields | null));
    const read = job.fields as DocumentFields | null;
    const combined = read?.text ?? '';
    setFullText(combined);
    setDocType(read?.documentType ?? classifyDocument(combined));
    setFields(read?.extractedFields ?? extractFields(combined));
  }, []);

  useEffect(() => {
    if (!initialJobId) return;
    void db.scanJobs.get(initialJobId).then((j) => {
      if (j && j.status === 'ready' && j.target === 'document' && (!patientId || j.patientId === patientId)) void reviewJob(j);
    });
  }, [initialJobId, patientId, reviewJob]);

  const removePage = (id: string) => {
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== id);
      const combined = next.map((p) => p.ocrText).join('\n\n');
      setFullText(combined);
      return next;
    });
  };

  const updateField = (idx: number, value: string) => {
    setAutoApplied(true);
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, value } : f)));
  };

  const canSave = pages.length > 0 && !busy && !saving;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const now = new Date();
      const pdfDataUrl = await buildPdf(
        title || DOCUMENT_TYPE_LABELS[docType],
        pages,
        fields,
        fullText
      );
      const doc: ScannedDocument = {
        id: uuidv4(),
        patientId,
        patientName,
        hospitalId,
        wardRoundId: wardRoundId ?? ctx.wardRoundId,
        encounterId: encounterId ?? ctx.encounterId,
        admissionId: admissionId ?? ctx.admissionId,
        documentType: docType,
        title: title || DOCUMENT_TYPE_LABELS[docType],
        pages,
        fullText,
        extractedFields: fields,
        pdfDataUrl,
        createdBy: user?.id || 'unknown',
        createdByName: user ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() : undefined,
        createdAt: now,
        updatedAt: now,
      };
      await db.scannedDocuments.add(doc);
      void syncRecord('scannedDocuments', doc as unknown as Record<string, unknown>);
      // The clinician confirmed the text (read by Claude, or typed): the scans are applied.
      if (user) for (const id of jobIds) await markScanJobApplied(id, user);
      toast.success('Document saved and attached.');
      onSaved?.(doc);
      closeScanner();
    } catch (e) {
      console.error('[DocumentScanner] save failed', e);
      toast.error('Failed to save document.');
    } finally {
      setSaving(false);
    }
  };

  /** On-device OCR's confidence, for pages that have one (Claude gives none). */
  const avgConfidence = useMemo(() => {
    const scored = pages.filter((p) => typeof p.confidence === 'number');
    return scored.length ? Math.round(scored.reduce((s, p) => s + (p.confidence as number), 0) / scored.length) : null;
  }, [pages]);

  // Captured pages are unsaved work: Escape keeps them, and no backdrop close (as before).
  return (
    <Sheet onClose={closeScanner} label="Scan document" size="3xl" scroll="content" className="h-[92vh] max-h-[92vh] sm:h-[88vh] sm:max-h-[88vh]" zClassName="z-[70]" closeOnBackdrop={false} hasUnsavedInput={pages.length > 0 || queue.length > 0 ? true : undefined}>
      {close => (
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-gray-200 px-4 py-3">
          <ScanLine className="text-indigo-600" size={20} />
          <div className="flex-1">
            <h2 className="text-sm font-semibold text-gray-900">Scan document</h2>
            <p className="text-xs text-gray-500">
              {patientName ? `For ${patientName} · ` : ''}Add the pages in order, then save and read with Claude — auto-classified
            </p>
          </div>
          <button
            onClick={() => askThenClose(close)}
            className="rounded-lg p-2 hover:bg-gray-100" title="Close">
            <X size={18} />
          </button>
        </div>

        {/* Capture actions */}
        <div className="flex flex-wrap gap-2 border-b border-gray-100 px-4 py-3">
          <button
            onClick={handleCamera}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Camera size={16} /> Camera
          </button>
          <button
            onClick={handleGallery}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <ImagePlus size={16} /> Gallery
          </button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <Upload size={16} /> Files
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleFiles}
              disabled={busy}
            />
          </label>
          {queue.length > 0 && (
            <button
              onClick={processQueue}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ScanSearch size={16} />}
              Save and read with Claude ({queue.length})
            </button>
          )}
          {busy && (
            <span className="inline-flex items-center gap-2 text-sm text-indigo-600">
              <Loader2 size={16} className="animate-spin" />
              Saved on this device. Claude is reading…
            </span>
          )}
          {pages.length > 0 && !busy && (
            <span className="ml-auto self-center text-xs text-gray-500">
              {pages.length} page{pages.length > 1 ? 's' : ''}{avgConfidence !== null ? ` · avg ${avgConfidence}%` : ''}
            </span>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {pages.length === 0 && queue.length === 0 && (
            <EarlierScans jobs={earlier} onReview={(j) => void reviewJob(j)} />
          )}
          {deferred && (
            <div className="mb-3">
              <SavedOnDevice reason={deferred.reason} failed={deferred.failed} onClose={close}
                extra={<button type="button" className="px-3 py-1.5 rounded-lg border text-sm" onClick={() => setDeferred(null)}>Type the text instead</button>} />
            </div>
          )}
          {pages.length === 0 && queue.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-gray-400">
              <FileText size={40} />
              <p className="mt-3 max-w-xs text-sm">
                Add multiple pages from the camera, gallery or files, then tap
                <span className="font-medium"> Save and read with Claude</span>. The pages are saved on
                this device first; Claude reads each page (now, or when the network returns), then
                the document is classified and its fields detected. Check the text before saving.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Staged (pending) images — not yet scanned */}
              {queue.length > 0 && (
                <div className="rounded-lg border border-dashed border-indigo-200 bg-indigo-50/50 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                      Staged for scanning ({queue.length})
                    </h3>
                    <button
                      onClick={() => setQueue([])}
                      disabled={busy}
                      className="text-xs text-gray-500 hover:text-gray-700 disabled:opacity-50"
                    >
                      Clear all
                    </button>
                  </div>
                  {restored > 0 && (
                    <p className="mb-2 rounded-lg bg-emerald-50 px-2 py-1 text-xs text-emerald-800" data-testid="scan-draft-restored">
                      {restored} page{restored === 1 ? '' : 's'} you took earlier {restored === 1 ? 'was' : 'were'} kept on this device. Add more, or save and read.
                    </p>
                  )}
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {queue.map((q, i) => (
                      <div key={q.id} className="relative flex-shrink-0">
                        <img
                          src={q.dataUrl}
                          alt={`Staged ${i + 1}`}
                          className="h-24 w-20 rounded-lg border border-indigo-200 object-cover opacity-90"
                        />
                        <button
                          onClick={() => removeQueued(q.id)}
                          disabled={busy}
                          className="absolute -right-1 -top-1 rounded-full bg-red-500 p-0.5 text-white disabled:opacity-50"
                          title="Remove"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {pages.length > 0 && (
              <>
              {/* Page thumbnails */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {pages.map((p, i) => (
                  <div key={p.id} className="relative flex-shrink-0">
                    <img
                      src={p.imageDataUrl}
                      alt={`Page ${i + 1}`}
                      className="h-24 w-20 rounded-lg border border-gray-200 object-cover"
                    />
                    <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">
                      {i + 1}
                    </span>
                    <button
                      onClick={() => removePage(p.id)}
                      className="absolute -right-1 -top-1 rounded-full bg-red-500 p-0.5 text-white"
                      title="Remove page"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Metadata */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700">Title</label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={DOCUMENT_TYPE_LABELS[docType]}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700">
                    Document type <span className="text-indigo-500">(auto)</span>
                  </label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as ScannedDocumentType)}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    {Object.entries(DOCUMENT_TYPE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Detected fields */}
              {fields.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Detected fields (editable)
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {fields.map((f, idx) => (
                      <div key={f.key} className="flex items-center gap-2">
                        <span className="w-28 flex-shrink-0 text-xs text-gray-500">{f.label}</span>
                        <input
                          value={f.value}
                          onChange={(e) => updateField(idx, e.target.value)}
                          className="w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Full text */}
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  Extracted text (edit before saving)
                </label>
                <textarea
                  value={fullText}
                  onChange={(e) => {
                    setAutoApplied(true);
                    setFullText(e.target.value);
                  }}
                  rows={6}
                  className="w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 border-t border-gray-200 px-4 py-3">
          <button
            onClick={() => askThenClose(close)}
            className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={!canSave}
            className="ml-auto inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Save &amp; attach
          </button>
        </div>
      </div>
      )}
    </Sheet>
  );
}
