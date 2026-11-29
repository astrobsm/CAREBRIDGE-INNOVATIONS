import { describe, it, expect } from 'vitest';
import type { Admission, ClinicalEncounter, Investigation, Surgery, VitalSigns } from '../../../types';
import type { ClinicalPlanItem, ClinicalProblem, ProblemProgressEntry } from '../../clinical/clerking/records';
import type { MonitoredWound, WoundAssessment } from '../../wounds/monitorTypes';
import { buildWardShareSnapshot, SNAPSHOT_LIMITS } from '../snapshotBuilder';
import { approverName, buildApproval, provenanceLine, rejectionProblem, RESPONSE_FOR_TREND, type WardSubmissionRow } from '../approval';
import { buildWardRoundPayload } from '../../patients/wardRound/wardRoundPlan';
import { payloadProblem } from '../validate';
import type { WardReviewPayload } from '../types';

const any = <T,>(x: unknown) => x as T;
const NOW = new Date('2026-11-29T09:00:00Z');
const day = (d: number, h = 9) => new Date(Date.UTC(2026, 10, d, h - 1)).toISOString();

const patient = { id: 'P1', firstName: 'Ngozi', lastName: 'Eze', gender: 'female' as const, dateOfBirth: new Date('1980-05-01'), hospitalNumber: 'H-001', allergies: ['Penicillin'] };
const admission = any<Admission>({ id: 'A1', patientId: 'P1', hospitalId: 'H1', wardName: 'Ward 3', bedNumber: '12', admissionDiagnosis: 'Burns 20% TBSA', admissionDate: new Date(day(25)), status: 'active' });

function input(overrides: Record<string, unknown> = {}) {
  const problems = Array.from({ length: 25 }, (_, i) => any<ClinicalProblem>({ id: `p${i}`, label: `Problem ${i}`, status: i === 0 ? 'resolved' : 'active', dangerous: i === 7, updatedAt: day(20 + (i % 5)) }));
  return {
    patient, admission, hospitalName: 'St Mary', surgeries: any<Surgery[]>([{ id: 's1', status: 'completed', actualStartTime: new Date(day(27)), procedureName: 'Debridement and STSG' }]),
    encounters: any<ClinicalEncounter[]>([{ id: 'e1', createdAt: day(25), chiefComplaint: 'Burns to legs', physicalExamination: { general: 'Pale', local: 'Mixed depth burns' }, diagnosis: [{ description: 'Mixed-depth burns' }], clerking: { kind: 'initial', status: 'signed', createdByName: 'Dr Owner' } }]),
    problems,
    progress: any<ProblemProgressEntry[]>([
      { id: 'g1', patientId: 'P1', problemId: 'p1', at: day(28), kind: 'review', response: 'improved', note: 'Less pain' },
      { id: 'g2', patientId: 'P1', at: day(28), kind: 'note', roundId: 'R1', note: "Today's plan: Dress daily\nTasks: FBC", authorName: 'Dr Owner' },
    ]),
    monitoredWounds: any<MonitoredWound[]>([{ id: 'w1', patientId: 'P1', label: 'Left leg burn', status: 'active', updatedAt: day(28) }, { id: 'w2', patientId: 'P1', label: 'Healed', status: 'healed' }]),
    woundAssessments: any<WoundAssessment[]>([
      { id: 'wa1', woundId: 'w1', patientId: 'P1', assessedAt: day(26), lengthCm: 10, widthCm: 8, areaCm2: 80 },
      { id: 'wa2', woundId: 'w1', patientId: 'P1', assessedAt: day(28), lengthCm: 9, widthCm: 7, areaCm2: 63, exudateAmount: 'moderate', sloughPct: 20, photos: [{ id: 'ph', imageData: 'data:image/jpeg;base64,QUJD', takenAt: day(28) }] },
    ]),
    photos: [
      ...Array.from({ length: 6 }, (_, i) => ({ kind: 'wound', thumbDataUrl: 'data:image/jpeg;base64,QUJD', takenAt: day(20 + i), caption: `wound ${i}` })),
      { kind: 'clinical', thumbDataUrl: 'data:image/jpeg;base64,QUJD', takenAt: day(29) },
    ],
    vitals: any<VitalSigns[]>(Array.from({ length: 14 }, (_, i) => ({ id: `v${i}`, recordedAt: new Date(Date.UTC(2026, 10, 15 + i)), temperature: 37 + i / 10, pulse: 80 + i, bloodPressureSystolic: 120, bloodPressureDiastolic: 80, respiratoryRate: 18, oxygenSaturation: 97 }))),
    investigations: any<Investigation[]>([
      { id: 'i1', typeName: 'FBC', status: 'completed', completedAt: new Date(day(28)), results: [{ parameter: 'Hb', value: 12, unit: 'g/dL', flag: 'normal' }, { parameter: 'WBC', value: 18, flag: 'H' }] },
      { id: 'i2', typeName: 'E/U/Cr', status: 'completed', completedAt: new Date(day(28)), results: [{ parameter: 'Na', value: 138 }] },
      { id: 'i3', typeName: 'Old LFT', status: 'completed', completedAt: new Date(day(10)), results: [{ parameter: 'ALT', value: 30 }] },
      { id: 'i4', typeName: 'Wound swab', status: 'processing', requestedAt: new Date(day(27)) },
      { id: 'i5', typeName: 'Cancelled', status: 'cancelled', requestedAt: new Date(day(27)) },
    ]),
    planItems: any<ClinicalPlanItem[]>([{ id: 'pl1', kind: 'treatment', text: 'IV ceftriaxone', status: 'in_progress', createdAt: day(25) }, { id: 'pl2', kind: 'investigation', text: 'Done one', status: 'done', createdAt: day(25) }]),
    ...overrides,
  };
}

describe('buildWardShareSnapshot', () => {
  const { snapshot, photoSources } = buildWardShareSnapshot(input(), NOW);

  it('the patient line: hospital, ward, bed, day of admission, post-op day', () => {
    expect(snapshot.patient).toMatchObject({ name: 'Ngozi Eze', age: '46 y', sex: 'Female', hospital: 'St Mary', ward: 'Ward 3', bed: '12', dayOfAdmission: 5, postOpDay: 2, procedure: 'Debridement and STSG', diagnosis: 'Burns 20% TBSA' });
    expect(snapshot.allergies).toEqual(['Penicillin']);
  });

  it('the initial clerking key findings', () => {
    expect(snapshot.clerking?.by).toBe('Dr Owner');
    expect(snapshot.clerking?.findings).toEqual(expect.arrayContaining(['Presenting complaint: Burns to legs', 'Examination: general: Pale; local: Mixed depth burns', 'Diagnoses: Mixed-depth burns']));
  });

  it('only open problems, can\'t-miss first, capped, with the last note', () => {
    expect(snapshot.problems).toHaveLength(SNAPSHOT_LIMITS.problems);
    expect(snapshot.problems[0]).toMatchObject({ id: 'p7', dangerous: true });
    expect(snapshot.problems.find(p => p.id === 'p0')).toBeUndefined();
    expect(snapshot.problems.find(p => p.id === 'p1')?.lastNote).toBe('improved — Less pain');
    expect(snapshot.notes.join(' ')).toMatch(/4 more active problem/);
  });

  it('active wounds with their latest measurements; at most 4 photos, wound photos only, newest first', () => {
    expect(snapshot.wounds).toEqual([expect.objectContaining({ id: 'w1', label: 'Left leg burn', lengthCm: 9, widthCm: 7, areaCm2: 63, exudate: 'moderate', tissue: 'slough 20%' })]);
    expect(photoSources).toHaveLength(SNAPSHOT_LIMITS.photos);
    expect(photoSources[0].takenAt).toBe(day(28));
    expect(photoSources.every(p => p.dataUrl.startsWith('data:image/'))).toBe(true);
    expect(snapshot.photos).toEqual([]); // filled after compression
  });

  it('the last 10 vitals, newest first', () => {
    expect(snapshot.vitals).toHaveLength(SNAPSHOT_LIMITS.vitals);
    expect(snapshot.vitals[0].pulse).toBe(93);
  });

  it('recent results (flagged first), pending investigations, open plan items, last round', () => {
    expect(snapshot.results.map(r => r.name)).toEqual(['FBC', 'E/U/Cr']);
    expect(snapshot.results[0]).toMatchObject({ flagged: true });
    expect(snapshot.results[0].lines[0]).toBe('WBC: 18 [H]');
    expect(snapshot.pending).toEqual([expect.objectContaining({ name: 'Wound swab', status: 'Processing' })]);
    expect(snapshot.plan).toEqual([{ text: 'IV ceftriaxone', kind: 'treatment', status: 'In progress' }]);
    expect(snapshot.lastRound?.lines).toEqual(["Today's plan: Dress daily", 'Tasks: FBC']);
  });

  it('never carries the rest of the record (no phone, address, next of kin)', () => {
    const json = JSON.stringify(snapshot);
    expect(json).not.toMatch(/phone|address|nextOfKin|email/i);
    expect(new TextEncoder().encode(json).length).toBeLessThan(60_000);
  });
});

const sub = (payload: WardReviewPayload): WardSubmissionRow => ({
  id: 'S1', share_id: 'L1', patient_id: 'P1', hospital_id: 'H1', admission_id: 'A1', round_day: '2026-11-29',
  reviewer_name: 'Nurse Ada Obi', reviewer_role: 'nurse', reviewer_phone: '0803 123 4567', reviewer_device: 'Android', ip: '1.2.3.4', user_agent: 'UA',
  submitted_at: '2026-11-29T10:00:00.000Z', payload, photo_count: 0, status: 'pending',
  decided_at: null, decided_by: null, decided_by_name: null, decision_note: null, applied_round_id: null,
});

const payload: WardReviewPayload = {
  v: 1, reviewer: { name: 'Nurse Ada Obi', role: 'nurse', phone: '0803 123 4567' }, seenAt: '2026-11-29T09:30:00.000Z',
  vitals: { temperature: 38.2, pulse: 104, systolic: 110, diastolic: 70, spo2: 96, urineOutputMl: 900, urinePeriodHours: 12, note: 'Febrile' },
  problems: [{ problemId: 'p1', status: 'worse', note: 'More pain' }, { problemId: 'p2', status: 'resolved' }, { problemId: 'gone', status: 'same' }],
  wounds: [{ woundId: 'w1', lengthCm: 9, widthCm: 6, woundBed: ['granulation', 'slough'], exudateAmount: 'heavy', infectionSigns: ['Malodour'], note: 'Offensive' }, { woundId: null, label: 'Donor site', note: 'Dry' }],
  results: [{ name: 'WBC', value: 19, unit: 'x10^9/L', flag: 'high' }],
  planSuggestions: ['Wound swab', 'Start metronidazole', 'Review by surgeon today'],
  generalNote: 'Please review today.',
};

describe('buildApproval', () => {
  const idFor = (k: string, i = 0) => `${k}-${i}`;
  const ctx = { approver: { id: 'U1', name: 'Dr Kene Owner' }, hospitalId: 'H1', admissionId: 'A1', problems: [{ id: 'p1', label: 'Burn wound' }, { id: 'p2', label: 'Anaemia' }], wounds: [{ id: 'w1', label: 'Left leg burn' }], idFor, photoIds: ['ph-0'], now: NOW };
  const plan = buildApproval(sub(payload), payload, new Set([1]), ctx);

  it('the provenance line names the reviewer, role, phone and approver', () => {
    expect(plan.provenance).toBe('Reviewed by Nurse Ada Obi (Nurse, 0803 123 4567) via shared link; approved by Dr Kene Owner');
    expect(provenanceLine(sub(payload), approverName({ firstName: 'Kene', lastName: 'Owner' }))).toBe(plan.provenance);
    expect(approverName({ firstName: 'Dr Kene', lastName: 'Owner' })).toBe('Dr Kene Owner');
  });

  it('problem trends become ward-round reviews, through the same builder as the owner\'s own save', () => {
    expect(plan.wardRound.problems).toEqual([
      { problemId: 'p1', response: 'worse', note: 'More pain (via shared link: Nurse Ada Obi, nurse)' },
      { problemId: 'p2', response: 'resolved', note: '(via shared link: Nurse Ada Obi, nurse)' },
    ]);
    expect(RESPONSE_FOR_TREND).toEqual({ improving: 'improved', same: 'unchanged', worse: 'worse', resolved: 'resolved' });
    const built = buildWardRoundPayload({ ...plan.wardRound, roundId: plan.roundId }, [{ id: 'p1', label: 'Burn wound', hospitalId: 'H1' }, { id: 'p2', label: 'Anaemia', hospitalId: 'H1' }]);
    expect(built.errors).toEqual([]);
    expect(built.entries.map(e => [e.problemId, e.status])).toEqual([['p1', 'worsening'], ['p2', 'resolved'], [undefined, undefined]]);
    const note = built.entries[2];
    expect(note).toMatchObject({ kind: 'note', roundId: 'round-0', tasks: ['Start metronidazole'], photoIds: ['ph-0'] });
    expect(note.note).toContain(plan.provenance);
  });

  it('only accepted plan suggestions become tasks; the rest are recorded, not actioned', () => {
    expect(plan.wardRound.tasks).toEqual(['Start metronidazole']);
    expect(plan.notAccepted).toEqual(['Wound swab', 'Review by surgeon today']);
    expect(plan.wardRound.plan).toContain('Suggested, not accepted: Wound swab; Review by surgeon today');
    expect(plan.wardRound.plan).toContain('Problem no longer on this record: same');
    expect(plan.wardRound.plan).toContain("Reviewer's note: Please review today.");
    expect(buildApproval(sub(payload), payload, new Set(), ctx).wardRound.tasks).toEqual([]);
  });

  it('vitals: one record at the time seen, urine output and provenance in the note', () => {
    expect(plan.vitals).toMatchObject({ id: 'vitals-0', patientId: 'P1', temperature: 38.2, pulse: 104, bloodPressureSystolic: 110, bloodPressureDiastolic: 70, oxygenSaturation: 96, respiratoryRate: 0, recordedBy: 'U1' });
    expect(plan.vitals?.recordedAt.toISOString()).toBe('2026-11-29T09:30:00.000Z');
    expect(plan.vitals?.notes).toBe(`Urine output 900 mL over 12 h · Febrile · ${plan.provenance}`);
  });

  it('wounds: an assessment for a monitored wound, a note line for any other', () => {
    expect(plan.woundAssessments).toHaveLength(1);
    expect(plan.woundAssessments[0]).toMatchObject({ id: 'wound-0', woundId: 'w1', lengthCm: 9, widthCm: 6, areaCm2: 54, tissueTypes: ['granulation', 'slough'], exudateAmount: 'heavy', infectionSigns: ['Malodour'], scaleReliable: false, assessedBy: 'U1' });
    expect(plan.woundAssessments[0].clinicalDescription).toBe(`Offensive — ${plan.provenance}`);
    expect(plan.wardRound.plan).toContain('Wound: Donor site; no signs of infection recorded; Dry');
  });

  it('results: one completed investigation each, flagged, with provenance', () => {
    expect(plan.investigations).toHaveLength(1);
    expect(plan.investigations[0]).toMatchObject({ id: 'result-0', status: 'completed', typeName: 'WBC', hospitalId: 'H1', admissionId: 'A1', completedByName: 'Nurse Ada Obi', entryMode: 'typed' });
    expect(plan.investigations[0].results?.[0]).toMatchObject({ parameter: 'WBC', value: 19, unit: 'x10^9/L', flag: 'H', isAbnormal: true });
    expect(plan.investigations[0].notes).toContain(plan.provenance);
  });

  it('the owner\'s edits are what is applied, and the stored copy has no photos', () => {
    const edited = { ...payload, vitals: { temperature: 37.9 }, photos: [{ mime: 'image/jpeg' as const, data: 'QUJD' }], photoConsent: true };
    const p = buildApproval(sub(payload), edited, new Set([0, 2]), ctx);
    expect(p.vitals?.temperature).toBe(37.9);
    expect(p.wardRound.tasks).toEqual(['Wound swab', 'Review by surgeon today']);
    expect(p.approvedPayload).not.toHaveProperty('photos');
    expect(p.approvedPayload).toMatchObject({ acceptedPlan: [0, 2], approvedBy: 'Dr Kene Owner' });
    expect(payloadProblem(payload)).toBeNull();
  });

  it('nothing but a note: no vitals record, no tasks', () => {
    const p = buildApproval(sub(payload), { v: 1, reviewer: payload.reviewer, generalNote: 'Seen, stable' }, new Set(), ctx);
    expect(p.vitals).toBeNull();
    expect(p.woundAssessments).toEqual([]);
    expect(p.investigations).toEqual([]);
    expect(p.wardRound.problems).toEqual([]);
    expect(buildWardRoundPayload({ ...p.wardRound, roundId: 'r' }, []).entries).toHaveLength(1);
  });

  it('a rejection needs a reason', () => {
    expect(rejectionProblem('')).toMatch(/reason/);
    expect(rejectionProblem('  no ')).toMatch(/reason/);
    expect(rejectionProblem('Wrong patient')).toBeNull();
  });
});
