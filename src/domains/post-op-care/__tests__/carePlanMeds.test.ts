/**
 * The post-op care plan's medicines: seeded from this surgery's post-op
 * prescriptions, defaults only as suggestions through the allergy and
 * prescribing-safety check, and a VTE prompt from the latest Caprini.
 * Fictional patients only.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Patient, Prescription } from '../../../types';
import type { RiskPoint } from '../../riskScores/riskAssessments';
import {
  carePlanSuggestions,
  capriniNeedsVte,
  painProtocolFrom,
  scheduleFromCurrentMeds,
  scheduleFromSurgeryPrescriptions,
  screenSuggestion,
} from '../services/carePlanMeds';

const med = (name: string, extra: Record<string, unknown> = {}) => ({
  id: `m-${name}`, name, dosage: '1 g', frequency: '6 hourly', route: 'oral', duration: '5 days', quantity: 20, isDispensed: false, ...extra,
});
const rx = (id: string, encounterId: string | undefined, meds: ReturnType<typeof med>[], extra: Partial<Prescription> = {}): Prescription => ({
  id, patientId: 'p-test', encounterId, hospitalId: 'h1', medications: meds as unknown as Prescription['medications'],
  status: 'pending', prescribedBy: 'u1', prescribedAt: new Date('2026-12-01T10:00:00Z'), ...extra,
});
const patient = (extra: Partial<Patient> = {}) => ({ id: 'p-test', firstName: 'Ada', lastName: 'Testcase', gender: 'female', dateOfBirth: '1980-05-05', ...extra }) as unknown as Patient;
const caprini = (score: number, band: string): RiskPoint => ({ id: 'c1', type: 'caprini', at: '2026-12-02T09:00:00.000Z', day: '2026-12-02' as RiskPoint['day'], score, band: band as RiskPoint['band'] });

describe('seeding the schedule from the post-op prescriptions', () => {
  const rows = [
    rx('a', 'surg-1', [med('Ceftriaxone', { route: 'intravenous' }), med('Paracetamol', { category: 'analgesics' })]),
    rx('b', 'surg-1', [med('Metronidazole', { withdrawnAt: '2026-12-02' })]),
    rx('c', 'surg-1', [med('Omeprazole')], { status: 'cancelled' }),
    rx('d', 'surg-1', [med('Ciprofloxacin')], { supersededAt: '2026-12-02' }),
    rx('e', 'surg-OTHER', [med('Amlodipine')]),
    rx('f', undefined, [med('Metformin')]),
  ];

  it('takes only this surgery\'s live lines, editable copies of what was prescribed', () => {
    const s = scheduleFromSurgeryPrescriptions(rows, 'surg-1');
    expect(s.map(l => l.name)).toEqual(['Ceftriaxone', 'Paracetamol']);
    expect(s[0]).toMatchObject({ dosage: '1 g', route: 'intravenous', frequency: '6 hourly', duration: '5 days', startDay: 0 });
    expect(s[1].purpose).toBe('Analgesia');
  });

  it('offers other current medicines without repeating the schedule', () => {
    const extra = scheduleFromCurrentMeds([
      { key: 'k1', drug: 'Ceftriaxone', sources: [], conflicts: [] },
      { key: 'k2', drug: 'Amlodipine', dose: '5 mg', frequency: 'Once daily', sources: [], conflicts: [] },
    ], scheduleFromSurgeryPrescriptions(rows, 'surg-1'));
    expect(extra.map(l => l.name)).toEqual(['Amlodipine']);
  });
});

describe('default analgesics are withheld on an allergy or reaction', () => {
  it('suggests paracetamol and tramadol when nothing is recorded', () => {
    expect(screenSuggestion('Paracetamol', 'oral', { patient: patient() }).withheld).toEqual([]);
    expect(screenSuggestion('Tramadol', 'oral', { patient: patient() }).withheld).toEqual([]);
  });

  it('withholds paracetamol with a paracetamol allergy, and says why', () => {
    const s = screenSuggestion('Paracetamol', 'oral', { patient: patient(), allergies: ['Paracetamol'] });
    expect(s.withheld.length).toBeGreaterThan(0);
    expect(s.withheld.join(' ')).toMatch(/paracetamol/i);
  });

  it('withholds paracetamol on an allergy phrased in free text ("Paracetamol allergy - rash")', () => {
    expect(screenSuggestion('Paracetamol', 'oral', { patient: patient(), allergies: ['Paracetamol allergy - rash'] }).withheld.length).toBeGreaterThan(0);
  });

  it('withholds tramadol after a confirmed reaction to it', () => {
    const s = screenSuggestion('Tramadol', 'oral', { patient: patient(), allergies: ['tramadol (confirmed adverse reaction)'] });
    expect(s.withheld.join(' ')).toMatch(/tramadol/i);
  });

  it('withholds tramadol with an opioid allergy (cross-reactivity is enough)', () => {
    expect(screenSuggestion('Tramadol', 'oral', { patient: patient(), allergies: ['Opioids'] }).withheld.length).toBeGreaterThan(0);
  });

  it('withholds tramadol after a reported, not yet reviewed, reaction', () => {
    const s = screenSuggestion('Tramadol', 'oral', { patient: patient(), reactions: [{ agent: 'Tramadol', drugKey: 'tramadol', reported: true }] });
    expect(s.withheld.length).toBeGreaterThan(0);
  });

  it('applies the existing rules: an NSAID with peptic ulcer disease is withheld', () => {
    const p = patient({ prescribingSafety: { answers: { peptic_ulcer: { answer: 'yes' } } } } as unknown as Partial<Patient>);
    expect(screenSuggestion('Ibuprofen', 'oral', { patient: p }).withheld.join(' ')).toMatch(/peptic ulcer/i);
  });

  it('the suggestion list carries the withheld reason instead of dropping the drug silently', () => {
    const list = carePlanSuggestions({ patient: patient(), allergies: ['Paracetamol'], schedule: [], dosing: { ageYears: 46 }, caprini: null });
    const para = list.find(s => s.role === 'analgesic')!;
    expect(para.withheld.length).toBeGreaterThan(0);
    expect(list.find(s => s.role === 'rescue')!.withheld).toEqual([]);
  });

  it('does not suggest a drug already on the schedule', () => {
    const list = carePlanSuggestions({ patient: patient(), schedule: [{ name: 'Paracetamol 1 g' }], dosing: { ageYears: 46 }, caprini: null });
    expect(list.map(s => s.role)).toEqual(['rescue']);
  });
});

describe('doses come from the dosing data, never invented', () => {
  it('fills the paracetamol line from src/data/dosing', () => {
    const para = carePlanSuggestions({ patient: patient(), schedule: [], dosing: { ageYears: 46, weightKg: 64 }, caprini: null }).find(s => s.role === 'analgesic')!;
    expect(para.line.name).toBe('Paracetamol');
    expect(para.line.dosage).not.toBe('');
  });

  it('leaves the dose blank when the dosing data has none for the patient (newborn)', () => {
    const para = carePlanSuggestions({ patient: patient(), schedule: [], dosing: { ageDays: 10 }, caprini: null }).find(s => s.role === 'analgesic')!;
    expect(para.line.dosage).toBe('');
    expect(para.basis).toMatch(/blank/i);
  });
});

describe('Caprini and the VTE prophylaxis prompt', () => {
  it('prompts only at moderate risk or above', () => {
    expect(capriniNeedsVte(null)).toBe(false);
    expect(capriniNeedsVte(caprini(1, 'low'))).toBe(false);
    expect(capriniNeedsVte(caprini(3, 'moderate'))).toBe(true);
    expect(capriniNeedsVte(caprini(6, 'high'))).toBe(true);
  });

  it('suggests enoxaparin with the Caprini score and date, dose from the dosing data', () => {
    const list = carePlanSuggestions({ patient: patient(), schedule: [], dosing: { ageYears: 46, weightKg: 64 }, caprini: caprini(6, 'high') });
    const vte = list.find(s => s.role === 'vte')!;
    expect(vte.line).toMatchObject({ name: 'Enoxaparin', route: 'subcutaneous', purpose: 'VTE prophylaxis' });
    expect(vte.line.dosage).toBe('40 mg');
    expect(vte.why).toMatch(/Caprini 6/);
    expect(vte.why).toMatch(/2 Dec 2026/);
  });

  it('no VTE suggestion at low risk', () => {
    expect(carePlanSuggestions({ patient: patient(), schedule: [], dosing: {}, caprini: caprini(1, 'low') }).some(s => s.role === 'vte')).toBe(false);
  });

  it('the VTE suggestion goes through the same check (heparin allergy withholds it)', () => {
    const vte = carePlanSuggestions({ patient: patient(), allergies: ['Enoxaparin'], schedule: [], dosing: { ageYears: 46 }, caprini: caprini(6, 'high') }).find(s => s.role === 'vte')!;
    expect(vte.withheld.length).toBeGreaterThan(0);
  });
});

describe('the pain protocol and the modal', () => {
  it('names no drug when no analgesic is on the schedule', () => {
    expect(painProtocolFrom([]).primaryAnalgesic).toBe('');
    const p = painProtocolFrom([{ name: 'Paracetamol', dosage: '1 g', route: 'oral', frequency: '6 hourly', duration: '', purpose: 'Analgesia', startDay: 0 }]);
    expect(p).toMatchObject({ primaryAnalgesic: 'Paracetamol', dosage: '1 g', route: 'oral' });
  });

  it('the modal no longer hard-codes paracetamol / tramadol or an empty schedule', () => {
    const src = readFileSync('src/domains/post-op-care/components/PostOpCarePlanModal.tsx', 'utf8');
    expect(src).not.toMatch(/primaryAnalgesic: 'Paracetamol'/);
    expect(src).not.toMatch(/Tramadol 50mg/);
    expect(src).not.toMatch(/medicationSchedule: \[\]/);
    expect(src).toMatch(/scheduleFromSurgeryPrescriptions\(/);
    expect(src).toMatch(/carePlanSuggestions\(/);
    expect(src).toMatch(/usePrescribingSafety\(/);
  });
});
