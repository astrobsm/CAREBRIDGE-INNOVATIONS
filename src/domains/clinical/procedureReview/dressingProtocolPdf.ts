/**
 * The approved dressing protocol as a PDF, drawn with the review PDF's own
 * renderer (branded header, patient box, footer). Only an approved protocol
 * is drawn: the reviewer approves what the dressing team is handed.
 */
import type { PDFPatientInfo } from '../../../utils/pdfUtils';
import { renderReviewDocument, type ReviewDocument } from './pdf';
import type { ApprovedDressingProtocol } from './dressingProtocol';

export interface DressingProtocolPdfInput {
  protocol: ApprovedDressingProtocol;
  patient: PDFPatientInfo;
  hospitalName?: string;
  /** The review it came from (e.g. "Diabetic foot ulcer review"). */
  reviewName: string;
  /** The wound site, when recorded. */
  site?: string;
  date: Date;
}

export function buildDressingProtocolDocument(i: DressingProtocolPdfInput): ReviewDocument {
  const p = i.protocol;
  const day = i.date.toISOString().slice(0, 10);
  const safeName = (i.patient.name || 'patient').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const sections: ReviewDocument['sections'] = [
    { kind: 'protocol', title: p.phaseLabel, body: `${p.description}. Looks like: ${p.looksLike}.` },
    { kind: 'protocol', title: `Dressing protocol (${p.frequency.toLowerCase()})`, bullets: p.steps },
  ];
  if (p.draftSteps.length) sections.push({ kind: 'protocol', title: 'Also for an indolent wound (DRAFT)', bullets: p.draftSteps.filter(s => !s.startsWith('──')) });
  sections.push({
    kind: 'protocol', title: `Dressing materials to provide (${p.days} days, ${p.changes} dressing change${p.changes === 1 ? '' : 's'})`,
    table: { headers: ['Item', 'Quantity'], rows: p.materials.map(m => [m.name, `${m.quantity} ${m.unit}${m.quantity === 1 ? '' : 's'}`]) },
  });
  return {
    title: 'DRESSING PROTOCOL',
    subtitle: i.reviewName,
    hospitalName: i.hospitalName || 'AstroHEALTH',
    patient: i.patient,
    meta: {
      Phase: p.phaseLabel,
      'Wound site': i.site ?? '',
      Frequency: p.frequency,
      'Until the next review': `${p.days} days`,
      Approved: `${p.approvedBy}, ${p.approvedAt.slice(0, 16).replace('T', ' ')}`,
    },
    sections,
    fileName: `dressing-protocol-${safeName}-${day}.pdf`,
    audience: 'clinician',
    footer: `Dressing protocol approved by ${p.approvedBy}.`,
  };
}

/** Build, draw and download. */
export function exportDressingProtocolPDF(i: DressingProtocolPdfInput): void {
  const d = buildDressingProtocolDocument(i);
  renderReviewDocument(d).save(d.fileName);
}
