/**
 * Saving the weekly report (Dexie homeCareReports, synced to
 * home_care_reports). A sent report is never changed: the server's guard
 * refuses it too, so re-pushes are harmless.
 */
import { db } from '../../../database/db';
import { syncRecord } from '../../../services/cloudSyncService';
import type { HomeCareEnrolment } from '../types';
import type { HomeCareReport, ReportContent } from './reportTypes';

export interface ReportActor { id: string; name: string }

async function put(r: HomeCareReport): Promise<HomeCareReport> {
  await db.homeCareReports.put(r);
  void syncRecord('homeCareReports', r as unknown as Record<string, unknown>);
  return r;
}

export function newReport(e: HomeCareEnrolment, period: { start: string; end: string }, content: ReportContent, opts: { includeHiv: boolean; assisted: boolean }, actor: ReportActor, now = new Date()): HomeCareReport {
  const t = now.toISOString();
  return {
    id: globalThis.crypto.randomUUID(), enrolmentId: e.id, patientId: e.patientId, hospitalId: e.hospitalId,
    periodStart: period.start, periodEnd: period.end, status: 'draft', content,
    includeHiv: opts.includeHiv, assisted: opts.assisted,
    createdBy: actor.id, createdByName: actor.name, createdAt: t, updatedAt: t,
  };
}

export async function saveReportDraft(r: HomeCareReport): Promise<HomeCareReport> {
  const cur = await db.homeCareReports.get(r.id);
  if (cur?.status === 'sent') throw new Error('This report has been sent and can no longer be changed.');
  return put({ ...r, status: r.status === 'sent' ? 'approved' : r.status, updatedAt: new Date().toISOString() });
}

export async function approveReport(r: HomeCareReport, actor: ReportActor): Promise<HomeCareReport> {
  const t = new Date().toISOString();
  return saveReportDraft({ ...r, status: 'approved', approvedBy: actor.id, approvedByName: actor.name, approvedAt: t });
}

export async function markReportSent(r: HomeCareReport, sent: { body: string; recipientName?: string; recipientPhone?: string }, actor: ReportActor): Promise<HomeCareReport> {
  if (r.status !== 'approved') throw new Error('Approve the report before sending it.');
  const t = new Date().toISOString();
  return put({ ...r, status: 'sent', body: sent.body, recipientName: sent.recipientName, recipientPhone: sent.recipientPhone, sentAt: t, sentByName: actor.name, updatedAt: t });
}
