/**
 * The patient handout (protocol section 12) as a one-page A4 PDF. Loaded on
 * a tap (jsPDF is heavy). Text goes through pdfLatin first: the PDF font has
 * no dot-below letters or Hausa hooked letters, so they print plain; the
 * screen preview keeps the full spelling.
 */
import type jsPDF from 'jspdf';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import { pdfLatin, type Handout } from './handout';

const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;

/** Draw the handout. Shrinks the type a step if it would run onto a second page. */
export function renderHandoutPdf(h: Handout): jsPDF {
  for (const scale of [1, 0.92, 0.85, 0.78]) {
    const doc = draw(h, scale);
    if (doc.getNumberOfPages() === 1) return doc;
  }
  return draw(h, 0.72);
}

function draw(h: Handout, k: number): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4');
  const width = PAGE_W - 2 * M;
  const t = (s: string) => pdfLatin(s);
  let y = M + 4;
  const line = (size: number) => size * 0.42 * 1.25;
  const write = (text: string, size: number, bold = false, indent = 0) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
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
  for (const s of h.sections) {
    write(s.title, 12.5, true);
    for (const b of s.bullets) write(`- ${b}`, 11, false, 2);
    y += 1.5;
    // The cup chart follows the goals.
    if (s === h.sections[1] && h.chartCups) {
      write(h.chartTitle, 11, true);
      const box = Math.min(5, (width - 22) / h.chartCups - 1) * Math.max(k, 0.85);
      for (const d of h.dayLabels) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10 * k);
        doc.text(t(d), M + 2, y + box * 0.8);
        for (let c = 0; c < h.chartCups; c++) doc.rect(M + 22 + c * (box + 1), y, box, box);
        y += box + 1.2;
      }
      y += 2;
    }
  }
  y += 1;
  write(h.contact, 11.5, true);
  write(h.nextVisit, 11.5, true);
  if (h.notes.length) {
    y += 1;
    doc.setTextColor(90, 90, 90);
    for (const n of h.notes) write(n, 8);
    doc.setTextColor(0, 0, 0);
  }
  return doc;
}

export function handoutFileName(h: Handout, at = new Date()): string {
  return `leg-ulcer-handout-${h.language}-${at.toISOString().slice(0, 10)}.pdf`;
}
