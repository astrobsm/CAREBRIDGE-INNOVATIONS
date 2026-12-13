import { describe, it, expect } from 'vitest';
import { hsPlan, hsReview, hsScores, hsExclusion, hsRedFlags, ihs4Of, type HsInput, type HsMedLine, type HsReviewInput } from '../hsEngine';
import { withHsComputed, hsReviewFromValues } from '../hsFollowUp';
import { buildRulesPlan } from '../../../clinical/clerkingPlan/rulesPlan';
import { clerking, complaint } from '../../../clinical/clerkingPlan/__tests__/fixtures';
import { baselineValues } from '../../../clinical/clerking/conditionFollowUp';

/** A fictional patient: no real data. */
function input(p: Partial<HsInput> = {}, patient: Partial<HsInput['patient']> = {}): HsInput {
  return {
    regions: [{ region: 'axl', nodules: 2, abscesses: 1, drainingTunnels: 1, hurley: 2 }],
    painNrs: 7, dlqi: 14, phq2: 1, phq9: null, suicidalThoughts: null, flares3m: 3, chronic: 'yes', acuteFlareNow: false,
    failed: [], findings: ['hypergranulation'], drugReactions: [], currentDrugs: [], tb: null, g6pd: null, hepB: null, ibd: false,
    planningPregnancy: false, unavailable: ['Biologics (adalimumab / biosimilar, secukinumab, bimekizumab, infliximab)'],
    ...p,
    patient: {
      ageYears: 28, sex: 'female', weightKg: 90, heightCm: 165, pregnant: 'no', breastfeeding: false, smoker: false, diabetes: false, hivPositive: false,
      penicillinAllergy: false, nsaidAllergy: false, ckd: false, liverDisease: false, sickleCell: false, egfr: null, hb: null, vitals: null, ...patient,
    },
  };
}
const meds = (p: ReturnType<typeof hsPlan>) => p.lines.filter((l): l is HsMedLine => l.kind === 'medication');
const active = (p: ReturnType<typeof hsPlan>, drug: string) => meds(p).find(l => l.drug === drug && !l.withheld && l.role !== 'option');
const line = (p: ReturnType<typeof hsPlan>, id: string) => p.lines.find(l => l.id === id);

describe('HS scores (protocol Section 2)', () => {
  it('IHS4 = nodules + 2 × abscesses + 4 × draining tunnels', () => {
    expect(ihs4Of(2, 1, 1)).toBe(8);
  });
  it('the worked example: AN 3, IHS4 8 moderate, Hurley II, plan category moderate, HiSCR eligible', () => {
    const s = hsScores(input());
    expect([s.an, s.ihs4, s.ihs4Band, s.hurley, s.category, s.hiscrEligible, s.dlqiBand]).toEqual([3, 8, 'moderate', 2, 'moderate', true, 'very large effect']);
  });
  it('the higher of Hurley and IHS4; refractory disease is severe', () => {
    expect(hsScores(input({ regions: [{ region: 'axl', nodules: 4, abscesses: 0, drainingTunnels: 0, hurley: 1 }] })).category).toBe('moderate');
    expect(hsScores(input({ regions: [{ region: 'axl', nodules: 1, abscesses: 0, drainingTunnels: 0, hurley: 1 }] })).category).toBe('mild');
    expect(hsScores(input({ regions: [{ region: 'glu', nodules: 0, abscesses: 0, drainingTunnels: 0, hurley: 3 }] })).category).toBe('severe');
    expect(hsScores(input({ regions: [{ region: 'axl', nodules: 3, abscesses: 0, drainingTunnels: 2, hurley: 2 }] })).category).toBe('severe'); // IHS4 11
    expect(hsScores(input({ failed: ['tetracycline', 'clinda_rif'] })).category).toBe('severe');
    expect(hsScores(input({ failed: ['tetracycline'] })).category).toBe('severe'); // DLQI 14 despite an adequate course
    expect(hsScores(input({ failed: ['topical'] })).category).toBe('moderate');
  });
  it('the worst area sets Hurley; a missing count leaves IHS4 unworked', () => {
    const s = hsScores(input({ regions: [{ region: 'axl', nodules: 1, abscesses: 0, drainingTunnels: 0, hurley: 1 }, { region: 'grl', nodules: null, abscesses: 1, drainingTunnels: 0, hurley: 2 }] }));
    expect(s.hurley).toBe(2);
    expect(s.ihs4).toBeNull();
    expect(s.countsComplete).toBe(false);
  });
});

describe('HS plan: the worked example (protocol Appendix B)', () => {
  const p = hsPlan(input());
  it('routine, no red flags, moderate', () => {
    expect(p.urgency).toBe('routine');
    expect(p.redFlags).toEqual([]);
    expect(p.scores.category).toBe('moderate');
  });
  it('doxycycline 100 mg twice daily for 12 weeks, with a pregnancy test first', () => {
    const d = active(p, 'doxycycline')!;
    expect(d.med.dose).toBe('100 mg');
    expect(d.med.duration).toBe('12 weeks');
    expect(d.preStart.join(' ')).toMatch(/Pregnancy test/);
    expect(line(p, 'preg')).toBeTruthy();
  });
  it('step 2 is the written next step, never a second active antibiotic course', () => {
    expect(meds(p).some(l => l.drug === 'clinda_rif')).toBe(false);
    expect(p.nextStepIfNoResponse).toMatch(/clindamycin 300 mg \+ rifampicin 300 mg twice daily for 10–12 weeks after a TB screen/);
  });
  it('metformin for BMI 33; intralesional triamcinolone; silver nitrate; deroofing planned; topical clindamycin not used', () => {
    expect(active(p, 'metformin')?.why).toMatch(/BMI 33/);
    expect(active(p, 'triamcinolone_il')).toBeTruthy();
    expect(active(p, 'silver_nitrate')).toBeTruthy();
    expect((line(p, 'deroof') as { withheld?: string }).withheld).toBeUndefined();
    expect(meds(p).some(l => l.drug === 'clinda_topical')).toBe(false);
  });
  it('simple I&D as definitive treatment is excluded with the reason', () => {
    expect((line(p, 'no_iandd') as { withheld?: string }).withheld).toMatch(/Recurrence is near-certain/);
  });
  it('screening: HbA1c, FBC, CRP, HIV; review in 4–6 weeks', () => {
    for (const id of ['hba1c', 'fbc', 'crp', 'hiv']) expect(line(p, id), id).toBeTruthy();
    expect(p.reviewDays).toBe(42);
  });
  it('alternatives are options, not active medicines; the pain plan is written, never a second paracetamol line', () => {
    expect(meds(p).filter(l => l.role === 'option').map(l => l.drug)).toEqual(expect.arrayContaining(['zinc']));
    expect(meds(p).some(l => l.drug === 'paracetamol' || l.drug === 'ibuprofen')).toBe(false);
    expect((line(p, 'pain') as { text: string }).text).toMatch(/^Pain plan: paracetamol 1 g every 6–8 hours \(Max 4 g\/day; 2–3 g\/day if low weight/);
  });
});

describe('HS plan: every medicine checked against the patient', () => {
  it('pregnancy: no tetracyclines or rifampicin; clindamycin alone suggested', () => {
    const p = hsPlan(input({ tb: 'none' }, { pregnant: 'yes' }));
    expect(meds(p).find(l => l.drug === 'doxycycline')?.withheld).toMatch(/Pregnancy/);
    expect(meds(p).find(l => l.drug === 'lymecycline')?.withheld).toMatch(/Pregnancy/);
    expect(meds(p).find(l => l.drug === 'clinda_rif')?.withheld).toMatch(/Pregnancy/);
    expect(line(p, 'clinda_alone')).toBeTruthy();
    expect(line(p, 'pregnancy')).toBeTruthy();
  });
  it('under 12: no tetracyclines', () => {
    expect(hsExclusion('doxycycline', input({}, { ageYears: 10 }))).toMatch(/Under 12/);
  });
  it('TB unknown blocks rifampicin and biologics; active TB too', () => {
    expect(hsExclusion('clinda_rif', input({ tb: null }))).toMatch(/TB status not known/);
    expect(hsExclusion('adalimumab', input({ tb: 'unknown' }))).toMatch(/TB screen first/);
    expect(hsExclusion('adalimumab', input({ tb: 'active' }))).toMatch(/Active TB/);
    expect(hsExclusion('clinda_rif', input({ tb: 'none' }))).toBeNull();
  });
  it('dapsone needs a normal G6PD; spironolactone and the pill are for women; metformin stops under eGFR 30', () => {
    expect(hsExclusion('dapsone', input({ g6pd: 'deficient' }))).toMatch(/G6PD deficient/);
    expect(hsExclusion('dapsone', input({ g6pd: null }))).toMatch(/G6PD not known/);
    expect(hsExclusion('dapsone', input({ g6pd: 'normal' }))).toBeNull();
    expect(hsExclusion('spironolactone', input({}, { sex: 'male' }))).toMatch(/Women only/);
    expect(hsExclusion('coc', input({}, { smoker: true, ageYears: 40 }))).toMatch(/Smoker over 35/);
    expect(hsExclusion('metformin', input({}, { egfr: 25 }))).toMatch(/eGFR 25/);
    expect(hsExclusion('acitretin', input({}, { ageYears: 30 }))).toMatch(/able to conceive/);
    expect(hsExclusion('acitretin', input({}, { sex: 'male' }))).toBeNull();
    expect(hsExclusion('amox_clav', input({}, { penicillinAllergy: true }))).toMatch(/Penicillin allergy/);
    expect(hsExclusion('ibuprofen', input({}, { egfr: 50 }))).toMatch(/Renal/);
  });
  it('a tetracycline failed: clindamycin + rifampicin becomes the active step (TB known)', () => {
    const p = hsPlan(input({ failed: ['tetracycline'], dlqi: 4, tb: 'none' }));
    expect(p.scores.category).toBe('moderate');
    expect(active(p, 'clinda_rif')?.preStart.join(' ')).toMatch(/Exclude active TB/);
    expect(line(p, 'alt')).toBeTruthy();
    expect(meds(p).some(l => l.drug === 'doxycycline')).toBe(false);
  });
});

describe('HS plan: severe disease and resources', () => {
  const severe = (p: Partial<HsInput> = {}) => input({ regions: [{ region: 'glu', nodules: 4, abscesses: 3, drainingTunnels: 4, hurley: 3 }], ...p });
  it('biologics unavailable: a resource gap, the non-biologic pathway and wide excision', () => {
    const p = hsPlan(severe({ tb: 'none', g6pd: 'deficient' }));
    expect(p.scores.category).toBe('severe');
    expect(meds(p).find(l => l.drug === 'adalimumab')?.withheld).toMatch(/Not available/);
    expect(p.gaps.map(g => g.ideal).join(' ')).toMatch(/Adalimumab/);
    expect(active(p, 'clinda_rif')).toBeTruthy();
    expect(meds(p).find(l => l.drug === 'dapsone')?.withheld).toMatch(/G6PD deficient/);
    expect(line(p, 'wide_excision')).toBeTruthy();
  });
  it('biologic available and TB screened: adalimumab is active with its screening; others written as alternatives', () => {
    const p = hsPlan(severe({ tb: 'none', unavailable: [] }));
    expect(active(p, 'adalimumab')?.med.dose).toMatch(/160 mg week 0, 80 mg week 2/);
    expect(line(p, 'hep')).toBeTruthy();
    expect((line(p, 'bio_alternatives') as { text: string }).text).toMatch(/Secukinumab 300 mg/);
    expect(p.reviewDays).toBe(28);
  });
  it('TB not known: provisional, nothing systemic active, TB screen asked for', () => {
    const p = hsPlan(severe({ unavailable: [] }));
    expect(p.provisional).toBe(true);
    expect(p.missing.join(' ')).toMatch(/TB status/);
    expect(active(p, 'adalimumab')).toBeUndefined();
    expect(active(p, 'clinda_rif')).toBeUndefined();
    expect(line(p, 'tb')).toBeTruthy();
  });
  it('prednisolone bridge is worked out per kg and written as an option', () => {
    const pred = meds(hsPlan(severe({ tb: 'none' }))).find(l => l.drug === 'prednisolone')!;
    expect(pred.role).toBe('option');
    expect(pred.med.weightBasis).toMatch(/90 kg = 45 mg/);
  });
});

describe('HS red flags come first (protocol Section 6)', () => {
  it('sepsis, thoughts of self-harm, NSTI → emergency; SCC and a teratogen in pregnancy → urgent', () => {
    const f = hsRedFlags(input({
      suicidalThoughts: 'yes', findings: ['nsti_signs', 'nonhealing_ulcer'], currentDrugs: ['tetracycline'],
    }, { pregnant: 'yes', vitals: { temperature: 38.6, pulse: 118, sbp: 110, rr: 20, confused: false } }));
    const ids = f.map(x => `${x.id}:${x.level}`);
    expect(ids).toEqual(expect.arrayContaining(['sepsis:emergency', 'suicidal:emergency', 'nsti:emergency', 'scc:urgent', 'teratogen:urgent']));
    const p = hsPlan(input({ suicidalThoughts: 'yes' }));
    expect(p.urgency).toBe('emergency');
    expect(p.lines[1].id).toBe('flag_suicidal');
  });
  it('fever alone is not sepsis', () => {
    expect(hsRedFlags(input({}, { vitals: { temperature: 38.5, pulse: 90, sbp: 120, rr: 18, confused: false } }))).toEqual([]);
  });
});

describe('HS acute flare overlay (protocol 5.4)', () => {
  it('a single fluctuant abscess: relief-only drainage with deroofing planned; cellulitis: swab and amoxicillin-clavulanate (clindamycin if penicillin allergy)', () => {
    const p = hsPlan(input({ acuteFlareNow: true, findings: ['fluctuant_abscess', 'cellulitis'] }));
    expect((line(p, 'iandd') as { text: string }).text).toMatch(/FOR RELIEF ONLY.*Recurrence is expected/);
    expect(line(p, 'swab')).toBeTruthy();
    expect(active(p, 'amox_clav')?.med.duration).toBe('7 days');
    expect(p.reviewDays).toBe(14);
    const allergic = hsPlan(input({ acuteFlareNow: true, findings: ['cellulitis'] }, { penicillinAllergy: true }));
    expect(active(allergic, 'clinda_cellulitis')?.med.dose).toBe('300–450 mg');
  });
});

describe('HS review (protocol Sections 8 and 10.3)', () => {
  const base = { nodules: 4, abscesses: 2, drainingTunnels: 1, hurley: 2 as const, pain: 7, dlqi: 14 };
  const rv = (cur: Partial<HsReviewInput['current']>, o: Partial<HsReviewInput> = {}) => hsReview({
    baseline: base, current: { ...base, phq2: 1, flaresSinceLast: 0, ...cur }, step: 'tetracycline', weeksOnStep: 12, adherence: 'good', sideEffects: 'none', ...o,
  });
  it('HiSCR50 needs a 50% AN drop with no more abscesses or tunnels; HiSCR is not applicable under a baseline AN of 3', () => {
    const r = rv({ nodules: 1, abscesses: 1, drainingTunnels: 1, pain: 2, dlqi: 4 });
    expect([r.anChangePct, r.hiscr50, r.hiscr75]).toEqual([67, 'achieved', 'not_achieved']);
    expect(hsReview({ baseline: { ...base, nodules: 1, abscesses: 1 }, current: { ...base, nodules: 0, abscesses: 0, phq2: 0, flaresSinceLast: 0 }, step: null, weeksOnStep: null, adherence: null, sideEffects: null }).hiscr50).toBe('not_applicable');
  });
  it('controlled at the end of the antibiotic course: stop the oral antibiotic; draining tunnel left → deroof', () => {
    const r = rv({ nodules: 1, abscesses: 0, drainingTunnels: 1, pain: 2, dlqi: 4 });
    expect(r.response).toBe('controlled');
    expect(r.action).toMatch(/stop the oral antibiotic/);
    expect(r.fixedLesions).toBe(true);
    expect(r.nextReviewDays).toBe(84);
  });
  it('worsening outranks poor adherence; intolerance outranks poor adherence', () => {
    expect(rv({ abscesses: 4 }, { adherence: 'poor' }).response).toBe('worsening');
    expect(rv({}, { adherence: 'poor', sideEffects: 'stopped' }).response).toBe('intolerance');
    expect(rv({}, { adherence: 'partial' }).response).toBe('poor_adherence');
  });
  it('under 25% after an adequate course is non-response (step up); before 12 weeks it is too early to call', () => {
    const r = rv({ nodules: 4, abscesses: 2 });
    expect(r.response).toBe('non_response');
    expect(r.action).toMatch(/clindamycin 300 mg \+ rifampicin/);
    const early = rv({ nodules: 4, abscesses: 2 }, { weeksOnStep: 5 });
    expect(early.response).toBe('partial_response');
    expect(early.reasoning).toMatch(/too early/);
  });
});

describe('HS follow-up values', () => {
  it('works out AN count, IHS4 and the response from the visit counts', () => {
    const v = withHsComputed({ hs_nodules: 1, hs_abscesses: 1, hs_draining_tunnels: 1, pain_score: 2, hs_dlqi: 3, hs_flare_count: 0, hs_step: 'Doxycycline / tetracycline', hs_weeks_on_step: 12, treatment_adherence: 'Good', hs_side_effects: 'None', hs_ihs4: 99 },
      { hs_nodules: 4, hs_abscesses: 2, hs_draining_tunnels: 1, pain_score: 7, hs_dlqi: 14 });
    expect([v.hs_an_count, v.hs_ihs4, v.hs_response]).toEqual([2, 7, 'Controlled']);
    expect(hsReviewFromValues({}, {})).toBeNull();
  });
});

describe('HS through the clerking plan', () => {
  const data = clerking({
    complaints: [complaint('cond_hidradenitis', 'Hidradenitis suppurativa', {
      hs_duration: 'Over 2 years', hs_flares_3m: 3, hs_pain: 7, hs_dlqi: 14, hs_phq2: 1, hs_previous: ['Incision and drainage', 'Antibiotic courses'],
      hs_unavailable: ['Biologics (adalimumab / biosimilar, secukinumab, bimekizumab, infliximab)'],
    })],
    exam: { cond_hidradenitis_exam: { hs_ex_regions: ['Left armpit'], hs_r_axl_nod: 2, hs_r_axl_abs: 1, hs_r_axl_dt: 1, hs_r_axl_hurley: 'II — tunnels and scarring, lesions widely separated', hs_ex_findings: ['Hypergranulation tissue'] } },
    vitals: { weight: 90, height: 165 },
    gyn: { pregnancy_possible: 'No' },
  });
  const plan = buildRulesPlan({ data, ctx: { ageYears: 28, sex: 'Female' } });
  const get = (id: string) => plan.lines.find(l => l.id === id);
  it('the worked example from the clerking answers', () => {
    expect(get('pr:hs')?.text).toMatch(/Hurley II; IHS4 8 \(moderate\); AN count 3.*plan category: MODERATE/);
    expect(get('med:hs_doxycycline')?.withheld).toBeUndefined();
    expect(get('med:hs_metformin')).toBeTruthy();
    expect(get('proc:hs_no_iandd')?.withheld).toMatch(/Recurrence/);
    expect(get('proc:hs_opt_zinc')?.text).toMatch(/^Option: Zinc gluconate/);
    expect(get('med:hs_doxycycline')?.source.label).toMatch(/HS care-planning protocol v1\.0/);
    expect(plan.hardRules.join(' ')).toMatch(/never from a photo alone/);
  });
  it('the first clerking is the follow-up baseline (totals, IHS4, worst Hurley)', () => {
    const b = baselineValues(data);
    expect([b.hs_nodules, b.hs_abscesses, b.hs_draining_tunnels, b.hs_an_count, b.hs_ihs4, b.hs_hurley, b.pain_score]).toEqual([2, 1, 1, 3, 8, 'II', 7]);
  });
});
