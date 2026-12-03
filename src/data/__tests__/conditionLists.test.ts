import { describe, it, expect } from 'vitest';
import {
  ALLERGY_GROUPS, ALLERGY_OPTIONS, COMORBIDITY_GROUPS, COMORBIDITY_OPTIONS, NKDA_LABEL, recogniseCondition,
} from '../conditionLists';
import { ITEM_BY_ID, prefillFromRecord, type SafetyItemId } from '../../domains/medications/safety/safetyItems';

describe('shared comorbidity and allergy lists', () => {
  it.each([['comorbidities', COMORBIDITY_OPTIONS, COMORBIDITY_GROUPS], ['allergies', ALLERGY_OPTIONS, ALLERGY_GROUPS]] as const)(
    '%s: unique ids and labels, every option in a known group, every group used',
    (_n, options, groups) => {
      expect(new Set(options.map(o => o.id)).size).toBe(options.length);
      expect(new Set(options.map(o => o.label.toLowerCase())).size).toBe(options.length);
      const gids = new Set(groups.map(g => g.id));
      for (const o of options) expect(gids.has(o.group), o.id).toBe(true);
      for (const g of groups) expect(options.some(o => o.group === g.id), g.id).toBe(true);
    },
  );

  it('every label is recognised as itself', () => {
    for (const o of [...COMORBIDITY_OPTIONS]) expect(recogniseCondition(COMORBIDITY_OPTIONS, o.label)?.id).toBe(o.id);
    for (const o of [...ALLERGY_OPTIONS]) expect(recogniseCondition(ALLERGY_OPTIONS, o.label)?.id).toBe(o.id);
  });

  it("recognises the old registration list (existing patients' comorbidities)", () => {
    const old: Record<string, string> = {
      'Hypertension': 'hypertension', 'Diabetes Mellitus Type 1': 'diabetes_t1', 'Diabetes Mellitus Type 2': 'diabetes_t2',
      'Coronary Artery Disease': 'ihd', 'Heart Failure': 'heart_failure', 'Atrial Fibrillation': 'arrhythmia',
      'Chronic Kidney Disease': 'ckd', 'COPD': 'copd', 'Asthma': 'asthma', 'Stroke/CVA': 'stroke_tia',
      'Peripheral Vascular Disease': 'pad', 'Hypothyroidism': 'thyroid', 'Hyperthyroidism': 'thyroid', 'Epilepsy': 'epilepsy',
      'Depression': 'depression', 'Anxiety': 'depression', 'Rheumatoid Arthritis': 'rheumatoid', 'Osteoarthritis': 'osteoarthritis',
      'Osteoporosis': 'osteoporosis', 'Cancer (specify)': 'active_cancer', 'HIV/AIDS': 'hiv', 'Hepatitis B': 'hepatitis_b',
      'Hepatitis C': 'hepatitis_c', 'Sickle Cell Disease': 'scd_ss', 'Peptic Ulcer Disease': 'pud', 'GERD': 'gord',
      'Liver Cirrhosis': 'chronic_liver', 'Chronic Liver Disease': 'chronic_liver', 'Dementia': 'dementia', "Parkinson's Disease": 'parkinsons',
      // and some free text
      'Diabetes': 'diabetes_t2', 'previous cancer, treated': 'cancer_remission', 'sickle cell trait': 'sickle_trait', 'HbSC': 'scd_sc',
    };
    for (const [text, id] of Object.entries(old)) expect(recogniseCondition(COMORBIDITY_OPTIONS, text)?.id, text).toBe(id);
  });

  it('NKDA is the one exclusive allergy', () => {
    expect(ALLERGY_OPTIONS.filter(o => o.exclusive).map(o => o.label)).toEqual([NKDA_LABEL]);
  });

  it('each drug-allergy label is matched by its prescribing safety item, so the safety check pre-fill still finds it', () => {
    for (const o of ALLERGY_OPTIONS.filter(x => x.safetyItem && x.safetyItem !== 'allergy_other')) {
      const item = ITEM_BY_ID[o.safetyItem as SafetyItemId];
      expect(item, o.id).toBeTruthy();
      expect(item.recordMatch?.test(o.label), `${o.label} → ${o.safetyItem}`).toBe(true);
      const pre = prefillFromRecord({ allergies: [o.label] }, { sex: 'male', ageYears: 40 });
      expect(pre[o.safetyItem as SafetyItemId]?.answer, o.label).toBe('yes');
    }
  });

  it('drug allergies without a named safety item fall to "Other drug allergy" with the label as the detail; NKDA pre-fills nothing', () => {
    for (const o of ALLERGY_OPTIONS.filter(x => x.safetyItem === 'allergy_other')) {
      const pre = prefillFromRecord({ allergies: [o.label] }, { sex: 'male', ageYears: 40 });
      expect(pre.allergy_other?.detail, o.label).toContain(o.label);
    }
    expect(prefillFromRecord({ allergies: [NKDA_LABEL] }, { sex: 'male', ageYears: 40 })).toEqual({});
  });

  it('comorbidity labels pre-fill the matching prescribing safety conditions', () => {
    const cases: Array<[string, SafetyItemId]> = [
      ['Peptic ulcer disease', 'peptic_ulcer'], ['Sickle cell disease (HbSS)', 'sickle_cell'], ['G6PD deficiency', 'g6pd'],
      ['Chronic kidney disease', 'renal'], ['Heart failure', 'heart_failure'], ['Type 2 diabetes', 'diabetes'],
      ['Epilepsy / seizures', 'epilepsy'], ['Asthma', 'asthma'], ['Chronic liver disease / cirrhosis', 'liver'],
      ['Ischaemic heart disease (angina, previous heart attack)', 'ihd'], ['On anticoagulants (warfarin, rivaroxaban, enoxaparin)', 'bleeding'],
      ['Bleeding disorder (haemophilia, von Willebrand)', 'bleeding'], ['Myasthenia gravis', 'myasthenia'],
    ];
    for (const [label, id] of cases) {
      expect(COMORBIDITY_OPTIONS.some(o => o.label === label), label).toBe(true);
      const pre = prefillFromRecord({ comorbidities: [{ condition: label, currentlyManaged: true }] }, { sex: 'male', ageYears: 40 });
      expect(pre[id]?.answer, label).toBe('yes');
    }
    // Trait is not disease.
    expect(prefillFromRecord({ comorbidities: [{ condition: 'Sickle cell trait (HbAS)', currentlyManaged: true }] }, {}).sickle_cell).toBeUndefined();
  });
});
