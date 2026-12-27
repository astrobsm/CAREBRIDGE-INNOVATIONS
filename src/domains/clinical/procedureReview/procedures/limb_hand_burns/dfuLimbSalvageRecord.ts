/**
 * The Limb Salvage assessment saved with a diabetic foot ulcer review, so the
 * review's limb salvage decision appears on the Limb Salvage page (with its
 * PDF). Pure: linkedRecords.ts does the writing.
 *
 * One review gives one record: its id is derived from the review's encounter
 * id, so saving the review again updates the same record instead of adding
 * another. Only fields the Limb Salvage table already has are written (no new
 * column); the link is the encounter id and the record's notes say where it
 * came from. Fields the review does not ask stay blank (or unticked where
 * the type needs a yes/no), and the notes list them.
 */
import type { LimbSalvageAssessment } from '../../../../../types';
import type { DfuLimbSalvageDecision } from './dfuLimbSalvage';
import { CARE_OPTION_LABEL, decisionText, missingOf } from './dfuLimbSalvage';

export const DFU_LIMB_SALVAGE_NOTE = 'Created from the diabetic foot ulcer review';

/** The linked record's id for a review (stable across saves). */
export const dfuLimbSalvageRecordId = (reviewEncounterId: string) => `limb-salvage-dfu-${reviewEncounterId}`;

export interface DfuLimbSalvageRecordMeta {
  reviewEncounterId: string;
  patientId: string;
  hospitalId?: string;
  assessedBy: string;
  assessedByName?: string;
  /** When the review was saved. */
  at: Date;
  /** Signed review → completed; otherwise draft. */
  status: LimbSalvageAssessment['status'];
  /** The care option the patient and family chose, if recorded. */
  careOption?: string;
  /** Kept from the existing record on a re-save. */
  createdAt?: Date;
}

export function buildDfuLimbSalvageRecord(d: DfuLimbSalvageDecision, m: DfuLimbSalvageRecordMeta): LimbSalvageAssessment {
  const a = d.input.assessment;
  const choice = m.careOption && m.careOption !== 'not_decided' && m.careOption in CARE_OPTION_LABEL
    ? m.careOption as Exclude<keyof typeof CARE_OPTION_LABEL, 'not_decided'> : undefined;
  const wifi = a.wifiClassification;
  const missing = missingOf(d);
  const notes = [
    `${DFU_LIMB_SALVAGE_NOTE} (${m.at.toISOString().slice(0, 10)}); it is updated each time that review is saved. DRAFT.`,
    decisionText(d),
    missing.length ? `Not recorded or not asked in the review (scored 0, so the score is a minimum): ${missing.join(', ')}.` : '',
    choice ? `Care option chosen by the patient and family: ${CARE_OPTION_LABEL[choice]}. Signed consent is taken separately.` : '',
  ].filter(Boolean).join(' ');

  // The type marks these fields required; a blank review answer stays blank
  // (the page and the PDF show a dash), it is never filled with a default.
  const record = {
    id: dfuLimbSalvageRecordId(m.reviewEncounterId),
    patientId: m.patientId,
    encounterId: m.reviewEncounterId,
    ...(m.hospitalId ? { hospitalId: m.hospitalId } : {}),
    assessmentDate: m.at,
    assessedBy: m.assessedBy,
    ...(m.assessedByName ? { assessedByName: m.assessedByName } : {}),
    patientAge: a.patientAge,
    patientGender: a.patientGender,
    affectedSide: a.affectedSide,
    wagnerGrade: a.wagnerGrade,
    // Not asked in the review (no Texas grading): left blank.
    texasClassification: undefined,
    // Saved only when all three WIfI components are graded.
    wifiClassification: d.input.wifiComplete ? wifi : undefined,
    sinbadScore: a.sinbadScore,
    woundLocation: a.woundLocation ?? '',
    woundSize: a.woundSize,
    woundDuration: a.woundDuration,
    previousDebridement: false,
    dopplerFindings: a.dopplerFindings,
    angiogramPerformed: false,
    previousRevascularization: false,
    monofilamentTest: a.monofilamentTest,
    vibrationSense: a.vibrationSense,
    ankleReflexes: undefined,
    neuropathySymptoms: [],
    osteomyelitis: a.osteomyelitis,
    sepsis: a.sepsis,
    renalStatus: a.renalStatus,
    comorbidities: a.comorbidities,
    ...(a.albumin != null ? { albumin: a.albumin } : {}),
    ...(a.bmi != null ? { bmi: a.bmi } : {}),
    limbSalvageScore: d.score,
    // Held until blood flow is measured: no management, no level.
    ...(d.held ? {} : { recommendedManagement: d.management!, recommendedAmputationLevel: d.level! }),
    recommendations: d.recommendations,
    ...(choice ? {
      treatmentConsent: {
        optionsPresented: d.options,
        selectedOption: choice,
        selectedOptionLabel: CARE_OPTION_LABEL[choice],
        // The confirmations and signatures are not taken in the review.
        patientUnderstands: false, questionsAnswered: false, alternativesDiscussed: false, risksExplained: false,
        interpreterUsed: false,
        refusedTreatment: choice === 'decline_all',
      },
    } : {}),
    status: m.status,
    notes,
    createdAt: m.createdAt ?? m.at,
    updatedAt: m.at,
  };
  return record as unknown as LimbSalvageAssessment;
}
