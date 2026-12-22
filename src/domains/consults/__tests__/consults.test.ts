import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../../services/supabaseClient', () => ({ supabase: null }));
vi.mock('../../review-share/loadPatientRecords', () => ({ loadPatientRecords: async () => null }));

import { consultSnapshot, consultText, inviteProblem, locationOf, referralRows, ageSexOf, consultBatchNumber, type ConsultData, type ConsultInvite } from '../consultLetter';
import { buildConsultPdf, consultPdfFileName } from '../consultPdf';
import { createSnapshotShare, isConsultShare, refreshReviewShare, SHARES_TABLE, type ShareDeps } from '../../review-share/shareService';
import type { Admission } from '../../../types';

const src = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');
const pdfText = (doc: { output: (t: 'arraybuffer') => ArrayBuffer }) => Buffer.from(doc.output('arraybuffer')).toString('latin1');
const NOW = new Date('2026-12-21T10:00:00');
const hospital = { name: 'Test Foundation Hospital', address: '1 Test Road', city: 'Enugu', state: 'Enugu' };
const patientAddr = { address: '5 Example Close', city: 'Enugu', state: 'Enugu' };
const admission = { wardName: 'Male Surgical Ward', bedNumber: '12', admissionDate: '2026-12-18T09:00:00', admissionNumber: 'ADM-1' } as unknown as Admission;

const data = (over: Partial<ConsultData> = {}): ConsultData => ({
  patient: { name: 'Ada Testperson', hospitalNumber: 'TST 0001', ageSex: '56 years · Male', phone: '0800' },
  location: locationOf(admission, hospital, patientAddr),
  summary: {
    diagnoses: ['Diabetic foot ulcer, right'], keyPoints: ['HbA1c 10.2%'], medications: ['Metformin 500 mg oral 12 hourly'],
    allergies: ['Penicillin'], pendingInvestigations: ['Wound swab culture'],
    latestVitals: { bloodPressureSystolic: 150, bloodPressureDiastolic: 90, pulse: 96, temperature: 37.8, respiratoryRate: 18, oxygenSaturation: 97, recordedAt: new Date('2026-12-21T08:00:00') },
  },
  requestedBy: { name: 'Dr Test Owner', role: 'consultant', phone: '0801' },
  hospital: { id: 'h1', name: 'Test Foundation Hospital', address: '1 Test Road, Enugu' },
  now: NOW,
  ...over,
});
const endo: ConsultInvite = { specialty: 'Endocrinology/Diabetology', reason: 'Poor glucose control before debridement', target: 'Glucose 6–10 mmol/L before theatre', urgency: 'urgent' };
const vasc: ConsultInvite = { specialty: 'Vascular Surgery', reason: 'Absent foot pulses', target: 'Decide on revascularisation', urgency: 'routine' };

describe('where the patient is', () => {
  it('inpatient: ward, bed, hospital and admission date', () => {
    const l = locationOf(admission, hospital, patientAddr);
    expect(l.setting).toBe('Inpatient');
    expect(l.lines[0]).toBe('Ward: Male Surgical Ward, bed 12');
    expect(l.lines[1]).toBe('Hospital: Test Foundation Hospital — 1 Test Road, Enugu, Enugu');
    expect(l.lines[2]).toMatch(/^Admitted 18 Dec 2026 \(admission ADM-1\)/);
  });
  it('home care and outpatient', () => {
    expect(locationOf(null, hospital, patientAddr, true)).toMatchObject({ setting: 'At home (home care)', lines: ['Home address: 5 Example Close, Enugu, Enugu', expect.stringMatching(/^Care team: Test Foundation/)] });
    expect(locationOf(null, hospital, patientAddr).setting).toBe('Outpatient');
  });
  it('age and sex', () => {
    expect(ageSexOf({ dateOfBirth: new Date('1970-06-01'), gender: 'male' } as never, NOW)).toBe('56 years · Male');
    expect(ageSexOf({} as never, NOW)).toBe('Age and sex not recorded');
  });
});

describe('each invite needs a reason and a target', () => {
  it('flags what is missing', () => {
    expect(inviteProblem(endo)).toBeNull();
    expect(inviteProblem({ ...endo, reason: ' ' })).toMatch(/reason for Endocrinology/);
    expect(inviteProblem({ ...endo, target: '' })).toMatch(/target for Endocrinology/);
  });
});

describe('the letter', () => {
  it('text carries the patient, location, reason, target, urgency and summary', () => {
    const t = consultText(endo, data());
    for (const s of ['To: the Endocrinology/Diabetology team', 'URGENT: REQUEST FOR ENDOCRINOLOGY', 'Ada Testperson · Hospital no. TST 0001', 'Location: Inpatient', 'Ward: Male Surgical Ward, bed 12',
      'Reason for the consultation: Poor glucose control', 'target): Glucose 6–10 mmol/L', 'Diabetic foot ulcer', 'Penicillin', 'BP 150/90 mmHg', 'Wound swab culture', 'Dr Test Owner · 0801']) expect(t).toContain(s);
  });
  it('PDF: a letter per specialty, with the location and summary', () => {
    const doc = buildConsultPdf([endo, vasc], data());
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    const t = pdfText(doc);
    for (const s of ['the Endocrinology/Diabetology team', 'the Vascular Surgery team', 'Male Surgical Ward, bed 12', 'Absent foot pulses', 'Decide on revascularisation', 'Diabetic foot ulcer', 'Signature']) expect(t).toContain(s);
    expect(consultPdfFileName('Ada Testperson', [endo, vasc], NOW)).toBe('Consult_2_specialties_Ada_Testperson_20261221.pdf');
  });
  it('link snapshot: consult heading, request section, summary, no photos', () => {
    const s = consultSnapshot([endo], data());
    expect(s.heading).toBe('Consultation request: Endocrinology/Diabetology');
    expect(s.patient.fields).toEqual(expect.arrayContaining([{ label: 'Location', value: 'Inpatient' }, { label: 'Ward', value: 'Male Surgical Ward, bed 12' }]));
    expect(s.sections[0].items[0].fields).toEqual([{ label: 'Reason', value: endo.reason }, { label: 'Target', value: endo.target }]);
    expect(s.sections[1].title).toBe('Clinical summary');
    expect(s.photos).toEqual({ included: 0, total: 0, omitted: 0 });
  });
  it('saved as one referrals row per specialty, sharing the request number', () => {
    const rows = referralRows([endo, vasc], data(), 'p1', { id: 'u1' }, { batch: 'CON-20261221-ABCD', id: n => `r${n}` });
    expect(rows.map(r => [r.id, r.toSpecialty, r.priority, r.referralNumber, r.status, r.referralType, r.fromHospitalId])).toEqual([
      ['r0', 'Endocrinology/Diabetology', 'urgent', 'CON-20261221-ABCD', 'pending', 'internal', 'h1'],
      ['r1', 'Vascular Surgery', 'routine', 'CON-20261221-ABCD', 'pending', 'internal', 'h1'],
    ]);
    expect(rows[0].referralQuestions).toBe('Target: Glucose 6–10 mmol/L before theatre');
    expect(rows[0].clinicalSummary).toMatch(/^Location: Inpatient \(Ward: Male Surgical Ward, bed 12/);
    expect(consultBatchNumber(NOW, 'ab-cd-ef')).toBe('CON-20261221-ABCD');
  });
});

describe('the consult link', () => {
  const calls: { table: string; op: string; payload?: Record<string, unknown> }[] = [];
  const sb = { from: (table: string) => ({ insert: (p: Record<string, unknown>) => ({ then: (res: (v: unknown) => unknown) => { calls.push({ table, op: 'insert', payload: p }); return Promise.resolve({ data: null, error: null }).then(res); } }) }) } as unknown as ShareDeps['supabase'];
  it('is a review link that opens at once, with only hashes stored, and is marked as a consult', async () => {
    let n = 0;
    const r = await createSnapshotShare({ patientId: 'p1', expiry: '7d', withPin: true, consent: true, inviteeNote: 'Consult: Vascular Surgery', sharedBy: { id: 'u1', name: 'Dr Test Owner' }, snapshot: consultSnapshot([vasc], data()), patientName: 'Ada Testperson' },
      { supabase: sb, online: () => true, origin: 'https://example.test', now: () => NOW, newId: () => `id-${++n}` });
    expect(calls).toHaveLength(1);
    const row = calls[0].payload!;
    expect(calls[0].table).toBe(SHARES_TABLE);
    expect(row.snapshot_batch).toBeTruthy();
    expect(row.photo_count).toBe(0);
    expect(String(row.token_hash)).toMatch(/^[0-9a-f]{64}$/);
    // The PIN is nowhere outside the hashes (a 4-digit PIN can appear by chance inside a hex hash or salt).
    const { token_hash: _t, pin_hash: _p, pin_salt: _s, ...rest } = row as Record<string, unknown>;
    expect(JSON.stringify(rest)).not.toContain(r.pin!);
    expect(r.link).toMatch(/^https:\/\/example\.test\/review\//);
    expect(isConsultShare({ invitee_note: 'Consult: Vascular Surgery' })).toBe(true);
  });
  it('refuses without consent, and is never refreshed from the full record', async () => {
    await expect(createSnapshotShare({ patientId: 'p1', expiry: '7d', withPin: true, consent: false, sharedBy: { id: 'u1', name: 'x' }, snapshot: consultSnapshot([vasc], data()), patientName: 'x' }, { supabase: sb, online: () => true })).rejects.toThrow(/agreed/);
    await expect(refreshReviewShare({ id: 's1', patient_id: 'p1', invitee_note: 'Consult: Vascular Surgery' }, { supabase: sb, online: () => true })).rejects.toThrow(/consult link/);
  });
});

describe('screens', () => {
  it('the patient page offers Invite specialties in Quick actions and the phone More sheet', () => {
    const page = src('domains/patients/pages/PatientDetailsPage.tsx');
    expect(page).toContain('data-testid="quick-invite-specialties"');
    expect(page).toContain('data-testid="more-invite-specialties"');
  });
  it('a consult link hides Refresh snapshot; the viewer shows the consult heading', () => {
    expect(src('domains/review-share/components/ManageSharedLinksSheet.tsx')).toContain('{live && !isConsultShare(s) && (');
    expect(src('domains/review-share/viewer/SnapshotView.tsx')).toContain("{snapshot.heading || 'Patient summary for review'}");
  });
});
