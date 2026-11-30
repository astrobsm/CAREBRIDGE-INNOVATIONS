/**
 * Specialty audit, batch 3 (general surgery, wounds and burns):
 * consultant-level clinical cases for the rule engine, the new complaints,
 * history modules, examinations, condition templates, provisional-fee
 * procedures and the Claude prompts. The integrity suites
 * (clerkingEngine.test.ts, differentialRelevance.test.ts) cover every new rule
 * key and the unrelated-diagnosis leak check; batches 1 and 2 keep their own
 * case files (specialtyAuditPlasticHand / specialtyAuditOrthoTrauma).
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
import { alvarado, glasgowBlatchford } from '../clerkingPlan/conditions/genSurg';
import { buildRulesPlan, conditionContext } from '../clerkingPlan/rulesPlan';
import { patientFacts } from '../clerkingPlan/facts';
import { procedureCategories } from '../clerkingPlan/manualPlan';
import { clerking, complaint } from '../clerkingPlan/__tests__/fixtures';
import { surgicalProcedures, procedureMatches } from '../../../data/surgicalFees';
import { GENSURG_FEE_TIERS, GENSURG_GROUPS, GENSURG_PROCEDURES } from '../../../data/genSurgWoundBurnProcedures';
import { burnResuscitation, maintenanceMlPerHour } from '../../burns/services/atlsBurnFluids';
import { suggestPathway } from '../stagedCare/pathwayEngine';

type Ctx = { ageYears?: number; sex?: string };
const ranked = (d: ClerkingData, ctx: Ctx) => rankDifferentials(d, ctx);
const ids = (d: ClerkingData, ctx: Ctx) => ranked(d, ctx).map(r => r.rule.id);
function one(complaintId: string, answers: Record<string, string | string[]>, exam: ClerkingData['exam'] = {}, vitals: ClerkingData['vitals'] = {}, pmh: Record<string, string> = {}): ClerkingData {
  const d = emptyClerking();
  d.complaints = [{ uid: '1', complaintId, label: COMPLAINT_BY_ID[complaintId].label, duration: { value: 1, unit: 'days' }, answers }];
  d.exam = exam;
  d.vitals = vitals;
  d.history.pmh = Object.fromEntries(Object.entries(pmh).map(([k, v]) => [k, { status: v }]));
  return d;
}
const plan = (cid: string, answers: Record<string, string | string[] | number>, exam: ClerkingData['exam'] = {}, c: Ctx = { ageYears: 35, sex: 'Male' }, vitals: Record<string, number> = {}, pmh: Record<string, string> = {}) =>
  buildRulesPlan({ data: clerking({ complaints: [complaint(cid, COMPLAINT_BY_ID[cid].label, answers)], vitals: { weight: 70, ...vitals }, exam, pmh }), ctx: c });
const lineIds = (p: ReturnType<typeof buildRulesPlan>) => p.lines.map(l => l.id);

describe('consultant clinical cases (rules)', () => {
  it('right iliac fossa pain with Rovsing sign and fever ranks appendicitis first (dangerous)', () => {
    const d = one('rif_pain', { gs_migration: 'Yes', gs_pain_now: 'Right lower abdomen', gs_anorexia: 'Yes' },
      { abdo_surgical: { as_rovsing: 'Positive', as_max_tender: 'Right iliac fossa' } }, { temperature: 38.4 });
    const r = ranked(d, { ageYears: 19, sex: 'Male' });
    expect(r[0].rule.id).toBe('appendicitis');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].reasons).toContain('Rovsing sign');
    expect(r[0].rule.management.join(' ')).toMatch(/WSES 2020/);
  });

  it('a tender, irreducible groin lump with vomiting flags a strangulated hernia (dangerous, urgent)', () => {
    const d = one('groin_lump', { lump_reducible: 'No', lump_painful: 'Painful', he_reducible: 'Recently stopped going back', he_obstruction: 'Yes' },
      { local_lump: { lump_tender: 'Tender' }, hernia_exam: { hx_reducible: 'Irreducible, tender and tense' } });
    const r = ranked(d, { ageYears: 52, sex: 'Male' });
    expect(r[0].rule.id).toBe('strangulated_hernia');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management.join(' ')).toMatch(/EMERGENCY surgery/);
    expect(ruleSuggestions(d, { ageYears: 52, sex: 'Male' }).find(s => s.id === 'rules:dx:strangulated_hernia')?.priority).toBe('urgent');
  });

  it('two weeks of fever then sudden generalised peritonism considers typhoid perforation first', () => {
    const d = one('acute_abdomen', { gs_fever_days: 'Fever for over 2 weeks', gs_pain_onset: 'Sudden and severe (like a blow)' },
      { abdo_surgical: { as_peritonism: 'Generalised (guarding everywhere, board-like rigidity)' } }, { temperature: 38.6 });
    const got = ids(d, { ageYears: 16, sex: 'Female' });
    expect(got[0]).toBe('typhoid_perforation');
    expect(DIFFERENTIALS.typhoid_perforation.dangerous).toBe(true);
    expect(got.indexOf('typhoid_perforation')).toBeLessThan(got.indexOf('perforated_peptic_ulcer'));
    expect(DIFFERENTIALS.typhoid_perforation.investigations.join(' ')).toMatch(/Widal is unreliable/);
  });

  it('an enclosed-space burn with a hoarse voice and singed nasal hair flags inhalation injury (dangerous), and a hard rule to secure the airway', () => {
    const d = one('flame_burn', { burn_enclosed: 'Yes', burn_mechanism: 'Flame' }, { airway_inhalation: { inhalation_signs: ['Hoarse voice', 'Singed nasal hair / eyebrows'] } });
    const r = ranked(d, { ageYears: 30, sex: 'Male' });
    expect(r[0].rule.id).toBe('inhalation_injury');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r.map(x => x.rule.id)).toContain('carbon_monoxide_poisoning');
    const p = plan('flame_burn', { burn_enclosed: 'Yes', burn_mechanism: 'Flame' }, { airway_inhalation: { inhalation_signs: ['Hoarse voice', 'Singed nasal hair / eyebrows'] } });
    expect(p.hardRules.join(' ')).toMatch(/secure the airway early/);
    expect(lineIds(p)).toContain('ref:ab_airway');
  });

  it('a diabetic foot ulcer that probes to bone ranks diabetic foot osteomyelitis first, and the plan asks for bone imaging and biopsy', () => {
    const d = one('foot_ulcer', { wound_site: 'Toe(s)' }, { local_wound: { wound_ptb: 'Positive' } }, {}, { diabetes: 'Yes' });
    const r = ranked(d, { ageYears: 61, sex: 'Female' });
    expect(r[0].rule.id).toBe('diabetic_foot_osteomyelitis');
    expect(r[0].rule.management.join(' ')).toMatch(/6 weeks/);
    const p = plan('foot_ulcer', {}, { cond_diabetic_foot_exam: { df_ex_probe: 'Positive', df_ex_iwgdf: '3(O) — with osteomyelitis' } }, { ageYears: 61, sex: 'Female' }, {}, { diabetes: 'Yes' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['inv:df_bone', 'proc:df_osteo', 'ref:df_mdt']));
  });

  it('a woman of 45 with a hard breast lump ranks breast cancer first and gets triple assessment on the 2-week-wait pathway', () => {
    const d = one('breast_lump', { breast_side: 'Left' }, { local_breast: { breast_mass_character: 'Hard, irregular' } });
    const r = ranked(d, { ageYears: 45, sex: 'Female' });
    expect(r[0].rule.id).toBe('breast_cancer');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.investigations[0]).toMatch(/Triple assessment/);
    const p = plan('breast_lump', { breast_side: 'Left' }, { local_breast: { breast_mass_character: 'Hard, irregular' } }, { ageYears: 45, sex: 'Female' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['ref:brl_2ww', 'inv:brl_imaging', 'inv:brl_core', 'ref:brl_mdt']));
    expect(p.lines.find(l => l.id === 'inv:brl_imaging')?.text).toMatch(/mammography/);
    expect(p.hardRules.join(' ')).toMatch(/Do not excise a breast lump/);
  });

  it('vomiting blood with melaena and NSAIDs ranks upper GI bleeding as dangerous with NICE CG141 management', () => {
    const d = one('upper_gi_bleed', { gb_type: ['Coffee-ground vomit', 'Black tarry stool (melaena)'], gb_drugs: ['NSAIDs (diclofenac, ibuprofen, piroxicam)'], gb_syncope: 'Yes' });
    const r = ranked(d, { ageYears: 58, sex: 'Male' });
    expect(r[0].rule.id).toBe('upper_gi_bleed');
    const m = r[0].rule.management.join(' ');
    expect(m).toMatch(/Do not give a PPI before endoscopy/);
    expect(m).toMatch(/tranexamic acid/);
  });

  it('a child with screaming bouts and red-currant jelly stool ranks intussusception first; never in an adult', () => {
    const d = one('child_abdomen', { ca_screaming: 'Yes', ca_stool: 'Red-currant jelly (blood and mucus)', ca_vomit: 'Green (bile)' });
    expect(ids(d, { ageYears: 1, sex: 'Male' })[0]).toBe('intussusception');
    expect(ids(d, { ageYears: 40, sex: 'Male' })).not.toContain('intussusception');
  });

  it('gross tympanitic distension with a coffee-bean loop ranks sigmoid volvulus first', () => {
    const d = one('bowel_obstruction', { gs_flatus: 'No — not since the pain started' }, { abdo_surgical: { as_distension: 'Gross, tympanitic, in the flanks (large bowel / volvulus)', as_axr: 'Coffee-bean loop (sigmoid volvulus)' } });
    expect(ids(d, { ageYears: 55, sex: 'Male' })[0]).toBe('sigmoid_volvulus');
  });

  it('a child with fever, rash and diarrhoea after a small scald flags toxic shock syndrome', () => {
    const d = one('child_burn', { burn_mechanism: 'Scald (hot liquid)', burn_child_illness: 'Yes' }, {}, { temperature: 39.2, pulse: 160 });
    const r = ranked(d, { ageYears: 2, sex: 'Female' });
    expect(r[0].rule.id).toBe('toxic_shock_burn');
    expect(r[0].rule.dangerous).toBe(true);
  });

  it('a hard fixed thyroid nodule with nodes and a hoarse voice ranks thyroid cancer first', () => {
    const d = one('thyroid', { th_growth: 'Rapidly growing over weeks' }, { neck_thyroid: { nt_consistency: 'Hard', nt_fixed: 'Fixed to surrounding structures', nt_nodes: 'Same side (levels II–VI)', nt_voice: 'Hoarse' } });
    const r = ranked(d, { ageYears: 38, sex: 'Female' });
    expect(r[0].rule.id).toBe('thyroid_cancer');
    expect(r[0].rule.investigations.join(' ')).toMatch(/phaeochromocytoma/);
  });
});

describe('relevance and gates', () => {
  it('a child with a facial laceration never gets testicular torsion, nor any new general-surgical diagnosis', () => {
    for (const sex of ['Male', 'Female', undefined]) {
      const d = one('facial_injury', { onset: 'Sudden (seconds–minutes)', precipitant: 'Trauma / injury' });
      const got = ids(d, { ageYears: 7, sex });
      expect(got).not.toContain('testicular_torsion');
      for (const x of ['strangulated_hernia', 'typhoid_perforation', 'appendicitis', 'undescended_testis', 'gynaecological_pain', 'intussusception', 'burn_nai']) expect(got).not.toContain(x);
    }
  });
  it('gynaecological causes of lower abdominal pain are offered to women only; undescended testis to boys only', () => {
    const d = one('rif_pain', { gs_gynae: 'Vaginal discharge', gs_pain_now: 'Right lower abdomen' });
    expect(ids(d, { ageYears: 24, sex: 'Female' })).toContain('gynaecological_pain');
    expect(ids(d, { ageYears: 24, sex: 'Male' })).not.toContain('gynaecological_pain');
    const g = one('child_groin', {}, { hernia_exam: { hx_testes: 'Undescended — impalpable' } });
    expect(ids(g, { ageYears: 1, sex: 'Male' })).toContain('undescended_testis');
    expect(ids(g, { ageYears: 1, sex: 'Female' })).not.toContain('undescended_testis');
  });
  it('age gates: anaplastic thyroid cancer from 50, metastatic neck node from 35, toxic shock and non-accidental burn to 16', () => {
    expect(DIFFERENTIALS.anaplastic_thyroid_cancer.minAgeYears).toBe(50);
    expect(DIFFERENTIALS.metastatic_neck_node.minAgeYears).toBe(35);
    expect(DIFFERENTIALS.toxic_shock_burn.maxAgeYears).toBe(16);
    expect(DIFFERENTIALS.burn_nai.maxAgeYears).toBe(16);
  });
});

describe('burn fluids agree with the burns domain (owner ATLS rule)', () => {
  it('a 4-year-old (16 kg) with a 10% scald gets 3 mL/kg/%TBSA resuscitation plus maintenance, exactly as the burns domain computes', () => {
    const p = plan('child_burn', { burn_mechanism: 'Scald (hot liquid)' }, { local_burn: { tbsa_percent: 10, burn_depth: 'Superficial partial thickness' } }, { ageYears: 4, sex: 'Male' }, { weight: 16 });
    const fluids = p.lines.find(l => l.id === 'med:ab_fluids');
    const domain = burnResuscitation(16, 10, true, null, null);
    expect(domain.total).toBe(480);
    expect(fluids?.text).toContain(`${domain.total} mL`);
    expect(fluids?.why).toMatch(/child under 14: 3/);
    const maint = p.lines.find(l => l.id === 'med:ab_maintenance');
    expect(maint?.text).toContain(`${maintenanceMlPerHour(16)} mL/h`);
    expect(lineIds(p)).toContain('mon:ab_tss');
  });
  it('an adult (14 or over) uses 2 mL/kg/%TBSA and no maintenance', () => {
    const p = plan('flame_burn', {}, { local_burn: { tbsa_percent: 20 } }, { ageYears: 30, sex: 'Male' }, { weight: 70 });
    expect(p.lines.find(l => l.id === 'med:ab_fluids')?.text).toContain(`${burnResuscitation(70, 20, false, null, null).total} mL`);
    expect(lineIds(p)).not.toContain('med:ab_maintenance');
  });
  it('the rule-based differentials state the same fluid rule', () => {
    expect(DIFFERENTIALS.burn_partial.management.join(' ')).toMatch(/children under 14: 3 mL\/kg\/%TBSA; 14 and over: 2 mL\/kg\/%TBSA; maintenance added if ≤ 30 kg; high-voltage electrical 4 mL\/kg\/%TBSA/);
  });
  it('carbon monoxide features add 100% oxygen and a hard rule; harmful applications are washed off', () => {
    const p = plan('smoke_inhalation', { burn_enclosed: 'Yes', burn_co_symptoms: 'Yes', burn_first_aid: ['Raw egg / palm oil / native application'] }, { local_burn: { tbsa_percent: 5 } });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['med:ab_oxygen', 'proc:ab_applied']));
    expect(p.hardRules.join(' ')).toMatch(/pulse oximetry reads falsely normal/);
  });
});

describe('scores', () => {
  it('Alvarado counts all eight items (maximum 10)', () => {
    const d = clerking({ complaints: [complaint('rif_pain', 'RIF pain', { gs_migration: 'Yes', gs_anorexia: 'Yes', gs_vomit_order: 'Pain first, then vomiting' })],
      exam: { abdo_surgical: { as_max_tender: 'Right iliac fossa', as_peritonism: 'Localised (guarding / rebound in one area)' }, cond_appendicitis_exam: { app_ex_temp: 'Yes', app_ex_wcc: 14, app_ex_neutrophils: 'Yes' } } });
    const c = conditionContext(d, patientFacts({ data: d, ctx: { ageYears: 20, sex: 'Male' } }));
    expect(alvarado(c)).toEqual({ score: 10, documented: 8 });
  });
  it('Glasgow–Blatchford: urea 9, Hb 11 (man), SBP 95, pulse 110, melaena = 3 + 3 + 2 + 1 + 1 = 10; null until urea, Hb and BP are known', () => {
    const d = clerking({ complaints: [complaint('upper_gi_bleed', 'UGIB', { gb_urea: 9, gb_hb: 11, gb_type: ['Black tarry stool (melaena)'] })], exam: { cond_upper_gi_bleed_exam: { ugib_ex_sbp: 95, ugib_ex_pulse: 110 } } });
    expect(glasgowBlatchford(conditionContext(d, patientFacts({ data: d, ctx: { ageYears: 60, sex: 'Male' } })))).toBe(10);
    const e = clerking({ complaints: [complaint('upper_gi_bleed', 'UGIB', { gb_urea: 9 })] });
    expect(glasgowBlatchford(conditionContext(e, patientFacts({ data: e, ctx: { ageYears: 60, sex: 'Male' } })))).toBeNull();
  });
});

describe('forms', () => {
  it('the surgical abdomen, hernia, anorectal, neck / thyroid and stoma examinations exist', () => {
    const q = (s: string) => EXAM_SECTIONS[s].questions.map(x => x.id);
    expect(q('abdo_surgical')).toEqual(expect.arrayContaining(['as_peritonism', 'as_mcburney', 'as_rovsing', 'as_psoas_obturator', 'as_murphy', 'as_mass_site', 'as_mass_features', 'as_dre', 'as_hernia_orifices', 'as_fast', 'as_erect_cxr']));
    expect(q('hernia_exam')).toEqual(expect.arrayContaining(['hx_site', 'hx_tubercle', 'hx_reducible', 'hx_cough', 'hx_deep_ring', 'hx_get_above', 'hx_testes']));
    expect(q('anorectal_exam')).toEqual(expect.arrayContaining(['ax_inspection', 'ax_fistula', 'ax_tone', 'ax_proctoscopy', 'ax_sigmoidoscopy']));
    expect(q('neck_thyroid')).toEqual(expect.arrayContaining(['nt_goitre', 'nt_retrosternal', 'nt_voice', 'nt_eye', 'nt_us', 'nt_fna', 'nt_cords']));
    expect(q('stoma_exam')).toEqual(expect.arrayContaining(['sx_colour', 'sx_output']));
    expect(q('local_breast')).toEqual(expect.arrayContaining(['breast_p_score', 'breast_imaging', 'breast_core', 'breast_skin_involvement', 'breast_supraclavicular']));
    expect(q('local_wound')).toEqual(expect.arrayContaining(['wound_iwii', 'wound_ptb', 'wound_granulation_pct', 'wound_slough_pct', 'wound_area_change', 'wound_biofilm', 'wound_aetiology']));
    expect(q('local_burn')).toEqual(expect.arrayContaining(['burn_depth_signs', 'burn_escharotomy', 'burn_compartment', 'burn_abdomen', 'burn_infection_signs']));
    expect(q('airway_inhalation')).toEqual(expect.arrayContaining(['airway_cohb', 'airway_co_signs', 'airway_nasendoscopy']));
    expect(q('pressure_area')).toEqual(expect.arrayContaining(['pa_braden', 'pa_device', 'pa_moisture', 'pa_heels']));
    expect(q('cond_diabetic_foot_exam')).toEqual(expect.arrayContaining(['df_ex_toe_pressure', 'df_ex_xray', 'df_ex_wifi_w', 'df_ex_wifi_i']));
  });
  it('the history modules ask SOCRATES-plus, bowel function, enteric fever, GI bleeding, NG12 red flags, wound and burn history', () => {
    const q = (m: string) => MODULES[m].questions.map(x => x.id);
    expect(q('acute_abdo')).toEqual(expect.arrayContaining(['gs_pain_start', 'gs_migration', 'gs_peritonism_hx', 'gs_flatus', 'gs_fever_days', 'gs_typhoid', 'gs_prev_abdo_surgery', 'gs_gynae']));
    expect(q('gi_bleed_hx')).toEqual(expect.arrayContaining(['gb_type', 'gb_syncope', 'gb_liver', 'gb_drugs', 'gb_urea', 'gb_hb']));
    expect(q('colorectal_hx')).toEqual(expect.arrayContaining(['cr_change', 'cr_bleed', 'cr_weight', 'cr_anaemia', 'cr_fit']));
    expect(q('wound_hx')).toEqual(expect.arrayContaining(['wh_duration', 'wh_dressings', 'wh_traditional', 'wh_exudate', 'wh_infection', 'wh_nutrition', 'wh_glucose', 'wh_trismus']));
    expect(q('burn')).toEqual(expect.arrayContaining(['burn_agent', 'burn_co_symptoms', 'burn_delay', 'burn_child_illness', 'burn_first_aid', 'burn_nai_concern']));
    expect(MODULES.burn.questions.find(x => x.id === 'burn_first_aid')?.options).toEqual(expect.arrayContaining(['Cool running water 20 min', 'Kerosene / petrol', 'Cow dung / soil']));
    expect(q('breast')).toEqual(expect.arrayContaining(['breast_lump_duration', 'breast_skin', 'breast_discharge_type', 'breast_risk', 'breast_traditional']));
  });
  it('new complaints are found by what clinicians type', () => {
    const first = (q: string) => searchComplaints(q).map(r => r.complaint.id);
    expect(first('typhoid perforation')).toContain('typhoid_perforation');
    expect(first('gas cylinder explosion')).toContain('flame_burn');
    expect(first('red currant jelly stool')).toContain('child_abdomen');
    expect(first('haematemesis')).toContain('upper_gi_bleed');
    expect(first('strangulated hernia')).toContain('irreducible_hernia');
    expect(first('colostomy')).toContain('stoma_problem');
    expect(first('Charcot foot')).toContain('hot_diabetic_foot');
    expect(first('smoke inhalation')).toContain('smoke_inhalation');
  });
});

describe('condition templates', () => {
  it('join their complaints and are suggested for the generic ones', () => {
    const t = (cid: string) => conditionsIn({ complaints: [complaint(cid, cid)] }).map(x => x.id);
    expect(t('rif_pain')).toContain('appendicitis');
    expect(t('acute_abdomen')).toContain('acute_abdomen');
    expect(t('typhoid_perforation')).toContain('typhoid_perforation');
    expect(t('child_burn')).toContain('acute_burn');
    expect(t('hot_diabetic_foot')).toContain('diabetic_foot');
    expect(t('burn_review')).toContain('burn_rehab');
    expect(t('breast_lump')).toContain('breast_triple_assessment');
    expect(suggestedConditions({ complaints: [complaint('acute_abdomen', 'Acute abdomen')] }).map(x => x.id)).toEqual(expect.arrayContaining(['appendicitis', 'typhoid_perforation', 'emergency_laparotomy']));
    expect(CONDITION_BY_ID.emergency_laparotomy.complaintIds).toEqual([]);
    expect(COMPLAINT_BY_ID.cond_emergency_laparotomy.system).toBe('General surgery conditions');
  });

  it('typhoid perforation: resuscitate, antibiotics, laparotomy and delayed skin closure; never wait for a Widal', () => {
    const p = plan('typhoid_perforation', { tp_hours: 30 }, { cond_typhoid_perforation_exam: { tp_ex_shock: 'Responds to fluids' } }, { ageYears: 14, sex: 'Male' });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:tp_resus', 'med:tp_abx', 'proc:tp_laparotomy', 'proc:tp_skin', 'ref:tp_public', 'ref:tp_late']));
    expect(p.hardRules.join(' ')).toMatch(/Widal/);
  });

  it('appendicitis: a high Alvarado score goes to appendicectomy; a low score is observed', () => {
    const high = plan('rif_pain', { gs_migration: 'Yes', gs_anorexia: 'Yes', gs_vomit_order: 'Pain first, then vomiting' },
      { abdo_surgical: { as_max_tender: 'Right iliac fossa', as_peritonism: 'Localised (guarding / rebound in one area)' }, cond_appendicitis_exam: { app_ex_temp: 'Yes', app_ex_wcc: 13 } }, { ageYears: 22, sex: 'Male' });
    expect(lineIds(high)).toEqual(expect.arrayContaining(['proc:app_surgery', 'med:app_prophylaxis']));
    const low = plan('rif_pain', { gs_migration: 'No', gs_anorexia: 'No' }, { cond_appendicitis_exam: { app_ex_temp: 'No', app_ex_wcc: 7 } }, { ageYears: 22, sex: 'Male' });
    expect(lineIds(low)).toContain('mon:app_low');
    expect(lineIds(low)).not.toContain('proc:app_surgery');
    const woman = plan('rif_pain', {}, {}, { ageYears: 24, sex: 'Female' });
    expect(lineIds(woman)).toContain('inv:app_preg');
  });

  it('hernia: a tender irreducible hernia is an emergency; a premature infant has an early herniotomy', () => {
    const strang = plan('irreducible_hernia', { he_obstruction: 'Yes' }, { hernia_exam: { hx_site: 'Inguinal', hx_reducible: 'Irreducible, tender and tense' } });
    expect(lineIds(strang)).toContain('proc:hn_emergency');
    expect(strang.hardRules.join(' ')).toMatch(/no forceful reduction/);
    const infant = plan('child_groin', { he_child: 'Premature (under 37 weeks)' }, { hernia_exam: { hx_site: 'Inguinal', hx_reducible: 'Reducible' } }, { ageYears: 0, sex: 'Male' });
    expect(infant.lines.find(l => l.id === 'proc:hn_herniotomy')?.text).toMatch(/no mesh/);
  });

  it('upper GI bleed: Glasgow–Blatchford 0 goes to outpatient endoscopy; a variceal bleed gets terlipressin; hard rules forbid a pre-endoscopy PPI', () => {
    const zero = plan('upper_gi_bleed', { gb_urea: 5, gb_hb: 14 }, { cond_upper_gi_bleed_exam: { ugib_ex_sbp: 130, ugib_ex_pulse: 80 } });
    expect(lineIds(zero)).toContain('fu:ugib_outpatient');
    const varices = plan('upper_gi_bleed', { gb_liver: 'Yes', gb_urea: 12, gb_hb: 8 }, { cond_upper_gi_bleed_exam: { ugib_ex_sbp: 88, ugib_ex_pulse: 120 } });
    expect(lineIds(varices)).toEqual(expect.arrayContaining(['med:ugib_terlipressin', 'proc:ugib_endoscopy']));
    expect(varices.hardRules.join(' ')).toMatch(/Do not give a PPI before endoscopy/);
  });

  it('colorectal: a 62-year-old with iron-deficiency anaemia meets NG12; a 30-year-old with paper bleeding gets FIT and review', () => {
    const p = plan('rectal_bleeding', { cr_anaemia: 'Yes', cr_change: 'Looser / more frequent for over 6 weeks' }, {}, { ageYears: 62, sex: 'Female' });
    expect(lineIds(p)).toContain('ref:crc_2ww');
    const q = plan('rectal_bleeding', { cr_bleed: 'On the paper only, after straining' }, {}, { ageYears: 30, sex: 'Male' });
    expect(lineIds(q)).toEqual(expect.arrayContaining(['inv:crc_fit', 'fu:crc_review']));
  });

  it('diabetic foot: toe pressure under 30 is chronic limb-threatening ischaemia — urgent vascular referral', () => {
    const p = plan('foot_ulcer', {}, { cond_diabetic_foot_exam: { df_ex_toe_pressure: 22, df_ex_pulses: 'One palpable' } }, { ageYears: 66, sex: 'Male' }, {}, { diabetes: 'Yes' });
    const v = p.lines.find(l => l.id === 'ref:df_vascular');
    expect(v?.urgency).toBe('urgent');
    expect(v?.text).toMatch(/chronic limb-threatening ischaemia/);
  });

  it('burn rehabilitation: slow healing gets pressure garments, an unstable scar a biopsy', () => {
    const p = plan('burn_review', { bs_healing: 'Took over 3 weeks to heal', bs_itch: 'Disturbs sleep' }, { cond_burn_rehab_exam: { br_ex_unstable: 'Recurrent breakdown / ulcer' } });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:br_garments', 'inv:br_biopsy', 'med:br_itch', 'proc:br_scar']));
  });

  it('every new template has complications and follow-up items', () => {
    for (const id of ['acute_abdomen', 'appendicitis', 'bowel_obstruction', 'typhoid_perforation', 'hernia', 'paediatric_abdomen', 'upper_gi_bleed', 'colorectal_red_flags', 'anorectal',
      'obstructive_jaundice', 'breast_triple_assessment', 'breast_abscess', 'thyroid_swelling', 'surgical_site_infection', 'stoma', 'emergency_laparotomy', 'abdominal_trauma', 'burn_rehab']) {
      const t = CONDITION_BY_ID[id];
      expect(t, id).toBeTruthy();
      expect(t.anticipatedComplications?.length, id).toBeGreaterThan(0);
      expect(t.followUp?.items.length, id).toBeGreaterThan(0);
      expect(t.sources.length, id).toBeGreaterThan(1);
    }
  });
});

describe('staged care', () => {
  it('a burn scar is not proposed the acute burn pathway; the hot diabetic foot joins the diabetic foot pathway', () => {
    expect(suggestPathway(null, 'child_burn', new Date())?.templateId).toBe('burns_excision_grafting');
    expect(suggestPathway(null, 'burn_scar_itch', new Date())?.templateId).not.toBe('burns_excision_grafting');
    expect(suggestPathway(null, 'hot_diabetic_foot', new Date())?.templateId).toBe('diabetic_foot_staged');
  });
});

describe('general surgery, wound and burn procedure catalogue (provisional fees)', () => {
  it('joins the one catalogue with unique ids, a group, synonyms and a description', () => {
    const all = surgicalProcedures.map(p => p.id);
    expect(new Set(all).size).toBe(all.length);
    expect(GENSURG_PROCEDURES.length).toBeGreaterThanOrEqual(80);
    const groups = GENSURG_GROUPS.map(g => g.id) as string[];
    for (const p of GENSURG_PROCEDURES) {
      expect(all).toContain(p.id);
      expect(p.category).toBe('gensurg_wound_burn');
      expect(groups).toContain(p.region);
      expect(p.synonyms?.length, p.id).toBeGreaterThan(0);
      expect(p.description?.length, p.id).toBeGreaterThan(20);
    }
  });
  it('copies every fee from an existing non-provisional entry, marked for the owner to confirm', () => {
    for (const p of GENSURG_PROCEDURES) {
      expect(p.feeToConfirm).toBe(true);
      const mirror = surgicalProcedures.find(x => x.id === p.feeMirrors);
      expect(mirror, `${p.id} mirrors ${p.feeMirrors}`).toBeDefined();
      expect(mirror!.feeToConfirm).toBeFalsy();
      expect([p.minFee, p.maxFee, p.defaultFee, p.complexity]).toEqual([mirror!.minFee, mirror!.maxFee, mirror!.defaultFee, mirror!.complexity]);
    }
    for (const t of Object.values(GENSURG_FEE_TIERS)) expect(surgicalProcedures.find(x => x.id === t.mirror)?.name).toBe(t.mirrorName);
  });
  it('does not duplicate a procedure the catalogue already had (batches 1–2, trauma repairs, burns)', () => {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const before = surgicalProcedures.filter(p => p.category !== 'gensurg_wound_burn').map(p => norm(p.name));
    for (const p of GENSURG_PROCEDURES) expect(before, p.name).not.toContain(norm(p.name));
    for (const re of [/^escharotomy$/i, /^fasciotomy$/i, /^incision & drainage/i, /^ray amputation/i, /below knee amputation/i]) expect(GENSURG_PROCEDURES.some(p => re.test(p.name)), String(re)).toBe(false);
  });
  it('is found by what clinicians type and grouped in the plan builder', () => {
    const find = (q: string) => surgicalProcedures.filter(p => procedureMatches(p, q)).map(p => p.id);
    expect(find('Lichtenstein')).toContain('gs-her-001');
    expect(find('typhoid perforation')).toContain('gs-abd-004');
    expect(find('haemorrhoidectomy')).toContain('gs-ano-004');
    expect(find('MRM')).toContain('gs-br-006');
    expect(find('hemithyroidectomy')).toContain('gs-end-001');
    expect(find('VAC dressing')).toContain('gs-wd-005');
    expect(find('tangential excision')).toContain('gs-bn-001');
    const cats = procedureCategories().map(c => c.id);
    expect(cats).toEqual(expect.arrayContaining(['gensurg_wound_burn:hernia', 'gensurg_wound_burn:abdominal', 'gensurg_wound_burn:breast', 'gensurg_wound_burn:endocrine', 'gensurg_wound_burn:wound', 'gensurg_wound_burn:burns']));
    expect(cats).toEqual(expect.arrayContaining(['plastic_hand:hand', 'ortho_trauma:fracture']));
  });
});

describe('Claude prompts', () => {
  it('direct consultant general-surgical, wound and burn reasoning without inventing findings, and keep batches 1–2', () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant plastic, reconstructive and hand surgeon/);
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant orthopaedic and trauma surgeon/);
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant general surgeon with burns and wound-care expertise/);
    expect(AI_SYSTEM_PROMPT).toMatch(/do not invent findings/);
    expect(AI_SYSTEM_PROMPT).toMatch(/typhoid \(enteric\) ileal perforation/);
    expect(AI_SYSTEM_PROMPT).toMatch(/carbon monoxide/);
    expect(AI_SYSTEM_PROMPT).toMatch(/children under 14: 3 mL\/kg\/%TBSA/);
    expect(AI_SYSTEM_PROMPT).toMatch(/Never list a diagnosis from an unrelated site or system/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/consultant general surgeon with burns and wound-care expertise/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/consultant orthopaedic and trauma surgeon/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/NEVER invent/);
  });
});
