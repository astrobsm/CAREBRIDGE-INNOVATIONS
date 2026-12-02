/**
 * The medical report letter as a PDF on the practice's letterhead: date and
 * reference, addressee block, salutation, Re: line, the (edited) body,
 * the closing that matches the salutation, the signature block and
 * "cc: patient file". createSafePDF keeps every string WinAnsi-safe.
 */
import type jsPDF from 'jspdf';
import { format } from 'date-fns';
import { createSafePDF } from '../../../../utils/pdfTextSafe';
import { ensureWhiteBackground, PDF_FONTS } from '../../../../utils/pdfConfig';
import { closingFor, fileSafe, type Addressee } from './letter';
import type { Letterhead, PdfAuthor } from './casePdf';

export interface LetterPdfInput {
  letterhead: Letterhead;
  author: PdfAuthor;
  addressee: Addressee;
  salutation: string;
  subject: string;
  body: string;
  reference: string;
  now: Date;
  /** Short label of the report type, printed above the addressee (e.g. "Medical report"). */
  typeLabel?: string;
}

type RGB = [number, number, number];

export function letterFileName(recipient: string, hospitalNumber: string, now: Date): string {
  return `Medical_Report_${fileSafe(recipient)}_${fileSafe(hospitalNumber || 'patient')}_${format(now, 'yyyy-MM-dd')}.pdf`;
}

/** "AH/<hospital no.>/20261202" */
export const letterReference = (hospitalNumber: string, now: Date) => `MR/${(hospitalNumber || 'NA').replace(/\s+/g, '')}/${format(now, 'yyyyMMdd-HHmm')}`;

/** Lines of the body that read as section headings (short, no closing punctuation, followed by text). */
export const isHeadingLine = (line: string, next?: string) =>
  !!line.trim() && line.trim().length <= 48 && !/[.:;,!?]$/.test(line.trim()) && !/^[-*\d]/.test(line.trim()) && !!next && !!next.trim() && !/^\[/.test(line.trim());

export function buildLetterPdf(input: LetterPdfInput): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4');
  ensureWhiteBackground(doc);
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const L = 20, R = W - 20, CW = R - L, BOTTOM = H - 22;
  const brand: RGB = [24, 0, 172];
  let y = 16;
  const font = (size: number, style: 'normal' | 'bold' | 'italic' = 'normal', colour: RGB = [0, 0, 0]) => { doc.setFont(PDF_FONTS.primary, style); doc.setFontSize(size); doc.setTextColor(...colour); };
  const newPage = () => { doc.addPage(); ensureWhiteBackground(doc); y = 20; };
  const ensure = (h: number) => { if (y + h > BOTTOM) newPage(); };
  const lh = (size: number) => size * 0.45;

  // ── Letterhead ──
  const lhd = input.letterhead;
  if (lhd.logo && /^data:image\/(png|jpe?g);/i.test(lhd.logo)) {
    try { doc.addImage(lhd.logo, /png/i.test(lhd.logo) ? 'PNG' : 'JPEG', L, y - 4, 16, 16); } catch { /* logo is optional */ }
  }
  font(16, 'bold', brand);
  doc.text(lhd.name || 'AstroHEALTH', W / 2, y + 2, { align: 'center' });
  y += 7;
  font(9.5, 'normal', [60, 60, 60]);
  const addr = [lhd.address, [lhd.city, lhd.state].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  if (addr) { doc.text(addr, W / 2, y, { align: 'center' }); y += 4.5; }
  const contact = [lhd.phone && `Tel: ${lhd.phone}`, lhd.email, lhd.website].filter(Boolean).join('  |  ');
  if (contact) { doc.text(contact, W / 2, y, { align: 'center' }); y += 4.5; }
  doc.setDrawColor(...brand); doc.setLineWidth(0.7); doc.line(L, y, R, y);
  doc.setLineWidth(0.2); doc.line(L, y + 1.2, R, y + 1.2);
  y += 9;

  // ── Reference and date ──
  font(10);
  doc.text(`Our ref: ${input.reference}`, L, y);
  doc.text(format(input.now, 'd MMMM yyyy'), R, y, { align: 'right' });
  y += 9;

  // ── Addressee ──
  const a = input.addressee;
  const block = [a.name, a.title, a.organisation, ...a.addressLines, a.cityState].map(s => (s || '').trim()).filter(Boolean);
  font(10.5);
  for (const line of block) { ensure(lh(10.5)); doc.text(line, L, y); y += lh(10.5) + 0.3; }
  if (a.email || a.phone) { font(9.5, 'normal', [70, 70, 70]); doc.text([a.phone, a.email].filter(Boolean).join('  |  '), L, y); y += lh(9.5); }
  y += 6;

  // ── Salutation and Re: ──
  font(10.5);
  doc.text(input.salutation, L, y); y += 7;
  font(10.5, 'bold');
  for (const l of doc.splitTextToSize(input.subject, CW) as string[]) { doc.text(l, L, y); y += lh(10.5); }
  doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.2);
  y += 4;

  // ── Body ──
  const lines = input.body.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) { y += 2.5; continue; }
    const heading = isHeadingLine(raw, lines[i + 1]);
    const bulletLine = /^\s*[-*]\s+/.test(raw);
    font(10.5, heading ? 'bold' : 'normal', heading ? brand : [0, 0, 0]);
    const text = bulletLine ? raw.replace(/^\s*[-*]\s+/, '') : raw.trim();
    const indent = bulletLine ? 5 : 0;
    const wrapped = doc.splitTextToSize(text, CW - indent) as string[];
    if (heading) ensure(lh(10.5) * 3);
    wrapped.forEach((w, j) => {
      ensure(lh(10.5));
      if (bulletLine && j === 0) doc.text('-', L + 1, y);
      doc.text(w, L + indent, y);
      y += lh(10.5) + 0.4;
    });
    if (heading) y += 0.5;
  }

  // ── Closing and signature ──
  ensure(48);
  y += 6;
  font(10.5);
  doc.text(closingFor(input.salutation), L, y);
  y += 4;
  const au = input.author;
  if (au.signatureDataUrl) {
    try { doc.addImage(au.signatureDataUrl, 'PNG', L, y, 45, 16); } catch { /* signature optional */ }
    y += 18;
  } else y += 14;
  font(10.5, 'bold'); doc.text(au.name || 'Clinician', L, y); y += 5;
  font(9.5);
  for (const l of [au.qualifications, au.specialty, au.mdcn ? `MDCN Reg. No. ${au.mdcn}` : '', [au.phone, au.email].filter(Boolean).join('  |  ')].filter(Boolean) as string[]) {
    doc.text(l, L, y); y += 4.5;
  }
  y += 4;
  font(9, 'italic', [70, 70, 70]);
  doc.text('cc: patient file', L, y);

  // ── Footer ──
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(190, 190, 190); doc.setLineWidth(0.2); doc.line(L, H - 15, R, H - 15);
    font(8, 'normal', [100, 100, 100]);
    doc.text(au.footer || `${lhd.name || 'AstroHEALTH'} — confidential medical information for the addressee only.`, L, H - 10.5, { maxWidth: CW - 30 });
    doc.text(`Page ${p} of ${total}`, R, H - 10.5, { align: 'right' });
  }
  doc.setPage(total);
  return doc;
}
