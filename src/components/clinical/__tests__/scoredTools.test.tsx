import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ScoredToolPicker from '../ScoredToolPicker';
import {
  BRADEN_TOOL, DASI_TOOL, FOUR_AT_TOOL, GCS_TOOL, MNA_SF_TOOL, MUST_TOOL, STRONG_KIDS_TOOL,
  cleanAnswers, scoreTool, scoredRange, totalAfterPick, type ScoredTool,
} from '../scoredTools';
import { interpretMust } from '../../../domains/clinician-assistant/services/riskCalculators';
import { bradenBand } from '../../../domains/riskScores/scoring';

const all = (tool: ScoredTool, pick: 'min' | 'max') =>
  Object.fromEntries(tool.items.map(i => [i.id, (pick === 'min' ? Math.min : Math.max)(...i.options.map(o => o.value))]));

describe('scored tools: totals and bands', () => {
  it('ranges match the published scales', () => {
    expect(scoredRange(BRADEN_TOOL)).toEqual([6, 23]);
    expect(scoredRange(MUST_TOOL)).toEqual([0, 6]);
    expect(scoredRange(GCS_TOOL)).toEqual([3, 15]);
    expect(scoredRange(FOUR_AT_TOOL)).toEqual([0, 12]);
    expect(scoredRange(DASI_TOOL)).toEqual([0, 58.2]);
    expect(scoredRange(MNA_SF_TOOL)).toEqual([0, 14]);
    expect(scoredRange(STRONG_KIDS_TOOL)).toEqual([0, 5]);
  });

  it('no band until every item is picked; a blank is never a zero', () => {
    const r = scoreTool(GCS_TOOL, { eye: 4, verbal: 5 });
    expect(r.complete).toBe(false);
    expect(r.band).toBeUndefined();
    expect(r.missing).toEqual(['motor']);
    expect(r.score).toBe(9);
  });

  it('Braden uses the existing band and pressure-care plan lines', () => {
    const r = scoreTool(BRADEN_TOOL, { sensoryPerception: 2, moisture: 2, activity: 2, mobility: 2, nutrition: 2, frictionShear: 2 }, { inpatient: false });
    expect(r.score).toBe(12);
    expect(bradenBand(12)).toBe('high');
    expect(r.band?.label).toBe('High risk');
    expect(r.band?.severity).toBe('high');
    expect(r.band?.recommendations.some(l => l.startsWith('Urgent: Pressure-injury prevention bundle'))).toBe(true);
    expect(r.band?.recommendations.some(l => /Moisture management/.test(l))).toBe(true);
    // home care: no ward "reassess daily" line
    expect(r.band?.recommendations.some(l => /Reassess Braden daily/.test(l))).toBe(false);
    const top = scoreTool(BRADEN_TOOL, all(BRADEN_TOOL, 'max'));
    expect(top.score).toBe(23);
    expect(top.band?.label).toBe('No risk');
  });

  it('MUST follows interpretMust', () => {
    for (const total of [0, 1, 2, 4]) {
      const answers = total === 4 ? { bmi_score: 2, weight_loss_score: 0, acute_disease_score: 2 } : { bmi_score: Math.min(total, 2), weight_loss_score: 0, acute_disease_score: 0 };
      const r = scoreTool(MUST_TOOL, answers);
      expect(r.score).toBe(total);
      expect(r.band?.recommendations).toEqual([interpretMust(total).interpretation]);
    }
  });

  it('GCS bands', () => {
    expect(scoreTool(GCS_TOOL, all(GCS_TOOL, 'min')).band?.severity).toBe('high');
    expect(scoreTool(GCS_TOOL, { eye: 3, verbal: 4, motor: 5 }).band?.label).toBe('Moderate (GCS 9–12)');
    expect(scoreTool(GCS_TOOL, all(GCS_TOOL, 'max')).band?.label).toBe('Normal (GCS 15)');
  });

  it('4AT and DASI bands match the fitness engine wording', () => {
    expect(scoreTool(FOUR_AT_TOOL, { alertness: 0, amt4: 1, attention: 0, acuteChange: 4 }).band?.label).toBe('Possible delirium');
    expect(scoreTool(FOUR_AT_TOOL, { alertness: 0, amt4: 1, attention: 1, acuteChange: 0 }).band?.label).toBe('Possible cognitive impairment');
    const dasi = scoreTool(DASI_TOOL, { ...Object.fromEntries(DASI_TOOL.items.map(i => [i.id, 0])), selfCare: 2.75, stairsHill: 5.5 });
    expect(dasi.score).toBe(8.25);
    expect(dasi.band?.label).toBe('Poor functional capacity');
  });

  it('cleanAnswers drops unknown items and impossible values', () => {
    expect(cleanAnswers(GCS_TOOL, { eye: 4, verbal: 9, motor: '6', stray: 1 })).toEqual({ eye: 4, motor: 6 });
    expect(cleanAnswers(GCS_TOOL, null)).toEqual({});
  });

  it('totalAfterPick: sum when complete, old total only while nothing is picked', () => {
    expect(totalAfterPick({}, scoreTool(MUST_TOOL, {}), 2)).toBe(2);
    expect(totalAfterPick({ bmi_score: 1 }, scoreTool(MUST_TOOL, { bmi_score: 1 }), 2)).toBeNull();
    const a = { bmi_score: 1, weight_loss_score: 1, acute_disease_score: 0 };
    expect(totalAfterPick(a, scoreTool(MUST_TOOL, a), 0)).toBe(2);
  });
});

describe('ScoredToolPicker (markup; picking is checked in the browser)', () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('shows an old typed total when no item was recorded', () => {
    const html = renderToStaticMarkup(<ScoredToolPicker tool={BRADEN_TOOL} answers={undefined} legacyTotal={14} onChange={() => {}} />);
    expect(text(html)).toMatch(/Recorded earlier as a total: 14/);
  });

  it('shows the running total while items are missing', () => {
    const html = renderToStaticMarkup(<ScoredToolPicker tool={GCS_TOOL} answers={{ eye: 1, verbal: 1 }} onChange={() => {}} />);
    expect(text(html)).toMatch(/Running total 2 — 1 item still to pick/);
  });

  it('shows the total, band and recommendations when complete', () => {
    const html = renderToStaticMarkup(<ScoredToolPicker tool={GCS_TOOL} answers={{ eye: 1, verbal: 1, motor: 1 }} onChange={() => {}} />);
    expect(text(html)).toMatch(/Glasgow Coma Scale 3 \(range 3–15\) — Severe/);
    expect(text(html)).toMatch(/protect the airway/);
  });

  it('one drop-down per item, each with a blank choice', () => {
    const html = renderToStaticMarkup(<ScoredToolPicker tool={BRADEN_TOOL} answers={{}} onChange={() => {}} />);
    expect(html.match(/<select/g)?.length).toBe(6);
    expect(html.match(/— choose —/g)?.length).toBe(6);
    expect(html).toContain('1 Completely limited');
  });
});
