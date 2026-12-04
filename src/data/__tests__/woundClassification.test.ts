// @vitest-environment node
/**
 * Wound classification: Acute or Chronic first, then the wound type for that
 * choice, used by every module that classifies a wound. Guards the lists, the
 * reading of older stored values, the codes the decision rules depend on, and
 * that each module is actually wired to it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  ACUTE_WOUND_TYPES, CHRONIC_WOUND_TYPES, aetiologyCodeOf, allWoundTypes, chronicityOf,
  legacyWoundType, woundClassLabel, woundTypeInfo, woundTypesFor,
} from '../woundClassification';
import { npwtWoundTypeFor } from '../../domains/npwt/types';
import { applyDerived } from '../../domains/clinical/services/templateEngine';
import {
  WOUND_ASSESSMENT, WOUND_CHRONICITY_FIELD, WOUND_TYPE_FIELDS, OTHER_WOUND_TYPE, deriveWoundAetiology,
} from '../../domains/clinical/procedureReview/core/wound';
import { answersFromMonitoredWound } from '../../domains/clinical/procedureReview/woundLink';
import { visibleOptions } from '../../domains/clinical/clerking/engine';
import { EXAM_SECTIONS } from '../../domains/clinical/clerking/examination';

const flat = (groups: { options: string[] }[]) => groups.flatMap(g => g.options);
const CODES = ['traumatic', 'surgical', 'burn', 'pressure', 'venous', 'arterial', 'mixed', 'diabetic', 'infective', 'malignant', 'radiation', 'atypical'];

describe('wound type lists', () => {
  it('has no label twice, within or across the two lists (case-insensitive)', () => {
    const all = allWoundTypes().map(s => s.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
  });

  it('gives every listed type its own chronicity and a rule code', () => {
    for (const t of flat(ACUTE_WOUND_TYPES)) {
      expect(chronicityOf(t), t).toBe('acute');
      expect(CODES, t).toContain(aetiologyCodeOf(t));
    }
    for (const t of flat(CHRONIC_WOUND_TYPES)) {
      expect(chronicityOf(t), t).toBe('chronic');
      expect(CODES, t).toContain(aetiologyCodeOf(t));
      expect(woundTypeInfo(t)?.group, t).toBeTruthy();
    }
  });

  it('includes the examples the clinic asked for', () => {
    const acute = flat(ACUTE_WOUND_TYPES);
    const chronic = flat(CHRONIC_WOUND_TYPES);
    expect(acute).toEqual(expect.arrayContaining(['Crush injury', 'Avulsion injury', 'Laceration']));
    expect(chronic).toEqual(expect.arrayContaining([
      'Diabetic foot ulcer — neuropathic', 'Post-traumatic venous ulcer', 'Sickle cell leg ulcer',
      'Pressure injury — stage 1', 'Pressure injury — stage 2', 'Pressure injury — stage 3',
      'Pressure injury — stage 4', 'Pressure injury — unstageable', 'Deep tissue pressure injury',
    ]));
    const groups = CHRONIC_WOUND_TYPES.map(g => g.label);
    expect(groups).toContain('Neoplastic');
    expect(groups.some(g => /^Neuropathic/.test(g))).toBe(true);
    expect(CHRONIC_WOUND_TYPES.find(g => g.label === 'Neoplastic')!.options.length).toBeGreaterThan(3);
  });

  it('woundTypesFor returns only the chosen chronicity, and nothing before a choice', () => {
    expect(flat(woundTypesFor('acute')).every(t => chronicityOf(t) === 'acute')).toBe(true);
    expect(flat(woundTypesFor('chronic')).every(t => chronicityOf(t) === 'chronic')).toBe(true);
    expect(woundTypesFor('')).toEqual([]);
    expect(woundTypesFor(undefined)).toEqual([]);
  });

  it('maps the types the rules care about to the right code', () => {
    expect(aetiologyCodeOf('Diabetic foot ulcer — neuropathic')).toBe('diabetic');
    expect(aetiologyCodeOf('Post-traumatic venous ulcer')).toBe('venous');
    expect(aetiologyCodeOf('Mixed arterial–venous ulcer')).toBe('mixed');
    expect(aetiologyCodeOf("Marjolin's ulcer")).toBe('malignant');
    expect(aetiologyCodeOf('Leprosy (Hansen’s) neuropathic ulcer')).toBe('pressure');
    expect(aetiologyCodeOf('Surgical site infection')).toBe('infective');
    // Free text falls back by chronicity.
    expect(aetiologyCodeOf('Something unusual', 'chronic')).toBe('atypical');
    expect(aetiologyCodeOf('Something unusual', 'acute')).toBe('traumatic');
  });
});

describe('older stored values', () => {
  it('reads the previous lists and codes as acute or chronic', () => {
    expect(chronicityOf('Pressure Injury')).toBe('chronic');
    expect(chronicityOf('Traumatic Wound')).toBe('acute');
    expect(chronicityOf('diabetic_ulcer')).toBe('chronic');
    expect(chronicityOf('Surgical Wound')).toBe('acute');
    expect(chronicityOf('venous')).toBe('chronic');
    expect(chronicityOf('acute_traumatic')).toBe('acute');
    expect(chronicityOf('a wound typed by hand')).toBeNull();
    expect(chronicityOf('')).toBeNull();
    expect(chronicityOf(undefined)).toBeNull();
  });

  it('labels a class and type, reading the class from the type when it is missing', () => {
    expect(woundClassLabel('chronic', 'Sickle cell leg ulcer')).toBe('Chronic · Sickle cell leg ulcer');
    expect(woundClassLabel(undefined, 'Crush injury')).toBe('Acute · Crush injury');
    expect(woundClassLabel(undefined, 'hand-typed')).toBe('hand-typed');
  });
});

describe('legacyWoundType (the app-wide WoundType enum)', () => {
  it('maps every code to a valid enum value', () => {
    const valid = ['surgical', 'traumatic', 'pressure_ulcer', 'diabetic_ulcer', 'venous_ulcer', 'arterial_ulcer', 'burn', 'other'];
    for (const c of CODES) expect(valid).toContain(legacyWoundType(c as never));
    expect(legacyWoundType('diabetic')).toBe('diabetic_ulcer');
    expect(legacyWoundType('mixed')).toBe('venous_ulcer');
    expect(legacyWoundType('malignant')).toBe('other');
    expect(legacyWoundType(aetiologyCodeOf('Crush injury', 'acute'))).toBe('traumatic');
  });
});

describe('npwtWoundTypeFor', () => {
  it('maps a classified wound to a valid NPWT wound type', () => {
    expect(npwtWoundTypeFor('Crush injury', 'acute')).toBe('acute_traumatic');
    expect(npwtWoundTypeFor('Wound dehiscence', 'acute')).toBe('surgical_dehiscence');
    expect(npwtWoundTypeFor('Fasciotomy wound', 'acute')).toBe('post_operative');
    expect(npwtWoundTypeFor('Pressure injury — stage 4', 'chronic')).toBe('pressure_ulcer');
    expect(npwtWoundTypeFor('Diabetic foot — infected', 'chronic')).toBe('diabetic_ulcer');
    expect(npwtWoundTypeFor('Post-traumatic venous ulcer', 'chronic')).toBe('venous_ulcer');
    expect(npwtWoundTypeFor('Mixed arterial–venous ulcer', 'chronic')).toBe('venous_ulcer');
    expect(npwtWoundTypeFor('Arterial (ischaemic) ulcer', 'chronic')).toBe('arterial_ulcer');
    expect(npwtWoundTypeFor('Flame burn', 'acute')).toBe('burn_wound');
    expect(npwtWoundTypeFor('Sickle cell leg ulcer', 'chronic')).toBe('chronic_wound');
    expect(npwtWoundTypeFor('Chronic non-healing traumatic wound', 'chronic')).toBe('chronic_wound');
    expect(npwtWoundTypeFor('Abscess', 'acute')).toBe('other');
    expect(npwtWoundTypeFor('Something typed', 'chronic')).toBe('chronic_wound');
  });
});

describe('procedure review: wound classification fields', () => {
  const ids = WOUND_ASSESSMENT.fields.map(f => f.id);

  it('asks Acute / Chronic, then a type list for each, before the aetiology the rules read', () => {
    const at = (id: string) => ids.indexOf(id);
    expect(at(WOUND_CHRONICITY_FIELD)).toBeGreaterThanOrEqual(0);
    expect(at(WOUND_CHRONICITY_FIELD)).toBeLessThan(at(WOUND_TYPE_FIELDS.acute));
    expect(at(WOUND_TYPE_FIELDS.chronic)).toBeLessThan(at('core.wound_aetiology'));
    const acute = WOUND_ASSESSMENT.fields.find(f => f.id === WOUND_TYPE_FIELDS.acute)!;
    const chronic = WOUND_ASSESSMENT.fields.find(f => f.id === WOUND_TYPE_FIELDS.chronic)!;
    expect(acute.showWhen).toEqual({ field: WOUND_CHRONICITY_FIELD, equals: ['acute'] });
    expect(chronic.showWhen).toEqual({ field: WOUND_CHRONICITY_FIELD, equals: ['chronic'] });
    expect(acute.options!.map(o => o.value)).toEqual([...flat(ACUTE_WOUND_TYPES), OTHER_WOUND_TYPE]);
    expect(chronic.options!.map(o => o.value)).toEqual([...flat(CHRONIC_WOUND_TYPES), OTHER_WOUND_TYPE]);
  });

  it('keeps the aetiology codes the rules match on', () => {
    const aet = WOUND_ASSESSMENT.fields.find(f => f.id === 'core.wound_aetiology')!;
    expect(aet.options!.map(o => o.value).sort()).toEqual([...CODES].sort());
  });

  it('derives the aetiology from the type of the chosen chronicity only', () => {
    expect(deriveWoundAetiology({ [WOUND_CHRONICITY_FIELD]: 'chronic', [WOUND_TYPE_FIELDS.chronic]: 'Post-traumatic venous ulcer' })).toBe('venous');
    // The acute answer left behind after switching to chronic is ignored.
    expect(deriveWoundAetiology({ [WOUND_CHRONICITY_FIELD]: 'chronic', [WOUND_TYPE_FIELDS.acute]: 'Crush injury' })).toBeUndefined();
    expect(deriveWoundAetiology({ [WOUND_CHRONICITY_FIELD]: 'acute', [WOUND_TYPE_FIELDS.acute]: OTHER_WOUND_TYPE })).toBeUndefined();
    expect(deriveWoundAetiology({})).toBeUndefined();
  });
});

describe('applyDerived (template engine)', () => {
  const fields = WOUND_ASSESSMENT.fields;
  const set = (prev: Record<string, unknown>, patch: Record<string, unknown>) =>
    applyDerived(fields, prev as never, { ...prev, ...patch } as never);

  it('fills an empty derived field and follows the source while untouched', () => {
    let a = set({}, { [WOUND_CHRONICITY_FIELD]: 'chronic' });
    expect(a['core.wound_aetiology']).toBeUndefined();
    a = set(a, { [WOUND_TYPE_FIELDS.chronic]: 'Diabetic foot ulcer — ischaemic' });
    expect(a['core.wound_aetiology']).toBe('diabetic');
    a = set(a, { [WOUND_TYPE_FIELDS.chronic]: 'Venous leg ulcer' });
    expect(a['core.wound_aetiology']).toBe('venous');
  });

  it('never overwrites a value the clinician chose', () => {
    let a = set({ [WOUND_CHRONICITY_FIELD]: 'chronic', [WOUND_TYPE_FIELDS.chronic]: 'Venous leg ulcer', 'core.wound_aetiology': 'venous' }, { 'core.wound_aetiology': 'mixed' });
    a = set(a, { [WOUND_TYPE_FIELDS.chronic]: 'Sickle cell leg ulcer' });
    expect(a['core.wound_aetiology']).toBe('mixed');
    // An older review with an aetiology and no classification keeps it.
    const old = set({ 'core.wound_aetiology': 'pressure' }, { [WOUND_CHRONICITY_FIELD]: 'acute' });
    expect(set(old, { [WOUND_TYPE_FIELDS.acute]: 'Crush injury' })['core.wound_aetiology']).toBe('pressure');
  });

  it('clears a derived value when its source goes', () => {
    let a = set({}, { [WOUND_CHRONICITY_FIELD]: 'acute', [WOUND_TYPE_FIELDS.acute]: 'Crush injury' });
    expect(a['core.wound_aetiology']).toBe('traumatic');
    a = set(a, { [WOUND_CHRONICITY_FIELD]: 'chronic' });
    expect(a['core.wound_aetiology']).toBeNull();
  });

  it('is a no-op for fields without derive', () => {
    const prev = { x: 1 };
    const next = { x: 2 };
    expect(applyDerived([{ id: 'x', label: 'x', kind: 'number' }], prev, next)).toBe(next);
  });
});

describe('Monitor classification pulled into a review', () => {
  it('fills only what the review has not answered', () => {
    expect(answersFromMonitoredWound({ woundChronicity: 'chronic', woundType: 'Sickle cell leg ulcer' })).toEqual({
      [WOUND_CHRONICITY_FIELD]: 'chronic', [WOUND_TYPE_FIELDS.chronic]: 'Sickle cell leg ulcer', 'core.wound_aetiology': 'atypical',
    });
    expect(answersFromMonitoredWound({ woundType: 'Crush injury' }, { 'core.wound_aetiology': 'burn' })).toEqual({
      [WOUND_CHRONICITY_FIELD]: 'acute', [WOUND_TYPE_FIELDS.acute]: 'Crush injury',
    });
    // An older free wording gives the chronicity only.
    expect(answersFromMonitoredWound({ woundType: 'Pressure Injury' })).toEqual({ [WOUND_CHRONICITY_FIELD]: 'chronic' });
    // The review says otherwise: nothing is pulled.
    expect(answersFromMonitoredWound({ woundType: 'Crush injury' }, { [WOUND_CHRONICITY_FIELD]: 'chronic' })).toEqual({});
    expect(answersFromMonitoredWound({ woundType: 'typed by hand' })).toEqual({});
  });
});

describe('clerking examination: aetiology offered by chronicity', () => {
  const qs = EXAM_SECTIONS.local_wound.questions;
  const aet = qs.find(q => q.id === 'wound_aetiology')!;

  it('asks the classification first', () => {
    expect(qs.findIndex(q => q.id === 'wound_chronicity')).toBeLessThan(qs.findIndex(q => q.id === 'wound_aetiology'));
    expect(qs.find(q => q.id === 'wound_chronicity')!.options).toEqual(['Acute', 'Chronic', 'Not examined']);
  });

  it('keeps every label the differentials match on', () => {
    for (const l of ['Venous', 'Arterial', 'Mixed arterial–venous', 'Diabetic neuropathic', 'Diabetic neuro-ischaemic', 'Malignant', 'Pressure', 'Traumatic', 'Surgical', 'Burn', 'Sickle cell', 'Unknown']) {
      expect(aet.options).toContain(l);
    }
  });

  it('offers only that kind of cause once acute or chronic is chosen', () => {
    expect(visibleOptions(aet, {})).toEqual(aet.options);
    expect(visibleOptions(aet, { wound_chronicity: 'Not examined' })).toEqual(aet.options);
    const acute = visibleOptions(aet, { wound_chronicity: 'Acute' });
    expect(acute).toEqual(expect.arrayContaining(['Traumatic', 'Burn', 'Surgical', 'Unknown', 'Not examined']));
    expect(acute).not.toContain('Venous');
    const chronic = visibleOptions(aet, { wound_chronicity: 'Chronic' });
    expect(chronic).toEqual(expect.arrayContaining(['Venous', 'Diabetic neuropathic', 'Sickle cell', 'Malignant', 'Pressure']));
    expect(chronic).not.toContain('Traumatic');
    // Every option offered by a narrowed list is a real option.
    for (const o of [...acute, ...chronic]) expect(aet.options).toContain(o);
  });

  it('never hides the saved answer', () => {
    expect(visibleOptions(aet, { wound_chronicity: 'Acute', wound_aetiology: 'Venous' })).toContain('Venous');
  });
});

describe('wiring: every wound-classifying module uses the shared classification', () => {
  const ROOT = process.cwd();
  const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
  const PICKER = [
    // The Wound Monitor's registration fields (shared by "Register wound" and the batch flow).
    'src/domains/wounds/components/NewWoundFields.tsx',
    'src/domains/wounds/public-tool/components/WoundForm.tsx',
    'src/domains/clinical/pages/EnhancedFollowUpPage.tsx',
    'src/domains/npwt/pages/NPWTPage.tsx',
    'src/domains/calculators/pages/calculators/WoundMealPlanCalculator.tsx',
  ];
  const RULE_ENGINES = [
    'src/domains/clinical/procedureReview/core/wound.ts',
    'src/domains/clinical/clerking/examination.ts',
    'src/domains/npwt/types/index.ts',
  ];

  it.each(PICKER)('%s uses WoundClassificationPicker', file => {
    expect(read(file)).toMatch(/import WoundClassificationPicker from '[./]+\/components\/common\/WoundClassificationPicker'/);
    expect(read(file)).toMatch(/<WoundClassificationPicker\b/);
  });

  it.each(RULE_ENGINES)('%s reads the classification module', file => {
    expect(read(file)).toMatch(/from '[./]+\/data\/woundClassification'/);
  });

  it('the Wound Monitor no longer offers the old cause list', () => {
    const src = read('src/domains/wounds/pages/WoundProgressMonitorPage.tsx');
    expect(src).not.toMatch(/WOUND_ETIOLOGIES/);
    expect(src).toMatch(/woundChronicity/);
  });
});
