/**
 * What a consent link shows, frozen on the surgeon's device when the link is
 * made: the consent text exactly as the on-screen consent sheet shows it (the
 * draft's sections), the choices it asks for, the declaration printed above
 * the signatures, and hashOf(the full draft) for the countersigning check.
 * Clinician-facing parts of the draft (the counselling checklist, why each
 * patient risk applies) are not sent.
 */
import type { ConsentDraft } from '../clinical/procedureReview/types';
import { ADULT_AGE } from '../surgery/preop/consentRecord';
import { hashOf } from '../surgery/preop/sha256';
import { PATIENT_DECLARATION } from '../surgery/utils/surgicalDocumentGenerator';
import { CONSENT_PAYLOAD_VERSION, type ConsentShareSnapshot } from './types';

export function buildConsentSnapshot(a: {
  draft: ConsentDraft; patientName: string; ageYears: number | null; hospitalName?: string | null; surgeonName?: string | null;
  scheduledDate?: Date | string | null; sharedBy: string;
}): ConsentShareSnapshot {
  const d = a.draft;
  const when = a.scheduledDate ? new Date(a.scheduledDate) : null;
  return {
    v: CONSENT_PAYLOAD_VERSION,
    patient: { name: a.patientName, ageYears: a.ageYears, minor: a.ageYears != null && a.ageYears < ADULT_AGE },
    hospitalName: a.hospitalName ?? null,
    surgeonName: a.surgeonName ?? null,
    scheduledDate: when && !Number.isNaN(when.getTime()) ? when.toISOString() : null,
    consent: {
      procedureName: d.procedureName,
      sections: d.sections.map(s => ({ title: s.title, ...(s.body !== undefined ? { body: s.body } : {}), ...(s.bullets ? { bullets: [...s.bullets] } : {}) })),
      anaesthesiaOptions: [...d.anaesthesiaOptions],
      photography: d.photography,
      bloodProducts: d.bloodProducts,
      specimen: d.specimen,
    },
    declaration: PATIENT_DECLARATION,
    draftHash: hashOf(d),
    sharedBy: a.sharedBy,
  };
}
