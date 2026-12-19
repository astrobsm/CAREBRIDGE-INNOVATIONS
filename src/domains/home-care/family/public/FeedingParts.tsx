/**
 * The feeding chart on the caregiver's page (owner's choice, 19 Dec 2026):
 * a meal by mouth (what was offered, how much was eaten), a tube feed (ml,
 * and the water flush) or a drink (what, ml); and the last 24 hours with the
 * totals. Imports nothing of the EMR.
 */

import { feedingChart } from '../familyLogic';
import {
  EATEN_LABEL, EATEN_LEVELS, FAMILY_LIMITS, FEED_KIND_LABEL, FEED_KINDS,
  type EatenLevel, type FamilyTaskDoc, type FamilyTick, type FamilyTickDetails, type FeedKind,
} from '../familyTypes';

const chip = (on: boolean) => `min-h-[48px] px-3 rounded-xl border-2 text-base font-medium ${on ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-gray-300 bg-white text-gray-800'}`;
const input = 'w-full rounded-xl border-2 border-gray-300 p-3 text-base';
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });

export interface FeedingForm { feed: FeedKind; offered: string; eaten: EatenLevel | ''; ml: string; flushMl: string }
export const newFeedingForm = (): FeedingForm => ({ feed: 'meal', offered: '', eaten: '', ml: '', flushMl: '' });

const whole = (s: string, max: number): number | null | undefined => {
  if (!s.trim()) return undefined;
  const n = Number(s.trim());
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};

/** The tick's details, or null while something needed is missing or wrong. */
export function feedingDetails(f: FeedingForm): FamilyTickDetails | null {
  const offered = f.offered.trim().slice(0, FAMILY_LIMITS.offeredMax);
  if (f.feed === 'meal') return f.eaten ? { feed: 'meal', eaten: f.eaten, ...(offered ? { offered } : {}) } : null;
  const ml = whole(f.ml, FAMILY_LIMITS.mlMax);
  if (ml == null) return null;
  if (f.feed === 'drink') return { feed: 'drink', ml, ...(offered ? { offered } : {}) };
  const flush = whole(f.flushMl, FAMILY_LIMITS.flushMax);
  if (flush === null) return null;
  return { feed: 'tube', ml, ...(flush !== undefined ? { flushMl: flush } : {}) };
}

export function FeedingFields({ value: f, onChange }: { value: FeedingForm; onChange: (f: FeedingForm) => void }) {
  const set = (p: Partial<FeedingForm>) => onChange({ ...f, ...p });
  const digits = (s: string) => s.replace(/\D/g, '').slice(0, 4);
  return (
    <div className="space-y-3" data-testid="hcf-feeding">
      <fieldset><legend className="font-medium">What was it?</legend>
        <div className="grid grid-cols-3 gap-2 mt-1">{FEED_KINDS.map(k => <button key={k} type="button" className={chip(f.feed === k)} aria-pressed={f.feed === k} onClick={() => set({ feed: k })} data-testid={`hcf-feed-${k}`}>{FEED_KIND_LABEL[k]}</button>)}</div>
      </fieldset>
      {f.feed !== 'tube' && (
        <label className="block"><span className="font-medium">{f.feed === 'meal' ? 'What was offered?' : 'What drink?'} (optional)</span>
          <input className={input} value={f.offered} maxLength={FAMILY_LIMITS.offeredMax} onChange={e => set({ offered: e.target.value })} placeholder={f.feed === 'meal' ? 'e.g. pap and moi moi' : 'e.g. water, tea, ORS'} aria-label="What was offered" />
        </label>
      )}
      {f.feed === 'meal' && (
        <fieldset><legend className="font-medium">How much was eaten?</legend>
          <div className="grid grid-cols-3 gap-2 mt-1">{EATEN_LEVELS.map(k => <button key={k} type="button" className={chip(f.eaten === k)} aria-pressed={f.eaten === k} onClick={() => set({ eaten: k })} data-testid={`hcf-eaten-${k}`}>{EATEN_LABEL[k]}</button>)}</div>
        </fieldset>
      )}
      {f.feed !== 'meal' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="font-medium">{f.feed === 'tube' ? 'Feed given (ml)' : 'Amount (ml)'}</span>
            <input className={input} inputMode="numeric" value={f.ml} onChange={e => set({ ml: digits(e.target.value) })} aria-label="Millilitres" data-testid="hcf-ml" /></label>
          {f.feed === 'tube' && (
            <label className="block"><span className="font-medium">Water flush (ml)</span>
              <input className={input} inputMode="numeric" value={f.flushMl} onChange={e => set({ flushMl: digits(e.target.value) })} aria-label="Flush millilitres" data-testid="hcf-flush" /></label>
          )}
        </div>
      )}
    </div>
  );
}

export const feedRowText = (r: ReturnType<typeof feedingChart>['rows'][number]) =>
  r.feed === 'meal' ? `${r.offered ? `${r.offered}: ` : ''}${r.eaten ? EATEN_LABEL[r.eaten].toLowerCase() : '—'} eaten`
    : r.feed === 'tube' ? `${r.ml ?? 0} ml${r.flushMl ? ` + ${r.flushMl} ml flush` : ''}`
      : `${r.offered ? `${r.offered} ` : ''}${r.ml ?? 0} ml`;

export function FeedingChart({ task, ticks, now }: { task: Pick<FamilyTaskDoc, 'id'>; ticks: FamilyTick[]; now: Date }) {
  const c = feedingChart(task, ticks, now);
  return (
    <section className="rounded-2xl border-2 border-gray-200 p-3 space-y-2" data-testid="hcf-feed-chart">
      <h2 className="text-lg font-semibold">Feeding chart: last 24 hours</h2>
      {c.rows.length === 0 ? <p className="text-gray-600">Nothing recorded yet.</p> : (
        <>
          <p className="text-sm" data-testid="hcf-feed-totals">
            {c.meals > 0 && <>Meals: {c.meals}{c.poorMeals ? ` (half or less eaten at ${c.poorMeals})` : ''}. </>}
            {c.tubeMl + c.flushMl > 0 && <>Tube: {c.tubeMl} ml feed{c.flushMl ? ` + ${c.flushMl} ml flush` : ''}. </>}
            {c.drinkMl > 0 && <>Drinks: {c.drinkMl} ml. </>}
            {c.fluidMl > 0 && <b>Fluids in total: {c.fluidMl} ml.</b>}
          </p>
          {c.poorRun && <p className="rounded-xl bg-amber-50 border border-amber-300 p-2 text-amber-900 font-medium" data-testid="hcf-feed-poor">Half or less was eaten at the last two meals. Tell the nurse or coordinator today.</p>}
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-600"><th>Time</th><th>What</th><th>By</th></tr></thead>
            <tbody>{c.rows.map(r => (
              <tr key={r.at + r.by + r.feed}>
                <td>{time(r.at)}</td>
                <td><span className="text-gray-600">{FEED_KIND_LABEL[r.feed]}:</span> {feedRowText(r)}</td>
                <td>{r.by}</td>
              </tr>
            ))}</tbody>
          </table>
        </>
      )}
    </section>
  );
}
