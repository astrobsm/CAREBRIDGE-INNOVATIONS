/**
 * Upload scan report (ultrasound, Doppler, X-ray, echo, ECG): owner request
 * 22 Dec 2026. Fictional patients and staff only.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Investigation, User } from '../../../types';
import {
  awaitingReport, batches, cleanReportText, isReport, mergeReports, normaliseReport, parseReportReply,
  reportCategory, reportDate, reportResults, reportStudies, reportText,
} from '../imagingReport';
import { buildPatientTimeline } from '../../patients/patientTimeline';

vi.mock('../../../database', () => ({ db: {} }));
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn() }));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn() }));
vi.mock('../../photos/photoService', () => ({ syncPhotos: vi.fn() }));
vi.mock('../../../services/aiProxy', () => ({ AI_MAX_IMAGES: 3, proxyChat: vi.fn(), proxyVisionJson: vi.fn(), proxyVisionJsonText: vi.fn() }));
vi.mock('../../clinical/services/clerkingService', () => ({ actorOf: (u: User) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`, role: u.role }) }));
import { investigationFor } from '../resultsService';

const NOW = new Date('2026-12-22T10:00:00');
const user = { id: 'u1', firstName: 'Dr', lastName: 'Test', role: 'consultant', hospitalId: 'h1' } as unknown as User;
const patient = { id: 'p1', firstName: 'Ada', lastName: 'Testcase', hospitalNumber: 'TST1', hospitalId: 'h1', registeredHospitalId: 'h1' };

describe('the studies offered', () => {
  const s = reportStudies();
  it('lists ultrasound (incl. abdominopelvic and Doppler), vascular, X-ray, CT/MRI, echo and ECG; no blood tests', () => {
    const codes = s.map(x => x.code);
    expect(codes).toEqual(expect.arrayContaining(['us_abdominopelvic', 'us_doppler', 'art_doppler', 'tte', 'ecg_12']));
    expect(codes).not.toContain('troponin');
    expect(codes).not.toContain('preop_fbc');
    expect(new Set(s.map(x => x.sectionTitle))).toEqual(new Set(['Plain Radiography', 'Advanced Imaging', 'Ultrasound', 'Vascular Studies Request', 'Cardiac & Pre-Operative Workup', 'Echocardiography']));
  });
  it('echo and ECG are cardiology; the rest imaging', () => {
    expect(reportCategory('echocardiography')).toBe('cardiology');
    expect(reportCategory('cardiac_preop')).toBe('cardiology');
    expect(reportCategory('ultrasound')).toBe('imaging');
    expect(reportCategory(undefined)).toBe('imaging');
  });
});

describe('reading the report', () => {
  it('takes the JSON out of a fenced reply, and refuses a reply with none', () => {
    expect(parseReportReply('```json\n{"findings":"x"}\n```')).toEqual({ findings: 'x' });
    expect(parseReportReply('sorry')).toBeNull();
  });
  it('keeps findings and impression, drops name and doctor lines, and reads day-first dates', () => {
    const r = normaliseReport({
      study: 'Abdominopelvic ultrasound scan', report_date: '15/12/2026',
      findings: 'Name: Fictional Person\nLiver: normal size, 14.2 cm.\n\n\n\nRight kidney: 10.1 x 4.5 cm.\nRadiologist: Dr Somebody',
      impression: 'Normal abdominopelvic scan.', unreadable: [],
    }, NOW);
    expect(r.study).toBe('Abdominopelvic ultrasound scan');
    expect(r.date).toBe(new Date(2026, 11, 15).toISOString());
    expect(r.findings).toBe('Liver: normal size, 14.2 cm.\n\nRight kidney: 10.1 x 4.5 cm.');
    expect(r.impression).toBe('Normal abdominopelvic scan.');
    expect(cleanReportText('Referring doctor: Dr X\nAorta normal')).toBe('Aorta normal');
  });
  it('rejects impossible and future dates', () => {
    expect(reportDate('31/02/2026', NOW)).toBeUndefined();
    expect(reportDate('2027-05-01', NOW)).toBeUndefined();
    expect(reportDate('2026-12-01', NOW)).toBe(new Date(2026, 11, 1).toISOString());
  });
  it('joins page batches in order; batches of three', () => {
    expect(batches([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    const m = mergeReports([
      { study: 'Doppler', findings: 'Page one.', impression: '', unreadable: ['corner torn'] },
      { findings: 'Page two.', impression: 'Patent arteries.', unreadable: ['corner torn'], date: '2026-12-01T00:00:00.000Z' },
    ]);
    expect(m).toEqual({ study: 'Doppler', date: '2026-12-01T00:00:00.000Z', findings: 'Page one.\n\nPage two.', impression: 'Patent arteries.', unreadable: ['corner torn'] });
  });
});

describe('saving and showing a report', () => {
  const at = new Date('2026-12-15T12:00:00');
  const results = reportResults({ findings: ' Liver normal. ', impression: 'Normal scan', reportedBy: '' }, at);

  it('saves Findings and Impression (empty ones left out) as an imaging investigation with the conclusion', () => {
    expect(results.map(r => [r.parameter, r.value])).toEqual([['Findings', 'Liver normal.'], ['Impression', 'Normal scan']]);
    const inv = investigationFor({ patient, testName: 'Abdominopelvic Ultrasound', catalogCode: 'us_abdominopelvic', results, at, mode: 'scan', report: { category: 'imaging', impression: 'Normal scan' } }, user, undefined, NOW);
    expect(inv).toMatchObject({ category: 'imaging', status: 'completed', name: 'Abdominopelvic Ultrasound', interpretation: 'Normal scan', entryMode: 'scan' });
    expect(inv.clinicalInfo).toMatch(/Report read from the scanned pages/);
    expect(isReport(inv)).toBe(true);
    expect(reportText(inv)).toEqual({ findings: 'Liver normal.', impression: 'Normal scan', reportedBy: '' });
  });

  it('completes a requested study waiting for its report', () => {
    const req = { id: 'inv-r', patientId: 'p1', hospitalId: 'h1', type: 'us_doppler', name: 'Doppler Ultrasound', category: 'imaging', priority: 'routine', status: 'requested', requestedBy: 'u1', requestedAt: new Date('2026-12-10'), createdAt: NOW, updatedAt: NOW } as Investigation;
    expect(awaitingReport([req, { ...req, id: 'lab', category: 'haematology' }, { ...req, id: 'done', status: 'completed' }]).map(i => i.id)).toEqual(['inv-r']);
    const done = investigationFor({ patient, testName: 'Doppler Ultrasound', results, at, mode: 'typed', investigationId: 'inv-r', report: { category: 'imaging', impression: 'Normal scan' } }, user, req, NOW);
    expect(done).toMatchObject({ id: 'inv-r', status: 'completed', interpretation: 'Normal scan' });
  });

  it('the timeline shows the conclusion, not a count of values', () => {
    const inv = investigationFor({ patient, testName: 'Abdominopelvic Ultrasound', results, at, mode: 'typed', report: { category: 'imaging', impression: 'Normal scan' } }, user, undefined, NOW);
    const items = buildPatientTimeline({ patientId: 'p1', investigations: [inv] } as never);
    const it = items.find(x => x.id === inv.id)!;
    expect(it.title).toBe('Report: Abdominopelvic Ultrasound');
    expect(it.detail).toContain('Normal scan');
    expect(it.detail).not.toMatch(/within range/);
  });
});
