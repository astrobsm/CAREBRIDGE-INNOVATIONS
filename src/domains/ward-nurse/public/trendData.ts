/**
 * The points behind the nurse link's trend charts (TrendCharts.tsx). Pure.
 */

import type { NursePatient, NurseVitalKey } from '../wardNurseTypes';

export interface TrendPoint { t: number; v: number }

/** One reading over time, oldest first; readings without it are skipped. */
export function vitalSeries(readings: NonNullable<NursePatient['vitals']>, key: NurseVitalKey): TrendPoint[] {
  return readings
    .map(r => ({ t: Date.parse(r.at), v: r[key] }))
    .filter((p): p is TrendPoint => Number.isFinite(p.t) && typeof p.v === 'number' && Number.isFinite(p.v))
    .sort((a, b) => a.t - b.t);
}

/** Running totals since `from`: in, out and the balance (in − out), a point at each entry. */
export function fluidSeries(entries: NonNullable<NursePatient['fluids']>['entries'], from: number): { in: TrendPoint[]; out: TrendPoint[]; balance: TrendPoint[] } {
  const list = entries
    .map(e => ({ t: Date.parse(e.at), dir: e.direction, ml: Number(e.ml) }))
    .filter(e => Number.isFinite(e.t) && e.t >= from && Number.isFinite(e.ml) && (e.dir === 'in' || e.dir === 'out'))
    .sort((a, b) => a.t - b.t);
  let i = 0, o = 0;
  const res = { in: [{ t: from, v: 0 }], out: [{ t: from, v: 0 }], balance: [{ t: from, v: 0 }] };
  for (const e of list) {
    if (e.dir === 'in') { i += e.ml; res.in.push({ t: e.t, v: i }); } else { o += e.ml; res.out.push({ t: e.t, v: o }); }
    res.balance.push({ t: e.t, v: i - o });
  }
  return res;
}
