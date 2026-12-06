import { describe, it, expect } from 'vitest';
import { mergeRequestParts, tidyClinicalInfo } from '../labRequestGroups';

const CASE = 'SCALP TUMOR WAS EXCISED AND THE RESIDUAL WOUND IS BEING PLANNED FOR SKIN GRAFTING';

describe('clinical information on a combined request form', () => {
  it('the owner\'s form (6 Dec 2026): the case once, then the reasons grouped', () => {
    const m = mergeRequestParts([
      { priority: 'routine', tests: [{ name: 'Full Blood Count (FBC)' }], clinicalInfo: `Full Blood Count — Assess haemoglobin and platelet count for surgical bleeding risk — ${CASE}` },
      { priority: 'routine', tests: [{ name: 'Coagulation Profile (PT/INR/APTT)' }], clinicalInfo: `Coagulation Profile — Required for major surgery — ${CASE}` },
      { priority: 'routine', tests: [{ name: 'Serum Electrolytes' }], clinicalInfo: `Serum Electrolytes — Required for major surgery — ${CASE}` },
      { priority: 'routine', tests: [{ name: 'Renal Function Tests' }], clinicalInfo: `Renal Function Tests — Required for major surgery — ${CASE}` },
      { priority: 'routine', tests: [{ name: 'Blood Group' }], clinicalInfo: 'Pre-operative work-up: Extensive Skin Grafting' },
    ]);
    expect(m.clinicalInfo!.split('\n')).toEqual([
      `${CASE}; Pre-operative work-up: Extensive Skin Grafting`,
      'Reasons for the tests: Full Blood Count — Assess haemoglobin and platelet count for surgical bleeding risk; '
        + 'Coagulation Profile, Serum Electrolytes, Renal Function Tests — Required for major surgery',
    ]);
    expect(m.clinicalInfo!.split(CASE)).toHaveLength(2);
  });

  it('plain hyphens as separators are understood too', () => {
    expect(tidyClinicalInfo([
      { tests: [{ name: 'Full Blood Count (FBC)' }], clinicalInfo: 'Full Blood Count - Bleeding risk - Burns 30%' },
      { tests: [{ name: 'Urea' }], clinicalInfo: 'Urea - Bleeding risk - Burns 30%' },
    ])).toBe('Burns 30%\nReasons for the tests: Full Blood Count, Urea — Bleeding risk');
  });

  it('one test: one reason, labelled in the singular', () => {
    expect(tidyClinicalInfo([{ tests: [{ name: 'HbA1c' }], clinicalInfo: 'HbA1c — Diabetic — For flap surgery' }]))
      .toBe('For flap surgery\nReason for the test: HbA1c — Diabetic');
  });

  it('notes that do not start with a test name are kept as written, once; a note inside a longer one is dropped', () => {
    expect(tidyClinicalInfo([
      { tests: [{ name: 'FBC' }], clinicalInfo: 'Pre-op' },
      { tests: [{ name: 'Urea' }], clinicalInfo: 'pre-op' },
      { tests: [{ name: 'Glucose' }], clinicalInfo: 'Known diabetic - on insulin' },
      { tests: [{ name: 'X' }], clinicalInfo: 'Known diabetic' },
    ])).toBe('Pre-op; Known diabetic - on insulin');
    expect(tidyClinicalInfo([{ tests: [], clinicalInfo: '  ' }])).toBeUndefined();
  });

  it('"Test — case" with no separate reason keeps the case as a note', () => {
    expect(tidyClinicalInfo([{ tests: [{ name: 'Full Blood Count' }], clinicalInfo: `Full Blood Count — ${CASE}` }])).toBe(CASE);
  });
});
