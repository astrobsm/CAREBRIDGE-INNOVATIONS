/**
 * Sickle cell ulcer module, stage 2: the drafted plan, its number check,
 * approval, the patient handout and the PDF additions. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateSickleUlcer, type ScuInput, type ScuResult } from '../engine';
import {
  SCU_DRAFT_HEADINGS, SCU_DRAFT_PROMPT_OWNER_CONFIRMED, SCU_DRAFT_SYSTEM_PROMPT, SCU_TASKS,
  approveScuDraft, buildScuDraftRequest, checkScuDraft, editScuDraft, figuresChanged, newScuDraft, parseScuDraftReply,
  sameFigure, stripFlagged,
} from '../draft';
import { requestScuDraft, scuScrubber } from '../draftService';
import { HANDOUT_TEXT, buildHandout } from '../handout';
import { handoutPdfText, renderHandoutPdf } from '../handoutPdf';
import { approvedDraftSections, mealPlanSections, scuPdfProtocol } from '../scuPdf';
import { SIGN_OFF_LINE } from '../protocol';
import type { ProtocolDraftSection } from '../../../clinical/procedureReview/types';
import type { Patient } from '../../../../types';

const NOW = '2026-12-25T09:00:00Z';

/** A fully recorded, non-pregnant adult man with no red flags (same as the engine tests). */
function base(over: Partial<ScuInput> = {}, ulcer: Partial<ScuInput['ulcer']> = {}): ScuInput {
  const b: ScuInput = {
    now: NOW, ageYears: 30, sex: 'male', weightKg: 60, bmi: 21, pregnant: 'no', breastfeeding: 'no',
    allergiesAsked: true, allergies: [], penicillinAllergy: 'no', medicinesReviewed: true, medicines: [],
    genotype: 'hbss', g6pd: 'normal', usualHb: 8, hb: 8, symptomaticAnaemia: false,
    kidney: { disease: 'no', advanced: false, dialysis: false, egfr: 110, albuminuria: 'none' },
    heartFailure: 'no', pulmonaryHypertensionOverload: false, lowSodium: false, generalisedOedema: false, fluidRestriction: false,
    diabetes: false, liverDisease: false, ironOverload: 'no', swallowingProblem: false, veryLittleIntakeOver5Days: false, rapidWeightLoss: false,
    hydroxyurea: { on: 'no', ulcerAfterStartOrIncrease: 'no' },
    nsaidRisks: { aceOrArb: false, anticoagulant: false, pepticUlcer: false, dehydration: false },
    redFlags: [], temperatureC: 36.8, armPressures: [120, 118],
    abpi: { left: { anklePressures: [126, 120] }, right: { anklePressures: [130, 125] } },
    venousReflux: 'absent',
    ulcer: {
      site: 'medial malleolus', side: 'right', startDate: '2026-11-20', lengthCm: 3, widthCm: 2,
      boneExposedOrProbed: 'no', infectionSigns: 'no', painRest: 3, painDressing: 5, exudate: 'moderate',
      violaceousUnderminedEdge: false, raisedFungatingEdge: false, deep: false, atypicalOrNotHealing: false, dryIschaemic: false,
      ...ulcer,
    },
    series: [], barriers: [], currentFluidLitres: 1.5,
  };
  return { ...b, ...over };
}

/** A clean draft built from the engine's own figures. */
function cleanDraft(r: ScuResult, main?: string): ProtocolDraftSection[] {
  const n = r.numbers;
  return [
    { heading: 'Red flags', text: 'Absent. None was recorded at this visit.' },
    { heading: 'Summary', text: `Ulcer ${n.area_cm2} cm² by length × width. Compression is suitable [General].` },
    { heading: 'Main output', text: main ?? `Energy ${n.kcal_low} to ${n.kcal_high} kcal a day. Protein ${n.protein_low_g} to ${n.protein_high_g} g a day. Fluid ${n.fluid_low_l} to ${n.fluid_high_l} L a day, ${n.cups_low} cups of 250 mL. Multilayer compression at 30 to 40 mmHg at the ankle [General].` },
    { heading: 'Missing information', text: 'Venous duplex.' },
    { heading: 'Uncertainties', text: 'The evidence is weak [General].' },
    { heading: 'Next review', text: 'In 7 days, the wound clinic.' },
    { heading: 'Sign-off', text: SIGN_OFF_LINE },
  ];
}

const withMain = (r: ScuResult, main: string) => cleanDraft(r, main);
const issues = (sections: ProtocolDraftSection[], i: ScuInput, r: ScuResult) => checkScuDraft(sections, i, r).problems.map(p => p.issue).join(' | ');

describe('the prompt', () => {
  it('is pinned: a change needs the owner first (awaiting confirmation)', () => {
    expect(createHash('sha256').update(SCU_DRAFT_SYSTEM_PROMPT).digest('hex')).toBe('ff16e72d4bae67c20dc8d96d6c6769b1ee35acb7d104b3ce918461509c836cbc');
    expect(SCU_DRAFT_PROMPT_OWNER_CONFIRMED).toBe(false);
  });
  it('names no provider, fixes the rules\' figures and asks for the seven headings', () => {
    expect(SCU_DRAFT_SYSTEM_PROMPT).not.toMatch(/Claude|Anthropic|\bAI\b/);
    expect(SCU_DRAFT_SYSTEM_PROMPT).toMatch(/These figures are FIXED/);
    for (const h of SCU_DRAFT_HEADINGS) expect(SCU_DRAFT_SYSTEM_PROMPT).toContain(`"heading":"${h}"`);
    expect(SCU_DRAFT_SYSTEM_PROMPT).toMatch(/withdrawn worldwide in September 2024/);
  });
  it('offers every protocol command', () => {
    expect(SCU_TASKS.map(t => t.id)).toEqual(['NEW', 'PLAN', 'REVIEW', 'MEALS', 'FLUIDS', 'PREVENT', 'HANDOUT', 'FULL']);
  });
});

describe('the request leaves the device de-identified', () => {
  const patient = {
    id: 'p-test', firstName: 'Adaeze', lastName: 'Okonkwo-Test', hospitalNumber: 'CB1234567', phone: '08030000001',
    email: 'adaeze.test@example.com', address: '4 Fictional Close, Enugu',
  } as unknown as Patient;
  it('no name, hospital number, phone or email, even where typed into the form', () => {
    const i = base({ barriers: ['Adaeze stands all day; call 08030000001'], medicines: ['Paracetamol (Okonkwo-Test brought list)'] }, { site: 'medial malleolus, CB1234567' });
    const r = evaluateSickleUlcer(i);
    const text = buildScuDraftRequest({ task: 'FULL', input: i, result: r, scrub: scuScrubber(patient) });
    for (const leak of ['Adaeze', 'Okonkwo-Test', 'CB1234567', '08030000001', 'adaeze.test@example.com']) expect(text).not.toContain(leak);
    expect(text).toMatch(/Age 30 years, sex male/);
    expect(text).toMatch(/RULES ENGINE OUTPUT \(fixed\)/);
    expect(text).toContain(`${r.numbers.area_cm2} cm²`);
  });
  it('HANDOUT names the language', () => {
    const i = base();
    const text = buildScuDraftRequest({ task: 'HANDOUT', language: 'yo', input: i, result: evaluateSickleUlcer(i), scrub: s => s });
    expect(text).toMatch(/Language: Yoruba\./);
  });
});

describe('the reply', () => {
  it('needs all seven headings in order; the sign-off is always the protocol line', () => {
    const r = evaluateSickleUlcer(base());
    const ok = parseScuDraftReply(JSON.stringify({ sections: cleanDraft(r).map(s => (s.heading === 'Sign-off' ? { ...s, text: 'Signed' } : s)) }));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.sections.map(s => s.heading)).toEqual([...SCU_DRAFT_HEADINGS]);
      expect(ok.sections[6].text).toBe(SIGN_OFF_LINE);
    }
    const missing = parseScuDraftReply(JSON.stringify({ sections: cleanDraft(r).slice(0, 5) }));
    expect(missing).toEqual({ ok: false, error: 'missing "Next review"' });
    expect(parseScuDraftReply('not json').ok).toBe(false);
  });
});

describe('the number check', () => {
  const i = base();
  const r = evaluateSickleUlcer(i);

  it('a draft that uses only the rules\' figures has no problem', () => {
    const c = checkScuDraft(cleanDraft(r), i, r);
    expect(c.refused).toBe(false);
    expect(c.problems).toEqual([]);
  });
  it('rounding as a writer would is accepted', () => {
    expect(sameFigure(2.4, 2.43)).toBe(true);
    expect(sameFigure(6, 6.0)).toBe(true);
    expect(sameFigure(7, 6.0)).toBe(false);
  });
  it('a wrong area, % change or ABPI is flagged', () => {
    expect(issues(withMain(r, 'The ulcer is 8.5 cm².'), i, r)).toMatch(/8\.5 cm² is not a figure the rules gave/);
    expect(issues(withMain(r, 'It is 35% smaller.'), i, r)).toMatch(/35 % is not a figure/);
    expect(issues(withMain(r, 'ABPI 0.62 on the right.'), i, r)).toMatch(/0\.62 \(ABPI\)/);
  });
  it('wrong energy, protein, litres or cups are flagged', () => {
    const t = issues(withMain(r, 'Energy 2,500 kcal a day. Protein 120 g a day. Drink 5 L a day, 20 cups.'), i, r);
    expect(t).toMatch(/2500 kcal/);
    expect(t).toMatch(/120 g protein/);
    expect(t).toMatch(/5 litres/);
    expect(t).toMatch(/20 cups/);
  });
  it('compression over 40 mmHg is flagged', () => {
    expect(issues(withMain(r, 'Compression at 50 mmHg [General].'), i, r)).toMatch(/50 mmHg/);
  });
  it('compression the rules refused is flagged; "no compression" is not', () => {
    const noAbpi = base({ abpi: { left: {}, right: {} } });
    const r2 = evaluateSickleUlcer(noAbpi);
    expect(r2.abpi.band).toBe('not_measured');
    const main = 'Apply multilayer bandaging for the ulcer [General].';
    expect(issues(withMain(r2, main), noAbpi, r2)).toMatch(/compression is suggested, but the rules say/);
    // The clean draft's summary says compression is suitable: flagged here too.
    expect(checkScuDraft(withMain(r2, 'Do not apply compression until ABPI is measured.'), noAbpi, r2).problems.map(p => p.section)).toEqual([1]);
    const fixed = withMain(r2, 'Do not apply compression until ABPI is measured.');
    fixed[1] = { heading: 'Summary', text: `Ulcer ${r2.numbers.area_cm2} cm². ABPI not measured.` };
    expect(checkScuDraft(fixed, noAbpi, r2).problems).toEqual([]);
  });
  it('antibiotics: none without infection signs; flucloxacillin only at the protocol dose; never with a penicillin allergy', () => {
    expect(issues(withMain(r, 'Start flucloxacillin 500 mg four times daily.'), i, r)).toMatch(/no signs of infection|did not include an antibiotic/);
    const inf = base({}, { infectionSigns: 'yes' });
    const ri = evaluateSickleUlcer(inf);
    expect(checkScuDraft(withMain(ri, 'Oral flucloxacillin 500 mg to 1 g four times daily for 7 days [General, NICE NG152].'), inf, ri).problems).toEqual([]);
    expect(issues(withMain(ri, 'Oral flucloxacillin 2 g four times daily.'), inf, ri)).toMatch(/protocol's dose is 500 mg to 1 g/);
    expect(issues(withMain(ri, 'Doxycycline 100 mg twice daily.'), inf, ri)).toMatch(/the protocol gives no dose/);
    const allergic = base({ penicillinAllergy: 'yes', allergies: ['penicillin'] }, { infectionSigns: 'yes' });
    const ra = evaluateSickleUlcer(allergic);
    expect(issues(withMain(ra, 'Give flucloxacillin.'), allergic, ra)).toMatch(/penicillin allergy/);
  });
  it('no calculated figure for a patient under 18', () => {
    const child = base({ ageYears: 15, weightKg: 45 });
    const rc = evaluateSickleUlcer(child);
    const t = checkScuDraft(withMain(rc, 'Energy 1,500 kcal and 2 L a day.'), child, rc).problems;
    expect(t.map(p => p.kind)).toEqual(['withheld', 'withheld']);
  });
  it('a red flag the draft does not lead with: refused', () => {
    const fever = base({ temperatureC: 38.6 });
    const rf = evaluateSickleUlcer(fever);
    expect(rf.planningStopped).toBe(true);
    const absent = checkScuDraft(cleanDraft(rf), fever, rf);
    expect(absent.refused).toBe(true);
    const led = cleanDraft(rf);
    led[0] = { heading: 'Red flags', text: 'Present: temperature 38.6 °C. Urgent medical assessment for sepsis today.' };
    expect(checkScuDraft(led, fever, rf).refused).toBe(false);
    const vague = cleanDraft(rf);
    vague[0] = { heading: 'Red flags', text: 'Present: see the doctor.' };
    expect(checkScuDraft(vague, fever, rf).refusedReason).toMatch(/leaves out: Urgent medical assessment for sepsis/);
  });
  it('the flagged lines can be removed', () => {
    const s = withMain(r, 'Eat well. The ulcer is 8.5 cm². Rest the leg.');
    const c = checkScuDraft(s, i, r);
    const stripped = stripFlagged(s, c);
    expect(stripped[2].text).toBe('Eat well. Rest the leg.');
    expect(checkScuDraft(stripped, i, r).problems).toEqual([]);
  });
});

describe('edit and approve', () => {
  const i = base();
  const r = evaluateSickleUlcer(i);
  const doctor = { id: 'u1', name: 'Dr Test', role: 'consultant' };
  const nurse = { id: 'u2', name: 'Nurse Test', role: 'nurse' };
  const d = newScuDraft('PLAN', undefined, cleanDraft(r), r, nurse, NOW);

  it('a doctor approves a clean draft; a nurse cannot', () => {
    const c = checkScuDraft(d.sections, i, r);
    expect(() => approveScuDraft(d, c, r, nurse, NOW)).toThrow(/Only a doctor/);
    const a = approveScuDraft(d, c, r, doctor, NOW);
    expect(a.status).toBe('approved');
    expect(a.approvedByName).toBe('Dr Test');
  });
  it('a flagged line, a refused draft or changed figures block approval', () => {
    const bad = editScuDraft(d, withMain(r, 'The ulcer is 8.5 cm².'), doctor, NOW);
    expect(() => approveScuDraft(bad, checkScuDraft(bad.sections, i, r), r, doctor, NOW)).toThrow(/flagged line/);
    const bigger = evaluateSickleUlcer(base({}, { lengthCm: 4 }));
    expect(figuresChanged(d, bigger)).toContain('area_cm2');
    expect(() => approveScuDraft(d, checkScuDraft(d.sections, i, bigger), bigger, doctor, NOW)).toThrow(/Draft again/);
  });
  it('an edit after approval takes it back to draft; the sign-off line cannot be edited', () => {
    const a = approveScuDraft(d, checkScuDraft(d.sections, i, r), r, doctor, NOW);
    const sections = a.sections.map(s => (s.heading === 'Summary' ? { ...s, text: 'Edited.' } : s.heading === 'Sign-off' ? { ...s, text: 'x' } : s));
    const e = editScuDraft(a, sections, doctor, NOW);
    expect(e.status).toBe('draft');
    expect(e.approvedAt).toBeUndefined();
    expect(e.sections[6].text).toBe(SIGN_OFF_LINE);
    expect(e.original).toEqual(d.original);
  });
});

describe('asking for a draft', () => {
  const i = base();
  const r = evaluateSickleUlcer(i);
  const patient = { id: 'p', firstName: 'Test', lastName: 'Patient' } as unknown as Patient;
  it('sends the protocol prompt and keeps the reply as a draft', async () => {
    let seen = '';
    const d = await requestScuDraft({ patient, task: 'PLAN', input: i, result: r, by: { id: 'u', name: 'Dr T' } }, {
      transport: async (system, prompt) => { seen = system; expect(prompt).toMatch(/TASK: PLAN/); return JSON.stringify({ sections: cleanDraft(r) }); },
      now: () => new Date(NOW),
    });
    expect(seen).toBe(SCU_DRAFT_SYSTEM_PROMPT);
    expect(d.status).toBe('draft');
    expect(d.numbersAtDraft).toEqual(r.numbers);
  });
  it('a failure names no provider', async () => {
    await expect(requestScuDraft({ patient, task: 'PLAN', input: i, result: r, by: { id: 'u' } }, {
      transport: async () => { throw new Error('Claude took too long (504)'); },
    })).rejects.toThrow(/^(?!.*Claude).*the drafting service/);
    await expect(requestScuDraft({ patient, task: 'PLAN', input: i, result: r, by: { id: 'u' } }, {
      transport: async () => { throw new Error('ANTHROPIC_API_KEY not configured'); },
    })).rejects.toThrow('Drafting is not set up on the server yet.');
  });
});

describe('the patient handout (section 12)', () => {
  const r = evaluateSickleUlcer(base());

  it('every language has the same parts', () => {
    const en = HANDOUT_TEXT.en;
    for (const t of Object.values(HANDOUT_TEXT)) {
      expect(t.daily.length).toBe(en.daily.length);
      expect(t.danger.length).toBe(en.danger.length);
      expect(t.dressing.length).toBe(en.dressing.length);
      expect(t.fluidTarget).toContain('{cups}');
      expect(t.dayLabel).toContain('{n}');
    }
  });
  it('English reads at about age 11 (Flesch-Kincaid grade 6 or under)', () => {
    const en = HANDOUT_TEXT.en;
    const text = [en.intro, ...en.daily, en.protein, en.fruitVeg, en.fluidTarget.replace('{cups}', '10'), ...en.dressing, en.compression, en.medsDefault]
      .join(' ');
    const sentencesN = text.split(/[.!?]+\s/).filter(Boolean).length;
    const words = text.split(/\s+/).filter(Boolean);
    const syll = (w: string) => Math.max(1, (w.toLowerCase().replace(/[^a-z]/g, '').replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length);
    const grade = 0.39 * (words.length / sentencesN) + 11.8 * (words.reduce((n, w) => n + syll(w), 0) / words.length) - 15.59;
    expect(grade).toBeLessThanOrEqual(6);
  });
  it('the cups come from the rules; no target, no chart', () => {
    const h = buildHandout(r, 'en');
    expect(h.chartCups).toBe(r.fluids.cups![0]);
    expect(h.sections[1].bullets[2]).toContain(`${r.fluids.cups![0]} cups`);
    const child = buildHandout(evaluateSickleUlcer(base({ ageYears: 15 })), 'en');
    expect(child.chartCups).toBeNull();
    expect(child.sections[1].bullets[2]).toBe(HANDOUT_TEXT.en.fluidAsk);
  });
  it('no doses unless the clinician ticked that they are confirmed; the contact is blank', () => {
    const lines = ['Paracetamol 1 g four times a day'];
    expect(JSON.stringify(buildHandout(r, 'en', { confirmed: false, lines }))).not.toContain('Paracetamol');
    const h = buildHandout(r, 'en', { confirmed: true, lines });
    expect(h.sections[3].bullets[0]).toBe('Paracetamol 1 g four times a day');
    expect(h.contact).toMatch(/Clinic phone: _{10,}/);
    expect(h.nextVisit).toMatch(/\d{2}\/\d{2}\/2027|\d{2}\/12\/2026/);
  });
  it('the tight-bandage line only where the rules allow compression', () => {
    expect(buildHandout(r, 'en').sections[2].bullets).toContain(HANDOUT_TEXT.en.compression);
    const noAbpi = evaluateSickleUlcer(base({ abpi: { left: {}, right: {} } }));
    expect(buildHandout(noAbpi, 'en').sections[2].bullets).not.toContain(HANDOUT_TEXT.en.compression);
  });
  it('non-English carries the fluent-speaker check', () => {
    expect(buildHandout(r, 'en').notes).not.toContain('Have a fluent speaker check this before use.');
    for (const l of ['pcm', 'ig', 'yo', 'ha'] as const) expect(buildHandout(r, l).notes).toContain('Have a fluent speaker check this before use.');
  });
  it('the handout PDF keeps dot-below, tone and hooked letters (embedded font)', () => {
    const s = 'Ọjọ́ ẹsẹ̀ ṣe ị ụ ṅ ɓ ɗ ƙ ƴ Ɓ Ɗ Ƙ Ƴ ʼy';
    expect(handoutPdfText(s)).toBe(s.normalize('NFC'));
    for (const c of ['ẹ', 'ọ', 'ṣ', 'ị', 'ụ', 'ṅ', 'ɓ', 'ɗ', 'ƙ', 'ƴ']) expect(handoutPdfText(c)).toBe(c);
  });
  it('the handout PDF maps only characters the font lacks', () => {
    expect(handoutPdfText('Fluid ≥ 2 L 💧 today')).toBe('Fluid >= 2 L today');
    expect(handoutPdfText('38 °C, 2 × 250 mL — ₦500')).toBe('38 °C, 2 × 250 mL — ₦500');
  });
  it('every language reaches the PDF unflattened', () => {
    const big = evaluateSickleUlcer(base({ weightKg: 65 }));
    for (const l of ['ig', 'yo', 'ha'] as const) {
      const h = buildHandout(big, l);
      const all = [h.title, h.intro, ...h.sections.flatMap(s => [s.title, ...s.bullets]), h.chartTitle, ...h.dayLabels, h.contact, h.nextVisit, ...h.notes].join(' ').normalize('NFC');
      expect(handoutPdfText(all)).toBe(all);
    }
  });
  it('one page in every language, at the largest cup count', () => {
    const big = evaluateSickleUlcer(base({ weightKg: 75 }));
    for (const l of ['en', 'pcm', 'ig', 'yo', 'ha'] as const) {
      const doc = renderHandoutPdf(buildHandout(big, l, { confirmed: true, lines: ['Medicine A as written', 'Medicine B as written'] }));
      expect(doc.getNumberOfPages()).toBe(1);
    }
  });
});

describe('the review PDF additions', () => {
  const i = base();
  const r = evaluateSickleUlcer(i);
  it('only an approved draft is printed', () => {
    const d = newScuDraft('PLAN', undefined, cleanDraft(r), r, { id: 'u' }, NOW);
    expect(approvedDraftSections(d)).toEqual([]);
    const a = approveScuDraft(d, checkScuDraft(d.sections, i, r), r, { id: 'd', name: 'Dr Test', role: 'doctor' }, NOW);
    const s = approvedDraftSections(a);
    expect(s[0].title).toBe('Drafted plan: Treatment plan');
    expect(s[0].body).toMatch(/approved by Dr Test \(doctor\) on 2026-12-25/);
    expect(s.map(x => x.title)).toContain('Main output');
  });
  it('the 7-day meal plan is in the PDF: 7 days, each checked', () => {
    const s = mealPlanSections(r);
    expect(s[0].table!.rows).toHaveLength(7);
    expect(s[0].table!.headers[0]).toBe('Day');
    expect(s[0].table!.rows[0][6]).toMatch(/kcal, \d+ g protein\. (Within target|Adjust this day)/);
    expect(s[1].bullets!.some(b => b.startsWith('Shopping list:'))).toBe(true);
  });
  it('no meal plan when the rules set no targets', () => {
    const child = evaluateSickleUlcer(base({ ageYears: 15 }));
    expect(mealPlanSections(child)[0].body).toMatch(/^No 7-day meal plan/);
  });
  it('the protocol report keeps its sections first', () => {
    const report = { title: 'T', source: 'S', sections: [{ title: 'Red flags' }] };
    expect(scuPdfProtocol(report, r, null).sections[0].title).toBe('Red flags');
  });
});

describe('no "AI" on wound screens', () => {
  const root = join(__dirname, '..', '..');
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== '__tests__') walk(p); } else if (/\.tsx$/.test(f)) files.push(p); } };
  walk(root);
  it('no on-screen string in the wounds screens says AI', () => {
    const hits: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      for (const m of src.matchAll(/(['"`>])([^'"`<>{}\n]*\bAI\b[^'"`<>{}\n]*)/g)) hits.push(`${f.split(/[\\/]/).pop()}: ${m[2].trim()}`);
    }
    expect(hits).toEqual([]);
  });
});
