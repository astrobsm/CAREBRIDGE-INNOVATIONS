/**
 * Trauma and wound repair: laceration repair by region (scalp, neck, trunk,
 * limbs, foot, perineum), facial lacerations (eyelid, nose, lip, ear, cheek,
 * brow, mouth), hand wounds (finger, fingertip, nail bed), bites, and
 * traumatic debridement / degloving / delayed closure. Divided tendons and
 * nerves link to the hand group's Tendon repair and Nerve repair modules.
 * The catalogue entries are in src/data/traumaRepairProcedures.ts.
 */
import type { ProcedureModule } from '../../types';
import { lacerationRepair } from './lacerationRepair';
import { facialLacerationRepair } from './facialLacerationRepair';
import { handWoundRepair } from './handWoundRepair';
import { biteWoundManagement } from './biteWoundManagement';
import { traumaticWoundDebridement } from './traumaticWoundDebridement';
import { openFractureReview } from './openFractureReview';

export const TRAUMA_MODULES: ProcedureModule[] = [
  lacerationRepair,
  facialLacerationRepair,
  handWoundRepair,
  biteWoundManagement,
  traumaticWoundDebridement,
  openFractureReview,
];
