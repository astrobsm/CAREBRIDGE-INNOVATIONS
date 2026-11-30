/**
 * Specialty audit, batch 1 (plastic, reconstructive and hand surgery):
 * consultant-level clinical cases for the rule engine, the new complaints,
 * examination items and condition templates, and the provisional-fee
 * procedure entries. The integrity tests in clerkingEngine.test.ts and
 * differentialRelevance.test.ts cover every new rule key and leak check.
 */
import { describe, it, expect } from 'vitest';
import { COMPLAINT_BY_ID, searchComplaints } from '../clerking/complaints';
import { DIFFERENTIALS } from '../clerking/differentials';
import { EXAM_SECTIONS } from '../clerking/examination';
import { MODULES } from '../clerking/modules';
import { emptyClerking, rankDifferentials, ruleSuggestions } from '../clerking/engine';
import { AI_SYSTEM_PROMPT } from '../clerking/aiSuggestions';
import type { ClerkingData } from '../clerking/types';
import { CONDITION_BY_ID, conditionsIn } from '../clerkingPlan/conditions';
import { buildRulesPlan } from '../clerkingPlan/rulesPlan';
import { procedureCategories } from '../clerkingPlan/manualPlan';
import { clerking, complaint } from '../clerkingPlan/__tests__/fixtures';
import { surgicalProcedures, procedureMatches } from '../../../data/surgicalFees';
import { PLASTIC_HAND_FEE_TIERS, PLASTIC_HAND_GROUPS, PLASTIC_HAND_PROCEDURES } from '../../../data/plasticHandProcedures';

type Ctx = { ageYears?: number; sex?: string };
const ranked = (d: ClerkingData, ctx: Ctx) => rankDifferentials(d, ctx);
const ids = (d: ClerkingData, ctx: Ctx) => ranked(d, ctx).map(r => r.rule.id);
function one(complaintId: string, answers: Record<string, string | string[]>, exam: ClerkingData['exam'] = {}): ClerkingData {
  const d = emptyClerking();
  d.complaints = [{ uid: '1', complaintId, label: COMPLAINT_BY_ID[complaintId].label, duration: { value: 1, unit: 'days' }, answers }];
  d.exam = exam;
  return d;
}

describe('consultant clinical cases (rules)', () => {
  it('a fight bite over the MCP joint ranks fight bite / septic joint first, flagged dangerous', () => {
    const d = one('fight_bite', { injury_mechanism: 'Punch — tooth wound over a knuckle (fight bite)' },
      { local_hand: { hand_knuckle_wound: 'Yes — skin only', hand_infection_site: 'Over a joint (septic joint)' } });
    const r = ranked(d, { ageYears: 24, sex: 'Male' });
    expect(r[0].rule.id).toBe('septic_arthritis_hand');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.label).toMatch(/fight bite/i);
    const s = ruleSuggestions(d, { ageYears: 24, sex: 'Male' }).find(x => x.id === 'rules:dx:septic_arthritis_hand');
    expect(s?.priority).toBe('urgent');
  });

  it('a changing pigmented acral lesion ranks melanoma first', () => {
    const d = one('pigmented_lesion', { lesion_change: ['Change in colour', 'Increasing size'], lesion_acral: 'Yes' },
      { local_skin_lesion: { lesion_site_type: 'Sole / palm (acral)', lesion_border: 'Irregular / notched' } });
    const r = ranked(d, { ageYears: 55, sex: 'Female' });
    expect(r[0].rule.id).toBe('melanoma');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management.join(' ')).toMatch(/Breslow/);
  });

  it('a widening nail streak with Hutchinson sign ranks melanoma above subungual haematoma', () => {
    const d = one('nail_streak', { lesion_nail_streak: 'Yes — widening, or pigment on the nail fold (Hutchinson sign)' },
      { local_skin_lesion: { lesion_nail_signs: 'Pigment on the nail fold (Hutchinson sign)' } });
    const got = ids(d, { ageYears: 60, sex: 'Male' });
    expect(got[0]).toBe('melanoma');
    expect(got.indexOf('melanoma')).toBeLessThan(got.indexOf('subungual_haematoma'));
  });

  it('Kanavel signs rank flexor sheath infection first, flagged dangerous', () => {
    const d = one('hand_infection', { hand_penetrating: 'Yes' }, { local_hand: { hand_kanavel: 'All four present', hand_infection_site: 'Flexor sheath' } });
    const r = ranked(d, { ageYears: 40, sex: 'Female' });
    expect(r[0].rule.id).toBe('flexor_sheath_infection');
    expect(r[0].rule.dangerous).toBe(true);
  });

  it('a sharp volar finger laceration with no DIP flexion ranks FDP (flexor tendon) division first', () => {
    const d = one('finger_injury', { injury_mechanism: 'Glass cut' }, { local_hand: { hand_fdp: 'Absent in a finger', hand_cascade: 'Finger held extended (flexor tendon cut)' } });
    const r = ranked(d, { ageYears: 30, sex: 'Male' });
    expect(r[0].rule.id).toBe('tendon_injury');
    expect(r[0].rule.label).toMatch(/FDP/);
  });

  it('a child with a facial laceration still never gets testicular torsion, even with the new rules', () => {
    for (const sex of ['Male', 'Female', undefined]) {
      const d = one('facial_injury', { onset: 'Sudden (seconds–minutes)', precipitant: 'Trauma / injury' });
      expect(ids(d, { ageYears: 7, sex })).not.toContain('testicular_torsion');
    }
  });

  it('a high-pressure injection injury is a surgical emergency', () => {
    const d = one('high_pressure_injection', { injury_mechanism: 'High-pressure injection (paint / grease / hydraulic)' }, { local_hand: { hand_injection_wound: 'Yes' } });
    const r = ranked(d, { ageYears: 35, sex: 'Male' });
    expect(r[0].rule.id).toBe('high_pressure_injection');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management[0]).toMatch(/EMERGENCY/);
  });

  it('a jammed fingertip that droops ranks mallet finger; a positive Finkelstein ranks de Quervain', () => {
    expect(ids(one('closed_finger_injury', { injury_mechanism: 'Fingertip jammed / struck end-on (closed)' }, { local_hand: { hand_cascade: 'Mallet finger' } }), { ageYears: 40 })[0]).toBe('mallet_finger');
    expect(ids(one('wrist_thumb_pain', { hand_radial_wrist: 'Yes' }, { local_hand: { hand_finkelstein: 'Positive' } }), { ageYears: 30, sex: 'Female' })[0]).toBe('de_quervain');
  });

  it('snuffbox tenderness after a fall brings in a scaphoid fracture (can\'t miss)', () => {
    const r = ranked(one('hand_injury', { injury_mechanism: 'Fall on outstretched hand' }, { local_hand: { hand_snuffbox: 'Tender' } }), { ageYears: 22, sex: 'Male' });
    expect(r[0].rule.id).toBe('scaphoid_fracture');
    expect(r[0].rule.dangerous).toBe(true);
  });

  it('flap monitoring findings rank flap compromise', () => {
    const d = one('flap_problem', {}, { flap_monitoring: { flap_colour: 'Blue / purple (congested)', flap_refill: 'Brisk under 1 s (venous congestion)', flap_pinprick: 'Rapid dark blood (venous congestion)' } });
    expect(ids(d, { ageYears: 50 })[0]).toBe('flap_compromise');
  });

  it('ISSVA: a warm pulsatile lesion with a thrill is an AV malformation, a port-wine stain a capillary malformation', () => {
    expect(ids(one('vascular_lesion', {}, { cond_vascular_anomaly_exam: { va_ex_type: 'Arteriovenous malformation (warm, pulsatile, thrill)', va_ex_thrill: 'Present' } }), { ageYears: 12 })[0]).toBe('arteriovenous_malformation');
    expect(ids(one('vascular_lesion', { va_onset: 'At birth (fully formed)' }, { cond_vascular_anomaly_exam: { va_ex_type: 'Capillary malformation (flat, port-wine)' } }), { ageYears: 2 })[0]).toBe('capillary_malformation');
    expect(DIFFERENTIALS.haemangioma.label).toMatch(/Infantile haemangioma/);
  });

  it('a late seroma around a textured implant raises BIA-ALCL', () => {
    const d = one('breast_implant_problem', { bra_implant_symptoms: ['Late swelling of the breast (over 1 year after surgery)'], bra_implant_surface: 'Textured' }, { breast_recon: { brx_implant_signs: 'Fluid collection (seroma)' } });
    const r = ranked(d, { ageYears: 45, sex: 'Female' });
    expect(r[0].rule.id).toBe('bia_alcl');
    expect(r[0].rule.dangerous).toBe(true);
  });

  it('orbital entrapment ranks a blow-out fracture, flagged dangerous', () => {
    const r = ranked(one('facial_injury', { injury_mechanism: 'Assault — blunt' }, { head_neck: { hn_eye_movement: 'Restricted with pain, nausea or bradycardia (entrapment)', hn_infraorbital: 'Reduced' } }), { ageYears: 14, sex: 'Male' });
    expect(r[0].rule.id).toBe('orbital_floor_fracture');
    expect(r[0].rule.dangerous).toBe(true);
  });
});

describe('corrected medicine', () => {
  it('polydactyly no longer recommends suture ligation', () => {
    expect(DIFFERENTIALS.polydactyly.management.join(' ')).toMatch(/not suture ligation/);
    expect(DIFFERENTIALS.polydactyly.management.join(' ')).not.toMatch(/ligature only/);
  });
  it('keloid is never excised alone; cSCC and BCC margins follow BAD', () => {
    expect(DIFFERENTIALS.keloid.management.join(' ')).toMatch(/never excise alone/);
    expect(DIFFERENTIALS.scc_skin.management.join(' ')).toMatch(/4 mm.*6 mm.*10 mm/);
    expect(DIFFERENTIALS.bcc.management.join(' ')).toMatch(/4 mm/);
  });
  it('herpetic whitlow is not incised; felon is not drained through the pinch surface', () => {
    expect(DIFFERENTIALS.herpetic_whitlow.management[0]).toMatch(/Do NOT incise/);
    expect(DIFFERENTIALS.felon.management.join(' ')).toMatch(/avoiding the pinch surface/);
  });
  it('flexor and extensor divisions are separate rules', () => {
    expect(DIFFERENTIALS.tendon_injury.label).toMatch(/Flexor/);
    expect(DIFFERENTIALS.extensor_tendon_injury.label).toMatch(/Extensor/);
  });
});

describe('forms', () => {
  it('the hand examination has the consultant tests', () => {
    const q = EXAM_SECTIONS.local_hand.questions.map(x => x.id);
    for (const id of ['hand_fpl', 'hand_epl', 'hand_elson', 'hand_2pd', 'hand_allen', 'hand_kanavel_signs', 'hand_finkelstein', 'hand_cmc_grind', 'hand_snuffbox', 'hand_cts_provocation', 'hand_ulnar_signs', 'hand_bouvier', 'hand_tabletop', 'hand_joint_stability', 'hand_compartments']) expect(q).toContain(id);
  });
  it('new sections exist: facial nerve (House–Brackmann), flap monitoring, breast reconstruction', () => {
    expect(EXAM_SECTIONS.facial_nerve.questions.map(x => x.id)).toContain('fn_hb_grade');
    expect(EXAM_SECTIONS.flap_monitoring.questions.map(x => x.id)).toEqual(expect.arrayContaining(['flap_colour', 'flap_refill', 'flap_temperature', 'flap_turgor', 'flap_doppler', 'flap_pinprick']));
    expect(EXAM_SECTIONS.breast_recon.questions.map(x => x.id)).toEqual(expect.arrayContaining(['brx_snn_left', 'brx_ptosis', 'brx_baker']));
    expect(COMPLAINT_BY_ID.flap_problem.exams).toContain('flap_monitoring');
    expect(COMPLAINT_BY_ID.facial_palsy.exams).toContain('facial_nerve');
  });
  it('non-injury hand complaints ask the hand history (dominance, occupation); injury complaints do not ask it twice', () => {
    expect(MODULES.hand.questions.map(q => q.id)).toEqual(expect.arrayContaining(['hand_dominance', 'hand_demands', 'hand_previous']));
    for (const id of ['hand_numbness', 'trigger_finger', 'hand_infection', 'wrist_thumb_pain']) expect(COMPLAINT_BY_ID[id].modules).toContain('hand');
    for (const id of ['hand_injury', 'finger_injury', 'fight_bite']) expect(COMPLAINT_BY_ID[id].modules).not.toContain('hand');
  });
  it('new complaints are found by what clinicians type', () => {
    const first = (q: string) => searchComplaints(q).map(r => r.complaint.id);
    expect(first('fight bite')).toContain('fight_bite');
    expect(first('mallet finger')).toContain('closed_finger_injury');
    expect(first('de quervain')).toContain('wrist_thumb_pain');
    expect(first('erbs palsy')).toContain('brachial_plexus');
    expect(first('pilonidal sinus')).toContain('pilonidal');
    expect(first('capsular contracture')).toContain('breast_implant_problem');
  });
});

describe('new condition templates', () => {
  const ctx = { ageYears: 30, sex: 'Male' };
  const plan = (cid: string, label: string, answers: Record<string, string | string[]>, exam: ClerkingData['exam'] = {}, c: Ctx = ctx) =>
    buildRulesPlan({ data: clerking({ complaints: [complaint(cid, label, answers)], vitals: { weight: 70 }, exam }), ctx: c });
  const lineIds = (p: ReturnType<typeof buildRulesPlan>) => p.lines.map(l => l.id);

  it('join their complaints', () => {
    expect(conditionsIn({ complaints: [complaint('fight_bite', 'Fight bite')] }).map(t => t.id)).toContain('hand_infection');
    expect(conditionsIn({ complaints: [complaint('cleft_lip_palate', 'Cleft')] }).map(t => t.id)).toContain('cleft_lip_palate');
    expect(CONDITION_BY_ID.cubital_tunnel.suggestFor).toContain('hand_numbness');
  });

  it('flexor sheath infection: same-day sheath irrigation and antibiotics', () => {
    const p = plan('hand_infection', 'Hand infection', { hi_cause: 'Thorn / splinter / puncture' }, { cond_hand_infection_exam: { hi_ex_type: 'Flexor sheath infection' } });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:hi_sheath', 'med:hi_antibiotic', 'inv:hi_culture']));
    expect(p.lines.find(l => l.id === 'proc:hi_sheath')?.urgency).toBe('urgent');
  });

  it('fight bite: joint washout from the catalogue and a blood-borne virus check', () => {
    const p = plan('fight_bite', 'Fight bite', { hi_cause: 'Punch to the mouth (fight bite)' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:hi_fight', 'inv:hi_bbv', 'med:hi_antibiotic']));
  });

  it('herpetic whitlow is not incised and gets no culture', () => {
    const p = plan('hand_infection', 'Hand infection', {}, { cond_hand_infection_exam: { hi_ex_type: 'Herpetic whitlow (vesicles)' } });
    expect(lineIds(p)).toContain('proc:hi_herpes');
    expect(lineIds(p)).not.toContain('proc:hi_drain');
    expect(lineIds(p)).not.toContain('inv:hi_culture');
  });

  it('mallet finger: splint, or fixation when the joint subluxes; jersey finger: urgent zone I repair', () => {
    expect(lineIds(plan('closed_finger_injury', 'Mallet', {}, { cond_closed_tendon_exam: { ct_ex_pattern: 'Mallet — DIP droops, cannot actively straighten' } }))).toContain('proc:ct_mallet_splint');
    expect(lineIds(plan('closed_finger_injury', 'Mallet', {}, { cond_closed_tendon_exam: { ct_ex_pattern: 'Mallet — DIP droops, cannot actively straighten', ct_ex_xray: 'Large fragment or joint subluxation' } }))).toContain('proc:ct_mallet_fix');
    expect(lineIds(plan('closed_finger_injury', 'Jersey', {}, { cond_closed_tendon_exam: { ct_ex_pattern: 'Jersey — cannot actively bend the DIP' } }))).toContain('proc:ct_jersey');
  });

  it("thumb / wrist pain: scaphoid imaging when the snuffbox is tender; de Quervain's injection only up to twice", () => {
    expect(lineIds(plan('wrist_thumb_pain', 'Wrist pain', {}, { cond_thumb_wrist_exam: { tw_ex_snuffbox: 'Tender' } }))).toEqual(expect.arrayContaining(['inv:tw_scaphoid', 'proc:tw_immobilise']));
    const twice = lineIds(plan('wrist_thumb_pain', 'Wrist pain', { tw_previous: 'Two or more steroid injections' }, { cond_thumb_wrist_exam: { tw_ex_finkelstein: 'Positive' } }));
    expect(twice).toContain('proc:tw_dq_release');
    expect(twice).not.toContain('proc:tw_dq_inject');
  });

  it('brachial plexus: urgent vascular referral when the radial pulse is absent; nerve surgery timing', () => {
    const p = plan('brachial_plexus', 'Brachial plexus', { bp_type: 'Adult traction injury (motorcycle / fall)' }, { cond_brachial_plexus_exam: { bp_ex_pulse: 'Absent' } });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['ref:bp_vascular', 'proc:bp_surgery', 'inv:bp_mri']));
  });

  it('cleft: feeding first, Pierre Robin airway is urgent, lip repair planned', () => {
    const p = plan('cleft_lip_palate', 'Cleft', { cleft_type: 'Cleft lip and palate — unilateral', cleft_assoc: ['Small jaw / breathing difficulty (Pierre Robin)'] }, {}, { ageYears: 0, sex: 'Female' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['ref:cleft_feeding_support', 'ref:cleft_airway', 'proc:cleft_lip', 'proc:cleft_palate']));
    expect(p.lines.find(l => l.id === 'ref:cleft_airway')?.urgency).toBe('urgent');
  });

  it('facial palsy: eye protection always; traumatic palsy explored within 72 h', () => {
    const p = plan('facial_palsy', 'Facial palsy', { fp_onset: 'After a wound or fracture', fp_duration: 'Under 72 hours' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:fp_eye', 'proc:fp_nerve']));
  });

  it('body contouring: smoking defers surgery and VTE risk is assessed', () => {
    const p = plan('abdominal_wall', 'Excess skin', { abd_smoking: 'Current' }, {}, { ageYears: 40, sex: 'Female' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:abd_stop_smoking', 'mon:abd_vte', 'proc:abd_operation']));
  });
});

describe('plastic and hand procedure catalogue (provisional fees)', () => {
  it('joins the one catalogue with unique ids, a group, synonyms and a description', () => {
    const all = surgicalProcedures.map(p => p.id);
    expect(new Set(all).size).toBe(all.length);
    expect(PLASTIC_HAND_PROCEDURES.length).toBeGreaterThanOrEqual(60);
    const groups = PLASTIC_HAND_GROUPS.map(g => g.id) as string[];
    for (const p of PLASTIC_HAND_PROCEDURES) {
      expect(all).toContain(p.id);
      expect(p.category).toBe('plastic_hand');
      expect(groups).toContain(p.region);
      expect(p.synonyms?.length, p.id).toBeGreaterThan(0);
      expect(p.description?.length, p.id).toBeGreaterThan(20);
    }
  });

  it('copies every fee from an existing non-provisional entry, marked for the owner to confirm', () => {
    for (const p of PLASTIC_HAND_PROCEDURES) {
      expect(p.feeToConfirm).toBe(true);
      const mirror = surgicalProcedures.find(x => x.id === p.feeMirrors);
      expect(mirror, `${p.id} mirrors ${p.feeMirrors}`).toBeDefined();
      expect(mirror!.feeToConfirm).toBeFalsy();
      expect([p.minFee, p.maxFee, p.defaultFee, p.complexity]).toEqual([mirror!.minFee, mirror!.maxFee, mirror!.defaultFee, mirror!.complexity]);
    }
    for (const t of Object.values(PLASTIC_HAND_FEE_TIERS)) expect(surgicalProcedures.find(x => x.id === t.mirror)?.name).toBe(t.mirrorName);
  });

  it('does not duplicate a procedure the catalogue already had', () => {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const before = surgicalProcedures.filter(p => p.category !== 'plastic_hand').map(p => norm(p.name));
    for (const p of PLASTIC_HAND_PROCEDURES) expect(before, p.name).not.toContain(norm(p.name));
  });

  it('is found by what clinicians type and grouped in the plan builder', () => {
    const find = (q: string) => surgicalProcedures.filter(p => procedureMatches(p, q)).map(p => p.id);
    expect(find('Hunter rod')).toContain('ph-hand-003');
    expect(find('trapeziectomy')).toContain('ph-hand-029');
    expect(find('otoplasty')).toContain('ph-cong-010');
    expect(find('SLNB')).toContain('ph-onc-003');
    const cats = procedureCategories().map(c => c.id);
    expect(cats).toEqual(expect.arrayContaining(['plastic_hand:hand', 'plastic_hand:congenital', 'plastic_hand:skin_oncology', 'plastic_hand:reconstruction', 'plastic_hand:breast_body']));
  });
});

describe('Claude prompt', () => {
  it('directs consultant-level, guideline-based reasoning without inventing findings', () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant plastic, reconstructive and hand surgeon/);
    expect(AI_SYSTEM_PROMPT).toMatch(/do not invent findings/);
    expect(AI_SYSTEM_PROMPT).toMatch(/acral lentiginous/);
    expect(AI_SYSTEM_PROMPT).toMatch(/BSSH/);
    expect(AI_SYSTEM_PROMPT).toMatch(/only when the documented findings support it/);
  });
});
