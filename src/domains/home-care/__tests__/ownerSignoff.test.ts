/**
 * Clinical content the owner signed off on 20 Dec 2026. Each block is pinned
 * by a hash: any change to the wording, the lists or the doses fails here.
 * Change them only with the owner's confirmation, then pin the new hash.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import * as CT from '../careTaskProtocol';
import * as LAB from '../labs/labProtocol';
import * as PHYSIO from '../physioProtocol';
import * as SUPP from '../../nutrition/data/supplementProtocol';
import * as PLAN from '../../treatment-planning/carePlan/catalogues';
import { FAMILY_VITAL_ALERTS_CONFIRMED, vitalConcerns } from '../family/familyLogic';
import { entryProblem } from '../../ward-nurse/wardNurseLogic';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

const BLOCKS = {
  careTasks: [CT.CARE_TASK_KINDS, CT.CARE_TASK_LABEL, CT.CARE_FREQUENCIES, CT.FREQUENCIES_FOR, CT.ORAL_MATERIALS, CT.ORAL_DEFAULT, CT.CONTINENCE_MATERIALS,
    CT.CONTINENCE_DEFAULT, CT.VITAL_ITEMS, CT.VITALS_DEFAULT, CT.TURN_POSITIONS, CT.WOUND_STEPS, CT.REPOSITION_STEPS, CT.ORAL_STEPS, CT.CONTINENCE_STEPS,
    CT.VITALS_STEPS, CT.FEEDING_STEPS, CT.FLUID_STEPS, CT.MEDICINE_STEPS, CT.ANTIBIOTIC_STEP],
  labs: [LAB.LEAD_DAYS, LAB.STALE_DAYS, LAB.HOME_LAB_TESTS, LAB.LAB_EVERY],
  physio: [PHYSIO.EXERCISE_GROUPS, PHYSIO.EXERCISES, PHYSIO.EXERCISE_SIDES, PHYSIO.EXERCISE_SAFETY],
  supplements: [SUPP.SUPPLEMENT_DOSES, SUPP.CONDITION_SUPPLEMENTS, SUPP.BLOOD_RULES, SUPP.IRON_RICH_FOODS, SUPP.SUPPLEMENT_NOTES, SUPP.SALT_RULES,
    SUPP.SICKLE_CELL_RULES, SUPP.MALIGNANCY_RULES],
  carePlanLists: [PLAN.NURSING_OPTIONS, PLAN.MONITORING_OPTIONS, PLAN.NUTRITION_ROUTES, PLAN.NUTRITION_DIETS, PLAN.NUTRITION_RISK_LEVELS, PLAN.WOUND_SCALES,
    PLAN.WOUND_SIDES, PLAN.WOUND_PHASES, PLAN.DRESSINGS, PLAN.CLEANSING, PLAN.WHO_DRESSES_OPTIONS, PLAN.DRESSING_EVERY, PLAN.DEBRIDEMENT_METHODS,
    PLAN.DEBRIDEMENT_WHEN, PLAN.PROCEDURE_GROUPS, PLAN.PROCEDURE_WHEN],
};

const PINNED: Record<keyof typeof BLOCKS, string> = {
  careTasks: '135532407d1f0380fcdff2681618e614551cbf2de51b224a44f200e13325112a',
  labs: '6cf1a449d42d3ba60cb319e778a97566fd80e530c8f4d26d96a2462d6a0ef4fd',
  physio: '68be274302d6065f361926758b95baa60102a0a51a4fb90f419d4758bfa10288',
  supplements: '62c692dcc86effe9a9bec80f82725ba7a305d6a8ed4c0e3187a3a2edc21a0176',
  carePlanLists: '3c822cfa1ec15b4bdcd37d7de62874a908535252122bff3abb95c1b143e59045',
};

describe('owner sign-off, 20 Dec 2026', () => {
  it('every block is marked confirmed', () => {
    expect([CT.OWNER_CONFIRMED, LAB.OWNER_CONFIRMED, PHYSIO.OWNER_CONFIRMED, SUPP.OWNER_CONFIRMED, PLAN.CARE_PLAN_LISTS_CONFIRMED, FAMILY_VITAL_ALERTS_CONFIRMED])
      .toEqual([true, true, true, true, true, true]);
  });

  for (const k of Object.keys(BLOCKS) as Array<keyof typeof BLOCKS>) {
    it(`${k}: unchanged since sign-off`, () => {
      expect(BLOCKS[k].every(v => v !== undefined)).toBe(true);
      expect(hash(BLOCKS[k])).toBe(PINNED[k]);
    });
  }

  it('family vital alerts: the signed-off adult levels, exactly at each edge', () => {
    const fires = (v: Parameters<typeof vitalConcerns>[0]) => vitalConcerns(v, 'adult').length > 0;
    const edges: Array<[Parameters<typeof vitalConcerns>[0], boolean]> = [
      [{ sbp: 89 }, true], [{ sbp: 90 }, false], [{ sbp: 180 }, true], [{ sbp: 179 }, false], [{ dbp: 110 }, true], [{ dbp: 109 }, false],
      [{ pulse: 49 }, true], [{ pulse: 50 }, false], [{ pulse: 121 }, true], [{ pulse: 120 }, false],
      [{ temp: 38 }, true], [{ temp: 37.9 }, false], [{ temp: 35.4 }, true], [{ temp: 35.5 }, false],
      [{ spo2: 91 }, true], [{ spo2: 92 }, false], [{ rr: 9 }, true], [{ rr: 10 }, false], [{ rr: 25 }, true], [{ rr: 24 }, false],
      [{ glucose: 3.9 }, true], [{ glucose: 4 }, false], [{ glucose: 15.1 }, true], [{ glucose: 15 }, false], [{ pain: 7 }, true], [{ pain: 6 }, false],
    ];
    for (const [v, want] of edges) expect([v, fires(v)]).toEqual([v, want]);
    expect(vitalConcerns({ sbp: 60, pulse: 160 }, 'child')).toEqual([]);
  });

  it('nurse link: any reaction sign blocks "given" (owner kept the strict rule)', () => {
    const now = new Date().toISOString();
    const dose = (positives: string[]) => entryProblem({
      v: 1, kind: 'dose', clientEntryId: 'e-12345678', patientId: 'p-test', doneAt: now, deviceSubmittedAt: now,
      details: { rowId: 'r1', scheduledTime: '12:00', status: 'given', screen: { positives, none: positives.length === 0 } },
    } as unknown as Parameters<typeof entryProblem>[0]);
    expect(dose([])).toBeNull();
    expect(dose(['Itching'])).toBe('reaction');
    expect(dose(['Rash'])).toBe('reaction');
  });
});
