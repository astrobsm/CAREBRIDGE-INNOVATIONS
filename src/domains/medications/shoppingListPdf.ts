/**
 * The medicines-to-buy list as a one-page PDF (more pages if needed), and a
 * share helper: the phone's share sheet with the PDF attached (WhatsApp and
 * others), else download the PDF and open WhatsApp with the list as text.
 */
import { format } from 'date-fns';
import { addBrandedFooter, checkNewPage, createBrandedPDF, type PDFPatientInfo } from '../../utils/pdfUtils';
import { shoppingText, type ShoppingItem } from './shoppingList';

export interface ShoppingPdfInput {
  items: ShoppingItem[];
  patient: PDFPatientInfo;
  hospitalName: string;
  prescribers: string[];
  date?: Date;
}

const fileName = (i: ShoppingPdfInput) =>
  `Medicines_${(i.patient.name || 'Patient').replace(/[^A-Za-z0-9]+/g, '_')}_${format(i.date ?? new Date(), 'yyyy-MM-dd')}.pdf`;

export function buildShoppingPdf(i: ShoppingPdfInput) {
  const date = i.date ?? new Date();
  const { doc, yPos } = createBrandedPDF(
    { title: 'MEDICINES TO BUY', subtitle: format(date, 'd MMMM yyyy'), hospitalName: i.hospitalName },
    i.patient,
  );
  let y = yPos + 4;
  const left = 15, width = doc.internal.pageSize.getWidth() - 30;
  doc.setFontSize(11);
  shoppingText(i.items).forEach(line => {
    const wrapped = doc.splitTextToSize(line, width) as string[];
    y = checkNewPage(doc, y, wrapped.length * 6 + 4);
    doc.text(wrapped, left, y);
    y += wrapped.length * 6 + 3;
  });
  if (!i.items.length) { doc.text('No current medicines.', left, y); y += 8; }
  y = checkNewPage(doc, y + 4, 20);
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  if (i.prescribers.length) { doc.text(`Prescribed by: ${i.prescribers.join(', ')}`, left, y); y += 5; }
  doc.text('Take each medicine as your doctor directed. Bring this list and the medicines to your next visit.', left, y);
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); addBrandedFooter(doc, p, pages); }
  return doc;
}

export function downloadShoppingPdf(i: ShoppingPdfInput): void {
  buildShoppingPdf(i).save(fileName(i));
}

/** Share the PDF (phone share sheet); otherwise download it and open WhatsApp with the list as text. */
export async function shareShoppingPdf(i: ShoppingPdfInput): Promise<'shared' | 'whatsapp'> {
  const doc = buildShoppingPdf(i);
  const text = [`Medicines for ${i.patient.name} (${format(i.date ?? new Date(), 'd MMM yyyy')}):`, ...shoppingText(i.items)].join('\n');
  const file = new File([doc.output('blob')], fileName(i), { type: 'application/pdf' });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ title: 'Medicines to buy', text, files: [file] });
      return 'shared';
    } catch {
      // cancelled or refused: fall through
    }
  }
  doc.save(fileName(i));
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return 'whatsapp';
}
