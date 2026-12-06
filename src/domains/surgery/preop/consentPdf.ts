/**
 * The consent PDF: ONE renderer for the consent built from the procedure
 * review (consent.ts buildConsentDraft), in two forms —
 *
 *   blank   the printable copy for paper signing (then uploaded as the
 *           surgery's 'consent' attachment), with empty signature and
 *           thumbprint boxes;
 *   signed  the frozen record: the same text, the consent record (capacity,
 *           who signed and how, teach-back, questions, language, device,
 *           date and time), the signature / thumbprint images, and the
 *           content SHA-256 on every page.
 *
 * Drawn with the shared pdfUtils helpers through createSafePDF.
 */
import type jsPDF from 'jspdf';
import { format } from 'date-fns';
import { addBrandedFooter, addBrandedHeader, addPatientInfoBox, addSectionTitle, checkNewPage, type PDFPatientInfo } from '../../../utils/pdfUtils';
import { PDF_FONTS, PDF_FONT_SIZES, PDF_MARGINS } from '../../../utils/pdfConfig';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import type { ConsentDraft } from '../../clinical/procedureReview/types';
import { PATIENT_DECLARATION, SIGNATURE_LABELS, bullets, paragraph, signatureBlock } from '../utils/surgicalDocumentGenerator';
import type { ConsentSignature, FrozenConsentContent } from './types';

export interface ConsentPdfInput {
  draft: ConsentDraft;
  patient: PDFPatientInfo;
  hospitalName?: string;
  surgeonName?: string;
  scheduledDate?: Date | string;
}

export interface SignedConsentPdf {
  content: FrozenConsentContent;
  contentHash: string;
  /** Signature / thumbprint images by role (data URLs), drawn on the record. */
  images: Partial<Record<ConsentSignature['role'], string>>;
}

const ROLE_LABEL: Record<ConsentSignature['role'], string> = {
  patient: 'Patient',
  representative: 'Parent / guardian / representative',
  witness: 'Witness',
  interpreter: 'Interpreter',
  surgeon: 'Surgeon confirming the explanation given',
};
const METHOD_LABEL: Record<ConsentSignature['method'], string> = {
  signature: 'signed on screen',
  thumbprint_photo: 'thumbprint (photographed)',
  thumbprint_on_paper: 'thumbprint applied on the printed copy',
};

const when = (iso: string) => format(new Date(iso), 'd MMM yyyy, HH:mm');
const yes = (b: boolean) => (b ? 'Yes' : 'No');

function header(doc: jsPDF, i: ConsentPdfInput, signed?: SignedConsentPdf): number {
  let y = addBrandedHeader(doc, {
    title: signed ? 'SIGNED CONSENT FOR SURGERY' : 'INFORMATION AND CONSENT FOR SURGERY',
    subtitle: i.draft.procedureName,
    hospitalName: i.hospitalName || 'AstroHEALTH',
  });
  const sched = i.scheduledDate ? new Date(i.scheduledDate) : null;
  y = addPatientInfoBox(doc, y, i.patient, {
    ...(i.surgeonName ? { Surgeon: i.surgeonName } : {}),
    ...(sched && !Number.isNaN(sched.getTime()) ? { 'Planned date': format(sched, 'd MMM yyyy') } : {}),
    ...(signed ? { 'Consent version': String(signed.content.version) } : {}),
  });
  return y + 4;
}

/** An image signature with its label; returns the next y. */
function imageBlock(doc: jsPDF, label: string, s: ConsentSignature, image: string | undefined, y: number): number {
  let yy = checkNewPage(doc, y, 40);
  doc.setFont(PDF_FONTS.primary, 'bold');
  doc.setFontSize(PDF_FONT_SIZES.body);
  doc.text(label, PDF_MARGINS.left, yy);
  yy += 3;
  if (image) {
    try {
      const props = doc.getImageProperties(image);
      const h = 22;
      const w = Math.min(80, (props.width / props.height) * h);
      doc.addImage(image, props.fileType || 'PNG', PDF_MARGINS.left, yy, w, h);
    } catch { /* an unreadable image: the line below still records the signer */ }
    yy += 24;
  } else {
    yy += 4;
  }
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(PDF_MARGINS.left, yy, PDF_MARGINS.left + 80, yy);
  yy += 4;
  doc.setFont(PDF_FONTS.primary, 'normal');
  doc.setFontSize(PDF_FONT_SIZES.footnote);
  doc.text(`${s.name}${s.relationship ? ` (${s.relationship})` : ''} - ${METHOD_LABEL[s.method]} - ${when(s.at)}`, PDF_MARGINS.left, yy);
  return yy + 8;
}

/** Draw the consent; signed when `signed` is given, else the blank printable copy. */
export function renderConsentPdf(i: ConsentPdfInput, signed?: SignedConsentPdf): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4');
  const width = doc.internal.pageSize.getWidth() - PDF_MARGINS.left * 2;
  let y = header(doc, i, signed);
  for (const s of i.draft.sections) {
    y = checkNewPage(doc, y, 24);
    y = addSectionTitle(doc, y, s.title.toUpperCase());
    y += 2;
    if (s.body) y = paragraph(doc, s.body, y, width);
    if (s.bullets?.length) y = bullets(doc, s.bullets, y, width);
    y += 4;
  }

  y = checkNewPage(doc, y, 60);
  y = addSectionTitle(doc, y, 'PATIENT DECLARATION');
  y += 2;
  y = paragraph(doc, PATIENT_DECLARATION, y, width);
  y += 4;

  if (!signed) {
    const lines = [
      `Anaesthetic agreed: ${i.draft.anaesthesiaOptions.join(' / ') || '________________'}`,
      ...(i.draft.photography ? ['Clinical photography:   [  ] Yes   [  ] No'] : []),
      ...(i.draft.bloodProducts !== 'unlikely' ? ['Blood transfusion if needed:   [  ] Yes   [  ] No'] : []),
      ...(i.draft.specimen ? ['[  ] I understand tissue will be sent for laboratory examination'] : []),
      '[  ] The patient explained the operation and its main risks back (teach-back)',
      '[  ] Questions were invited and answered',
      'Language used: English          Interpreter: [  ] No  [  ] Yes, name: ______________',
      'If signed by a parent / guardian / representative: name, relationship and reason: ________________________________',
      'A patient who cannot write may give a thumbprint in the signature box; a witness then signs.',
    ];
    y = bullets(doc, lines, y, width);
    y += 4;
    for (const label of SIGNATURE_LABELS) y = signatureBlock(doc, label, y);
  } else {
    const c = signed.content;
    y = checkNewPage(doc, y, 60);
    y = addSectionTitle(doc, y, 'CONSENT RECORD');
    y += 2;
    y = bullets(doc, [
      `Signed by: ${c.signer === 'patient' ? 'the patient' : `a representative${c.representative ? ` - ${c.representative.name} (${c.representative.relationship}); reason: ${c.representative.reason}` : ''}`}`,
      `Capacity: ${c.capacity === 'has_capacity' ? 'the patient has capacity to consent' : c.capacity === 'child' ? 'child - consent by parent / guardian' : 'the patient lacks capacity for this decision'}`,
      `Teach-back done: ${yes(c.teachBack)}. Questions invited and answered: ${yes(c.questionsAnswered)}${c.questionsNote ? ` (${c.questionsNote})` : ''}`,
      `Language used: ${c.language}. Interpreter: ${c.interpreterUsed ? 'yes' : 'no'}`,
      `Anaesthetic agreed: ${c.anaesthesiaAgreed}`,
      ...(c.draft.photography ? [`Clinical photography: ${c.photographyConsent}`] : []),
      ...(c.draft.bloodProducts !== 'unlikely' ? [`Blood transfusion if needed: ${c.bloodConsent.replace('_', ' ')}`] : []),
      ...(c.draft.specimen ? [`Tissue for laboratory examination acknowledged: ${yes(c.specimenAcknowledged)}`] : []),
      `Signed: ${when(c.signedAt)} on ${c.device}`,
      `Consenting clinician: ${c.clinician.name || c.clinician.id}`,
      ...(c.remote ? [
        `Signed by the ${c.signer === 'patient' ? 'patient' : 'representative'} on their own phone through a PIN-protected consent link, submitted ${when(c.remote.submittedAt)} (phone ${c.remote.signerPhone}); countersigned by the surgeon ${when(c.signedAt)}`,
        `Teach-back in the ${c.signer === 'patient' ? 'patient' : 'representative'}'s own words: "${c.remote.teachBackText}"`,
        ...(c.remote.questions ? [`Questions written on the link: "${c.remote.questions}"`] : []),
        `On the link: ${c.remote.questionsChoice === 'speak_to_surgeon' ? 'asked to speak to the surgeon before signing' : 'no more questions'}${c.remote.surgeonAnswer ? `. Surgeon's note: ${c.remote.surgeonAnswer}` : ''}`,
      ] : []),
    ], y, width);
    y += 4;
    const order: ConsentSignature['role'][] = ['patient', 'representative', 'witness', 'interpreter', 'surgeon'];
    for (const role of order) {
      for (const s of c.signatures.filter(x => x.role === role)) y = imageBlock(doc, ROLE_LABEL[role], s, signed.images[role], y);
    }
    y = checkNewPage(doc, y, 16);
    doc.setFont(PDF_FONTS.primary, 'normal');
    doc.setFontSize(PDF_FONT_SIZES.footnote);
    const note = doc.splitTextToSize(`This consent is frozen. Content SHA-256: ${signed.contentHash}. Any change to it needs a new consent version, signed again.`, width) as string[];
    for (const l of note) { doc.text(l, PDF_MARGINS.left, y); y += 4; }
  }

  const pages = doc.getNumberOfPages();
  const footer = signed
    ? `Signed consent v${signed.content.version} - SHA-256 ${signed.contentHash.slice(0, 16)}`
    : 'Printed for signing on paper: upload the signed copy to the surgery.';
  for (let p = 1; p <= pages; p++) { doc.setPage(p); addBrandedFooter(doc, p, pages, footer); }
  return doc;
}

export const consentFileName = (patientName: string, version?: number) =>
  `consent-${(patientName || 'patient').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}${version ? `-v${version}` : '-blank'}-${format(new Date(), 'yyyy-MM-dd')}.pdf`;
