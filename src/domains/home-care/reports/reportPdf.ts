/**
 * The weekly report as a letter-headed PDF (the plan PDF's pattern), with the
 * visit photos the clinician ticked (two to a row, after the text).
 */
import type jsPDF from 'jspdf';
import { format } from 'date-fns';
import { addBrandedFooter, addBrandedHeader, addSectionTitle, checkNewPage } from '../../../utils/pdfUtils';
import { PDF_MARGINS } from '../../../utils/pdfConfig';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import { bullets, paragraph } from '../../surgery/utils/surgicalDocumentGenerator';
import { dayLabel } from '../visits/schedule';
import type { ReportContent } from './reportTypes';

const pdfText = (s: string) => s.replace(/₦/g, 'NGN ').replace(/[→]/g, '->').replace(/[✓]/g, '[x]').replace(/[–—]/g, '-').replace(/²/g, '2').replace(/[•]/g, '-');

/** A photo to print: base64 image, its size in pixels when known, and its label. */
export interface ReportPdfPhoto { mime: string; data: string; width?: number | null; height?: number | null; label: string }

/** The printed size (mm) of a photo in a column `colW` wide, at most `maxH` tall, keeping its shape. */
export function photoBox(width: number | null | undefined, height: number | null | undefined, colW: number, maxH: number): { w: number; h: number } {
  const ratio = width && height && width > 0 && height > 0 ? height / width : 0.75;
  let w = colW;
  let h = w * ratio;
  if (h > maxH) { h = maxH; w = h / ratio; }
  return { w, h };
}

export function renderReportPdf(c: ReportContent, meta: { practiceName: string; patientName: string; period: { start: string; end: string }; now?: Date }, photos: ReportPdfPhoto[] = []): jsPDF {
  const now = meta.now ?? new Date();
  const doc = createSafePDF('p', 'mm', 'a4');
  const w = doc.internal.pageSize.getWidth() - PDF_MARGINS.left * 2;
  const safe = doc as ReturnType<typeof createSafePDF>;
  let y = addBrandedHeader(doc, { title: 'WEEKLY HOME-CARE UPDATE', subtitle: `${pdfText(meta.patientName)} - ${pdfText(dayLabel(meta.period.start))} to ${pdfText(dayLabel(meta.period.end))}`, hospitalName: meta.practiceName || 'AstroHEALTH' });
  y = paragraph(safe, pdfText(c.greeting), y + 2, w) + 3;
  for (const s of c.sections) {
    y = checkNewPage(doc, y, 24);
    y = addSectionTitle(doc, y, pdfText(s.title).toUpperCase()) + 2;
    y = bullets(safe, s.lines.map(pdfText).filter(Boolean), y, w) + 4;
  }
  y = checkNewPage(doc, y, 20);
  for (const l of c.closing.split('\n')) y = paragraph(safe, pdfText(l), y, w) + 1;
  const printable = photos.filter(p => /^image\/(jpeg|png)$/.test(p.mime) && p.data);
  if (printable.length) {
    y = checkNewPage(doc, y + 4, 80);
    y = addSectionTitle(doc, y, 'PHOTOS') + 3;
    const gap = 6;
    const colW = (w - gap) / 2;
    for (let i = 0; i < printable.length; i += 2) {
      const row = printable.slice(i, i + 2).map(p => ({ p, box: photoBox(p.width, p.height, colW, 80) }));
      const rowH = Math.max(...row.map(r => r.box.h)) + 10;
      y = checkNewPage(doc, y, rowH);
      row.forEach(({ p, box }, j) => {
        const x = PDF_MARGINS.left + j * (colW + gap);
        try { doc.addImage(`data:${p.mime};base64,${p.data}`, p.mime === 'image/png' ? 'PNG' : 'JPEG', x, y, box.w, box.h); } catch { /* unreadable image: its caption still prints */ }
        doc.setFontSize(8);
        doc.text(doc.splitTextToSize(pdfText(p.label), colW).slice(0, 2), x, y + box.h + 4);
      });
      y += rowH;
    }
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); addBrandedFooter(doc, p, pages, `Weekly home-care update - ${format(now, 'd MMM yyyy')}`); }
  return doc;
}

export const reportFileName = (patientName: string, periodEnd: string) =>
  `home-care-update-${patientName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${periodEnd}.pdf`;
