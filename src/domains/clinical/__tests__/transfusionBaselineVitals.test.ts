import { describe, it, expect } from 'vitest';
import {
  completeBaselineVitals,
  missingBaselineVitals,
  missingVitalsMessage,
  readVitalInput,
} from '../transfusionBaselineVitals';

describe('baseline transfusion vitals are measured, never assumed', () => {
  it('an empty box stays empty instead of becoming a "normal" value', () => {
    expect(readVitalInput('')).toBeUndefined();
    expect(readVitalInput('   ')).toBeUndefined();
    expect(readVitalInput('abc')).toBeUndefined();
    expect(readVitalInput('37.2')).toBe(37.2);
    expect(readVitalInput('92')).toBe(92);
  });

  it('nothing entered means nothing to start with', () => {
    expect(completeBaselineVitals({})).toBeNull();
    expect(missingBaselineVitals({})).toEqual([
      'temperature', 'pulse', 'blood pressure', 'respiratory rate', 'SpO2',
    ]);
  });

  it('half a blood pressure is still missing', () => {
    expect(missingBaselineVitals({
      temperature: 37, pulse: 90, bloodPressure: { systolic: 110 }, respiratoryRate: 18, oxygenSaturation: 97,
    })).toEqual(['blood pressure']);
  });

  it('a zero reading counts as not entered', () => {
    expect(missingBaselineVitals({
      temperature: 37, pulse: 0, bloodPressure: { systolic: 110, diastolic: 70 }, respiratoryRate: 18, oxygenSaturation: 97,
    })).toEqual(['pulse']);
  });

  it('returns exactly the entered values when all five are measured', () => {
    expect(completeBaselineVitals({
      temperature: 37.8, pulse: 104, bloodPressure: { systolic: 96, diastolic: 58 }, respiratoryRate: 22, oxygenSaturation: 93,
    })).toEqual({
      temperature: 37.8, pulse: 104, bloodPressure: { systolic: 96, diastolic: 58 }, respiratoryRate: 22, oxygenSaturation: 93,
    });
  });

  it('says plainly what is still needed', () => {
    expect(missingVitalsMessage(['pulse'])).toBe('Enter the measured pulse first.');
    expect(missingVitalsMessage(['temperature', 'pulse', 'SpO2'])).toBe('Enter the measured temperature, pulse and SpO2 first.');
    expect(missingVitalsMessage([])).toBe('');
  });
});
