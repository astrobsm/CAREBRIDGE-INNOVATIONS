/**
 * Stage 4 (owner 28 Dec 2026): the review governance on the nine reviews
 * built before it. Their own content is owner-confirmed and unchanged; the
 * must-review and must-not-miss lists added here, and the review-specific
 * missed-treatment checks, are owner-confirmed 29 Dec 2026. Fictional
 * patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProcedureModule, ReviewPhase } from '../types';
import { getModule } from '../registry';
import { composeTemplate } from '../engine';
import { planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_REVIEWS } from '../condition/catalog';
import { GOVERNANCE_NINE } from '../condition/governanceNine';
import { WHOLE_PATIENT_ITEMS, mustNotMissId, mustReviewIds, signingGate, treatmentGaps, withGapDecline, withSkip } from '../governance';
import type { ScribePlan } from '../../scribe/scribePlan';

const NINE = Object.keys(GOVERNANCE_NINE);
const mod = (id: string) => getModule(id) as ProcedureModule;
const gate = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review') =>
  signingGate({ module: m, phase, answers: contextFor(m, phase, a, adult()).answers, plan: planFor(m, phase, a, adult()).plan, sections: composeTemplate(m, phase).sections });

describe('stage 4: the nine earlier condition reviews are governed', () => {
  it('covers exactly the nine reviews confirmed on 27 Dec 2026', () => {
    expect(NINE.sort()).toEqual(CONDITION_REVIEWS.filter(c => c.ownerConfirmed === '2026-12-27').map(c => c.moduleId).sort());
  });

  it('every condition review is governed', () => {
    for (const c of CONDITION_REVIEWS) expect(mod(c.moduleId).governance, c.moduleId).toBeDefined();
  });

  it('each has the whole-patient screen, a must-not-miss list at both phases, and its own must-review items', () => {
    for (const id of NINE) {
      const m = mod(id);
      for (const ph of ['wound_review', 'follow_up'] as ReviewPhase[]) {
        const t = composeTemplate(m, ph);
        const mnm = t.sections.find(s => s.id === `${id}.must_not_miss`);
        expect(mnm?.title, `${id} ${ph}`).toBe('Must not miss');
        expect(t.sections.some(s => s.id === `${id}.whole_patient`), `${id} ${ph}`).toBe(true);
        expect((m.governance?.mustReview[ph] ?? []).length, `${id} ${ph}`).toBeGreaterThan(2);
      }
    }
  });

  it('every must-review id is a field the review asks at that phase', () => {
    for (const id of NINE) {
      const m = mod(id);
      for (const ph of m.governance!.phases) {
        const fields = new Set(composeTemplate(m, ph).sections.flatMap(s => s.fields.map(f => f.id)));
        const missing = mustReviewIds(m, ph).filter(x => !fields.has(x) && x !== 'core.tetanus');
        expect(missing, `${id} ${ph}`).toEqual([]);
      }
    }
  });

  it('tetanus is must-review in the wound and trauma reviews that ask it', () => {
    for (const id of ['diabetic_foot_ulcer_review', 'tendon_injury_upper_limb_review', 'tendon_injury_lower_limb_review', 'hand_infection_review', 'cellulitis_abscess_review', 'burns_review']) {
      expect(mustReviewIds(mod(id), 'wound_review'), id).toContain('core.tetanus');
    }
  });

  it('a suspected must-not-miss diagnosis adds an urgent plan line, with no DRAFT tag', () => {
    const m = mod('burns_review');
    const a: EncounterAnswers = { [mustNotMissId('burns_review', 'nai')]: 'suspected' };
    const line = planLines(planFor(m, 'wound_review', a, adult()).plan).find(l => /Safeguarding referral today/.test(l.line.text));
    expect(line?.line.priority).toBe('urgent');
    expect(line?.line.why).not.toMatch(/DRAFT/);
  });

  it('the suggested must-not-miss diagnoses are there', () => {
    const want: Record<string, string[]> = {
      diabetic_foot_ulcer_review: ['osteomyelitis', 'cli', 'charcot', 'nsti', 'marjolin'],
      pressure_sore_review: ['osteomyelitis', 'sepsis', 'marjolin', 'malnutrition'],
      tendon_injury_upper_limb_review: ['nerve', 'vessel', 'compartment', 'foreign_body', 'open_fracture'],
      tendon_injury_lower_limb_review: ['nerve', 'vessel', 'compartment', 'foreign_body', 'open_fracture', 'dvt'],
      hand_infection_review: ['flexor_sheath', 'deep_space', 'septic_joint', 'bite'],
      venous_leg_ulcer_review: ['arterial', 'malignancy', 'vasculitis', 'dvt'],
      cellulitis_abscess_review: ['nsti', 'dvt', 'deep_infection', 'orbital'],
      burns_review: ['inhalation', 'compartment', 'nai', 'co_cyanide', 'electrical_cardiac'],
      keloid_scar_review: ['malignancy', 'misclassification'],
    };
    for (const [id, list] of Object.entries(want)) {
      expect((GOVERNANCE_NINE[id].mustNotMiss?.wound_review ?? []).map(m => m.id).sort(), id).toEqual([...list].sort());
    }
  });

  it('a blank review lists its open items; marking and declining everything empties the gate', () => {
    for (const id of NINE) {
      const m = mod(id);
      let a: EncounterAnswers = {};
      const open = gate(m, a);
      expect(open.length, id).toBeGreaterThan(5);
      for (const x of WHOLE_PATIENT_ITEMS) expect(open.some(i => i.id === `${id}.${x}`), `${id} ${x}`).toBe(true);
      for (const i of open) a = i.kind === 'must_review' ? withSkip(a, i.id, { kind: 'not_available', reason: 'test' }) : withGapDecline(a, i.id, 'test');
      // Answers can reveal follow-on questions; settle those too.
      for (const i of gate(m, a)) a = i.kind === 'must_review' ? withSkip(a, i.id, { kind: 'not_available', reason: 'test' }) : withGapDecline(a, i.id, 'test');
      expect(gate(m, a), id).toEqual([]);
    }
  });

});

// ── Review-specific missed-treatment checks (owner-confirmed 29 Dec 2026) ──

/** Drop every live plan line whose text matches: as if the clinician removed it. */
const without = (plan: ScribePlan, re: RegExp): ScribePlan => ({
  ...plan,
  problems: plan.problems.map(p => ({ ...p, goals: p.goals.filter(l => !re.test(l.text)), investigations: p.investigations.filter(l => !re.test(l.text)),
    treatment: p.treatment.filter(l => !re.test(l.text)), monitoring: p.monitoring.filter(l => !re.test(l.text)), referrals: p.referrals.filter(l => !re.test(l.text)) })),
  comorbidities: plan.comorbidities.map(c => ({ ...c, actions: c.actions.filter(l => !re.test(l.text)) })),
  general: plan.general.map(g => ({ ...g, items: g.items.filter(l => !re.test(l.text)) })),
});
const gapIds = (id: string, a: EncounterAnswers, strip?: RegExp) => {
  const m = mod(id);
  const plan = planFor(m, 'wound_review', a, adult()).plan;
  return treatmentGaps(m, 'wound_review', a, strip ? without(plan, strip) : plan).map(g => g.id);
};
const declined = (id: string, gap: string, a: EncounterAnswers, strip: RegExp) => {
  const m = mod(id);
  const a2 = withGapDecline(a, gap, 'test reason');
  return signingGate({ module: m, phase: 'wound_review', answers: a2, plan: without(planFor(m, 'wound_review', a2, adult()).plan, strip), sections: composeTemplate(m, 'wound_review').sections })
    .some(i => i.kind === 'treatment_gap' && i.id === gap);
};

describe('review-specific missed-treatment checks', () => {
  it('diabetic foot: no offloading decision is a gap; the built plan has one; declining clears it', () => {
    const id = 'diabetic_foot_ulcer_review';
    expect(gapIds(id, {})).not.toContain('offloading');
    expect(gapIds(id, {}, /offload|knee-high|felted foam|crutches|wheelchair|cast/i)).toContain('offloading');
    expect(declined(id, 'offloading', {}, /offload|knee-high|felted foam|crutches|wheelchair|cast/i)).toBe(false);
  });

  it('venous ulcer: compression not decided is a gap; "no compression until the ABPI" and full compression both count', () => {
    const id = 'venous_leg_ulcer_review';
    expect(gapIds(id, {})).not.toContain('compression');
    expect(gapIds(id, { [`${id}.abpi`]: 1.0 })).not.toContain('compression');
    expect(gapIds(id, { [`${id}.abpi`]: 1.0 }, /compression/i)).toContain('compression');
    expect(declined(id, 'compression', { [`${id}.abpi`]: 1.0 }, /compression/i)).toBe(false);
  });

  it('pressure sore: a missing support surface and a missing repositioning plan are each a gap', () => {
    const id = 'pressure_sore_review';
    expect(gapIds(id, {})).not.toEqual(expect.arrayContaining(['support_surface']));
    expect(gapIds(id, {})).not.toContain('repositioning');
    expect(gapIds(id, {}, /mattress|overlay|cushion/i)).toContain('support_surface');
    expect(gapIds(id, {}, /reposition|turn/i)).toContain('repositioning');
    expect(declined(id, 'support_surface', {}, /mattress|overlay|cushion/i)).toBe(false);
  });

  it('burns: a major burn under 48 hours needs a fluid plan; a small or older burn does not', () => {
    const id = 'burns_review';
    const major = { [`${id}.tbsa`]: 30, [`${id}.hours_since`]: 6 };
    expect(gapIds(id, major)).not.toContain('burn_fluids');
    expect(gapIds(id, major, /resuscitation plan|IV|fluid/i)).toContain('burn_fluids');
    expect(gapIds(id, { [`${id}.tbsa`]: 30, [`${id}.hours_since`]: 72 }, /resuscitation plan|IV|fluid/i)).not.toContain('burn_fluids');
    expect(gapIds(id, { [`${id}.tbsa`]: 5 }, /resuscitation plan|IV|fluid/i)).not.toContain('burn_fluids');
    expect(declined(id, 'burn_fluids', major, /resuscitation plan|IV|fluid/i)).toBe(false);
  });

  it('burns: tetanus not addressed is a gap for any burn', () => {
    expect(gapIds('burns_review', { 'burns_review.tbsa': 5 })).toContain('tetanus');
    expect(gapIds('burns_review', { 'burns_review.tbsa': 5, 'core.tetanus': 'up_to_date' })).not.toContain('tetanus');
  });

  it('the other condition reviews get none of these checks', () => {
    for (const c of CONDITION_REVIEWS.filter(x => !['diabetic_foot_ulcer_review', 'venous_leg_ulcer_review', 'pressure_sore_review', 'burns_review'].includes(x.moduleId))) {
      const ids = gapIds(c.moduleId, {}, /.*/);
      for (const g of ['offloading', 'compression', 'support_surface', 'repositioning', 'burn_fluids']) expect(ids, `${c.moduleId} ${g}`).not.toContain(g);
    }
  });
});
