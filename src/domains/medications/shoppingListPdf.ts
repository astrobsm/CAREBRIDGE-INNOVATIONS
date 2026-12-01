/**
 * The purchase list for an out-of-hospital pharmacy as a one-page PDF (more
 * pages if needed): a Medicines section (one line per medicine with dose,
 * directions and quantity) and, when there are any, a Consumables section
 * (one line per item with size and quantity). And a share helper: the phone's
 * share sheet with the PDF attached (WhatsApp and others), else download the
 * PDF and open WhatsApp with the list as text.
 */
import { format } from 'date-fns';
import { addBrandedFooter, checkNewPage, createBrandedPDF, type PDFPatientInfo } from '../../utils/pdfUtils';
import { shoppingText, type ShoppingItem } from './shoppingList';
import { consumableText, purchaseText, type PurchaseConsumable } from '../consumables/purchaseList';

export interface ShoppingPdfInput {
  items: ShoppingItem[];
  /** Consumables to buy (the patient's open requests); leave out for medicines only. */
  consumables?: PurchaseConsumable[];
  patient: PDFPatientInfo;
  hospitalName: string;
  prescribers: string[];
  /** Who requested the consumables. */
  requesters?: string[];
  date?: Date;
}

const hasConsumables = (i: ShoppingPdfInput) => (i.consumables?.length ?? 0) > 0;

const fileName = (i: ShoppingPdfInput) =>
  `${hasConsumables(i) ? 'Purchase_list' : 'Medicines'}_${(i.patient.name || 'Patient').replace(/[^A-Za-z0-9]+/g, '_')}_${format(i.date ?? new Date(), 'yyyy-MM-dd')}.pdf`;

const titleOf = (i: ShoppingPdfInput) =>
  !hasConsumables(i) ? 'MEDICINES TO BUY' : i.items.length ? 'MEDICINES AND CONSUMABLES TO BUY' : 'CONSUMABLES TO BUY';

export function buildShoppingPdf(i: ShoppingPdfInput) {
  const date = i.date ?? new Date();
  const { doc, yPos } = createBrandedPDF(
    { title: titleOf(i), subtitle: format(date, 'd MMMM yyyy'), hospitalName: i.hospitalName },
    i.patient,
  );
  let y = yPos + 4;
  const left = 15, width = doc.internal.pageSize.getWidth() - 30;
  const lines = (texts: string[]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    texts.forEach(line => {
      const wrapped = doc.splitTextToSize(line, width) as string[];
      y = checkNewPage(doc, y, wrapped.length * 6 + 4);
      doc.text(wrapped, left, y);
      y += wrapped.length * 6 + 3;
    });
  };
  const heading = (text: string) => {
    y = checkNewPage(doc, y + 2, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(text, left, y);
    y += 7;
  };
  if (hasConsumables(i)) {
    if (i.items.length) { heading('Medicines'); lines(shoppingText(i.items)); }
    heading('Consumables');
    lines(consumableText(i.consumables!));
  } else {
    lines(shoppingText(i.items));
    if (!i.items.length) { doc.text('No current medicines.', left, y); y += 8; }
  }
  y = checkNewPage(doc, y + 4, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  if (i.prescribers.length && i.items.length) { doc.text(`Prescribed by: ${i.prescribers.join(', ')}`, left, y); y += 5; }
  if (i.requesters?.length && hasConsumables(i)) { doc.text(`Consumables requested by: ${i.requesters.join(', ')}`, left, y); y += 5; }
  doc.text(i.items.length
    ? 'Take each medicine as your doctor directed. Bring this list and the medicines to your next visit.'
    : 'Bring this list and the items to the ward or clinic.', left, y);
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); addBrandedFooter(doc, p, pages); }
  return doc;
}

export function downloadShoppingPdf(i: ShoppingPdfInput): void {
  buildShoppingPdf(i).save(fileName(i));
}

/** The list as plain text, for WhatsApp / SMS. */
export function shareText(i: ShoppingPdfInput): string {
  const what = hasConsumables(i) ? (i.items.length ? 'Medicines and consumables' : 'Consumables') : 'Medicines';
  const body = hasConsumables(i) ? purchaseText(i.items, i.consumables!) : shoppingText(i.items);
  return [`${what} for ${i.patient.name} (${format(i.date ?? new Date(), 'd MMM yyyy')}):`, ...body].join('\n');
}

/** Share the PDF (phone share sheet); otherwise download it and open WhatsApp with the list as text. */
export async function shareShoppingPdf(i: ShoppingPdfInput): Promise<'shared' | 'whatsapp'> {
  const doc = buildShoppingPdf(i);
  const text = shareText(i);
  const file = new File([doc.output('blob')], fileName(i), { type: 'application/pdf' });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ title: hasConsumables(i) ? 'Purchase list' : 'Medicines to buy', text, files: [file] });
      return 'shared';
    } catch {
      // cancelled or refused: fall through
    }
  }
  doc.save(fileName(i));
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return 'whatsapp';
}
