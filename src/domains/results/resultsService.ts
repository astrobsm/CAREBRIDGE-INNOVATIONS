/**
 * Saving typed or scanned results into the existing `investigations` store,
 * and the two Claude calls (slip reading, interpretation). Offline-first:
 * Dexie first, then the existing sync path. No second results table.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import { logAuditEvent } from '../../services/auditService';
import { AI_MAX_IMAGES, proxyChat, proxyVisionJson, proxyVisionJsonText } from '../../services/aiProxy';
import { batches, mergeReports, normaliseReport, parseReportReply, REPORT_SCAN_SYSTEM_PROMPT, REPORT_SCAN_USER_TEXT, type ReadReport } from './imagingReport';
import { actorOf } from '../clinical/services/clerkingService';
import type { Investigation, InvestigationResult, Patient, User } from '../../types';
import type { ClinicalPlanItem } from '../clinical/clerking/records';
import type { PatientPhoto } from '../photos/records';
import { syncPhotos } from '../photos/photoService';
import { normaliseScan, SCAN_SYSTEM_PROMPT, SCAN_USER_TEXT, type NormalisedScan } from './scanLab';
import { normalisePasted, prepPastedText, PASTE_SYSTEM_PROMPT, PASTE_USER_PREFIX } from './pasteLab';
import { INTERPRET_SYSTEM_PROMPT, parseInterpretReply, type AiInterpretation } from './interpret';
import { PANEL_BY_ID } from './labPanels';
import { patientFullName } from '../../utils/patientName';

export interface SaveResultsInput {
  patient: Pick<Patient, 'id' | 'firstName' | 'lastName' | 'hospitalNumber' | 'hospitalId' | 'registeredHospitalId'>;
  /** Test name shown on the record ("Full blood count (FBC)"). */
  testName: string;
  panelId?: string;
  catalogCode?: string;
  results: InvestigationResult[];
  /** When the sample was taken. */
  at: Date;
  mode: 'typed' | 'scan' | 'paste';
  problemId?: string;
  planItemId?: string;
  /** Complete this requested investigation instead of creating a new one. */
  investigationId?: string;
  /** Mark the linked plan item done. */
  completePlanItem?: boolean;
  /** The photographed slip (kind lab_slip), saved in the same transaction. */
  slip?: PatientPhoto;
  /** Several pages of the same test (kind lab_slip), saved with it. */
  slips?: PatientPhoto[];
  admissionId?: string;
  /** A written report (imaging, echo, ECG) rather than lab values: its category and conclusion. */
  report?: { category: Investigation['category']; impression?: string };
}

/** Results → the investigation row (new, or the requested one completed). Pure. */
export function investigationFor(input: SaveResultsInput, user: User, existing?: Investigation, now = new Date()): Investigation {
  const actor = actorOf(user);
  const panel = input.panelId ? PANEL_BY_ID[input.panelId] : undefined;
  const results = input.results.map(r => ({ ...r, id: r.id || uuidv4() }));
  if (existing) {
    // Same component again replaces it; others accumulate (as investigationLabService.addResults does).
    const merged = [...(existing.results ?? [])];
    for (const r of results) {
      const i = merged.findIndex(m => (m.parameter ?? '').toLowerCase() === (r.parameter ?? '').toLowerCase());
      if (i >= 0) merged[i] = { ...r, investigationId: existing.id }; else merged.push({ ...r, investigationId: existing.id });
    }
    return {
      ...existing, results: merged, status: 'completed', completedAt: input.at, completedBy: user.id, completedByName: actor.name,
      problemId: input.problemId ?? existing.problemId, planItemId: input.planItemId ?? existing.planItemId, entryMode: input.mode, updatedAt: now,
      ...(input.report?.impression?.trim() ? { interpretation: input.report.impression.trim() } : {}),
    };
  }
  const id = uuidv4();
  return {
    id, patientId: input.patient.id, hospitalId: input.patient.hospitalId || input.patient.registeredHospitalId || user.hospitalId || '',
    patientName: patientFullName(input.patient) || undefined, hospitalNumber: input.patient.hospitalNumber,
    admissionId: input.admissionId,
    type: input.catalogCode || input.panelId || 'other', typeName: input.testName, name: input.testName,
    category: input.report?.category ?? panel?.category ?? 'laboratory', priority: 'routine', status: 'completed',
    requestedBy: user.id, requestedByName: actor.name, requestedAt: input.at,
    completedAt: input.at, completedBy: user.id, completedByName: actor.name,
    results: results.map(r => ({ ...r, investigationId: id })),
    ...(input.report?.impression?.trim() ? { interpretation: input.report.impression.trim() } : {}),
    clinicalInfo: input.report
      ? (input.mode === 'scan' ? 'Report read from the scanned pages with assistance and confirmed by the clinician' : 'Report entered on the patient page')
      : input.mode === 'scan' ? 'Results read from the lab slip with assistance and confirmed by the clinician'
      : input.mode === 'paste' ? 'Results pasted as text, read with assistance and confirmed by the clinician'
      : 'Results typed on the patient page',
    problemId: input.problemId, planItemId: input.planItemId, entryMode: input.mode,
    createdAt: now, updatedAt: now,
  } as Investigation;
}

/** Save the results (and the slip photo, and the plan item's status) in one transaction. */
export async function saveResults(input: SaveResultsInput, user: User): Promise<Investigation> {
  if (!input.results.length) throw new Error('Enter at least one result');
  let inv: Investigation | undefined;
  let item: ClinicalPlanItem | undefined;
  const slipsIn = [...(input.slip ? [input.slip] : []), ...(input.slips ?? [])];
  let savedSlips: PatientPhoto[] = [];
  await db.transaction('rw', db.investigations, db.patientPhotos, db.clinicalPlanItems, async () => {
    const existing = input.investigationId ? await db.investigations.get(input.investigationId) : undefined;
    if (existing && existing.patientId !== input.patient.id) throw new Error('That investigation belongs to another patient');
    inv = investigationFor(input, user, existing);
    await db.investigations.put(inv);
    if (slipsIn.length) {
      savedSlips = slipsIn.map(s => ({ ...s, investigationId: inv!.id, problemId: s.problemId ?? input.problemId }));
      await db.patientPhotos.bulkPut(savedSlips);
    }
    if (input.planItemId && input.completePlanItem) {
      const it = await db.clinicalPlanItems.get(input.planItemId);
      if (it && it.patientId === input.patient.id && it.status !== 'done') {
        const ts = new Date().toISOString();
        item = { ...it, status: 'done', lastReview: { status: 'done', note: `Results recorded: ${input.testName}`, by: actorOf(user).name || user.id, at: ts }, updatedAt: ts };
        await db.clinicalPlanItems.put(item);
      }
    }
  });
  await syncRecord('investigations', inv as unknown as Record<string, unknown>);
  if (savedSlips.length) await syncPhotos(savedSlips, user);
  if (item) await syncRecord('clinicalPlanItems', item as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, input.investigationId ? 'update' : 'create', 'investigations', inv!.id, { newValue: { results: input.results.length, mode: input.mode, problemId: input.problemId } });
  return inv!;
}

/**
 * Read a written report (ultrasound, Doppler, X-ray, echo...) with Claude
 * (server proxy), a few pages per call, merged in page order. Throws on
 * failure; the caller shows aiFailureReason.
 */
export async function readImagingReport(pageDataUrls: string[], signal?: AbortSignal): Promise<ReadReport> {
  const parts: ReadReport[] = [];
  for (const batch of batches(pageDataUrls, AI_MAX_IMAGES)) {
    const raw = await proxyVisionJsonText(batch, REPORT_SCAN_SYSTEM_PROMPT, REPORT_SCAN_USER_TEXT, 4000, signal);
    const parsed = parseReportReply(raw);
    if (parsed === null) throw new Error('The report could not be read. Type the findings instead.');
    parts.push(normaliseReport(parsed));
  }
  return mergeReports(parts);
}

/** Read a lab slip with Claude (server proxy). Throws on failure; the caller shows aiFailureReason. */
export async function scanLabSlip(imageDataUrl: string, signal?: AbortSignal): Promise<NormalisedScan> {
  const reply = await proxyVisionJson<unknown>(imageDataUrl, SCAN_SYSTEM_PROMPT, SCAN_USER_TEXT, { signal });
  return normaliseScan(reply);
}

/**
 * Read pasted results with Claude (server proxy). The text is cleaned of
 * identifiers first (prepPastedText); returns one scan per test per date.
 * Throws on failure; the caller shows aiFailureReason.
 */
export async function readPastedResults(text: string, identifiers: Array<string | null | undefined>, signal?: AbortSignal): Promise<{ scans: NormalisedScan[]; notes: string[] }> {
  const clean = prepPastedText(text, identifiers);
  if (!clean) return { scans: [], notes: [] };
  const raw = await proxyChat({ system: PASTE_SYSTEM_PROMPT, prompt: PASTE_USER_PREFIX + clean, maxTokens: 6000, responseFormat: { type: 'json_object' }, effort: 'low', signal });
  return normalisePasted(raw);
}

/** Ask Claude for a draft interpretation of the de-identified payload. */
export async function interpretWithClaude(payloadJson: string): Promise<AiInterpretation> {
  const raw = await proxyChat({ system: INTERPRET_SYSTEM_PROMPT, prompt: payloadJson, maxTokens: 1200, responseFormat: { type: 'json_object' } });
  return parseInterpretReply(raw);
}
