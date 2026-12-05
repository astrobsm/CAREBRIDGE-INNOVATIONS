import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { hivConsentFor, hivReleaseProblem } from '../reports/hivConsent';
import { LATE_ENTRY_HOURS } from '../visits/visitTypes';
import { visitFlags } from '../visits/geo';

describe('HIV in weekly reports: the patient, or a reader with the patient\'s written agreement', () => {
  const consent = hivConsentFor('Ngozi Okafor', 'Dr A', new Date('2026-12-05T10:00:00Z'));
  it('allows any report without HIV, and HIV to the patient', () => {
    expect(hivReleaseProblem({ includeHiv: false, recipientIsPatient: false, recipientName: 'Anyone' })).toBeNull();
    expect(hivReleaseProblem({ includeHiv: true, recipientIsPatient: true })).toBeNull();
  });
  it('refuses HIV to a relative without the confirmed agreement', () => {
    expect(hivReleaseProblem({ includeHiv: true, recipientIsPatient: false, recipientName: 'Ngozi Okafor' })).toMatch(/agreed in writing/);
    expect(hivReleaseProblem({ includeHiv: true, recipientIsPatient: false, recipientName: '' , consent })).toMatch(/no name/);
  });
  it('allows HIV to the named reader the agreement covers, and no one else', () => {
    expect(hivReleaseProblem({ includeHiv: true, recipientIsPatient: false, recipientName: '  ngozi  okafor ', consent })).toBeNull();
    expect(hivReleaseProblem({ includeHiv: true, recipientIsPatient: false, recipientName: 'Chika Okafor', consent })).toMatch(/not Chika Okafor/);
  });
  it('records who confirmed it and when', () => {
    expect(consent).toEqual({ recipientName: 'Ngozi Okafor', confirmedByName: 'Dr A', confirmedAt: '2026-12-05T10:00:00.000Z' });
  });
});

describe('late entry is 6 hours (owner decision, 2026-12-05)', () => {
  const HOME = { lat: 6.45, lng: 7.5 };
  const at = { lat: 6.45, lng: 7.5, accuracyM: 10 };
  const run = (serverAt: string) => visitFlags({ arrive: at, home: HOME, arriveDeviceAt: '2026-12-07T08:00:00Z', leaveDeviceAt: '2026-12-07T09:00:00Z', deviceSubmittedAt: serverAt, serverAt }).flags;
  it('app and server agree', () => {
    expect(LATE_ENTRY_HOURS).toBe(6);
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261207100000_home_care_visit_late_entry_6h.sql'), 'utf8');
    expect(sql).toMatch(/> interval '6 hours' THEN/);
    expect(sql).not.toMatch(/interval '12 hours'/);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.app_home_care_visit_submit\(p_token TEXT, p_pin TEXT, p_payload JSONB\)/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_home_care_visit_submit\(TEXT, TEXT, JSONB\) TO anon/);
  });
  it('flags 7 hours after leaving, not 5', () => {
    expect(run('2026-12-07T16:00:00Z')).toContain('late_entry');
    expect(run('2026-12-07T14:00:00Z')).not.toContain('late_entry');
  });
});
