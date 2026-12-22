/**
 * The acknowledgement of payment (receipt.ts) as a one-page A4 PDF, and a
 * helper that shares it from the phone (WhatsApp, email...) or downloads it.
 *
 * Imports nothing from the EMR, like signedCopyPdf.ts: jsPDF is loaded on
 * demand and the text uses Helvetica (the naira sign prints as "NGN").
 */
import type { jsPDF as JsPdf } from 'jspdf';
import { pdfSafe } from './signedCopyPdf';
import { ACK_PURPOSE, ackFileName, ackShareText, nairaInWords, type Acknowledgement } from './receiptCore';

const M = 18;
const TEAL: [number, number, number] = [15, 94, 89];
const money = (n: number) => `NGN ${Math.round(n).toLocaleString('en-GB')}`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "14 December 2026" from YYYY-MM-DD (no time-zone shift). */
export function dayText(ymd: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? '');
  if (!m) return ymd ?? '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
/** The issue time in Lagos (UTC+1, no daylight saving). */
export function lagosTimeText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const l = new Date(d.getTime() + 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${l.getUTCDate()} ${MONTHS[l.getUTCMonth()]} ${l.getUTCFullYear()}, ${p(l.getUTCHours())}:${p(l.getUTCMinutes())}`;
}

/** The label/value rows printed in the table, in order. */
export function ackRows(a: Acknowledgement): Array<[string, string]> {
  const rows: Array<[string, string | undefined]> = [
    ['Received from', a.payerName],
    ['Patient', `${a.patientName}${a.hospitalNumber ? ` (${a.hospitalNumber})` : ''}`],
    [a.kind === 'teleconsult' ? 'Booking reference' : 'Application reference', a.applicationRef],
    ['Being payment for', ACK_PURPOSE[a.kind]],
    ['Amount', money(a.amount)],
    ['Amount in words', nairaInWords(a.amount)],
    ['Date paid', a.paidOn ? dayText(a.paidOn) : undefined],
    ['Method', a.method],
    ['Transaction reference', a.reference],
    [a.kind === 'plan_fees' ? 'Received by' : 'Confirmed by', a.confirmedBy],
    ['Total received to date', a.paidToDate != null ? money(a.paidToDate) : undefined],
    ['Still to pay before care starts', a.stillToPay != null ? money(a.stillToPay) : undefined],
    ['Note', a.note],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

export async function renderAckPdf(a: Acknowledgement): Promise<JsPdf> {
  const mod = await import('jspdf');
  const Ctor = (mod.jsPDF ?? (mod as unknown as { default: typeof mod.jsPDF }).default);
  const doc = new Ctor({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const inner = W - M * 2;

  // Practice band.
  doc.setFillColor(...TEAL);
  doc.rect(0, 0, W, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text(pdfSafe(a.practice.name), M, 13);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  const contact = [a.practice.address, a.practice.phone, a.practice.email].filter(Boolean).join('  |  ');
  if (contact) doc.text(doc.splitTextToSize(pdfSafe(contact), inner) as string[], M, 20);

  doc.setTextColor(20, 20, 20);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text('ACKNOWLEDGEMENT OF PAYMENT', W / 2, 44, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
  doc.text(pdfSafe(`No. ${a.number}`), M, 54);
  doc.text(pdfSafe(`Issued ${lagosTimeText(a.issuedAt)}`), W - M, 54, { align: 'right' });

  // The amount, large.
  let y = 60;
  doc.setDrawColor(...TEAL); doc.setLineWidth(0.6);
  doc.roundedRect(M, y, inner, 20, 2, 2, 'S');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...TEAL);
  doc.text(money(a.amount), W / 2, y + 10, { align: 'center' });
  doc.setFont('helvetica', 'italic'); doc.setFontSize(9.5); doc.setTextColor(60, 60, 60);
  doc.text(pdfSafe(nairaInWords(a.amount)), W / 2, y + 16.5, { align: 'center' });
  y += 28;

  // The rows.
  const labelW = 58;
  doc.setTextColor(20, 20, 20); doc.setLineWidth(0.2); doc.setDrawColor(210, 210, 210);
  for (const [label, value] of ackRows(a)) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    const lines = doc.splitTextToSize(pdfSafe(value), inner - labelW - 2) as string[];
    const h = Math.max(1, lines.length) * 4.6 + 3;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(90, 90, 90);
    doc.text(pdfSafe(label), M, y + 5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(20, 20, 20);
    doc.text(lines, M + labelW, y + 5);
    y += h;
    doc.line(M, y, W - M, y);
  }

  y += 10;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(40, 40, 40);
  const closing = a.kind === 'assessment_fee'
    ? 'We acknowledge with thanks the payment above. It pays for the home assessment visit only and is separate from the fees of any care plan that follows.'
    : a.kind === 'teleconsult'
      ? 'We acknowledge with thanks the payment above for the video consultation.'
      : 'We acknowledge with thanks the payment above towards the home-care plan.';
  const closingLines = doc.splitTextToSize(pdfSafe(closing), inner) as string[];
  doc.text(closingLines, M, y);
  y += closingLines.length * 4.6 + 4;
  doc.setFontSize(8.5); doc.setTextColor(90, 90, 90);
  doc.text(doc.splitTextToSize('Please keep this acknowledgement with your records. Pay the practice only - never a staff member directly.', inner) as string[], M, y);

  doc.setFontSize(7.5); doc.setTextColor(130, 130, 130);
  doc.text(pdfSafe(`${a.practice.name} - ${a.number} - generated by AstroHEALTH`), W / 2, doc.internal.pageSize.getHeight() - 10, { align: 'center' });
  return doc;
}

export type AckDelivery = 'shared' | 'downloaded' | 'cancelled';

/**
 * Opens the phone's share sheet with the PDF attached (the user picks
 * WhatsApp or another app and the person); where files cannot be shared,
 * downloads it instead. Nothing is sent without the user choosing.
 */
export async function shareOrDownloadAck(a: Acknowledgement): Promise<AckDelivery> {
  const doc = await renderAckPdf(a);
  const name = ackFileName(a);
  const blob = doc.output('blob') as Blob;
  const file = typeof File !== 'undefined' ? new File([blob], name, { type: 'application/pdf' }) : null;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (file && nav?.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Acknowledgement of payment', text: ackShareText(a) });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      // Some browsers refuse at the last step: fall back to the download.
    }
  }
  doc.save(name);
  return 'downloaded';
}

export async function downloadAck(a: Acknowledgement): Promise<void> {
  (await renderAckPdf(a)).save(ackFileName(a));
}
