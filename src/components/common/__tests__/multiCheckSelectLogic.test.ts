import { describe, it, expect } from 'vitest';
import {
  addOther, dedupe, filterOptions, parseLegacy, removeValue, splitKnownOther, summaryText, toggleValue,
} from '../multiCheckSelectLogic';
import { ALLERGY_OPTIONS, COMORBIDITY_OPTIONS, NKDA_LABEL } from '../../../data/conditionLists';

const PEN = 'Penicillin (amoxicillin, Augmentin, Ampiclox)';
const IHD = 'Ischaemic heart disease (angina, previous heart attack)';

describe('MultiCheckSelect logic', () => {
  it('toggles a list item on and off', () => {
    const on = toggleValue([], 'Hypertension', COMORBIDITY_OPTIONS);
    expect(on).toEqual(['Hypertension']);
    expect(toggleValue(on, 'Hypertension', COMORBIDITY_OPTIONS)).toEqual([]);
    // Case-insensitive match when unticking
    expect(toggleValue(['hypertension'], 'Hypertension', COMORBIDITY_OPTIONS)).toEqual([]);
  });

  it('adds a typed item as typed, and a typed list label as the list spells it', () => {
    expect(addOther(['Hypertension'], '  Lipoma  of back ', COMORBIDITY_OPTIONS)).toEqual(['Hypertension', 'Lipoma of back']);
    expect(addOther([], 'hypertension', COMORBIDITY_OPTIONS)).toEqual(['Hypertension']);
    expect(addOther(['Hypertension'], 'HYPERTENSION', COMORBIDITY_OPTIONS)).toEqual(['Hypertension']);
    expect(addOther(['Hypertension'], '   ', COMORBIDITY_OPTIONS)).toEqual(['Hypertension']);
  });

  it('NKDA is exclusive: ticking it clears the others, ticking another clears it', () => {
    const some = [PEN, 'Latex', 'Peanut — typed'];
    expect(toggleValue(some, NKDA_LABEL, ALLERGY_OPTIONS)).toEqual([NKDA_LABEL]);
    expect(toggleValue([NKDA_LABEL], 'Latex', ALLERGY_OPTIONS)).toEqual(['Latex']);
    expect(addOther([NKDA_LABEL], 'Rocephin rash', ALLERGY_OPTIONS)).toEqual(['Rocephin rash']);
    expect(addOther([PEN], 'no known drug allergies (nkda)', ALLERGY_OPTIONS)).toEqual([NKDA_LABEL]);
  });

  it('removes an item', () => {
    expect(removeValue(['A', 'B'], 'a')).toEqual(['B']);
  });

  it('parses a legacy comma string into list items and "other" items', () => {
    const v = parseLegacy('Hypertension, diabetes, Asthma', COMORBIDITY_OPTIONS);
    expect(v).toEqual(['Hypertension', 'diabetes', 'Asthma']);
    expect(splitKnownOther(v, COMORBIDITY_OPTIONS)).toEqual({ known: ['Hypertension', 'Asthma'], other: ['diabetes'] });
  });

  it('keeps list labels that contain commas whole, only as whole items', () => {
    expect(parseLegacy(`${PEN}, Latex`, ALLERGY_OPTIONS)).toEqual([PEN, 'Latex']);
    expect(parseLegacy(`Asthma, ${IHD}, gout`, COMORBIDITY_OPTIONS)).toEqual([IHD, 'Asthma', 'Gout']);
    // A label inside a longer typed phrase is not pulled out of it.
    expect(parseLegacy('NSAID-sensitive asthma', COMORBIDITY_OPTIONS)).toEqual(['NSAID-sensitive asthma']);
  });

  it('parses arrays and the patient record Comorbidity objects', () => {
    expect(parseLegacy(['hypertension', ' Asthma ', 'Asthma'], COMORBIDITY_OPTIONS)).toEqual(['Hypertension', 'Asthma']);
    expect(parseLegacy([{ condition: 'Heart failure', currentlyManaged: true }, { condition: 'Stroke/CVA' }], COMORBIDITY_OPTIONS))
      .toEqual(['Heart failure', 'Stroke/CVA']);
    expect(parseLegacy(undefined, COMORBIDITY_OPTIONS)).toEqual([]);
    expect(parseLegacy('', COMORBIDITY_OPTIONS)).toEqual([]);
  });

  it('round-trips a value through a comma-joined string (discharge and registration keep a string)', () => {
    const v = [IHD, 'Hypertension', 'Lipoma'];
    expect(parseLegacy(v.join(', '), COMORBIDITY_OPTIONS).sort()).toEqual([...v].sort());
  });

  it('filters by label or group, and summarises', () => {
    const r = filterOptions(COMORBIDITY_OPTIONS, 'sickle');
    expect(r.map(o => o.id)).toEqual(['scd_ss', 'scd_sc', 'sickle_trait']);
    expect(filterOptions(COMORBIDITY_OPTIONS, 'kidney', g => (g === 'renal' ? 'Kidney' : g)).map(o => o.id)).toContain('nephrotic');
    expect(summaryText([], 'Select…')).toBe('Select…');
    expect(summaryText(['A', 'B'], 'x')).toBe('A, B');
    expect(summaryText(['A', 'B', 'C', 'D'], 'x')).toBe('4 selected');
    expect(dedupe(['a', 'A ', 'b'])).toEqual(['a', 'b']);
  });
});
