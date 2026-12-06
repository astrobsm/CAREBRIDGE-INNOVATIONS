/**
 * The consent-link form as typed, its draft in sessionStorage, and the
 * conversion to the payload that is sent. Pure apart from the storage object
 * passed in. Never stored: the PIN and the signature (the patient signs again
 * after a reload). The draft is removed once sent.
 */
import { CONSENT_PAYLOAD_VERSION, type ConsentLinkPayload, type ConsentShareSnapshot, type QuestionsChoice, type RepresentativeCapacity } from '../types';

export interface ConsentDraftForm {
  signedBy: '' | 'patient' | 'representative';
  name: string;
  phone: string;
  relationship: string;
  reason: string;
  capacity: '' | RepresentativeCapacity;
  teachBack: string;
  questions: string;
  questionsChoice: '' | QuestionsChoice;
  anaesthesiaAgreed: string;
  photographyConsent: '' | 'yes' | 'no';
  bloodConsent: '' | 'yes' | 'no';
  specimenAcknowledged: boolean;
  /** The drawn signature, as a PNG data URL (kept in memory only). */
  signatureDataUrl?: string;
}

export function emptyForm(snapshot: Pick<ConsentShareSnapshot, 'patient' | 'consent'>): ConsentDraftForm {
  const minor = snapshot.patient.minor;
  return {
    signedBy: minor ? 'representative' : '',
    name: '', phone: '', relationship: '',
    reason: minor && snapshot.patient.ageYears != null ? `The patient is ${snapshot.patient.ageYears} years old` : '',
    capacity: minor ? 'child' : '',
    teachBack: '', questions: '', questionsChoice: '',
    anaesthesiaAgreed: snapshot.consent.anaesthesiaOptions.length === 1 ? snapshot.consent.anaesthesiaOptions[0] : '',
    photographyConsent: '', bloodConsent: '', specimenAcknowledged: false,
  };
}

export const draftKey = (token: string) => `consent-link-draft:${token.slice(0, 16)}`;

export function loadForm(store: Storage | null, key: string, snapshot: Pick<ConsentShareSnapshot, 'patient' | 'consent'>): ConsentDraftForm {
  const base = emptyForm(snapshot);
  try {
    const raw = store?.getItem(key);
    if (!raw) return base;
    const d = JSON.parse(raw) as Partial<ConsentDraftForm>;
    const out = { ...base, ...d, signatureDataUrl: undefined };
    if (snapshot.patient.minor) { out.signedBy = 'representative'; out.capacity = 'child'; }
    return out;
  } catch { return base; }
}

export function saveForm(store: Storage | null, key: string, f: ConsentDraftForm) {
  const { signatureDataUrl: _sig, ...rest } = f;
  try { store?.setItem(key, JSON.stringify(rest)); } catch { /* storage unavailable */ }
}

export function clearForm(store: Storage | null, key: string) {
  try { store?.removeItem(key); } catch { /* ignore */ }
}

export function describeDevice(nav?: { userAgent?: string; userAgentData?: { platform?: string; mobile?: boolean } }): string {
  const p = nav?.userAgentData?.platform;
  if (p) return `${p}${nav?.userAgentData?.mobile ? ' (mobile)' : ''}`;
  return (nav?.userAgent ?? '').slice(0, 160);
}

/** "data:image/png;base64,XXXX" -> "XXXX" (empty when it is not a PNG data URL). */
export const pngBase64 = (dataUrl?: string) => (dataUrl?.startsWith('data:image/png;base64,') ? dataUrl.slice('data:image/png;base64,'.length) : '');

export function formToPayload(f: ConsentDraftForm, snapshot: Pick<ConsentShareSnapshot, 'consent'>, device: string): ConsentLinkPayload {
  const c = snapshot.consent;
  const p: ConsentLinkPayload = {
    v: CONSENT_PAYLOAD_VERSION,
    kind: 'consent',
    signer: { name: f.name.trim(), phone: f.phone.trim(), ...(device ? { device: device.slice(0, 300) } : {}) },
    signedBy: f.signedBy as ConsentLinkPayload['signedBy'],
    teachBack: f.teachBack.trim(),
    ...(f.questions.trim() ? { questions: f.questions.trim() } : {}),
    questionsChoice: f.questionsChoice as QuestionsChoice,
    anaesthesiaAgreed: f.anaesthesiaAgreed.trim(),
    signature: { mime: 'image/png', data: pngBase64(f.signatureDataUrl) },
  };
  if (f.signedBy === 'representative') {
    p.representative = { relationship: f.relationship.trim(), reason: f.reason.trim(), capacity: f.capacity as RepresentativeCapacity };
  }
  if (c.photography) p.photographyConsent = f.photographyConsent as 'yes' | 'no';
  if (c.bloodProducts !== 'unlikely') p.bloodConsent = f.bloodConsent as 'yes' | 'no';
  if (c.specimen && f.specimenAcknowledged) p.specimenAcknowledged = true;
  return p;
}
