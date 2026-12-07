/**
 * The patient's entered results as the clerking rules read them: latest value
 * per analyte inside its recency window, canonical units (clerking/labs.ts).
 * Live, so a result entered while the clerking is open reaches the
 * suggestions.
 *
 * The resolver now lives in the shared patient record
 * (src/domains/patient-record): it reads db.investigations (the Results tab)
 * AND the results typed on the Laboratory page (labRequests), which the
 * clerking used to miss. Re-exported here so the clerking forms keep their
 * import.
 */
import type { PatientLabs } from '../../clerking/labs';
import type { PatientContext } from '../../clerking/engine';

export { usePatientLabs } from '../../../patient-record/usePatientLabs';

/** The context the rules run with: the patient's, plus their recent results. Never stored. */
export function withLabs(ctx: PatientContext, labs?: PatientLabs): PatientContext {
  return labs ? { ...ctx, labs } : ctx;
}
