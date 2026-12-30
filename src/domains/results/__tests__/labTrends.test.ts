/**
 * Results trend alerts (owner's choices 30 Dec 2026). DRAFT rules.
 * Fictional patients and values only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation } from '../../../types';
import { allSeries, buildSeries } from '../series';
import {
  LAB_TRENDS_CONFIRMED, bookedOperation, previousOf, previousText, recentTrendAlerts, trendAlerts, trendAlertsFromInvestigations, type TrendContext,
} from '../labTrends';

type Row = [name: string, value: number | string, unit: string, range: string];
const inv = (id: string, d: string, name: string, rows: Row[], patientId = 'p-test') => ({
  id, patientId, status: 'completed', name, requestedAt: d, completedAt: d, createdAt: d, updatedAt: d,
  results: rows.map(([n, v, u, r]) => ({ parameter: n, parameterName: n, value: v, unit: u, referenceRange: r, resultDate: d })),
}) as unknown as Investigation;
const series = (...invs: Investigation[]) => allSeries(buildSeries(invs, { sex: 'female' }));
const NOW = new Date('2026-12-30T12:00:00Z');
const alerts = (ctx: TrendContext, ...invs: Investigation[]) => trendAlerts(series(...invs), { now: NOW, ...ctx });
const kind = (list: ReturnType<typeof alerts>, k: string) => list.find(a => a.kind === k);
/** A dose with a unit, as an adult plan would print it (mmol/L limits are not doses). */
const ADULT_DOSE = /\b\d+(\.\d+)?\s?(mg|micrograms?|units?|mL)\b/i;

const na = (id: string, d: string, v: number, k = 4.2) => inv(id, d, 'E/U/Cr', [['Sodium', v, 'mmol/L', '135-145'], ['Potassium', k, 'mmol/L', '3.5-5.0']]);

describe('trend alerts: sodium', () => {
  it('warns when sodium rises more than 8 mmol/L in 24 hours', () => {
    const a = kind(alerts({ naHighRisk: false }, na('a', '2026-12-29T08:00:00Z', 118), na('b', '2026-12-30T06:00:00Z', 128)), 'na-fast')!;
    expect(a).toBeDefined();
    expect(a.severity).toBe('warning');
    expect(a.title).toMatch(/Sodium rose 10 mmol\/L in 22 hours \(118 → 128\)/);
    expect(a.lines.join(' ')).toMatch(/osmotic demyelination/);
    expect(a.draft).toBe(!LAB_TRENDS_CONFIRMED);
  });

  it('a fall faster than the limit warns about brain swelling', () => {
    const a = kind(alerts({ naHighRisk: false }, na('a', '2026-12-29T08:00:00Z', 160), na('b', '2026-12-30T06:00:00Z', 150)), 'na-fast')!;
    expect(a.title).toMatch(/fell 10/);
    expect(a.lines.join(' ')).toMatch(/brain swelling/);
  });

  it('a change within 8 is quiet when the high-risk answer is no', () => {
    expect(kind(alerts({ naHighRisk: false }, na('a', '2026-12-29T08:00:00Z', 120), na('b', '2026-12-30T06:00:00Z', 127)), 'na-fast')).toBeUndefined();
  });

  it('uses 6 mmol/L when high risk (or the potassium is low)', () => {
    expect(kind(alerts({ naHighRisk: true }, na('a', '2026-12-29T08:00:00Z', 120), na('b', '2026-12-30T06:00:00Z', 127)), 'na-fast')?.severity).toBe('warning');
    expect(kind(alerts({ naHighRisk: false }, na('a', '2026-12-29T08:00:00Z', 120, 3.0), na('b', '2026-12-30T06:00:00Z', 127, 3.0)), 'na-fast')?.severity).toBe('warning');
  });

  it('a 7 mmol/L change with the risk not answered is an info line, never assumed either way', () => {
    const a = kind(alerts({ naHighRisk: null }, na('a', '2026-12-29T08:00:00Z', 120), na('b', '2026-12-30T06:00:00Z', 127)), 'na-fast')!;
    expect(a.severity).toBe('info');
    expect(a.lines[0]).toMatch(/not yet answered/);
  });

  it('a change over two days is judged per 24 hours', () => {
    // 12 over 48 h = 6 per 24 h: within 8.
    expect(kind(alerts({ naHighRisk: false }, na('a', '2026-12-28T06:00:00Z', 120), na('b', '2026-12-30T06:00:00Z', 132)), 'na-fast')).toBeUndefined();
  });

  it('more than 12 in 24 hours is critical', () => {
    expect(kind(alerts({ naHighRisk: false }, na('a', '2026-12-29T08:00:00Z', 115), na('b', '2026-12-30T06:00:00Z', 129)), 'na-fast')?.severity).toBe('critical');
  });

  it('a blood gas sodium is not compared with the lab electrolytes', () => {
    const gas = inv('g', '2026-12-30T06:00:00Z', 'Arterial blood gas', [['pH', 7.4, '', '7.35-7.45'], ['Sodium', 130, 'mmol/L', '135-145']]);
    expect(kind(alerts({ naHighRisk: false }, na('a', '2026-12-29T08:00:00Z', 118), gas), 'na-fast')).toBeUndefined();
  });

  it('an impossible value is never used', () => {
    expect(kind(alerts({ naHighRisk: false }, na('a', '2026-12-29T08:00:00Z', 128), na('b', '2026-12-30T06:00:00Z', -5)), 'na-fast')).toBeUndefined();
  });
});

const cr = (id: string, d: string, v: number) => inv(id, d, 'E/U/Cr', [['Creatinine', v, 'umol/L', '45-90']]);

describe('trend alerts: creatinine (KDIGO)', () => {
  it('1.5× the lowest in 7 days is stage 1', () => {
    const a = kind(alerts({}, cr('a', '2026-12-24T08:00:00Z', 70), cr('b', '2026-12-27T08:00:00Z', 80), cr('c', '2026-12-30T08:00:00Z', 110)), 'cr-rise')!;
    expect(a.title).toMatch(/1\.6× its lowest in 7 days \(70 → 110 µmol\/L\): acute kidney injury, KDIGO stage 1/);
    expect(a.severity).toBe('warning');
  });

  it('2× is stage 2 and critical', () => {
    const a = kind(alerts({}, cr('a', '2026-12-26T08:00:00Z', 60), cr('b', '2026-12-30T08:00:00Z', 130)), 'cr-rise')!;
    expect(a.title).toMatch(/stage 2/);
    expect(a.severity).toBe('critical');
  });

  it('a rise of 26.5 µmol/L within 48 hours is stage 1', () => {
    const a = kind(alerts({}, cr('a', '2026-12-29T06:00:00Z', 90), cr('b', '2026-12-30T06:00:00Z', 120)), 'cr-rise')!;
    expect(a.title).toMatch(/up 30 µmol\/L in 24 hours/);
  });

  it('the same absolute rise over 5 days (below 1.5×) is not an alert', () => {
    expect(kind(alerts({}, cr('a', '2026-12-25T06:00:00Z', 90), cr('b', '2026-12-30T06:00:00Z', 120)), 'cr-rise')).toBeUndefined();
  });

  it('a value older than 7 days is not the baseline', () => {
    expect(kind(alerts({}, cr('a', '2026-12-10T06:00:00Z', 60), cr('b', '2026-12-30T06:00:00Z', 120)), 'cr-rise')).toBeUndefined();
  });

  it('one creatinine only: no alert (nothing assumed)', () => {
    expect(kind(alerts({}, cr('b', '2026-12-30T06:00:00Z', 300)), 'cr-rise')).toBeUndefined();
  });
});

const fbc = (id: string, d: string, hb: number, plt = 250) => inv(id, d, 'Full blood count', [['Haemoglobin', hb, 'g/dL', '12-16'], ['Platelets', plt, 'x10^9/L', '150-400']]);

describe('trend alerts: Hb and platelets', () => {
  it('Hb down 2 g/dL within 7 days warns, even when still in range', () => {
    const a = kind(alerts({}, fbc('a', '2026-12-27T08:00:00Z', 15), fbc('b', '2026-12-30T08:00:00Z', 12.5)), 'hb-fall')!;
    expect(a.title).toMatch(/Hb fell 2\.5 g\/dL since 27 Dec \(15 → 12\.5 g\/dL\)/);
    expect(a.severity).toBe('warning');
    expect(a.lines.join(' ')).toMatch(/bleeding/);
  });

  it('a fall to below 7 is critical', () => {
    expect(kind(alerts({}, fbc('a', '2026-12-28T08:00:00Z', 9), fbc('b', '2026-12-30T08:00:00Z', 6.8)), 'hb-fall')?.severity).toBe('critical');
  });

  it('a fall of 1.5 is quiet', () => {
    expect(kind(alerts({}, fbc('a', '2026-12-28T08:00:00Z', 11), fbc('b', '2026-12-30T08:00:00Z', 9.5)), 'hb-fall')).toBeUndefined();
  });

  it('platelets halving within 7 days names HIT and sepsis', () => {
    const a = kind(alerts({}, fbc('a', '2026-12-25T08:00:00Z', 12, 300), fbc('b', '2026-12-30T08:00:00Z', 12, 140)), 'plt-fall')!;
    expect(a.title).toMatch(/Platelets fell 53%.*heparin-induced thrombocytopenia \(HIT\) or sepsis/);
    expect(a.lines.join(' ')).toMatch(/4Ts/);
    expect(a.lines.join(' ')).not.toMatch(ADULT_DOSE);
  });

  it('platelets falling by less than half are quiet', () => {
    expect(kind(alerts({}, fbc('a', '2026-12-25T08:00:00Z', 12, 300), fbc('b', '2026-12-30T08:00:00Z', 12, 160)), 'plt-fall')).toBeUndefined();
  });
});

describe('trend alerts: potassium', () => {
  it('a 1.0 mmol/L change within 24 hours warns; 6 or above is critical', () => {
    const k = (id: string, d: string, v: number) => inv(id, d, 'E/U/Cr', [['Potassium', v, 'mmol/L', '3.5-5.0']]);
    expect(kind(alerts({}, k('a', '2026-12-29T20:00:00Z', 4.0), k('b', '2026-12-30T08:00:00Z', 5.1)), 'k-change')?.severity).toBe('warning');
    expect(kind(alerts({}, k('a', '2026-12-29T20:00:00Z', 5.0), k('b', '2026-12-30T08:00:00Z', 6.2)), 'k-change')?.severity).toBe('critical');
    expect(kind(alerts({}, k('a', '2026-12-29T20:00:00Z', 4.0), k('b', '2026-12-30T08:00:00Z', 4.8)), 'k-change')).toBeUndefined();
    expect(kind(alerts({}, k('a', '2026-12-28T06:00:00Z', 4.0), k('b', '2026-12-30T08:00:00Z', 5.1)), 'k-change')).toBeUndefined();
  });
});

describe('trend alerts: INR before theatre', () => {
  const inr = (d: string, v: number) => inv('i', d, 'Clotting', [['INR', v, '', '0.8-1.2']]);
  it('INR above 1.5 with an operation booked in 14 days warns', () => {
    const a = kind(alerts({ surgeries: [{ status: 'scheduled', scheduledDate: '2027-01-05T08:00:00Z' }] }, inr('2026-12-30T08:00:00Z', 1.9)), 'inr-surgery')!;
    expect(a.title).toMatch(/INR 1\.9 with an operation booked for 5 Jan/);
    expect(a.lines[0]).toMatch(/1\.5 or below/);
  });

  it('no booking, a cancelled one, or one beyond 14 days: quiet', () => {
    expect(kind(alerts({}, inr('2026-12-30T08:00:00Z', 1.9)), 'inr-surgery')).toBeUndefined();
    expect(kind(alerts({ surgeries: [{ status: 'cancelled', scheduledDate: '2027-01-05T08:00:00Z' }] }, inr('2026-12-30T08:00:00Z', 1.9)), 'inr-surgery')).toBeUndefined();
    expect(kind(alerts({ surgeries: [{ status: 'scheduled', scheduledDate: '2027-01-20T08:00:00Z' }] }, inr('2026-12-30T08:00:00Z', 1.9)), 'inr-surgery')).toBeUndefined();
  });

  it('bookedOperation ignores done and postponed operations', () => {
    expect(bookedOperation([{ status: 'completed', scheduledDate: '2027-01-02' }, { status: 'postponed', scheduledDate: '2027-01-03' }], NOW, 14)).toBeNull();
  });
});

describe('trend alerts: freshness, order and the list views', () => {
  it('maxAgeHours keeps only alerts from recent results', () => {
    const list = [fbc('a', '2026-12-20T08:00:00Z', 15), fbc('b', '2026-12-22T08:00:00Z', 12)];
    expect(trendAlerts(series(...list), { now: NOW, maxAgeHours: 48 })).toHaveLength(0);
    expect(trendAlerts(series(...list), { now: NOW, maxAgeHours: 24 * 9 })).toHaveLength(1);
  });

  it('critical alerts come first', () => {
    const list = alerts({ naHighRisk: false }, fbc('a', '2026-12-27T08:00:00Z', 15), fbc('b', '2026-12-30T08:00:00Z', 12.5), cr('c', '2026-12-26T08:00:00Z', 60), cr('d', '2026-12-30T08:00:00Z', 130));
    expect(list.map(a => a.severity)).toEqual(['critical', 'warning']);
  });

  it('reads the high-risk answer from the record text', () => {
    const invs = [na('a', '2026-12-29T08:00:00Z', 120), na('b', '2026-12-30T06:00:00Z', 127)];
    expect(trendAlertsFromInvestigations(invs, { now: NOW, recordText: 'Alcohol use disorder' })[0]?.severity).toBe('warning');
    expect(trendAlertsFromInvestigations(invs, { now: NOW, recordText: '' })[0]?.severity).toBe('info');
  });

  it('Today: one entry per patient with new warnings, most severe first', () => {
    const invs = [
      fbc('a1', '2026-12-27T08:00:00Z', 15, 250).valueOf() as Investigation, fbc('a2', '2026-12-30T08:00:00Z', 12.5),
      cr('b1', '2026-12-26T08:00:00Z', 60), cr('b2', '2026-12-30T08:00:00Z', 130),
      fbc('c1', '2026-12-01T08:00:00Z', 15), fbc('c2', '2026-12-03T08:00:00Z', 11),
    ];
    invs[0] = { ...invs[0], patientId: 'p-a' }; invs[1] = { ...invs[1], patientId: 'p-a' };
    invs[2] = { ...invs[2], patientId: 'p-b' }; invs[3] = { ...invs[3], patientId: 'p-b' };
    invs[4] = { ...invs[4], patientId: 'p-c' }; invs[5] = { ...invs[5], patientId: 'p-c' };
    const out = recentTrendAlerts(invs, [{ id: 'p-a', gender: 'female' }, { id: 'p-b', gender: 'male' }, { id: 'p-c' }], [], NOW);
    expect(out.map(o => o.patientId)).toEqual(['p-b', 'p-a']);
  });
});

describe('trend line under each value', () => {
  it('shows the previous value, date and change', () => {
    const s = series(na('a', '2026-12-29T10:00:00Z', 126), na('b', '2026-12-30T06:00:00Z', 132)).find(x => x.key === 'na');
    const p = previousOf(s, 'b')!;
    expect(previousText(p)).toBe('Previous 126 on 29 Dec (+6 in 20 h)');
    expect(previousOf(s, 'a')).toBeNull();
  });
});

describe('wording', () => {
  it('never names the drafting tool on screen, and gives no adult doses', () => {
    const list = alerts({ naHighRisk: false, surgeries: [{ status: 'scheduled', scheduledDate: '2027-01-05T08:00:00Z' }] },
      na('a', '2026-12-29T08:00:00Z', 118), na('b', '2026-12-30T06:00:00Z', 128),
      cr('c', '2026-12-26T08:00:00Z', 60), cr('d', '2026-12-30T08:00:00Z', 130),
      fbc('e', '2026-12-27T08:00:00Z', 15, 300), fbc('f', '2026-12-30T08:00:00Z', 12.5, 120),
      inv('g', '2026-12-30T08:00:00Z', 'Clotting', [['INR', 1.9, '', '0.8-1.2']]));
    expect(list.length).toBeGreaterThanOrEqual(5);
    const txt = JSON.stringify(list);
    expect(txt).not.toMatch(/Claude|\bAI\b/);
    expect(list.flatMap(a => a.lines).join(' ')).not.toMatch(ADULT_DOSE);
  });
});
