import { describe, expect, it } from 'vitest';
import { assessFitness } from '../engine';
import { buildFitnessNote, citationsUsed } from '../note';
import { buildAssistedPayload, leaksHiv, parseAssisted, assistedFailureText } from '../assisted';
import { mealPlanHandoff, mealPlanUrl, readMealPlanPreset } from '../mealPlanHandoff';
import { base, daysAgo, has, meds, withLabs } from './fixtures';

const hivCase = () => {
  const i = withLabs(base({ conditions: has('hiv', 'diabetes'), diagnoses: ['HIV on ART', 'Type 2 diabetes'], medications: meds('Tenofovir/lamivudine/dolutegravir', 'Metformin 500 mg'), hiv: { onArt: true, regimen: 'TLD' } }), { cd4: 450, viralLoad: 20, hba1c: 7.0 });
  return { i, a: assessFitness(i) };
};

describe('recommended note and export', () => {
  it('the note carries the verdict, the nutrition paragraph and the engine version', () => {
    const { i, a } = hivCase();
    const note = buildFitnessNote(a, i, { includeHiv: true });
    expect(note).toMatch(/OVERALL: /);
    expect(note).toMatch(/Nutrition plan and monitoring/);
    expect(note).toMatch(/surgical-fitness 1\.0/);
    expect(note).toMatch(/HIV/);
  });
  it('HIV is left out of the shareable export by default', () => {
    const { i, a } = hivCase();
    const shared = buildFitnessNote(a, i, { includeHiv: false });
    expect(leaksHiv(shared)).toBe(false);
    expect(shared).toMatch(/diabetes/i);
    expect(citationsUsed(a, false)).not.toContain('liverpoolHiv');
  });
  it('lists the cited sources used', () => {
    const { a } = hivCase();
    expect(citationsUsed(a, true).length).toBeGreaterThan(3);
  });
});

describe('Assisted analysis payload', () => {
  it('carries no identifiers and gives dates as days ago', () => {
    const { i, a } = hivCase();
    const json = JSON.stringify(buildAssistedPayload(i, a, { includeHiv: true }));
    expect(json).not.toMatch(/2026-1/);
    expect(json).toMatch(/days ago/);
    expect(json).toMatch(/adult 40–44 years/);
  });
  it('drops HIV details when the clinician switches them off', () => {
    const { i, a } = hivCase();
    const json = JSON.stringify(buildAssistedPayload(i, a, { includeHiv: false }));
    expect(leaksHiv(json)).toBe(false);
    expect(json).toMatch(/Metformin/);
  });
  it('parses a reply tolerantly and bounds it', () => {
    const r = parseAssisted('Here: {"overall":{"agree":"partly","verdict":"optimise","reason":"x"},"domains":[{"id":"renal","agree":"agree","comment":"ok"}],"missed":["echo"],"improvedNote":"[PATIENT] is fit"}')!;
    expect(r.overall?.agree).toBe('partly');
    expect(r.domains).toHaveLength(1);
    expect(r.caveats).toEqual([]);
    expect(parseAssisted('not json')).toBeNull();
  });
  it('failure text never names the provider', () => {
    expect(assistedFailureText('Claude is not configured (ANTHROPIC_API_KEY missing)')).not.toMatch(/Claude|Anthropic/i);
  });
});

describe('meal-plan hand-off', () => {
  it('passes the middle of each target to the existing planner and reads it back', () => {
    const i = base({ nutrition: { largeWound: true }, conditions: has('lowerLimbWound') });
    const a = assessFitness(i);
    expect(a.mealPlan).not.toBeNull();
    const h = mealPlanHandoff('p-1', a.mealPlan!);
    expect(h.energyKcal).toBe(Math.round((a.mealPlan!.energyKcal!.low + a.mealPlan!.energyKcal!.high) / 2));
    const url = mealPlanUrl(h);
    expect(url).toMatch(/^\/nutrition\?patientId=p-1&tab=meal-plans&from=surgical-fitness/);
    const back = readMealPlanPreset(new URL(url, 'https://x').searchParams)!;
    expect(back.energyKcal).toBe(h.energyKcal);
    expect(back.proteinG).toBe(h.proteinG);
    expect(readMealPlanPreset(new URLSearchParams('patientId=p-1'))).toBeNull();
  });
  it('a dialysis patient hands over no fluid figure', () => {
    const i = withLabs(base({ conditions: has('ckd', 'dialysis') }), { creatinine: 700 }, 1);
    const h = mealPlanHandoff('p-2', assessFitness(i).mealPlan!);
    expect(h.fluidMl).toBeNull();
    expect(mealPlanUrl(h)).not.toMatch(/fluid=/);
    void daysAgo;
  });
});
