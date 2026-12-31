/**
 * Translation check link (owner, 30 Dec 2026): an approved correction
 * replaces exactly its line in the condition and sickle cell handouts, an
 * unapproved one changes nothing, and a language drops "Have a fluent speaker
 * check this before use." only when every line its handout prints is checked.
 * Fictional patients only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import { getModule } from '../registry';
import { adult, planFor } from './fixtures';
import { buildConditionHandout, conditionHandoutTables, conditionTranslationChecked, medicineLine } from '../condition/handout';
import { CONDITION_TEXT, SHARED_TEXT, conditionTextFor, sharedTextFor } from '../condition/handoutText';
import { FLUENT_SPEAKER_CHECK } from '../../../wounds/sickleUlcer/draft';
import { HANDOUT_TEXT, handoutTextFor, sickleTranslationChecked } from '../../../wounds/sickleUlcer/handout';
import { EMPTY_SNAPSHOT, pairLines, setTranslationChecks, type CheckTick } from '../../../translation-check/checks';
import { DFU_MODULE_ID } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';

const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const dfu: EncounterAnswers = {
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate',
  'core.caprini': ['malignancy', 'patient_confined_bed'], 'core.intake': 'normal',
  [D('care_setting')]: 'admitted', [D('antibiotic_allergy')]: 'none', [D('bleeding_risk')]: ['none'],
  [D('platelets')]: 250, [D('creatinine')]: 80,
  [D('recent_antibiotics')]: 'no', [D('mrsa_risk')]: 'no', [D('pseudomonas_risk')]: 'no',
  [D('diabetes_type')]: 'type_2', [D('side')]: 'right', [D('region')]: 'forefoot', [D('ulcer_depth')]: 'fat',
};
const plan = () => planFor(getModule(DFU_MODULE_ID)!, 'wound_review', dfu, adult()).plan;
const build = (language: 'en' | 'pcm' | 'ig' | 'yo' | 'ha') => buildConditionHandout({ moduleId: DFU_MODULE_ID, language, plan: plan(), cups: 8, dosesConfirmed: false })!;

const tickAll = (language: 'pcm' | 'ig' | 'yo' | 'ha', tables: Array<{ prefix: string; english: unknown; translated: unknown }>): CheckTick[] =>
  tables.flatMap(t => pairLines(t.prefix, t.english, t.translated).map(l => ({ key: l.key, language, english: l.english, shown: l.translated })));

afterEach(() => setTranslationChecks(EMPTY_SNAPSHOT, false));

describe('translation checks in the handouts', () => {
  it('unchecked: every translation carries the fluent-speaker note; English never does', () => {
    expect(build('en').notes).not.toContain(FLUENT_SPEAKER_CHECK);
    for (const l of ['pcm', 'ig', 'yo', 'ha'] as const) expect(build(l).notes).toContain(FLUENT_SPEAKER_CHECK);
  });

  it('every line ticked: the note goes for that language and handout only', () => {
    setTranslationChecks({ ticks: tickAll('ig', conditionHandoutTables('dfu', 'ig')), approved: [], fetchedAt: null }, false);
    expect(conditionTranslationChecked('dfu', 'ig')).toBe(true);
    expect(build('ig').notes).not.toContain(FLUENT_SPEAKER_CHECK);
    expect(build('yo').notes).toContain(FLUENT_SPEAKER_CHECK);
    expect(conditionTranslationChecked('burns', 'ig')).toBe(false);
  });

  it('one line missing keeps the note', () => {
    const ticks = tickAll('ha', conditionHandoutTables('dfu', 'ha'));
    setTranslationChecks({ ticks: ticks.filter(t => t.key !== 'condition.dfu.care.0'), approved: [], fetchedAt: null }, false);
    expect(build('ha').notes).toContain(FLUENT_SPEAKER_CHECK);
  });

  it('a tick made against different English or different text is stale', () => {
    const ticks = tickAll('pcm', conditionHandoutTables('dfu', 'pcm')).map(t => (t.key === 'condition.dfu.what' ? { ...t, english: 'An older English line' } : t));
    setTranslationChecks({ ticks, approved: [], fetchedAt: null }, false);
    expect(conditionTranslationChecked('dfu', 'pcm')).toBe(false);
  });

  it('an approved correction replaces exactly its line, on screen and in the PDF text', () => {
    const fixed = 'Corrected line in test wording';
    setTranslationChecks({
      ticks: [], fetchedAt: null,
      approved: [{ key: 'condition.dfu.what', language: 'yo', english: CONDITION_TEXT.dfu.en.what, text: fixed, at: '2026-12-31T10:00:00Z' }],
    }, false);
    expect(conditionTextFor('dfu', 'yo').what).toBe(fixed);
    expect(conditionTextFor('dfu', 'yo').title).toBe(CONDITION_TEXT.dfu.yo.title);
    expect(conditionTextFor('dfu', 'ig').what).toBe(CONDITION_TEXT.dfu.ig.what);
    expect(JSON.stringify(build('yo'))).toContain(fixed);
    expect(JSON.stringify(build('ig'))).not.toContain(fixed);
    expect(JSON.stringify(build('en'))).not.toContain(fixed);
  });

  it('an approval against old English does not apply', () => {
    setTranslationChecks({
      ticks: [], fetchedAt: null,
      approved: [{ key: 'condition.dfu.what', language: 'yo', english: 'Some earlier English', text: 'Stale text', at: '2026-12-31T10:00:00Z' }],
    }, false);
    expect(conditionTextFor('dfu', 'yo').what).toBe(CONDITION_TEXT.dfu.yo.what);
  });

  it('shared lines (medicine routes) take approvals too', () => {
    const key = Object.keys(SHARED_TEXT.en.route)[0];
    setTranslationChecks({
      ticks: [], fetchedAt: null,
      approved: [{ key: `shared.route.${key}`, language: 'pcm', english: SHARED_TEXT.en.route[key], text: 'route test words', at: '2026-12-31T10:00:00Z' }],
    }, false);
    expect(sharedTextFor('pcm').route[key]).toBe('route test words');
    expect(medicineLine({ name: 'Medicine A', route: key, frequency: '', purpose: 'other' } as never, 'pcm', false)).toEqual(expect.any(String));
  });

  it('sickle cell handout: approvals apply and ticking all lines clears its note', () => {
    setTranslationChecks({
      ticks: tickAll('ha', [{ prefix: 'sickle', english: HANDOUT_TEXT.en, translated: HANDOUT_TEXT.ha }]), fetchedAt: null,
      approved: [{ key: 'sickle.intro', language: 'ha', english: HANDOUT_TEXT.en.intro, text: 'Intro test words', at: '2026-12-31T10:00:00Z' }],
    }, false);
    expect(handoutTextFor('ha').intro).toBe('Intro test words');
    expect(sickleTranslationChecked('ha')).toBe(true);
    expect(sickleTranslationChecked('ig')).toBe(false);
    expect(sickleTranslationChecked('en')).toBe(true);
  });
});
