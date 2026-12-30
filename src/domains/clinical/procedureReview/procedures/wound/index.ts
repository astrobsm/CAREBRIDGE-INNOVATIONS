/**
 * Wound procedures. Add a module by exporting it from its own file in this
 * folder and listing it here — nothing else needs editing.
 */
import type { ProcedureModule } from '../../types';
import { woundCareReview } from './woundCareReview';
import { sickleCellUlcerReview } from './sickleCellUlcerReview';
import { venousLegUlcerReview } from './venousLegUlcerReview';
import { cellulitisAbscessReview } from './cellulitisAbscessReview';
import { hidradenitisReview } from './hidradenitisReview';
import { fournierGangreneReview } from './fournierGangreneReview';
import { sjsTenReview } from './sjsTenReview';
import { drugReactionReview } from './drugReactionReview';
import { abdominalWoundBreakdownReview } from './abdominalWoundBreakdownReview';
import { chronicLegUlcerReview } from './chronicLegUlcerReview';

export const WOUND_MODULES: ProcedureModule[] = [woundCareReview, sickleCellUlcerReview, venousLegUlcerReview, cellulitisAbscessReview, hidradenitisReview, fournierGangreneReview, sjsTenReview, drugReactionReview, abdominalWoundBreakdownReview, chronicLegUlcerReview];
