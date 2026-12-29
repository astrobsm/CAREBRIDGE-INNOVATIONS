/**
 * The wound-monitor photo on the scan queue (Stage C): the context carried in
 * the job's return path, the check on Claude's reply, and the form-filling
 * rule (moved unchanged from the monitor page). Pure; fictional values.
 */
import { describe, it, expect } from 'vitest';
import {
  changedByReading, fillEmptyFromReading, fillFromReading, formAfterReading, normaliseWoundReading, parseWoundScanPath,
  suggestionText, withWoundScanContext, woundReadingText, woundScanReturnPath,
} from '../services/woundPhotoScan';
import type { AiWoundAssessment } from '../services/aiWoundMeasurement';

const reading: AiWoundAssessment = {
  healing_stage: 'proliferative',
  wound_bed: { granulation_pct: 70, slough_pct: 20, necrotic_pct: 0, epithelialization_pct: 10 },
  edges: 'attached',
  exudate: 'moderate',
  exudate_type: 'serous',
  surrounding_skin: 'erythematous',
  signs_of_infection: ['periwound erythema'],
  color_assessment: 'red granulation with yellow slough',
  observations: 'Test observation.',
  confidence: 0.7,
};

describe('return path', () => {
  it('builds the path enqueueScan fills in, and reads it back', () => {
    const p = woundScanReturnPath({ woundId: 'w-test-1' });
    expect(p).toBe('/wound-monitor?wound=w-test-1&scanJob=:jobId');
    const filled = p.replace(':jobId', 'job-1');
    expect(parseWoundScanPath(filled)).toEqual({ woundId: 'w-test-1', jobId: 'job-1', assessmentId: null, calibration: null });
  });

  it('carries the assessment saved before the reading, and the calibration, keeping the job id', () => {
    const base = woundScanReturnPath({ woundId: 'w-test-1', jobId: 'job-1' });
    const withCal = withWoundScanContext(base, { calibration: 'green_marker' });
    const linked = withWoundScanContext(withCal, { assessmentId: 'a-test-9' });
    expect(parseWoundScanPath(linked)).toEqual({ woundId: 'w-test-1', jobId: 'job-1', assessmentId: 'a-test-9', calibration: 'green_marker' });
  });

  it('an edited assessment is linked from the start', () => {
    expect(parseWoundScanPath(woundScanReturnPath({ woundId: 'w', assessmentId: 'a' })).assessmentId).toBe('a');
  });

  it('a path that is not a wound path is left alone', () => {
    expect(withWoundScanContext('/patients/x?scanJob=j', { assessmentId: 'a' })).toBe('/patients/x?scanJob=j');
    expect(parseWoundScanPath(null)).toEqual({ woundId: null, jobId: null, assessmentId: null, calibration: null });
  });
});

describe("Claude's reply", () => {
  it('not an object is an error (a counted attempt, not a silent empty reading)', () => {
    for (const bad of [null, 'text', 42, [1, 2]]) expect(() => normaliseWoundReading(bad)).toThrow(/No wound assessment came back/);
  });
  it('keeps the reply and drops non-text infection signs', () => {
    const ai = normaliseWoundReading({ ...reading, signs_of_infection: ['warmth', 3, '', null] });
    expect(ai.signs_of_infection).toEqual(['warmth']);
    expect(ai.healing_stage).toBe('proliferative');
    expect(normaliseWoundReading({ healing_stage: 'x', signs_of_infection: 'pus' }).signs_of_infection).toEqual([]);
  });
  it('as text for the tray and the Scanned documents section', () => {
    const t = woundReadingText(reading);
    expect(t).toMatch(/Healing stage: proliferative/);
    expect(t).toMatch(/granulation 70%, slough 20%/);
    expect(t).toMatch(/Possible infection: periwound erythema/);
    expect(t).not.toMatch(/area|cm/); // the size is never taken from the reading
  });
});

describe('filling the form (the rule the monitor always used)', () => {
  const tissue = { granulation: 70, slough: 20, necrotic: 0, epithelial: 10 };

  it('a fresh measurement: tissue split and stage replaced, the clinical fields filled', () => {
    const prev = { areaCm2: 12.3, granulationPct: 50, sloughPct: 50, necroticPct: 0, epithelialPct: 0 };
    const next = fillFromReading(prev, reading, tissue);
    expect(next).toMatchObject({
      areaCm2: 12.3, // never from the reading
      granulationPct: 70, sloughPct: 20, epithelialPct: 10, healingStage: 'proliferative',
      exudateAmount: 'moderate', exudateType: 'serous', periWoundCondition: 'erythematous', infectionSigns: ['Erythema'],
    });
    expect(next.clinicalDescription).toMatch(/^Wound bed: red granulation/);
    expect(changedByReading(prev, next)).toEqual(expect.arrayContaining(['Granulation %', 'Slough %', 'Healing stage', 'Exudate amount', 'Signs of infection']));
    expect(changedByReading(prev, next)).not.toContain('Necrotic %');
  });

  it('what is already in the clinical fields is kept', () => {
    const prev = { exudateAmount: 'light' as const, clinicalDescription: 'Typed by the clinician.', periWoundCondition: 'healthy', infectionSigns: [] as string[] };
    const next = fillFromReading(prev, reading, null);
    expect(next).toMatchObject({ exudateAmount: 'light', clinicalDescription: 'Typed by the clinician.', periWoundCondition: 'healthy', infectionSigns: [] });
    expect(next.granulationPct).toBeUndefined(); // no tissue split given: not touched
  });

  it('a reading with nothing to match leaves the fields unset rather than guessed', () => {
    const next = fillFromReading({}, { exudate: 'unclear', exudate_type: 'unclear' }, null);
    expect(next.exudateAmount).toBeUndefined();
    expect(next.exudateType).toBeUndefined();
    expect(next.infectionSigns).toBeUndefined();
  });
});

describe('a reading that arrives after the assessment was saved', () => {
  const tissue = { granulation: 70, slough: 20, necrotic: 0, epithelial: 10 };
  // A saved assessment (fictional): tissue split and stage recorded, exudate type and periwound left empty.
  const saved = {
    areaCm2: 8.4, granulationPct: 60, sloughPct: 30, necroticPct: 0, epithelialPct: 10,
    healingStage: 'inflammatory', exudateAmount: 'light' as const, clinicalDescription: 'Saved description.',
  };

  it('never replaces a saved value: the tissue split and the stage stay as saved', () => {
    const { next } = fillEmptyFromReading(saved, reading, tissue);
    expect(next).toMatchObject({ areaCm2: 8.4, granulationPct: 60, sloughPct: 30, necroticPct: 0, epithelialPct: 10, healingStage: 'inflammatory', exudateAmount: 'light', clinicalDescription: 'Saved description.' });
  });

  it('fills the fields that are empty on the saved assessment', () => {
    const { next } = fillEmptyFromReading(saved, reading, tissue);
    expect(next).toMatchObject({ exudateType: 'serous', periWoundCondition: 'erythematous', infectionSigns: ['Erythema'] });
    expect(changedByReading(saved, next)).toEqual(['Exudate type', 'Periwound skin', 'Signs of infection']);
  });

  it('shows what it suggested for the fields it did not fill, to apply by hand', () => {
    const { suggestions } = fillEmptyFromReading(saved, reading, tissue);
    const text = suggestions.map(suggestionText);
    expect(text).toContain('Assisted suggestion: granulation 70% — kept your saved 60%');
    expect(text).toContain('Assisted suggestion: slough 20% — kept your saved 30%');
    expect(text).toContain('Assisted suggestion: healing stage proliferative — kept your saved inflammatory');
    expect(text).toContain('Assisted suggestion: exudate amount moderate — kept your saved light');
    expect(suggestions.map(s => s.field)).toContain('clinicalDescription');
    // Same value as saved, or a field it filled: no suggestion.
    expect(suggestions.map(s => s.field)).not.toContain('necroticPct');
    expect(suggestions.map(s => s.field)).not.toContain('epithelialPct');
    expect(suggestions.map(s => s.field)).not.toContain('exudateType');
  });

  it('the tissue split is one answer: filled only when all four are empty', () => {
    const partly = fillEmptyFromReading({ granulationPct: 60 }, reading, tissue).next;
    expect(partly.granulationPct).toBe(60);
    expect(partly.sloughPct).toBeUndefined();
    const empty = fillEmptyFromReading({ areaCm2: 3 }, reading, tissue).next;
    expect(empty).toMatchObject({ granulationPct: 70, sloughPct: 20, necroticPct: 0, epithelialPct: 10, healingStage: 'proliferative' });
  });

  it('blank text is empty; an empty list and "no odour" are saved answers', () => {
    const r = fillEmptyFromReading({ periWoundCondition: '  ', infectionSigns: [], odor: false }, { ...reading, exudate: 'foul smelling' }, null);
    expect(r.next.periWoundCondition).toBe('erythematous');
    expect(r.next.infectionSigns).toEqual([]);
    expect(r.next.odor).toBe(false);
    expect(r.suggestions.map(suggestionText)).toEqual(expect.arrayContaining([
      'Assisted suggestion: signs of infection Erythema — kept your saved none',
      'Assisted suggestion: odour odour present — kept your saved no odour',
    ]));
  });
});

describe('which rule fills the form', () => {
  const tissue = { granulation: 70, slough: 20, necrotic: 0, epithelial: 10 };
  const form = { areaCm2: 8.4, granulationPct: 60, sloughPct: 30, necroticPct: 0, epithelialPct: 10, healingStage: 'inflammatory' };

  it('before the assessment is saved (new-assessment form): the rule as before, the split and stage replaced', () => {
    const out = formAfterReading({ reviewingSaved: false, edited: false, form, ai: reading, tissue })!;
    expect(out.next).toEqual(fillFromReading(form, reading, tissue));
    expect(out.next).toMatchObject({ granulationPct: 70, sloughPct: 20, healingStage: 'proliferative' });
    expect(out.filled).toContain('Granulation %');
    expect(out.suggestions).toEqual([]);
  });

  it('before it is saved, once the clinician has typed: nothing is filled, as before', () => {
    expect(formAfterReading({ reviewingSaved: false, edited: true, form, ai: reading, tissue })).toBeNull();
  });

  it('after it was saved: saved values kept, empty ones filled, suggestions listed, even if the clinician typed first', () => {
    for (const edited of [false, true]) {
      const out = formAfterReading({ reviewingSaved: true, edited, form, ai: reading, tissue })!;
      expect(out.next).toMatchObject({ granulationPct: 60, sloughPct: 30, healingStage: 'inflammatory', exudateAmount: 'moderate' });
      expect(out.filled).not.toContain('Granulation %');
      expect(out.filled).toContain('Exudate amount');
      expect(out.suggestions.map(suggestionText)).toContain('Assisted suggestion: granulation 70% — kept your saved 60%');
    }
  });
});
