/**
 * The patient's record for every module: one place to read a patient's
 * allergies, comorbidities, blood group, weight / BMI, vital signs, results
 * (investigations AND the Laboratory page), current medicines and risk
 * assessments, each with its source and date. Reuses the existing readers
 * (mdt allergiesOf / loadMedContext, clerking labsFromInvestigations, risk
 * history latestRisk) instead of repeating them.
 */
export { buildPatientFacts, comorbiditiesOf, type PatientFacts, type Sourced, type ComorbidityFact, type LatestVitals } from './facts';
export { resolvePatientLabs, mergedInvestigations, isStale, LAB_SOURCE_LABEL, type RecordLab, type RecordLabs, type LabSource, type LabOptions } from './labs';
export { latestAsa, latestRisksFrom, type AsaFact, type LatestRisks } from './risks';
export { getPatientFacts, getPatientLabs, latestRisks } from './service';
export { usePatientFacts, usePatientLabs, useMedContext, useLatestRisks } from './hooks';
export { labRows, PRE_ANAESTHETIC_LABS, type LabRow } from './summary';
export { default as PatientRecordPanel, type RecordSection } from './components/PatientRecordPanel';
