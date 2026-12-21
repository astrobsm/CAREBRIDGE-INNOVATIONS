/**
 * The fitness assessment as a PDF: patient, verdict, the domain table, the
 * clinician's edited note, and the sources cited. HIV is left out unless the
 * clinician ticks "include HIV details" (the export may be shared).
 */
import type jsPDF from 'jspdf';
import { addBrandedFooter, addBrandedHeader } from '../../../utils/pdfUtils';
import { PDF_FONTS } from '../../../utils/pdfConfig';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import { signedLine, type SignOff } from '../../../utils/clinicianSignOff';
import { CITATIONS, VERIFICATION_LABEL } from './citations';
import { citationsUsed, exportNoteText } from './note';
import { VERDICT_LABEL, type FitnessAssessment } from './types';

const M = 15;
const BOTTOM = 26;
const LEVEL_WORD = { info: 'OK', precaution: 'Precaution', optimise: 'Optimise', postpone: 'Postpone' } as const;
const VERDICT_RGB: Record<FitnessAssessment['verdict'], [number, number, number]> = {
  proceed: [21, 128, 61], proceed_with_precautions: [161, 98, 7], optimise: [194, 65, 12], postpone: [185, 28, 28],
};

export interface FitnessPdfOptions {
  patient: { name: string; hospitalNumber?: string; ageText?: string; sex?: string };
  procedure: string;
  note: string;
  includeHiv: boolean;
  clinician?: string;
  hospitalName?: string;
  generatedAt?: Date;
  /** A valid sign-off: the PDF names the signer instead of the draft notice. */
  signOff?: Pick<SignOff, 'byName' | 'role' | 'at'> | null;
}

export const FITNESS_DRAFT_FOOTER = 'Draft: decision support, not yet checked and signed by the clinician.';

export function buildFitnessPdf(a: FitnessAssessment, o: FitnessPdfOptions): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4');
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  let y = addBrandedHeader(doc, { title: 'Pre-operative surgical fitness assessment', subtitle: o.procedure, hospitalName: o.hospitalName || '' }, { includeDate: false });
  const ensure = (h: number) => { if (y + h > height - BOTTOM) { doc.addPage(); y = 20; } };
  const para = (text: string, { bold = false, size = 9.5, indent = 0, color = [0, 0, 0] as [number, number, number] } = {}) => {
    doc.setFont(PDF_FONTS.primary, bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color);
    const lh = size * 0.42;
    for (const line of doc.splitTextToSize(text || ' ', width - 2 * M - indent) as string[]) { ensure(lh + 1); doc.text(line, M + indent, y); y += lh; }
    y += 1; doc.setTextColor(0, 0, 0);
  };
  const heading = (t: string) => {
    ensure(12); y += 3; doc.setFont(PDF_FONTS.primary, 'bold'); doc.setFontSize(12); doc.text(t, M, y); y += 2;
    doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.2); doc.line(M, y, width - M, y); y += 5;
  };
  const when = o.generatedAt ?? new Date();
  para(`${o.patient.name}${o.patient.hospitalNumber ? ` · ${o.patient.hospitalNumber}` : ''}${o.patient.ageText ? ` · ${o.patient.ageText}` : ''}${o.patient.sex ? ` · ${o.patient.sex}` : ''}`, { bold: true });
  para(`Date: ${when.toLocaleString('en-GB')} · Clinician: ${o.clinician?.trim() || 'not recorded'} · Thresholds: ${a.ageBand}`, { size: 9 });
  y += 2;
  para(`OVERALL: ${VERDICT_LABEL[a.verdict].toUpperCase()}`, { bold: true, size: 13, color: VERDICT_RGB[a.verdict] });
  if (a.urgencyNote) para(a.urgencyNote, { size: 9 });
  if (o.signOff) para(signedLine(o.signOff), { bold: true, size: 9.5, color: [21, 128, 61] });
  else para('DRAFT: not yet signed by the clinician.', { bold: true, size: 9.5, color: [161, 98, 7] });

  heading('By domain');
  for (const d of a.domains) {
    if (!d.applicable || (!o.includeHiv && d.id === 'hiv')) continue;
    para(`${d.title} — ${LEVEL_WORD[d.level]}${d.value ? ` · ${d.value}` : ''}`, { bold: true, size: 9.5, color: d.level === 'info' ? [0, 0, 0] : VERDICT_RGB[d.level === 'precaution' ? 'proceed_with_precautions' : d.level] });
  }

  heading('Assessment and plan');
  for (const line of exportNoteText(o.note, o.includeHiv).split('\n')) para(line, { size: 9, bold: /^[A-Z][A-Z \-:]+:?$/.test(line.trim()) || /^OVERALL/.test(line) });

  heading('Sources');
  for (const id of citationsUsed(a, o.includeHiv)) {
    const c = CITATIONS[id];
    para(`${c.full} [${VERIFICATION_LABEL[c.verified]}]`, { size: 7.5 });
  }
  if (!o.includeHiv) para('HIV details are not included in this export.', { size: 7.5, color: [90, 90, 90] });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); addBrandedFooter(doc, i, pages, o.signOff ? signedLine(o.signOff) : FITNESS_DRAFT_FOOTER); }
  return doc;
}

export function fitnessPdfFileName(name: string, when = new Date()): string {
  const slug = name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Patient';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Surgical_fitness_${slug}_${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}.pdf`;
}
