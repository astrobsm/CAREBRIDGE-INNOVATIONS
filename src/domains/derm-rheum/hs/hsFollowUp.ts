/**
 * The HS review at a follow-up visit, from the visit's recorded items
 * (clerkingPlan/conditions/hidradenitis.ts followUp) against the baseline
 * (the first clerking's area counts) and the previous visit. Pure.
 *
 * Writes back three worked-out items so they are saved with the visit, appear
 * in the note and in the trends: the AN count, IHS4 and the response.
 */
import { hsReview, HS_RESPONSE_LABEL, type HsReview, type HsReviewInput, type HsStep, type HsVisitCounts, type Hurley } from './hsEngine';

type Val = number | string;
type Values = Record<string, Val | undefined>;
export const HS_CONDITION_ID = 'hidradenitis';
export const HS_COMPUTED_IDS = ['hs_an_count', 'hs_ihs4', 'hs_response'] as const;

const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return parseFloat(v);
  return null;
};
const hurley = (v: unknown): Hurley | null => (v === 'I' ? 1 : v === 'II' ? 2 : v === 'III' ? 3 : null);
const STEP: Record<string, HsStep> = {
  'Washes / topical only': 'topical', 'Doxycycline / tetracycline': 'tetracycline', 'Clindamycin + rifampicin': 'clinda_rif', Biologic: 'biologic', 'Other (specialist)': 'other',
};

const counts = (v: Values): HsVisitCounts => ({
  nodules: num(v.hs_nodules), abscesses: num(v.hs_abscesses), drainingTunnels: num(v.hs_draining_tunnels),
  hurley: hurley(v.hs_hurley), pain: num(v.pain_score), dlqi: num(v.hs_dlqi),
});

/** The review, or null when this visit has no counts yet. */
export function hsReviewFromValues(current: Values, baseline: Values, previous?: Values | null): HsReview | null {
  const cur = counts(current);
  if (cur.nodules == null && cur.abscesses == null && cur.drainingTunnels == null) return null;
  const adh = String(current.treatment_adherence ?? '').toLowerCase();
  const se = String(current.hs_side_effects ?? '');
  const input: HsReviewInput = {
    baseline: counts(baseline),
    previous: previous ? counts(previous) : null,
    current: { ...cur, phq2: num(current.hs_phq2), flaresSinceLast: num(current.hs_flare_count) },
    step: STEP[String(current.hs_step ?? '')] ?? null,
    weeksOnStep: num(current.hs_weeks_on_step),
    adherence: adh === 'good' || adh === 'partial' || adh === 'poor' ? adh : null,
    sideEffects: se === 'None' ? 'none' : se.startsWith('Mild') ? 'mild' : se.startsWith('Had to stop') ? 'stopped' : null,
  };
  return hsReview(input);
}

/** The visit's values with the worked-out items set (or removed when they cannot be worked out). */
export function withHsComputed(current: Values, baseline: Values, previous?: Values | null): Record<string, Val> {
  const out: Record<string, Val> = {};
  for (const [k, v] of Object.entries(current)) if (v !== undefined && !(HS_COMPUTED_IDS as readonly string[]).includes(k)) out[k] = v;
  const r = hsReviewFromValues(out, baseline, previous);
  if (r?.an != null) out.hs_an_count = r.an;
  if (r?.ihs4 != null) out.hs_ihs4 = r.ihs4;
  if (r?.response) out.hs_response = HS_RESPONSE_LABEL[r.response];
  return out;
}
