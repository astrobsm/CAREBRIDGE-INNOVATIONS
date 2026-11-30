/**
 * Internal medicine condition templates (specialty audit batch 4a, 30 Nov 2026):
 * long-term conditions and optimisation before surgery (medicineChronic.ts) and
 * acute medicine (medicineAcute.ts), joined here for the registry (index.ts).
 */
import type { ConditionTemplate } from './types';
import { MEDICINE_CHRONIC_TEMPLATES } from './medicineChronic';
import { MEDICINE_ACUTE_TEMPLATES } from './medicineAcute';

export const MEDICINE_TEMPLATES: ConditionTemplate[] = [...MEDICINE_CHRONIC_TEMPLATES, ...MEDICINE_ACUTE_TEMPLATES];
