/**
 * The WoundProgress Monitor owns wound measurement. A review does not measure
 * twice: it reads the latest monitored assessment into its own fields, and
 * the clinician confirms or corrects them. Pure mapping; the form fetches.
 */
import type { EncounterAnswers } from '../data/encounterModel';
import type { WoundSeriesPoint } from './types';
import type { MonitoredWound, WoundAssessment } from '../../wounds/monitorTypes';
import { woundTypeInfo } from '../../../data/woundClassification';
import { TISSUE_PCT_FIELDS, WOUND_CHRONICITY_FIELD, WOUND_TYPE_FIELDS, deriveWoundAetiology } from './core/wound';

const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const empty = (v: EncounterAnswers[string] | undefined) => v == null || v === '' || (Array.isArray(v) && !v.length);

/**
 * The monitored wound's classification (Acute / Chronic and the wound type),
 * for the review's fields that are still empty: a review already classified
 * keeps its own answers. An older or free-text wound type fills only what it
 * tells (the chronicity, when known).
 */
export function answersFromMonitoredWound(w: Pick<MonitoredWound, 'woundChronicity' | 'woundType'>, current: EncounterAnswers = {}): EncounterAnswers {
  const out: EncounterAnswers = {};
  const info = woundTypeInfo(w.woundType);
  const chronicity = w.woundChronicity ?? info?.chronicity;
  if (!chronicity) return out;
  const answeredChronicity = current[WOUND_CHRONICITY_FIELD];
  if (!empty(answeredChronicity) && answeredChronicity !== chronicity) return out; // the review says otherwise
  if (empty(answeredChronicity)) out[WOUND_CHRONICITY_FIELD] = chronicity;
  const typeField = WOUND_TYPE_FIELDS[chronicity];
  // Only a type on the list for that chronicity (info.group is set for listed types).
  if (info?.group && info.chronicity === chronicity && empty(current[typeField])) out[typeField] = w.woundType!.trim();
  if (empty(current['core.wound_aetiology'])) {
    const code = deriveWoundAetiology({ ...current, ...out });
    if (code) out['core.wound_aetiology'] = code;
  }
  return out;
}

/** Answers taken from a monitored assessment — only what it actually recorded. */
export function answersFromWoundAssessment(w: WoundAssessment): EncounterAnswers {
  const out: EncounterAnswers = {};
  const set = (id: string, v: EncounterAnswers[string] | undefined) => { if (v !== undefined && v !== null && !(Array.isArray(v) && !v.length)) out[id] = v; };
  set('core.wound_length', n(w.lengthCm));
  set('core.wound_width', n(w.widthCm));
  set('core.wound_depth', n(w.depthCm));
  set('core.wound_area', n(w.areaCm2));
  set('core.wound_tissue', w.tissueTypes?.length ? [...w.tissueTypes] : undefined);
  set(TISSUE_PCT_FIELDS.granulation, n(w.granulationPct));
  set(TISSUE_PCT_FIELDS.slough, n(w.sloughPct));
  set(TISSUE_PCT_FIELDS.necrotic, n(w.necroticPct));
  set(TISSUE_PCT_FIELDS.epithelial, n(w.epithelialPct));
  const nonviable = (n(w.sloughPct) ?? 0) + (n(w.necroticPct) ?? 0);
  if (w.sloughPct != null || w.necroticPct != null) {
    set('core.wound_nonviable', nonviable === 0 ? '0' : nonviable < 25 ? 'lt25' : nonviable <= 50 ? '25_50' : 'gt50');
  }
  set('core.wound_exudate', w.exudateAmount);
  set('core.wound_exudate_type', w.exudateType);
  if (typeof w.odor === 'boolean') set('core.wound_odour', w.odor ? 'present' : 'none');
  if (typeof w.painLevel === 'number') set('core.pain_score', w.painLevel);
  return out;
}

/**
 * A monitored wound's assessments as a measurement series (for a protocol
 * report's trend). The monitor's area is the traced (planimetry) area; an
 * assessment with only length and width is length x width.
 */
export function seriesFromAssessments(rows: WoundAssessment[]): WoundSeriesPoint[] {
  return rows
    .map(w => ({
      at: w.assessedAt || w.createdAt,
      areaCm2: n(w.areaCm2) ?? null,
      lengthCm: n(w.lengthCm) ?? null,
      widthCm: n(w.widthCm) ?? null,
      traced: n(w.areaCm2) != null,
      painLevel: typeof w.painLevel === 'number' ? w.painLevel : null,
      exudate: w.exudateAmount ?? null,
      source: 'Wound monitor',
    }))
    .filter(p => !!p.at && (p.areaCm2 != null || (p.lengthCm != null && p.widthCm != null)));
}

/** "Measured 12.4 cm2 on 2 Nov" — what the form tells the clinician it pulled in. */
export const describeAssessment = (w: WoundAssessment) =>
  `${w.areaCm2 != null ? `${w.areaCm2} cm2` : `${w.lengthCm ?? '?'} x ${w.widthCm ?? '?'} cm`} on ${(w.assessedAt || w.createdAt).slice(0, 10)}${w.scaleReliable === false ? ' (scale not reliable)' : ''}`;
