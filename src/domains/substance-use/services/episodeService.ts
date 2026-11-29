/**
 * Withdrawal monitoring episodes: start, observe, record doses given, close.
 *
 * Offline-first: every write goes to Dexie first, then is mirrored on the
 * existing sync path (syncRecord; the periodic push picks up anything that
 * could not go at once). Observations and doses are new rows, never edits, so
 * entries from two devices never overwrite each other. Nothing here
 * prescribes: a dose is recorded only after staff have given it.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import type { DetoxMonitoringRecord, DetoxStatus, SubstanceUseAssessment, User } from '../../../types';
import type { DetoxEpisode, EpisodeOutcome, EpisodeProtocol, EpisodeScale, EpisodeSetting } from '../episodeTypes';
import { reviewMonitoringRecord } from './detoxMonitoring';
import { detectRedFlags, toTime, validateObservation, type ObservationDraft } from './monitoringRules';
import { validateDose, type DoseDraft } from './dosing';
import { primaryCategory } from './analytics';
import { validateClose, type CloseEpisodeInput } from './closeRules';

const nowIso = () => new Date().toISOString();
const nameOf = (u: User) => [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email || 'Staff';
const sync = (table: string, row: object) => syncRecord(table, row as Record<string, unknown>).catch(() => undefined);

async function audit(assessment: SubstanceUseAssessment, user: User, action: string, details: string) {
  const entry = { action, performedBy: user.id, performedAt: new Date(), details };
  const next = { ...assessment, auditLog: [...(assessment.auditLog ?? []), entry], updatedAt: new Date() };
  return next;
}

export interface StartEpisodeInput {
  assessmentId: string;
  scale: EpisodeScale;
  protocol: EpisodeProtocol;
  protocolNotes?: string;
  setting: EpisodeSetting;
  startedAt: Date;
}

export async function startEpisode(input: StartEpisodeInput, user: User): Promise<DetoxEpisode> {
  const assessment = await db.substanceUseAssessments.get(input.assessmentId);
  if (!assessment) throw new Error('Assessment not found.');
  const t = toTime(input.startedAt);
  if (!Number.isFinite(t)) throw new Error('Start time is required.');
  if (t > Date.now() + 5 * 60_000) throw new Error('Start time is in the future.');
  const open = await db.detoxEpisodes.where('assessmentId').equals(assessment.id).filter(e => e.status === 'active').count();
  if (open) throw new Error('This assessment already has an active monitoring episode.');

  const primary = assessment.substances?.find(s => s.isPrimaryConcern) ?? assessment.substances?.[0];
  const ts = nowIso();
  const episode: DetoxEpisode = {
    id: uuidv4(),
    patientId: assessment.patientId,
    hospitalId: assessment.hospitalId || user.hospitalId || undefined,
    assessmentId: assessment.id,
    substanceCategory: primaryCategory(assessment) ?? 'other',
    substanceName: primary?.substanceName || assessment.primarySubstance,
    scale: input.scale, protocol: input.protocol, protocolNotes: input.protocolNotes?.trim() || undefined, setting: input.setting,
    startedAt: new Date(t).toISOString(), startedBy: user.id, startedByName: nameOf(user),
    status: 'active', createdAt: ts, updatedAt: ts,
  };
  const updated = { ...(await audit(assessment, user, 'MONITORING_STARTED', `${input.scale} monitoring started (${input.protocol}, ${input.setting})`)), status: 'detox_in_progress' as DetoxStatus };
  await db.transaction('rw', db.detoxEpisodes, db.substanceUseAssessments, async () => {
    await db.detoxEpisodes.put(episode);
    await db.substanceUseAssessments.put(updated);
  });
  void sync('detoxEpisodes', episode);
  void sync('substanceUseAssessments', updated);
  void logAuditEvent(user.id, 'create', 'detox_episodes', episode.id, { newValue: { assessmentId: episode.assessmentId, scale: episode.scale } });
  return episode;
}

export interface ObservationExtras {
  notes?: string;
  painScore?: number;
}

/** Save one observation. Throws with the validation messages when it cannot be saved. */
export async function recordObservation(episode: DetoxEpisode, draft: ObservationDraft, user: User, extras: ObservationExtras = {}, scaleComplete = true): Promise<DetoxMonitoringRecord> {
  if (episode.status !== 'active') throw new Error('This episode is closed.');
  const errors = validateObservation(draft, episode, new Date(), scaleComplete);
  if (errors.length) throw new Error(errors.join(' '));
  const flags = detectRedFlags(draft, episode.substanceCategory);
  const scored = episode.scale !== 'none' && !draft.scaleNotDoneReason && typeof draft.scaleTotal === 'number';
  const base = {
    ciwaScore: scored && episode.scale === 'CIWA-Ar' ? draft.scaleTotal! : undefined,
    cowsScore: scored && episode.scale === 'COWS' ? draft.scaleTotal! : undefined,
    pulse: draft.pulse, bloodPressure: draft.bloodPressure?.trim() || undefined, temperature: draft.temperature,
    respiratoryRate: draft.respiratoryRate, oxygenSaturation: draft.oxygenSaturation,
    alertsTriggered: flags.map(f => f.label),
    requiresEscalation: flags.length > 0,
    escalationReason: flags.length ? flags.map(f => f.label).join('; ') : undefined,
  };
  const review = reviewMonitoringRecord(base);
  if (review.errors.length) throw new Error(review.errors.join(' '));
  const ts = new Date();
  const rec: DetoxMonitoringRecord = {
    id: uuidv4(), assessmentId: episode.assessmentId, patientId: episode.patientId, episodeId: episode.id, entryKind: 'observation',
    recordedAt: new Date(toTime(draft.recordedAt)), recordedBy: user.id, recordedByName: nameOf(user),
    ...base,
    scaleType: episode.scale === 'none' ? undefined : episode.scale,
    scaleItems: scored ? draft.scaleItems : undefined,
    scaleTotal: scored ? draft.scaleTotal! : undefined,
    scaleNotDoneReason: draft.scaleNotDoneReason?.trim() || undefined,
    glucose: draft.glucose, rass: draft.rass, hydration: draft.hydration,
    clinicalSigns: draft.clinicalSigns?.length ? draft.clinicalSigns : undefined,
    redFlags: flags.map(f => f.id),
    hallucinationsPresent: draft.clinicalSigns?.includes('hallucinations') || undefined,
    suicidalIdeation: draft.clinicalSigns?.includes('suicidal') || undefined,
    painScore: extras.painScore,
    medicationsGiven: [],
    notes: extras.notes?.trim() || undefined,
    alertsTriggered: review.alertsTriggered,
    requiresEscalation: review.requiresEscalation,
    escalationReason: review.escalationReason,
    createdAt: ts, updatedAt: ts,
  };
  await db.detoxMonitoringRecords.put(rec);
  void sync('detoxMonitoringRecords', rec);
  return rec;
}

export interface DoseExtras {
  indication?: string;
  adverseEffects?: string[];
  notes?: string;
}

/** Record a dose staff have GIVEN (never a prescription). */
export async function recordDose(episode: DetoxEpisode, draft: DoseDraft, user: User, extras: DoseExtras = {}): Promise<DetoxMonitoringRecord> {
  if (episode.status !== 'active') throw new Error('This episode is closed.');
  const errors = validateDose(draft, episode.startedAt);
  if (errors.length) throw new Error(errors.join(' '));
  const at = new Date(toTime(draft.givenAt));
  const adverse = (extras.adverseEffects ?? []).filter(Boolean);
  const serious = adverse.filter(a => a === 'respiratory_depression' || a === 'over_sedation');
  const ts = new Date();
  const rec: DetoxMonitoringRecord = {
    id: uuidv4(), assessmentId: episode.assessmentId, patientId: episode.patientId, episodeId: episode.id, entryKind: 'dose',
    recordedAt: at, recordedBy: user.id, recordedByName: nameOf(user),
    medicationsGiven: [{
      medication: draft.medication.trim(), amount: draft.amount!, unit: draft.unit.trim(), dose: `${draft.amount} ${draft.unit.trim()}`,
      route: draft.route.trim(), time: at, givenBy: user.id, givenByName: nameOf(user), indication: extras.indication?.trim() || undefined,
    }],
    adverseEffects: adverse.length ? adverse : undefined,
    redFlags: serious.length ? serious : undefined,
    notes: extras.notes?.trim() || undefined,
    alertsTriggered: adverse.length ? [`Adverse effect after dose: ${adverse.join(', ').replace(/_/g, ' ')}`] : [],
    requiresEscalation: serious.length > 0,
    escalationReason: serious.length ? `Adverse effect: ${serious.join(', ').replace(/_/g, ' ')}` : undefined,
    createdAt: ts, updatedAt: ts,
  };
  await db.detoxMonitoringRecords.put(rec);
  void sync('detoxMonitoringRecords', rec);
  return rec;
}

const STATUS_FOR_OUTCOME: Record<EpisodeOutcome, DetoxStatus> = {
  completed: 'detox_completed', transferred: 'transferred', referred: 'transferred', self_discharged: 'abandoned',
};

export { validateClose, type CloseEpisodeInput } from './closeRules';

export async function closeEpisode(episode: DetoxEpisode, c: CloseEpisodeInput, user: User): Promise<DetoxEpisode> {
  const errors = validateClose(episode, c);
  if (errors.length) throw new Error(errors.join(' '));
  const ts = nowIso();
  const closed: DetoxEpisode = {
    ...episode, status: 'closed', closedAt: new Date(toTime(c.closedAt)).toISOString(), closedBy: user.id, closedByName: nameOf(user),
    outcome: c.outcome, referredTo: c.referredTo?.trim() || undefined, summary: c.summary.trim(), updatedAt: ts,
  };
  const assessment = await db.substanceUseAssessments.get(episode.assessmentId);
  const updated = assessment
    ? { ...(await audit(assessment, user, 'MONITORING_CLOSED', `Outcome: ${c.outcome}${closed.referredTo ? ` (${closed.referredTo})` : ''}`)), status: STATUS_FOR_OUTCOME[c.outcome] }
    : null;
  await db.transaction('rw', db.detoxEpisodes, db.substanceUseAssessments, async () => {
    await db.detoxEpisodes.put(closed);
    if (updated) await db.substanceUseAssessments.put(updated);
  });
  void sync('detoxEpisodes', closed);
  if (updated) void sync('substanceUseAssessments', updated);
  void logAuditEvent(user.id, 'update', 'detox_episodes', episode.id, { newValue: { status: 'closed', outcome: c.outcome } });
  return closed;
}
