import { describe, it, expect } from 'vitest';
import type { ProcedureModule } from '../../../clinical/procedureReview/types';
import { skinGraft } from '../../../clinical/procedureReview/procedures/reconstruction/skinGraft';
import { lacerationRepair } from '../../../clinical/procedureReview/procedures/trauma/lacerationRepair';
import { facialLacerationRepair } from '../../../clinical/procedureReview/procedures/trauma/facialLacerationRepair';
import { adult } from '../../../clinical/procedureReview/__tests__/fixtures';
import { buildPackageTemplate, protocolComorbidities, repeatsProtocolTest } from '../buildPackage';
import {
  addItem, applyTemplate, editItem, isTouched, newPackage, rebuildPackage, removeItem, templateDiff, liveItems,
} from '../packageOps';
import { bundleItemsFor } from '../investigationBundle';
import { sha256Hex } from '../sha256';
import { NOW, surgeryFor, inputFor, storedReview } from './fixtures';

const texts = (t: ReturnType<typeof buildPackageTemplate>, id: string) => (t.sections.find(s => s.id === id)?.items ?? []).map(i => i.text);
const items = (t: ReturnType<typeof buildPackageTemplate>, id: string) => t.sections.find(s => s.id === id)?.items ?? [];

describe('sha256', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });
});

describe('pre-op investigations', () => {
  it('asks for an ECG from age 40, not in a young adult with ASA 1–2 under local', () => {
    expect(texts(buildPackageTemplate(inputFor({}, { ageYears: 58 })), 'investigations').some(t => /ECG/.test(t))).toBe(true);
    const young = inputFor({ surgery: surgeryFor({ category: 'minor', anaesthesiaType: 'local' }) }, { ageYears: 25 });
    expect(texts(buildPackageTemplate(young), 'investigations').some(t => /ECG/.test(t))).toBe(false);
  });

  it('ASA 3 or more adds an ECG and kidney function whatever the age (NICE NG45)', () => {
    const asa3 = inputFor({ surgery: surgeryFor({ category: 'minor', anaesthesiaType: 'local', preOperativeAssessment: { ...surgeryFor().preOperativeAssessment, asaScore: 3 } }) }, { ageYears: 25 });
    const inv = items(buildPackageTemplate(asa3), 'investigations');
    expect(inv.find(i => /ECG/.test(i.text))?.why).toMatch(/ASA 3/);
    expect(inv.some(i => i.investigation?.catalogCode === 'preop_eucr')).toBe(true);
  });

  it('a pregnancy test only for a woman of reproductive age', () => {
    expect(texts(buildPackageTemplate(inputFor({}, { ageYears: 30, sex: 'female' })), 'investigations').some(t => /Pregnancy/i.test(t))).toBe(true);
    expect(texts(buildPackageTemplate(inputFor({}, { ageYears: 30, sex: 'male' })), 'investigations').some(t => /Pregnancy/i.test(t))).toBe(false);
  });

  it('follows the procedure category and the comorbidities', () => {
    const minor = texts(buildPackageTemplate(inputFor({ surgery: surgeryFor({ category: 'minor' }) }, { ageYears: 30 })), 'investigations');
    const major = texts(buildPackageTemplate(inputFor({ surgery: surgeryFor({ category: 'super_major' }) }, { ageYears: 30 })), 'investigations');
    expect(major.length).toBeGreaterThan(minor.length);
    const diabetic = texts(buildPackageTemplate(inputFor({}, { ageYears: 30, comorbidities: ['type 2 diabetes'] })), 'investigations');
    expect(diabetic.some(t => /HbA1c/i.test(t))).toBe(true);
    expect(protocolComorbidities(adult({ comorbidities: ['sickle cell disease'], ageYears: 70 }))).toEqual(expect.arrayContaining(['sickle_cell', 'elderly']));
  });

  it('includes the procedure module\'s own investigations from the review plan', () => {
    const review = storedReview(skinGraft, { 'core.smoking': 'current' });
    const own = review.plan.problems.flatMap(p => p.investigations.map(l => l.text));
    const got = texts(buildPackageTemplate(inputFor({ review })), 'investigations');
    for (const t of own) expect(got).toContain(t);
  });

  it('a module line that repeats a protocol test is not listed twice', () => {
    expect(repeatsProtocolTest('HbA1c (if none in the last 3 months)', ['Glycated Haemoglobin (HbA1c)'])).toBe(true);
    expect(repeatsProtocolTest('X-ray of the area (glass and metal show)', ['Full Blood Count', 'Blood Group & Save'])).toBe(false);
    const got = texts(buildPackageTemplate(inputFor({ review: storedReview(skinGraft, { 'core.diabetes': 'oral' }) }, { comorbidities: ['diabetes'] })), 'investigations');
    expect(got.filter(x => /HbA1c/i.test(x))).toHaveLength(1);
  });

  it('becomes request-bundle items with catalogue codes; already-requested tests are skipped', () => {
    const t = buildPackageTemplate(inputFor());
    const pkg = newPackage(t, { kind: 'workflow' }, { id: 'u1' }, NOW.toISOString());
    const all = bundleItemsFor(pkg, []);
    expect(all.items.find(i => i.code === 'preop_fbc')).toMatchObject({ category: 'hematology', ticked: true });
    const fbc = { type: 'full_blood_count', name: 'FBC', status: 'requested' } as never;
    const again = bundleItemsFor(pkg, [fbc]);
    expect(again.items.some(i => i.code === 'preop_fbc')).toBe(false);
    expect(again.skipped.length).toBeGreaterThan(0);
  });
});

describe('fasting by anaesthesia and age', () => {
  it('general anaesthetic: 6 hours food, 2 hours clear fluids', () => {
    const f = texts(buildPackageTemplate(inputFor()), 'fasting').join(' ');
    expect(f).toMatch(/6 hours/);
    expect(f).toMatch(/2 hours/);
  });
  it('local anaesthetic: usually eat and drink as normal', () => {
    expect(texts(buildPackageTemplate(inputFor({ surgery: surgeryFor({ anaesthesiaType: 'local' }) })), 'fasting').join(' ')).toMatch(/light meal/);
  });
  it('an infant: breast milk until 4 hours', () => {
    expect(texts(buildPackageTemplate(inputFor({}, { ageYears: 1, ageMonths: 14 })), 'fasting').join(' ')).toMatch(/breast milk/i);
  });
  it('medicine instructions for the medicines recorded (anticoagulant, diabetes)', () => {
    const m = texts(buildPackageTemplate(inputFor({}, { medications: ['rivaroxaban', 'metformin 500mg'] })), 'medicines').join(' ');
    expect(m).toMatch(/Rivaroxaban: the last dose/);
    expect(m).toMatch(/Metformin 500mg: do not take it on the morning/);
  });
});

describe('pre-op counselling', () => {
  it('includes the module\'s material risks and this patient\'s own risk modifiers', () => {
    const t = buildPackageTemplate(inputFor({}, { bmi: 32 }));
    const c = texts(t, 'preop_counselling').join('\n');
    for (const r of skinGraft.consent!.risks.slice(0, 2)) expect(c.toLowerCase()).toContain(r.name.toLowerCase());
    expect(c).toMatch(/For you in particular: Your weight increases/);
    expect(c).toMatch(/Another choice/);
  });
  it('adds smoking advice when the review or the substance-use module records smoking', () => {
    const fromModule = texts(buildPackageTemplate(inputFor({ substanceRisks: [{ id: 'smoking', label: 'x', detail: 'y' }] })), 'preop_counselling');
    expect(fromModule.some(t => /Stop smoking/.test(t))).toBe(true);
    const fromReview = texts(buildPackageTemplate(inputFor({ review: storedReview(skinGraft, { 'core.smoking': 'current' }) })), 'preop_counselling');
    expect(fromReview.some(t => /Stop smoking/.test(t))).toBe(true);
    expect(texts(buildPackageTemplate(inputFor()), 'preop_counselling').some(t => /Stop smoking/.test(t))).toBe(false);
  });
  it('the consent is the procedure review\'s consent draft (one consent)', () => {
    const review = storedReview(skinGraft, {});
    expect(buildPackageTemplate(inputFor({ review })).consent).toEqual(review.consent);
    const t = buildPackageTemplate(inputFor());
    expect(t.consent?.procedureName).toBe(skinGraft.consent!.procedureName ?? skinGraft.name);
    expect(t.consent?.sections.map(s => s.title)).toContain('Risks and possible complications');
  });
  it('an operation with no procedure module still gets a generic consent and plan', () => {
    const t = buildPackageTemplate(inputFor({ module: null, surgery: surgeryFor({ procedureName: 'Excision of lipoma' }) }));
    expect(t.consent?.procedureName).toBe('Excision of lipoma');
    expect(items(t, 'postop_care').length).toBeGreaterThan(0);
  });
});

describe('post-op care plan defaults', () => {
  it('covers monitoring, analgesia, wound care, mobilisation, VTE and diet', () => {
    const groups = new Set(items(buildPackageTemplate(inputFor()), 'postop_care').map(i => i.group));
    for (const g of ['Monitoring', 'Analgesia', 'Mobilisation and rehabilitation', 'VTE prophylaxis', 'Diet and nutrition']) expect(groups).toContain(g);
  });
  it('VTE prophylaxis follows the recorded Caprini score', () => {
    const high = inputFor({ surgery: surgeryFor({ preOperativeAssessment: { ...surgeryFor().preOperativeAssessment, capriniScore: 6 } }) });
    const vte = items(buildPackageTemplate(high), 'postop_care').filter(i => i.group === 'VTE prophylaxis').map(i => i.text).join(' ');
    expect(vte).toMatch(/LMWH|enoxaparin/i);
    const low = inputFor({ surgery: surgeryFor({ preOperativeAssessment: { ...surgeryFor().preOperativeAssessment, capriniScore: 0 } }) });
    expect(items(buildPackageTemplate(low), 'postop_care').filter(i => i.group === 'VTE prophylaxis').map(i => i.text).join(' ')).not.toMatch(/LMWH/);
  });
});

describe('post-op counselling: suture removal by region (trauma modules)', () => {
  const stitches = (module: ProcedureModule, region: string) => {
    const review = storedReview(module, { [`${module.id}.region`]: region });
    const t = buildPackageTemplate(inputFor({ module, review, surgery: surgeryFor({ procedureName: module.name }) }));
    return items(t, 'postop_counselling').find(i => /^Your stitches come out/.test(i.text));
  };
  it('scalp day 7, sole day 14, face day 5 — dated from the operation', () => {
    expect(stitches(lacerationRepair, 'scalp')?.text).toMatch(/day 7 after the operation \(around 8 Dec 2026\)/);
    expect(stitches(lacerationRepair, 'sole')?.followUpDay).toBe(14);
    expect(stitches(facialLacerationRepair, 'forehead')?.followUpDay).toBe(5);
  });
  it('lists the follow-up visits and the warning signs', () => {
    const t = buildPackageTemplate(inputFor());
    const groups = new Set(items(t, 'postop_counselling').map(i => i.group));
    expect(groups).toContain('Follow-up visits');
    expect(groups).toContain('Get help straight away if');
    expect(groups).toContain('Recovery');
  });
});

describe('rebuild never overwrites clinician edits', () => {
  const base = () => newPackage(buildPackageTemplate(inputFor({}, { ageYears: 30 })), { kind: 'workflow' }, { id: 'u1' }, NOW.toISOString());

  it('is idempotent: the same input changes nothing', () => {
    const p = base();
    const r = rebuildPackage(p, buildPackageTemplate(inputFor({}, { ageYears: 30 })));
    expect(r.pkg).toBe(p);
    expect(r.pending).toBe(false);
  });

  it('an untouched package takes the new template straight away', () => {
    const r = rebuildPackage(base(), buildPackageTemplate(inputFor({}, { ageYears: 30, comorbidities: ['diabetes'] })));
    expect(r.pending).toBe(false);
    expect(liveItems(r.pkg, 'investigations').some(i => /HbA1c/i.test(i.text))).toBe(true);
  });

  it('an edited package gets a diff; applying it keeps edits, removals and added lines', () => {
    let p = base();
    const first = liveItems(p, 'fasting')[0];
    const gone = liveItems(p, 'preop_counselling')[0];
    p = editItem(p, 'fasting', first.id, 'Nothing to eat after midnight; water until 6 am.');
    p = removeItem(p, 'preop_counselling', gone.id);
    p = addItem(p, 'postop_care', 'Elevate the leg on two pillows', 'Wound and drain care', 'fixed');
    expect(isTouched(p)).toBe(true);
    const fresh = buildPackageTemplate(inputFor({}, { ageYears: 30, comorbidities: ['diabetes'] }));
    const r = rebuildPackage(p, fresh);
    expect(r.pending).toBe(true);
    expect(r.pkg.sections).toEqual(p.sections); // nothing applied silently
    const diff = templateDiff(r.pkg, fresh);
    expect(diff.added.some(a => /HbA1c/i.test(a.item.text))).toBe(true);
    const applied = applyTemplate(r.pkg, fresh);
    expect(liveItems(applied, 'investigations').some(i => /HbA1c/i.test(i.text))).toBe(true);
    expect(liveItems(applied, 'fasting')[0].text).toBe('Nothing to eat after midnight; water until 6 am.');
    expect(liveItems(applied, 'preop_counselling').some(i => i.id === gone.id)).toBe(false);
    expect(liveItems(applied, 'postop_care').some(i => i.text === 'Elevate the leg on two pillows')).toBe(true);
    expect(applied.pendingTemplate).toBeUndefined();
    // Applying again is a no-op.
    expect(rebuildPackage(applied, fresh).pending).toBe(false);
  });
});
