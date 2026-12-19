/**
 * Several wounds in one complaint (owner request 19 Dec 2026): every site,
 * then each wound's side, stage and clinical phase. Fictional answers only.
 */
import { describe, it, expect } from 'vitest';
import type { ComplaintEntry } from '../clerking/types';
import { emptyClerking, generateNarrative, isVisible, questionsForComplaint, valuesForKey } from '../clerking/engine';
import {
  DEPTH_STAGES, PRESSURE_STAGES, WAGNER_GRADES, ULCER_PHASES,
  parseWoundRow, woundRows, woundRowsForPrint, woundRowsValue, woundRowText,
} from '../clerking/woundSites';

const entry = (complaintId: string, answers: ComplaintEntry['answers'] = {}): ComplaintEntry =>
  ({ uid: complaintId, complaintId, label: complaintId, answers } as ComplaintEntry);
const question = (complaintId: string, id: string) =>
  questionsForComplaint(entry(complaintId)).flatMap(m => m.questions).find(q => q.id === id);

describe('wound rows: stored text', () => {
  it('reads back every combination, including sites and stages with commas and brackets', () => {
    const sites = ['Heel', 'Under a device (cast, splint, catheter, tubing, mask)', 'Lesser toe(s) — tip', 'Sacrum'];
    const rows = [
      { site: 'Heel', side: 'Left', stage: PRESSURE_STAGES[0], phase: 'Repair' },
      { site: 'Under a device (cast, splint, catheter, tubing, mask)', stage: PRESSURE_STAGES[1] },
      { site: 'Lesser toe(s) — tip', side: 'Right', phase: 'Indolent' },
      { site: 'Sacrum' },
    ];
    for (const r of rows) expect(parseWoundRow(woundRowText(r), sites)).toEqual(r);
    expect(woundRowText(rows[0])).toBe('Heel (left): Stage 1 — intact skin, non-blanching redness, repair phase');
  });

  it('every phase round-trips', () => {
    for (const phase of ULCER_PHASES) expect(parseWoundRow(woundRowText({ site: 'Sacrum', phase }), ['Sacrum'])?.phase).toBe(phase);
  });

  it('text naming no offered site is not read', () => {
    expect(parseWoundRow('Somewhere else: stage 2', ['Sacrum'])).toBeNull();
    expect(parseWoundRow('Sacrumless', ['Sacrum'])).toBeNull();
  });
});

describe('wound rows: the form', () => {
  it('one row per chosen site; a second wound at a site is kept, even empty', () => {
    const { rows } = woundRows(undefined, ['Sacrum', 'Heel'], ['Sacrum', 'Heel']);
    expect(rows).toEqual([{ site: 'Sacrum' }, { site: 'Heel' }]);
    const twoHeels = [{ site: 'Heel', side: 'Left' }, { site: 'Heel' }, { site: 'Sacrum' }];
    const saved = woundRowsValue(twoHeels, []);
    expect(saved).toEqual(['Heel (left)', 'Heel']);
    expect(woundRows(saved, ['Sacrum', 'Heel'], ['Sacrum', 'Heel']).rows).toEqual([{ site: 'Heel', side: 'Left' }, { site: 'Heel' }, { site: 'Sacrum' }]);
  });

  it('nothing beyond the sites saves nothing; unreadable text is kept and shown apart', () => {
    expect(woundRowsValue([{ site: 'Sacrum' }], [])).toBeUndefined();
    const r = woundRows(['Old free text'], ['Sacrum'], ['Sacrum']);
    expect(r.unread).toEqual(['Old free text']);
    expect(woundRowsValue(r.rows, r.unread)).toEqual(['Old free text']);
  });

  it('a site unticked later drops its wounds from the form and from the note', () => {
    const stored = ['Heel (left): Stage 2 — partial-thickness skin loss', 'Sacrum: Stage 3 — full-thickness skin loss (fat visible), extension phase'];
    expect(woundRows(stored, ['Sacrum'], ['Sacrum', 'Heel']).rows).toEqual([{ site: 'Sacrum', stage: PRESSURE_STAGES[2], phase: 'Extension' }]);
    expect(woundRowsForPrint(stored, { wound_site: ['Sacrum'] })).toBe(stored[1]);
    expect(woundRowsForPrint(stored, { wound_site: ['Sacrum', 'Heel'] })).toBe(stored.join('; '));
  });
});

describe('clerking questions', () => {
  it('the site takes several answers and the per-wound rows follow it, once a site is chosen', () => {
    expect(question('pressure_sore', 'wound_site')?.type).toBe('multiselect');
    const detail = question('pressure_sore', 'wound_sites_detail')!;
    expect(detail.type).toBe('wound_rows');
    expect(isVisible(detail, {})).toBe(false);
    expect(isVisible(detail, { wound_site: ['Sacrum'] })).toBe(true);
    const ids = questionsForComplaint(entry('pressure_sore')).find(m => m.id === 'wound_ulcer')!.questions.map(q => q.id);
    expect(ids.slice(0, 2)).toEqual(['wound_site', 'wound_sites_detail']);
  });

  it('the scale suits the complaint: NPIAP for pressure sores, Wagner for the diabetic foot and gangrene, depth otherwise', () => {
    expect(question('pressure_sore', 'wound_sites_detail')?.options).toEqual(PRESSURE_STAGES);
    expect(question('foot_ulcer', 'wound_sites_detail')?.options).toEqual(WAGNER_GRADES);
    expect(question('gangrene', 'wound_sites_detail')?.options).toEqual(WAGNER_GRADES);
    expect(question('leg_ulcer', 'wound_sites_detail')?.options).toEqual(DEPTH_STAGES);
    expect(question('chronic_ulcer', 'wound_sites_detail')?.options).toEqual(DEPTH_STAGES);
  });

  it('the old single side is asked only where it was already answered', () => {
    const side = question('leg_ulcer', 'wound_side')!;
    expect(isVisible(side, { wound_site: ['Ankle'] })).toBe(false);
    expect(isVisible(side, { wound_side: 'Left' })).toBe(true);
  });

  it('rules still read every chosen site, and an old single-site answer still works', () => {
    const data = (answers: ComplaintEntry['answers']) => ({ ...emptyClerking(), complaints: [entry('pressure_sore', answers)] });
    expect(valuesForKey('c.wound_site', data({ wound_site: ['Sacrum', 'Heel'] }), {})).toEqual(expect.arrayContaining(['Sacrum', 'Heel', 'Lower back / sacrum']));
    expect(valuesForKey('c.wound_site', data({ wound_site: 'Sacrum' }), {})).toEqual(expect.arrayContaining(['Sacrum']));
  });

  it('the note lists each wound', () => {
    const answers = {
      wound_site: ['Sacrum', 'Heel'],
      wound_sites_detail: ['Sacrum: Stage 4 — full-thickness tissue loss (muscle, tendon or bone), indolent phase', 'Heel (right): Stage 2 — partial-thickness skin loss, repair phase', 'Heel (left)'],
    };
    const text = generateNarrative({ ctx: {}, data: { ...emptyClerking(), complaints: [entry('pressure_sore', answers)] } });
    expect(text).toContain('Site(s) (pressure points): Sacrum, Heel');
    expect(text).toContain('Each pressure sore: side, stage and clinical phase: Sacrum: Stage 4 — full-thickness tissue loss (muscle, tendon or bone), indolent phase; Heel (right): Stage 2 — partial-thickness skin loss, repair phase; Heel (left)');
  });
});

// ── Several wounds or lesions examined one by one (examCopies.ts) ─────────
import { redFlags } from '../clerking/engine';
import { examCopyKeys, examCopyTitle, examInstances, examSectionOf, nextExamCopyKey, REPEATABLE_EXAMS, COPY_SITE_KEY } from '../clerking/examCopies';
import { EXAM_SECTIONS } from '../clerking/examination';
import { CONDITION_BY_ID } from '../clerkingPlan/conditions';
import { conditionContext, mergedAnswers } from '../clerkingPlan/rulesPlan';
import { patientFacts } from '../clerkingPlan/facts';

const PI = 'cond_pressure_injury_exam';
const piData = () => ({
  ...emptyClerking(),
  complaints: [entry('pressure_sore', { wound_site: ['Sacrum', 'Heel'] })],
  exam: {
    [PI]: { pi_ex_site: 'Sacrum', pi_ex_stage: 'Stage 2 — partial thickness, exposed dermis', pi_ex_phase: 'Repair (healing)', pi_ex_length: 4, pi_ex_width: 3 },
    [`${PI}~2`]: { pi_ex_site: 'Heel', pi_ex_side: 'Left', pi_ex_stage: 'Stage 4 — exposed bone, tendon or muscle', pi_ex_phase: 'Extension (spreading)', pi_ex_infection: ['Pus'] },
    [`${PI}~3`]: {},
  },
});

describe('repeatable examinations', () => {
  it('every repeatable section exists, and wound sections ask the clinical phase', () => {
    for (const sid of Object.keys(REPEATABLE_EXAMS)) expect(EXAM_SECTIONS[sid], sid).toBeTruthy();
    for (const [sid, q] of [['local_wound', 'wound_phase'], [PI, 'pi_ex_phase'], ['cond_chronic_wound_exam', 'cw_ex_phase'], ['cond_diabetic_foot_exam', 'df_ex_phase'], ['cond_venous_leg_ulcer_exam', 'vlu_ex_phase']]) {
      expect(EXAM_SECTIONS[sid].questions.some(x => x.id === q), `${sid} ${q}`).toBe(true);
    }
  });

  it('copies are keyed, ordered and titled; an unknown section has no copies', () => {
    const exam = { [PI]: {}, [`${PI}~3`]: {}, [`${PI}~2`]: {}, general: {} };
    expect(examCopyKeys(exam, PI)).toEqual([`${PI}~2`, `${PI}~3`]);
    expect(examInstances(exam, PI)).toEqual([PI, `${PI}~2`, `${PI}~3`]);
    expect(examInstances(exam, 'general')).toEqual(['general']);
    expect(nextExamCopyKey(exam, PI)).toBe(`${PI}~4`);
    expect(nextExamCopyKey({}, 'local_lump')).toBe('local_lump~2');
    expect(examCopyTitle(`${PI}~2`)).toBe('Pressure injury examination: pressure injury 2');
    expect(examCopyTitle('local_lump~2', 2, { [COPY_SITE_KEY]: 'left forearm' })).toBe('Lump / swelling examination: lump 2 (left forearm)');
    expect(examSectionOf('general~2')).toBeUndefined();
  });

  it('the note prints each wound with its own findings and leaves out an empty copy', () => {
    const text = generateNarrative({ ctx: {}, data: piData() });
    expect(text).toMatch(/Pressure injury examination: Site: Sacrum; NPIAP stage: Stage 2[^\n]*Clinical phase: Repair \(healing\)/);
    expect(text).toMatch(/Pressure injury examination: pressure injury 2: Site: Heel; Side: Left; NPIAP stage: Stage 4[^\n]*Clinical phase: Extension \(spreading\)/);
    expect(text).not.toContain('pressure injury 3');
  });

  it('a red flag in a later wound is raised', () => {
    const flags = redFlags(piData(), {});
    expect(flags.some(f => f.where === 'Pressure injury examination: pressure injury 2' && /Pus/.test(f.text))).toBe(true);
  });

  it('the plan names every pressure injury and acts on the worst stage', () => {
    const d = piData();
    expect(mergedAnswers(d).pi_ex_site).toBe('Sacrum');
    const c = conditionContext(d, patientFacts({ data: d, ctx: { ageYears: 70, sex: 'Female' } }));
    const tpl = CONDITION_BY_ID.pressure_injury;
    const lines = tpl.plan!(c);
    const problem = lines.find(l => l.id === 'pr:pi')!;
    expect(problem.text).toBe('Pressure injuries (2): Sacrum · Stage 2 · repair phase · 12 cm²; Heel (left) · Stage 4 · extension phase');
    expect(lines.some(l => /pi_xray$/.test(l.id))).toBe(true);
    expect(lines.some(l => l.id === 'proc:pi_heels')).toBe(true);
    const sig = tpl.woundSignals!(c);
    expect(sig.infected).toBe(true);
    expect(sig.boneInvolved).toBe(true);
  });

  it('one pressure injury reads exactly as before', () => {
    const d = { ...emptyClerking(), complaints: [entry('pressure_sore')], exam: { [PI]: { pi_ex_site: 'Sacrum', pi_ex_stage: 'Stage 3 — full thickness skin loss', pi_ex_length: 2, pi_ex_width: 2 } } };
    const c = conditionContext(d, patientFacts({ data: d, ctx: { ageYears: 70, sex: 'Female' } }));
    expect(CONDITION_BY_ID.pressure_injury.plan!(c).find(l => l.id === 'pr:pi')!.text).toBe('Pressure injury: Sacrum · Stage 3 · 4 cm²');
  });
});
