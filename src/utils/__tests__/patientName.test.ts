import { describe, it, expect } from 'vitest';
import { patientFullName } from '../patientName';

describe('patientFullName', () => {
  it('first, middle, surname: the same patient reads the same everywhere', () => {
    expect(patientFullName({ firstName: 'Maria', middleName: 'Ezinne', lastName: 'Nnadi' })).toBe('Maria Ezinne Nnadi');
  });

  it('leaves out a missing or blank middle name', () => {
    expect(patientFullName({ firstName: 'Maria', lastName: 'Nnadi' })).toBe('Maria Nnadi');
    expect(patientFullName({ firstName: 'Maria', middleName: '  ', lastName: 'Nnadi' })).toBe('Maria Nnadi');
    expect(patientFullName({ firstName: 'Maria', middleName: null, lastName: 'Nnadi' })).toBe('Maria Nnadi');
  });

  it('tidies stray spaces', () => {
    expect(patientFullName({ firstName: ' Maria ', middleName: 'Ezinne  Ada', lastName: 'Nnadi ' })).toBe('Maria Ezinne Ada Nnadi');
  });

  it('falls back when there is no patient or no name', () => {
    expect(patientFullName(undefined)).toBe('');
    expect(patientFullName(null, 'Unknown')).toBe('Unknown');
    expect(patientFullName({ firstName: '', lastName: '' }, 'Unknown')).toBe('Unknown');
    expect(patientFullName({ lastName: 'Nnadi' })).toBe('Nnadi');
  });
});
