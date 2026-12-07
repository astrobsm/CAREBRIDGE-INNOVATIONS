/**
 * The pre-operative package: everything built for a patient once an operation
 * is booked — investigations, pre-op counselling (with fasting and medicine
 * instructions), the post-op care plan, post-op counselling and expectations,
 * and the ONE written consent (from the procedure review's consent builder),
 * with its signed, frozen versions.
 *
 * Stored on the surgery (Surgery.preopPackage, cloud surgeries.preop_package
 * JSONB). Signature images and the signed PDF are NOT stored here: the PDF is
 * a surgery attachment (scannedDocuments, kind 'consent'); this record keeps
 * the frozen content, its SHA-256 and the PDF's SHA-256.
 */
import type { ConsentDraft } from '../../clinical/procedureReview/types';

export type PackageSectionId =
  | 'investigations' | 'preop_counselling' | 'fasting' | 'medicines'
  | 'postop_care' | 'postop_counselling';

export const PACKAGE_SECTIONS: { id: PackageSectionId; title: string; audience: 'patient' | 'clinician' }[] = [
  { id: 'investigations', title: 'Pre-operative investigations', audience: 'clinician' },
  { id: 'preop_counselling', title: 'Pre-operative counselling', audience: 'patient' },
  { id: 'fasting', title: 'Fasting', audience: 'patient' },
  { id: 'medicines', title: 'Medicines before the operation', audience: 'patient' },
  { id: 'postop_care', title: 'Post-operative care plan', audience: 'clinician' },
  { id: 'postop_counselling', title: 'Post-operative counselling and expectations', audience: 'patient' },
];

export interface PackageItem {
  /** `${section}:${hash of the template text}` for a template line; random for a clinician's. */
  id: string;
  text: string;
  /** Why the line is there (clinician-facing). */
  why?: string;
  /** A sub-heading inside the section (e.g. 'Analgesia', 'Wound care'). */
  group?: string;
  source: 'template' | 'clinician';
  /** The text as the template wrote it: an item whose text differs was edited. */
  templateText?: string;
  removed?: boolean;
  /** Investigations: the protocol type, how strongly it is required, and the request catalogue code. */
  investigation?: { protocolType?: string; requirement?: string; catalogCode?: string };
  /** Post-op counselling: a follow-up visit, days from the operation, when it can be dated. */
  followUpDay?: number;
}

export interface PackageSection {
  id: PackageSectionId;
  items: PackageItem[];
  accepted?: { at: string; by: string; byName?: string };
}

/** What the template produced, before any clinician edit. */
export interface PackageTemplate {
  moduleId: string | null;
  moduleName: string | null;
  sections: { id: PackageSectionId; items: PackageItem[] }[];
  consent: ConsentDraft | null;
  /** Hash of the template content: a rebuild with the same hash has nothing new. */
  hash: string;
}

export interface ConsentSignature {
  role: 'patient' | 'representative' | 'witness' | 'interpreter' | 'surgeon';
  name: string;
  method: 'signature' | 'thumbprint_photo' | 'thumbprint_on_paper';
  /** Relationship to the patient (representative). */
  relationship?: string;
  at: string;
  /** SHA-256 of the image; the image itself is only in the signed PDF. */
  imageHash?: string;
}

/**
 * A consent the patient signed on their own phone through a consent link
 * (src/domains/consent-share), countersigned by the surgeon on the staff
 * device. Absent for on-screen signing, so older records hash as before.
 */
export interface RemoteSigningRecord {
  linkId: string;
  submissionId: string;
  /** When the patient pressed Submit (the server's time). */
  submittedAt: string;
  signerPhone: string;
  /** The patient's own words: what operation and its main risks. */
  teachBackText: string;
  questions?: string;
  questionsChoice: 'none' | 'speak_to_surgeon';
  /** The surgeon's note on answering the questions (required when the patient asked to speak to the surgeon). */
  surgeonAnswer?: string;
}

/** The consent as signed: frozen, and hashed. */
export interface FrozenConsentContent {
  surgeryId: string;
  patientId: string;
  version: number;
  procedureName: string;
  draft: ConsentDraft;
  /** Hash of the draft alone: the package compares it to see whether the consent changed since signing. */
  draftHash: string;
  capacity: 'has_capacity' | 'lacks_capacity' | 'child';
  signer: 'patient' | 'representative';
  representative?: { name: string; relationship: string; reason: string };
  interpreterUsed: boolean;
  language: 'English';
  teachBack: boolean;
  questionsAnswered: boolean;
  questionsNote?: string;
  anaesthesiaAgreed: string;
  photographyConsent: 'yes' | 'no';
  bloodConsent: 'yes' | 'no' | 'not_applicable';
  specimenAcknowledged: boolean;
  signatures: ConsentSignature[];
  device: string;
  signedAt: string;
  clinician: { id: string; name?: string };
  remote?: RemoteSigningRecord;
}

export interface SignedConsentRecord {
  id: string;
  version: number;
  status: 'signed' | 'superseded' | 'withdrawn';
  content: FrozenConsentContent;
  /** SHA-256 of canonicalJson(content). Printed on the PDF. */
  contentHash: string;
  /** SHA-256 of the PDF data URL as stored. */
  pdfHash?: string;
  /** The scannedDocuments row holding the signed PDF. */
  documentId?: string;
  signedAt: string;
  supersededAt?: string;
  withdrawal?: { at: string; by: string; byName?: string; reason: string };
}

export interface PreopPackage {
  schema: 1;
  builtAt: string;
  builtBy?: string;
  builtByName?: string;
  /** Who asked for it: the Surgical workflow booking or an approved clerking-plan procedure line. */
  source: { kind: 'workflow' } | { kind: 'clerking_plan'; planId: string; lineId: string };
  moduleId: string | null;
  moduleName: string | null;
  sections: PackageSection[];
  /** The consent as it will be signed (editable until signed; a change after signing needs a new version). */
  consent: ConsentDraft | null;
  consentEdited?: boolean;
  /** The last template applied, to tell clinician edits from template changes. */
  template: PackageTemplate;
  /** A newer template than the one applied (rebuild found changes): shown as a diff, applied only on request. */
  pendingTemplate?: PackageTemplate;
  consents: SignedConsentRecord[];
  /** The patient withdrew consent: no consent counts until a new one is signed. */
  consentWithdrawnAt?: string;
  investigationRequest?: { bundleId: string; at: string; by: string; codes: string[] };
  /**
   * Documents and pictures already on the patient's record (scanned reports,
   * patient photos) attached to this operation in the workflow's Uploads step,
   * without copying them. Read by patient-record getPatientDocuments.
   */
  attachedDocuments?: import('../../patient-record/documents').AttachedDocumentRef[];
}
