/**
 * The signed copy of a home-care agreement as a PDF: the plan and fees as
 * shown, the agreement text, the key terms ticked, the signature(s), and a
 * final page with the signing certificate (certificate.ts).
 *
 * Used by BOTH the public link (the signer downloads it after signing) and
 * the enrolment page (staff), so it imports nothing from the EMR: jsPDF is
 * loaded on demand, and the text is drawn with jsPDF's built-in Helvetica
 * (characters it cannot draw are replaced: the naira sign prints as "NGN").
 */

import type { jsPDF as JsPdf } from 'jspdf';
import { CERTIFICATE_TITLE, certificateNotes, certificateRows, type CertificateInput } from './certificate';

const M = 15;
const PAGE_H = 297;
const BOTTOM = PAGE_H - 18;

/** Text Helvetica (WinAnsi) can draw. */
export const pdfSafe = (s: string) => String(s ?? '')
  .replace(/₦/g, 'NGN ')
  .replace(/[“”„]/g, '"').replace(/[‘’‚]/g, '\'')
  .replace(/[–—−]/g, '-').replace(/…/g, '...').replace(/→/g, '->').replace(/[✓✔]/g, '[x]')
  .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/×/g, 'x')
  .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');

const money = (n: number) => `NGN ${Math.round(n).toLocaleString('en-GB')}`;

class Writer {
  y = M;
  readonly w: number;
  constructor(readonly doc: JsPdf) { this.w = doc.internal.pageSize.getWidth() - M * 2; }
  room(h: number) { if (this.y + h > BOTTOM) { this.doc.addPage(); this.y = M; } }
  text(s: string, o: { size?: number; style?: 'normal' | 'bold' | 'italic'; indent?: number; gap?: number } = {}) {
    const size = o.size ?? 9.5;
    const indent = o.indent ?? 0;
    this.doc.setFont('helvetica', o.style ?? 'normal');
    this.doc.setFontSize(size);
    const lh = size * 0.42;
    for (const line of this.doc.splitTextToSize(pdfSafe(s), this.w - indent) as string[]) {
      this.room(lh);
      this.doc.text(line, M + indent, this.y + lh * 0.8);
      this.y += lh;
    }
    this.y += o.gap ?? 1.2;
  }
  heading(s: string, size = 11) { this.room(12); this.y += 2; this.text(s, { size, style: 'bold', gap: 1.5 }); }
  bullets(items: string[]) { for (const it of items) this.text(`- ${it}`, { indent: 2 }); }
  image(dataUrl: string, maxW = 70, h = 22): boolean {
    try {
      const p = this.doc.getImageProperties(dataUrl);
      const w = Math.min(maxW, (p.width / Math.max(1, p.height)) * h);
      this.room(h + 4);
      this.doc.addImage(dataUrl, 'PNG', M, this.y, w, h);
      this.y += h + 3;
      return true;
    } catch {
      this.text('[signature image could not be drawn; it is kept in the record]', { style: 'italic' });
      return false;
    }
  }
}

/** The PDF (jsPDF document) of the signed agreement with its signing certificate. */
export async function renderSignedCopyPdf(c: CertificateInput): Promise<JsPdf> {
  const mod = await import('jspdf');
  const Ctor = (mod.jsPDF ?? (mod as unknown as { default: typeof mod.jsPDF }).default);
  const doc = new Ctor({ unit: 'mm', format: 'a4' });
  const w = new Writer(doc);
  const d = c.document;
  const r = c.record;

  w.text('SIGNED HOME-CARE AGREEMENT', { size: 15, style: 'bold', gap: 1 });
  w.text(`${d.practice.name}${d.practice.address ? `, ${d.practice.address}` : ''}${d.practice.phone ? ` - ${d.practice.phone}` : ''}`, { size: 9 });
  w.text(`Patient: ${d.patient.name}${d.patient.hospitalNumber ? ` (${d.patient.hospitalNumber})` : ''} - agreement version ${r.agreementVersion}`, { size: 9, gap: 3 });

  w.heading('The Care Plan');
  if (d.team.length) {
    w.text('Care team', { style: 'bold' });
    w.bullets(d.team.map(m => `${m.role}${m.name ? ` - ${m.name}` : ''}${m.isLead ? ' (lead)' : ''}${m.visitsPerWeek ? `, ${m.visitsPerWeek} visit(s) a week` : ''}${m.weeks ? ` for ${m.weeks} week(s)` : ''}`));
  }
  w.text(`Schedule: ${d.schedule.startDate ? `from ${d.schedule.startDate}` : 'start date to be agreed'}, ${d.schedule.weeks} week(s), ${d.schedule.visitsPerWeek} visit(s) a week${d.schedule.reviewDate ? `, review ${d.schedule.reviewDate}` : ''}`);
  for (const s of d.plan) { w.text(s.title, { style: 'bold' }); w.bullets(s.lines); }

  w.heading('Fees');
  w.bullets([
    ...d.fees.lines.map(l => `${l.label}: ${money(l.amount)}${l.note ? ` (${l.note})` : ''}`),
    `Per week: ${money(d.fees.perWeek)}`,
    `Whole package (${d.fees.weeks} week(s)): ${money(d.fees.packageTotal)}`,
    `To pay before care starts: ${money(d.fees.requiredUpfront)} - ${d.fees.upfrontLabel}`,
    ...(d.fees.excludedNotice ? [`NOT INCLUDED: ${d.fees.excludedNotice}`] : []),
  ]);

  w.heading(`${d.agreement.title} - version ${d.agreement.version}`, 12);
  for (const s of d.agreement.sections) {
    w.text(s.title, { style: 'bold' });
    for (const p of s.paragraphs) w.text(p);
  }

  w.heading('Key terms confirmed by the signer');
  for (const cl of d.agreement.clauses) w.text(`${r.clauses.includes(cl.id) ? '[x]' : '[  ]'} ${cl.text}`, { indent: 2 });

  w.heading('Signatures');
  w.text(`${r.signer.name} - signer`, { style: 'bold' });
  if (r.signature) w.image(`data:image/png;base64,${r.signature}`);
  if (r.youngPerson) {
    if (r.youngPerson.unable) {
      w.text('The patient (aged 16 or 17) - unable to sign', { style: 'bold' });
      w.text(`Reason recorded: ${r.youngPerson.unableReason ?? ''}`);
    } else {
      w.text(`${r.youngPerson.name ?? ''} - the patient (aged 16 or 17)`, { style: 'bold' });
      if (r.youngPerson.signature?.data) w.image(`data:image/png;base64,${r.youngPerson.signature.data}`);
    }
  }
  w.text(d.agreement.reviewNotice, { size: 8, style: 'italic' });

  // The certificate: always on a page of its own, last.
  doc.addPage();
  w.y = M;
  w.text(CERTIFICATE_TITLE.toUpperCase(), { size: 15, style: 'bold', gap: 1 });
  w.text(`${d.agreement.title} - ${d.patient.name}`, { size: 9, gap: 4 });
  for (const row of certificateRows(c)) {
    w.text(row.label, { size: 8.5, style: 'bold', gap: 0.3 });
    w.text(row.value, { size: 9.5, indent: 3, gap: 2 });
  }
  w.y += 2;
  for (const n of certificateNotes(c)) w.text(n, { size: 8.5, style: n.startsWith('WARNING') ? 'bold' : 'italic', gap: 2 });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(pdfSafe(`Signed agreement ${r.agreementVersion} - SHA-256 ${r.contentHash.slice(0, 16)}... - page ${i} of ${pages}`), M, PAGE_H - 8);
  }
  return doc;
}

export const signedCopyFileName = (patientName: string, signedAt: string) =>
  `signed-home-care-agreement-${patientName.replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-|-$/g, '')}-${(signedAt || '').slice(0, 10)}.pdf`;
