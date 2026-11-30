/**
 * Filling a prescription line from the dosing data (medications/autofill.ts):
 * the suggestion fills untouched fields and the quantity; a field the
 * prescriber typed in survives a drug or route change; "Use suggested"
 * overwrites it.
 */
import { describe, expect, it } from 'vitest';
import { applySuggestion, lineDailyWarning, patientFacts, suggestionFor, touch } from '../autofill';
import { emptyDraft, type DraftLine } from '../prescribe';

const NOW = new Date('2026-11-30T09:00:00Z');
const facts = patientFacts({ allergies: [], ageYears: 7, ageDays: 2560, weightKg: 22, weightAt: '2026-11-28T09:00:00Z' });
const line = (patch: Partial<DraftLine>): DraftLine => ({ ...emptyDraft('l1', 'analgesics'), name: 'Paracetamol', genericName: 'Acetaminophen', route: 'oral', ...patch });
const fill = (d: DraftLine, force = false) => {
  const s = suggestionFor(d, facts, NOW);
  if (!s) throw new Error('no suggestion');
  return applySuggestion(d, s.suggestion, { force });
};

describe('autofill', () => {
  it('reads age, weight and eGFR from the safety-check basis', () => {
    expect(facts).toEqual({ ageYears: 7, ageDays: 2560, weightKg: 22, weightAt: '2026-11-28T09:00:00Z' });
    expect(patientFacts(null)).toEqual({});
  });

  it('fills dose, how often, duration, instructions and the quantity', () => {
    const d = fill(line({}));
    expect(d).toMatchObject({ dosage: '325 mg', frequency: '6 hourly', duration: '3 days', quantity: 12 });
    expect(d.instructions).toMatch(/4 hours between doses/);
  });

  it('keeps a field the prescriber typed when the route changes; "Use suggested" overwrites it', () => {
    let d = fill(line({}));
    d = touch({ ...d, dosage: '300 mg' }, 'dosage');
    d = fill(touch({ ...d, route: 'rectal' }, 'route'));
    expect(d.dosage).toBe('300 mg');
    expect(d.frequency).toBe('6 hourly');
    expect(d.instructions).toMatch(/suppository/);
    const forced = fill(d, true);
    expect(forced.dosage).toBe('250 mg');
    expect(forced.touched).toEqual(['route']);
  });

  it('keeps typed fields when the drug changes too', () => {
    let d = touch({ ...fill(line({})), instructions: 'After food' }, 'instructions');
    d = fill({ ...d, name: 'Ibuprofen', genericName: 'Ibuprofen' });
    expect(d.instructions).toBe('After food');
    expect(d.dosage).toBe('220 mg');
    expect(d.frequency).toBe('8 hourly');
  });

  it('a typed quantity is not recalculated', () => {
    const d = fill(line({ quantity: 30, quantityEdited: true }));
    expect(d.quantity).toBe(30);
  });

  it('no suggestion for a route the drug has no dosing for, or a drug not in the data', () => {
    expect(suggestionFor(line({ route: 'ophthalmic' }), facts, NOW)).toBeNull();
    expect(suggestionFor(line({ name: 'Unknownium', genericName: '' }), facts, NOW)).toBeNull();
  });

  it('no dose for a child without a weight (amoxicillin): the dose fields stay empty', () => {
    const noWeight = patientFacts({ allergies: [], ageYears: 4, ageDays: 1500 });
    const d = line({ name: 'Amoxicillin', genericName: 'Amoxicillin', category: 'antibiotics' });
    const s = suggestionFor(d, noWeight, NOW)!;
    expect(s.suggestion.status).toBe('needs_weight');
    const out = applySuggestion(d, s.suggestion);
    expect(out.dosage).toBe('');
    expect(out.instructions).toMatch(/penicillin/);
  });

  it('warns when the typed dose a day is above the maximum', () => {
    expect(lineDailyWarning(line({ dosage: '500 mg', frequency: '6 hourly' }), facts)).toMatch(/above the maximum/);
    expect(lineDailyWarning(line({ dosage: '325 mg', frequency: '6 hourly' }), facts)).toBeNull();
  });
});
