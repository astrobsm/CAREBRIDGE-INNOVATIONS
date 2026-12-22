/**
 * Home-care PDFs, drawn with the shared pdfUtils helpers through createSafePDF
 * (Helvetica has no naira sign: amounts print as "NGN").
 *
 *   plan        the plan as the patient's link shows it (patientDocument):
 *               plan sections, team, schedule, fees, payment instructions;
 *   fees        the fee summary on its own;
 *   agreement   the agreement text, with — once signed — the signer, the
 *               ticked terms, the signature image, the time and the SHA-256.
 *               The text is re-built from the enrolment; if its hash no
 *               longer matches the signed hash the PDF says so plainly.
 */
import type jsPDF from 'jspdf';
import { format } from 'date-fns';
import { addBrandedFooter, addBrandedHeader, addPatientInfoBox, addSectionTitle, checkNewPage, type PDFPatientInfo } from '../../utils/pdfUtils';
import { PDF_FONTS, PDF_FONT_SIZES, PDF_MARGINS } from '../../utils/pdfConfig';
import { createSafePDF } from '../../utils/pdfTextSafe';
import { bullets, paragraph, signatureBlock } from '../surgery/utils/surgicalDocumentGenerator';
import { agreementVersionFor, documentHash, patientDocument, patientName, type PatientBasics } from './documents';
import { FEES_EXCLUSION_NOTICE } from './intake';
import { nairaPdf } from './fees';
import { NEXT_OF_KIN_ORDER, SIGNER_CAPACITY_LABEL, type HomeCareEnrolment, type HomeCareSettings, type PatientLinkDocument } from './types';
import { recordFromAgreement, type CertificateInput } from './certificate';
import { renderSignedCopyPdf, signedCopyFileName } from './signedCopyPdf';

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : format(d, 'd MMM yyyy, HH:mm'); };
const width = (doc: jsPDF) => doc.internal.pageSize.getWidth() - PDF_MARGINS.left * 2;
/** Strip characters Helvetica cannot draw that the sanitiser would otherwise mangle. */
const pdfText = (s: string) => s.replace(/₦/g, 'NGN ').replace(/[→]/g, '->').replace(/[✓]/g, '[x]').replace(/[–—]/g, '-');

function info(p: PatientBasics, e: HomeCareEnrolment): PDFPatientInfo {
  return { name: patientName(p), hospitalNumber: p.hospitalNumber || '-', gender: p.gender, address: e.address?.houseAddress };
}

function section(doc: jsPDF, y: number, title: string, lines: string[], asBullets = true): number {
  let yy = checkNewPage(doc, y, 24);
  yy = addSectionTitle(doc, yy, pdfText(title).toUpperCase());
  yy += 2;
  const clean = lines.map(pdfText).filter(Boolean);
  if (asBullets) yy = bullets(doc as ReturnType<typeof createSafePDF>, clean, yy, width(doc));
  else for (const l of clean) yy = paragraph(doc as ReturnType<typeof createSafePDF>, l, yy, width(doc)) + 1;
  return yy + 4;
}

/** The fee lines; `asSigned` (the agreement PDF) prints the exclusion only when the signed document carries it. */
function feeLines(d: PatientLinkDocument, asSigned = false): string[] {
  const f = d.fees;
  return [
    ...f.lines.map(l => `${l.label}: ${nairaPdf(l.amount)}${l.note ? ` (${l.note})` : ''}`),
    `Per week: ${nairaPdf(f.perWeek)}`,
    `Whole package (${f.weeks} week${f.weeks === 1 ? '' : 's'}): ${nairaPdf(f.packageTotal)}`,
    `To pay before care starts: ${nairaPdf(f.requiredUpfront)} - ${f.upfrontLabel}`,
    ...(asSigned && !f.excludedNotice ? [] : [`NOT INCLUDED: ${f.excludedNotice ?? FEES_EXCLUSION_NOTICE}`]),
  ];
}

function paymentLines(d: PatientLinkDocument): string[] {
  return [
    d.payment.bankName && `Bank: ${d.payment.bankName}`,
    d.payment.accountName && `Account name: ${d.payment.accountName}`,
    d.payment.accountNumber && `Account number: ${d.payment.accountNumber}`,
    d.payment.note,
    'Pay the practice only - never a team member directly - and keep your receipt.',
  ].filter(Boolean) as string[];
}

function footers(doc: jsPDF, text: string) {
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); addBrandedFooter(doc, p, pages, text); }
}

function header(doc: jsPDF, title: string, d: PatientLinkDocument, e: HomeCareEnrolment, p: PatientBasics): number {
  const y = addBrandedHeader(doc, { title, subtitle: patientName(p), hospitalName: d.practice.name || 'AstroHEALTH' });
  return addPatientInfoBox(doc, y, info(p, e), {
    ...(d.schedule.startDate ? { Start: d.schedule.startDate } : {}),
    Weeks: String(d.schedule.weeks),
    'Visits a week': String(d.schedule.visitsPerWeek),
  }) + 4;
}

/** The home-care plan (what the patient's link shows, minus the agreement). */
export function renderPlanPdf(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date = new Date()): jsPDF {
  const d = patientDocument(e, p, s, now, agreementVersionFor(e));
  const doc = createSafePDF('p', 'mm', 'a4');
  let y = header(doc, 'HOME-CARE PLAN', d, e, p);
  y = section(doc, y, 'Care team', d.team.map(m => `${m.role}${m.name ? ` - ${m.name}` : ''}${m.isLead ? ' (lead)' : ''}${m.visitsPerWeek ? `, ${m.visitsPerWeek} visit(s) a week` : ''}${m.weeks ? ` for ${m.weeks} week(s)` : ''}`));
  for (const sec of d.plan) y = section(doc, y, sec.title, sec.lines);
  y = section(doc, y, 'Fees', feeLines(d));
  if (d.payment.accountNumber || d.payment.note) y = section(doc, y, 'How to pay', paymentLines(d));
  section(doc, y, 'Contacts', [d.practice.phone && `Practice: ${d.practice.phone}`, d.practice.email, d.safeguarding.lead && `Safeguarding lead: ${d.safeguarding.lead}${d.safeguarding.phone ? ` (${d.safeguarding.phone})` : ''}`].filter(Boolean) as string[]);
  footers(doc, `Home-care plan - printed ${format(now, 'd MMM yyyy')} - SHA-256 ${documentHash(d).slice(0, 16)}`);
  return doc;
}

/** The fee summary alone. */
export function renderFeesPdf(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date = new Date()): jsPDF {
  const d = patientDocument(e, p, s, now, agreementVersionFor(e));
  const doc = createSafePDF('p', 'mm', 'a4');
  let y = header(doc, 'HOME-CARE FEE SUMMARY', d, e, p);
  y = section(doc, y, 'Fees', feeLines(d));
  if (d.payment.accountNumber || d.payment.note) y = section(doc, y, 'How to pay', paymentLines(d));
  const paid = (e.payments ?? []).filter(x => !x.voidedAt);
  if (paid.length) y = section(doc, y, 'Payments received', paid.map(x => `${x.date}: ${nairaPdf(x.amount)} by ${x.method}${x.reference ? `, ref ${x.reference}` : ''}${x.receivedByName ? `, received by ${x.receivedByName}` : ''}`));
  section(doc, y, 'Terms', ['Care starts only after the agreement is signed and the amount above is received.', 'Visits cancelled with less notice than the agreement states may be charged. Refunds follow the agreement.'], true);
  footers(doc, `Fee summary - printed ${format(now, 'd MMM yyyy')}`);
  return doc;
}

export interface AgreementPdfResult { doc: jsPDF; hashMatches: boolean | null }

/** The agreement; with the signature record when the enrolment holds one. */
export function renderAgreementPdf(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date = new Date()): AgreementPdfResult {
  const d = patientDocument(e, p, s, now, agreementVersionFor(e));
  const hash = documentHash(d);
  const signed = e.agreement ?? null;
  const hashMatches = signed ? signed.contentHash === hash : null;
  const doc = createSafePDF('p', 'mm', 'a4');
  let y = header(doc, signed ? 'SIGNED HOME-CARE AGREEMENT' : 'HOME-CARE AGREEMENT', d, e, p);
  const w = width(doc);
  y = paragraph(doc as ReturnType<typeof createSafePDF>, pdfText(`${d.agreement.title} - version ${d.agreement.version}`), y, w) + 3;
  d.agreement.sections.forEach((sec, i) => { y = section(doc, y, `${i + 1}. ${sec.title}`, sec.paragraphs, false); });
  y = section(doc, y, 'Fees in this agreement', feeLines(d, true));

  if (!signed) {
    y = section(doc, y, 'Statements to confirm', d.agreement.clauses.map(c => `[  ] ${c.text}`));
    y = signatureBlock(doc as ReturnType<typeof createSafePDF>, 'Signature of patient / parent or guardian / representative', y);
    y = paragraph(doc as ReturnType<typeof createSafePDF>, 'Name, capacity (patient / parent or guardian / relative / representative), relationship and reason the patient is not signing: ______________________________', y, w);
  } else {
    const sg = signed.signer;
    y = section(doc, y, 'Signature record', [
      `Signed by: ${sg.name} - ${SIGNER_CAPACITY_LABEL[sg.capacity] ?? sg.capacity}${sg.relationship ? ` (${sg.relationship})` : ''}`,
      ...(sg.reasonPatientNotSigning ? [`Why the patient did not sign: ${sg.reasonPatientNotSigning}`] : []),
      ...(sg.parentalResponsibility != null ? [`Parental responsibility confirmed: ${sg.parentalResponsibility ? 'yes' : 'no'}`] : []),
      ...(sg.childAssent ? [`Child's assent: ${sg.childAssent}`] : []),
      ...(sg.patientLacksCapacity != null ? [`Patient unable to decide: ${sg.patientLacksCapacity ? `yes${sg.capacityConcern ? ` - ${sg.capacityConcern}` : ''}` : 'no'}`] : []),
      ...(sg.kinRank ? [`Next-of-kin order: ${NEXT_OF_KIN_ORDER.find(k => k.id === sg.kinRank)?.label ?? sg.kinRank}${sg.noHigherKin ? ' - no one higher available and willing (confirmed)' : ''}`] : []),
      ...(signed.youngPerson ? [signed.youngPerson.unable
        ? `The patient (16 or 17) was unable to sign: ${signed.youngPerson.unableReason ?? ''}`
        : `Also signed by the patient (16 or 17): ${signed.youngPerson.name ?? ''}`] : []),
      `Signed: ${when(signed.signedAt)}${signed.device ? ` on ${signed.device.slice(0, 80)}` : ''}`,
      `Accepted by the practice: ${signed.acceptedByName || signed.acceptedBy}, ${when(signed.acceptedAt)}`,
      `Agreement version: ${signed.agreementVersion}`,
    ]);
    y = section(doc, y, 'Statements confirmed', d.agreement.clauses.map(c => `${signed.clauses.includes(c.id) ? '[x]' : '[  ]'} ${c.text}`));
    y = checkNewPage(doc, y, 40);
    try {
      const props = doc.getImageProperties(signed.signatureDataUrl);
      const h = 22;
      doc.addImage(signed.signatureDataUrl, 'PNG', PDF_MARGINS.left, y, Math.min(80, (props.width / props.height) * h), h);
    } catch { /* unreadable image: the record above still names the signer */ }
    y += 26;
    doc.setFont(PDF_FONTS.primary, 'normal');
    doc.setFontSize(PDF_FONT_SIZES.footnote);
    const note = hashMatches
      ? `Content SHA-256 (as signed and as printed): ${signed.contentHash}`
      : `WARNING: the plan or agreement has changed since it was signed. Signed SHA-256: ${signed.contentHash}. This print (current text) SHA-256: ${hash}. A new signature is needed.`;
    for (const l of doc.splitTextToSize(note, w) as string[]) { doc.text(l, PDF_MARGINS.left, y); y += 4; }
  }
  y = checkNewPage(doc, y, 14);
  doc.setFont(PDF_FONTS.primary, 'italic');
  doc.setFontSize(PDF_FONT_SIZES.footnote);
  for (const l of doc.splitTextToSize(pdfText(d.agreement.reviewNotice), w) as string[]) { doc.text(l, PDF_MARGINS.left, y); y += 4; }
  footers(doc, signed ? `Signed agreement ${signed.agreementVersion} - SHA-256 ${signed.contentHash.slice(0, 16)}` : `Agreement ${d.agreement.version} - unsigned`);
  return { doc, hashMatches };
}

/**
 * The signer's copy with the signing certificate, as the staff see it: the
 * same PDF the signer downloads from the link (signedCopyPdf.ts), with the
 * plan and agreement rebuilt from the enrolment. If the plan has changed
 * since it was signed, the certificate says so; its fingerprints are the
 * signed ones either way.
 */
export function signedCopyInput(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date = new Date()): CertificateInput | null {
  const a = e.agreement;
  if (!a) return null;
  const d = patientDocument(e, p, s, now, agreementVersionFor(e));
  const hash = documentHash(d);
  return {
    document: d, documentMatches: hash === a.contentHash, ...(hash === a.contentHash ? {} : { documentHash: hash }),
    record: recordFromAgreement(a), signedAt: a.signedAt, device: a.device, ip: a.ip, userAgent: a.userAgent,
    linkReference: a.shareId, submissionReference: a.submissionId,
    status: 'accepted', acceptedByName: a.acceptedByName || a.acceptedBy, acceptedAt: a.acceptedAt,
  };
}

export async function renderSignedCopyForStaff(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date = new Date()): Promise<{ doc: jsPDF; fileName: string; documentMatches: boolean } | null> {
  const input = signedCopyInput(e, p, s, now);
  if (!input) return null;
  const doc = await renderSignedCopyPdf(input);
  return { doc, fileName: signedCopyFileName(patientName(p), input.signedAt), documentMatches: input.documentMatches };
}

export const homeCareFileName =(kind: 'plan' | 'fees' | 'agreement', p: PatientBasics, now: Date = new Date()) =>
  `home-care-${kind}-${patientName(p).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${format(now, 'yyyy-MM-dd')}.pdf`;
