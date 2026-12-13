import { describe, it, expect } from 'vitest';
import { doseAmounts, hsCheckAiLines, hsExcludedInRules, hsProtocolBrief } from '../hsAiCheck';
import { buildRulesPlan } from '../../../clinical/clerkingPlan/rulesPlan';
import { buildPlanPrompt, draftToLines, type AiPlanDraft } from '../../../clinical/clerkingPlan/aiPlan';
import { clerking, complaint } from '../../../clinical/clerkingPlan/__tests__/fixtures';

/** A fictional HS clerking (no real data). */
function hsClerking(o: { pregnant?: boolean; tb?: string; failed?: string[]; unavailable?: string[] } = {}) {
  return clerking({
    complaints: [complaint('cond_hidradenitis', 'Hidradenitis suppurativa', {
      hs_duration: 'Over 2 years', hs_flares_3m: 3, hs_pain: 7, hs_dlqi: 4, hs_phq2: 1,
      ...(o.tb ? { hs_tb: o.tb } : {}), ...(o.failed ? { hs_failed: o.failed } : {}), ...(o.unavailable ? { hs_unavailable: o.unavailable } : {}),
    })],
    exam: { cond_hidradenitis_exam: { hs_ex_regions: ['Left armpit'], hs_r_axl_nod: 2, hs_r_axl_abs: 1, hs_r_axl_dt: 1, hs_r_axl_hurley: 'II — tunnels and scarring, lesions widely separated' } },
    vitals: { weight: 70, height: 170 },
    gyn: { pregnancy_possible: o.pregnant ? 'Pregnancy confirmed' : 'No' },
  });
}
const ctx = { ageYears: 30, sex: 'Female' };
const draft = (medications: AiPlanDraft['medications']): AiPlanDraft => ({
  assessment: 'x', problems: [], investigations: [], medications, procedures: [], nutrition: [], counsellingPoints: [], monitoring: [], followUp: [], referrals: [], unknowns: [], hardRulesQuoted: [],
});
const m = (drug: string, dose: string) => ({ drug, dose, route: 'oral', frequency: 'twice daily', duration: '12 weeks', weightBasis: '', cautions: [] });

describe('the HS protocol in Claude\'s prompt', () => {
  it('the brief carries the staging, the rules and the dose table', () => {
    const b = hsProtocolBrief();
    expect(b).toMatch(/IHS4 = nodules \+ 2 × abscesses \+ 4 × draining tunnels/);
    expect(b).toMatch(/specialist dosing required/);
    expect(b).toMatch(/- Doxycycline: 100 mg, oral, twice daily/);
    expect(b).toMatch(/- Adalimumab \(or biosimilar\): 160 mg week 0/);
  });
  it('is sent only when hidradenitis is in the plan', () => {
    const data = hsClerking();
    const rules = buildRulesPlan({ data, ctx });
    expect(buildPlanPrompt({ data, ctx, rules })).toMatch(/HIDRADENITIS SUPPURATIVA: follow the practice's HS care-planning protocol v1\.0/);
    const other = clerking({ complaints: [complaint('cond_syndactyly', 'Syndactyly', { syn_webs: ['Middle–ring (3rd web)'] })] });
    expect(buildPlanPrompt({ data: other, ctx, rules: buildRulesPlan({ data: other, ctx }) })).not.toMatch(/HIDRADENITIS/);
  });
});

describe('Claude\'s medicines checked against the HS protocol', () => {
  it('dose amounts: grams, ranges, per kg, maximums, never mg/mL', () => {
    expect(doseAmounts('1 g')).toEqual([{ lo: 1000, hi: 1000, perKg: false }]);
    expect(doseAmounts('50–150 mg')).toEqual([{ lo: 50, hi: 150, perKg: false }]);
    expect(doseAmounts('0.5 mg/kg/day')).toEqual([{ lo: 0.5, hi: 0.5, perKg: true }]);
    expect(doseAmounts('0.2–1 mL (max 40 mg per session)')).toEqual([{ lo: 0, hi: 40, perKg: false }]);
    expect(doseAmounts('10 mg/mL')).toEqual([]);
  });
  it('pregnancy: Claude\'s doxycycline is marked with the engine\'s reason', () => {
    const data = hsClerking({ pregnant: true });
    const rules = buildRulesPlan({ data, ctx });
    expect(hsExcludedInRules(rules.lines).get('doxycycline')).toMatch(/Pregnancy/);
    const lines = draftToLines(draft([m('Doxycycline', '100 mg'), m('Paracetamol', '1 g')]), rules);
    expect(lines.find(l => /Doxycycline/.test(l.text))?.withheld).toMatch(/HS care-planning protocol v1\.0: excluded for this patient — Pregnancy/);
    expect(lines.find(l => /Paracetamol/.test(l.text))?.withheld).toBeUndefined();
  });
  it('TB not known: a clindamycin + rifampicin line is marked; plain clindamycin for a flare is not', () => {
    const data = hsClerking({ failed: ['Doxycycline / other tetracycline (12 weeks)'] });
    const rules = buildRulesPlan({ data, ctx });
    const lines = draftToLines(draft([m('Clindamycin + rifampicin', '300 mg + 300 mg'), m('Clindamycin', '300 mg')]), rules);
    expect(lines.find(l => /rifampicin/.test(l.text))?.withheld).toMatch(/TB status not known/);
    expect(lines.find(l => l.text.startsWith('Clindamycin 300 mg'))?.withheld).toBeUndefined();
  });
  it('a dose off the protocol table is marked; doses inside a range or maximum, and absolute doses for a per-kg entry, are not', () => {
    const data = hsClerking({ tb: 'No TB (screened)' });
    const rules = buildRulesPlan({ data, ctx });
    const lines = draftToLines(draft([
      m('Doxycycline', '200 mg'), m('Triamcinolone acetonide (intralesional)', '20 mg'), m('Prednisolone', '35 mg'), m('Metformin', '500 mg'), m('Amlodipine', '5 mg'),
    ]), rules);
    const w = (re: RegExp) => lines.find(l => re.test(l.text))?.withheld;
    expect(w(/Doxycycline/)).toMatch(/dose differs from the protocol table \(protocol: Doxycycline 100 mg\)/);
    expect(w(/Triamcinolone/)).toBeUndefined();
    expect(w(/Prednisolone/)).toBeUndefined();
    expect(w(/Metformin/)).toBeUndefined();
    expect(w(/Amlodipine/)).toBeUndefined();
  });
  it('a G6PD not known: Claude\'s dapsone is marked from the option line', () => {
    const data = hsClerking({ tb: 'No TB (screened)', failed: ['Doxycycline / other tetracycline (12 weeks)', 'Clindamycin + rifampicin (10–12 weeks)'], unavailable: ['Biologics (adalimumab / biosimilar, secukinumab, bimekizumab, infliximab)'] });
    const rules = buildRulesPlan({ data, ctx });
    expect(hsCheckAiLines(draftToLines(draft([m('Dapsone', '100 mg')])), rules.lines)[0].withheld).toMatch(/G6PD not known/);
  });
  it('one paracetamol line in the rules plan (the plan\'s analgesia), the protocol\'s pain plan written', () => {
    const rules = buildRulesPlan({ data: hsClerking(), ctx });
    expect(rules.lines.filter(l => l.medication && /paracetamol/i.test(l.medication.drug)).length).toBe(1);
    expect(rules.lines.find(l => l.id === 'co:hs_pain')?.text).toMatch(/^Pain plan: paracetamol 1 g/);
  });
  it('plans without hidradenitis are untouched', () => {
    const other = clerking({ complaints: [complaint('cond_syndactyly', 'Syndactyly', { syn_webs: ['Middle–ring (3rd web)'] })] });
    const lines = draftToLines(draft([m('Doxycycline', '200 mg')]), buildRulesPlan({ data: other, ctx }));
    expect(lines[0].withheld).toBeUndefined();
  });
});
