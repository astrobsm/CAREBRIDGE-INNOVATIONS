/**
 * The burns assessment saves the weight it was calculated on (owner, 7 Dec
 * 2026) and the burns PDF prints it; only an assessment saved before then
 * (no weight) prints "Not recorded". Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BurnAssessment } from '../../../types';
import { assessmentWeightFields, WEIGHT_ENTERED } from '../utils/calcWeight';

const printed = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock('../../../utils/pdfTextSafe', async (orig) => {
  const real = await orig<typeof import('../../../utils/pdfTextSafe')>();
  return {
    ...real,
    createSafePDF: (...args: unknown[]) => {
      const doc = (real.createSafePDF as (...a: unknown[]) => ReturnType<typeof real.createSafePDF>)(...args);
      const text = doc.text.bind(doc);
      doc.text = ((t: string | string[], ...rest: unknown[]) => {
        printed.texts.push(...(Array.isArray(t) ? t : [t]).map(String));
        return (text as (...a: unknown[]) => unknown)(t, ...rest);
      }) as typeof doc.text;
      doc.save = (() => doc) as typeof doc.save;
      return doc;
    },
  };
});

import { generateBurnsPDFFromEntity } from '../../../utils/clinicalPdfGenerators';

const rec = { value: 58.5, source: 'Vital signs', at: '2026-12-03T08:00:00.000Z' };

describe('the weight saved with the assessment', () => {
  it('the record weight, with its source and date, while the box still holds it', () => {
    expect(assessmentWeightFields(58.5, rec)).toEqual({ weightKg: 58.5, weightSource: 'Vital signs', weightAt: '2026-12-03T08:00:00.000Z' });
  });

  it('a typed weight is saved as entered, without a date', () => {
    expect(assessmentWeightFields(61, rec)).toEqual({ weightKg: 61, weightSource: WEIGHT_ENTERED });
    expect(assessmentWeightFields('61.5', null)).toEqual({ weightKg: 61.5, weightSource: WEIGHT_ENTERED });
  });

  it('nothing saved without a usable weight (never an assumed one)', () => {
    for (const v of [undefined, null, 0, NaN, -2, '']) expect(assessmentWeightFields(v, rec)).toEqual({});
  });

  it('both burns pages save it with the assessment', () => {
    for (const f of ['src/domains/burns/pages/BurnsAssessmentPage.tsx', 'src/domains/burns/pages/EnhancedBurnsAssessmentPage.tsx']) {
      expect(readFileSync(f, 'utf8')).toMatch(/\.\.\.assessmentWeightFields\(patientWeight, weightFromRecord\),/);
    }
  });
});

const burn = (extra: Partial<BurnAssessment> = {}): BurnAssessment => ({
  id: 'burn-test-0001', patientId: 'p-test', burnType: 'thermal', mechanism: 'Hot water scald',
  timeOfInjury: new Date('2026-12-05T10:00:00Z'), tbsaPercentage: 18, burnDepth: ['superficial_partial'],
  affectedAreas: [{ bodyPart: 'Left leg', percentage: 18, depth: 'superficial_partial' }],
  parklandFormula: { fluidRequirement24h: 2106, firstHalfRate: 132, secondHalfRate: 66 },
  inhalationInjury: false, tetanusStatus: true,
  createdAt: new Date('2026-12-05T11:00:00Z'), updatedAt: new Date('2026-12-05T11:00:00Z'),
  ...extra,
} as BurnAssessment);

describe('the burns PDF prints the weight', () => {
  beforeEach(() => { printed.texts = []; });
  const weightLine = () => printed.texts[printed.texts.indexOf('Weight:') + 1];

  it('the saved weight', () => {
    generateBurnsPDFFromEntity(burn({ weightKg: 58.5, weightSource: 'Vital signs', weightAt: '2026-12-03T08:00:00.000Z' }));
    expect(printed.texts).toContain('Weight:');
    expect(weightLine()).toBe('58.5 kg');
  });

  it('a weight pulled back from the cloud as a numeric string', () => {
    generateBurnsPDFFromEntity(burn({ weightKg: '62' as unknown as number }));
    expect(weightLine()).toBe('62 kg');
  });

  it('"Not recorded" only for an older assessment without one', () => {
    generateBurnsPDFFromEntity(burn());
    expect(weightLine()).toBe('Not recorded');
    expect(printed.texts.join(' ')).not.toMatch(/\b70 kg\b/);
  });
});
