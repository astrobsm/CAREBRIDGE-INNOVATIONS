/**
 * Wound procedures. Add a module by exporting it from its own file in this
 * folder and listing it here — nothing else needs editing.
 */
import type { ProcedureModule } from '../../types';
import { woundCareReview } from './woundCareReview';
import { sickleCellUlcerReview } from './sickleCellUlcerReview';
import { venousLegUlcerReview } from './venousLegUlcerReview';
import { cellulitisAbscessReview } from './cellulitisAbscessReview';

export const WOUND_MODULES: ProcedureModule[] = [woundCareReview, sickleCellUlcerReview, venousLegUlcerReview, cellulitisAbscessReview];
