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
export {
  buildPatientDocuments, filterPatientDocuments, scannedPreview, isWithdrawnDocument, toggleSelection, selectedDocuments,
  DOCUMENT_KIND_LABEL, DOCUMENT_GROUP_LABEL, DOCUMENT_GROUP_OF, INVESTIGATION_KINDS, PHOTO_DOCUMENT_KINDS,
  type PatientDocument, type PatientDocumentKind, type PatientDocumentSource, type DocumentGroup, type DocumentPreview,
  type DocumentQuery, type DocumentSources, type AttachedDocumentRef,
} from './documents';
export { getPatientDocuments, loadDocumentSources, usePatientDocuments } from './documentsService';
export {
  buildRecordContext, recordContextText, recordIdentifiers, recordAddresses, scrubText, scrubDocumentText, safeDocumentFields, ago,
  RECORD_CONTEXT_BUDGET_CHARS, DOCUMENT_EXCERPT_CHARS, CONTEXT_LAB_KEYS,
  type RecordContext, type RecordContextSources, type ContextItem, type ContextDocumentItem, type ContextDocument,
} from './recordContext';
export { getRecordContext, loadRecordContextSources } from './recordContextService';
export { default as PatientDocumentPicker, DocumentThumb, openPdf, type PatientDocumentPickerProps } from './components/PatientDocumentPicker';
