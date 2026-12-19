/**
 * Smart clerking: complaint-tailored questions, answer-driven follow-ups,
 * patient-level questions asked once, combination sections and ordering
 * (clerking/smart.ts, profiles.ts, combinations.ts).
 */
import { describe, it, expect } from 'vitest';
import { COMPLAINTS, COMPLAINT_BY_ID } from '../clerking/complaints';
import { MODULES } from '../clerking/modules';
import { DIFFERENTIALS } from '../clerking/differentials';
import type { ClerkingData, ComplaintEntry, Question } from '../clerking/types';
import {
  aiPayload, completeness, emptyClerking, generateNarrative, questionsForComplaint, rankDifferentials, redFlags, sharedSections, valuesForKey,
} from '../clerking/engine';
import {
  applyTailor, isPatientLevel, isVisible, orderQuestions, setComboDismissed, setSharedAnswer, sharedAnswers, sharedQuestionsFor, showIfTargets, syncShared, visibleOptions,
} from '../clerking/smart';
import {
  ANSWER_IMPLIES, COMPLAINT_PROFILE_KEYS, COMPLAINT_TAILOR, OPTION_ALIASES, PATIENT_LEVEL_IDS, PROFILES, SHARED_GROUPS, SYSTEM_PROFILE_KEYS, profileFor, profileKeysFor,
} from '../clerking/profiles';
import { COMBINATIONS, activeCombinations } from '../clerking/combinations';
import { clerkingFacts } from '../clerking/summary';
import { FIELDS_SYSTEM_PROMPT, validateFields } from '../clerkingPlan/aiFields';

const ALL_QUESTIONS = new Map<string, Question>(Object.values(MODULES).flatMap(m => m.questions.map(q => [q.id, q] as [string, Question])));
const entry = (complaintId: string, answers: ComplaintEntry['answers'] = {}, uid = complaintId): ComplaintEntry =>
  ({ uid, complaintId, label: COMPLAINT_BY_ID[complaintId]?.label ?? complaintId, duration: { value: 2, unit: 'weeks' }, answers });
const flat = (e: Pick<ComplaintEntry, 'complaintId' | 'answers'>, shared: 'include' | 'exclude' = 'exclude') =>
  questionsForComplaint(e, { shared }).flatMap(m => m.questions);
const q = (e: Pick<ComplaintEntry, 'complaintId' | 'answers'>, id: string) => flat(e, 'include').find(x => x.id === id);
const baseIds = (complaintId: string) => new Set(['general', ...(COMPLAINT_BY_ID[complaintId]?.modules ?? [])].flatMap(m => MODULES[m]?.questions.map(x => x.id) ?? []));
const withData = (complaints: ComplaintEntry[]): ClerkingData => ({ ...emptyClerking(), complaints });

describe('engine: tailoring', () => {
  const base: Question = { id: 'x', label: 'X', type: 'multiselect', options: ['A', 'B', 'None', 'Unknown'], redFlags: ['A'] };
  it('replaces, adds (before None / Unknown) and removes options; changes the label and hint; keeps red flags', () => {
    expect(applyTailor(base, { options: ['C', 'D'] }).options).toEqual(['C', 'D']);
    expect(applyTailor(base, { addOptions: ['C'] }).options).toEqual(['A', 'B', 'C', 'None', 'Unknown']);
    expect(applyTailor(base, { removeOptions: ['B'] }).options).toEqual(['A', 'None', 'Unknown']);
    const t = applyTailor(base, { label: 'Y', hint: 'h', redFlags: ['B'] });
    expect([t.label, t.hint, t.redFlags]).toEqual(['Y', 'h', ['A', 'B']]);
    expect(base.options).toEqual(['A', 'B', 'None', 'Unknown']); // the shared module is never changed
  });
  it('a saved answer outside the tailored list is still offered', () => {
    const t = applyTailor(base, { options: ['C'] });
    expect(visibleOptions(t, { x: ['A'] })).toEqual(['C', 'A']);
    expect(visibleOptions(t, {})).toEqual(['C']);
  });
  it('a hidden question is not asked, unless it already holds an answer', () => {
    expect(q(entry('pressure_sore'), 'timing')).toBeUndefined();
    expect(q(entry('pressure_sore', { timing: 'Constant' }), 'timing')?.id).toBe('timing');
  });
  it('a saved pressure-sore site from before tailoring still shows in its dropdown', () => {
    const site = q(entry('pressure_sore'), 'wound_site')!;
    expect(visibleOptions(site, { wound_site: 'Lower back / sacrum' })).toContain('Lower back / sacrum');
  });
});

describe('engine: showIf variants', () => {
  const mk = (showIf: Question['showIf']): Question => ({ id: 'f', label: 'F', type: 'text', showIf });
  it('in: any answer of a multi-answer', () => {
    expect(isVisible(mk({ q: 'p', in: ['B'] }), { p: ['A', 'B'] })).toBe(true);
    expect(isVisible(mk({ q: 'p', in: ['B'] }), { p: ['A'] })).toBe(false);
  });
  it('notIn: answered with something else; unanswered stays hidden', () => {
    const f = mk({ q: 'p', notIn: ['None', 'Unknown'] });
    expect(isVisible(f, { p: ['None'] })).toBe(false);
    expect(isVisible(f, { p: ['Unknown'] })).toBe(false);
    expect(isVisible(f, { p: ['None', 'Honey'] })).toBe(true);
    expect(isVisible(f, {})).toBe(false);
  });
  it('gte / lte on numeric (and numeric-text) answers; answered-at-all; anyOf', () => {
    expect(isVisible(mk({ q: 'p', gte: 7 }), { p: '8' })).toBe(true);
    expect(isVisible(mk({ q: 'p', gte: 7 }), { p: '6' })).toBe(false);
    expect(isVisible(mk({ q: 'p', lte: 2 }), { p: 1 })).toBe(true);
    expect(isVisible(mk({ q: 'p' }), { p: 'anything' })).toBe(true);
    expect(isVisible(mk({ q: 'p' }), {})).toBe(false);
    const any = mk({ anyOf: [{ q: 'a', in: ['Yes'] }, { q: 'b', in: ['Yes'] }] });
    expect(isVisible(any, { b: 'Yes' })).toBe(true);
    expect(isVisible(any, { a: 'No', b: 'No' })).toBe(false);
  });
  it('response to treatment only when a treatment was given', () => {
    const resp = q(entry('pressure_sore'), 'response_to_treatment')!;
    expect(isVisible(resp, { treatment_so_far: ['None'] })).toBe(false);
    expect(isVisible(resp, { treatment_so_far: ['Unknown'] })).toBe(false);
    expect(isVisible(resp, { treatment_so_far: ['Regular turning'] })).toBe(true); // a tailored option
  });
  it('follow-ups: biopsy → detail; long-standing scar or rolled edge → Marjolin biopsy; pain ≥ 7 → analgesia; discharge → amount', () => {
    const e = entry('chronic_ulcer');
    expect(isVisible(q(e, 'wound_biopsy_detail')!, { wound_previous_biopsy: 'Yes — malignant' })).toBe(true);
    expect(isVisible(q(e, 'wound_biopsy_detail')!, { wound_previous_biopsy: 'No' })).toBe(false);
    const marjolin = q(e, 'wound_marjolin_biopsy')!;
    expect(isVisible(marjolin, { wound_on_scar: 'Yes' })).toBe(true);
    expect(isVisible(marjolin, { wound_heaped_edge: 'Yes' })).toBe(true);
    expect(isVisible(marjolin, { wound_on_scar: 'No', wound_heaped_edge: 'No' })).toBe(false);
    expect(marjolin.hint).toMatch(/Marjolin|cancer/);
    expect(isVisible(q(e, 'pain_analgesia')!, { pain_score: '8' })).toBe(true);
    expect(isVisible(q(e, 'pain_analgesia')!, { pain_score: '3' })).toBe(false);
    const g = entry('gangrene');
    expect(isVisible(q(g, 'wound_discharge_amount')!, { wound_discharge: 'Purulent (pus)' })).toBe(true);
    expect(isVisible(q(g, 'wound_discharge_amount')!, { wound_discharge: 'None' })).toBe(false);
    // Not asked twice: a chronic ulcer asks the amount in the wound history (TIMERS).
    expect(q(e, 'wound_discharge_amount')).toBeUndefined();
    expect(q(e, 'wh_exudate')).toBeDefined();
  });
  it('sickle cell yes → crises, hydroxyurea, transfusion; diabetes → treatment', () => {
    const shared = sharedQuestionsFor([entry('leg_ulcer')]);
    const sickle = shared.filter(x => x.id.startsWith('wound_sickle_'));
    expect(sickle.map(x => x.id)).toEqual(expect.arrayContaining(['wound_sickle_crises', 'wound_sickle_hydroxyurea', 'wound_sickle_transfusion']));
    for (const f of sickle) { expect(isVisible(f, { wound_contact_sickle: 'Yes' })).toBe(true); expect(isVisible(f, { wound_contact_sickle: 'No' })).toBe(false); }
    const meds = shared.find(x => x.id === 'wh_diabetes_meds')!;
    expect(isVisible(meds, { wh_glucose: 'HbA1c over 9% / sugars high' })).toBe(true);
    expect(isVisible(meds, { wh_glucose: 'Not diabetic' })).toBe(false);
  });
});

describe('engine: ordering', () => {
  it('key questions first, each follow-up straight after its question', () => {
    const qs: Question[] = [
      { id: 'a', label: 'a', type: 'text' }, { id: 'b', label: 'b', type: 'text' }, { id: 'c', label: 'c', type: 'text', showIf: { q: 'a' } }, { id: 'd', label: 'd', type: 'text' },
    ];
    expect(orderQuestions(qs, ['d']).map(x => x.id)).toEqual(['d', 'a', 'c', 'b']);
  });
  it('a pressure sore asks the site first, the diabetic foot asks pain and discharge early, and every follow-up follows its parent', () => {
    const wound = questionsForComplaint(entry('pressure_sore')).find(m => m.id === 'wound_ulcer')!;
    expect(wound.questions[0].id).toBe('wound_site');
    const ids = questionsForComplaint(entry('gangrene')).find(m => m.id === 'wound_ulcer')!.questions.map(x => x.id);
    expect(ids.indexOf('wound_discharge_amount')).toBe(ids.indexOf('wound_discharge') + 1);
    const foot = questionsForComplaint(entry('foot_ulcer')).find(m => m.id === 'wound_ulcer')!.questions.map(x => x.id);
    // Each wound's side, stage and phase straight after the sites (owner request 19 Dec 2026).
    expect(foot.slice(0, 4)).toEqual(['wound_site', 'wound_sites_detail', 'wound_pain', 'wound_discharge']);
    const burn = questionsForComplaint(entry('burn')).find(m => m.id === 'burn')!.questions.map(x => x.id);
    expect(burn.slice(0, 3)).toEqual(['burn_mechanism', 'burn_time', 'burn_enclosed']);
  });
});

describe('engine: patient-level questions are asked once', () => {
  it('they leave the complaint cards and appear once in the shared section', () => {
    const complaints = [entry('leg_ulcer', {}, '1'), entry('pressure_sore', {}, '2')];
    for (const c of complaints) expect(flat(c).some(x => x.id === 'wound_contact_sickle' || x.id === 'wh_nutrition')).toBe(false);
    const shared = sharedQuestionsFor(complaints).map(x => x.id);
    expect(shared.filter(id => id === 'wound_contact_sickle')).toHaveLength(1);
    expect(shared).toContain('wh_nutrition');
    expect(shared).toContain('pi_carer');
  });
  it('an answer is written to every complaint; adding a complaint inherits it; removing one keeps it', () => {
    let complaints = setSharedAnswer([entry('leg_ulcer', {}, '1'), entry('pressure_sore', {}, '2')], 'wound_contact_sickle', 'Yes');
    expect(complaints.every(c => c.answers.wound_contact_sickle === 'Yes')).toBe(true);
    complaints = syncShared([...complaints, entry('burn_wound_old', {}, '3')]);
    expect(complaints[2].answers.wound_contact_sickle).toBe('Yes');
    complaints = setSharedAnswer(complaints, 'wound_contact_sickle', undefined);
    expect(complaints.some(c => 'wound_contact_sickle' in c.answers)).toBe(false);
  });
  it('an old record with the answer on one complaint only loads it for all (migrate on read), and the rules still read it', () => {
    const old = [entry('leg_ulcer', {}, '1'), entry('pressure_sore', { wound_contact_sickle: 'Yes', wh_nutrition: 'Eating less than half of usual' }, '2')];
    expect(sharedAnswers(old)).toMatchObject({ wound_contact_sickle: 'Yes', wh_nutrition: 'Eating less than half of usual' });
    const d = withData(old);
    expect(valuesForKey('c.wound_contact_sickle', d, {})).toEqual(['Yes']);
    const narrative = generateNarrative({ ctx: {}, data: d });
    expect(narrative.match(/Sickle cell disease: Yes/g)).toHaveLength(1);
    expect(narrative).toMatch(/About the patient/);
  });
  it('a "Yes" wins over "Unknown" when old complaints disagree', () => {
    expect(sharedAnswers([entry('leg_ulcer', { wound_contact_sickle: 'Unknown' }), entry('pressure_sore', { wound_contact_sickle: 'Yes' })]).wound_contact_sickle).toBe('Yes');
  });
  it('tetanus is asked once across a laceration and a burn, and the generic question answers through the precise one for the rules', () => {
    const complaints = [entry('acute_wound', {}, '1'), entry('burn', {}, '2')];
    const tet = sharedQuestionsFor(complaints).filter(x => /tetanus/.test(x.id));
    expect(tet).toHaveLength(1);
    const answered = setSharedAnswer(complaints, tet[0].id, 'Incomplete / last dose over 10 years ago');
    expect(answered.every(c => c.answers.lac_tetanus === 'Incomplete / last dose over 10 years ago' && c.answers.ab_tetanus === 'Incomplete / last dose over 10 years ago')).toBe(true);
    expect(valuesForKey('c.injury_tetanus', withData(answered), {})).toEqual(['No']);
    expect(valuesForKey('c.burn_tetanus', withData(answered), {})).toEqual(['No']);
  });
  it('the AI payload sends shared answers once, not inside each complaint', () => {
    const complaints = setSharedAnswer([entry('leg_ulcer', { wound_site: 'Shin (front of the leg)' }, '1'), entry('pressure_sore', {}, '2')], 'wound_contact_sickle', 'Yes');
    const p = aiPayload(withData(complaints), {});
    expect(p.complaints.every(c => !('wound_contact_sickle' in c.answers))).toBe(true);
    expect(p.shared_answers).toMatchObject({ wound_contact_sickle: 'Yes' });
  });
  it('the prose summary states patient-level answers once', () => {
    const complaints = setSharedAnswer([entry('leg_ulcer', {}, '1'), entry('pressure_sore', {}, '2')], 'wh_nutrition', 'Eating less than half of usual');
    const f = clerkingFacts({ ctx: {}, data: withData(complaints) });
    expect(f.complaints.every(c => !c.features.some(x => /eating/i.test(x)))).toBe(true);
    expect((f.patientFactors ?? []).filter(x => /eating/i.test(x))).toHaveLength(1);
  });
});

describe('engine: combination sections', () => {
  const ids = (complaints: ComplaintEntry[], vitals?: Record<string, unknown>) => activeCombinations(complaints, { vitals }).map(c => c.rule.id);
  it('fire with the right complaints, and stay silent otherwise', () => {
    expect(ids([entry('leg_ulcer'), entry('fever')])).toContain('wound_sepsis');
    expect(ids([entry('leg_ulcer')])).not.toContain('wound_sepsis');
    expect(ids([entry('leg_ulcer')], { temperature: 38.6 })).toContain('wound_sepsis');
    expect(ids([entry('burn'), entry('hoarseness')])).toContain('burn_inhalation');
    expect(ids([entry('burn', { burn_enclosed: 'Yes' })])).toContain('burn_inhalation');
    expect(ids([entry('burn')])).not.toContain('burn_inhalation');
    expect(ids([entry('leg_ulcer'), entry('leg_swelling')])).toContain('venous_lymphatic');
    expect(ids([entry('foot_ulcer'), entry('fever')])).toEqual(expect.arrayContaining(['diabetic_foot_deep', 'wound_sepsis']));
    expect(ids([entry('neck_lump'), entry('weight_loss')])).toContain('lump_malignancy');
    expect(ids([entry('neck_lump')])).not.toContain('lump_malignancy');
    expect(ids([entry('acute_wound', { injury_numbness: 'Yes' })])).toContain('nerve_tendon');
    expect(ids([entry('pressure_sore', { wh_nutrition: 'Eating less than half of usual' })])).toContain('wound_nutrition');
    expect(ids([entry('pressure_sore', { pi_spasticity: 'Yes' })])).toContain('spinal_neurology');
    expect(ids([entry('pressure_sore', { pi_spasticity: 'No' })])).not.toContain('spinal_neurology');
    expect(ids([entry('abdominal_pain'), entry('vomiting'), entry('abdominal_swelling')])).toContain('bowel_obstruction');
    expect(ids([entry('abdominal_pain'), entry('vomiting')])).not.toContain('bowel_obstruction');
    expect(ids([entry('chest_pain'), entry('breathlessness')])).toContain('chest_pain_breathless');
    expect(ids([entry('chest_pain')])).toEqual([]);
  });
  it('says why it is shown, and can be dismissed and restored', () => {
    const complaints = [entry('pressure_sore', {}, '1'), entry('fever', {}, '2')];
    const c = activeCombinations(complaints).find(x => x.rule.id === 'wound_sepsis')!;
    expect(c.because).toBe('Pressure sore / bed sore + Fever');
    const dismissed = setComboDismissed(complaints, 'wound_sepsis', true);
    expect(dismissed.every(e => e.dismissedCombos?.includes('wound_sepsis'))).toBe(true);
    expect(activeCombinations(dismissed).find(x => x.rule.id === 'wound_sepsis')!.dismissed).toBe(true);
    expect(sharedSections(dismissed).find(s => s.id === 'combo:wound_sepsis')!.dismissed).toBe(true);
    expect(activeCombinations(setComboDismissed(dismissed, 'wound_sepsis', false)).find(x => x.rule.id === 'wound_sepsis')!.dismissed).toBe(false);
  });
  it('a section with answers stays even when the combination no longer applies (answers are never dropped)', () => {
    const c = activeCombinations([entry('pressure_sore', { cx_ws_rigors: 'Yes' })]).find(x => x.rule.id === 'wound_sepsis')!;
    expect(c.applies).toBe(false);
    expect(c.because).toBe('answered earlier');
  });
  it('red flags, completeness and the narrative include the combination section', () => {
    const complaints = setSharedAnswer([entry('pressure_sore', {}, '1'), entry('fever', {}, '2')], 'cx_ws_confusion', 'Yes');
    const d = withData(complaints);
    expect(redFlags(d, {}).some(f => /New confusion or drowsiness: Yes/.test(f.text))).toBe(true);
    expect(completeness(d, {}).some(i => i.section === 'Infection and sepsis screen')).toBe(true);
    expect(generateNarrative({ ctx: {}, data: d })).toMatch(/Infection and sepsis screen \(Pressure sore \/ bed sore \+ Fever\):\n {2}• New confusion or drowsiness: Yes/);
  });
});

describe('content: tailored complaints', () => {
  it('pressure sore: pressure-point sites, no eating / coughing / sitting forward / claudication', () => {
    const e = entry('pressure_sore');
    const site = q(e, 'wound_site')!;
    expect(site.options).toEqual(expect.arrayContaining(['Sacrum', 'Coccyx', 'Ischial tuberosity (sitting bone)', 'Greater trochanter (side of the hip)', 'Heel', 'Occiput (back of the head)']));
    expect(site.options).not.toContain('Hand (palm)');
    const agg = q(e, 'aggravating')!.options!;
    for (const no of ['Eating', 'Coughing / straining', 'Lying flat', 'Exertion', 'Stress']) expect(agg).not.toContain(no);
    expect(agg).toEqual(expect.arrayContaining(['Lying on the sore', 'Sliding down the bed / shearing', 'Moisture / incontinence']));
    const rel = q(e, 'relieving')!.options!;
    expect(rel).not.toContain('Sitting forward');
    expect(rel).toEqual(expect.arrayContaining(['Offloading / turning', 'Pressure-relieving mattress / cushion']));
    expect(q(e, 'pain_claudication')).toBeUndefined();
    expect(q(e, 'pain_site')).toBeUndefined();
  });
  it('a sacral site still counts as "Lower back / sacrum" for the pressure-ulcer rule', () => {
    const d = withData([entry('pressure_sore', { wound_site: 'Sacrum', wound_start: 'Over a pressure area (bed sore)' })]);
    expect(valuesForKey('c.wound_site', d, {})).toEqual(['Sacrum', 'Lower back / sacrum']);
    const r = rankDifferentials(d, {}).find(x => x.rule.id === 'pressure_ulcer')!;
    expect(r.reasons.length).toBeGreaterThan(0);
  });
  it('leg and foot ulcers keep claudication; venous ulcer sites are the gaiter area; diabetic foot regions', () => {
    expect(q(entry('leg_ulcer'), 'pain_claudication')).toBeDefined();
    expect(q(entry('foot_ulcer'), 'pain_claudication')).toBeDefined();
    expect(q(entry('leg_ulcer'), 'wound_site')!.options).toContain('Gaiter area — inner ankle (medial malleolus)');
    expect(q(entry('foot_ulcer'), 'wound_site')!.options).toEqual(expect.arrayContaining(['Big toe', 'Ball of the foot (under the metatarsal heads)', 'Heel']));
    // A chronic ulcer asks claudication only once the ulcer is on the leg or foot.
    const claud = q(entry('chronic_ulcer'), 'pain_claudication')!;
    expect(isVisible(claud, { wound_site: 'Leg (shin / calf)' })).toBe(true);
    expect(isVisible(claud, { wound_site: 'Lower back / sacrum' })).toBe(false);
  });
  it('burns: mechanism first with flame / scald / chemical / electrical; no generic precipitant or eating; old burns ask the original burn type', () => {
    const e = entry('burn');
    expect(q(e, 'precipitant')).toBeUndefined();
    expect(q(e, 'burn_mechanism')!.options).toEqual(expect.arrayContaining(['Flame', 'Scald (hot liquid)', 'Chemical — acid', 'Electrical — low voltage']));
    expect(q(e, 'aggravating')!.options).not.toContain('Eating');
    const late = q(entry('burn_contracture'), 'precipitant')!;
    expect(late.label).toBe('Type of the original burn');
    expect(late.options).toEqual(expect.arrayContaining(['Flame', 'Scald (hot liquid)', 'Chemical', 'Electrical']));
  });
  it('chest pain keeps exertion, lying flat and sitting forward', () => {
    const e = entry('chest_pain');
    expect(q(e, 'aggravating')!.options).toEqual(expect.arrayContaining(['Exertion', 'Lying flat']));
    expect(q(e, 'relieving')!.options).toEqual(expect.arrayContaining(['Sitting forward', 'Rest']));
    expect(q(e, 'pain_claudication')).toBeUndefined();
  });
  it('site lists follow the complaint: hand zones, face subunits, neck regions, breast quadrants, keloid sites', () => {
    expect(q(entry('hand_injury'), 'pain_site')!.options).toContain('Fingertip / pulp');
    expect(q(entry('face_lump'), 'lump_site')!.options).toContain('In front of the ear (parotid)');
    expect(q(entry('thyroid'), 'lump_site')!.options).toContain('Midline — moves on swallowing (thyroid / thyroglossal)');
    // A neck lump asks "Where in the neck" in its own module, so the generic site is not asked twice; the rules still read "Neck".
    expect(q(entry('neck_lump'), 'lump_site')).toBeUndefined();
    expect(valuesForKey('c.lump_site', withData([entry('neck_lump', { nl_site: 'Midline' })]), {})).toEqual(['Neck']);
    expect(q(entry('breast_lump'), 'breast_quadrant')!.options).toContain('Upper outer quadrant');
    expect(q(entry('ugly_scar'), 'scar_site')!.options).toEqual(expect.arrayContaining(['Ear lobe', 'Front of the chest (presternal)']));
    // A keloid asks its site, symptoms, treatment and recurrence once, in the keloid template.
    expect(q(entry('keloid'), 'scar_site')).toBeUndefined();
    expect(q(entry('keloid'), 'kel_site')).toBeDefined();
    expect(q(entry('keloid'), 'scar_previous_treatment')).toBeUndefined();
  });
  it('tetanus only for open wounds, burns, bites and chronic wounds — not closed swellings or closed injuries', () => {
    const tetanus = (id: string) => sharedQuestionsFor([entry(id)]).some(x => /tetanus/.test(x.id));
    for (const id of ['acute_wound', 'burn', 'animal_bite', 'pressure_sore', 'leg_ulcer']) expect(tetanus(id), id).toBe(true);
    for (const id of ['lump', 'keloid', 'knee_injury', 'closed_finger_injury', 'chest_pain']) expect(tetanus(id), id).toBe(false);
  });
  it('a lump that cannot be a hernia is not asked about reducibility; a groin lump is', () => {
    expect(q(entry('face_lump'), 'lump_cough_impulse')).toBeUndefined();
    expect(q(entry('groin_lump'), 'lump_cough_impulse')).toBeDefined();
  });
});

describe('content: integrity of the tailoring', () => {
  it('every profile, system and complaint key is real, and every complaint has a profile beyond the default', () => {
    const bad: string[] = [];
    for (const [id, keys] of Object.entries(COMPLAINT_PROFILE_KEYS)) {
      if (!COMPLAINT_BY_ID[id]) bad.push(`COMPLAINT_PROFILE_KEYS: no complaint ${id}`);
      for (const k of keys) if (!PROFILES[k]) bad.push(`${id}: no profile ${k}`);
    }
    for (const [sys, keys] of Object.entries(SYSTEM_PROFILE_KEYS)) for (const k of keys) if (!PROFILES[k]) bad.push(`${sys}: no profile ${k}`);
    for (const id of Object.keys(COMPLAINT_TAILOR)) if (!COMPLAINT_BY_ID[id]) bad.push(`COMPLAINT_TAILOR: no complaint ${id}`);
    for (const c of COMPLAINTS) if (profileKeysFor(c).length < 2) bad.push(`${c.id} (${c.system}) has no profile`);
    expect(bad).toEqual([]);
  });
  it('every tailored question exists; options are tailored only on questions with options; showIf targets exist in the complaint', () => {
    const bad: string[] = [];
    const layers = [...Object.entries(PROFILES), ...Object.entries(COMPLAINT_TAILOR)];
    for (const [name, p] of layers) for (const [qid, tl] of Object.entries(p.tailor ?? {})) {
      const base = ALL_QUESTIONS.get(qid);
      if (!base) { bad.push(`${name}: no question ${qid}`); continue; }
      if ((tl.options || tl.addOptions || tl.removeOptions) && !base.options) bad.push(`${name}: ${qid} has no options to tailor`);
    }
    for (const c of COMPLAINTS) {
      const ids = baseIds(c.id);
      const profile = profileFor(c);
      for (const [qid, tl] of Object.entries(profile.tailor)) {
        if (!ids.has(qid)) continue;
        for (const target of showIfTargets(tl.showIf)) if (!ids.has(target)) bad.push(`${c.id}: ${qid} shows on ${target}, not in this complaint`);
      }
      for (const qq of flat(entry(c.id), 'include')) for (const target of showIfTargets(qq.showIf)) if (!ids.has(target) && !ALL_QUESTIONS.has(target)) bad.push(`${c.id}: ${qq.id} → ${target}`);
    }
    expect(bad).toEqual([]);
  });
  it('patient-level ids, shared groups, implications and aliases point at real questions and options', () => {
    const bad: string[] = [];
    for (const id of PATIENT_LEVEL_IDS) if (!ALL_QUESTIONS.has(id)) bad.push(`patient-level: no question ${id}`);
    for (const g of SHARED_GROUPS) for (const id of g) if (!ALL_QUESTIONS.has(id)) bad.push(`group: no question ${id}`);
    for (const [target, imps] of Object.entries(ANSWER_IMPLIES)) {
      const tq = ALL_QUESTIONS.get(target);
      if (!tq) { bad.push(`implies: no target ${target}`); continue; }
      for (const imp of imps) {
        const from = ALL_QUESTIONS.get(imp.from);
        if (!from) { bad.push(`implies: no source ${imp.from}`); continue; }
        if (imp.when !== 'any') for (const w of imp.when) if (!from.options?.includes(w)) bad.push(`implies: ${imp.from} has no option ${w}`);
        if (!tq.options?.includes(imp.value)) bad.push(`implies: ${target} has no option ${imp.value}`);
      }
    }
    for (const [qid, map] of Object.entries(OPTION_ALIASES)) {
      const base = ALL_QUESTIONS.get(qid);
      if (!base) { bad.push(`alias: no question ${qid}`); continue; }
      for (const v of new Set(Object.values(map))) if (!base.options?.includes(v)) bad.push(`alias: ${qid} has no option ${v}`);
    }
    // A patient-level follow-up must open on a patient-level question (both are asked in the shared section).
    for (const qq of ALL_QUESTIONS.values()) if (isPatientLevel(qq)) for (const t of showIfTargets(qq.showIf)) if (!isPatientLevel({ id: t })) bad.push(`${qq.id} (patient-level) opens on ${t}`);
    expect(bad).toEqual([]);
  });
  it('combination sections: unique ids that never collide with a module, red flags are options, showIf inside the section', () => {
    const bad: string[] = [];
    const seen = new Set<string>();
    for (const r of COMBINATIONS) for (const qq of r.module.questions) {
      if (!qq.id.startsWith('cx_')) bad.push(`${r.id}: ${qq.id} does not start with cx_`);
      if (seen.has(qq.id) || ALL_QUESTIONS.has(qq.id)) bad.push(`${r.id}: duplicate id ${qq.id}`);
      seen.add(qq.id);
      for (const f of qq.redFlags ?? []) if (!qq.options?.includes(f)) bad.push(`${r.id}: ${qq.id} red flag ${f} is not an option`);
      for (const t of showIfTargets(qq.showIf)) if (!r.module.questions.some(x => x.id === t)) bad.push(`${r.id}: ${qq.id} → ${t}`);
    }
    expect(bad).toEqual([]);
  });

  /**
   * The safety net for the differentials: no complaint may hide a question,
   * or an option, that one of its own linked rules matches on — unless a
   * tailored option stands for it (OPTION_ALIASES) or another visible
   * question implies it (ANSWER_IMPLIES).
   */
  // Reviewed exceptions: an injury's onset is always sudden and is not asked; the mechanism and time since injury record it.
  const ACCEPTED_HIDDEN = new Set(['finger_injury:onset']);
  it('no complaint hides a question or option that its linked differential rules need', () => {
    const bad: string[] = [];
    for (const c of COMPLAINTS) {
      const ids = baseIds(c.id);
      const shown = new Map(flat(entry(c.id), 'include').map(x => [x.id, x]));
      for (const ruleId of c.differentials ?? []) {
        const rule = DIFFERENTIALS[ruleId];
        if (!rule) continue;
        for (const s of [...rule.supports, ...(rule.against ?? [])]) {
          if (!s.key.startsWith('c.')) continue;
          const qid = s.key.slice(2);
          if (!ids.has(qid)) continue;
          const shownQ = shown.get(qid);
          if (!shownQ) {
            if ((ANSWER_IMPLIES[qid] ?? []).some(i => shown.has(i.from)) || ACCEPTED_HIDDEN.has(`${c.id}:${qid}`)) continue;
            bad.push(`${c.id} hides ${qid} (rule ${ruleId})`); continue;
          }
          if (shownQ.type === 'number') continue;
          for (const v of s.any) {
            if (/^(>=|<=|[<>])\d/.test(v)) continue;
            const offered = shownQ.options ?? [];
            const alias = OPTION_ALIASES[qid] ?? {};
            if (offered.includes(v) || offered.some(o => alias[o] === v)) continue;
            bad.push(`${c.id}: ${qid} no longer offers "${v}" (rule ${ruleId})`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('Claude-drafted fields for a condition with no template', () => {
  it('the prompt asks for tailored options, showIf follow-ups and red flags first', () => {
    expect(FIELDS_SYSTEM_PROMPT).toMatch(/tailored to the condition/);
    expect(FIELDS_SYSTEM_PROMPT).toMatch(/notIn/);
    expect(FIELDS_SYSTEM_PROMPT).toMatch(/red-flag questions first/);
  });
  it('accepts notIn / gte follow-ups and prefixes their target', () => {
    const v = validateFields(JSON.stringify({ modules: [{ id: 'history', title: 'History', questions: [
      { id: 'treated', label: 'Treated', type: 'select', options: ['None', 'Cream', 'Unknown'] },
      { id: 'response', label: 'Response', type: 'select', options: ['Better', 'Worse'], showIf: { q: 'treated', notIn: ['None', 'Unknown'] } },
      { id: 'score', label: 'Score', type: 'number' },
      { id: 'relief', label: 'Relief', type: 'text', showIf: { q: 'score', gte: 7 } },
    ] }] }), 'Rare thing');
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const [m] = v.value;
    expect(m.questions[1].showIf).toEqual({ q: 'ai_rare_thing_treated', notIn: ['None', 'Unknown'] });
    expect(m.questions[3].showIf).toEqual({ q: 'ai_rare_thing_score', gte: 7 });
    expect(validateFields(JSON.stringify({ modules: [{ id: 'h', title: 'H', questions: [
      { id: 'a', label: 'A', type: 'select', options: ['x', 'y'] }, { id: 'b', label: 'B', type: 'text', showIf: { q: 'a' } },
    ] }] }), 'X').ok).toBe(false);
  });
});
