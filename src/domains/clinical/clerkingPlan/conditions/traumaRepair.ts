/**
 * Catalogue repair lines for the trauma templates (laceration, facial
 * laceration, hand trauma, open fracture): the clerking's region and
 * structure answers pick the catalogue entry (data/traumaRepairProcedures),
 * so "lip laceration crossing the vermilion" proposes "Lip laceration repair
 * — vermilion border alignment", linked to its procedure-review module, with
 * the plain patient wording (what it is, when the stitches come out).
 */
import { traumaProcedureById } from '../../../../data/traumaRepairProcedures';
import { patientText } from '../../../patient-pack/locale/en';
import type { TemplateLine } from './types';

const TR = patientText.plan.traumaRepair;
type RegionWords = { stitches: string; aftercare: readonly string[]; warning: readonly string[] };

/** The patient's words for a trauma repair: what it is and when the stitches come out. */
export function traumaPatientText(feeId: string, when?: string): string | undefined {
  const p = traumaProcedureById(feeId);
  const what = TR.procedures[feeId];
  const region = p?.region ? (TR.regions as Record<string, RegionWords>)[p.region] : undefined;
  if (!p || !what || !region) return undefined;
  return TR.line(what, region.stitches, when);
}

/** A procedure line for a catalogue trauma repair. Throws on an unknown id (a programming error, caught by the tests). */
export function repairLine(lineId: string, feeId: string, why: string, o: { urgency?: TemplateLine['urgency']; detail?: string } = {}): TemplateLine {
  const p = traumaProcedureById(feeId);
  if (!p) throw new Error(`Unknown trauma repair ${feeId}`);
  return {
    id: `proc:${lineId}`, section: 'procedures',
    text: o.detail ? `${p.name}: ${o.detail}` : p.name,
    why, urgency: o.urgency, procedureReviewModuleId: p.reviewModuleId,
    patient: traumaPatientText(feeId),
  };
}

/** Over 5 cm, or deeper than the skin: an intermediate / layered repair. */
export const isLayered = (lengthCm: number | null, deep: boolean) => deep || (lengthCm != null && lengthCm > 5);
