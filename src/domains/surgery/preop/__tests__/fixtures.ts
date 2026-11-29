import type { Surgery } from '../../../../types';
import type { ProcedureModule, ReviewPatient } from '../../../clinical/procedureReview/types';
import { computeReview, toStored } from '../../../clinical/procedureReview/compute';
import { emptyCounselling } from '../../../clinical/procedureReview/consent';
import { skinGraft } from '../../../clinical/procedureReview/procedures/reconstruction/skinGraft';
import { adult } from '../../../clinical/procedureReview/__tests__/fixtures';
import type { PackageInput } from '../buildPackage';
import type { ConsentSigningInput } from '../consentRecord';

/** Shared fixtures for the pre-op package tests. */
export const NOW = new Date('2026-11-29T09:00:00');

export function surgeryFor(over: Partial<Surgery> = {}): Surgery {
  return {
    id: 's1', patientId: 'p1', hospitalId: 'h1', procedureName: 'Split skin graft', type: 'elective', category: 'intermediate',
    preOperativeAssessment: { asaScore: 2, capriniScore: 1, mallampatiScore: 1, npoStatus: false, consentSigned: false, bloodTyped: false, investigations: [], riskFactors: [] },
    scheduledDate: new Date('2026-12-01T08:00:00'), status: 'incomplete_preparation', surgeon: 'Dr Eze', anaesthesiaType: 'general',
    createdAt: NOW, updatedAt: NOW, ...over,
  };
}

export function inputFor(over: Partial<PackageInput> = {}, patient: Partial<ReviewPatient> = {}): PackageInput {
  return {
    surgery: surgeryFor(), patient: adult(patient), pdfPatient: { name: 'Ada Obi', hospitalNumber: 'H-1', age: 58 },
    module: skinGraft, review: null, hospitalName: 'Clinic', surgeonName: 'Dr Eze', ...over,
  };
}

export function storedReview(module: ProcedureModule, answers: Record<string, unknown>, patient = adult()) {
  const input = {
    module, phase: 'pre_op' as const, answers: answers as never, patient, prior: [],
    counselling: { ...emptyCounselling(), decision: 'consents' as const },
    pdfPatient: { name: 'Ada Obi', hospitalNumber: 'H-1' }, clinician: { id: 'u1', name: 'Dr Eze' }, now: NOW.toISOString(),
  };
  return toStored(input, computeReview(input), { status: 'signed', version: 1, createdBy: 'u1' });
}


export const AT = '2026-11-29T10:00:00.000Z';
/** A 1x1 PNG, as a signature image. */
export const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export function signing(over: Partial<ConsentSigningInput> = {}): ConsentSigningInput {
  return {
    capacity: 'has_capacity', signer: 'patient', interpreterUsed: false, teachBack: true, questionsAnswered: true,
    anaesthesiaAgreed: 'general', photographyConsent: 'yes', bloodConsent: 'yes', specimenAcknowledged: true,
    signatures: [
      { role: 'patient', name: 'Ada Obi', method: 'signature', at: AT, imageDataUrl: PNG },
      { role: 'surgeon', name: 'Dr Eze', method: 'signature', at: AT, imageDataUrl: PNG },
    ],
    device: 'Test device', ...over,
  };
}
