/**
 * Antibiotic stewardship (owner 30 Dec 2026): culture against the drug, IV to
 * oral, stop / review dates, surgical prophylaxis beyond 24 hours. Fictional
 * patients and values only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation, Medication, Prescription } from '../../../../types';
import {
  ABX_INDICATIONS, ABX_STEWARDSHIP_CONFIRMED, abxFacts, abxFlags, abxReviewState, antibioticOf, defaultReviewAt, isAbxFlag, latestCulture,
  sensitiveOptions, type AbxFactsInput, type AbxLine,
} from '../antibioticRules';
import { resultFlagBase } from '../resultRules';
import { needsOverride, PrescribeError, setLineReview } from '../../prescribe';
import { lineOf, patientLines } from '../../lines';
import { abxWardItems } from '../antibioticRules';

const H = 3_600_000;
const DAY = 24 * H;
const NOW = new Date('2026-12-30T10:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * H);
let seq = 0;
const inv = (at: string, rows: Array<[string, string, string?]>, name = 'Results'): Investigation => ({
  id: `inv-abx-${++seq}`, patientId: 'pt-fictional-abx', name, status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, ...(unit ? { unit } : {}), resultDate: at })),
} as unknown as Investigation);

const swab = (at: string, organism: string, sensitive: string, resistant: string) => inv(at, [
  ['Organism(s) isolated', organism], ['Sensitive to', sensitive], ['Resistant to', resistant],
], 'Wound swab MCS');

const facts = (over: Partial<AbxFactsInput> = {}) => abxFacts({ investigations: [], temperatures: [], recordText: '', ageYears: 45, ...over }, NOW);
const line = (name: string, route: string, startedHoursAgo: number, extra: Partial<AbxLine> = {}): AbxLine =>
  ({ lineId: `cur:${name}`, name, route, frequency: '8 hourly', startedAt: hoursAgo(startedHoursAgo), ...extra });
const temps = (...vals: number[]) => vals.map((v, i) => ({ at: NOW.getTime() - (i + 1) * 4 * H, value: v }));

describe('antibiotic stewardship: which medicines', () => {
  it('knows systemic antibiotics, not antifungals or topical use', () => {
    expect(antibioticOf('Ceftriaxone', 'intravenous')?.key).toBe('ceftriaxone');
    expect(antibioticOf('Flucloxacillin 500 mg', 'oral')?.key).toBe('flucloxacillin');
    expect(antibioticOf('Fluconazole', 'oral')).toBeUndefined();
    expect(antibioticOf('Paracetamol', 'oral')).toBeUndefined();
    expect(antibioticOf('Fusidic acid', 'topical')).toBeUndefined();
  });

  it('is owner-confirmed (30 Dec 2026): no Draft rules badge', () => {
    expect(ABX_STEWARDSHIP_CONFIRMED).toBe(true);
  });
});

describe('antibiotic stewardship: culture against the drug', () => {
  const culture = swab(ago(2), 'Staphylococcus aureus', 'Clindamycin, Doxycycline, Co-trimoxazole', 'Amoxicillin, Ciprofloxacin');

  it('reads the newest culture of the last 30 days', () => {
    const c = latestCulture([culture, swab(ago(40), 'Pseudomonas aeruginosa', 'Ceftazidime', 'Ceftriaxone')], NOW)!;
    expect(c.invId).toBe(culture.id);
    expect(c.organisms[0].name).toMatch(/Staphylococcus aureus/);
    expect(latestCulture([swab(ago(40), 'Pseudomonas aeruginosa', 'Ceftazidime', 'Ceftriaxone')], NOW)).toBeUndefined();
  });

  it('a drug the organism is resistant to is red, needs a reason, and names sensitive options', () => {
    const fs = abxFlags([line('Ciprofloxacin', 'oral', 30)], facts({ investigations: [culture] }));
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ kind: 'lab_result', severity: 'major' });
    expect(isAbxFlag(fs[0])).toBe(true);
    expect(needsOverride(fs[0])).toBe(true);
    expect(fs[0].message).toMatch(/grew Staphylococcus aureus, resistant to Ciprofloxacin/);
    expect(fs[0].message).toMatch(/Sensitive options/);
    expect(fs[0].message).toMatch(/Clindamycin|Doxycycline|Co-trimoxazole/i);
  });

  it('a drug the organism is sensitive to raises nothing; one not tested is a note', () => {
    expect(abxFlags([line('Clindamycin', 'oral', 30)], facts({ investigations: [culture] }))).toHaveLength(0);
    const fs = abxFlags([line('Metronidazole', 'oral', 30)], facts({ investigations: [culture] }));
    expect(fs).toHaveLength(1);
    expect(fs[0].severity).toBe('info');
    expect(fs[0].message).toMatch(/was not tested/);
    expect(needsOverride(fs[0])).toBe(false);
  });

  it('MRSA is resistant to every beta-lactam even when the lab did not list it', () => {
    const mrsa = swab(ago(1), 'MRSA', 'Vancomycin, Doxycycline', 'Flucloxacillin');
    const fs = abxFlags([line('Ceftriaxone', 'intravenous', 10)], facts({ investigations: [mrsa] }));
    expect(fs[0].severity).toBe('major');
    expect(fs[0].message).toMatch(/MRSA: resistant to beta-lactams/);
  });

  it('a child gets the BNF for Children line, no adult dose', () => {
    const fs = abxFlags([line('Ciprofloxacin', 'oral', 30)], facts({ investigations: [culture], ageYears: 6 }));
    expect(fs[0].action).toMatch(/BNF for Children/);
    expect(`${fs[0].message} ${fs[0].action}`).not.toMatch(/\d+\s*mg\b/);
  });

  it('the same culture is not asked again on another screen (one id base per result)', () => {
    const a = abxFlags([line('Ciprofloxacin', 'oral', 30, { lineId: 'cur:x' })], facts({ investigations: [culture] }))[0];
    const b = abxFlags([line('Ciprofloxacin', 'oral', 30, { lineId: 'mar:y' })], facts({ investigations: [culture] }))[0];
    expect(resultFlagBase(a.id)).toBe(resultFlagBase(b.id));
  });
});

describe('antibiotic stewardship: IV to oral', () => {
  const crpFalling = [inv(ago(3), [['CRP', '180', 'mg/L']]), inv(ago(0.5), [['CRP', '60', 'mg/L']])];

  it('prompts a switch at 48 hours when afebrile 24 h and CRP falling', () => {
    const fs = abxFlags([line('Ceftriaxone', 'intravenous', 50)], facts({ investigations: crpFalling, temperatures: temps(37.1, 36.9, 37.0) }));
    expect(fs).toHaveLength(1);
    expect(fs[0].severity).toBe('caution');
    expect(fs[0].message).toMatch(/on IV for 2 days\. Criteria met: no fever for 24 hours \(highest 37\.1 °C\) and CRP 180 → 60\. Consider switching to oral/);
    expect(fs[0].action).toMatch(/improving and can eat and absorb/);
  });

  it('not before 48 hours, not with a fever, not with a rising marker', () => {
    expect(abxFlags([line('Ceftriaxone', 'intravenous', 40)], facts({ investigations: crpFalling, temperatures: temps(37.0, 37.0) }))).toHaveLength(0);
    expect(abxFlags([line('Ceftriaxone', 'intravenous', 50)], facts({ investigations: crpFalling, temperatures: temps(38.2, 37.0) }))).toHaveLength(0);
    const rising = [inv(ago(3), [['CRP', '60', 'mg/L']]), inv(ago(0.5), [['CRP', '150', 'mg/L']])];
    expect(abxFlags([line('Ceftriaxone', 'intravenous', 50)], facts({ investigations: rising, temperatures: temps(37.0, 37.0) }))).toHaveLength(0);
  });

  it('at 72 hours with criteria not known, a note says what is missing (never assumed)', () => {
    const fs = abxFlags([line('Ceftriaxone', 'intravenous', 80)], facts());
    expect(fs).toHaveLength(1);
    expect(fs[0].severity).toBe('info');
    expect(fs[0].message).toMatch(/Not yet known: temperatures of the last 24 hours \(at least two\) and a repeat WBC or CRP/);
  });

  it('a deep infection keeps IV: a note, no switch prompt', () => {
    const fs = abxFlags([line('Ceftriaxone', 'intravenous', 80)], facts({ investigations: crpFalling, temperatures: temps(37.0, 37.0), recordText: 'Chronic osteomyelitis of the tibia' }));
    expect(fs).toHaveLength(1);
    expect(fs[0].severity).toBe('info');
    expect(fs[0].message).toMatch(/IV continues for bone infection/);
  });

  it('oral options come from the culture', () => {
    const culture = swab(ago(2), 'Staphylococcus aureus', 'Clindamycin, Doxycycline', 'Amoxicillin');
    const fs = abxFlags([line('Vancomycin', 'intravenous', 60)], facts({ investigations: [...crpFalling, culture], temperatures: temps(37.0, 36.8) }));
    const sw = fs.find(f => /Consider switching/.test(f.message))!;
    expect(sw.message).toMatch(/Oral options the culture is sensitive to: .*(Clindamycin|Doxycycline)/i);
  });
});

describe('antibiotic stewardship: surgical prophylaxis', () => {
  it('beyond 24 hours is amber and needs a reason; a stat dose or under 24 h is not', () => {
    const fs = abxFlags([line('Cefuroxime', 'intravenous', 30, { indication: 'surgical_prophylaxis' })], facts());
    expect(fs.find(f => /prophylaxis running for 30 hours/.test(f.message))).toMatchObject({ severity: 'caution' });
    expect(needsOverride(fs[0])).toBe(true);
    expect(abxFlags([line('Cefuroxime', 'intravenous', 20, { indication: 'surgical_prophylaxis' })], facts())).toHaveLength(0);
    expect(abxFlags([line('Cefuroxime', 'intravenous', 30, { indication: 'surgical_prophylaxis', frequency: 'stat' })], facts())).toHaveLength(0);
  });

  it('is recognised from the instructions too', () => {
    const fs = abxFlags([line('Ceftriaxone', 'intravenous', 30, { instructions: 'Prophylaxis at induction' })], facts());
    expect(fs.some(f => /surgical prophylaxis/.test(f.message))).toBe(true);
  });
});

describe('antibiotic stewardship: stop / review date', () => {
  const start = new Date('2026-12-25T08:00:00Z');

  it('defaults by indication from the start of the course', () => {
    expect(defaultReviewAt('cellulitis', start).toISOString()).toBe('2026-12-30T08:00:00.000Z');
    expect(defaultReviewAt('surgical_prophylaxis', start).toISOString()).toBe('2026-12-26T08:00:00.000Z');
    expect(defaultReviewAt('osteomyelitis', start).getTime() - start.getTime()).toBe(42 * DAY);
    expect(ABX_INDICATIONS.every(i => i.days > 0 && i.note)).toBe(true);
  });

  it('a readable course is the stop date; otherwise missing until set; overdue once passed', () => {
    expect(abxReviewState({ courseAssumed: false, courseEndsAt: new Date('2027-01-02') }, NOW).state).toBe('course');
    expect(abxReviewState({ courseAssumed: true, courseEndsAt: new Date('2027-01-25') }, NOW).state).toBe('missing');
    expect(abxReviewState({ courseAssumed: true, courseEndsAt: new Date('2027-01-25'), reviewAt: '2026-12-31T23:59:00Z' }, NOW).state).toBe('set');
    expect(abxReviewState({ courseAssumed: true, courseEndsAt: new Date('2027-01-25'), reviewAt: '2026-12-29T23:59:00Z' }, NOW).state).toBe('overdue');
  });

  it('only a doctor records it; it is kept on the line', () => {
    const p = { id: 'rx1', patientId: 'pt-fictional-abx', hospitalId: 'h', status: 'dispensed', prescribedBy: 'u', prescribedAt: start,
      medications: [{ id: 'm1', name: 'Ceftriaxone', dosage: '1 g', frequency: 'daily', route: 'intravenous', duration: 'until review', quantity: 1, isDispensed: true }] } as unknown as Prescription;
    const next = setLineReview(p, 'm1', { indication: 'cellulitis', reviewAt: '2026-12-30T23:59:00Z' }, { id: 'd1', name: 'Dr Test', role: 'consultant' } as never, NOW);
    expect(next.medications[0]).toMatchObject({ abxIndication: 'cellulitis', abxReviewAt: '2026-12-30T23:59:00.000Z', abxReviewSetByName: 'Dr Test' });
    expect(() => setLineReview(p, 'm1', { indication: 'cellulitis', reviewAt: '2026-12-30' }, { id: 'n1', name: 'Nurse Test', role: 'nurse' } as never, NOW)).toThrow(PrescribeError);
    expect(() => setLineReview(p, 'm1', { indication: '', reviewAt: '2026-12-30' }, { id: 'd1', name: 'Dr Test', role: 'consultant' } as never, NOW)).toThrow(PrescribeError);
  });

  it('the ward round lists overdue reviews and prophylaxis beyond 24 hours', () => {
    const mk = (m: Partial<Medication> & { id: string; name: string }): Medication =>
      ({ dosage: '1 g', frequency: '12 hourly', route: 'intravenous', duration: 'ongoing', quantity: 1, isDispensed: true, ...m } as Medication);
    const p = { id: 'rx2', patientId: 'pt-fictional-abx', hospitalId: 'h', status: 'dispensed', prescribedBy: 'u', prescribedAt: hoursAgo(72),
      medications: [
        mk({ id: 'a', name: 'Ceftriaxone', abxIndication: 'cellulitis', abxReviewAt: '2026-12-29T23:59:00Z' }),
        mk({ id: 'b', name: 'Cefuroxime', abxIndication: 'surgical_prophylaxis', abxReviewAt: '2027-01-02T23:59:00Z' }),
        mk({ id: 'c', name: 'Paracetamol', route: 'oral' }),
      ] } as unknown as Prescription;
    const items = abxWardItems(patientLines([p], NOW).active, NOW);
    expect(items.map(i => i.kind).sort()).toEqual(['overdue', 'prophylaxis']);
    expect(items.find(i => i.kind === 'overdue')!.text).toBe('Ceftriaxone: review overdue');
    expect(lineOf(p, p.medications[2], NOW).state).toBe('active');
  });
});

describe('antibiotic stewardship: wording', () => {
  it('never names the drafting tool on screen', () => {
    const culture = swab(ago(2), 'Escherichia coli', 'Meropenem', 'Ceftriaxone');
    const all = abxFlags([line('Ceftriaxone', 'intravenous', 80)], facts({ investigations: [culture] }));
    expect(JSON.stringify(all)).not.toMatch(/Claude|\bAI\b/);
    expect(sensitiveOptions({ name: 'x', key: 'x', gram: 'unknown', likelySignificance: 'indeterminate', resistanceMarkers: [], susceptibilities: [] })).toEqual([]);
  });
});
