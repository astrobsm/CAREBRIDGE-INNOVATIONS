/**
 * The wound-bed tissue percentages an assessment records, in display order,
 * with their labels and chart colours. One list for the form, the bar on the
 * wound page and the summaries, so a tissue added here shows everywhere.
 *
 * Eschar and the exposed structures were added on 16 Dec 2026 (owner's
 * choice): eschar sits beside necrotic; bone, tendon and hardware are each
 * their own traced share. A foreign body is a tick-box finding, not a share.
 */
import type { WoundAssessment } from './monitorTypes';

export type TissuePctField =
  | 'granulationPct' | 'sloughPct' | 'necroticPct' | 'escharPct' | 'epithelialPct'
  | 'exposedBonePct' | 'exposedTendonPct' | 'exposedHardwarePct';

export const WOUND_TISSUE_FIELDS: ReadonlyArray<{ field: TissuePctField; label: string; bar: string }> = [
  { field: 'granulationPct', label: 'Granulation', bar: 'bg-red-400' },
  { field: 'sloughPct', label: 'Slough', bar: 'bg-yellow-400' },
  { field: 'necroticPct', label: 'Necrotic', bar: 'bg-gray-800' },
  { field: 'escharPct', label: 'Eschar', bar: 'bg-stone-600' },
  { field: 'epithelialPct', label: 'Epithelial', bar: 'bg-pink-300' },
  { field: 'exposedBonePct', label: 'Exposed bone', bar: 'bg-slate-300' },
  { field: 'exposedTendonPct', label: 'Exposed tendon', bar: 'bg-indigo-400' },
  { field: 'exposedHardwarePct', label: 'Exposed hardware', bar: 'bg-orange-500' },
];

/** Does the assessment record any tissue share at all? */
export const hasTissueSplit = (a: Partial<WoundAssessment>) =>
  WOUND_TISSUE_FIELDS.some(t => a[t.field] != null);

/** The recorded shares above zero, as "Granulation 60%, Exposed bone 5%". */
export function tissueSplitText(a: Partial<WoundAssessment>): string {
  return WOUND_TISSUE_FIELDS
    .filter(t => Number(a[t.field]) > 0)
    .map(t => `${t.label} ${Math.round(Number(a[t.field]))}%`)
    .join(', ');
}
