/**
 * Condition templates for the remaining specialties (specialty audit batch
 * 4b, 30 Nov 2026): paediatrics, the newborn, obstetrics and gynaecology
 * (specialtiesPaedsObs.ts), dermatology, psychiatry, ENT, ophthalmology,
 * urology and oncology (specialtiesOther.ts), joined here for the registry
 * (index.ts).
 */
import type { ConditionTemplate } from './types';
import { PAEDS_OBS_TEMPLATES } from './specialtiesPaedsObs';
import { OTHER_SPECIALTY_TEMPLATES } from './specialtiesOther';

export const SPECIALTY_TEMPLATES: ConditionTemplate[] = [...PAEDS_OBS_TEMPLATES, ...OTHER_SPECIALTY_TEMPLATES];
