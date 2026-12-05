import { describe, expect, it } from 'vitest';
import { confirmedDoppler, confirmedEcg, unconfirmedEcgFields } from '../readings';
import { ecgFromMachineText, parseDopplerReply, parseEcgReply } from '../imaging';
import { boxesToPixels, normaliseBox, planUpload } from '../redaction';

describe('ECG confirmation', () => {
  const draft = parseEcgReply(JSON.stringify({ rate: 88, rhythm: 'sinus', qtcMs: 520, avBlock: 'cannot_determine', prMs: null, lvh: true, confidence: { qtcMs: 'low' }, notes: 'blurred lateral leads' }));
  it('an assisted reading arrives as a draft: nothing reaches the engine', () => {
    expect(draft.origin).toBe('assisted');
    expect(draft.confirm).toEqual({ rate: 'draft', rhythm: 'draft', qtcMs: 'draft', avBlock: 'draft', lvh: 'draft' });
    expect(confirmedEcg(draft)).toBeNull();
    expect(unconfirmedEcgFields(draft)).toEqual(expect.arrayContaining(['rate', 'rhythm', 'qtcMs', 'lvh']));
    expect(draft.draft.confidence.qtcMs).toBe('low');
  });
  it('only confirmed or edited fields count; "cannot determine" is never used', () => {
    const r = confirmedEcg({ ...draft, avBlock: 'cannot_determine', confirm: { rate: 'confirmed', qtcMs: 'edited', lvh: 'rejected', avBlock: 'confirmed' } })!;
    expect(r.rate).toBe(88);
    expect(r.qtcMs).toBe(520);
    expect(r.lvh).toBeUndefined();
    expect(r.rhythm).toBeUndefined();
    expect(r.avBlock).toBeUndefined();
  });
  it('never invents: out-of-range or missing numbers become null', () => {
    const r = parseEcgReply('```json\n{"rate": 9999, "qtMs": "abc", "rhythm": "weird"}\n```');
    expect(r.rate).toBeNull();
    expect(r.qtMs).toBeNull();
    expect(r.rhythm).toBe('cannot_determine');
  });
  it('a manual reading is the clinician\'s own and counts', () => {
    expect(confirmedEcg({ origin: 'manual', qtcMs: 450 })?.qtcMs).toBe(450);
  });
  it('reads the common phrases of a machine interpretation', () => {
    const r = ecgFromMachineText('Sinus rhythm. Vent rate 72 bpm. PR int 210 ms. QRS dur 98 ms. QT/QTcB 420/512 ms. First degree AV block. Left ventricular hypertrophy with repolarization abnormality.');
    expect(r).toMatchObject({ origin: 'machine', rhythm: 'sinus', rate: 72, prMs: 210, qrsMs: 98, qtMs: 420, qtcMs: 512, avBlock: 'first', lvh: true, lvhStrain: true });
  });
});

describe('Doppler extraction', () => {
  it('parses per leg, lists what the report did not state, and starts as a draft', () => {
    const r = parseDopplerReply(JSON.stringify({ right: { brachialMmHg: 140, ptMmHg: 84, dpMmHg: 90, toePressureMmHg: 25, waveforms: { pt: 'monophasic' } }, left: null, conclusion: 'Right infrapopliteal disease', notStated: ['TcPO2', 'left leg'] }));
    expect(r.confirm).toEqual({ right: 'draft', conclusion: 'draft' });
    expect(r.notStated).toEqual(['TcPO2', 'left leg']);
    expect(confirmedDoppler(r)).toBeNull();
    const ok = confirmedDoppler({ ...r, confirm: { right: 'confirmed' } })!;
    expect(ok.right?.abi).toBe(0.6);
    expect(ok.right?.tbi).toBeCloseTo(0.18, 2);
    expect(ok.conclusion).toBeUndefined();
  });
});

describe('redaction before upload', () => {
  it('refuses to send an image with no redaction boxes unless "no identifiers" is confirmed', () => {
    expect(planUpload([], false).ok).toBe(false);
    expect(planUpload([], true).ok).toBe(true);
    const box = normaliseBox(0.9, 0.12, 0.1, 0.02)!;
    expect(box).toEqual({ x: 0.1, y: 0.02, w: expect.closeTo(0.8, 5), h: expect.closeTo(0.1, 5) });
    expect(planUpload([box], false)).toEqual({ ok: true, boxes: [box] });
  });
  it('maps boxes to whole pixels covering the area (rounded outwards)', () => {
    const [p] = boxesToPixels([{ x: 0.1, y: 0.02, w: 0.8, h: 0.1 }], 1000, 500);
    expect(p.x).toBe(100); expect(p.y).toBe(10);
    expect(p.x + p.w).toBeGreaterThanOrEqual(900);
    expect(p.y + p.h).toBeGreaterThanOrEqual(60);
  });
  it('ignores tiny accidental taps', () => {
    expect(normaliseBox(0.5, 0.5, 0.501, 0.501)).toBeNull();
  });
});
