/**
 * A recorded visit's wound and medicines in words, for the coordinator's
 * visit sheet and the tests. Pure.
 */

import { WOUND_FORMULARY } from '../../../data/woundFormulary';
import { DOSE_STATUS_LABEL, WOUND_TISSUES, type VisitMedicineGiven, type VisitWound, type WoundTissue } from './visitTypes';

const TISSUE_WORD: Record<WoundTissue, string> = { granulation: 'granulation', slough: 'slough', necrotic: 'necrotic', eschar: 'eschar', epithelial: 'epithelial' };

/** "Wound-Clex spray, Hera wound gel" for the products ticked. */
export const woundProductNames = (w: Pick<VisitWound, 'products'>) => (w.products ?? []).map(id => WOUND_FORMULARY.find(p => p.id === id)?.name ?? id);

/** "granulation 60%, slough 40%". */
export const tissueText = (w: Pick<VisitWound, 'tissue'>) =>
  WOUND_TISSUES.filter(k => typeof w.tissue?.[k] === 'number').map(k => `${TISSUE_WORD[k]} ${w.tissue![k]}%`).join(', ');

/** "Paracetamol 1 g given 08:30" / "… refused 14:00 (vomiting)"; a dose recorded before 19 Dec 2026 has only `given`. */
export function doseText(m: VisitMedicineGiven): string {
  const s = m.status ?? (m.given ? 'given' : undefined);
  if (!s) return `${m.name} not given`;
  return `${m.name} ${DOSE_STATUS_LABEL[s].toLowerCase()} ${m.time}${s !== 'given' && m.reason ? ` (${m.reason})` : ''}`;
}
