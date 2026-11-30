/**
 * Specialty audit, batch 2 (orthopaedics and trauma): consultant-level
 * clinical cases for the rule engine, the new complaints, history modules,
 * examinations, condition templates, staged pathways, provisional-fee
 * procedures and the Claude prompts. The integrity suites
 * (clerkingEngine.test.ts, differentialRelevance.test.ts) cover every new rule
 * key and the unrelated-diagnosis leak check; batch 1's cases stay in
 * specialtyAuditPlasticHand.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { COMPLAINT_BY_ID, searchComplaints } from '../clerking/complaints';
import { DIFFERENTIALS } from '../clerking/differentials';
import { EXAM_SECTIONS } from '../clerking/examination';
import { MODULES } from '../clerking/modules';
import { emptyClerking, rankDifferentials, ruleSuggestions } from '../clerking/engine';
import { AI_SYSTEM_PROMPT } from '../clerking/aiSuggestions';
import { CLERKING_PLAN_SYSTEM_PROMPT } from '../clerkingPlan/aiPlan';
import type { ClerkingData } from '../clerking/types';
import { CONDITION_BY_ID, conditionsIn, suggestedConditions } from '../clerkingPlan/conditions';
import { buildRulesPlan } from '../clerkingPlan/rulesPlan';
import { procedureCategories } from '../clerkingPlan/manualPlan';
import { clerking, complaint } from '../clerkingPlan/__tests__/fixtures';
import { surgicalProcedures, procedureMatches } from '../../../data/surgicalFees';
import { ORTHO_TRAUMA_FEE_TIERS, ORTHO_TRAUMA_GROUPS, ORTHO_TRAUMA_PROCEDURES } from '../../../data/orthoTraumaProcedures';
import { PATHWAY_BY_ID } from '../stagedCare/pathways';
import { suggestPathway } from '../stagedCare/pathwayEngine';

type Ctx = { ageYears?: number; sex?: string };
const ranked = (d: ClerkingData, ctx: Ctx) => rankDifferentials(d, ctx);
const ids = (d: ClerkingData, ctx: Ctx) => ranked(d, ctx).map(r => r.rule.id);
function one(complaintId: string, answers: Record<string, string | string[]>, exam: ClerkingData['exam'] = {}, vitals: ClerkingData['vitals'] = {}): ClerkingData {
  const d = emptyClerking();
  d.complaints = [{ uid: '1', complaintId, label: COMPLAINT_BY_ID[complaintId].label, duration: { value: 1, unit: 'days' }, answers }];
  d.exam = exam;
  d.vitals = vitals;
  return d;
}

describe('consultant clinical cases (rules)', () => {
  it('a knee dislocation flags popliteal artery injury as dangerous', () => {
    const d = one('dislocation', { ot_energy: 'High energy (road crash, fall over 3 m / 2 storeys, crush, gunshot, blast, ejection)', ot_region: ['Knee'] },
      { knee_exam: { kn_collateral: 'Opens in full extension (multiligament / cruciate)', kn_distal_pulses: 'Absent' }, msk: { msk_deformity_type: 'Joint dislocated' } });
    const r = ranked(d, { ageYears: 28, sex: 'Male' });
    expect(r[0].rule.id).toBe('knee_dislocation');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.label).toMatch(/popliteal artery/);
    expect(r[0].rule.investigations.join(' ')).toMatch(/ABPI|ankle–brachial/);
    const vascular = r.find(x => x.rule.id === 'vascular_injury');
    expect(vascular?.rule.dangerous).toBe(true);
    expect(vascular!.score).toBeGreaterThanOrEqual(3);
    expect(ruleSuggestions(d, { ageYears: 28, sex: 'Male' }).find(s => s.id === 'rules:dx:knee_dislocation')?.priority).toBe('urgent');
  });

  it('a child with a hot swollen hip, fever, refusal to weight-bear and raised CRP ranks septic arthritis above transient synovitis', () => {
    const d = one('child_limp', {
      cm_presentation: 'Refuses to bear weight', cm_fever: '38.5 °C or more', cm_kocher_labs: ['CRP over 20 mg/L', 'ESR over 40 mm/h'], cm_pain_site: 'Hip / groin',
    }, { hip_exam: { hip_rotation: 'All movement painful / refused (irritable hip)' }, msk: { msk_joint_warmth: 'Yes' } }, { temperature: 39.1 });
    const got = ids(d, { ageYears: 6, sex: 'Female' });
    expect(got[0]).toBe('septic_arthritis');
    expect(got).toContain('transient_synovitis');
    expect(got.indexOf('septic_arthritis')).toBeLessThan(got.indexOf('transient_synovitis'));
    expect(DIFFERENTIALS.septic_arthritis.dangerous).toBe(true);
  });

  it('a well, afebrile child with a recent cold and normal markers ranks transient synovitis above septic arthritis', () => {
    const d = one('child_limp', { cm_presentation: 'Limping', cm_fever: 'No fever', cm_kocher_labs: ['All normal'], cm_recent_illness: 'Cold / sore throat / viral illness in the last 2 weeks' });
    const got = ids(d, { ageYears: 5, sex: 'Male' });
    expect(got.indexOf('transient_synovitis')).toBeLessThan(got.indexOf('septic_arthritis'));
  });

  it('saddle anaesthesia, urinary retention and back pain flag cauda equina (urgent, emergency MRI)', () => {
    const d = one('back_pain', { sp_saddle: 'Yes', sp_bladder: 'Painless retention (cannot pass urine)', sp_pattern: 'Pain in both legs' });
    const r = ranked(d, { ageYears: 42, sex: 'Female' });
    expect(r[0].rule.id).toBe('cauda_equina');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.investigations[0]).toMatch(/EMERGENCY MRI/);
    expect(ruleSuggestions(d, { ageYears: 42, sex: 'Female' }).find(s => s.id === 'rules:dx:cauda_equina')?.priority).toBe('urgent');
    // Red flags argue against "mechanical" back pain.
    const mech = r.find(x => x.rule.id === 'mechanical_back_pain');
    expect(mech?.against.join(' ')).toMatch(/cauda equina/);
  });

  it('a 13-year-old obese boy with knee pain and a limp considers SCFE; an adult does not', () => {
    const d = one('knee_pain', { cm_pain_site: 'Thigh or knee (may be referred from the hip)', cm_presentation: 'Limping' }, { general: { nutrition: 'Overweight / obese' } });
    const r = ranked(d, { ageYears: 13, sex: 'Male' });
    const scfe = r.find(x => x.rule.id === 'scfe');
    expect(scfe).toBeDefined();
    expect(scfe!.rule.dangerous).toBe(true);
    expect(scfe!.score).toBeGreaterThan(0);
    expect(scfe!.rule.investigations[0]).toMatch(/BOTH hips/);
    expect(ids(d, { ageYears: 35, sex: 'Male' })).not.toContain('scfe');
  });

  it('a Drehmann sign in an adolescent ranks SCFE first', () => {
    const d = one('child_limp', { cm_presentation: 'Limping', cm_endocrine: 'Yes' }, { hip_exam: { hip_rotation: 'Leg rolls into external rotation on flexion (Drehmann sign)' } });
    expect(ids(d, { ageYears: 12, sex: 'Male' })[0]).toBe('scfe');
  });

  it('an older woman with a shortened, externally rotated leg after a fall from standing ranks hip fracture first', () => {
    const d = one('hip_fracture_older', { injury_mechanism: 'Fall from standing height (low energy)', ot_region: ['Hip'] }, { hip_exam: { hip_posture: 'Shortened and externally rotated (hip fracture)' } });
    const r = ranked(d, { ageYears: 82, sex: 'Female' });
    expect(r[0].rule.id).toBe('hip_fracture');
    expect(r[0].rule.management.join(' ')).toMatch(/day of, or the day after/);
  });

  it('a dashboard injury with a posteriorly dislocated hip ranks hip dislocation first (reduce within 6 h)', () => {
    const d = one('dislocation', { ot_position: 'Knee struck against the dashboard' }, { hip_exam: { hip_posture: 'Shortened, flexed, adducted and internally rotated (posterior dislocation)' } });
    const r = ranked(d, { ageYears: 30, sex: 'Male' });
    expect(r[0].rule.id).toBe('hip_dislocation');
    expect(r[0].rule.management[0]).toMatch(/6 hours/);
  });

  it('a white pulseless hand after a child\'s elbow fracture flags a supracondylar fracture (dangerous), only in children', () => {
    const d = one('upper_limb_injury', { ot_region: ['Elbow'], injury_mechanism: 'Fall on outstretched hand' },
      { limb_vascular: { lv_pulses: 'Absent — Doppler signal present' }, limb_neuro: { ln_named_nerve: ['Anterior interosseous (cannot make an "OK" sign)'] } });
    const r = ranked(d, { ageYears: 6, sex: 'Male' });
    expect(r[0].rule.id).toBe('supracondylar_fracture');
    expect(r[0].rule.dangerous).toBe(true);
    expect(ids(d, { ageYears: 40, sex: 'Male' })).not.toContain('supracondylar_fracture');
  });

  it('a positive Simmonds–Thompson test ranks Achilles rupture first', () => {
    const d = one('achilles_injury', { jt_mechanism: 'Sudden push-off (running, jumping)', jt_pop: 'Yes' }, { ankle_foot_exam: { af_thompson: 'No plantarflexion (Achilles rupture)' } });
    expect(ids(d, { ageYears: 38, sex: 'Male' })[0]).toBe('achilles_rupture');
  });

  it('a positive Lachman and pivot shift after a twisting injury rank ACL tear first', () => {
    const d = one('knee_injury', { jt_mechanism: 'Twisting on a planted foot', jt_pop: 'Yes', jt_swelling_onset: 'Within 2 hours of injury (haemarthrosis)' },
      { knee_exam: { kn_lachman: 'Increased translation, soft end point (ACL)', kn_pivot: 'Positive' } });
    expect(ids(d, { ageYears: 22, sex: 'Male' })[0]).toBe('acl_tear');
  });

  it('tight bone-setter splints with a dead limb rank bone-setter gangrene first (dangerous)', () => {
    const d = one('bonesetter_complication', { ot_first_aid: ['Traditional bone-setter (splint / bandage / manipulation)'], ot_bonesetter: ['Tight circumferential splints (sticks / bamboo / cloth)', 'Splint still on now'] },
      { msk: { msk_limb_viability: 'Dead (gangrene / mummified)' }, limb_vascular: { lv_colour: 'Black (gangrene)' } });
    const r = ranked(d, { ageYears: 25, sex: 'Male' });
    expect(r[0].rule.id).toBe('bonesetter_gangrene');
    expect(r[0].rule.dangerous).toBe(true);
  });

  it('a sinus over thickened bone ranks chronic osteomyelitis first', () => {
    const d = one('chronic_bone_sinus', {}, { msk: { msk_bone_signs: 'Thickened, irregular bone with a sinus (chronic osteomyelitis)', msk_skin_over: 'Sinus discharging over bone' } });
    expect(ids(d, { ageYears: 14, sex: 'Male' })[0]).toBe('chronic_osteomyelitis');
  });

  it('a hard, rapidly growing bony swelling with night pain in a teenager ranks osteosarcoma first (dangerous)', () => {
    const d = one('bone_swelling', { pain_night: 'Yes', lump_growth: 'Rapid (weeks)', lump_site: 'Knee' }, { msk: { msk_bone_signs: 'Hard bony swelling', msk_site: 'Knee' } });
    const r = ranked(d, { ageYears: 15, sex: 'Male' });
    expect(r[0].rule.id).toBe('osteosarcoma');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management.join(' ')).toMatch(/outside the treating centre/);
  });

  it('a fracture in an unwitnessed injury with a story that does not fit flags non-accidental injury in a child only', () => {
    const d = one('upper_limb_injury', { cm_nai: 'Yes', cm_trauma: 'Unwitnessed / unexplained' });
    expect(ranked(d, { ageYears: 1, sex: 'Female' }).find(x => x.rule.id === 'nai_fracture')?.rule.dangerous).toBe(true);
    expect(ids(d, { ageYears: 30, sex: 'Female' })).not.toContain('nai_fracture');
  });

  it('an open wound over a fracture ranks open fracture with BOAST timings', () => {
    const d = one('open_fracture_injury', { ot_deformity_now: 'Bone through the skin / wound over the injury' }, { msk: { msk_skin_over: 'Wound communicating with the fracture (open)' } });
    const r = ranked(d, { ageYears: 30, sex: 'Male' });
    expect(r[0].rule.id).toBe('open_fracture');
    const m = r[0].rule.management.join(' ');
    expect(m).toMatch(/within 1 hour/);
    expect(m).toMatch(/within 72 h/);
  });
});

describe('relevance and gates', () => {
  it('a child with a facial laceration still never gets testicular torsion (nor any trauma-to-the-limb rule)', () => {
    for (const sex of ['Male', 'Female', undefined]) {
      const d = one('facial_injury', { onset: 'Sudden (seconds–minutes)', precipitant: 'Trauma / injury' });
      const got = ids(d, { ageYears: 7, sex });
      expect(got).not.toContain('testicular_torsion');
      for (const x of ['knee_dislocation', 'hip_fracture', 'cauda_equina', 'scfe']) expect(got).not.toContain(x);
    }
  });

  it('a non-trauma patient with low blood pressure is not offered multiple trauma or haemorrhagic shock on vitals alone', () => {
    const d = one('fever', {}, {}, { temperature: 39, pulse: 130, bp_systolic: 80, respiratory_rate: 26 });
    const got = ids(d, { ageYears: 45, sex: 'Male' });
    expect(got).toContain('sepsis');
    expect(got).not.toContain('polytrauma');
    expect(got).not.toContain('traumatic_haemorrhagic_shock');
  });

  it('age gates: pulled elbow under 7, Perthes 3–12, aortic aneurysm 50 and over, osteosarcoma not in old age', () => {
    expect(DIFFERENTIALS.radial_head_subluxation.maxAgeYears).toBe(6);
    expect([DIFFERENTIALS.perthes.minAgeYears, DIFFERENTIALS.perthes.maxAgeYears]).toEqual([3, 12]);
    expect(DIFFERENTIALS.aaa.minAgeYears).toBe(50);
    expect(ids(one('back_pain', { sp_aaa: 'Yes' }), { ageYears: 40, sex: 'Male' })).not.toContain('aaa');
    expect(ids(one('back_pain', { sp_aaa: 'Yes' }), { ageYears: 70, sex: 'Male' })[0]).toBe('aaa');
    expect(ids(one('bone_swelling', {}), { ageYears: 80, sex: 'Male' })).not.toContain('osteosarcoma');
  });
});

describe('forms', () => {
  it('the ATLS primary and secondary survey exist and major trauma brings them', () => {
    expect(EXAM_SECTIONS.atls_primary.questions.map(q => q.id)).toEqual(expect.arrayContaining(['atls_x', 'atls_airway', 'atls_cspine', 'atls_breathing', 'atls_shock_class', 'atls_pelvic_binder', 'atls_gcs', 'atls_exposure']));
    expect(EXAM_SECTIONS.atls_secondary.questions.map(q => q.id)).toContain('ss_pelvis');
    for (const id of ['major_trauma', 'rta']) expect(COMPLAINT_BY_ID[id].exams).toEqual(expect.arrayContaining(['atls_primary', 'atls_secondary']));
  });
  it('the joint examinations carry the consultant special tests', () => {
    const q = (s: string) => EXAM_SECTIONS[s].questions.map(x => x.id);
    expect(q('knee_exam')).toEqual(expect.arrayContaining(['kn_lachman', 'kn_pivot', 'kn_meniscal', 'kn_collateral', 'kn_extensor', 'kn_abpi', 'kn_icd', 'kn_imd']));
    expect(q('shoulder_exam')).toEqual(expect.arrayContaining(['sh_impingement', 'sh_cuff', 'sh_instability', 'sh_axillary_nerve']));
    expect(q('hip_exam')).toEqual(expect.arrayContaining(['hip_trendelenburg', 'hip_thomas', 'hip_faber_fadir', 'hip_infant', 'hip_rotation', 'hip_true_lld']));
    expect(q('ankle_foot_exam')).toEqual(expect.arrayContaining(['af_ottawa', 'af_thompson', 'af_pirani']));
    expect(q('spine_neuro')).toEqual(expect.arrayContaining(['sn_myo_l5', 'sn_reflex_ankle', 'sn_perianal', 'sn_anal_tone', 'sn_pvr', 'sn_slr', 'sn_femoral_stretch', 'sn_spurling', 'sn_asia']));
    expect(q('msk')).toEqual(expect.arrayContaining(['msk_look', 'msk_skin_over', 'msk_bone_signs', 'msk_lld', 'msk_gait']));
    expect(q('cond_fracture_exam')).toEqual(expect.arrayContaining(['fx_ex_gustilo', 'fx_ex_delta_p', 'fx_ex_physis', 'fx_ex_tscherne']));
  });
  it('the history modules ask mechanism and energy, bone-setter treatment, red flags, Kocher items and FRAX', () => {
    const q = (m: string) => MODULES[m].questions.map(x => x.id);
    expect(q('ortho_trauma')).toEqual(expect.arrayContaining(['ot_energy', 'ot_first_aid', 'ot_bonesetter', 'ot_weight_bear', 'ot_nv_symptoms', 'ot_premorbid_mobility']));
    expect(q('spine_hx')).toEqual(expect.arrayContaining(['sp_saddle', 'sp_bladder', 'sp_bowel', 'sp_malignancy', 'sp_infection', 'sp_aaa']));
    expect(q('child_msk')).toEqual(expect.arrayContaining(['cm_fever', 'cm_kocher_labs', 'cm_nai', 'cm_ddh_risk', 'cm_rickets_risk']));
    expect(q('bone_health')).toEqual(expect.arrayContaining(['bone_prev_fracture', 'bone_parent_hip', 'bone_glucocorticoids', 'bone_frax_major']));
    expect(MODULES.injury.questions.find(x => x.id === 'injury_mechanism')?.options).toContain('Fall from a tree (palm-wine tapping, fruit picking)');
  });
  it('new complaints are found by what clinicians type', () => {
    const first = (q: string) => searchComplaints(q).map(r => r.complaint.id);
    expect(first('okada accident')).toContain('major_trauma');
    expect(first('bone setter')).toContain('bonesetter_complication');
    expect(first('CTEV')).toContain('clubfoot');
    expect(first('cauda equina')).toContain('back_pain');
    expect(first('SCFE')).toContain('child_limp');
    expect(first('neck of femur fracture')).toContain('hip_fracture_older');
    expect(first('chronic osteomyelitis')).toContain('chronic_bone_sinus');
    expect(first('ACL tear')).toContain('knee_injury');
  });
});

describe('condition templates', () => {
  const plan = (cid: string, answers: Record<string, string | string[]>, exam: ClerkingData['exam'] = {}, c: Ctx = { ageYears: 35, sex: 'Male' }, vitals: Record<string, number> = {}) =>
    buildRulesPlan({ data: clerking({ complaints: [complaint(cid, COMPLAINT_BY_ID[cid].label, answers)], vitals: { weight: 70, ...vitals }, exam }), ctx: c });
  const lineIds = (p: ReturnType<typeof buildRulesPlan>) => p.lines.map(l => l.id);

  it('join their complaints', () => {
    expect(conditionsIn({ complaints: [complaint('lower_limb_injury', 'Leg injury')] }).map(t => t.id)).toContain('fracture');
    expect(conditionsIn({ complaints: [complaint('back_pain', 'Back pain')] }).map(t => t.id)).toContain('low_back_pain');
    expect(conditionsIn({ complaints: [complaint('hot_joint', 'Hot joint')] }).map(t => t.id)).toContain('septic_arthritis');
    expect(suggestedConditions({ complaints: [complaint('child_limp', 'Limp')] }).map(t => t.id)).toContain('septic_arthritis');
    expect(CONDITION_BY_ID.hip_fracture.suggestFor).toContain('fragility_fracture');
  });

  it('open tibial fracture: antibiotics within 1 h and definitive cover within 72 h', () => {
    const p = plan('lower_limb_injury', { fx_mechanism: 'Motorcycle / tricycle crash' }, { cond_fracture_exam: { fx_ex_bone: 'Tibia / fibula', fx_ex_open: 'Open: wound communicates with the fracture', fx_ex_gustilo: 'IIIB — periosteal stripping, needs flap cover' } });
    const abx = p.lines.find(l => l.id === 'med:fx_open_abx');
    expect(abx?.text).toMatch(/within 1 hour/);
    expect(p.lines.find(l => l.id === 'proc:fx_open_care')?.text).toMatch(/within 72 h/);
    expect(p.lines.find(l => l.id === 'proc:fx_definitive')?.text).toMatch(/intramedullary nail/);
    expect(p.hardRules.join(' ')).toMatch(/within 1 hour of injury/);
  });

  it('fracture follow-up records union (RUST), weight bearing and pin sites; a measured delta pressure under 30 triggers fasciotomy', () => {
    const items = CONDITION_BY_ID.fracture.followUp!.items.map(i => i.id);
    expect(items).toEqual(expect.arrayContaining(['rust_score', 'weight_bearing_status', 'pin_sites', 'xray_union']));
    const p = plan('lower_limb_injury', {}, { cond_fracture_exam: { fx_ex_bone: 'Tibia / fibula', fx_ex_delta_p: 22 } });
    expect(lineIds(p)).toContain('proc:fx_fasciotomy');
  });

  it('hip fracture: block, surgery by type (THR when independent), orthogeriatrics and bone health', () => {
    const p = plan('hip_fracture_older', { ot_premorbid_mobility: 'Independent outdoors', hf_amts: '10' }, { cond_hip_fracture_exam: { hf_ex_type: 'Intracapsular, displaced (Garden III–IV)' } }, { ageYears: 72, sex: 'Female' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:hf_block', 'proc:hf_surgery', 'ref:hf_orthogeriatric', 'ref:hf_bone']));
    expect(p.lines.find(l => l.id === 'proc:hf_surgery')?.text).toMatch(/total hip replacement/);
    expect(p.hardRules.join(' ')).toMatch(/day of, or the day after/);
  });

  it('back pain: cauda equina symptoms → emergency MRI and a hard rule; no red flags → NICE NG59, no imaging', () => {
    const ces = plan('back_pain', { sp_saddle: 'Yes', sp_bladder: 'Painless retention (cannot pass urine)' });
    expect(lineIds(ces)).toEqual(expect.arrayContaining(['inv:lbp_mri_ces', 'ref:lbp_spinal_now']));
    expect(ces.hardRules.join(' ')).toMatch(/emergency MRI/);
    const simple = plan('back_pain', { sp_pattern: 'Back / neck pain only', lbp_duration: 'Under 6 weeks (acute)' });
    expect(lineIds(simple)).toContain('proc:lbp_ng59');
    expect(lineIds(simple)).not.toContain('inv:lbp_mri_ces');
    expect(lineIds(simple)).not.toContain('inv:lbp_mri_flags');
  });

  it('septic arthritis: aspiration before antibiotics; a child with Kocher 3 or more goes to theatre', () => {
    const p = plan('hot_joint', { sa_joint: 'Hip', cm_presentation: 'Refuses to bear weight', cm_fever: '38.5 °C or more', cm_kocher_labs: ['ESR over 40 mm/h'] }, {}, { ageYears: 5, sex: 'Male' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['inv:sa_aspirate', 'inv:sa_bc', 'proc:sa_washout', 'med:sa_abx']));
    expect(p.hardRules.join(' ')).toMatch(/BEFORE the first dose of antibiotic/);
  });

  it('clubfoot: Ponseti casting, tenotomy when the midfoot is corrected, and the brace', () => {
    const p = plan('clubfoot', { ctev_tenotomy: 'Not yet' }, { cond_clubfoot_exam: { ctev_ex_pirani_mid: 0.5, ctev_ex_pirani_hind: 2, ctev_ex_dorsiflexion: 5, ctev_ex_abduction: 65 } }, { ageYears: 0, sex: 'Male' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:ctev_casts', 'proc:ctev_tenotomy', 'proc:ctev_brace']));
  });

  it('suspected bone tumour: refer to the sarcoma centre, and never biopsy or fix outside it', () => {
    const p = plan('bone_swelling', {}, { cond_bone_tumour_exam: { bt_ex_xray: 'Aggressive (periosteal reaction, cortical destruction, soft-tissue mass, permeative)' } }, { ageYears: 16, sex: 'Female' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['ref:bt_sarcoma', 'inv:bt_mri']));
    expect(p.hardRules.join(' ')).toMatch(/no biopsy/);
  });

  it('bone-setter splint still on: a hard rule to remove it; wet gangrene → guillotine amputation', () => {
    const p = plan('bonesetter_complication', { ot_bonesetter: ['Splint still on now'], tbs_now: ['Gangrene / dead limb'] }, { cond_bonesetter_exam: { tbs_ex_gangrene: 'Wet / spreading (infected)' } });
    expect(p.hardRules.join(' ')).toMatch(/Remove the traditional splint/);
    expect(p.lines.find(l => l.id === 'proc:tbs_amputation')?.text).toMatch(/guillotine/);
  });

  it('major trauma with shock within 3 h: tranexamic acid; after 3 h it is not offered', () => {
    const shock = { atls_primary: { atls_shock_class: 'III — hypotension, tachycardia, confused (30–40%)' } };
    expect(lineIds(plan('major_trauma', { mt_hours: '1' }, shock))).toContain('med:mt_txa');
    expect(lineIds(plan('major_trauma', { mt_hours: '5' }, shock))).not.toContain('med:mt_txa');
  });
});

describe('staged care pathways', () => {
  it('Ponseti clubfoot and chronic osteomyelitis pathways exist and are suggested from the complaint', () => {
    expect(PATHWAY_BY_ID.clubfoot_ponseti.stages.map(s => s.id)).toEqual(['casting', 'tenotomy', 'brace_fulltime', 'brace_night', 'surveillance']);
    expect(PATHWAY_BY_ID.chronic_osteomyelitis_staged.stages.map(s => s.id)).toContain('sequestrectomy');
    expect(suggestPathway(null, 'clubfoot', new Date())?.templateId).toBe('clubfoot_ponseti');
    expect(suggestPathway(null, 'chronic_bone_sinus', new Date())?.templateId).toBe('chronic_osteomyelitis_staged');
  });
});

describe('orthopaedic and trauma procedure catalogue (provisional fees)', () => {
  it('joins the one catalogue with unique ids, a group, synonyms and a description', () => {
    const all = surgicalProcedures.map(p => p.id);
    expect(new Set(all).size).toBe(all.length);
    expect(ORTHO_TRAUMA_PROCEDURES.length).toBeGreaterThanOrEqual(70);
    const groups = ORTHO_TRAUMA_GROUPS.map(g => g.id) as string[];
    for (const p of ORTHO_TRAUMA_PROCEDURES) {
      expect(all).toContain(p.id);
      expect(p.category).toBe('ortho_trauma');
      expect(groups).toContain(p.region);
      expect(p.synonyms?.length, p.id).toBeGreaterThan(0);
      expect(p.description?.length, p.id).toBeGreaterThan(20);
    }
  });

  it('copies every fee from an existing non-provisional entry, marked for the owner to confirm', () => {
    for (const p of ORTHO_TRAUMA_PROCEDURES) {
      expect(p.feeToConfirm).toBe(true);
      const mirror = surgicalProcedures.find(x => x.id === p.feeMirrors);
      expect(mirror, `${p.id} mirrors ${p.feeMirrors}`).toBeDefined();
      expect(mirror!.feeToConfirm).toBeFalsy();
      expect([p.minFee, p.maxFee, p.defaultFee, p.complexity]).toEqual([mirror!.minFee, mirror!.maxFee, mirror!.defaultFee, mirror!.complexity]);
    }
    for (const t of Object.values(ORTHO_TRAUMA_FEE_TIERS)) expect(surgicalProcedures.find(x => x.id === t.mirror)?.name).toBe(t.mirrorName);
  });

  it('does not duplicate a procedure the catalogue already had (including batch 1 and the trauma repairs)', () => {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const before = surgicalProcedures.filter(p => p.category !== 'ortho_trauma').map(p => norm(p.name));
    for (const p of ORTHO_TRAUMA_PROCEDURES) expect(before, p.name).not.toContain(norm(p.name));
    expect(ORTHO_TRAUMA_PROCEDURES.some(p => /below.knee amputation/i.test(p.name))).toBe(false);
  });

  it('is found by what clinicians type and grouped in the plan builder', () => {
    const find = (q: string) => surgicalProcedures.filter(p => procedureMatches(p, q)).map(p => p.id);
    expect(find('DHS')).toContain('orth-fx-014');
    expect(find('sequestrectomy')).toContain('orth-inf-004');
    expect(find('Ponseti')).toContain('orth-paed-001');
    expect(find('THR')).toContain('orth-jt-002');
    expect(find('Ilizarov')).toContain('orth-fx-028');
    const cats = procedureCategories().map(c => c.id);
    expect(cats).toEqual(expect.arrayContaining(['ortho_trauma:fracture', 'ortho_trauma:infection', 'ortho_trauma:joint', 'ortho_trauma:spine', 'ortho_trauma:paediatric', 'ortho_trauma:limb']));
    expect(cats).toContain('plastic_hand:hand');
  });
});

describe('Claude prompts', () => {
  it('direct consultant orthopaedic and trauma reasoning without inventing findings, and keep batch 1', () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant plastic, reconstructive and hand surgeon/);
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant orthopaedic and trauma surgeon/);
    expect(AI_SYSTEM_PROMPT).toMatch(/do not invent findings/);
    expect(AI_SYSTEM_PROMPT).toMatch(/ATLS first/);
    expect(AI_SYSTEM_PROMPT).toMatch(/cauda equina/);
    expect(AI_SYSTEM_PROMPT).toMatch(/bone-setter/);
    expect(AI_SYSTEM_PROMPT).toMatch(/popliteal artery/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/consultant orthopaedic and trauma surgeon/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/NEVER invent/);
  });
});
