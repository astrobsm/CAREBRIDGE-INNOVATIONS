/**
 * ONE resolver for a patient's laboratory results, whichever page entered
 * them: the Results tab, the clerking plan, the surgical workflow and the
 * scanned-slip reader write `investigations`; the Laboratory page writes
 * results on the lab request (`labRequests.tests[].result`).
 *
 * Read-side merge, no dual write: the lab requests are read in the shape of
 * investigations (labRequestsAsInvestigations, the scribe's adapter) and the
 * two go through the clerking's own resolver (labsFromInvestigations: one
 * analyte dictionary, canonical units, newest value wins per analyte). Each
 * value keeps its date and says which store it came from.
 *
 * Pure.
 */
import { labsFromInvestigations, labWindowHours, type LabValue, type PatientLabs } from '../clinical/clerking/labs';
import { LAB_REQUEST_ID_PREFIX, labRequestsAsInvestigations } from '../clinician-assistant/services/recordExtraction';
import type { Investigation, LabRequest } from '../../types';

export type LabSource = 'results' | 'laboratory';
export const LAB_SOURCE_LABEL: Record<LabSource, string> = { results: 'Results', laboratory: 'Laboratory' };

export interface RecordLab extends LabValue {
  /** Which store the value came from (derived values: the store of the value they were derived from). */
  source: LabSource;
}
export type RecordLabs = Record<string, RecordLab>;

export interface LabOptions {
  /** The moment the values describe (default now). */
  at?: Date | string | number;
  sex?: string | null;
  /**
   * The latest value of every analyte, however old (for "latest Hb, 3 Dec"
   * displays). Default false: only values inside the analyte's recency window
   * (clerking/labs.ts LAB_WINDOWS), as the clerking rules read them.
   */
  anyAge?: boolean;
}

export const sourceOfInvestigationId = (id?: string): LabSource => (id?.startsWith(LAB_REQUEST_ID_PREFIX) ? 'laboratory' : 'results');

/** Investigations plus the lab requests' results, as one list. */
export function mergedInvestigations(investigations: Investigation[] = [], labRequests: LabRequest[] = []): Investigation[] {
  return [...investigations, ...labRequestsAsInvestigations(labRequests)];
}

export function resolvePatientLabs(investigations: Investigation[] = [], labRequests: LabRequest[] = [], opts: LabOptions = {}): RecordLabs {
  const labs: PatientLabs = labsFromInvestigations(mergedInvestigations(investigations, labRequests), { at: opts.at ?? Date.now(), sex: opts.sex, anyAge: opts.anyAge });
  const out: RecordLabs = {};
  for (const [key, v] of Object.entries(labs)) out[key] = { ...v, source: sourceOfInvestigationId(v.investigationId) };
  // A derived value has no investigation of its own: take its source from the value it came from.
  const from: Record<string, string> = { creatinine_ratio: 'creatinine', calcium_adj: 'calcium', osmolality: 'na' };
  for (const [k, base] of Object.entries(from)) if (out[k] && !out[k].investigationId && out[base]) out[k].source = out[base].source;
  return out;
}

/** Whether a value is older than its analyte's recency window at `at` (for greying a stale "latest" value). */
export function isStale(key: string, v: Pick<LabValue, 'at'>, at: Date | number = Date.now()): boolean {
  const t = new Date(v.at).getTime();
  const now = at instanceof Date ? at.getTime() : at;
  return Number.isFinite(t) && now - t > labWindowHours(key) * 3600_000;
}
