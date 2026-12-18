/**
 * How the patient takes food: by mouth (with chewing and swallowing), NG tube
 * (wide or fine bore) or PEG tube, and for a tube, blended home food or a
 * commercial feed. Saved with the assessment's clinical context; the meal
 * plan follows it (planner/feeding.ts).
 */

import type { FeedingInput } from '../../engine/types';
import { EATING_LABEL, SWALLOWING_ADVICE, type EatingAbility } from '../../data/tubeFeeding';
import { canBlend, tubeFeedOf } from '../../planner/feeding';

const ROUTES: [FeedingInput['route'], string][] = [['oral', 'By mouth'], ['ng', 'NG tube'], ['peg', 'PEG tube']];

export function FeedingRouteFields({ value, onChange }: { value: FeedingInput | undefined; onChange: (v: FeedingInput) => void }) {
  const f: FeedingInput = value ?? { route: 'oral', eating: 'normal' };
  const pill = (on: boolean) => `px-3 py-1.5 rounded-full border text-sm ${on ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white hover:bg-gray-50'}`;
  return (
    <fieldset className="border rounded-lg p-3 space-y-2" data-testid="feeding-route">
      <legend className="text-sm font-semibold px-1">How the patient takes food</legend>
      <div className="flex flex-wrap gap-2">
        {ROUTES.map(([r, label]) => (
          <button key={r} type="button" className={pill(f.route === r)} data-testid={`feeding-${r}`}
            onClick={() => onChange(r === 'oral' ? { route: 'oral', eating: f.eating ?? 'normal' } : { route: r, ...(r === 'ng' ? { ngBore: f.ngBore } : {}), tubeFeed: f.tubeFeed })}>
            {label}
          </button>
        ))}
      </div>

      {f.route === 'oral' && (
        <div className="space-y-1">
          <label className="text-sm block">Chewing and swallowing
            <select className="input w-full sm:w-auto sm:ml-2" value={f.eating ?? 'normal'} data-testid="feeding-eating"
              onChange={e => onChange({ route: 'oral', eating: e.target.value as EatingAbility })}>
              {(Object.keys(EATING_LABEL) as EatingAbility[]).map(k => <option key={k} value={k}>{EATING_LABEL[k]}</option>)}
            </select>
          </label>
          <p className="text-xs text-gray-500">
            {f.eating === 'chewing' ? 'The meal plan starts with soft food (change it to minced on the Meal Plans tab if needed).'
              : f.eating === 'swallowing' ? 'The meal plan starts with pureed food.' : 'Ordinary food.'}
          </p>
          {f.eating === 'swallowing' && (
            <ul className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-2 list-disc pl-5">
              {SWALLOWING_ADVICE.map(t => <li key={t}>{t}</li>)}
            </ul>
          )}
        </div>
      )}

      {f.route === 'ng' && (
        <label className="text-sm block">NG tube size
          <select className="input w-full sm:w-auto sm:ml-2" value={f.ngBore ?? ''} data-testid="feeding-ng-bore"
            onChange={e => onChange({ ...f, ngBore: (e.target.value || undefined) as FeedingInput['ngBore'] })}>
            <option value="">— choose —</option>
            <option value="wide">Wide bore (Ryle's, 14 Fr or larger)</option>
            <option value="fine">Fine bore (12 Fr or smaller)</option>
          </select>
        </label>
      )}

      {(f.route === 'ng' || f.route === 'peg') && (
        <div className="space-y-1">
          {canBlend(f) ? (
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1"><input type="radio" name="tube-feed" checked={tubeFeedOf(f) === 'blended'} data-testid="feeding-blended"
                onChange={() => onChange({ ...f, tubeFeed: 'blended' })} />Blended home food</label>
              <label className="flex items-center gap-1"><input type="radio" name="tube-feed" checked={tubeFeedOf(f) === 'formula'} data-testid="feeding-formula"
                onChange={() => onChange({ ...f, tubeFeed: 'formula' })} />Commercial feed</label>
            </div>
          ) : f.route === 'ng' && f.ngBore === 'fine' ? (
            <p className="text-xs text-gray-600">Fine-bore tube: commercial feed only (blended food blocks it).</p>
          ) : null}
          <p className="text-xs text-gray-500">
            {tubeFeedOf(f) === 'formula' ? 'Enter the feed\'s label values on the Meal Plans tab.'
              : f.route === 'ng' && !f.ngBore ? 'Choose the tube size first.'
              : f.route === 'ng' ? 'Strained, thin blended feed.' : 'Smooth, pourable blended feed.'}
            {' '}6 feeds a day, every 3 hours from 06:00.
          </p>
        </div>
      )}
    </fieldset>
  );
}
