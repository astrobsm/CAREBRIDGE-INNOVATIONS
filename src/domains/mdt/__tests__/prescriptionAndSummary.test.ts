/**
 * MDT entries: approval → harmonised prescription and chart change set, the
 * prescription PDF (a sample is written when MDT_SAMPLE_PDF is set), and the
 * entry in the summary, the review-share snapshot, the timeline and Today.
 */
import { describe, it, expect } from 'vitest';
import { mkdirSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { reconcile, finalLines } from '../reconcile';
import { buildChangeSet, buildPrescriptionDocument, chartSchedule, prescriptionRoute } from '../prescription';
import { previewFrom } from '../approval';
import { mdtScribeText, mdtSnapshotItems, mdtTimelineItems, mdtTodayTasks, mdtNeedsAction } from '../summary';
import { gatherCurrentMedications } from '../currentMeds';
import { buildEntry, emptyForm } from '../entry';
import { renderReviewDocument } from '../../clinical/procedureReview/pdf';
import { gatherTasks } from '../../dashboard/todayAgenda';
import { buildPatientTimeline, TAB_OF_KIND } from '../../patients/patientTimeline';
import { buildReviewSnapshot } from '../../review-share/summaryBuilder';
import { buildScribeSummary } from '../../clinical/scribe/scribeSummary';
import type { Patient, Prescription } from '../../../types';
import type { DailyMedicationChart } from '../../medication-chart/types';
import type { LineApproval, MdtEntry } from '../records';

const NOW = new Date(2026, 10, 30, 10, 0);
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
let ids = 0;
const newId = () => `id${++ids}`;

const rx: Prescription = {
  id: 'rx-old', patientId: 'p1', hospitalId: 'h1', status: 'dispensed', prescribedBy: 'u0', prescribedAt: daysAgo(2),
  medications: [
    { id: 'a', name: 'Diclofenac', dosage: '50mg', frequency: 'tds', route: 'oral', duration: '', quantity: 0, isDispensed: true },
    { id: 'b', name: 'Paracetamol', dosage: '1g', frequency: 'tds', route: 'oral', duration: '', quantity: 0, isDispensed: true },
    { id: 'c', name: 'Omeprazole', dosage: '20mg', frequency: 'od', route: 'oral', duration: '', quantity: 0, isDispensed: true },
  ],
};
const chart = {
  id: 'chart1', patientId: 'p1', hospitalId: 'h1', admissionId: 'a1', chartDate: NOW, shiftType: 'morning', assignedNurseId: 'n', assignedNurseName: 'N',
  scheduledMedications: rx.medications.map(m => ({ id: `s-${m.id}`, prescriptionId: rx.id, medicationName: m.name, dosage: m.dosage, route: 'oral', frequency: 'thrice_daily', scheduledTimes: ['08:00', '14:00', '20:00'], startDate: daysAgo(2), prescribedBy: 'u0', prescribedByName: '' })),
  administrations: [], totalScheduled: 9, totalAdministered: 0, complianceRate: 0, isCompleted: false, createdAt: NOW, updatedAt: NOW,
} as unknown as DailyMedicationChart;

const basis = { allergies: ['Penicillin'], weightKg: 72, ageYears: 58, egfr: 48 };
const form = {
  ...emptyForm(NOW), specialty: 'Cardiology', mdtDoctorName: 'Dr Chidi Okafor', mdtDoctorDesignation: 'Consultant Cardiologist', reviewedAt: daysAgo(0.1).toISOString(),
  setting: 'ward' as const, reason: 'Pre-op cardiac risk before flap surgery', findings: 'BP 168/102. ECG: LVH.', impression: 'Uncontrolled hypertension',
  diagnoses: ['Hypertension'], recommendations: [{ id: 'r1', text: 'Daily BP chart' }, { id: 'r2', text: 'Optimise BP before theatre' }],
  investigations: [{ id: 'i1', text: 'Echocardiogram' }],
  prescriptions: [
    { id: 'm1', action: 'start' as const, drug: 'Amlodipine', dose: '10mg', route: 'oral', frequency: 'od', indication: 'Hypertension' },
    { id: 'm2', action: 'stop' as const, drug: 'Diclofenac' },
    { id: 'm3', action: 'change' as const, drug: 'Paracetamol', dose: '1g', route: 'oral', frequency: 'qds' },
  ],
  followUp: 'Review in 1 week',
};
const current = gatherCurrentMedications({ prescriptions: [rx], charts: [chart], now: NOW });
const entry: MdtEntry = buildEntry(form, { id: 'e1', patientId: 'p1', hospitalId: 'h1', current, basis, author: { id: 'n1', name: 'Nurse Ada', role: 'nurse' }, now: NOW });
const lineId = (drug: string) => entry.harmonisation.lines.find(l => l.drug === drug)!.id;
const approvals: LineApproval[] = ['Amlodipine', 'Diclofenac', 'Paracetamol'].map(d => ({ lineId: lineId(d), decision: 'accepted' }));

describe('approval → the harmonised prescription and the chart', () => {
  const final = finalLines(entry.harmonisation.lines, approvals);
  const cs = buildChangeSet({ entry, final, currentPrescriptions: [rx], todayCharts: [chart], approver: { id: 'u1', name: 'Dr Obi' }, now: NOW, newId });

  it('one prescription with every medicine still taken, changes marked; dispensed state carried for unchanged ones', () => {
    expect(cs.prescription.medications.map(m => [m.name, m.dosage, m.frequency, m.route, m.isDispensed])).toEqual([
      ['Amlodipine', '10mg', 'od', 'oral', false],
      ['Paracetamol', '1g', 'qds', 'oral', false],
      ['Omeprazole', '20mg', 'od', 'oral', true],
    ]);
    expect(cs.prescription.status).toBe('partially_dispensed');
    expect(cs.prescription.notes).toMatch(/reconciled with the MDT review by Dr Chidi Okafor \(Cardiology\).*approved by Dr Obi/);
    expect(cs.prescription.medications[1].instructions).toMatch(/Changed \(was Paracetamol 1g oral tds\)/);
  });

  it('the old prescription is superseded, never cancelled', () => {
    expect(cs.superseded).toHaveLength(1);
    expect(cs.superseded[0]).toMatchObject({ id: 'rx-old', status: 'dispensed', supersededBy: cs.prescription.id });
  });

  it('today’s chart: stopped and changed rows ended (kept), new rows added', () => {
    const rows = cs.charts[0].scheduledMedications;
    expect(rows.find(r => r.id === 's-a')?.endDate).toEqual(NOW);
    expect(rows.find(r => r.id === 's-b')?.endDate).toEqual(NOW);
    expect(rows.find(r => r.id === 's-c')?.endDate).toBeUndefined();
    const added = rows.filter(r => r.prescriptionId === cs.prescription.id);
    expect(added.map(r => [r.medicationName, r.frequency, r.scheduledTimes.length])).toEqual([['Amlodipine', 'once_daily', 1], ['Paracetamol', 'four_times_daily', 4]]);
  });

  it('describes every write before it happens', () => {
    expect(cs.describe).toEqual([
      'Write the harmonised prescription: 3 medicines (1 carried over already dispensed; 2 for the pharmacy).',
      expect.stringMatching(/^Mark the prescription of 28 Nov 2026 \(Diclofenac, Paracetamol, Omeprazole\) as superseded — its dispensing status is kept\.$/),
      'Medication chart today: end Diclofenac 50mg (stopped).',
      'Medication chart today: end Paracetamol 1g (changed).',
      'Medication chart today: add Amlodipine 10mg oral od at 08:00.',
      'Medication chart today: add Paracetamol 1g oral qds at 06:00, 12:00, 18:00, 00:00.',
    ]);
    expect(cs.problems).toEqual([]);
  });

  it('a route the prescription cannot carry is a problem, not a guess', () => {
    expect(prescriptionRoute('per vaginam')).toBeNull();
    expect(prescriptionRoute('IV')).toBe('intravenous');
    const bad = buildChangeSet({ entry, final: [{ lineId: 'x', action: 'start', drug: 'Pessary', dose: '1', route: 'per vaginam', frequency: 'od', edited: false, origin: 'mdt' }], currentPrescriptions: [], approver: { id: 'u', name: 'D' }, now: NOW, newId });
    expect(bad.problems[0]).toMatch(/route "per vaginam"/);
  });

  it('the chart reads the prescribed frequency (old default only when unreadable)', () => {
    expect(chartSchedule('bd')).toEqual({ frequency: 'twice_daily', scheduledTimes: ['08:00', '20:00'] });
    expect(chartSchedule('as directed')).toEqual({ frequency: 'thrice_daily', scheduledTimes: ['08:00', '14:00', '20:00'] });
  });

  it('the preview re-checks the list as decided and lists the flags to acknowledge', () => {
    const withNsaid = buildEntry({ ...form, prescriptions: [{ id: 'q', action: 'start', drug: 'Augmentin', dose: '625mg', route: 'oral', frequency: 'bd' }] },
      { id: 'e2', patientId: 'p1', current, basis, author: { id: 'n1' }, now: NOW });
    const ap = [{ lineId: withNsaid.harmonisation.lines.find(l => l.drug === 'Co-amoxiclav')!.id, decision: 'accepted' as const }];
    const pv = previewFrom(withNsaid, ap, { currentPrescriptions: [rx], todayCharts: [] }, { id: 'u1', name: 'Dr Obi' }, NOW, newId);
    expect(pv.mustAcknowledge.map(f => f.kind)).toEqual(expect.arrayContaining(['allergy']));
    expect(pv.problems).toEqual([]);
  });
});

describe('the harmonised prescription PDF', () => {
  const final = finalLines(entry.harmonisation.lines, approvals);
  const doc = buildPrescriptionDocument({
    entry, final, hospitalName: 'Dr Okwesili Plastic Surgery Practice, Enugu', date: NOW,
    harmonisation: { ...entry.harmonisation, approvedAt: NOW.toISOString(), approvedByName: 'Dr Obi Nnamdi', approvedByRole: 'consultant', acknowledgedFlagIds: [] },
    patient: { name: 'Sample Patient', hospitalNumber: 'CB-0001', age: 58, gender: 'male' },
  });

  it('has the header facts, the list with changes highlighted, the stops and the approval', () => {
    expect(doc.title).toBe('HARMONISED PRESCRIPTION');
    expect(doc.subtitle).toBe('Reconciled with MDT review by Dr Chidi Okafor (Cardiology)');
    expect(doc.meta).toMatchObject({ Allergies: 'Penicillin', Weight: '72 kg', Approved: 'Dr Obi Nnamdi' });
    const table = doc.sections.find(s => s.title === 'Medicines')!.table!;
    expect(table.headers).toEqual(['Status', 'Medicine', 'Dose', 'Route', 'Frequency', 'Duration', 'Indication']);
    expect(table.rows.map(r => r[0])).toEqual(['NEW', 'CHANGED', 'Continue']);
    expect(doc.sections.find(s => s.title === 'Changed')!.bullets).toEqual(['CHANGED: Paracetamol 1g oral qds (was Paracetamol 1g oral tds)']);
    // A chart row copied from the prescription is not a second opinion on its frequency; the BNF's own eGFR threshold (<30) applies.
    expect(entry.harmonisation.flags.some(f => f.id.startsWith('duplicate_drug:sources:'))).toBe(false);
    expect(entry.harmonisation.flags.some(f => f.kind === 'renal')).toBe(false);
    expect(doc.sections.find(s => s.title === 'Stopped')!.bullets).toEqual(['STOPPED: Diclofenac 50mg oral tds']);
    expect(doc.sections.find(s => s.kind === 'declaration')!.body).toMatch(/Reconciled with MDT review by Dr Chidi Okafor/);
  });

  it('renders (and writes a sample when MDT_SAMPLE_PDF is set)', () => {
    const pdf = renderReviewDocument(doc);
    const bytes = Buffer.from(pdf.output('arraybuffer'));
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
    const out = process.env.MDT_SAMPLE_PDF;
    if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, bytes); }
  });
});

describe('the entry across the record', () => {
  it('timeline: one item on the visits tab', () => {
    const items = mdtTimelineItems('p1', [entry]);
    expect(items[0]).toMatchObject({ kind: 'mdt', title: 'MDT review: Cardiology — Dr Chidi Okafor', href: '/patients/p1/mdt?entry=e1', status: 'pending approval' });
    expect(items[0].detail).toMatch(/3 recommendations · 3 to action · medicine harmonisation awaiting approval \(3 changes\) · recorded by Nurse Ada$/);
    const t = buildPatientTimeline({ patientId: 'p1', mdtEntries: [entry] }, NOW);
    expect(t.map(x => x.kind)).toEqual(['mdt']);
    expect(TAB_OF_KIND.mdt).toBe('visits');
  });

  it('scribe summary: the MDT REVIEWS block', () => {
    const text = mdtScribeText([entry]);
    expect(text).toMatch(/\*\*MDT REVIEWS\*\* \(1\)/);
    expect(text).toMatch(/Cardiology — Dr Chidi Okafor, Consultant Cardiologist/);
    expect(text).toMatch(/Question: Pre-op cardiac risk/);
    expect(text).toMatch(/Recommendations: Daily BP chart \[to action\]; Optimise BP before theatre \[to action\]; Echocardiogram \[to action\]/);
    const s = buildScribeSummary({ patient: { id: 'p1', firstName: 'A', lastName: 'B', gender: 'male', allergies: [] } as unknown as Patient, mdtEntries: [entry], now: NOW });
    expect(s.content).toMatch(/MDT REVIEWS/);
  });

  it('review-share snapshot: its own section, not under "Other records"', () => {
    const items = mdtSnapshotItems([entry as unknown as Record<string, unknown>]);
    expect(items[0].fields.map(f => f.label)).toEqual(['MDT doctor', 'Setting', 'Reason for referral', 'Findings', 'Impression', 'Recommendations', 'Investigations advised', 'MDT prescription', 'Follow-up']);
    const { snapshot } = buildReviewSnapshot({
      patient: { id: 'p1', firstName: 'A', lastName: 'B', gender: 'male', allergies: [] } as unknown as Patient,
      other: [{ table: 'mdtEntries', label: 'MDT entries', rows: [entry as unknown as Record<string, unknown>] }],
    }, NOW);
    expect(snapshot.sections.find(s => s.id === 'mdt')!.items).toHaveLength(1);
    expect(snapshot.sections.find(s => s.id === 'other')!.items).toHaveLength(0);
  });

  it('Today: the task wording, for doctors', () => {
    const tasks = mdtTodayTasks([entry]);
    expect(tasks.map(t => [t.source, t.title])).toEqual([
      ['mdt_recommendations', 'MDT review from Cardiology — 3 recommendations to action'],
      ['mdt_harmonisation', 'Medication harmonisation awaiting approval'],
    ]);
    expect(tasks[1].why).toBe('Cardiology review by Dr Chidi Okafor · 3 changes proposed · nothing changes until you approve');
    const today = '2026-11-30';
    const all = gatherTasks({ today, mdtEntries: [entry] });
    expect(all.filter(t => t.source.startsWith('mdt_')).map(t => t.href)).toEqual(['/patients/p1/mdt?entry=e1', '/patients/p1/mdt?entry=e1']);
    expect(gatherTasks({ today }).some(t => t.source.startsWith('mdt_'))).toBe(false);
  });

  it('decided recommendations and an approved harmonisation leave nothing to action', () => {
    const done: MdtEntry = {
      ...entry,
      recommendations: entry.recommendations.map(a => ({ ...a, decision: { decision: 'accepted', by: 'u1', at: NOW.toISOString() } })),
      investigations: entry.investigations.map(a => ({ ...a, decision: { decision: 'rejected', by: 'u1', at: NOW.toISOString() } })),
      harmonisationStatus: 'approved', harmonisation: { ...entry.harmonisation, status: 'approved', approvedByName: 'Dr Obi', final: finalLines(entry.harmonisation.lines, approvals) },
    };
    expect(mdtTodayTasks([done])).toEqual([]);
    expect(mdtNeedsAction([done])).toEqual([]);
    expect(mdtSnapshotItems([done as unknown as Record<string, unknown>])[0].fields.find(f => f.label === 'Harmonised medicines')?.value)
      .toBe('START: Amlodipine 10mg oral od\nSTOP: Diclofenac 50mg oral tds\nCHANGE: Paracetamol 1g oral qds\nOmeprazole 20mg oral od');
  });
});
