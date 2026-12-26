/**
 * Regular paracetamol as a prescription line for condition reviews (DRAFT
 * until the owner confirms). The core analgesia rule already gives the
 * multimodal plan and the NSAID decision; this only makes the paracetamol
 * dose a prescription the clinician can confirm.
 *   - 50 kg or more: 1 g four times a day (max 4 g a day);
 *   - under 50 kg: 15 mg/kg four times a day (max 60 mg/kg a day);
 *   - liver disease, alcohol above the limits: max 3 g a day (1 g three times a day);
 *   - no weight: no dose — weigh first.
 */
import type { PlanContribution } from '../types';
import { G, L } from '../ruleKit';
import type { ConditionInputs } from './inputs';
import { RX } from './rx';

export function conditionAnalgesia(i: ConditionInputs): PlanContribution | null {
  if (!i.painPresent) return null;
  const why = 'Pain recorded in this review: regular paracetamol is the base of multimodal analgesia';
  if (i.weightKg == null) return { general: [G('Analgesia', L('Weigh the patient to set the paracetamol dose', why))] };
  const w = i.weightKg;
  if (w < 50) {
    const mg = Math.round((15 * w) / 50) * 50;
    return { general: [G('Analgesia', RX({ name: 'Paracetamol', drugId: 'paracetamol', dose: `${mg} mg`, frequency: 'qds', route: 'oral',
      note: `15 mg/kg for ${w} kg; maximum ${Math.round(60 * w)} mg a day${i.liverDisease ? '; liver disease or alcohol: use the lower end and check liver function' : ''}` }, `${why}; weight under 50 kg`))] };
  }
  if (i.liverDisease) {
    return { general: [G('Analgesia', RX({ name: 'Paracetamol', drugId: 'paracetamol', dose: '1 g', frequency: 'tds', route: 'oral', note: 'maximum 3 g a day' },
      `${why}; liver disease or alcohol above the limits: maximum 3 g a day`))] };
  }
  return { general: [G('Analgesia', RX({ name: 'Paracetamol', drugId: 'paracetamol', dose: '1 g', frequency: 'qds', route: 'oral', note: 'maximum 4 g a day' }, why))] };
}
