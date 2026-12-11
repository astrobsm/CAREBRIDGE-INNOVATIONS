/**
 * A wound-monitor photo read by Claude through the scan queue (offline-first
 * scanning, Stage C). Pure: no database, no network.
 *
 * The photo is saved on the device first (a patient photo, kind 'wound', and a
 * 'wound_photo' scan job); Claude reads it now or later; the reading reaches
 * the wound record only when the clinician saves the assessment form it fills.
 *
 * What the job needs to find its way back travels in its return path, so no
 * new column is needed (as the Stage B document scanner does):
 *   /wound-monitor?wound=<woundId>&scanJob=<jobId>[&assessment=<id>][&calib=<method>]
 *   - assessment: the assessment saved before the reading came back; the
 *     review then edits that assessment instead of starting a new one.
 *   - calib: the calibration the on-device measurement relied on, passed to
 *     the prompt exactly as the live call always did.
 *
 * The form-filling rule and the free-text matchers moved here unchanged from
 * WoundProgressMonitorPage, so the live read and a later review fill the form
 * the same way.
 */
import type { AiWoundAssessment } from './aiWoundMeasurement';
import { INFECTION_SIGNS, type ExudateAmount, type ExudateType, type WoundAssessment } from '../monitorTypes';

export const WOUND_SCAN_TARGET = 'wound_photo' as const;

export interface WoundScanContext {
  woundId: string | null;
  jobId: string | null;
  assessmentId: string | null;
  calibration: string | null;
}

/** The wound monitor route a wound-photo job returns to (':jobId' until the job exists). */
export function woundScanReturnPath(ctx: { woundId: string; jobId?: string | null; assessmentId?: string | null; calibration?: string | null }): string {
  const q = new URLSearchParams();
  q.set('wound', ctx.woundId);
  if (ctx.assessmentId) q.set('assessment', ctx.assessmentId);
  if (ctx.calibration) q.set('calib', ctx.calibration);
  // ':jobId' is replaced by enqueueScan, so it is appended unencoded.
  return `/wound-monitor?${q.toString()}&scanJob=${ctx.jobId ? encodeURIComponent(ctx.jobId) : ':jobId'}`;
}

export function parseWoundScanPath(returnPath: string | null | undefined): WoundScanContext {
  const s = String(returnPath ?? '');
  const i = s.indexOf('?');
  const q = new URLSearchParams(i >= 0 ? s.slice(i + 1).split('#')[0] : '');
  const v = (k: string) => (q.get(k) || '').trim() || null;
  return { woundId: v('wound'), jobId: v('scanJob'), assessmentId: v('assessment'), calibration: v('calib') };
}

/** The same path with some of its context changed (the job id is kept). */
export function withWoundScanContext(returnPath: string, patch: Partial<Pick<WoundScanContext, 'assessmentId' | 'calibration'>>): string {
  const cur = parseWoundScanPath(returnPath);
  if (!cur.woundId) return returnPath;
  return woundScanReturnPath({
    woundId: cur.woundId,
    jobId: cur.jobId,
    assessmentId: patch.assessmentId !== undefined ? patch.assessmentId : cur.assessmentId,
    calibration: patch.calibration !== undefined ? patch.calibration : cur.calibration,
  });
}

/**
 * Claude's reply as stored on the job. It comes back from the cloud too, so
 * the shape is checked: not an object is an error (the queue counts it as a
 * failed attempt); a list that is not a list of strings is dropped.
 */
export function normaliseWoundReading(raw: unknown): AiWoundAssessment {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Claude did not return a wound assessment.');
  const ai = { ...(raw as AiWoundAssessment) };
  if (ai.signs_of_infection !== undefined) {
    ai.signs_of_infection = Array.isArray(ai.signs_of_infection) ? ai.signs_of_infection.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
  }
  return ai;
}

/** The reading as text (the job's raw text, shown in the tray and the patient's Scanned documents). */
export function woundReadingText(ai: AiWoundAssessment): string {
  return [
    ai.healing_stage && `Healing stage: ${ai.healing_stage}`,
    ai.wound_bed && `Wound bed: granulation ${ai.wound_bed.granulation_pct ?? '?'}%, slough ${ai.wound_bed.slough_pct ?? '?'}%, necrotic ${ai.wound_bed.necrotic_pct ?? '?'}%, epithelialisation ${ai.wound_bed.epithelialization_pct ?? '?'}%`,
    ai.edges && `Edges: ${ai.edges}`,
    ai.exudate && `Exudate: ${[ai.exudate, ai.exudate_type].filter(Boolean).join(' · ')}`,
    ai.surrounding_skin && `Periwound skin: ${ai.surrounding_skin}`,
    ai.signs_of_infection?.length && `Possible infection: ${ai.signs_of_infection.join(', ')}`,
    ai.graft_viability && ai.graft_viability !== 'N/A' && `Graft: ${ai.graft_viability}`,
    ai.flap_status && ai.flap_status !== 'N/A' && `Flap: ${ai.flap_status}`,
    ai.observations && `Observations: ${ai.observations}`,
  ].filter(Boolean).join('\n');
}

export interface TissueSplit { granulation: number; slough: number; necrotic: number; epithelial: number }

/**
 * The form after Claude's reading (the rule the monitor has always used).
 * The tissue split (already merged with the on-device one) and the healing
 * stage replace what is there; the other clinical fields are filled only where
 * they are still empty. This is the rule while the assessment is not yet
 * saved; a reading that arrives after it was saved uses fillEmptyFromReading.
 */
export function fillFromReading(prev: Partial<WoundAssessment>, ai: AiWoundAssessment, tissue?: TissueSplit | null): Partial<WoundAssessment> {
  return {
    ...prev,
    ...(tissue ? {
      granulationPct: round(tissue.granulation),
      sloughPct: round(tissue.slough),
      necroticPct: round(tissue.necrotic),
      epithelialPct: round(tissue.epithelial),
    } : {}),
    healingStage: ai.healing_stage || prev.healingStage,
    clinicalDescription: prev.clinicalDescription || visionSummary(ai),
    exudateAmount: prev.exudateAmount ?? matchExudateAmount(ai.exudate),
    exudateType: prev.exudateType ?? matchExudateType(ai.exudate_type),
    periWoundCondition: prev.periWoundCondition || ai.surrounding_skin || undefined,
    infectionSigns: prev.infectionSigns ?? matchInfectionSigns(ai.signs_of_infection),
    odor: prev.odor ?? mentionsOdour(ai),
  };
}

const FILL_LABELS: Array<[keyof WoundAssessment, string]> = [
  ['granulationPct', 'Granulation %'], ['sloughPct', 'Slough %'], ['necroticPct', 'Necrotic %'], ['epithelialPct', 'Epithelial %'],
  ['healingStage', 'Healing stage'], ['clinicalDescription', 'Clinical description'], ['exudateAmount', 'Exudate amount'],
  ['exudateType', 'Exudate type'], ['periWoundCondition', 'Periwound skin'], ['infectionSigns', 'Signs of infection'], ['odor', 'Odour'],
];

/** The fields the reading changed, in words (so the clinician sees what to check). */
export function changedByReading(before: Partial<WoundAssessment>, after: Partial<WoundAssessment>): string[] {
  return FILL_LABELS.filter(([k]) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)).map(([, label]) => label);
}

/** What the reading offered for a field it did not fill, and the saved value kept. */
export interface ReadingSuggestion {
  field: keyof WoundAssessment;
  /** The field in words, lower case ("granulation", "healing stage"). */
  name: string;
  suggested: string;
  kept: string;
}

const TISSUE_KEYS: ReadonlyArray<keyof WoundAssessment> = ['granulationPct', 'sloughPct', 'necroticPct', 'epithelialPct'];

const SUGGESTION_NAME: Partial<Record<keyof WoundAssessment, string>> = {
  granulationPct: 'granulation', sloughPct: 'slough', necroticPct: 'necrotic tissue', epithelialPct: 'epithelial tissue',
  healingStage: 'healing stage', clinicalDescription: 'clinical description', exudateAmount: 'exudate amount',
  exudateType: 'exudate type', periWoundCondition: 'periwound skin', infectionSigns: 'signs of infection', odor: 'odour',
};

/** Nothing recorded: undefined, null or blank text. (An empty list or false is a recorded answer.) */
const isEmptyValue = (v: unknown) => v == null || (typeof v === 'string' && !v.trim());

function showValue(k: keyof WoundAssessment, v: unknown): string {
  if (TISSUE_KEYS.includes(k)) return `${v}%`;
  if (k === 'odor') return v ? 'odour present' : 'no odour';
  if (Array.isArray(v)) return v.length ? v.join(', ') : 'none';
  if (k === 'clinicalDescription') return `“${String(v)}”`;
  return String(v);
}

/**
 * The rule when the reading arrives AFTER the assessment was saved: it only
 * fills what is still empty; nothing already saved is replaced. The tissue
 * split is one answer, so it is filled only when all four percentages are
 * empty. For each field it did not fill where it offered something different,
 * a suggestion is returned, so the clinician can apply it by hand.
 * (Before the assessment is saved, fillFromReading's rule applies unchanged.)
 */
export function fillEmptyFromReading(
  saved: Partial<WoundAssessment>, ai: AiWoundAssessment, tissue?: TissueSplit | null,
): { next: Partial<WoundAssessment>; suggestions: ReadingSuggestion[] } {
  // What the reading gives on an empty form, by the usual rule.
  const offered = fillFromReading({}, ai, tissue);
  const next: Partial<WoundAssessment> = { ...saved };
  const suggestions: ReadingSuggestion[] = [];
  const tissueEmpty = TISSUE_KEYS.every(k => isEmptyValue(saved[k]));
  for (const [k] of FILL_LABELS) {
    const value = offered[k];
    if (isEmptyValue(value)) continue;
    const empty = TISSUE_KEYS.includes(k) ? tissueEmpty : isEmptyValue(saved[k]);
    if (empty) { (next as Record<string, unknown>)[k] = value; continue; }
    if (JSON.stringify(value) !== JSON.stringify(saved[k])) {
      suggestions.push({ field: k, name: SUGGESTION_NAME[k] ?? String(k), suggested: showValue(k, value), kept: showValue(k, saved[k]) });
    }
  }
  return { next, suggestions };
}

/**
 * Which rule fills the form when the reading arrives:
 *   - reviewing an assessment that was already saved: fillEmptyFromReading
 *     (only empty fields; suggestions for the rest);
 *   - a new assessment not yet saved: fillFromReading, as always, unless the
 *     clinician has already typed in the form (then nothing is filled: null).
 */
export function formAfterReading(o: {
  reviewingSaved: boolean; edited: boolean; form: Partial<WoundAssessment>; ai: AiWoundAssessment; tissue?: TissueSplit | null;
}): { next: Partial<WoundAssessment>; filled: string[]; suggestions: ReadingSuggestion[] } | null {
  if (o.reviewingSaved) {
    const { next, suggestions } = fillEmptyFromReading(o.form, o.ai, o.tissue);
    return { next, filled: changedByReading(o.form, next), suggestions };
  }
  if (o.edited) return null;
  const next = fillFromReading(o.form, o.ai, o.tissue);
  return { next, filled: changedByReading(o.form, next), suggestions: [] };
}

/** "Claude suggested: granulation 70% — kept your saved 60%". */
export const suggestionText = (s: ReadingSuggestion) => `Claude suggested: ${s.name} ${s.suggested} — kept your saved ${s.kept}`;

/**
 * Condense the Vision assessment into a clinical description the clinician can
 * edit. Only the descriptive findings — never the AI's own size estimate, which
 * is a cross-check and not the recorded measurement.
 */
export function visionSummary(ai: AiWoundAssessment): string {
  const parts = [
    ai.color_assessment ? `Wound bed: ${ai.color_assessment}.` : '',
    ai.edges ? `Edges: ${ai.edges}.` : '',
    ai.exudate ? `Exudate: ${[ai.exudate, ai.exudate_type].filter(Boolean).join(', ')}.` : '',
    ai.surrounding_skin ? `Periwound skin: ${ai.surrounding_skin}.` : '',
    ai.signs_of_infection?.length ? `Possible infection: ${ai.signs_of_infection.join(', ')}.` : '',
    ai.observations || '',
  ].filter(Boolean);
  return parts.join(' ').trim();
}

// ── Vision → clinical field matchers ────────────────────────────────────────
// The Vision layer returns free text ("moderate serous exudate"), so each value
// is matched against the closed vocabulary the form stores. Anything that does
// not match confidently is left unset for the clinician rather than guessed at.

export function matchExudateAmount(text?: string): ExudateAmount | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  if (/\bnone\b|\bdry\b|absent/.test(t)) return 'none';
  if (/heavy|copious|profuse|high/.test(t)) return 'heavy';
  if (/moderate|medium/.test(t)) return 'moderate';
  if (/light|scant|minimal|small|low/.test(t)) return 'light';
  return undefined;
}

export function matchExudateType(text?: string): ExudateType | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  // Check the compound term before its two constituents.
  if (/serosanguin/.test(t)) return 'serosanguineous';
  if (/purulent|pus\b/.test(t)) return 'purulent';
  if (/sanguin|blood|haemorrhag|hemorrhag/.test(t)) return 'sanguineous';
  if (/serous/.test(t)) return 'serous';
  return undefined;
}

/** Map free-text infection findings onto the INFECTION_SIGNS vocabulary. */
export function matchInfectionSigns(signs?: string[]): string[] | undefined {
  if (!signs?.length) return undefined;
  const blob = signs.join(' ').toLowerCase();
  const matched = INFECTION_SIGNS.filter(sign => {
    switch (sign) {
      case 'Erythema': return /erythem|redness|red\b|inflam/.test(blob);
      case 'Warmth': return /warm|hot\b|heat/.test(blob);
      case 'Swelling': return /swell|oedema|edema/.test(blob);
      case 'Purulent discharge': return /purulent|pus\b|discharge/.test(blob);
      case 'Malodour': return /odour|odor|smell|malodor|foul/.test(blob);
      case 'Increasing pain': return /pain|tender/.test(blob);
      case 'Delayed healing': return /delay|stall|static|non-?healing/.test(blob);
      case 'Friable granulation': return /friable|bleed/.test(blob);
      default: return false;
    }
  });
  return matched.length ? [...matched] : undefined;
}

/** True when the Vision read mentions odour anywhere it reports findings. */
export function mentionsOdour(ai: AiWoundAssessment): boolean | undefined {
  const blob = [ai.exudate, ai.exudate_type, ...(ai.signs_of_infection || [])]
    .filter(Boolean).join(' ').toLowerCase();
  if (!blob) return undefined;
  return /odour|odor|smell|malodor|foul/.test(blob) || undefined;
}

function round(v: number): number { return Math.round(v * 10) / 10; }
