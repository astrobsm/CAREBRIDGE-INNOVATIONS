import { describe, it, expect } from 'vitest';
import { ageFromDob, ageGroupOf, selectTools, type PatientAge } from '../ageGroups';
import {
  BRADEN_Q, HUMPTY_DUMPTY, ITEM_TOOLS, MNA_SF, MORSE, NEONATAL_SKIN, PAED_VTE, STRONG_KIDS, scoreItemTool, toolRange, type ItemTool, type ToolAnswers,
} from '../tools';
import { BRADEN_ITEM_MAX, CAPRINI_IDS_USED, COMORBIDITY_RISK_MAP, prefillFromComorbidities, type SetTarget } from '../comorbidityRiskMap';
import { buildRiskSummary, itemToolResult } from '../summary';
import { COMORBIDITY_OPTIONS } from '../../../../data/conditionLists';
import { capriniRiskFactors } from '../../components/DVTCapriniAssessment';
import { bradenCategories } from '../../components/PressureSoreAssessment';

const age = (days: number): PatientAge => ({ days, months: Math.floor(days / 30.4375), years: Math.floor(days / 365.25) });
const yrs = (y: number) => age(Math.round(y * 365.25) + 10);

/** Answers from a list of values, in item order. */
const ans = (tool: ItemTool, values: number[]): ToolAnswers => Object.fromEntries(tool.items.map((i, k) => [i.id, values[k]]));

// ── Age ────────────────────────────────────────────────────────────────────

describe('age from the date of birth', () => {
  const now = new Date(2026, 11, 3);
  it('counts calendar months and years (a birthday counts on the day)', () => {
    expect(ageFromDob(new Date(2016, 11, 3), now)).toMatchObject({ years: 10, months: 120 });
    expect(ageFromDob(new Date(2016, 11, 4), now)).toMatchObject({ years: 9, months: 119 });
    expect(ageFromDob(new Date(2026, 10, 23), now)).toMatchObject({ days: 10, months: 0, years: 0 });
    expect(ageFromDob('2026-12-01', now)?.days).toBe(2);
  });
  it('is null for a missing, invalid or future date', () => {
    expect(ageFromDob(undefined, now)).toBeNull();
    expect(ageFromDob('not a date', now)).toBeNull();
    expect(ageFromDob(new Date(2027, 0, 1), now)).toBeNull();
  });
});

describe('tool choice from the age', () => {
  it.each([
    ['neonate, 10 days', age(10), 'neonate', 'paedVte', 'neonatalSkin', 'strongKids', 'humptyDumpty', false],
    ['neonate, 25 days (Braden Q from 21 days)', age(25), 'neonate', 'paedVte', 'bradenQ', 'strongKids', 'humptyDumpty', false],
    ['infant, 6 months', age(183), 'infant', 'paedVte', 'bradenQ', 'strongKids', 'humptyDumpty', false],
    ['child, 7 years', yrs(7), 'child', 'paedVte', 'bradenQ', 'strongKids', 'humptyDumpty', false],
    ['child, 8 years (Braden from 8)', yrs(8), 'child', 'paedVte', 'braden', 'strongKids', 'humptyDumpty', false],
    ['adolescent, 15', yrs(15), 'adolescent', 'paedVte', 'braden', 'strongKids', 'humptyDumpty', false],
    ['adult, 18', yrs(18), 'adult', 'caprini', 'braden', 'must', 'morse', false],
    ['adult, 40', yrs(40), 'adult', 'caprini', 'braden', 'must', 'morse', false],
    ['older adult, 70 (adds MNA-SF)', yrs(70), 'older_adult', 'caprini', 'braden', 'must', 'morse', true],
  ] as const)('%s', (_n, a, group, vte, pressure, nutrition, falls, mna) => {
    const s = selectTools(a);
    expect(ageGroupOf(a)).toBe(group);
    expect(s.ageGroup).toBe(group);
    expect([s.vte.tool, s.pressure.tool, s.nutrition.tool, s.falls.tool]).toEqual([vte, pressure, nutrition, falls]);
    expect(!!s.nutritionExtra).toBe(mna);
    for (const c of [s.vte, s.pressure, s.nutrition, s.falls]) expect(c.reason.length).toBeGreaterThan(10);
  });
  it('unknown age: adult tools, and says to record the date of birth', () => {
    const s = selectTools(null);
    expect(s.ageGroup).toBe('unknown');
    expect([s.vte.tool, s.pressure.tool, s.nutrition.tool, s.falls.tool]).toEqual(['caprini', 'braden', 'must', 'morse']);
    expect(s.vte.reason).toMatch(/date of birth/);
  });
});

// ── Tools: worked examples ─────────────────────────────────────────────────

describe('every item tool is well formed', () => {
  it.each(Object.values(ITEM_TOOLS))('$id', (t) => {
    expect(new Set(t.items.map(i => i.id)).size).toBe(t.items.length);
    for (const i of t.items) expect(new Set(i.options.map(o => o.value)).size, i.id).toBe(i.options.length);
    expect(t.basis.length).toBeGreaterThan(20);
    expect(t.thresholds.length).toBeGreaterThan(20);
  });
  it('an unanswered item keeps the band away', () => {
    const s = scoreItemTool(MORSE, { history: 25 });
    expect(s.complete).toBe(false);
    expect(s.band).toBeUndefined();
    expect(s.missing).toContain('gait');
  });
});

describe('Braden Q (Quigley & Curley 1996; ≤16 at risk, Curley 2003)', () => {
  it('ranges 7–28', () => expect(toolRange(BRADEN_Q)).toEqual([7, 28]));
  it.each([
    ['no risk: all 4', [4, 4, 4, 4, 4, 4, 4], 28, 'low'],
    ['17: not at risk', [3, 3, 2, 3, 2, 2, 2], 17, 'low'],
    ['16: at risk (the validated cut-off)', [3, 3, 2, 2, 2, 2, 2], 16, 'moderate'],
    ['13: at risk', [2, 1, 2, 2, 2, 2, 2], 13, 'moderate'],
    ['12: high', [2, 1, 2, 2, 1, 2, 2], 12, 'high'],
    ['7: all 1', [1, 1, 1, 1, 1, 1, 1], 7, 'high'],
  ])('%s', (_n, v, score, sev) => {
    const s = scoreItemTool(BRADEN_Q, ans(BRADEN_Q, v));
    expect(s.score).toBe(score);
    expect(s.band?.severity).toBe(sev);
  });
  it('uses the admission Braden subscale ids, so comorbidity pre-fills apply to both', () => {
    const braden = new Set(bradenCategories.map(c => c.id));
    for (const i of BRADEN_Q.items) if (i.id !== 'tissue-perfusion') expect(braden.has(i.id), i.id).toBe(true);
  });
});

describe('Paediatric VTE risk factors (CHAT / ASH 2018; unit points)', () => {
  const none = Object.fromEntries(PAED_VTE.items.map(i => [i.id, 0]));
  it('a child with no risk factor: low, mobilisation and hydration only', () => {
    const s = scoreItemTool(PAED_VTE, none, { ageYears: 6 });
    expect(s.score).toBe(0);
    expect(s.band?.severity).toBe('low');
    expect(s.band?.recommendations.join(' ')).toMatch(/mobilisation/i);
    expect(s.band?.recommendations.join(' ')).toMatch(/No drug prophylaxis/);
  });
  it('one major factor (a central line): moderate', () => {
    const s = scoreItemTool(PAED_VTE, { ...none, cvc: 2 }, { ageYears: 6 });
    expect([s.score, s.band?.severity]).toEqual([2, 'moderate']);
  });
  it('an adolescent of 15 with a central line, immobility and infection: high — LMWH may be considered', () => {
    const s = scoreItemTool(PAED_VTE, { ...none, cvc: 2, immobility: 2, infection: 1, adolescent: 1 }, { ageYears: 15 });
    expect([s.score, s.band?.severity]).toEqual([6, 'high']);
    expect(s.band?.recommendations.join(' ')).toMatch(/LMWH/);
  });
  it('a child of 8 with the same score: high, but drug prophylaxis is not routine under 13', () => {
    const s = scoreItemTool(PAED_VTE, { ...none, cvc: 2, immobility: 2, infection: 1, malignancy: 2 }, { ageYears: 8 });
    expect(s.band?.severity).toBe('high');
    const text = s.band!.recommendations.join(' ');
    expect(text).toMatch(/NOT routine under 13/);
    expect(text).not.toMatch(/Consider weight-based LMWH/);
  });
});

describe('Neonatal skin and device check (not a validated score)', () => {
  it.each([[[0, 0, 0, 0, 0, 0, 0], 0, 'low'], [[0, 1, 0, 0, 0, 0, 0], 1, 'moderate'], [[1, 1, 1, 0, 0, 0, 0], 3, 'high']])('%j', (v, score, sev) => {
    const s = scoreItemTool(NEONATAL_SKIN, ans(NEONATAL_SKIN, v));
    expect([s.score, s.band?.severity]).toEqual([score, sev]);
  });
});

describe('STRONGkids (Hulst 2010: 0 low, 1–3 medium, 4–5 high)', () => {
  it.each([
    ['nothing', [0, 0, 0, 0], 0, 'low'],
    ['high-risk disease only', [0, 2, 0, 0], 2, 'moderate'],
    ['3: medium', [1, 2, 0, 0], 3, 'moderate'],
    ['4: high', [1, 2, 1, 0], 4, 'high'],
    ['all: 5', [1, 2, 1, 1], 5, 'high'],
  ])('%s', (_n, v, score, sev) => {
    const s = scoreItemTool(STRONG_KIDS, ans(STRONG_KIDS, v));
    expect([s.score, s.band?.severity]).toEqual([score, sev]);
  });
  it('high risk: dietitian and supplements (the source plan)', () => {
    const s = scoreItemTool(STRONG_KIDS, ans(STRONG_KIDS, [1, 2, 1, 1]));
    expect(s.band?.recommendations.join(' ')).toMatch(/dietitian/i);
    expect(s.band?.recommendations.join(' ')).toMatch(/supplements/i);
  });
});

describe('MNA-SF (Kaiser 2009: 12–14 normal, 8–11 at risk, 0–7 malnourished)', () => {
  it('ranges 0–14', () => expect(toolRange(MNA_SF)).toEqual([0, 14]));
  it.each([
    ['all best: 14', [2, 3, 2, 2, 2, 3], 14, 'low'],
    ['12: normal', [2, 2, 2, 2, 2, 2], 12, 'low'],
    ['11: at risk', [1, 2, 2, 2, 2, 2], 11, 'moderate'],
    ['8: at risk', [1, 1, 1, 2, 1, 2], 8, 'moderate'],
    ['7: malnourished', [1, 1, 1, 2, 1, 1], 7, 'high'],
  ])('%s', (_n, v, score, sev) => {
    const s = scoreItemTool(MNA_SF, ans(MNA_SF, v));
    expect([s.score, s.band?.severity]).toEqual([score, sev]);
  });
});

describe('Morse Fall Scale (Morse 1989; 0–24 low, 25–44 moderate, 45+ high)', () => {
  it('ranges 0–125', () => expect(toolRange(MORSE)).toEqual([0, 125]));
  it.each([
    ['nothing', [0, 0, 0, 0, 0, 0], 0, 'low'],
    ['IV line only: 20', [0, 0, 0, 20, 0, 0], 20, 'low'],
    ['previous fall only: 25', [25, 0, 0, 0, 0, 0], 25, 'moderate'],
    ['secondary diagnosis, IV, weak gait: 45', [0, 15, 0, 20, 10, 0], 45, 'high'],
    ['the worked example: fall, 2nd diagnosis, crutches, IV, weak gait, forgets limits = 100', [25, 15, 15, 20, 10, 15], 100, 'high'],
  ])('%s', (_n, v, score, sev) => {
    const s = scoreItemTool(MORSE, ans(MORSE, v));
    expect([s.score, s.band?.severity]).toEqual([score, sev]);
  });
});

describe('Humpty Dumpty (Hill-Rodriguez 2009; 7–11 low, 12+ high)', () => {
  it('ranges 7–23', () => expect(toolRange(HUMPTY_DUMPTY)).toEqual([7, 23]));
  it.each([
    ['lowest: 7', [1, 1, 1, 1, 1, 1, 1], 7, 'low'],
    ['11: low', [2, 1, 3, 1, 2, 1, 1], 11, 'low'],
    ['12: high', [2, 2, 3, 1, 2, 1, 1], 12, 'high'],
    ['a 2-year-old boy, neurological, unaware of limits, toddler in a bed, within 24 h of surgery, 2 risk medicines: 23', [4, 2, 4, 3, 4, 3, 3], 23, 'high'],
  ])('%s', (_n, v, score, sev) => {
    const s = scoreItemTool(HUMPTY_DUMPTY, ans(HUMPTY_DUMPTY, v));
    expect([s.score, s.band?.severity]).toEqual([score, sev]);
  });
});

// ── The comorbidity → risk mapping ─────────────────────────────────────────

describe('comorbidity → risk-tool mapping', () => {
  it('EVERY comorbidity on the list has a row: mapped to a tool, or marked "no direct score impact"', () => {
    for (const o of COMORBIDITY_OPTIONS) {
      const e = COMORBIDITY_RISK_MAP[o.id];
      expect(e, `${o.id} has no row in COMORBIDITY_RISK_MAP`).toBeTruthy();
      const mapped = !!(e.caprini?.length || e.paedVte?.length || Object.keys(e.set ?? {}).length || Object.keys(e.notes ?? {}).length);
      expect(mapped || !!e.noScoreImpact, `${o.id}: map it to a tool or give noScoreImpact`).toBe(true);
      expect(mapped && !!e.noScoreImpact, `${o.id}: mapped AND marked no impact`).toBe(false);
    }
  });

  it('has no rows for conditions that are not on the list', () => {
    const ids = new Set(COMORBIDITY_OPTIONS.map(o => o.id));
    for (const k of Object.keys(COMORBIDITY_RISK_MAP)) expect(ids.has(k), k).toBe(true);
  });

  it('every item it fills exists, with a valid answer', () => {
    const caprini = new Set(capriniRiskFactors.map(f => f.id));
    for (const id of CAPRINI_IDS_USED) expect(caprini.has(id), id).toBe(true);
    const paed = new Set(PAED_VTE.items.map(i => i.id));
    for (const [cid, e] of Object.entries(COMORBIDITY_RISK_MAP)) {
      for (const c of e.caprini ?? []) expect((CAPRINI_IDS_USED as readonly string[]).includes(c), `${cid}: ${c}`).toBe(true);
      for (const p of e.paedVte ?? []) expect(paed.has(p), `${cid}: ${p}`).toBe(true);
      for (const [tool, items] of Object.entries(e.set ?? {}) as [SetTarget, ToolAnswers][]) {
        for (const [item, v] of Object.entries(items)) {
          if (tool === 'braden') {
            expect(BRADEN_ITEM_MAX[item], `${cid}: braden ${item}`).toBeTruthy();
            expect(v >= 1 && v <= BRADEN_ITEM_MAX[item], `${cid}: braden ${item}=${v}`).toBe(true);
            const cat = bradenCategories.find(c => c.id === item);
            expect(cat?.options.some(o => o.score === v), `${cid}: braden ${item}=${v}`).toBe(true);
          } else {
            const it = ITEM_TOOLS[tool].items.find(i => i.id === item);
            expect(it, `${cid}: ${tool}.${item}`).toBeTruthy();
            expect(it!.options.some(o => o.value === v), `${cid}: ${tool}.${item}=${v}`).toBe(true);
          }
        }
      }
    }
  });

  it('pre-fills Caprini from the comorbidities, with the reason', () => {
    const p = prefillFromComorbidities(['Active cancer', 'Previous DVT / PE', 'Varicose veins', 'Combined pill or oestrogen HRT', 'Inflammatory bowel disease (Crohn\'s, ulcerative colitis)'], { ageYears: 45 });
    expect(p.caprini.factors.sort()).toEqual(['dvt-history', 'ibd', 'malignancy', 'oral-contraceptives', 'varicose-veins']);
    expect(p.caprini.reasons.malignancy).toBe('From comorbidities: Active cancer');
  });

  it('a previous stroke is a note, not the 5-point "stroke within a month"', () => {
    const p = prefillFromComorbidities(['Stroke/CVA'], { ageYears: 60 });
    expect(p.recognised.map(r => r.id)).toEqual(['stroke_tia']);
    expect(p.caprini.factors).not.toContain('stroke');
    expect(p.notes.vte.join(' ')).toMatch(/within the past month/);
  });

  it('sickle cell disease adds a VTE note, Braden Q perfusion and Humpty Dumpty "altered oxygenation"', () => {
    const p = prefillFromComorbidities(['Sickle cell disease (HbSS)'], { ageYears: 5, sex: 'male' });
    expect(p.notes.vte.join(' ')).toMatch(/Sickle cell disease raises VTE risk/);
    expect(p.answers.bradenQ?.['tissue-perfusion']).toBe(3);
    expect(p.answers.humptyDumpty).toMatchObject({ diagnosis: 3, age: 3, gender: 2 });
    expect(p.reasons.humptyDumpty?.diagnosis).toBe('From comorbidities: Sickle cell disease (HbSS)');
  });

  it('where two comorbidities set the same item the worse answer wins', () => {
    const p = prefillFromComorbidities(['Asthma', 'Epilepsy / seizures'], { ageYears: 6 });
    expect(p.answers.humptyDumpty?.diagnosis).toBe(4);
    // Braden: lower is worse.
    const q = prefillFromComorbidities(['Peripheral neuropathy', 'Spinal cord injury / paraplegia / quadriplegia'], { ageYears: 50 });
    expect(q.answers.braden?.['sensory-perception']).toBe(2);
  });

  it('paediatric VTE, STRONGkids, falls and nutrition pick up their comorbidities', () => {
    const p = prefillFromComorbidities(['Congenital heart disease', 'Nephrotic syndrome', 'Cleft lip / palate with feeding problems'], { ageYears: 14, sex: 'female' });
    expect(p.answers.paedVte).toMatchObject({ cardiac: 1, nephrotic: 1, adolescent: 1 });
    expect(p.answers.strongKids).toMatchObject({ highRiskDisease: 2, intake: 1 });
    const older = prefillFromComorbidities(['Dementia', 'History of falls'], { ageYears: 80, bmi: 20 });
    expect(older.answers.morse).toMatchObject({ mentalStatus: 15, history: 25, secondaryDiagnosis: 15 });
    expect(older.answers.mnaSf).toMatchObject({ neuropsych: 1, bmiOrCalf: 1 });
  });

  it('BMI from the vitals ticks Caprini "BMI over 25"; unknown free text has no effect but is listed', () => {
    const p = prefillFromComorbidities(['Lipoma of the back'], { ageYears: 40, bmi: 31.2 });
    expect(p.caprini.factors).toEqual(['bmi-25']);
    expect(p.caprini.reasons['bmi-25']).toMatch(/31\.2/);
    expect(p.unrecognised).toEqual(['Lipoma of the back']);
  });

  it('legacy free text is recognised for the mapping (stored values are never rewritten)', () => {
    const p = prefillFromComorbidities(['Diabetes Mellitus Type 2', 'Cancer (specify)', 'HIV/AIDS'], { ageYears: 10 });
    expect(p.recognised.map(r => r.id)).toEqual(['diabetes_t2', 'active_cancer', 'hiv']);
    expect(p.recognised[0].from).toBe('Diabetes Mellitus Type 2');
    expect(p.answers.strongKids?.highRiskDisease).toBe(2);
  });
});

// ── Summary ────────────────────────────────────────────────────────────────

describe('combined summary', () => {
  it('one row per chosen tool, with not-yet-assessed rows and the domain notes', () => {
    const sel = selectTools(yrs(70));
    const mna = itemToolResult('mnaSf', ans(MNA_SF, [1, 1, 1, 2, 1, 1]), { ageYears: 70 });
    const rows = buildRiskSummary({
      selection: sel,
      dvtCaprini: { score: 6, riskLevel: 'High', recommendations: ['A', 'B', 'C', 'D'] },
      itemTools: { mnaSf: mna },
      notes: { vte: ['Sickle cell note'] },
    });
    expect(rows.map(r => r.toolId)).toEqual(['caprini', 'braden', 'must', 'mnaSf', 'morse']);
    expect(rows[0]).toMatchObject({ severity: 'high', scoreText: '6', recommendations: ['A', 'B', 'C'], notes: ['Sickle cell note'] });
    expect(rows[1]).toMatchObject({ severity: 'not_done', bandLabel: 'Not yet assessed' });
    expect(rows[3]).toMatchObject({ severity: 'high', scoreText: '7 / 14', bandLabel: 'Malnourished' });
  });
  it('an incomplete item tool says so', () => {
    const r = itemToolResult('morse', { history: 25 }, {});
    const rows = buildRiskSummary({ selection: selectTools(yrs(40)), itemTools: { morse: r } });
    expect(rows.find(x => x.toolId === 'morse')).toMatchObject({ severity: 'not_done', bandLabel: 'Incomplete — answer every item' });
  });
});
