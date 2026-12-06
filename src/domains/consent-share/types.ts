/**
 * PIN-protected consent links (owner, 6 Dec 2026): the patient (or, for a
 * child or a patient who cannot decide, a parent / guardian) reads the
 * written consent on their own phone, answers the remote teach-back, chooses
 * the anaesthetic and the photography / blood / specimen items the consent
 * asks about, signs with a finger, and submits.
 *
 * Nothing is final until the surgeon countersigns on the staff device: that
 * runs the same signing path as on-screen signing (signConsent), so the result
 * is the same frozen, hashed, PDF'd SignedConsentRecord.
 *
 * No imports: the public page, the staff side and the database function share
 * these limits.
 */

export const CONSENT_PAYLOAD_VERSION = 1;

export const CONSENT_LIMITS = {
  /** base64 characters of the signature PNG (~225 kB of PNG). */
  signatureChars: 300_000,
  text: 4000,
  /** The remote teach-back: at least this many characters of the patient's own words. */
  teachBackMin: 10,
  name: 120,
  relationship: 80,
  reason: 300,
  anaesthesia: 200,
  /** The payload without the signature, in bytes. */
  payloadBytes: 20_000,
} as const;

/** The default life of a consent link; the server keeps it within 1 hour .. 14 days. */
export const CONSENT_LINK_DAYS = 7;

/** A PNG data URL's base64 always starts with the PNG signature (\x89PNG\r\n\x1a\n). */
export const PNG_BASE64_PREFIX = 'iVBORw0KGgo';

/** One section of the consent text, as the on-screen consent sheet shows it. */
export interface LinkConsentSection { title: string; body?: string; bullets?: string[] }

/** The consent as the patient reads it: the draft's sections and the choices it asks for. */
export interface LinkConsentText {
  procedureName: string;
  sections: LinkConsentSection[];
  anaesthesiaOptions: string[];
  photography: boolean;
  bloodProducts: 'unlikely' | 'possible' | 'likely';
  specimen: boolean;
}

/** What the link shows: frozen when the link is made, on the surgeon's device. */
export interface ConsentShareSnapshot {
  v: number;
  patient: { name: string; ageYears: number | null; minor: boolean };
  hospitalName?: string | null;
  surgeonName?: string | null;
  scheduledDate?: string | null;
  consent: LinkConsentText;
  /** The patient declaration printed above the signatures on the consent form. */
  declaration: string;
  /** hashOf(the full consent draft) when the link was made: countersigning refuses if it changed. */
  draftHash: string;
  sharedBy: string;
}

export type ConsentSignedBy = 'patient' | 'representative';
export type RepresentativeCapacity = 'child' | 'lacks_capacity';
export type QuestionsChoice = 'none' | 'speak_to_surgeon';

export interface ConsentLinkPayload {
  v: number;
  kind: 'consent';
  /** Who is signing: their full name, a phone number, and (sent by the page) the device. */
  signer: { name: string; phone: string; device?: string };
  signedBy: ConsentSignedBy;
  /** When a parent / guardian / representative signs. */
  representative?: { relationship: string; reason: string; capacity: RepresentativeCapacity };
  /** "In your own words, what operation are you having and what are its main risks?" */
  teachBack: string;
  questions?: string;
  questionsChoice: QuestionsChoice;
  anaesthesiaAgreed: string;
  /** Only when the consent asks about it. */
  photographyConsent?: 'yes' | 'no';
  bloodConsent?: 'yes' | 'no';
  specimenAcknowledged?: true;
  /** The drawn signature: PNG, base64 without the data: prefix. Stored apart from the payload. */
  signature: { mime: 'image/png'; data: string };
}

/** The questions the remote page asks, word for word (the surgeon sees the same wording). */
export const TEACH_BACK_QUESTION = 'In your own words, what operation are you having and what are its main risks?';
export const QUESTIONS_CHOICE_LABEL: Record<QuestionsChoice, string> = {
  none: 'I have no more questions',
  speak_to_surgeon: 'I want to speak to the surgeon before signing',
};
export const REPRESENTATIVE_CAPACITY_LABEL: Record<RepresentativeCapacity, string> = {
  child: 'The patient is a child',
  lacks_capacity: 'The patient cannot make this decision for themselves',
};
