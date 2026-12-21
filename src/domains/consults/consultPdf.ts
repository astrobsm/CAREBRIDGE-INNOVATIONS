/**
 * The consult letters as one PDF: a page (or more) per invited specialty,
 * each with the patient, where the patient is, the reason, the target, the
 * clinical summary and the requesting clinician.
 */
import type jsPDF from 'jspdf';
import { addBrandedFooter, addBrandedHeader } from '../../utils/pdfUtils';
import { PDF_FONTS } from '../../utils/pdfConfig';
import { createSafePDF } from '../../utils/pdfTextSafe';
import { URGENCY_LABEL, consultSubject, summaryLines, type ConsultData, type ConsultInvite } from './consultLetter';

const M = 15;
const BOTTOM = 24;

export function buildConsultPdf(invites: ConsultInvite[], d: ConsultData): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4');
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  let y = 0;
  const ensure = (h: number) => { if (y + h > height - BOTTOM) { doc.addPage(); y = 20; } };
  const para = (text: string, { bold = false, size = 10, indent = 0, color = [0, 0, 0] as [number, number, number] } = {}) => {
    doc.setFont(PDF_FONTS.primary, bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color);
    const lh = size * 0.45;
    for (const line of doc.splitTextToSize(text || ' ', width - 2 * M - indent) as string[]) { ensure(lh + 1); doc.text(line, M + indent, y); y += lh; }
    y += 1; doc.setTextColor(0, 0, 0);
  };
  const heading = (t: string) => {
    ensure(12); y += 2; doc.setFont(PDF_FONTS.primary, 'bold'); doc.setFontSize(11.5); doc.text(t, M, y); y += 1.5;
    doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.2); doc.line(M, y, width - M, y); y += 5;
  };

  invites.forEach((inv, n) => {
    if (n > 0) doc.addPage();
    y = addBrandedHeader(doc, { title: 'Consultation request', subtitle: inv.specialty.trim(), hospitalName: d.hospital.name, hospitalAddress: d.hospital.address, hospitalPhone: d.hospital.phone });
    para(`To: the ${inv.specialty.trim()} team`, { bold: true, size: 11 });
    para(`From: ${d.requestedBy.name}${d.requestedBy.role ? ` (${d.requestedBy.role.replace(/_/g, ' ')})` : ''}${d.requestedBy.phone ? ` · ${d.requestedBy.phone}` : ''}`);
    para(`Date: ${d.now.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`);
    y += 1;
    para(consultSubject(inv, d), { bold: true, size: 12 });
    para(`Urgency: ${URGENCY_LABEL[inv.urgency]}`, { bold: true, color: inv.urgency === 'routine' ? [0, 0, 0] : [185, 28, 28] });

    heading('Patient');
    para(`${d.patient.name}${d.patient.hospitalNumber ? ` · Hospital no. ${d.patient.hospitalNumber}` : ''} · ${d.patient.ageSex}`, { bold: true });
    if (d.patient.phone) para(`Phone: ${d.patient.phone}`);

    heading(`Where the patient is: ${d.location.setting}`);
    for (const l of d.location.lines) para(l);

    heading('Reason for the consultation');
    para(inv.reason.trim());
    heading('What we would like to achieve (target)');
    para(inv.target.trim());

    heading('Clinical summary');
    for (const s of summaryLines(d.summary)) {
      para(s.label, { bold: true, size: 10 });
      for (const l of s.lines) para(`• ${l}`, { indent: 4, size: 9.5 });
    }

    ensure(30); y += 6;
    para('Thank you for seeing this patient.');
    y += 8;
    para('Signature: ______________________________');
    para(`${d.requestedBy.name}${d.requestedBy.role ? `, ${d.requestedBy.role.replace(/_/g, ' ')}` : ''}`, { bold: true });
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); addBrandedFooter(doc, i, pages, 'Confidential: for the receiving clinical team only.'); }
  return doc;
}

export function consultPdfFileName(patientName: string, invites: ConsultInvite[], when = new Date()): string {
  const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const pad = (x: number) => String(x).padStart(2, '0');
  const what = invites.length === 1 ? slug(invites[0].specialty) : `${invites.length}_specialties`;
  return `Consult_${what}_${slug(patientName) || 'Patient'}_${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}.pdf`;
}
