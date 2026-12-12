/**
 * Consent for clinical photography in the Wound Monitor: asked once per
 * patient, and remembered without any new column. Pure: no database, no
 * network (the device reads are in woundPhotoConsentStore).
 *
 * A patient's consent is known from what is already recorded and synced:
 *   - a patient photo (patient_photos) saved with consentForPhotography true;
 *   - a Wound Monitor frame (wound_assessments.photos JSONB) saved with
 *     consentForPhotography true;
 *   - a procedure review's counselling record (clinical_encounters,
 *     procedure_review JSONB) with photographyConsent 'yes' or 'no';
 *   - a signed procedure consent (surgeries.preop_package JSONB; this is also
 *     where a consent signed through a link is filed) with photographyConsent
 *     'yes' or 'no'. A signed consent that was later WITHDRAWN counts as
 *     'no' from the time it was withdrawn (owner decision, 12 Dec 2026);
 *   - a confirmation given on this device in this session, not yet saved with
 *     any photo.
 *
 * The LATEST recorded answer decides: an explicit 'no' after every 'yes' is
 * "declined" (the clinician must confirm that new consent was obtained);
 * otherwise any 'yes' makes consent known; nothing at all is "unknown".
 */

export type PhotoConsentSource = 'photo' | 'wound_photo' | 'procedure_review' | 'signed_consent' | 'withdrawn_consent' | 'this_session';

export interface PhotoConsentAnswer {
  answer: 'yes' | 'no';
  /** ISO time of the answer ('' when the record carries none). */
  at: string;
  source: PhotoConsentSource;
}

/** The records the answers are read from, as stored (only the fields read here). */
export interface PhotoConsentEvidence {
  photos?: Array<{ consentForPhotography?: boolean | null; takenAt?: string; createdAt?: string }>;
  woundAssessments?: Array<{
    assessedAt?: string | Date; createdAt?: string | Date;
    photos?: Array<{ consentForPhotography?: boolean; takenAt?: string } | null> | null;
  }>;
  encounters?: Array<{
    status?: string; createdAt?: string | Date; updatedAt?: string | Date;
    procedureReview?: { status?: string; counselling?: { photographyConsent?: string; recordedAt?: string } | null } | null;
  }>;
  surgeries?: Array<{
    preopPackage?: { consents?: Array<{ status?: string; withdrawal?: { at?: string } | null; content?: { photographyConsent?: string; signedAt?: string } | null }> | null } | null;
  }>;
  /** Confirmed on this device in this session (ISO time), not yet saved with a photo. */
  confirmedAt?: string | null;
}

export type PhotoConsentStatus =
  | { state: 'known'; since: string; source: PhotoConsentSource }
  | { state: 'declined'; declinedAt: string; source: PhotoConsentSource }
  | { state: 'unknown' };

export const SOURCE_LABEL: Record<PhotoConsentSource, string> = {
  photo: 'a patient photo',
  wound_photo: 'a wound photo',
  procedure_review: 'the procedure review',
  signed_consent: 'the signed procedure consent',
  withdrawn_consent: 'the procedure consent, withdrawn',
  this_session: 'this device',
};

const iso = (v: unknown): string => {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};

const yesNo = (v: unknown): 'yes' | 'no' | null => (v === 'yes' || v === 'no' ? v : null);

/** Every recorded answer about photography for one patient, oldest first. */
export function photoConsentAnswers(e: PhotoConsentEvidence): PhotoConsentAnswer[] {
  const out: PhotoConsentAnswer[] = [];
  for (const p of e.photos ?? []) {
    if (p?.consentForPhotography === true) out.push({ answer: 'yes', at: iso(p.takenAt) || iso(p.createdAt), source: 'photo' });
  }
  for (const a of e.woundAssessments ?? []) {
    for (const ph of a?.photos ?? []) {
      if (ph?.consentForPhotography === true) out.push({ answer: 'yes', at: iso(ph.takenAt) || iso(a.assessedAt) || iso(a.createdAt), source: 'wound_photo' });
    }
  }
  for (const enc of e.encounters ?? []) {
    const r = enc?.procedureReview;
    if (!r) continue;
    // A review marked entered in error records nothing.
    if (r.status === 'entered_in_error' || enc.status === 'cancelled') continue;
    const answer = yesNo(r.counselling?.photographyConsent);
    if (answer) out.push({ answer, at: iso(r.counselling?.recordedAt) || iso(enc.updatedAt) || iso(enc.createdAt), source: 'procedure_review' });
  }
  for (const s of e.surgeries ?? []) {
    for (const c of s?.preopPackage?.consents ?? []) {
      if (!c) continue;
      // A withdrawn consent is a 'no' from the moment it was withdrawn.
      if (c.status === 'withdrawn') {
        out.push({ answer: 'no', at: iso(c.withdrawal?.at) || iso(c.content?.signedAt), source: 'withdrawn_consent' });
        continue;
      }
      const answer = yesNo(c.content?.photographyConsent);
      if (answer) out.push({ answer, at: iso(c.content?.signedAt), source: 'signed_consent' });
    }
  }
  if (e.confirmedAt) out.push({ answer: 'yes', at: iso(e.confirmedAt), source: 'this_session' });
  // Oldest first; at the same time a 'no' sorts last, so it decides.
  return out.sort((a, b) => a.at.localeCompare(b.at) || (a.answer === b.answer ? 0 : a.answer === 'no' ? 1 : -1));
}

/** Whether this patient's consent for photography is known, declined, or not recorded. */
export function photographyConsentStatus(e: PhotoConsentEvidence): PhotoConsentStatus {
  const answers = photoConsentAnswers(e);
  const latest = answers[answers.length - 1];
  if (!latest) return { state: 'unknown' };
  if (latest.answer === 'no') return { state: 'declined', declinedAt: latest.at, source: latest.source };
  return { state: 'known', since: latest.at, source: latest.source };
}

/** A Wound Monitor photo may be stored without asking. */
export const consentIsKnown = (s: PhotoConsentStatus | null | undefined) => s?.state === 'known';
