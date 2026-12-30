/**
 * Reads what the results handover block needs from the device (results
 * incl. the Laboratory page's, booked operations, repeat requests) and builds
 * it (resultsHandover.ts). Used by the discharge PDF, referral and consult
 * letters and the ward round copy. Never throws: a failure gives null so the
 * document still prints without the block.
 */
import { db } from '../../database';
import { loadLabSources } from '../patient-record/service';
import { mergedInvestigations } from '../patient-record/labs';
import { buildResultsHandover, resultsHandoverLines, type ResultsHandover } from './resultsHandover';

export async function loadResultsHandover(patientId: string, now: Date = new Date()): Promise<ResultsHandover | null> {
  try {
    const [patient, labs, surgeries, bundles] = await Promise.all([
      db.patients.get(patientId),
      loadLabSources(patientId),
      db.surgeries.where('patientId').equals(patientId).toArray(),
      db.investigationRequestBundles.where('patientId').equals(patientId).toArray(),
    ]);
    return buildResultsHandover({
      investigations: mergedInvestigations(labs.investigations, labs.labRequests),
      patient: { id: patientId, dateOfBirth: patient?.dateOfBirth, gender: patient?.gender, chronicConditions: patient?.chronicConditions },
      surgeries, bundles, now,
    });
  } catch (e) {
    console.warn('[results handover] not built', e);
    return null;
  }
}

/** The block as lines for a PDF or letter (with the draft notice); [] when it could not be built. */
export async function loadResultsHandoverLines(patientId: string, now: Date = new Date()): Promise<string[]> {
  const h = await loadResultsHandover(patientId, now);
  return h ? resultsHandoverLines(h, { draftNote: true }) : [];
}
