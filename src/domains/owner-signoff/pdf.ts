/**
 * The owner's sign-off as files to send: the answers as CSV, and a PDF
 * summary of the CHANGES (everything that is not "Agree" / the provisional
 * price), grouped by section, with what applies in the app and what is
 * recorded for the developer.
 */
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import { answersCsv, answerText, appliesLive, isChange, progress, SECTION_LABELS } from './answers';
import type { OwnerSignoffAnswer, SignoffItem, SignoffSection } from './types';

/** jsPDF's built-in fonts are WinAnsi: spell out what they cannot draw. */
export function pdfSafe(s: string): string {
  return s
    .replace(/₦/g, 'NGN ')
    .replace(/→/g, '->').replace(/←/g, '<-')
    .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/±/g, '+/-')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/µ|μ/g, 'micro')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x00-\xFF–—•…]/g, '?');
}

const SECTIONS: SignoffSection[] = ['A', 'B', 'C', 'D', 'E', 'F'];

export function buildChangesPdf(items: SignoffItem[], answers: Map<string, OwnerSignoffAnswer>, by: string, date = new Date()): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const left = 12;
  doc.setFont('helvetica', 'bold').setFontSize(15);
  doc.text('AstroHEALTH - owner sign-off: summary of changes', left, 16);
  doc.setFont('helvetica', 'normal').setFontSize(9);
  doc.text(pdfSafe(`${format(date, 'd MMMM yyyy, HH:mm')}${by ? ` - ${by}` : ''}`), left, 22);

  const summary = SECTIONS.map(s => {
    const its = items.filter(i => i.section === s);
    const p = progress(its, answers);
    return [`${s}. ${SECTION_LABELS[s]}`, `${p.answered} of ${p.total}`, String(p.submitted), String(p.changed),
      appliesLive(s) ? 'Applied in the app when submitted' : 'Recorded for the developer to apply'];
  });
  autoTable(doc, {
    startY: 26, head: [['Section', 'Answered', 'Submitted', 'Changes', '']], body: summary,
    styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: [55, 65, 81] }, margin: { left, right: 12 },
  });

  for (const s of SECTIONS) {
    const rows = items.filter(i => i.section === s && isChange(i, answers.get(i.id))).map(i => {
      const a = answers.get(i.id)!;
      return [pdfSafe(i.title), pdfSafe(i.current), pdfSafe(answerText(a)), a.status === 'submitted' ? 'Submitted' : 'Draft'];
    });
    if (!rows.length) continue;
    const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 30) + 8;
    doc.setFont('helvetica', 'bold').setFontSize(11);
    doc.text(pdfSafe(`${s}. ${SECTION_LABELS[s]} (${rows.length} change${rows.length === 1 ? '' : 's'})`), left, y);
    autoTable(doc, {
      startY: y + 2, head: [['Item', 'In the app now', 'Owner\'s answer', 'Status']], body: rows,
      styles: { fontSize: 7.5, cellPadding: 1.2, overflow: 'linebreak' }, headStyles: { fillColor: [55, 65, 81] },
      columnStyles: { 0: { cellWidth: 45 }, 1: { cellWidth: 60 }, 2: { cellWidth: 60 }, 3: { cellWidth: 18 } },
      margin: { left, right: 12 },
    });
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal').setFontSize(7);
    doc.text(`Page ${p} of ${pages}`, 198, 290, { align: 'right' });
  }
  return doc;
}

const stamp = (d: Date) => format(d, 'yyyy-MM-dd');

export function downloadChangesPdf(items: SignoffItem[], answers: Map<string, OwnerSignoffAnswer>, by: string): void {
  buildChangesPdf(items, answers, by).save(`Owner_signoff_changes_${stamp(new Date())}.pdf`);
}

export function downloadAnswersCsv(items: SignoffItem[], answers: Map<string, OwnerSignoffAnswer>): void {
  // BOM so Excel reads the naira sign and dashes as UTF-8.
  const blob = new Blob(['﻿' + answersCsv(items, answers)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Owner_signoff_answers_${stamp(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
