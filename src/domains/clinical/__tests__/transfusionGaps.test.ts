import { describe, it, expect } from 'vitest';
import { estimatedDurationText } from '../transfusionOrderFacts';
import { REACTION_SEVERITIES, reactionChanges, reactionProblems, startProblems, startTransfusionChanges } from '../transfusionRecord';

const NOW = new Date('2026-12-12T10:00:00Z');
const BASELINE = { temperature: 36.9, pulse: 88, bloodPressure: { systolic: 118, diastolic: 74 }, respiratoryRate: 18, oxygenSaturation: 97 };

describe('estimated duration is worked out, never a fixed guess', () => {
  it('total volume at the prescribed rate', () => {
    expect(estimatedDurationText(2, 300, 120)).toBe('About 5 h (2 units x 300 mL at 120 mL/hour)');
    expect(estimatedDurationText(1, 250, 100)).toBe('About 2 h 30 min (1 unit x 250 mL at 100 mL/hour)');
    expect(estimatedDurationText(1, 50, 200)).toBe('About 15 min (1 unit x 50 mL at 200 mL/hour)');
  });
  it('says what is missing instead of guessing', () => {
    expect(estimatedDurationText(2, undefined, 120)).toBe('Not calculated (volume per unit not recorded)');
    expect(estimatedDurationText(2, 300, undefined)).toBe('Not calculated (rate not entered)');
    expect(estimatedDurationText(0, 300, 120)).toBe('Not calculated (number of units not recorded)');
    expect(estimatedDurationText(2, 300, 120)).not.toContain('2-4');
  });
});

describe('the unit number is recorded at the start', () => {
  it('is required', () => {
    expect(startProblems('')).toEqual(['Enter the unit number from the blood bag label.']);
    expect(startProblems('   ')).toHaveLength(1);
    expect(startProblems('TEST-UNIT-0042')).toEqual([]);
  });
  it('is written to the record as entered', () => {
    const c = startTransfusionChanges({ baseline: BASELINE, administeredBy: 'Nurse A (test)', witnessedBy: 'Nurse B (test)', unitNumber: ' TEST-UNIT-0042 ' }, NOW);
    expect(c.unitNumber).toBe('TEST-UNIT-0042');
  });
});

describe('a reaction records its severity and management', () => {
  it('type and severity are required; management is optional', () => {
    expect(reactionProblems({})).toEqual(['Choose the type of reaction.', 'Choose how severe it is.']);
    expect(reactionProblems({ type: 'febrile_non_hemolytic' })).toEqual(['Choose how severe it is.']);
    expect(reactionProblems({ type: 'febrile_non_hemolytic', severity: 'mild' })).toEqual([]);
  });
  it('offers the four stored severities', () => {
    expect(REACTION_SEVERITIES.map(s => s.value)).toEqual(['mild', 'moderate', 'severe', 'life_threatening']);
  });
  it('writes what was entered, and nothing that was not', () => {
    const withMgmt = reactionChanges({ type: 'allergic' as never, severity: 'severe', management: ' Transfusion stopped; test note ' }, NOW);
    expect(withMgmt).toMatchObject({ status: 'stopped', reactionSeverity: 'severe', reactionManagement: 'Transfusion stopped; test note' });
    const noMgmt = reactionChanges({ type: 'allergic' as never, severity: 'mild', management: '  ' }, NOW);
    expect(noMgmt.reactionSeverity).toBe('mild');
    expect('reactionManagement' in noMgmt).toBe(false);
  });
});
