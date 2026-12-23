/**
 * The teleconsultation report as an A4 PDF: the same sections and tables as
 * the Report tab (report.ts), in the receipt PDF's style (jsPDF loaded on
 * demand, Helvetica, the naira sign printed as "NGN").
 */
import type { jsPDF as JsPdf } from 'jspdf';
import { pdfSafe } from '../../home-care/signedCopyPdf';
import { lagosDateTime } from '../timezone';
import { periodText, reportFileName, reportSections, reportTables, type TeleReport } from './report';

const M = 16;
const TEAL: [number, number, number] = [15, 94, 89];

export interface ReportPdfMeta { practiceName: string; clinicianName?: string | null }

export async function renderReportPdf(r: TeleReport, meta: ReportPdfMeta): Promise<JsPdf> {
  const mod = await import('jspdf');
  const Ctor = (mod.jsPDF ?? (mod as unknown as { default: typeof mod.jsPDF }).default);
  const doc = new Ctor({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const inner = W - M * 2;
  const bottom = H - 16;
  let y = 0;
  const room = (h: number) => { if (y + h > bottom) { doc.addPage(); y = M; } };

  doc.setFillColor(...TEAL);
  doc.rect(0, 0, W, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(pdfSafe(meta.practiceName || 'AstroHEALTH'), M, 11);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text('Video consultations report', M, 19);

  doc.setTextColor(20, 20, 20);
  y = 36;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  doc.text(pdfSafe(periodText(r.from, r.to)), M, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  y += 5.5;
  doc.text(pdfSafe(`${meta.clinicianName ? `Clinician: ${meta.clinicianName}` : 'All clinicians'}  |  Nigeria time  |  Made ${lagosDateTime(r.generated_at)}`), M, y);
  y += 4.5;
  doc.setTextColor(90, 90, 90);
  doc.text(pdfSafe('Practice bookings are left out. No patient names or phone numbers are printed.'), M, y);
  y += 6;

  const heading = (t: string) => {
    room(12);
    y += 3;
    doc.setTextColor(...TEAL); doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    doc.text(pdfSafe(t), M, y);
    y += 2;
    doc.setDrawColor(...TEAL); doc.setLineWidth(0.4); doc.line(M, y, W - M, y);
    y += 4.5;
    doc.setTextColor(20, 20, 20);
  };

  for (const s of reportSections(r)) {
    heading(s.title);
    doc.setFontSize(9.5);
    for (const [label, value] of s.rows) {
      room(5.2);
      doc.setFont('helvetica', 'normal');
      doc.text(pdfSafe(label), M + (label.startsWith('  ') ? 4 : 0), y);
      doc.setFont('helvetica', 'bold');
      doc.text(pdfSafe(value), W - M, y, { align: 'right' });
      y += 5.2;
    }
  }

  for (const t of reportTables(r)) {
    heading(t.title);
    doc.setFontSize(9);
    if (!t.rows.length) {
      room(5.2);
      doc.setFont('helvetica', 'italic'); doc.setTextColor(90, 90, 90);
      doc.text(pdfSafe(t.empty), M, y);
      doc.setTextColor(20, 20, 20);
      y += 5.2;
      continue;
    }
    // First column takes what is left; the others are right-aligned money or dates.
    const rest = t.head.length - 1;
    const colW = Math.min(34, (inner * 0.6) / rest);
    const firstW = inner - colW * rest;
    const xs = [M, ...Array.from({ length: rest }, (_, i) => M + firstW + colW * (i + 1))];
    const row = (cells: string[], bold: boolean) => {
      const first = doc.splitTextToSize(pdfSafe(cells[0]), firstW - 3) as string[];
      const h = Math.max(1, first.length) * 4.4 + 1;
      room(h);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.text(first, xs[0], y);
      cells.slice(1).forEach((c, i) => doc.text(pdfSafe(c), xs[i + 1], y, { align: 'right' }));
      y += h;
    };
    row(t.head, true);
    for (const cells of t.rows) row(cells, false);
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(130, 130, 130);
    doc.text(pdfSafe(`${meta.practiceName || 'AstroHEALTH'} - video consultations report - page ${p} of ${pages}`), W / 2, H - 8, { align: 'center' });
  }
  return doc;
}

export async function downloadReportPdf(r: TeleReport, meta: ReportPdfMeta): Promise<void> {
  (await renderReportPdf(r, meta)).save(reportFileName(r));
}
