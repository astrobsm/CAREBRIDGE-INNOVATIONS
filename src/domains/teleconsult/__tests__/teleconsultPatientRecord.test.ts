/**
 * Video consultations in the patient record and the team briefing.
 * Fictional people and records only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchPatientVisits, toPatientVisits, MAX_VISITS, type PatientVideoVisit, type VisitEvent } from '../record/patientVisits';
import { TeleconsultError } from '../teleconsultService';
import type { TeleconsultBooking } from '../types';
import { videoVisitSlides, VIDEO_VISIT_ROWS } from '../../briefing/videoSlides';
import { buildBriefing, type BriefingData } from '../../briefing/buildBriefing';
import type { Patient } from '../../../types';

const NOW = new Date('2026-12-24T10:00:00Z');
const ROOT = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const booking = (id: string, startsAt: string, over: Partial<TeleconsultBooking> = {}): TeleconsultBooking => ({
  id, reference: `TC-${id.toUpperCase().padEnd(6, 'X').slice(0, 6)}`, hospital_id: 'h1', clinician_id: 'u-doc', clinician_name: 'Dr Fictional Doc',
  patient_id: 'p1', appointment_id: null, visit_kind: 'follow_up', patient_name: 'Ada Testcase', date_of_birth: '1960-03-01', sex: 'female',
  phone: '08000000000', email: null, hospital_number: null, guardian_name: null, guardian_relationship: null, guardian_phone: null,
  reason: 'Wound review', starts_at: startsAt, ends_at: new Date(new Date(startsAt).getTime() + 20 * 60e3).toISOString(), fee_quoted: 10000,
  hold_expires_at: new Date(new Date(startsAt).getTime() - 3600e3).toISOString(), booking_status: 'completed', payment_status: 'confirmed',
  call_status: 'ended', cancel_reason: null, revoked_at: null, locked_until: null, amount_received: 10000, payment_confirmed_at: null,
  payment_confirmed_by_name: null, waive_reason: null, invoice_id: null, refund_note: null, refunded_at: null, refunded_by_name: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', is_rehearsal: false, ...over,
});

describe('toPatientVisits', () => {
  const bookings = [
    booking('past1', '2026-12-10T09:00:00Z', { signed_at: '2026-12-10T09:30:00Z', signed_by_name: 'Dr Fictional Doc', encounter_id: 'enc-00001' }),
    booking('past2', '2026-12-20T09:00:00Z', { booking_status: 'no_show_patient', outcome_note: 'Did not join; called twice.' }),
    booking('next2', '2027-01-07T09:00:00Z', { booking_status: 'confirmed', call_status: 'not_started' }),
    booking('next1', '2026-12-28T09:00:00Z', { booking_status: 'held', payment_status: 'proof_submitted', call_status: 'not_started' }),
    booking('practice', '2026-12-26T09:00:00Z', { booking_status: 'confirmed', is_rehearsal: true }),
    booking('moved', '2026-12-27T09:00:00Z', { booking_status: 'rescheduled' }),
    booking('lapsed', '2026-12-29T09:00:00Z', { booking_status: 'held', payment_status: 'unpaid', hold_expires_at: '2026-12-23T09:00:00Z' }),
  ];
  const events: VisitEvent[] = [
    { booking_id: 'past1', event: 'followup_invited', detail: { around: '2027-01-07', weeks: 4 } },
    { booking_id: 'past1', event: 'followup_invited', detail: { around: 'not a date' } },
    { booking_id: 'past2', event: 'in_person_needed', detail: null },
  ];
  const v = toPatientVisits(bookings, events, NOW);

  it('never shows practice bookings, moved bookings or holds that ran out', () => {
    expect(v.map(x => x.id)).not.toContain('practice');
    expect(v.map(x => x.id)).not.toContain('moved');
    expect(v.map(x => x.id)).not.toContain('lapsed');
  });
  it('lists upcoming visits first (soonest first), then past ones (newest first)', () => {
    expect(v.map(x => x.id)).toEqual(['next1', 'next2', 'past2', 'past1']);
    expect(v.filter(x => x.upcoming).map(x => x.id)).toEqual(['next1', 'next2']);
  });
  it('carries the signed note, the outcome, the in-person request and the follow-up date', () => {
    const p1 = v.find(x => x.id === 'past1')!;
    expect(p1).toMatchObject({ signedByName: 'Dr Fictional Doc', encounterId: 'enc-00001', followUpAround: '2027-01-07', inPersonNeeded: false });
    const p2 = v.find(x => x.id === 'past2')!;
    expect(p2).toMatchObject({ statusLabel: 'Patient did not join', outcomeNote: 'Did not join; called twice.', inPersonNeeded: true, followUpAround: null });
    expect(v.find(x => x.id === 'next1')!.paymentLabel).toBe('Receipt sent, being checked');
  });
  it('links to the booking on the Teleconsultations page', () => {
    expect(v[0].link).toBe('/teleconsultations?tab=bookings&booking=next1');
  });
});

describe('fetchPatientVisits', () => {
  const fake = (bookings: unknown[], events: unknown[] = []) => {
    const calls: [string, string, unknown[]][] = [];
    // Like the Supabase query builder: every step returns the query, and the query can be awaited.
    const from = (table: string) => {
      const done = Promise.resolve({ data: table === 'teleconsult_bookings' ? bookings : events, error: null });
      const q: Record<string, unknown> = { then: (ok: (x: unknown) => unknown, no: (e: unknown) => unknown) => done.then(ok, no) };
      for (const m of ['select', 'eq', 'in', 'order', 'limit']) q[m] = (...a: unknown[]) => { calls.push([table, m, a]); return q; };
      return q;
    };
    return { calls, deps: { supabase: { from } as never, online: () => true } };
  };

  it('reads only this patient, leaves practice bookings out on the server, and asks only for the two events', async () => {
    const f = fake([booking('b1', '2026-12-10T09:00:00Z')], [{ booking_id: 'b1', event: 'in_person_needed', detail: null }]);
    const v = await fetchPatientVisits('p1', f.deps, NOW);
    expect(f.calls).toContainEqual(['teleconsult_bookings', 'eq', ['patient_id', 'p1']]);
    expect(f.calls).toContainEqual(['teleconsult_bookings', 'eq', ['is_rehearsal', false]]);
    expect(f.calls).toContainEqual(['teleconsult_bookings', 'limit', [MAX_VISITS]]);
    expect(f.calls).toContainEqual(['teleconsult_events', 'in', ['booking_id', ['b1']]]);
    expect(f.calls).toContainEqual(['teleconsult_events', 'in', ['event', ['followup_invited', 'in_person_needed']]]);
    expect(f.calls.find(c => c[0] === 'teleconsult_events' && c[1] === 'select')![2][0]).toBe('booking_id, event, detail');
    expect(v[0].inPersonNeeded).toBe(true);
  });
  it('makes no second query when there are no bookings, and none at all without a patient', async () => {
    const f = fake([]);
    expect(await fetchPatientVisits('p1', f.deps, NOW)).toEqual([]);
    expect(f.calls.some(c => c[0] === 'teleconsult_events')).toBe(false);
    const g = fake([]);
    expect(await fetchPatientVisits('', g.deps, NOW)).toEqual([]);
    expect(g.calls).toHaveLength(0);
  });
  it('says it needs internet when offline, rather than failing', async () => {
    const e = await fetchPatientVisits('p1', { supabase: {} as never, online: () => false }).catch(x => x);
    expect(e).toBeInstanceOf(TeleconsultError);
    expect(e.kind).toBe('offline');
    expect(e.message).toMatch(/^Needs internet/);
  });
  it('never reads a transcript', () => {
    expect(read('src/domains/teleconsult/record/patientVisits.ts')).not.toMatch(/transcript_parts|getTranscript/);
  });
});

const visit = (over: Partial<PatientVideoVisit>): PatientVideoVisit => ({
  id: 'b', reference: 'TC-AAAAAA', startsAt: '2026-12-10T09:00:00Z', clinicianName: 'Dr Fictional Doc', kindLabel: 'Follow-up',
  status: 'completed', statusLabel: 'Completed', payment: 'confirmed', paymentLabel: 'Paid', upcoming: false, signedAt: null, signedByName: null,
  encounterId: null, outcomeNote: null, followUpAround: null, inPersonNeeded: false, link: '/x', ...over,
});

describe('videoVisitSlides (team briefing)', () => {
  it('adds nothing when there are no video consultations', () => {
    expect(videoVisitSlides([], { hiv: true })).toEqual([]);
  });
  it('names the next visit, warns about an in-person review, and lists the recent ones', () => {
    const [s] = videoVisitSlides([
      visit({ id: 'n', upcoming: true, startsAt: '2026-12-28T09:00:00Z', status: 'confirmed', statusLabel: 'Confirmed' }),
      visit({ id: 'p', signedAt: '2026-12-10T09:30:00Z', followUpAround: '2027-01-07', inPersonNeeded: true }),
    ], { hiv: true });
    expect(s).toMatchObject({ id: 'video-visits', section: 'reviews', title: 'Video consultations', subtitle: '2 on record, 1 upcoming' });
    const text = JSON.stringify(s.blocks);
    expect(text).toMatch(/Next video consultation: .*with Dr Fictional Doc/);
    expect(text).toMatch(/asked for the patient to be seen in person/);
    expect(text).toMatch(/Note signed; in-person review asked for; follow-up invited, around/);
  });
  it('shows no money, phone number or reference: the deck goes to the team links', () => {
    const [s] = videoVisitSlides([visit({ payment: 'refund_due', paymentLabel: 'Refund due' })], { hiv: true });
    const text = JSON.stringify(s.blocks);
    expect(text).not.toMatch(/Refund|Paid|08000000000|TC-AAAAAA/);
  });
  it('leaves out an outcome note that mentions HIV when HIV is not shared', () => {
    const v = [visit({ outcomeNote: 'Discussed HIV clinic results' })];
    expect(JSON.stringify(videoVisitSlides(v, { hiv: true })[0].blocks)).toMatch(/HIV clinic/);
    expect(JSON.stringify(videoVisitSlides(v, { hiv: false })[0].blocks)).not.toMatch(/HIV/);
  });
  it('shows at most the recent few past visits', () => {
    const many = Array.from({ length: 10 }, (_, i) => visit({ id: `p${i}` }));
    const table = videoVisitSlides(many, { hiv: true })[0].blocks.find(b => b.kind === 'table');
    expect(table && table.kind === 'table' ? table.rows.length : 0).toBe(VIDEO_VISIT_ROWS);
  });
  it('sits with the doctors’ reviews in the built deck, and only when visits are given', () => {
    const patient = { id: 'p1', hospitalNumber: 'TEST-0001', firstName: 'Ada', lastName: 'Testcase', dateOfBirth: new Date('1960-03-01'), gender: 'female', allergies: [] } as unknown as Patient;
    const data: BriefingData = { setting: 'ward', patient, admission: null, prescriptions: [], vitals: [], labRequests: [], surgeries: [], wounds: [], nutritionPlans: [], treatmentPlans: [] };
    expect(buildBriefing(data, NOW).slides.some(s => s.id === 'video-visits')).toBe(false);
    const slides = buildBriefing({ ...data, videoVisits: [visit({})] }, NOW).slides;
    expect(slides.find(s => s.id === 'video-visits')?.section).toBe('reviews');
  });
  it('the slide builder loads no cloud code (only types and the Lagos clock)', () => {
    const src = read('src/domains/briefing/videoSlides.ts');
    expect(src).toMatch(/import type \{ PatientVideoVisit \}/);
    expect(src).not.toMatch(/teleconsultService|supabase/);
  });
});

describe('the record and briefing pages', () => {
  it('the Visits tab shows the section', () => {
    expect(read('src/domains/patients/pages/PatientDetailsPage.tsx')).toContain('<PatientVideoVisits patientId={patient.id} />');
  });
  it('the briefing and its team-link copy both get the visits, and the family copy does not', () => {
    expect(read('src/domains/briefing/useBriefing.ts')).toContain('buildBriefing({ ...data, videoVisits }');
    expect(read('src/domains/briefing/useBriefingPublisher.ts')).toContain('publishBriefings({ ...data, videoVisits })');
    expect(read('src/domains/briefing/family/FamilyShareDialog.tsx')).not.toMatch(/videoVisits|VideoVisits/);
  });
  it('only staff who may see teleconsultations load them, and only on the cloud', () => {
    const hook = read('src/domains/teleconsult/record/usePatientVideoVisits.ts');
    expect(hook).toContain("canTeleconsult(user?.role, 'view')");
    expect(hook).toContain("connection.kind === 'local'");
  });
});
