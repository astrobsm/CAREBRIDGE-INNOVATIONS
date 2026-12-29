/**
 * The patient handout (protocol section 12) as a one-page A4 PDF. Loaded on
 * a tap (jsPDF and the embedded font are heavy).
 *
 * The built-in PDF font (Helvetica, cp1252) has no letters with a dot below
 * (ẹ ọ ṣ ị ụ), no ṅ and no Hausa hooked letters (ɓ ɗ ƙ ƴ), so the handout
 * embeds a subset of Noto Sans (./fonts) and prints the full spelling. Only
 * characters the subset does not cover go through pdfSafe (≥ becomes ">=",
 * emoji are dropped). Other PDFs in the app are unchanged: they still use
 * createSafePDF and Helvetica.
 */
import { jsPDF } from 'jspdf';
import { pdfSafe } from '../../../utils/pdfTextSafe';
import {
  HANDOUT_FONT_COVERS, HANDOUT_FONT_FAMILY, NOTO_SANS_BOLD_BASE64, NOTO_SANS_REGULAR_BASE64,
} from './fonts/notoSansSubset';
import type { Handout } from './handout';

const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;

/**
 * Text as the handout PDF prints it: NFC (so ẹ́ uses the precomposed ẹ plus
 * one combining tone mark), every character the embedded font covers kept,
 * anything else mapped by pdfSafe. Pure.
 */
export function handoutPdfText(s: string): string {
  let out = '';
  for (const c of s.normalize('NFC')) out += HANDOUT_FONT_COVERS.test(c) ? c : pdfSafe(c);
  return out.replace(/[^\S\r\n]{2,}/g, ' ');
}

/** A jsPDF document with the handout font registered and selected. */
function handoutDoc(): jsPDF {
  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
  doc.addFileToVFS('NotoSansHandout-Regular.ttf', NOTO_SANS_REGULAR_BASE64);
  doc.addFont('NotoSansHandout-Regular.ttf', HANDOUT_FONT_FAMILY, 'normal');
  doc.addFileToVFS('NotoSansHandout-Bold.ttf', NOTO_SANS_BOLD_BASE64);
  doc.addFont('NotoSansHandout-Bold.ttf', HANDOUT_FONT_FAMILY, 'bold');
  doc.setFont(HANDOUT_FONT_FAMILY, 'normal');
  return doc;
}

/** Large print: 11 pt body text becomes about 16 pt. */
export const LARGE_PRINT_SCALE = 1.45;

/** Draw the handout. Shrinks the type a step if it would run onto a second page. */
export function renderHandoutPdf(h: Handout): jsPDF {
  // Large print (low vision) never shrinks: it runs to as many pages as it needs.
  if (h.largePrint) return draw(h, LARGE_PRINT_SCALE);
  // The condition handouts (meal plan on its own page) run to more pages at full size.
  if (h.flow) return draw(h, 1);
  for (const scale of [1, 0.92, 0.85, 0.78]) {
    const doc = draw(h, scale);
    if (doc.getNumberOfPages() === 1) return doc;
  }
  return draw(h, 0.72);
}

function draw(h: Handout, k: number): jsPDF {
  const doc = handoutDoc();
  const width = PAGE_W - 2 * M;
  const t = handoutPdfText;
  let y = M + 4;
  const line = (size: number) => size * 0.42 * 1.25;
  const write = (text: string, size: number, bold = false, indent = 0) => {
    doc.setFont(HANDOUT_FONT_FAMILY, bold ? 'bold' : 'normal');
    doc.setFontSize(size * k);
    const parts = doc.splitTextToSize(t(text), width - indent) as string[];
    for (const p of parts) {
      if (y > PAGE_H - M) { doc.addPage(); y = M + 4; }
      doc.text(p, M + indent, y);
      y += line(size * k);
    }
  };

  write(h.title, 18, true);
  y += 1;
  write(h.intro, 11);
  y += 2;
  // Clinic phone, next visit and the clinic notes close the handout; when a
  // section starts a new page (a meal plan), they close the pages before it.
  let footed = false;
  const foot = () => {
    if (footed) return;
    footed = true;
    // A multi-page handout keeps its phone, visit and notes together.
    const need = 1 + 2 * line(11.5 * k) + (h.notes.length ? 1 + h.notes.length * line(8 * k) : 0);
    if (h.flow && y + need > PAGE_H - M) { doc.addPage(); y = M + 4; }
    y += 1;
    write(h.contact, 11.5, true);
    write(h.nextVisit, 11.5, true);
    if (h.notes.length) {
      y += 1;
      doc.setTextColor(90, 90, 90);
      for (const n of h.notes) write(n, 8);
      doc.setTextColor(0, 0, 0);
    }
  };
  for (const s of h.sections) {
    if (s.newPage) { foot(); if (y > M + 4) { doc.addPage(); y = M + 4; } }
    write(s.title, 12.5, true);
    if (s.lead) write(s.lead, 10);
    for (const b of s.bullets) write(`- ${b}`, 11, false, 2);
    y += 1.5;
    // The cup chart follows the goals (or the section the handout names).
    if (s === h.sections[h.chartAfter ?? 1] && h.chartCups) {
      write(h.chartTitle, 11, true);
      const box = Math.min(5, (width - 22) / h.chartCups - 1) * Math.max(k, 0.85);
      for (const d of h.dayLabels) {
        if (y + box > PAGE_H - M) { doc.addPage(); y = M + 4; }
        doc.setFont(HANDOUT_FONT_FAMILY, 'normal');
        doc.setFontSize(10 * k);
        doc.text(t(d), M + 2, y + box * 0.8);
        for (let c = 0; c < h.chartCups; c++) doc.rect(M + 22 + c * (box + 1), y, box, box);
        y += box + 1.2;
      }
      // Noto's taller ascenders would touch the last chart row with less.
      y += 4.5;
    }
  }
  foot();
  return doc;
}

export function handoutFileName(h: Handout, at = new Date()): string {
  return `${h.fileStem ?? 'leg-ulcer-handout'}-${h.language}-${at.toISOString().slice(0, 10)}.pdf`;
}
