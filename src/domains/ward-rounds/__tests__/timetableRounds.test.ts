import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { WARD_ROUND_SESSIONS } from '../../../data/clinicLocations';
import type { WardRoundPatient } from '../../../types';
import {
  admittedPatientsAt,
  buildTimetableRound,
  findExistingRound,
  findSessionHospital,
  mergeRoundPatients,
  timetableRoundId,
} from '../timetableRounds';

const mon = WARD_ROUND_SESSIONS.find(s => s.hospitalCode === 'NFH' && s.dayOfWeek === 1)!;

describe('timetabled ward round ids', () => {
  it('is the same id for the same hospital and day, a UUID, and differs otherwise', () => {
    const a = timetableRoundId('NFH', '2026-11-30');
    expect(a).toBe(timetableRoundId('nfh ', '2026-11-30'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(timetableRoundId('NFH', '2026-12-02'));
    expect(a).not.toBe(timetableRoundId('SMH', '2026-11-30'));
  });
});

describe('finding the hospital', () => {
  it('matches Niger Foundation by name, preferring an active record', () => {
    const hospitals = [
      { id: 'h0', name: 'Niger Foundation Hospital', isActive: false },
      { id: 'h1', name: 'UNTH Ituku-Ozalla', isActive: true },
      { id: 'h2', name: 'NIGER FOUNDATION HOSPITAL, Enugu', isActive: true },
    ];
    expect(findSessionHospital(hospitals, mon)?.id).toBe('h2');
    expect(findSessionHospital(hospitals.slice(0, 1), mon)?.id).toBe('h0');
    expect(findSessionHospital([hospitals[1]], mon)).toBeUndefined();
  });
});

describe('prefilled patients', () => {
  const patients = [
    { id: 'p1', firstName: 'Ada', lastName: 'Obi', hospitalNumber: 'NFH-1' },
    { id: 'p2', firstName: 'Chidi', lastName: 'Eze', hospitalNumber: 'NFH-2' },
  ];

  it('takes the active admissions at that hospital only, once each, by ward then bed', () => {
    const list = admittedPatientsAt('nfh', [
      { id: 'a1', patientId: 'p1', hospitalId: 'nfh', status: 'active', wardName: 'Male', bedNumber: '10' },
      { id: 'a2', patientId: 'p2', hospitalId: 'nfh', status: 'active', wardName: 'Female', bedNumber: '2', admissionDiagnosis: 'Burns' },
      { id: 'a3', patientId: 'p1', hospitalId: 'nfh', status: 'active', wardName: 'Male', bedNumber: '11' },
      { id: 'a4', patientId: 'p3', hospitalId: 'other', status: 'active' },
      { id: 'a5', patientId: 'p2', hospitalId: 'nfh', status: 'discharged' },
    ], patients);
    expect(list.map(p => [p.patientId, p.admissionId, p.bedNumber, p.status])).toEqual([
      ['p2', 'a2', 'Female · 2', 'pending'],
      ['p1', 'a1', 'Male · 10', 'pending'],
    ]);
    expect(list[0]).toMatchObject({ patientName: 'Chidi Eze', hospitalNumber: 'NFH-2', diagnosis: 'Burns' });
  });

  it('adds newly admitted patients without touching recorded ones', () => {
    const existing = [{ patientId: 'p1', status: 'reviewed', notes: 'seen' }] as WardRoundPatient[];
    const admitted = [{ patientId: 'p1', status: 'pending' }, { patientId: 'p2', status: 'pending' }] as WardRoundPatient[];
    expect(mergeRoundPatients(existing, admitted).map(p => [p.patientId, p.status])).toEqual([['p1', 'reviewed'], ['p2', 'pending']]);
    expect(mergeRoundPatients(existing, [admitted[0]])).toBe(existing);
  });
});

describe('the round record', () => {
  const now = new Date(2026, 10, 29, 7, 0);

  it('is scheduled for the session time with the deterministic id', () => {
    const r = buildTimetableRound({ session: mon, date: '2026-11-30', hospitalId: 'nfh', patients: [], lead: { id: 'u1', name: 'Dr A' }, now });
    expect(r).toMatchObject({
      id: timetableRoundId('NFH', '2026-11-30'),
      hospitalId: 'nfh',
      roundTime: '08:00',
      roundType: 'morning',
      status: 'scheduled',
      leadDoctorId: 'u1',
    });
    expect([r.roundDate.getFullYear(), r.roundDate.getMonth(), r.roundDate.getDate()]).toEqual([2026, 10, 30]);
  });

  it('reuses an existing record for the same hospital and day', () => {
    const id = timetableRoundId('NFH', '2026-11-30');
    const rounds = [
      { id: 'manual', hospitalId: 'nfh', roundDate: new Date(2026, 10, 30, 14), status: 'scheduled' as const },
      { id: 'other-day', hospitalId: 'nfh', roundDate: new Date(2026, 11, 2), status: 'scheduled' as const },
    ];
    expect(findExistingRound(rounds, { id, hospitalId: 'nfh', date: '2026-11-30' })?.id).toBe('manual');
    expect(findExistingRound([...rounds, { id, hospitalId: 'nfh', roundDate: new Date(2026, 10, 30), status: 'scheduled' as const }], { id, hospitalId: 'nfh', date: '2026-11-30' })?.id).toBe(id);
    expect(findExistingRound(rounds, { id, hospitalId: 'nfh', date: '2026-12-04' })).toBeUndefined();
    expect(findExistingRound([{ ...rounds[0], status: 'cancelled' as const }], { id, hospitalId: 'nfh', date: '2026-11-30' })).toBeUndefined();
  });

  it('is created only from a tap, never on a timer', () => {
    const page = readFileSync(join(process.cwd(), 'src/domains/ward-rounds/pages/WardRoundsPage.tsx'), 'utf8');
    expect(page).toMatch(/openTimetableRound\(/);
    expect(page).not.toMatch(/setInterval|setTimeout/);
    // Only the tap handler calls it, not an effect.
    expect(page).not.toMatch(/useEffect\([^)]*openTimetableRound/s);
  });
});
