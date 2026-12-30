/**
 * Answers carried from one review into another when the first hands over
 * (owner request 30 Dec 2026: the chronic leg ulcer review finds the cause
 * and says "Continue in the venous leg ulcer / diabetic foot / sickle cell /
 * pressure sore review"; what was already asked is not asked again).
 *
 * When a review starts, records.carriedForward looks for the newest review of
 * a listed source module from the last HANDOFF_CARRY_DAYS days. It copies:
 *   - every core answer (`core.*`: the wound assessment, infection signs,
 *     diabetes, kidneys, nutrition…), which every review shares;
 *   - the mapped module fields below, when the value fits the target's
 *     options (`keep`).
 * A carried value only fills an empty field and stays editable; the target's
 * own carry-forward from its last review wins when that review is newer.
 * Governance marks and result-request marks (keys starting "__") are never
 * carried. Field ids are written out so this file imports no module.
 */
import type { EncounterAnswers } from '../../data/encounterModel';

export const HANDOFF_CARRY_DAYS = 14;

export interface HandoffCarry {
  /** The module handing over. */
  from: string;
  /** [source field id, target field id, optional filter on the value]. */
  fields: [string, string, ((v: unknown) => boolean)?][];
  /** Target answers worked out from the source answers (e.g. a tick-list item → a yes/no). */
  derive?: (src: EncounterAnswers) => EncounterAnswers;
}

const CLU = 'chronic_leg_ulcer_review';
const c = (id: string) => `${CLU}.${id}`;
const oneLeg = (v: unknown) => v === 'left' || v === 'right';

/** Target module id → where its answers can come from. */
export const HANDOFF_CARRY: Record<string, HandoffCarry[]> = {
  venous_leg_ulcer_review: [{
    from: CLU,
    fields: [
      [c('side'), 'venous_leg_ulcer_review.side'], [c('site'), 'venous_leg_ulcer_review.site'], [c('weeks'), 'venous_leg_ulcer_review.weeks'],
      [c('episode'), 'venous_leg_ulcer_review.episode'], [c('ulcer_depth'), 'venous_leg_ulcer_review.ulcer_depth'],
      [c('abpi'), 'venous_leg_ulcer_review.abpi'], [c('abpi_other'), 'venous_leg_ulcer_review.abpi_other'],
      [c('pulses'), 'venous_leg_ulcer_review.pulses'], [c('neuropathy'), 'venous_leg_ulcer_review.neuropathy'],
      [c('duplex'), 'venous_leg_ulcer_review.duplex'],
    ],
    // The pain tick-list here; a yes/no there. Only when the pain was answered.
    derive: (src): EncounterAnswers => {
      const pain = src[c('pain')];
      if (!Array.isArray(pain) || !pain.length) return {};
      return { 'venous_leg_ulcer_review.rest_pain': pain.includes('rest_night') ? 'yes' : 'no' };
    },
  }],
  diabetic_foot_ulcer_review: [{ from: CLU, fields: [] }],
  sickle_cell_ulcer_review: [{
    from: CLU,
    fields: [[c('side'), 'sickle_cell_ulcer_review.side', oneLeg], [c('hb'), 'sickle_cell_ulcer_review.hb']],
  }],
  pressure_sore_review: [{ from: CLU, fields: [[c('weeks'), 'pressure_sore_review.weeks']] }],
};

/** A review the carry can read (records.PriorReview, without the import). */
export interface CarrySource { moduleId: string; at: string; answers: EncounterAnswers }

/**
 * The answers carried into `targetId` from the newest recent review of a
 * source module, with when it was taken; null when there is none.
 */
export function handoffCarried(targetId: string, prior: CarrySource[], now: Date = new Date()): { at: string; answers: EncounterAnswers } | null {
  const routes = HANDOFF_CARRY[targetId];
  if (!routes?.length) return null;
  const since = now.getTime() - HANDOFF_CARRY_DAYS * 86_400_000;
  const src = prior
    .filter(p => routes.some(r => r.from === p.moduleId) && new Date(p.at).getTime() >= since)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  if (!src) return null;
  const route = routes.find(r => r.from === src.moduleId)!;
  const out: EncounterAnswers = {};
  for (const [k, v] of Object.entries(src.answers ?? {})) {
    if (k.startsWith('core.') && v != null && v !== '') out[k] = v;
  }
  for (const [from, to, keep] of route.fields) {
    const v = src.answers?.[from];
    if (v == null || v === '' || (keep && !keep(v))) continue;
    out[to] = v;
  }
  if (route.derive) Object.assign(out, route.derive(src.answers ?? {}));
  return Object.keys(out).length ? { at: src.at, answers: out } : null;
}
