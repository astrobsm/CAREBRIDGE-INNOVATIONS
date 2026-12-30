/**
 * The doctor's approval of the substance-use clinical summary is saved with
 * the assessment (owner 30 Dec 2026), as an audit-log entry. Fictional data.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SignOff } from '../../../utils/clinicianSignOff';
import { SUMMARY_APPROVED_ACTION, approvalAuditEntry, approvedLine, savedApproval, summarySignKey } from '../summarySignOff';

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

  it('the saved assessment view shows the approval or says there was none', () => {
    const sheet = src('components/AssessmentDetailsSheet.tsx');
    expect(sheet).toContain('savedApproval(a.auditLog)');
    expect(sheet).toContain('Clinical summary not approved by a doctor when saved.');
  });
});
