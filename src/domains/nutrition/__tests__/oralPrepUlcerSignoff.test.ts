/**
 * Owner sign-off, 20 Dec 2026: the soft and pureed food steps, the swallowing
 * advice, and the ulcer clinical-phase descriptions, approved as listed. Any
 * change needs a new owner sign-off, then a new pin.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import * as TF from '../data/tubeFeeding';
import { feedingSections } from '../planner/feeding';
import { ULCER_PHASES, ULCER_PHASE_HINT, ULCER_PHASE_HINT_CONFIRMED, ULCER_PHASE_OPTIONS } from '../../clinical/clerking/woundSites';

const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');

describe('owner sign-off 20 Dec 2026: oral food preparation and ulcer phases', () => {
  it('soft, pureed and swallowing wording: confirmed and pinned; no draft label', () => {
    expect(TF.ORAL_PREP_CONFIRMED).toBe(true);
    expect(sha([TF.SOFT_FOOD_PREPARATION, TF.PUREED_FOOD_PREPARATION, TF.SWALLOWING_ADVICE])).toBe('2851859d7560ecd26cbb7feda39c27cd66dc82414410645ed9eac864719f75c1');
    for (const eating of ['chewing', 'swallowing'] as const) {
      for (const s of feedingSections({ route: 'oral', eating })) expect(s.draft).toBeFalsy();
    }
  });

  it('ulcer phase descriptions: confirmed and pinned', () => {
    expect(ULCER_PHASE_HINT_CONFIRMED).toBe(true);
    expect(sha([ULCER_PHASES, ULCER_PHASE_HINT, ULCER_PHASE_OPTIONS])).toBe('dfc9bf7a9dcae2b47868b93bb246d5e8e112e4f41327a9a5d37faa7c7146524e');
  });
});
