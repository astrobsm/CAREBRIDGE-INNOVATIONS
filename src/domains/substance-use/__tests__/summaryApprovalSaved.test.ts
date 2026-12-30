/**
 * The doctor's approval of the substance-use clinical summary is saved with
 * the assessment (owner 30 Dec 2026), as an audit-log entry. Fictional data.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SignOff } from '../../../utils/clinicianSignOff';
import { SUMMARY_APPROVED_ACTION, approvalAuditEntry, approvedLine, lateApprovalAuditEntry, savedApproval, savedApprovalState, savedSummaryKey, summarySignKey } from '../summarySignOff';

const key = summarySignKey('pt-fictional-1', { age: 40, substances: ['alcohol'] });
const so = (at: string, byName = 'Dr Test Approver'): SignOff => ({ byId: 'u-test', byName, role: 'consultant', at, key });
const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('saved substance-use summary approval', () => {
  it('becomes an audit-log entry naming the approver', () => {
    const e = approvalAuditEntry(so('2026-12-30T09:15:00'));
    expect(e.action).toBe(SUMMARY_APPROVED_ACTION);
    expect(e.performedBy).toBe('u-test');
    expect(e.performedAt).toBeInstanceOf(Date);
    expect(e.details).toBe('Reviewed and approved by Dr Test Approver (consultant) on 30/12/2026 09:15.');
    expect(e.signOff.key).toBe(key);
  });

  it('reads back the latest approval, and none when there is none', () => {
    const log = [
      { action: 'ASSESSMENT_CREATED', performedBy: 'u', performedAt: new Date(), details: 'Initial assessment completed' },
      approvalAuditEntry(so('2026-12-30T09:15:00', 'Dr Early')),
      approvalAuditEntry(so('2026-12-30T11:00:00', 'Dr Later')),
    ];
    expect(savedApproval(log)?.byName).toBe('Dr Later');
    expect(savedApproval([log[0]])).toBeNull();
    expect(savedApproval(undefined)).toBeNull();
    expect(approvedLine(so('2026-12-30T11:00:00'))).toMatch(/^Reviewed and approved by/);
  });

  it('the page saves a still-valid approval and clears it with the form', () => {
    const page = src('pages/SubstanceUseAssessmentPage.tsx');
    expect(page).toContain('signOffValid(summarySignOff, summarySignKey(selectedPatientId, formData)) ? summarySignOff : null');
    expect(page).toContain('...(approval ? [approvalAuditEntry(approval)] : [])');
    expect(page).toMatch(/const resetForm = \(\) => \{\s*setSummarySignOff\(null\);/);
  });

  it('the saved assessment view shows the approval, and a doctor can approve later (owner 30 Dec 2026)', () => {
    const sheet = src('components/AssessmentDetailsSheet.tsx');
    expect(sheet).toContain('savedApprovalState(a)');
    expect(sheet).toContain('Clinical summary not yet approved by a doctor.');
    expect(sheet).toContain('maySignOff(user?.role)');
    expect(sheet).toContain('lateApprovalAuditEntry(signOff)');
  });

  it('a later approval covers the saved record and lapses when its content changes', () => {
    const rec = { id: 'a1', patientId: 'p1', demographics: { age: 40 }, substances: [{ id: 's1', substanceName: 'Fictional' }], addictionSeverityScore: { total: 10 },
      withdrawalRiskPrediction: { overallRisk: 'low' }, careSettingDecision: { recommendation: 'outpatient' }, clinicianOverride: undefined, dsmCriteria: undefined, relevantComorbidities: [] } as never as Parameters<typeof savedSummaryKey>[0];
    const signOff = { byId: 'd1', byName: 'Dr Fictional', role: 'consultant', at: '2026-12-30T10:00:00.000Z', key: savedSummaryKey(rec) };
    const entry = lateApprovalAuditEntry(signOff);
    expect(entry.scope).toBe('saved');
    expect(entry.details).toMatch(/^Reviewed and approved by Dr Fictional .*\(approved after saving\)$/);
    expect(savedApprovalState({ ...rec, auditLog: [] }).state).toBe('none');
    expect(savedApprovalState({ ...rec, auditLog: [entry] }).state).toBe('approved');
    const changed = { ...rec, substances: [{ id: 's1', substanceName: 'Changed' }] } as typeof rec;
    expect(savedApprovalState({ ...changed, auditLog: [entry] }).state).toBe('lapsed');
    // An approval made when saving stays valid as saved.
    expect(savedApprovalState({ ...changed, auditLog: [approvalAuditEntry({ ...signOff, key: 'form-key' })] }).state).toBe('approved');
  });
});
