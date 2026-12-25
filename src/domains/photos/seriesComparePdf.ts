/**
 * One-page printable comparison of a patient's photo series (owner request,
 * 25 Dec 2026): the chosen series side by side, oldest on the left, with the
 * date and "n of m" under each photo, so a wound's change can be seen on
 * paper. An internal clinical print, so it carries the patient's name and
 * hospital number (captions never do).
 *
 * Loaded only when "Print comparison" is pressed (jsPDF must never be in the
 * first load).
 */
import type jsPDF from 'jspdf';
import { addBrandedFooter, addBrandedHeader } from '../../utils/pdfUtils';
import { PDF_FONTS, PDF_MARGINS } from '../../utils/pdfConfig';
import { createSafePDF } from '../../utils/pdfTextSafe';
import type { PatientPhoto } from './records';
import { SERIES_COMPARE_MAX, SERIES_PRINT_ROWS, seriesHeading, seriesPhotoLabel, type PhotoSeriesGroup } from './series';

type PrintPhoto = Pick<PatientPhoto, 'dataUrl' | 'thumbDataUrl' | 'takenAt'>;

export interface SeriesComparePdfInput {
  patientName: string;
  hospitalNumber?: string;
  /** Oldest first; at most SERIES_COMPARE_MAX are printed. */
  groups: PhotoSeriesGroup<PrintPhoto>[];
  preparedBy?: string;
  now?: Date;
}

const formatOf = (src: string) => (/^data:image\/png/i.test(src) ? 'PNG' : 'JPEG');

/** Build the one-page comparison (A4 landscape). */
export function buildSeriesComparePdf(input: SeriesComparePdfInput): jsPDF {
  const groups = input.groups.slice(0, SERIES_COMPARE_MAX);
  const doc = createSafePDF('l', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = PDF_MARGINS.left;
  const contentWidth = pageWidth - left - PDF_MARGINS.right;

  const top = addBrandedHeader(doc, {
    title: 'Photo series comparison',
    subtitle: [input.patientName, input.hospitalNumber ? `Hosp. no. ${input.hospitalNumber}` : ''].filter(Boolean).join(' · '),
    hospitalName: 'AstroHEALTH',
  });

  const gap = 5;
  const colWidth = (contentWidth - gap * (Math.max(groups.length, 1) - 1)) / Math.max(groups.length, 1);
  const bottom = pageHeight - PDF_MARGINS.bottom - 12;
  const headingH = 6;
  const labelH = 5;
  const rowH = Math.max(20, (bottom - top - headingH - 4) / SERIES_PRINT_ROWS);
  const boxH = rowH - labelH - 2;
  let more = 0;

  groups.forEach((g, gi) => {
    const x = left + gi * (colWidth + gap);
    doc.setFont(PDF_FONTS.primary, 'bold');
    doc.setFontSize(8.5);
    doc.text(doc.splitTextToSize(seriesHeading(g, gi + 1), colWidth)[0] ?? '', x, top + 3);
    const shown = g.photos.slice(0, SERIES_PRINT_ROWS);
    more += Math.max(0, g.photos.length - shown.length);
    shown.forEach((p, i) => {
      const y = top + headingH + i * rowH;
      const src = p.dataUrl || p.thumbDataUrl;
      let drawn = false;
      if (src) {
        try {
          const props = doc.getImageProperties(src);
          const scale = Math.min(colWidth / props.width, boxH / props.height);
          const w = props.width * scale;
          const h = props.height * scale;
          doc.addImage(src, formatOf(src), x + (colWidth - w) / 2, y + (boxH - h) / 2, w, h);
          drawn = true;
        } catch {
          // A photo that will not decode is named, not allowed to fail the page.
        }
      }
      if (!drawn) {
        doc.setDrawColor(200);
        doc.rect(x, y, colWidth, boxH);
        doc.setFont(PDF_FONTS.primary, 'italic');
        doc.setFontSize(8);
        doc.text('Photo could not be printed', x + 2, y + boxH / 2);
      }
      doc.setFont(PDF_FONTS.primary, 'normal');
      doc.setFontSize(7.5);
      doc.text(seriesPhotoLabel(p.takenAt, i + 1, g.photos.length), x, y + boxH + 3.5);
    });
  });

  const notes = [
    more ? `${more} more photo${more === 1 ? '' : 's'} not printed (the first ${SERIES_PRINT_ROWS} of each series are shown).` : '',
    input.groups.length > SERIES_COMPARE_MAX ? `Only the first ${SERIES_COMPARE_MAX} series are printed.` : '',
  ].filter(Boolean).join(' ');
  if (notes) {
    doc.setFont(PDF_FONTS.primary, 'italic');
    doc.setFontSize(7.5);
    doc.text(notes, left, bottom + 4);
  }

  const when = (input.now ?? new Date()).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  addBrandedFooter(doc, 1, 1, `Internal clinical record, not for sharing${input.preparedBy ? ` · printed by ${input.preparedBy}` : ''} · ${when}`);
  return doc;
}

/** Build and hand the comparison to the browser. */
export function downloadSeriesComparePdf(input: SeriesComparePdfInput): void {
  const doc = buildSeriesComparePdf(input);
  const safe = (input.hospitalNumber || 'patient').replace(/[^A-Za-z0-9]+/g, '-');
  doc.save(`photo-series-comparison-${safe}-${(input.now ?? new Date()).toISOString().slice(0, 10)}.pdf`);
}
