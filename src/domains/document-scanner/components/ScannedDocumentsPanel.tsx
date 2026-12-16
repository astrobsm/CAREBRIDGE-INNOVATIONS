/**
 * The patient's "Scanned documents": the documents saved from the document
 * scanner and, on the patient's page (withScanJobs), every scan read by Claude
 * on the offline-first scan queue (lab slips, MDT notes, scanned text,
 * transfusion charts, documents), in ONE section. A document scan read in the
 * background is checked and saved from here (?scanJob=, the toast's Open);
 * the other scans open beside what was read (Open the form to confirm).
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams } from 'react-router-dom';
import { Sheet } from '../../../components/motion';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import {
  FileText,
  X,
  Download,
  Trash2,
  ExternalLink,
  FileScan,
  ScanLine,
} from 'lucide-react';
import { db } from '../../../database';
import type { Patient, ScannedDocument } from '../../../types';
import { DOCUMENT_TYPE_LABELS } from '../utils/documentClassifier';
import { scanJobsForSection } from '../utils/documentScan';
import DocumentScanner from './DocumentScanner';
import { PatientScanJobsList, usePatientScanList } from '../../scan-queue/components/PatientScanJobsSection';
import ScanJobViewer from '../../scan-queue/components/ScanJobViewer';
import type { ScanJob } from '../../scan-queue/records';
import { patientFullName } from '../../../utils/patientName';
import { SCAN_DRAFT_PARAM } from '../../results/slipTrayDraft';

interface Props {
  patientId?: string;
  wardRoundId?: string;
  /** Compact heading style for embedding inside a patient panel. */
  compact?: boolean;
  className?: string;
  /** The patient's page: list the scans read by Claude in the same section, and scan from here. */
  withScanJobs?: boolean;
  patient?: Patient;
}

/** Convert a jsPDF data URI to a Blob URL so browsers open it reliably. */
function pdfToBlobUrl(dataUrl: string): string | null {
  try {
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;
    const bytes = atob(base64);
    const arr = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
    return URL.createObjectURL(new Blob([arr], { type: 'application/pdf' }));
  } catch {
    return null;
  }
}

export default function ScannedDocumentsPanel({
  patientId,
  wardRoundId,
  compact = false,
  className = '',
  withScanJobs = false,
  patient,
}: Props) {
  const [preview, setPreview] = useState<ScannedDocument | null>(null);
  const [viewing, setViewing] = useState<ScanJob | null>(null);
  const [scanner, setScanner] = useState<{ jobId: string | null } | null>(null);
  const [showDiscarded, setShowDiscarded] = useState(false);
  const { jobs, localOnly } = usePatientScanList(patientId, withScanJobs && !!patientId);
  const [params, setParams] = useSearchParams();
  const scanJobParam = withScanJobs ? params.get('scanJob') : null;
  // Pages taken but not yet sent, and the app reloaded (?scanDraft=): reopen the scanner, which brings them back.
  const scanDraftParam = withScanJobs ? params.get(SCAN_DRAFT_PARAM) : null;
  useEffect(() => {
    if (scanDraftParam && patientId && scanDraftParam === patientId) setScanner(s => s ?? { jobId: null });
  }, [scanDraftParam, patientId]);

  // A scan read in the background, opened from the toast or the tray (?scanJob=).
  useEffect(() => {
    if (!scanJobParam) return;
    let live = true;
    void db.scanJobs.get(scanJobParam).then(j => {
      if (!live || !j || j.patientId !== patientId) return;
      if (j.target === 'document' && j.status === 'ready') setScanner({ jobId: j.id });
      else setViewing(j);
    });
    return () => { live = false; };
  }, [scanJobParam, patientId]);

  const clearScanParam = () => {
    if (!params.get('scanJob')) return;
    // Functional: the scanner may have just taken ?scanDraft= off the address too.
    setParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('scanJob');
      next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
  };
  const openJob = (j: ScanJob) => {
    if (j.target === 'document' && j.status === 'ready') setScanner({ jobId: j.id });
    else setViewing(j);
  };

  const docs = useLiveQuery(async () => {
    if (!patientId && !wardRoundId) return [] as ScannedDocument[];
    let list: ScannedDocument[];
    if (wardRoundId) {
      list = await db.scannedDocuments.where('wardRoundId').equals(wardRoundId).toArray();
    } else {
      list = await db.scannedDocuments.where('patientId').equals(patientId!).toArray();
    }
    return list.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [patientId, wardRoundId]);

  const openPdf = (doc: ScannedDocument) => {
    if (!doc.pdfDataUrl) {
      toast.error('No PDF available for this document.');
      return;
    }
    const url = pdfToBlobUrl(doc.pdfDataUrl);
    if (url) {
      window.open(url, '_blank');
      // Revoke shortly after to free memory (tab already loaded it).
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else {
      toast.error('Could not open PDF.');
    }
  };

  const downloadPdf = (doc: ScannedDocument) => {
    if (!doc.pdfDataUrl) return;
    const a = document.createElement('a');
    a.href = doc.pdfDataUrl;
    a.download = `${doc.title || 'scanned-document'}.pdf`;
    a.click();
  };

  const deleteDoc = async (doc: ScannedDocument) => {
    if (!window.confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
    await db.scannedDocuments.delete(doc.id);
    if (preview?.id === doc.id) setPreview(null);
    toast.success('Document deleted.');
  };

  const scans = withScanJobs ? scanJobsForSection(jobs ?? [], docs ?? [], showDiscarded) : { list: [] as ScanJob[], hiddenDiscarded: 0 };
  const count = (docs?.length ?? 0) + scans.list.length;

  // The scanner (here: a new scan, or a document read in the background to check and save) and the scan viewer.
  const overlays = (
    <>
      {scanner && patientId && (
        <DocumentScanner
          key={scanner.jobId ?? 'new'}
          patientId={patientId}
          patientName={patient ? patientFullName(patient) : undefined}
          hospitalId={patient?.hospitalId || patient?.registeredHospitalId}
          initialJobId={scanner.jobId}
          onClose={() => { setScanner(null); clearScanParam(); }}
        />
      )}
      {viewing && <ScanJobViewer job={viewing} localOnly={localOnly(viewing)} onClose={() => { setViewing(null); clearScanParam(); }} />}
    </>
  );
  const scanButton = withScanJobs && patientId && (
    <button type="button" onClick={() => setScanner({ jobId: null })} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50">
      <ScanLine size={14} /> Scan a document
    </button>
  );

  if (count === 0) {
    if (compact) return null;
    return (
      <div className={className} data-testid="scanned-documents-section">
        {withScanJobs && (
          <div className="mb-2 flex items-center gap-2">
            <FileScan size={16} className="text-indigo-600" />
            <h3 className="text-sm font-semibold text-gray-700">Scanned documents (0)</h3>
            {scanButton}
          </div>
        )}
        <div className="rounded-lg border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400">
          No scanned documents yet.{withScanJobs ? ' Documents scanned here, and lab slips, MDT notes, transfusion charts and text read by Claude, appear here from every device.' : ''}
        </div>
        {scans.hiddenDiscarded > 0 && <button type="button" className="mt-1 text-xs text-sky-700" onClick={() => setShowDiscarded(true)}>Show {scans.hiddenDiscarded} discarded</button>}
        {overlays}
      </div>
    );
  }

  return (
    <div className={className} data-testid={withScanJobs ? 'scanned-documents-section' : undefined}>
      <div className="mb-2 flex items-center gap-2">
        <FileScan size={compact ? 14 : 16} className="text-indigo-600" />
        <h3 className={`font-semibold text-gray-700 ${compact ? 'text-xs' : 'text-sm'}`}>
          Scanned documents ({count})
        </h3>
        {scanButton}
      </div>
      {withScanJobs && (
        <div className="mb-1.5">
          <PatientScanJobsList jobs={scans.list} localOnly={localOnly} onOpen={openJob} />
          {scans.hiddenDiscarded > 0 && <button type="button" className="mt-1 text-xs text-sky-700" onClick={() => setShowDiscarded(true)}>Show {scans.hiddenDiscarded} discarded</button>}
        </div>
      )}
      <div className="space-y-1.5">
        {(docs ?? []).map((doc) => (
          <button
            key={doc.id}
            onClick={() => setPreview(doc)}
            className="flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left hover:border-indigo-300 hover:bg-indigo-50/40"
          >
            <FileText size={16} className="flex-shrink-0 text-gray-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-800">{doc.title}</p>
              <p className="text-[11px] text-gray-500">
                {DOCUMENT_TYPE_LABELS[doc.documentType]} ·{' '}
                {format(new Date(doc.createdAt), 'dd MMM yyyy, HH:mm')} · {(doc.pages?.length ?? 0)} page
                {(doc.pages?.length ?? 0) === 1 ? '' : 's'}
              </p>
            </div>
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
              {doc.extractedFields.length} fields
            </span>
          </button>
        ))}
      </div>

      {/* Read-only document preview: may be swiped away. */}
      <Sheet open={!!preview} onClose={() => setPreview(null)} label="Scanned document" size="3xl" scroll="content" className="h-[92vh] max-h-[92vh] sm:h-[88vh] sm:max-h-[88vh]" zClassName="z-[70]" closeOnBackdrop={false} dragToDismiss>
        {() => preview && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center gap-3 border-b border-gray-200 px-4 py-3">
                <FileText className="text-indigo-600" size={20} />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-sm font-semibold text-gray-900">{preview.title}</h2>
                  <p className="text-xs text-gray-500">
                    {DOCUMENT_TYPE_LABELS[preview.documentType]} ·{' '}
                    {format(new Date(preview.createdAt), 'dd MMM yyyy, HH:mm')}
                    {preview.createdByName ? ` · ${preview.createdByName}` : ''}
                  </p>
                </div>
                <button
                  onClick={() => setPreview(null)}
                  className="rounded-lg p-2 hover:bg-gray-100"
                  title="Close"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex flex-wrap gap-2 border-b border-gray-100 px-4 py-2">
                {preview.pdfDataUrl && (
                  <>
                    <button
                      onClick={() => openPdf(preview)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                    >
                      <ExternalLink size={14} /> Open PDF
                    </button>
                    <button
                      onClick={() => downloadPdf(preview)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      <Download size={14} /> Download
                    </button>
                  </>
                )}
                <button
                  onClick={() => deleteDoc(preview)}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-3">
                {/* Pages */}
                {(preview.pages?.length ?? 0) > 0 && (
                  <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
                    {preview.pages.map((p, i) => (
                      <img
                        key={p.id}
                        src={p.imageDataUrl}
                        alt={`Page ${i + 1}`}
                        className="h-40 rounded-lg border border-gray-200 object-contain"
                      />
                    ))}
                  </div>
                )}

                {/* Fields */}
                {preview.extractedFields.length > 0 && (
                  <div className="mb-4">
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Detected fields
                    </h3>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {preview.extractedFields.map((f) => (
                        <div
                          key={f.key}
                          className="flex items-center justify-between rounded-md bg-gray-50 px-3 py-1.5 text-sm"
                        >
                          <span className="text-gray-500">{f.label}</span>
                          <span className="font-medium text-gray-800">{f.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Full text */}
                {preview.fullText.trim() && (
                  <div>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Extracted text
                    </h3>
                    <pre className="whitespace-pre-wrap rounded-lg bg-gray-50 p-3 font-mono text-xs text-gray-700">
                      {preview.fullText}
                    </pre>
                  </div>
                )}
              </div>
            </div>
        )}
      </Sheet>
      {overlays}
    </div>
  );
}
