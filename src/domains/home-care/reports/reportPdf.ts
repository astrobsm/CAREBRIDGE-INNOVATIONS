/**
 * The weekly report as a letter-headed PDF (the plan PDF's pattern).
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

export function renderReportPdf(c: ReportContent, meta: { practiceName: string; patientName: string; period: { start: string; end: string }; now?: Date }): jsPDF {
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
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); addBrandedFooter(doc, p, pages, `Weekly home-care update - ${format(now, 'd MMM yyyy')}`); }
  return doc;
}

export const reportFileName = (patientName: string, periodEnd: string) =>
  `home-care-update-${patientName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${periodEnd}.pdf`;
