import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../database', () => ({ db: {} }));

import { forReview } from '../loadPatientRecords';

describe('review share: surgical fitness rows', () => {
  it('drops inputValues (raw inputs, ECG/Doppler images) but keeps verdict and note', () => {
    const row = { id: 'x', patientId: 'p', calculatorType: 'surgical_fitness', band: 'optimise', notes: 'Note', inputValues: { ecgImage: 'data:image/jpeg;base64,AAAA' } };
    const out = forReview('calculatorResults', row);
    expect(out).not.toHaveProperty('inputValues');
    expect(out).toMatchObject({ band: 'optimise', notes: 'Note' });
  });
  it('leaves other calculator results and tables unchanged', () => {
    const other = { id: 'y', calculatorType: 'bmi', inputValues: { w: 70 } };
    expect(forReview('calculatorResults', other)).toBe(other);
    expect(forReview('vitalSigns', other)).toBe(other);
  });
});
