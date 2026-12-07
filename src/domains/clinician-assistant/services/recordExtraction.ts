/**
 * The patient's stored laboratory results as the engine's extraction. Pure:
 * the Dexie reads live in patientBridge.ts (buildFromPatientRecord) and the
 * medical scribe (clinical/scribe/report/gather.ts), and both call this.
 *
 * Results reach a patient by two routes:
 *   - lab requests (db.labRequests[].tests: name, result, unit), the route
 *     the bridge always read;
 *   - investigations (db.investigations[].results: parameterName | parameter,
 *     value, unit, resultDate / recordedAt), the route the lab page, the
 *     clerking plan and the results page write to. The bridge did not read
 *     these, so a patient whose results were entered on the Results page
 *     looked to the engine as if they had none.
 *
 * Both are mapped with the engine's own dictionary (analyteMapping.toAnalyte)
 * and only the LATEST value per analyte is kept: the engine interprets one
 * value per analyte, and trends are the results series' job (results/series).
 */
import { resolvePercentages } from './parse/labParser';
import { isPercentageResult, toAnalyte, toPercentage, type PercentageResult, type UnmappedResult } from './analyteMapping';
import { emptyExtraction, type Extraction } from './engine/context';
import type { Analyte, Observation, PatientContext } from './engine/types';
import type { Investigation, LabRequest } from '../../../types';
import { resultTime } from '../../results/series';

export interface RecordExtraction {
  extraction: Extraction;
  unmapped: UnmappedResult[];
  /** Analytes the engine received (after keeping the latest per analyte). */
  analyteCount: number;
  /** When each analyte's kept value was taken (ms), by analyte key. */
  takenAt: Record<string, number>;
}

const time = (v: unknown): number => {
  if (!v) return 0;
  const t = new Date(v as string).getTime();
  return Number.isFinite(t) ? t : 0;
};

interface Row { name: string; value: string | number; unit: string; t: number }

/** Every resulted row from both routes, oldest first. */
export function resultRows(labRequests: LabRequest[] = [], investigations: Investigation[] = []): Row[] {
  const rows: Row[] = [];
  for (const req of labRequests) {
    if (req.status === 'cancelled') continue;
    const t = time(req.completedAt) || time(req.requestedAt);
    for (const test of req.tests || []) {
      const value = test?.result ?? '';
      if (!test?.name || value === '' || value == null) continue;
      rows.push({ name: String(test.name), value, unit: String(test.unit ?? ''), t });
    }
  }
  for (const inv of investigations) {
    if (inv.status === 'cancelled') continue;
    for (const r of inv.results || []) {
      const name = String(r.parameterName || r.parameter || '');
      const value = r.value ?? '';
      if (!name || value === '' || value == null) continue;
      rows.push({ name, value, unit: String(r.unit ?? ''), t: resultTime(r, inv) ?? 0 });
    }
  }
  // Stable: rows at the same moment keep their order (requests, then investigations).
  return rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.t - b.r.t || a.i - b.i).map(x => x.r);
}

/**
 * Map stored results to the engine's extraction, latest value per analyte.
 * Unrecognised results are reported, never guessed at.
 */
export function extractionFromRecords(
  patient: PatientContext,
  labRequests: LabRequest[] = [],
  investigations: Investigation[] = [],
): RecordExtraction {
  const extraction: Extraction = emptyExtraction();
  const unmapped: UnmappedResult[] = [];
  const latest = new Map<string, { a: Analyte; t: number }>();
  const pct = new Map<string, { p: PercentageResult; t: number }>();

  for (const row of resultRows(labRequests, investigations)) {
    // A differential percentage is held back and converted to an absolute
    // count once the white cell count is known (resolvePercentages).
    if (isPercentageResult(row.name, row.unit)) {
      const p = toPercentage(row.name, row.value);
      if (p) { pct.set(p.key, { p, t: row.t }); continue; }
    }
    const { analyte, reason } = toAnalyte(row.name, row.value, row.unit);
    if (analyte) latest.set(analyte.key, { a: analyte, t: row.t });
    else unmapped.push({ testName: row.name, value: String(row.value), unit: row.unit, reason: reason! });
  }

  const takenAt: Record<string, number> = {};
  for (const [key, { a, t }] of latest) { extraction.analytes.push(a); takenAt[key] = t; }

  if (pct.size) {
    const percentages = [...pct.values()].map(x => x.p);
    const derived = resolvePercentages({ analytes: extraction.analytes, percentages, observations: extraction.observations } as never, patient, 'patient-record', 1);
    for (const d of derived) {
      // A directly reported absolute count wins over one derived from a percentage.
      if (latest.has(d.key)) continue;
      extraction.analytes.push(d);
      takenAt[d.key] = pct.get(d.key)?.t ?? 0;
    }
  }

  return { extraction, unmapped, analyteCount: extraction.analytes.length, takenAt };
}

/** The id prefix of a lab request read as an investigation (labRequestsAsInvestigations). */
export const LAB_REQUEST_ID_PREFIX = 'labreq:';

/**
 * Lab requests in the shape of investigations, so the results series can plot
 * them too. A result's date is when it was uploaded on the Laboratory page
 * (tests[].uploadedAt), else when the request was completed, the sample
 * collected, or the request made.
 */
export function labRequestsAsInvestigations(labRequests: LabRequest[] = []): Investigation[] {
  return labRequests
    .filter(r => r.status !== 'cancelled' && (r.tests || []).some(t => t?.result != null && t.result !== ''))
    .map(r => ({
      id: `${LAB_REQUEST_ID_PREFIX}${r.id}`,
      patientId: r.patientId,
      hospitalId: r.hospitalId,
      type: 'laboratory',
      category: 'laboratory',
      priority: r.priority,
      status: 'completed',
      requestedBy: r.requestedBy,
      requestedAt: r.requestedAt,
      completedAt: r.completedAt || r.collectedAt || r.requestedAt,
      results: (r.tests || []).filter(t => t?.result != null && t.result !== '').map(t => ({
        parameterName: t.name, value: t.result as string, unit: t.unit, referenceRange: t.referenceRange,
        // The Laboratory page's "abnormal" tick, kept so readers can flag the result.
        ...(t.isAbnormal ? { isAbnormal: true } : {}),
        resultDate: ((t as { uploadedAt?: Date | string }).uploadedAt || r.completedAt || r.collectedAt || r.requestedAt) as Date,
      })),
      createdAt: r.requestedAt,
      updatedAt: r.completedAt || r.requestedAt,
    } as unknown as Investigation));
}

/**
 * Vital signs the engine can correlate against laboratory findings — fever
 * driving an infective interpretation, hypoxia driving a respiratory one.
 */
export function vitalsToObservations(v: Record<string, unknown>): Observation[] {
  const out: Observation[] = [];
  // Observation.value is a string: the type carries qualitative findings
  // ("clear", "growth") as well as numeric ones, so the unit travels in the
  // value text rather than a separate field.
  const add = (key: string, label: string, value: unknown, unit: string) => {
    const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
    if (Number.isFinite(n)) {
      out.push({ key, label, value: String(n), rawText: `${n} ${unit}`, confidence: 1, edited: false });
    }
  };
  add('temperature', 'Temperature', v.temperature, 'degC');
  add('pulse', 'Pulse', v.pulse ?? v.heartRate, 'bpm');
  add('sbp', 'Systolic BP', v.bloodPressureSystolic, 'mmHg');
  add('dbp', 'Diastolic BP', v.bloodPressureDiastolic, 'mmHg');
  add('rr', 'Respiratory rate', v.respiratoryRate, '/min');
  add('spo2', 'SpO2', v.oxygenSaturation, '%');
  return out;
}
