/**
 * The signing certificate of a home-care agreement (agreement v3, clause
 * "The whole agreement, changes and signature"): what was signed, by whom,
 * when, on which link, and the fingerprints that let anyone check it. Pure;
 * used by the signer's copy on the public link AND by the staff copy on the
 * enrolment page (signedCopyPdf.ts), so both print the same certificate.
 *
 * Only what is stored is printed: the signer's own entries, the server time,
 * the internet address and browser the server recorded with the submission
 * (home_care_submissions.ip / user_agent), the device text the signing page
 * sent, and the link / submission ids. Nothing is inferred.
 *
 * Two fingerprints:
 *   agreement fingerprint  the SHA-256 of the plan + agreement document shown
 *                          on the link (contentHash) — what the signature covers;
 *   signing record         the SHA-256 of the signature record itself: version,
 *                          contentHash, the signer's details, the key terms
 *                          ticked, the signature image and — for a 16- or
 *                          17-year-old — the young person's signature or the
 *                          reason they could not sign. Rebuilt the same way from
 *                          the payload (public) and from the accepted agreement
 *                          (staff), so the two copies agree.
 */

import { hashOf } from '../surgery/preop/sha256';
import {
  NEXT_OF_KIN_ORDER, SIGNER_CAPACITY_LABEL, type PatientLinkDocument, type PatientSubmissionPayload, type SignedAgreement,
  type SignerDetails, type YoungPersonSignature,
} from './types';

export interface SignatureRecord {
  agreementVersion: string;
  contentHash: string;
  signer: SignerDetails;
  clauses: string[];
  /** Base64 PNG of the signer's signature (no data: prefix). */
  signature: string;
  youngPerson?: YoungPersonSignature;
}

const PNG_PREFIX = /^data:image\/png;base64,/;

export const recordFromPayload = (p: PatientSubmissionPayload): SignatureRecord => ({
  agreementVersion: p.agreementVersion, contentHash: p.contentHash, signer: p.signer, clauses: p.clauses,
  signature: p.signature?.data ?? '', ...(p.youngPerson ? { youngPerson: p.youngPerson } : {}),
});

export const recordFromAgreement = (a: SignedAgreement): SignatureRecord => ({
  agreementVersion: a.agreementVersion, contentHash: a.contentHash, signer: a.signer, clauses: a.clauses,
  signature: (a.signatureDataUrl ?? '').replace(PNG_PREFIX, ''), ...(a.youngPerson ? { youngPerson: a.youngPerson } : {}),
});

export const signingRecordHash = (r: SignatureRecord) => hashOf({
  v: 1, agreementVersion: r.agreementVersion, contentHash: r.contentHash, signer: r.signer, clauses: r.clauses,
  signature: r.signature, ...(r.youngPerson ? { youngPerson: r.youngPerson } : {}),
});

export interface CertificateInput {
  /** The plan + agreement document: the link's frozen snapshot (public), or rebuilt from the enrolment (staff). */
  document: PatientLinkDocument;
  /** Whether `document` hashes to the record's contentHash. */
  documentMatches: boolean;
  /** The SHA-256 of `document` when it does not match (the staff copy of a plan changed since). */
  documentHash?: string;
  record: SignatureRecord;
  /** Server time of the submission. */
  signedAt: string;
  device?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  linkReference?: string | null;
  submissionReference?: string | null;
  linkSentBy?: string | null;
  status?: 'pending' | 'accepted' | 'rejected';
  acceptedByName?: string | null;
  acceptedAt?: string | null;
}

export interface CertificateRow { label: string; value: string }

export const CERTIFICATE_TITLE = 'Signing certificate';

/** A time as the practice reads it (Lagos), with the exact UTC time after it. */
export function certificateTime(iso: string | null | undefined): string {
  if (!iso) return 'not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d);
  return `${local} (Nigeria time, WAT) — ${d.toISOString()}`;
}

const kinLabel = (id?: string) => NEXT_OF_KIN_ORDER.find(k => k.id === id)?.label;
const ASSENT_TEXT: Record<string, string> = { given: 'the child agrees', declined: 'the child does not agree', unable: 'the child cannot say' };

function youngPersonText(y: YoungPersonSignature | undefined): string | null {
  if (!y) return null;
  if (y.unable) return `${y.name?.trim() ? `${y.name.trim()} (the patient, aged 16 or 17)` : 'The patient (aged 16 or 17)'} was unable to sign. Reason recorded: ${y.unableReason ?? ''}`;
  return `${y.name ?? ''} (the patient, aged 16 or 17) signed as well, to show their own agreement.`;
}

/** The rows of the certificate, in order. */
export function certificateRows(c: CertificateInput): CertificateRow[] {
  const r = c.record;
  const s = r.signer;
  const d = c.document;
  const rows: CertificateRow[] = [];
  const add = (label: string, value: string | null | undefined | false) => { if (value) rows.push({ label, value }); };
  add('Agreement', `${d.agreement.title}, version ${r.agreementVersion}`);
  add('Practice', d.practice.name);
  add('Patient', `${d.patient.name}${d.patient.hospitalNumber ? ` (hospital number ${d.patient.hospitalNumber})` : ''}`);
  add('Signed by', s.name);
  add('Signed as', `${SIGNER_CAPACITY_LABEL[s.capacity] ?? s.capacity}${s.relationship ? ` — ${s.relationship}` : ''}`);
  add('Place in the next-of-kin order', s.kinRank && `${kinLabel(s.kinRank) ?? s.kinRank} (order: spouse, adult child, parent, adult brother or sister)`);
  add('No one higher in the order available and willing', s.noHigherKin === true && 'Confirmed by the signer');
  add('Why the patient did not sign', s.reasonPatientNotSigning);
  add('Patient unable to decide', s.patientLacksCapacity === undefined ? null : s.patientLacksCapacity ? `Yes, in the signer's view${s.capacityConcern ? `: ${s.capacityConcern}` : ''}` : 'No — the patient asked the signer to sign');
  add('Parental responsibility', s.parentalResponsibility === undefined ? null : s.parentalResponsibility ? 'Confirmed by the signer' : 'Not confirmed');
  add('Child\'s assent', s.childAssent && (ASSENT_TEXT[s.childAssent] ?? s.childAssent));
  add('Also signed by', youngPersonText(r.youngPerson) ?? 'No one else');
  add('Signer\'s phone', s.phone || 'Not given');
  add('Date and time signed', certificateTime(c.signedAt));
  add('Signed on', `The practice's PIN-protected home-care link${c.linkReference ? ` (link reference ${c.linkReference})` : ''}`);
  add('Link sent by', c.linkSentBy);
  add('Submission reference', c.submissionReference);
  add('Internet address (as the server recorded it)', c.ip || 'Not recorded');
  add('Browser (as the server recorded it)', c.userAgent || 'Not recorded');
  add('Device (as the signing page reported it)', c.device || 'Not recorded');
  add('Key terms ticked', `${r.clauses.length} of ${d.agreement.clauses.length}`);
  add('Agreement fingerprint (SHA-256 of the plan and agreement shown)', r.contentHash);
  add('Signing record fingerprint (SHA-256 of the signature record)', signingRecordHash(r));
  add('Status', c.status === 'accepted'
    ? `Accepted by the practice${c.acceptedByName ? ` (${c.acceptedByName})` : ''}${c.acceptedAt ? ` on ${certificateTime(c.acceptedAt)}` : ''}`
    : c.status === 'rejected' ? 'Not accepted by the practice' : 'Received by the practice');
  return rows;
}

/** Notes printed under the rows. */
export function certificateNotes(c: CertificateInput): string[] {
  return [
    ...(c.documentMatches ? [] : [`WARNING: the plan or agreement printed in this copy was rebuilt from the current record and differs from what was signed (this copy's SHA-256: ${c.documentHash ?? 'unknown'}). The agreement fingerprint above is the one that was signed.`]),
    'The agreement fingerprint is the SHA-256 of the plan and agreement exactly as shown on the link when it was signed; the signing record fingerprint covers the signer\'s details, the key terms ticked and the signature image(s). Any change to either gives a different fingerprint.',
    'The electronic signature was made on a link protected by a PIN sent separately, after the signer ticked each key term.',
  ];
}
