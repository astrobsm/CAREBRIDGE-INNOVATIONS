/**
 * Stage 4 (owner 28 Dec 2026): the review governance on the nine reviews
 * built before it. Their own content is owner-confirmed and unchanged; the
 * must-review and must-not-miss lists added here are DRAFT. Fictional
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
import { GOVERNANCE_DRAFT_NOTE, WHOLE_PATIENT_ITEMS, mustNotMissId, mustReviewIds, signingGate, withGapDecline, withSkip } from '../governance';

const NINE = Object.keys(GOVERNANCE_NINE);
const mod = (id: string) => getModule(id) as ProcedureModule;
const gate = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review') =>
  signingGate({ module: m, phase, answers: contextFor(m, phase, a, adult()).answers, plan: planFor(m, phase, a, adult()).plan, sections: composeTemplate(m, phase).sections });

describe('stage 4: the nine earlier condition reviews are governed', () => {
  it('covers exactly the nine reviews confirmed on 27 Dec 2026', () => {
    expect(NINE.sort()).toEqual(CONDITION_REVIEWS.filter(c => c.ownerConfirmed === '2026-12-27').map(c => c.moduleId).sort());
  });

  it('every condition review is now governed; only these nine carry DRAFT lists', () => {
    for (const c of CONDITION_REVIEWS) {
      const g = mod(c.moduleId).governance;
      expect(g, c.moduleId).toBeDefined();
      expect(!!g?.draft, c.moduleId).toBe(NINE.includes(c.moduleId));
    }
  });

  it('each has the whole-patient screen, a must-not-miss list (DRAFT title) at both phases, and its own must-review items', () => {
    for (const id of NINE) {
      const m = mod(id);
      for (const ph of ['wound_review', 'follow_up'] as ReviewPhase[]) {
        const t = composeTemplate(m, ph);
        const mnm = t.sections.find(s => s.id === `${id}.must_not_miss`);
        expect(mnm?.title, `${id} ${ph}`).toBe('Must not miss (DRAFT)');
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

  it('a suspected must-not-miss diagnosis adds an urgent DRAFT plan line', () => {
    const m = mod('burns_review');
    const a: EncounterAnswers = { [mustNotMissId('burns_review', 'nai')]: 'suspected' };
    const line = planLines(planFor(m, 'wound_review', a, adult()).plan).find(l => /Safeguarding referral today/.test(l.line.text));
    expect(line?.line.priority).toBe('urgent');
    expect(line?.line.why).toMatch(/DRAFT/);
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

  it('the DRAFT note for the signing panel is plain wording', () => {
    expect(GOVERNANCE_DRAFT_NOTE).toMatch(/DRAFT, awaiting the owner's sign-off/);
    expect(GOVERNANCE_DRAFT_NOTE).not.toMatch(/claude|\bAI\b/i);
  });
});
