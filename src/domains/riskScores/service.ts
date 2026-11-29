/**
 * Persistence for risk assessments (calculatorResults) and adverse events
 * (adverseEvents). Offline-first through Dexie, mirrored on the existing sync
 * path (calculator_results, adverse_events), audited by the Dexie audit patch.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import { logAuditEvent } from '../../services/auditService';
import type { CalculatorResult, User } from '../../types';
import { canSign } from '../clinical/clerking/lifecycle';
import { buildRiskRecord, seriesOf, type NewRiskAssessment, type RiskActor } from './riskAssessments';
import { newAdverseEvent, reviewAdverseEvent, withAllergy, type NewAdverseEvent, type ReviewDecision } from './adverseEvents';
import type { AdverseEvent, RiskAssessmentRecord, RiskScoreType } from './records';

const nowIso = () => new Date().toISOString();

export const riskActorOf = (u: Pick<User, 'id' | 'role' | 'firstName' | 'lastName'>): RiskActor => ({
  id: u.id, role: u.role, name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined,
});

/** Write prepared rows (a repeat save of a stable id updates it, keeping createdAt). */
export async function putRiskRows(rows: RiskAssessmentRecord[]): Promise<void> {
  if (!rows.length) return;
  const existing = await db.calculatorResults.bulkGet(rows.map(r => r.id));
  const kept = rows.map((r, i) => (existing[i]?.createdAt ? { ...r, createdAt: existing[i]!.createdAt } : r));
  await db.calculatorResults.bulkPut(kept);
  for (const r of kept) await syncRecord('calculatorResults', r as unknown as Record<string, unknown>);
}

/** Save one assessment from any capture point. Never throws into the caller's own save: returns null on failure. */
export async function saveRiskAssessment(n: Omit<NewRiskAssessment, 'by'> & { by?: RiskActor }, user?: Pick<User, 'id' | 'role' | 'firstName' | 'lastName'> | null): Promise<RiskAssessmentRecord | null> {
  try {
    const by = n.by ?? (user ? riskActorOf(user) : { id: 'system' });
    const row = buildRiskRecord({ ...n, by }, uuidv4, nowIso());
    await putRiskRows([row]);
    return row;
  } catch (e) {
    console.warn('[risk assessment] not saved:', e);
    return null;
  }
}

export async function listRiskAssessments(patientId: string): Promise<CalculatorResult[]> {
  const rows = await db.calculatorResults.where('patientId').equals(patientId).toArray();
  return rows.filter(r => r.calculatorType === 'caprini' || r.calculatorType === 'braden');
}

export async function latestRisk(patientId: string, type: RiskScoreType) {
  const s = seriesOf(await listRiskAssessments(patientId), type);
  return s[s.length - 1] ?? null;
}

// ── Adverse events ─────────────────────────────────────────────────────────

export async function listAdverseEvents(patientId: string): Promise<AdverseEvent[]> {
  return db.adverseEvents.where('patientId').equals(patientId).toArray();
}

export async function recordAdverseEvent(n: NewAdverseEvent, user: User): Promise<AdverseEvent> {
  const e = newAdverseEvent(n, riskActorOf(user), uuidv4, nowIso());
  await db.adverseEvents.put(e);
  await syncRecord('adverseEvents', e as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'create', 'adverse_events', e.id, { newValue: { kind: e.kind, severity: e.severity, agent: e.drug || e.intervention } });
  return e;
}

/**
 * A doctor confirms or refutes a reaction. On confirmation, and only when the
 * doctor ticked it, the reaction is added to the patient's allergy /
 * intolerance list (in the same transaction).
 */
export async function reviewAdverseEventById(id: string, d: ReviewDecision, user: User): Promise<AdverseEvent> {
  const existing = await db.adverseEvents.get(id);
  if (!existing) throw new Error('Adverse event not found');
  const { event, allergyText } = reviewAdverseEvent(existing, d, riskActorOf(user), canSign(riskActorOf(user)), nowIso());
  let patientRow: Record<string, unknown> | null = null;
  await db.transaction('rw', [db.adverseEvents, db.patients], async () => {
    await db.adverseEvents.put(event);
    if (allergyText) {
      const p = await db.patients.get(event.patientId);
      if (p) {
        const next = { ...p, allergies: withAllergy(p.allergies, allergyText), updatedAt: new Date() };
        await db.patients.put(next);
        patientRow = next as unknown as Record<string, unknown>;
      }
    }
  });
  await syncRecord('adverseEvents', event as unknown as Record<string, unknown>);
  if (patientRow) await syncRecord('patients', patientRow);
  void logAuditEvent(user.id, d.confirmed ? 'approve' : 'update', 'adverse_events', id, {
    newValue: { status: event.status, addedToAllergies: !!allergyText },
  });
  return event;
}

export async function markAdverseEventInError(id: string, reason: string, user: User): Promise<AdverseEvent> {
  const existing = await db.adverseEvents.get(id);
  if (!existing) throw new Error('Adverse event not found');
  if (reason.trim().length < 3) throw new Error('Give the reason');
  const event: AdverseEvent = { ...existing, status: 'entered_in_error', errorReason: reason.trim(), updatedAt: nowIso() };
  await db.adverseEvents.put(event);
  await syncRecord('adverseEvents', event as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'update', 'adverse_events', id, { newValue: { status: 'entered_in_error' } });
  return event;
}
