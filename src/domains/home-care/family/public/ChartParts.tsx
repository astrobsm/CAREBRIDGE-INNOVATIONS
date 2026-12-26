/**
 * The caregiver's vital signs and intake / output chart (owner's request,
 * 20 Dec 2026): a box for each reading the plan asks for, with what to do
 * when one is worrying; in or out, what, ml; and the last 24 hours with the
 * balance. Every intake and output also lands on the patient's fluid chart in
 * the EMR (the server writes it). Imports nothing of the EMR.
 */

import { FAMILY_NA_KEYS, ioChart, signedMl, vitalConcerns, vitalRows, vitalsText } from '../familyLogic';
import {
  FAMILY_LIMITS, FAMILY_VITALS_DEFAULT, IO_IN, IO_LABEL, IO_OUT, URINE_ROUTE_LABEL, URINE_ROUTES, VITAL_FIELDS,
  type FamilyLinkDocument, type FamilyTaskDoc, type FamilyTick, type FamilyTickDetails, type IoWhat, type UrineRoute, type VitalKey,
} from '../familyTypes';

const chip = (on: boolean) => `min-h-[48px] px-3 rounded-xl border-2 text-base font-medium ${on ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-gray-300 bg-white text-gray-800'}`;
const input = 'w-full rounded-xl border-2 border-gray-300 p-3 text-base';
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const dayTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
type AgeGroup = FamilyLinkDocument['patient']['ageGroup'];

// ── Vital signs ─────────────────────────────────────────────────────────────

/** The typed readings, plus any marked "Not available". */
export type VitalsForm = Partial<Record<VitalKey, string>> & { notAvailable?: VitalKey[] };

/** The fields for the readings the plan asks for (the default four on older links). */
export const vitalFieldsFor = (task: Pick<FamilyTaskDoc, 'items'>) => {
  const items = task.items?.length ? task.items : FAMILY_VITALS_DEFAULT;
  return VITAL_FIELDS.filter(f => items.includes(f.item));
};

const num = (s: string | undefined, decimals: 0 | 1): number | null | undefined => {
  const t = (s ?? '').trim().replace(',', '.');
  if (!t) return undefined;
  if (!(decimals ? /^\d{1,3}(\.\d)?$/ : /^\d{1,3}$/).test(t)) return null;
  return Number(t);
};

/** The readings as tick details; null while a box holds something that is not a number in range. */
export function vitalsDetails(task: Pick<FamilyTaskDoc, 'items'>, f: VitalsForm): FamilyTickDetails | null {
  const out: FamilyTickDetails = {};
  for (const field of vitalFieldsFor(task)) {
    const v = num(f[field.key], field.decimals);
    if (v === null) return null;
    if (v === undefined) continue;
    if (v < field.min || v > field.max) return null;
    out[field.key] = v;
  }
  // Marks count only for boxes left empty (a typed reading outranks an old mark).
  const na = (f.notAvailable ?? []).filter(k => FAMILY_NA_KEYS.includes(k) && out[k] === undefined && !(f[k] ?? '').trim()
    && vitalFieldsFor(task).some(x => x.key === k));
  if (na.length) out.notAvailable = na;
  if (!Object.keys(out).length) return null;
  if ((out.sbp === undefined) !== (out.dbp === undefined) && !(na.includes('sbp') || na.includes('dbp'))) return null;
  if (out.sbp !== undefined && out.dbp !== undefined && out.sbp <= out.dbp) return null;
  return out;
}

export function VitalsFields({ task, value, onChange, ageGroup }: { task: Pick<FamilyTaskDoc, 'items'>; value: VitalsForm; onChange: (v: VitalsForm) => void; ageGroup: AgeGroup }) {
  const fields = vitalFieldsFor(task);
  const d = vitalsDetails(task, value);
  const concerns = d ? vitalConcerns(d, ageGroup) : [];
  const bad = (k: VitalKey) => {
    const f = fields.find(x => x.key === k)!;
    const v = num(value[k], f.decimals);
    return v === null || (typeof v === 'number' && (v < f.min || v > f.max));
  };
  return (
    <div className="space-y-2" data-testid="hcf-vitals">
      <p className="font-medium">Readings (fill in the ones you took; tap "Not available" for one you could not take)</p>
      <div className="grid grid-cols-2 gap-2 items-end">
        {fields.map(f => (
          <label key={f.key} className="block">
            <span className="text-sm font-medium">{f.label} <span className="text-gray-500 font-normal">({f.unit})</span></span>
            <input className={`${input} ${bad(f.key) ? 'border-red-400' : ''}`} inputMode="decimal" value={value[f.key] ?? ''} aria-label={f.label}
              data-testid={`hcf-vital-${f.key}`} disabled={(value.notAvailable ?? []).includes(f.key)}
              onChange={e => onChange({ ...value, [f.key]: e.target.value.replace(/[^0-9.,]/g, '').slice(0, 5) })} />
            {FAMILY_NA_KEYS.includes(f.key) && !(value[f.key] ?? '').trim() && (() => {
              const on = (value.notAvailable ?? []).includes(f.key);
              return (
                <button type="button" aria-pressed={on} data-testid={`hcf-na-${f.key}`}
                  onClick={() => onChange({ ...value, notAvailable: on ? (value.notAvailable ?? []).filter(k => k !== f.key) : [...(value.notAvailable ?? []), f.key] })}
                  className={`mt-1 px-2 py-1 rounded border text-xs ${on ? 'bg-gray-700 text-white border-gray-700' : 'bg-white text-gray-700 border-gray-300'}`}>
                  {on ? '✓ Not available' : 'Not available'}
                </button>
              );
            })()}
          </label>
        ))}
      </div>
      {fields.some(f => bad(f.key)) && <p className="text-sm text-red-800">Check the numbers in red.</p>}
      {(value.sbp?.trim() ? 1 : 0) + (value.dbp?.trim() ? 1 : 0) === 1 && <p className="text-sm text-amber-800">Enter both blood pressure numbers.</p>}
      {concerns.length > 0 && (
        <div className="rounded-xl bg-red-50 border-2 border-red-300 p-2 text-red-900" data-testid="hcf-vital-concern">
          <ul className="list-disc pl-5">{concerns.map(c => <li key={c}>{c}</li>)}</ul>
          <p className="font-semibold mt-1">Call the nurse or coordinator now. If the patient is very unwell, call the emergency number.</p>
        </div>
      )}
      {ageGroup === 'child' && <p className="text-sm text-gray-600">For a child, follow the warning signs on this page and ask the nurse which readings are worrying.</p>}
    </div>
  );
}

export function VitalsChart({ ticks, now, ageGroup }: { ticks: FamilyTick[]; now: Date; ageGroup: AgeGroup }) {
  const rows = vitalRows(ticks, now, ageGroup);
  return (
    <section className="rounded-2xl border-2 border-gray-200 p-3 space-y-2" data-testid="hcf-vitals-chart">
      <h2 className="text-lg font-semibold">Vital signs: last 3 days</h2>
      {rows.length === 0 ? <p className="text-gray-600">No readings yet.</p> : (
        <ul className="divide-y text-sm">{rows.map(r => (
          <li key={r.at + r.by} className={`py-1 ${r.concerns.length ? 'text-red-900' : ''}`}>
            <span className="font-medium">{dayTime(r.at)}</span> · {vitalsText(r.values)} · {r.by}
            {r.concerns.length > 0 && <span className="block text-xs font-semibold">{r.concerns.join(' ')}</span>}
          </li>
        ))}</ul>
      )}
    </section>
  );
}

// ── Intake and output ───────────────────────────────────────────────────────

export interface FluidForm { io: 'in' | 'out'; what: IoWhat | ''; ml: string; estimated: boolean; urineRoute: UrineRoute; site: string; offered: string }
export const newFluidForm = (): FluidForm => ({ io: 'out', what: '', ml: '', estimated: false, urineRoute: 'voided', site: '', offered: '' });

/** The entry as tick details; null while something needed is missing. */
export function fluidDetails(f: FluidForm): FamilyTickDetails | null {
  if (!f.what) return null;
  if (f.io === 'in' ? !(IO_IN as readonly string[]).includes(f.what) : !(IO_OUT as readonly string[]).includes(f.what)) return null;
  const t = f.ml.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const ml = Number(t);
  if (ml > FAMILY_LIMITS.mlMax) return null;
  const site = f.site.trim().slice(0, FAMILY_LIMITS.siteMax);
  if (f.what === 'drain' && !site) return null;
  const offered = f.offered.trim().slice(0, FAMILY_LIMITS.offeredMax);
  return {
    io: f.io, what: f.what, ml,
    ...(f.io === 'out' && f.estimated ? { estimated: true } : {}),
    ...(f.what === 'urine' ? { urineRoute: f.urineRoute } : {}),
    ...(f.what === 'drain' ? { site } : {}),
    ...(f.what === 'drink' && offered ? { offered } : {}),
  };
}

export function FluidFields({ value: f, onChange, drains }: { value: FluidForm; onChange: (f: FluidForm) => void; drains: string[] }) {
  const set = (p: Partial<FluidForm>) => onChange({ ...f, ...p });
  const list = f.io === 'in' ? IO_IN : IO_OUT;
  return (
    <div className="space-y-3" data-testid="hcf-fluids">
      <fieldset><legend className="font-medium">In or out?</legend>
        <div className="grid grid-cols-2 gap-2 mt-1">
          <button type="button" className={chip(f.io === 'in')} aria-pressed={f.io === 'in'} onClick={() => set({ io: 'in', what: '', estimated: false })} data-testid="hcf-io-in">In (drink, feed)</button>
          <button type="button" className={chip(f.io === 'out')} aria-pressed={f.io === 'out'} onClick={() => set({ io: 'out', what: '' })} data-testid="hcf-io-out">Out (urine, vomit…)</button>
        </div>
      </fieldset>
      <fieldset><legend className="font-medium">What was it?</legend>
        <div className="grid grid-cols-2 gap-2 mt-1">{list.map(w => <button key={w} type="button" className={chip(f.what === w)} aria-pressed={f.what === w} onClick={() => set({ what: w })} data-testid={`hcf-what-${w}`}>{IO_LABEL[w]}</button>)}</div>
      </fieldset>
      {f.what === 'urine' && (
        <fieldset><legend className="font-medium">How was it measured?</legend>
          <div className="grid grid-cols-2 gap-2 mt-1">{URINE_ROUTES.map(r => <button key={r} type="button" className={chip(f.urineRoute === r)} aria-pressed={f.urineRoute === r} onClick={() => set({ urineRoute: r })}>{URINE_ROUTE_LABEL[r]}</button>)}</div>
        </fieldset>
      )}
      {f.what === 'drain' && (
        <label className="block"><span className="font-medium">Which drain?</span>
          <input className={input} value={f.site} maxLength={FAMILY_LIMITS.siteMax} onChange={e => set({ site: e.target.value })} placeholder="e.g. right side drain" aria-label="Which drain" list="hcf-drains" data-testid="hcf-drain-site" />
          <datalist id="hcf-drains">{drains.map(d => <option key={d} value={d} />)}</datalist>
        </label>
      )}
      {f.what === 'drink' && (
        <label className="block"><span className="font-medium">What drink? (optional)</span>
          <input className={input} value={f.offered} maxLength={FAMILY_LIMITS.offeredMax} onChange={e => set({ offered: e.target.value })} placeholder="e.g. water, pap, ORS" aria-label="What drink" />
        </label>
      )}
      <label className="block"><span className="font-medium">Amount (ml)</span>
        <input className={input} inputMode="numeric" value={f.ml} onChange={e => set({ ml: e.target.value.replace(/\D/g, '').slice(0, 4) })} aria-label="Amount in ml" data-testid="hcf-io-ml" />
      </label>
      {f.io === 'out' && (
        <label className="flex items-center gap-2 min-h-[44px]">
          <input type="checkbox" className="h-5 w-5" checked={f.estimated} onChange={e => set({ estimated: e.target.checked })} data-testid="hcf-io-estimated" />
          <span>The amount is a guess (estimated)</span>
        </label>
      )}
    </div>
  );
}

const rowText = (r: ReturnType<typeof ioChart>['rows'][number]) =>
  `${IO_LABEL[r.what]}${r.what === 'drain' && r.site ? ` (${r.site})` : ''}${r.what === 'urine' && r.urineRoute === 'catheter' ? ' (catheter)' : ''}${r.offered ? `: ${r.offered}` : ''}`;

export function IoChart({ ticks, now }: { ticks: FamilyTick[]; now: Date }) {
  const c = ioChart(ticks, now);
  return (
    <section className="rounded-2xl border-2 border-gray-200 p-3 space-y-2" data-testid="hcf-io-chart">
      <h2 className="text-lg font-semibold">Intake and output: last 24 hours</h2>
      {c.rows.length === 0 ? <p className="text-gray-600">Nothing recorded yet.</p> : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center" data-testid="hcf-io-totals">
            <div className="rounded-xl bg-teal-50 p-2"><p className="text-xs text-gray-600">In</p><p className="text-lg font-bold">{c.inMl} ml</p></div>
            <div className="rounded-xl bg-amber-50 p-2"><p className="text-xs text-gray-600">Out{c.anyEstimated ? ' (some estimated)' : ''}</p><p className="text-lg font-bold">{c.outMl} ml</p></div>
            <div className="rounded-xl bg-gray-100 p-2"><p className="text-xs text-gray-600">Balance</p><p className="text-lg font-bold" data-testid="hcf-io-balance">{signedMl(c.balanceMl)}</p></div>
          </div>
          <p className="text-sm text-gray-700">Urine: {c.urineMl} ml in 24 hours.</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-600"><th>Time</th><th>What</th><th className="text-right pr-2">ml</th><th>By</th></tr></thead>
            <tbody>{c.rows.map((r, i) => (
              <tr key={r.at + r.by + i}>
                <td>{time(r.at)}</td>
                <td><span className={r.io === 'in' ? 'text-teal-800' : 'text-amber-800'}>{r.io === 'in' ? 'In' : 'Out'}:</span> {rowText(r)}</td>
                <td className="text-right pr-2">{r.ml}{r.estimated ? '~' : ''}</td>
                <td>{r.by}</td>
              </tr>
            ))}</tbody>
          </table>
        </>
      )}
    </section>
  );
}

/** Drain names used before on this link, so each drain is named the same way each time. */
export const drainNames = (ticks: FamilyTick[]) => [...new Set(ticks.filter(t => t.task_kind === 'fluids' && t.details?.what === 'drain' && t.details.site).map(t => t.details!.site!))].slice(0, 10);
