/**
 * Results-aware prescribing (owner 30 Dec 2026): medicines against the
 * latest results. Fictional patients and values only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation, Prescription } from '../../../../types';
import type { SafetyFlag } from '../../../mdt/records';
import {
  mergeResultFlags, RESULTS_RX_CONFIRMED, RESULTS_RX_RULES, resultFacts, resultFlagBase, resultFlags, type ResultsRxPatient,
} from '../resultRules';
import { continueThroughResult, needsOverride, overrideText, PrescribeError, RESULT_CONTINUED } from '../../prescribe';

const DAY = 86_400_000;
const NOW = new Date('2026-12-30T10:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
let seq = 0;
const inv = (at: string, rows: Array<[string, string, string?]>, name = 'Results'): Investigation => ({
  id: `inv-rxr-${++seq}`, patientId: 'pt-fictional-rxr', name, status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, ...(unit ? { unit } : {}), resultDate: at })),
} as unknown as Investigation);

const ADULT: ResultsRxPatient = { ageYears: 55, sex: 'female', heightCm: 165 };
const CHILD: ResultsRxPatient = { ageYears: 6, sex: 'male', heightCm: 115 };
const med = (name: string, route = 'oral', lineId = `new:${name}`) => ({ lineId, name, route });
const flagsFor = (invs: Investigation[], names: string[], p: ResultsRxPatient = ADULT) =>
  resultFlags(names.map(n => med(n)), resultFacts(invs, p, NOW));
const text = (fs: SafetyFlag[]) => fs.map(f => f.message).join('\n');

describe('results-aware prescribing: kidney', () => {
  it('warns on metformin with a low calculated eGFR, with the value and date', () => {
    const fs = flagsFor([inv(ago(2), [['Creatinine', '300', 'umol/L']])], ['Metformin']);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ kind: 'lab_result', severity: 'major' });
    expect(fs[0].message).toMatch(/eGFR \(calculated from creatinine\) \d+ on 28 Dec: Metformin is contraindicated below eGFR 30/);
  });

  it('says so when there is no creatinine in the last 7 days (never assumed normal), as information', () => {
    const fs = flagsFor([inv(ago(12), [['Creatinine', '80', 'umol/L']])], ['Gentamicin']);
    expect(fs).toHaveLength(1);
    expect(fs[0].severity).toBe('info');
    expect(fs[0].message).toMatch(/No creatinine in the last 7 days/);
    expect(needsOverride(fs[0])).toBe(false);
  });

  it('a creatinine without the sex recorded gives no eGFR, and says what is missing', () => {
    const fs = flagsFor([inv(ago(1), [['Creatinine', '90', 'umol/L']])], ['Metformin'], { ageYears: 50, sex: '' });
    expect(fs[0].severity).toBe('info');
    expect(fs[0].message).toMatch(/cannot be worked out \(sex not recorded\)/);
  });

  it('acute kidney injury: avoid NSAIDs, hold ACE inhibitors (red, reason needed)', () => {
    const invs = [inv(ago(5), [['Creatinine', '80', 'umol/L']]), inv(ago(1), [['Creatinine', '170', 'umol/L']])];
    const fs = flagsFor(invs, ['Ibuprofen', 'Lisinopril']);
    expect(text(fs)).toMatch(/Avoid NSAIDs in acute kidney injury/);
    expect(text(fs)).toMatch(/Hold Lisinopril while the kidney injury lasts/);
    expect(fs.every(f => f.severity === 'major' || f.severity === 'caution')).toBe(true);
    expect(fs.filter(f => f.severity !== 'info').every(needsOverride)).toBe(true);
  });

  it('a topical NSAID is not screened', () => {
    const invs = [inv(ago(5), [['Creatinine', '80', 'umol/L']]), inv(ago(1), [['Creatinine', '170', 'umol/L']])];
    expect(resultFlags([med('Diclofenac gel', 'topical')], resultFacts(invs, ADULT, NOW))).toHaveLength(0);
  });

  it('a child gets the BNF for Children line, not the adult LMWH dose', () => {
    const fs = flagsFor([inv(ago(1), [['Creatinine', '200', 'umol/L']])], ['Enoxaparin'], CHILD);
    const t = text(fs);
    expect(t).toMatch(/BNF for Children/);
    expect(t).not.toMatch(/1 mg\/kg|20 mg/);
  });
});

describe('results-aware prescribing: potassium', () => {
  it('potassium 6.2 with spironolactone is red; 5.7 with an ARB is amber', () => {
    const red = flagsFor([inv(ago(1), [['Potassium', '6.2', 'mmol/L']])], ['Spironolactone']);
    expect(red.find(f => /Potassium 6.2/.test(f.message))?.severity).toBe('major');
    const amber = flagsFor([inv(ago(1), [['Potassium', '5.7', 'mmol/L']])], ['Losartan']);
    expect(amber.find(f => /Potassium 5.7/.test(f.message))?.severity).toBe('caution');
  });

  it('trimethoprim on its own is recognised', () => {
    const fs = flagsFor([inv(ago(1), [['Potassium', '5.8', 'mmol/L']])], ['Trimethoprim']);
    expect(text(fs)).toMatch(/Trimethoprim raises potassium/);
  });

  it('low potassium with digoxin', () => {
    const fs = flagsFor([inv(ago(1), [['Potassium', '2.4', 'mmol/L']])], ['Digoxin']);
    expect(fs.find(f => /digoxin toxicity/.test(f.message))?.severity).toBe('major');
  });

  it('a potassium older than 7 days is not used', () => {
    expect(text(flagsFor([inv(ago(9), [['Potassium', '6.5', 'mmol/L']])], ['Spironolactone']))).not.toMatch(/Potassium 6.5/);
  });
});

describe('results-aware prescribing: clotting and platelets', () => {
  it('warfarin with INR 5.6 is red', () => {
    const fs = flagsFor([inv(ago(1), [['INR', '5.6']])], ['Warfarin']);
    expect(fs[0]).toMatchObject({ severity: 'major' });
    expect(fs[0].message).toMatch(/INR 5.6 on 29 Dec: above the usual warfarin range/);
  });

  it('enoxaparin with platelets halving: possible HIT', () => {
    const invs = [inv(ago(5), [['Platelets', '260', 'x10^9/L']]), inv(ago(1), [['Platelets', '110', 'x10^9/L']])];
    const fs = flagsFor(invs, ['Enoxaparin']);
    expect(text(fs)).toMatch(/4Ts/);
  });

  it('heparin with platelets below 50', () => {
    expect(text(flagsFor([inv(ago(1), [['Platelets', '35', 'x10^9/L']])], ['Heparin']))).toMatch(/Platelets 35 on 29 Dec: bleeding risk/);
  });

  it('an anticoagulant with INR above 1.5 and an operation booked', () => {
    const facts = resultFacts([inv(ago(1), [['INR', '1.9']])], { ...ADULT, surgeries: [{ status: 'scheduled', scheduledDate: new Date(NOW.getTime() + 3 * DAY) } as never] }, NOW);
    expect(text(resultFlags([med('Aspirin 75 mg')], facts))).toMatch(/plan when .* stops before theatre/);
  });
});

describe('results-aware prescribing: liver and glucose', () => {
  it('paracetamol with ALT over 3x: the confirmed adult limit; a child gets BNFC only', () => {
    const invs = [inv(ago(1), [['ALT', '200', 'U/L']])];
    expect(text(flagsFor(invs, ['Paracetamol']))).toMatch(/Adult maximum 4 g a day/);
    const c = text(flagsFor(invs, ['Paracetamol'], CHILD));
    expect(c).toMatch(/BNF for Children/);
    expect(c).not.toMatch(/4 g|15 mg\/kg/);
  });

  it('isoniazid with a raised bilirubin is red', () => {
    const fs = flagsFor([inv(ago(1), [['Bilirubin (total)', '60', 'umol/L']])], ['Isoniazid']);
    expect(fs[0]).toMatchObject({ severity: 'major' });
    expect(fs[0].message).toMatch(/hepatotoxic/);
  });

  it('insulin with a glucose of 2.8 is red; prednisolone with 15 is amber', () => {
    expect(flagsFor([inv(ago(1), [['Glucose', '2.8', 'mmol/L']])], ['Insulin'])[0].severity).toBe('major');
    expect(flagsFor([inv(ago(1), [['Glucose', '15', 'mmol/L']])], ['Prednisolone'])[0].severity).toBe('caution');
  });
});

describe('results-aware prescribing: merging, reasons and the chart', () => {
  it('drops the older undated kidney flag where a dated one speaks for the line', () => {
    const results = flagsFor([inv(ago(2), [['Creatinine', '300', 'umol/L']])], ['Metformin']);
    const old: SafetyFlag = { id: 'renal:new:Metformin', kind: 'renal', severity: 'contraindicated', message: 'Metformin with eGFR 20', lineIds: ['new:Metformin'] };
    const other: SafetyFlag = { id: 'interaction:x', kind: 'interaction', severity: 'caution', message: 'x', lineIds: ['new:Metformin'] };
    const merged = mergeResultFlags([old, other], results);
    expect(merged.map(f => f.id)).not.toContain(old.id);
    expect(merged.map(f => f.id)).toContain(other.id);
  });

  it('the flag base is the same on the form and on the chart (one reason per result)', () => {
    const invs = [inv(ago(1), [['Potassium', '6.1', 'mmol/L']])];
    const facts = resultFacts(invs, ADULT, NOW);
    const a = resultFlags([med('Spironolactone', 'oral', 'new:d1')], facts)[0];
    const b = resultFlags([med('Spironolactone', 'oral', 'cur:rx1:m1')], facts)[0];
    expect(resultFlagBase(a.id)).toBe(resultFlagBase(b.id));
  });

  it('continuing on the chart keeps the reason on the line; a non-doctor cannot', () => {
    const flag = flagsFor([inv(ago(1), [['Potassium', '6.1', 'mmol/L']])], ['Spironolactone'])[0];
    const p = { id: 'rx1', patientId: 'pt', hospitalId: 'h', status: 'dispensed', prescribedBy: 'u', prescribedAt: NOW,
      medications: [{ id: 'm1', name: 'Spironolactone', dosage: '25 mg', frequency: 'daily', route: 'oral', duration: '30 days', quantity: 30, isDispensed: true }] } as unknown as Prescription;
    const next = continueThroughResult(p, 'm1', flag, 'Heart failure team aware, repeat K tomorrow', { id: 'd1', name: 'Dr Test', role: 'consultant' } as never, NOW);
    const o = next.medications[0].safetyOverrides![0];
    expect(o).toMatchObject({ kind: RESULT_CONTINUED, reason: 'Heart failure team aware, repeat K tomorrow' });
    expect(overrideText(o)).toMatch(/^Continued despite:/);
    expect(() => continueThroughResult(p, 'm1', flag, 'too short', { id: 'd1', name: 'Dr Test', role: 'consultant' } as never, NOW)).toThrow(PrescribeError);
    expect(() => continueThroughResult(p, 'm1', flag, 'A long enough reason', { id: 'n1', name: 'Nurse', role: 'nurse' } as never, NOW)).toThrow(PrescribeError);
  });

  it('is owner-confirmed, uses a 7-day window, and never names the drafting tool', () => {
    expect(RESULTS_RX_CONFIRMED).toBe(true);
    expect(RESULTS_RX_RULES.days).toBe(7);
    const all = flagsFor([inv(ago(1), [['Potassium', '6.1', 'mmol/L'], ['Glucose', '2.5', 'mmol/L'], ['ALT', '300', 'U/L'], ['INR', '6']])],
      ['Spironolactone', 'Insulin', 'Paracetamol', 'Warfarin', 'Metformin']);
    expect(JSON.stringify(all)).not.toMatch(/Claude|\bAI\b/);
  });

  it('no results at all: only the kidney information line for kidney-cleared medicines', () => {
    const fs = flagsFor([], ['Metformin', 'Amoxicillin']);
    expect(fs).toHaveLength(1);
    expect(fs[0].severity).toBe('info');
  });
});
