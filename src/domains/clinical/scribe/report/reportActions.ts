/**
 * Sending and keeping the scribe's documents.
 *
 *  - Download: the PDF.
 *  - WhatsApp: the app's shared helper (Web Share with the file on phones,
 *    else a wa.me link to the addressee's number).
 *  - Email: the app cannot send email itself. Where the browser can share a
 *    file (phones), the PDF goes through the share sheet; otherwise a mailto:
 *    link opens with the subject and the letter text, the PDF is downloaded,
 *    and the user is told to attach it.
 *  - Save to patient record: the patient's existing document store
 *    (db.scannedDocuments — synced to scanned_documents, shown in the
 *    patient's Documents panel), as the surgery workflow stores its
 *    generated PDFs. No schema change.
 */
import type jsPDF from 'jspdf';
import { v4 as uuidv4 } from 'uuid';
import toast from 'react-hot-toast';
import { db } from '../../../../database';
import { syncRecord } from '../../../../services/cloudSyncService';
import { sharePDFOnWhatsApp } from '../../../../utils/whatsappShareUtils';
import type { ScannedDocument } from '../../../../types';

/** extractedFields key marking a document written by the Medical Scribe. */
export const SCRIBE_REPORT_FIELD = 'medicalScribeReport';

export interface ReportDocumentArgs {
  id: string;
  kind: 'case_summary' | 'letter';
  title: string;
  text: string;
  pdfDataUrl: string;
  patient: { id: string; name?: string; hospitalId?: string };
  user: { id: string; name?: string };
  engine: 'app' | 'claude';
  recipient?: string;
  fileName: string;
  now: Date;
}

/** The ScannedDocument row for a scribe PDF. Pure. */
export function buildReportDocument(a: ReportDocumentArgs): ScannedDocument {
  return {
    id: a.id,
    patientId: a.patient.id,
    patientName: a.patient.name,
    hospitalId: a.patient.hospitalId,
    documentType: a.kind === 'letter' ? 'referral_letter' : 'other',
    title: a.title,
    pages: [],
    fullText: a.text.slice(0, 20000),
    extractedFields: [
      { key: SCRIBE_REPORT_FIELD, label: 'Medical Scribe', value: a.kind },
      { key: 'engine', label: 'Prepared with', value: a.engine === 'claude' ? 'Assisted (reviewed by the clinician)' : 'App rules' },
      ...(a.recipient ? [{ key: 'recipient', label: 'Addressed to', value: a.recipient }] : []),
      { key: 'fileName', label: 'File', value: a.fileName },
    ],
    pdfDataUrl: a.pdfDataUrl,
    createdBy: a.user.id,
    createdByName: a.user.name,
    createdAt: a.now,
    updatedAt: a.now,
  };
}

export async function saveReportToRecord(doc: jsPDF, args: Omit<ReportDocumentArgs, 'id' | 'pdfDataUrl'>): Promise<ScannedDocument> {
  const row = buildReportDocument({ ...args, id: uuidv4(), pdfDataUrl: doc.output('datauristring') });
  await db.scannedDocuments.add(row);
  void syncRecord('scannedDocuments', row as unknown as Record<string, unknown>);
  return row;
}

export const pdfBlob = (doc: jsPDF) => doc.output('blob') as Blob;

/** WhatsApp wants an international number without "+": 0803… → 234803… */
export function whatsappNumber(phone?: string): string | undefined {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  if (!d) return undefined;
  if (d.startsWith('+')) return d.slice(1);
  if (/^0\d{10}$/.test(d)) return `234${d.slice(1)}`;
  return d;
}

export async function shareOnWhatsApp(doc: jsPDF, fileName: string, phone?: string): Promise<void> {
  const n = whatsappNumber(phone);
  // Without a file-sharing browser the helper opens WhatsApp without the file: download it so it can be attached.
  if (!(typeof navigator !== 'undefined' && 'canShare' in navigator)) doc.save(fileName);
  await sharePDFOnWhatsApp(pdfBlob(doc), fileName, n);
}

/** mailto: link with subject and body; the body is trimmed to keep the URL within what mail apps accept. */
export function mailtoHref(to: string, subject: string, body: string, max = 1800): string {
  const text = body.length > max ? `${body.slice(0, max)}…\n\n[Letter shortened — the full letter is in the attached PDF.]` : body;
  return `mailto:${encodeURIComponent(to || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}

export async function shareByEmail(doc: jsPDF, fileName: string, opts: { to?: string; subject: string; text: string }): Promise<'shared' | 'mailto'> {
  const file = new File([pdfBlob(doc)], fileName, { type: 'application/pdf' });
  const data = { files: [file], title: opts.subject, text: `${opts.subject}${opts.to ? `\nTo: ${opts.to}` : ''}` };
  if (typeof navigator !== 'undefined' && navigator.canShare?.(data) && navigator.share) {
    try { await navigator.share(data); return 'shared'; } catch (e) { if ((e as Error)?.name === 'AbortError') return 'shared'; }
  }
  doc.save(fileName);
  window.location.href = mailtoHref(opts.to || '', opts.subject, opts.text);
  toast(`Your email app is opening with the letter text. Attach the downloaded PDF (${fileName}) before sending.`, { duration: 8000, icon: '📎' });
  return 'mailto';
}
