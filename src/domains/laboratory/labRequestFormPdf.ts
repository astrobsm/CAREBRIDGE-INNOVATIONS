/**
 * The laboratory request form as a PDF: one form for one request, all its
 * tests, addressed to the chosen laboratory. Download, print, or share (the
 * phone's share sheet with the PDF attached, else download it and open
 * WhatsApp with the request as text). The text comes from labRequestForm.ts.
 */
import { addBrandedFooter, checkNewPage, createBrandedPDF } from '../../utils/pdfUtils';
import {
  detailRows, labRequestFileName, labRequestShareText, priorityBanner, testLines, type LabRequestFormInput,
} from './labRequestForm';

export function buildLabRequestPdf(i: LabRequestFormInput) {
  const { doc, yPos } = createBrandedPDF({ title: 'LABORATORY REQUEST FORM', hospitalName: i.hospitalName });
  const pageWidth = doc.internal.pageSize.getWidth();
  const left = 15, width = pageWidth - 30;
  let y = yPos + 2;

  // To: the laboratory
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const to = doc.splitTextToSize(`To: ${i.laboratory}`, width) as string[];
  doc.text(to, left, y);
  y += to.length * 6 + 3;

  // Urgent / STAT banner
  const banner = priorityBanner(i.priority);
  if (banner) {
    doc.setFillColor(i.priority === 'stat' ? 185 : 194, i.priority === 'stat' ? 28 : 65, i.priority === 'stat' ? 28 : 12);
    doc.rect(left, y - 1, width, 10, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.text(banner, pageWidth / 2, y + 6, { align: 'center' });
    doc.setTextColor(0, 0, 0);
    y += 14;
  }

  // Patient and request details, two columns
  doc.setFontSize(10.5);
  const rows = detailRows(i);
  const colW = width / 2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  const boxTop = y - 1;
  y += 5;
  for (let r = 0; r < rows.length; r += 2) {
    [rows[r], rows[r + 1]].forEach((row, c) => {
      if (!row) return;
      const x = left + 3 + c * colW;
      doc.setFont('helvetica', 'bold');
      doc.text(`${row[0]}:`, x, y);
      const lw = doc.getTextWidth(`${row[0]}: `);
      doc.setFont('helvetica', 'normal');
      doc.text(doc.splitTextToSize(row[1], colW - lw - 6)[0] as string, x + lw, y);
    });
    y += 6.5;
  }
  doc.rect(left, boxTop, width, y - boxTop - 2.5);
  y += 4;

  const heading = (text: string) => {
    y = checkNewPage(doc, y + 2, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(text, left, y);
    y += 7;
  };
  const para = (texts: string[], size = 11) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    texts.forEach(line => {
      const wrapped = doc.splitTextToSize(line, width) as string[];
      y = checkNewPage(doc, y, wrapped.length * 6 + 4);
      doc.text(wrapped, left, y);
      y += wrapped.length * 5.5 + 2.5;
    });
  };

  heading('Clinical information');
  // One paragraph per line: the case first, then the reasons for the tests.
  para((i.clinicalInfo?.trim() || 'Not given.').split('\n').map(l => l.trim()).filter(Boolean));
  if (i.fasting) { doc.setFont('helvetica', 'bold'); doc.text('Fasting sample required.', left, y); y += 7; }

  heading(`Tests requested (${i.tests.length})`);
  para(testLines(i.tests));

  // Requesting doctor and signature
  y = checkNewPage(doc, y + 6, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`Requesting doctor: ${i.requestedBy || ''}`, left, y);
  y += 12;
  doc.text('Signature: ______________________________', left, y);
  doc.text('Date: ________________', left + width - 55, y);
  y += 12;

  // For the laboratory
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  doc.text('For laboratory use: specimen received by ______________________   Date / time ______________', left, y);

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); addBrandedFooter(doc, p, pages, 'Valid when signed by the requesting doctor.'); }
  return doc;
}

export function downloadLabRequestPdf(i: LabRequestFormInput): void {
  buildLabRequestPdf(i).save(labRequestFileName(i));
}

/** Open the PDF with the print dialog; if the browser blocks the new tab, download it instead. */
export function printLabRequestPdf(i: LabRequestFormInput): 'printed' | 'downloaded' {
  const doc = buildLabRequestPdf(i);
  doc.autoPrint();
  const url = doc.output('bloburl') as unknown as string;
  const w = window.open(url, '_blank');
  if (w) return 'printed';
  doc.save(labRequestFileName(i));
  return 'downloaded';
}

/** Share the PDF (phone share sheet); otherwise download it and open WhatsApp with the request as text. */
export async function shareLabRequestPdf(i: LabRequestFormInput): Promise<'shared' | 'whatsapp'> {
  const doc = buildLabRequestPdf(i);
  const text = labRequestShareText(i);
  const file = new File([doc.output('blob')], labRequestFileName(i), { type: 'application/pdf' });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ title: 'Laboratory request', text, files: [file] });
      return 'shared';
    } catch {
      // cancelled or refused: fall through
    }
  }
  doc.save(labRequestFileName(i));
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return 'whatsapp';
}
