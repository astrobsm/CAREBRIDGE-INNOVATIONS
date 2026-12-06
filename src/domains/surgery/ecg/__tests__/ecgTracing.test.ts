import { describe, expect, it } from 'vitest';
import type { WaveformAnalysis } from '../../../clinician-assistant/services/ecg/types';
import type { EcgField, EcgReading } from '../../fitness/types';
import { parseEcgReply } from '../../fitness/imaging';
import {
  axisCategory, buildDraft, compareReadings, ecgSummary, engineReading, engineRhythm, engineUnreadable, tracingSuggestions,
} from '../ecgTracing';

function analysis(over: { m?: Partial<WaveformAnalysis['measurements']>; label?: string; features?: string[]; score?: number } = {}): WaveformAnalysis {
  return {
    digitised: {} as WaveformAnalysis['digitised'],
    beats: [],
    measurements: {
      heartRateBpm: 72, rrMeanSec: 0.83, rrSdSec: 0.02, rrIrregularity: 0.02, prMs: 160, qrsMs: 90, qtMs: 380, qtcBazettMs: 417, qtcFridericiaMs: 410,
      axisDeg: 45, pAxisDeg: 50, beats: 10, st: [], amplitudes: [], atrialRateBpm: null, pWavePresent: true, pWaveConsistent: true, pacingSpikes: 0,
      ...over.m,
    },
    rhythm: { label: over.label ?? 'Sinus rhythm', featureKeys: [], regular: true, narrative: '', confidence: 0.75 },
    features: over.features ?? [],
    statements: [],
    quality: { score: over.score ?? 0.8, notes: [], warnings: [] },
  };
}

const claude = (r: Partial<EcgReading>): EcgReading => ({ origin: 'assisted', ...r });

/** Every field with a value marked confirmed. */
function confirmAll(r: EcgReading): EcgReading {
  const confirm: Partial<Record<EcgField, 'confirmed'>> = {};
  for (const k of Object.keys(r) as EcgField[]) if (r[k] != null) confirm[k] = 'confirmed';
  return { ...r, origin: 'assisted', confirm };
}

describe('engine reading', () => {
  it('maps the engine rhythm labels', () => {
    expect(engineRhythm('Sinus bradycardia')).toBe('sinus');
    expect(engineRhythm('Atrial fibrillation')).toBe('af');
    expect(engineRhythm('Broad complex tachycardia — ventricular tachycardia until proven otherwise')).toBe('vt');
    expect(engineRhythm('Regular narrow complex tachycardia — supraventricular tachycardia')).toBe('svt');
    expect(engineRhythm('Rhythm could not be determined')).toBeNull();
    expect(engineRhythm('Junctional rhythm')).toBe('other');
  });
  it('turns measurements and features into draft fields, and never reports a negative it did not measure', () => {
    const r = engineReading(analysis({ features: ['avb1', 'lbbb', 'lvh'] }));
    expect(r).toMatchObject({ rate: 72, rhythm: 'sinus', prMs: 160, qrsMs: 90, qtcMs: 417, axis: '45°', avBlock: 'first', bundleBranchBlock: 'lbbb', lvh: true });
    expect(r.acuteIschaemia).toBeNull();
    expect(r.confirm?.rate).toBe('draft');
  });
  it('is unreadable when there is no analysis or the quality is low', () => {
    expect(engineUnreadable(null, 'No grid found')).toMatch(/could not read.*No grid/);
    expect(engineUnreadable(analysis({ score: 0.2 }), null)).toMatch(/quality is low \(20%\)/);
    expect(engineUnreadable(analysis(), null)).toBeNull();
  });
});

describe('disagreement rules', () => {
  const e = engineReading(analysis());
  const fields = (c: Partial<EcgReading>) => compareReadings(e, claude(c), null).map(d => d.field);

  it('agrees when values are within tolerance', () => {
    expect(compareReadings(e, claude({ rate: 76, rhythm: 'sinus', prMs: 170, qrsMs: 100, qtcMs: 440, axis: 'normal' }), null)).toEqual([]);
  });
  it('flags rate beyond 10 bpm or beyond 10%', () => {
    expect(fields({ rate: 84 })).toEqual(['rate']); // 12 bpm
    expect(fields({ rate: 80 })).toEqual([]); // 8 bpm, exactly 10% of 80 — not above
    const slow = engineReading(analysis({ m: { heartRateBpm: 40 } }));
    expect(compareReadings(slow, claude({ rate: 45 }), null).map(d => d.field)).toEqual(['rate']); // 5 bpm = 11%
    expect(fields({ rate: 79 })).toEqual([]); // 7 bpm, 8.9%
  });
  it('flags a different rhythm, QTc > 40 ms, QRS > 20 ms and PR > 40 ms', () => {
    expect(fields({ rhythm: 'af' })).toEqual(['rhythm']);
    expect(fields({ qtcMs: 460 })).toEqual(['qtcMs']); // 43
    expect(fields({ qtcMs: 457 })).toEqual([]); // 40
    expect(fields({ qrsMs: 112 })).toEqual(['qrsMs']); // 22
    expect(fields({ qrsMs: 110 })).toEqual([]);
    expect(fields({ prMs: 210 })).toEqual(['prMs']);
  });
  it('does not compare a field Claude could not determine', () => {
    expect(fields({ rhythm: 'cannot_determine', rate: null })).toEqual([]);
  });
  it('flags axis by degrees or by category', () => {
    expect(fields({ axis: '-45°' })).toEqual(['axis']);
    expect(fields({ axis: 'left axis deviation' })).toEqual(['axis']);
    expect(axisCategory('+120 degrees')).toBe('right');
  });
  it('flags a positive engine finding that Claude explicitly denies', () => {
    const st = engineReading(analysis({ features: ['stElevation'] }));
    expect(compareReadings(st, claude({ acuteIschaemia: false }), null).map(d => d.field)).toEqual(['acuteIschaemia']);
    expect(compareReadings(st, claude({ acuteIschaemia: null }), null)).toEqual([]);
  });
  it('flags conduction differences', () => {
    const blk = engineReading(analysis({ features: ['lbbb'] }));
    expect(compareReadings(blk, claude({ bundleBranchBlock: 'rbbb' }), null).map(d => d.field)).toEqual(['bundleBranchBlock']);
  });
  it('flags an unreadable engine and compares nothing else', () => {
    const d = compareReadings(null, claude({ rate: 72 }), 'The engine could not read the tracing.');
    expect(d).toHaveLength(1);
    expect(d[0].field).toBe('engine');
  });
  it('has nothing to compare without Claude (offline)', () => {
    expect(compareReadings(e, null, null)).toEqual([]);
  });
});

describe('working draft', () => {
  it('offers Claude first, fills gaps from the engine, and starts every field as a draft', () => {
    const d = buildDraft(engineReading(analysis()), claude({ rate: 90, rhythm: 'cannot_determine', prMs: null }));
    expect(d.reading.rate).toBe(90);
    expect(d.source.rate).toBe('claude');
    expect(d.reading.rhythm).toBe('sinus');
    expect(d.source.rhythm).toBe('engine');
    expect(d.reading.prMs).toBe(160);
    expect(Object.values(d.reading.confirm!).every(s => s === 'draft')).toBe(true);
  });
  it('a late Claude reading does not overwrite fields the clinician has reviewed', () => {
    const first = buildDraft(engineReading(analysis()), null);
    const reviewed = { ...first, reading: { ...first.reading, rate: 70, confirm: { ...first.reading.confirm, rate: 'edited' as const } } };
    const d = buildDraft(engineReading(analysis()), claude({ rate: 95, qrsMs: 100 }), reviewed);
    expect(d.reading.rate).toBe(70);
    expect(d.reading.confirm?.rate).toBe('edited');
    expect(d.reading.qrsMs).toBe(100);
  });
});

describe('suggestion rules', () => {
  const triggers = (r: Partial<EcgReading>) => tracingSuggestions(confirmAll(r as EcgReading)).map(s => s.trigger);

  it('every suggestion cites the finding that triggered it', () => {
    const all = tracingSuggestions(confirmAll({ origin: 'assisted', rhythm: 'af', rate: 120, qtcMs: 520, acuteIschaemia: true, avBlock: 'complete', bundleBranchBlock: 'lbbb', lvh: true }));
    expect(all.length).toBeGreaterThan(5);
    for (const s of all) expect(s.trigger).toBeTruthy();
    expect(all[0].level).toBe('postpone');
  });
  it('QTc prolonged → electrolytes and QT-prolonging drugs (fitness engine rule)', () => {
    const [s] = tracingSuggestions(confirmAll({ origin: 'assisted', qtcMs: 520 }));
    expect(s).toMatchObject({ level: 'optimise', trigger: 'QTc 520 ms', source: 'fitness-engine' });
    expect(s.text).toMatch(/K⁺.*Mg²⁺.*QT-prolonging/);
    expect(triggers({ qtcMs: 480 })).toEqual(['QTc 480 ms']);
  });
  it('AF → rate control, anticoagulation, defer elective surgery', () => {
    const [s] = tracingSuggestions(confirmAll({ origin: 'assisted', rhythm: 'af', rate: 88 }));
    expect(s.trigger).toBe('Rhythm atrial fibrillation');
    expect(s.text).toMatch(/rate control.*anticoagulation.*defer elective surgery/);
  });
  it('acute ischaemia → postpone, urgent cardiology', () => {
    const [s] = tracingSuggestions(confirmAll({ origin: 'assisted', acuteIschaemia: true }));
    expect(s).toMatchObject({ level: 'postpone', trigger: 'Acute ischaemia / injury pattern' });
    expect(s.text).toMatch(/postpone elective surgery.*cardiology/);
  });
  it('high-grade AV block and LBBB → postpone and refer', () => {
    expect(tracingSuggestions(confirmAll({ origin: 'assisted', avBlock: 'mobitz2' }))[0]).toMatchObject({ level: 'postpone', trigger: 'AV block Mobitz II' });
    const lbbb = tracingSuggestions(confirmAll({ origin: 'assisted', bundleBranchBlock: 'lbbb' }))[0];
    expect(lbbb).toMatchObject({ level: 'postpone', trigger: 'Bundle branch block LBBB', source: 'tracing-reader' });
    expect(lbbb.text).toMatch(/refer to cardiology/);
  });
  it('LVH → blood pressure and echo review', () => {
    const [s] = tracingSuggestions(confirmAll({ origin: 'assisted', lvh: true }));
    expect(s.trigger).toBe('LVH');
    expect(s.text).toMatch(/blood pressure.*echocardiogram/);
  });
  it('a normal confirmed ECG says so, citing the confirmed fields', () => {
    expect(tracingSuggestions(confirmAll({ origin: 'assisted', rhythm: 'sinus', rate: 72, qtcMs: 420 }))).toEqual([
      expect.objectContaining({ level: 'info', trigger: 'Confirmed fields' }),
    ]);
  });
  it('unconfirmed fields never drive a suggestion', () => {
    const draft = parseEcgReply(JSON.stringify({ rhythm: 'af', qtcMs: 540, acuteIschaemia: true }));
    expect(tracingSuggestions(draft)).toEqual([]);
    const rejected = { ...draft, confirm: { rhythm: 'rejected' as const, qtcMs: 'draft' as const, acuteIschaemia: 'confirmed' as const } };
    expect(tracingSuggestions(rejected).map(s => s.trigger)).toEqual(['Acute ischaemia / injury pattern']);
  });
});

describe('summary for the record', () => {
  it('writes the confirmed fields in one line', () => {
    expect(ecgSummary(confirmAll({ origin: 'assisted', rhythm: 'sinus', rate: 72, prMs: 160, qrsMs: 90, qtcMs: 420, acuteIschaemia: false })))
      .toBe('Sinus rhythm 72 bpm; PR 160 ms; QRS 90 ms; QTc 420 ms; no acute ischaemia [scanned, confirmed]');
  });
  it('includes edited fields and leaves out draft, rejected and "cannot determine" fields', () => {
    const r: EcgReading = {
      origin: 'assisted', rhythm: 'sinus', rate: 72, prMs: 240, qrsMs: 90, qtcMs: 480, avBlock: 'cannot_determine', lvh: true,
      confirm: { rhythm: 'confirmed', rate: 'edited', prMs: 'draft', qrsMs: 'rejected', qtcMs: 'confirmed', avBlock: 'confirmed' },
    };
    expect(ecgSummary(r)).toBe('Sinus rhythm 72 bpm; QTc 480 ms [scanned, confirmed]');
  });
  it('is empty when nothing is confirmed', () => {
    expect(ecgSummary(parseEcgReply(JSON.stringify({ rate: 72, rhythm: 'sinus' })))).toBe('');
    expect(ecgSummary(null)).toBe('');
  });
});
