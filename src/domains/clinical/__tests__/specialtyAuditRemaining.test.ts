/**
 * Specialty audit, batch 4b (paediatrics and the newborn, obstetrics and
 * gynaecology, dermatology, psychiatry, ENT, ophthalmology, urology,
 * oncology): consultant-level clinical cases for the rule engine, the new
 * complaints, history modules and examinations, condition templates,
 * provisional-fee procedures and the Claude prompts. The integrity suites
 * (clerkingEngine.test.ts, differentialRelevance.test.ts) cover every new
 * rule key, the sex gates and the unrelated-diagnosis leak check.
 */
import { describe, it, expect } from 'vitest';
import { COMPLAINT_BY_ID, searchComplaints } from '../clerking/complaints';
import { DIFFERENTIALS } from '../clerking/differentials';
import { SPECIALTY_DIFFERENTIALS } from '../clerking/differentialsSpecialties';
import { SPECIALTY_COMPLAINTS, SPECIALTY_COMPLAINT_EXTENSIONS } from '../clerking/complaintsSpecialties';
import { SPECIALTY_MODULES } from '../clerking/modulesSpecialties';
import { SPECIALTY_EXAM_SECTIONS } from '../clerking/examinationSpecialties';
import { EXAM_SECTIONS } from '../clerking/examination';
import { MODULES } from '../clerking/modules';
import { derivedFlags, emptyClerking, isGenericKey, rankDifferentials, ruleFitsPatient, ruleSuggestions, valuesForKey } from '../clerking/engine';
import type { ClerkingData } from '../clerking/types';
import { CONDITIONS, conditionsIn, suggestedConditions } from '../clerkingPlan/conditions';
import { buildRulesPlan } from '../clerkingPlan/rulesPlan';
import { clerking, complaint } from '../clerkingPlan/__tests__/fixtures';
import { PATIENT_COPY_EXCLUDE } from '../procedureReview/pdf';
import { procedureCategories } from '../clerkingPlan/manualPlan';
import { surgicalProcedures, procedureMatches } from '../../../data/surgicalFees';
import { AI_SYSTEM_PROMPT } from '../clerking/aiSuggestions';
import { CLERKING_PLAN_SYSTEM_PROMPT } from '../clerkingPlan/aiPlan';

type Ctx = { ageYears?: number; sex?: string };
const ranked = (d: ClerkingData, ctx: Ctx) => rankDifferentials(d, ctx);
const ids = (d: ClerkingData, ctx: Ctx) => ranked(d, ctx).map(r => r.rule.id);
function one(complaintId: string, answers: Record<string, string | string[] | number>, exam: ClerkingData['exam'] = {}, vitals: ClerkingData['vitals'] = {}, history: Partial<ClerkingData['history']> = {}): ClerkingData {
  const d = emptyClerking();
  d.complaints = [{ uid: '1', complaintId, label: COMPLAINT_BY_ID[complaintId].label, duration: { value: 1, unit: 'days' }, answers }];
  d.exam = exam;
  d.vitals = vitals;
  d.history = { ...d.history, ...history };
  return d;
}
const urgent = (d: ClerkingData, ctx: Ctx, id: string) => ruleSuggestions(d, ctx).find(s => s.id === `rules:dx:${id}`)?.priority;

describe('consultant clinical cases (rules)', () => {
  it('a febrile 18-month-old with a non-blanching rash flags meningococcal disease first (dangerous, urgent, antibiotics at once)', () => {
    const d = one('child_fever', { pa_rash: 'Non-blanching (does not fade under a glass)', pa_fever_days: 'Under 24 hours' }, {}, { temperature: 39.4, pulse: 168 });
    const r = ranked(d, { ageYears: 1.5, sex: 'Male' });
    expect(r[0].rule.id).toBe('meningococcal_sepsis');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management[0]).toMatch(/ceftriaxone AT ONCE/);
    expect(urgent(d, { ageYears: 1.5, sex: 'Male' }, 'meningococcal_sepsis')).toBe('urgent');
  });

  it('a 7-month pregnant woman with headache, BP 165/110 and proteinuria ranks pre-eclampsia first (magnesium sulfate as in the dosing guide)', () => {
    const d = one('pregnancy_hypertension', { ob_gest_weeks: 30, oa_pet: ['Severe headache'] }, { obs_exam: { obx_protein: '2+' } }, { bp_systolic: 165, bp_diastolic: 110 });
    const r = ranked(d, { ageYears: 28, sex: 'Female' });
    expect(r[0].rule.id).toBe('pre_eclampsia');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management.join(' ')).toMatch(/Magnesium sulfate/);
    expect(r[0].rule.management.join(' ')).toMatch(/Zuspan/);
    expect(r.findIndex(x => x.rule.id === 'eclampsia')).toBeGreaterThan(0);
  });

  it('pregnancy rules never fire for a man or a 6-year-old, even with the same findings', () => {
    const d = one('pregnancy_hypertension', { ob_gest_weeks: 30, oa_pet: ['Severe headache', 'Convulsion (fit)'] }, { obs_exam: { obx_protein: '3+ or more' } }, { bp_systolic: 170, bp_diastolic: 112 });
    const preg = SPECIALTY_DIFFERENTIALS.filter(r => r.sex === 'female' && r.minAgeYears === 10 && r.maxAgeYears === 55).map(r => r.id);
    expect(preg).toEqual(expect.arrayContaining(['pre_eclampsia', 'eclampsia', 'placenta_praevia', 'placental_abruption', 'pph', 'puerperal_sepsis', 'hyperemesis_gravidarum']));
    for (const ctx of [{ ageYears: 35, sex: 'Male' }, { ageYears: 6, sex: 'Female' }]) {
      const got = ids(d, ctx);
      for (const id of preg) expect(got, `${id} for ${ctx.sex} ${ctx.ageYears}`).not.toContain(id);
      for (const id of preg) expect(ruleFitsPatient(DIFFERENTIALS[id], ctx, true), id).toBe(false);
    }
  });

  it('a painful red eye with haloes, a fixed mid-dilated pupil and vomiting flags acute angle-closure glaucoma first', () => {
    const d = one('red_eye', { ey_symptoms: ['Red eye', 'Pain (more than gritty)', 'Haloes around lights', 'Headache with nausea / vomiting'], ey_vision_onset: 'Sudden (seconds to hours)' },
      { eye_exam: { eyx_pupil: 'Fixed, mid-dilated, oval', eyx_cornea: 'Hazy / cloudy' } });
    const r = ranked(d, { ageYears: 62, sex: 'Female' });
    expect(r[0].rule.id).toBe('acute_angle_closure');
    expect(r[0].rule.dangerous).toBe(true);
    expect(urgent(d, { ageYears: 62, sex: 'Female' }, 'acute_angle_closure')).toBe('urgent');
    expect(r.find(x => x.rule.id === 'conjunctivitis')?.against.length).toBeGreaterThan(0);
  });

  it('a 65-year-old man with visible painless haematuria triggers the urgent suspected cancer pathway', () => {
    const d = one('haematuria', { ur_haematuria: 'Visible, painless', gu_haematuria: 'Yes' }, {}, {}, { social: { smoking: 'Ex-smoker' } });
    const r = ranked(d, { ageYears: 65, sex: 'Male' });
    expect(r[0].rule.id).toBe('urological_cancer');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management[0]).toMatch(/Urgent suspected cancer pathway \(NICE NG12\)/);
    expect(urgent(d, { ageYears: 65, sex: 'Male' }, 'urological_cancer')).toBe('urgent');
  });

  it('a child who inhaled a peanut and has stridor flags an airway foreign body first', () => {
    const d = one('choking', { et_fb: 'Peanut / nut / seed inhaled', et_choking: 'Yes — still coughing, wheezing or noisy breathing' }, { resp: { added_sounds: 'Stridor' } });
    const r = ranked(d, { ageYears: 2, sex: 'Female' });
    expect(r[0].rule.id).toBe('airway_foreign_body');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management.join(' ')).toMatch(/rigid bronchoscopy/);
    // The same findings under the generic noisy-breathing complaint still bring it in.
    expect(ids(one('noisy_breathing', { et_fb: 'Peanut / nut / seed inhaled' }, { resp: { added_sounds: 'Stridor' } }), { ageYears: 2 })).toContain('airway_foreign_body');
  });

  it('widespread blistering with mucosal involvement after a new drug ranks SJS / TEN first', () => {
    const d = one('drug_rash', { rash_type: 'Blisters / bullae', rash_distribution: 'Mucous membranes involved', rash_new_drug: 'Yes', de_drug_timing: '4–28 days before the rash', de_drug_class: ['Co-trimoxazole / other sulfonamide'] },
      { derm_exam: { dex_nikolsky: 'Positive', dex_detached: 15 } });
    const r = ranked(d, { ageYears: 34, sex: 'Female' });
    expect(r[0].rule.id).toBe('sjs_ten');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.investigations.join(' ')).toMatch(/SCORTEN/);
    expect(r[0].rule.management[0]).toMatch(/Stop every non-essential drug/);
  });

  it('low mood with a specific plan to end life flags high immediate suicide risk (urgent, constant observation, no risk score)', () => {
    const d = one('depressed_mood', { ps_depression: ['Low mood most days', 'Loss of interest or pleasure'], sr_thoughts: 'Intends to act on them', sr_plan: 'Specific plan (method, time or place)', sr_means: ['Insecticide / "Sniper" (dichlorvos) / rat poison at home'] });
    const r = ranked(d, { ageYears: 24, sex: 'Male' });
    expect(r[0].rule.id).toBe('high_suicide_risk');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management[0]).toMatch(/constant observation/);
    expect(r[0].rule.investigations[0]).toMatch(/not a risk score \(NICE NG225\)/);
    expect(urgent(d, { ageYears: 24, sex: 'Male' }, 'high_suicide_risk')).toBe('urgent');
    expect(ids(d, { ageYears: 24, sex: 'Male' })).toContain('depression');
  });

  it('a child with a facial laceration never gets testicular torsion or any batch 4b diagnosis', () => {
    const d = emptyClerking();
    d.complaints = [{ uid: '1', complaintId: 'facial_injury', label: 'Facial injury', duration: { value: 2, unit: 'hours' }, answers: { onset: 'Sudden (seconds–minutes)', precipitant: 'Trauma / injury', severity: 'Severe — limits all activity' } }];
    const b4 = new Set(SPECIALTY_DIFFERENTIALS.map(r => r.id));
    for (const sex of ['Male', 'Female', undefined]) {
      const got = ids(d, { ageYears: 7, sex });
      expect(got).not.toContain('testicular_torsion');
      expect(got.filter(x => b4.has(x))).toEqual([]);
    }
  });

  it('a newborn jaundiced in the first 24 hours flags pathological jaundice; prolonged jaundice with pale stools flags biliary atresia', () => {
    const early = one('newborn_jaundice', { nn_jaundice_onset: 'Within the first 24 hours of life', nn_haemolysis: ['Mother blood group O'] });
    expect(ranked(early, { ageYears: 0 })[0].rule.id).toBe('neonatal_jaundice');
    expect(DIFFERENTIALS.neonatal_jaundice.investigations[0]).toMatch(/never rely on the eye/);
    const late = one('newborn_jaundice', { nn_jaundice_onset: 'Still jaundiced after 14 days (term) / 21 days (preterm)', nn_stool: 'Pale, chalky or white', nn_urine: 'Yes' });
    expect(ranked(late, { ageYears: 0 })[0].rule.id).toBe('biliary_atresia');
    // Neonatal rules are never offered beyond infancy.
    expect(ruleFitsPatient(DIFFERENTIALS.neonatal_sepsis, { ageYears: 4 }, true)).toBe(false);
  });

  it('a child with diarrhoea, lethargy and a very slow skin pinch ranks severe dehydration (Plan C by weight)', () => {
    const d = one('child_diarrhoea', { pg_drinking: 'Drinks poorly or not able to drink', pg_stool: 'Watery' }, { paed_exam: { px_dehydration: ['Lethargic or unconscious', 'Skin pinch goes back very slowly (over 2 s)', 'Sunken eyes'] } });
    const r = ranked(d, { ageYears: 1, sex: 'Female' });
    expect(r[0].rule.id).toBe('dehydration_child');
    expect(r[0].rule.management.join(' ')).toMatch(/100 mL\/kg/);
    expect(r[0].rule.management.join(' ')).toMatch(/NOT Plan C/);
  });

  it('heavy bleeding after delivery with a boggy uterus ranks PPH first with the E-MOTIVE bundle (oxytocin, tranexamic acid)', () => {
    const d = one('postpartum_bleeding', { pn_blood_loss: 'Heavy (over 500 mL)', pn_bleeding_now: ['Heavy fresh bleeding'] }, { obs_exam: { obx_uterine_tone: 'Boggy / atonic', obx_ebl: 900 } }, { pulse: 124, bp_systolic: 88 });
    const r = ranked(d, { ageYears: 31, sex: 'Female' });
    expect(r[0].rule.id).toBe('pph');
    expect(r[0].rule.management[0]).toMatch(/oxytocin 10 IU/);
    expect(r[0].rule.management[0]).toMatch(/Tranexamic acid 1 g IV within 3 hours/);
  });

  it('a rigid painful erection for 6 hours in a man with sickle cell disease ranks ischaemic priapism first (aspiration, not exchange first)', () => {
    const d = one('priapism', { ur_priapism_hours: 6, ur_priapism_type: 'Painful, fully rigid (ischaemic)', ur_priapism_cause: ['Sickle cell disease'] });
    const r = ranked(d, { ageYears: 19, sex: 'Male' });
    expect(r[0].rule.id).toBe('priapism');
    expect(r[0].rule.management.join(' ')).toMatch(/do not delay aspiration/);
    expect(ids(d, { ageYears: 19, sex: 'Female' })).not.toContain('priapism');
  });

  it('a cancer patient with fever 10 days after chemotherapy ranks neutropenic sepsis first (antibiotics within 1 hour)', () => {
    const d = one('cancer_known', { oc_emergency: ['Fever or feeling unwell within 6 weeks of chemotherapy'], oc_last_chemo: 10 }, {}, { temperature: 38.6, pulse: 112 });
    const r = ranked(d, { ageYears: 52, sex: 'Female' });
    expect(r[0].rule.id).toBe('neutropenic_sepsis');
    expect(r[0].rule.management[0]).toMatch(/within 1 hour/);
  });

  it('a chemical splash from cement says irrigate before anything else', () => {
    const d = one('eye_injury', { ey_trauma: 'Chemical — alkali (cement, lime, relaxer, drain cleaner)', ey_irrigated: 'Brief rinse only' });
    const r = ranked(d, { ageYears: 30, sex: 'Male' });
    expect(r[0].rule.id).toBe('chemical_eye_injury');
    expect(r[0].rule.management[0]).toMatch(/^IRRIGATE IMMEDIATELY/);
  });

  it('sudden one-sided hearing loss is an ENT emergency with steroids; a numb pale patch is leprosy, not vitiligo', () => {
    const snhl = one('sudden_hearing_loss', { et_hearing: 'Sudden loss in one ear (over hours to 3 days)' }, { ent_exam: { etx_tuning: 'Weber away from the deaf ear (sensorineural)' } });
    const r = ranked(snhl, { ageYears: 45 });
    expect(r[0].rule.id).toBe('sudden_snhl');
    expect(r[0].rule.management[0]).toMatch(/prednisolone/);
    const lep = one('skin_patches', { de_morphology: ['Pale or reddish numb patch'], de_numb: 'Yes' });
    const lr = ranked(lep, { ageYears: 30, sex: 'Male' });
    expect(lr[0].rule.id).toBe('leprosy');
    expect(lr.find(x => x.rule.id === 'vitiligo')?.against).toContain('Numb patch — leprosy');
  });
});

describe('history, examination and complaints', () => {
  it('the child add-on history is read through the paed. key and counts as background', () => {
    const d = emptyClerking();
    d.history.paediatric = { paed_imm_status: 'Never immunised', paed_muac: 10.8 };
    const flags = derivedFlags(d, { ageYears: 2 });
    expect(valuesForKey('paed.paed_imm_status', d, flags)).toEqual(['Never immunised']);
    expect(isGenericKey('paed.paed_muac')).toBe(true);
    expect(flags.age_under_5).toBe(true);
    const bp = emptyClerking(); bp.vitals = { bp_systolic: 162, bp_diastolic: 104 };
    const f2 = derivedFlags(bp, { ageYears: 30, sex: 'Female' });
    expect([f2.bp_140_90, f2.bp_160_110, f2.severe_hypertension]).toEqual([true, true, false]);
  });

  it('a MUAC under 11.5 cm in a toddler ranks severe acute malnutrition first', () => {
    const d = one('child_malnutrition', { nu_oedema: 'None' }, {}, {}, { paediatric: { paed_muac: 10.9 } });
    expect(ranked(d, { ageYears: 2, sex: 'Male' })[0].rule.id).toBe('sam');
  });

  it('no batch 4b question id is shared with another module or examination (answers are keyed by id)', () => {
    const mine = new Set([...Object.keys(SPECIALTY_MODULES), ...Object.keys(SPECIALTY_EXAM_SECTIONS)]);
    const owners = new Map<string, string[]>();
    for (const m of Object.values(MODULES)) for (const q of m.questions) owners.set(q.id, [...(owners.get(q.id) ?? []), m.id]);
    for (const e of Object.values(EXAM_SECTIONS)) for (const q of e.questions) owners.set(q.id, [...(owners.get(q.id) ?? []), e.id]);
    const clashes = [...owners.entries()].filter(([, o]) => o.length > 1 && o.some(x => mine.has(x)));
    expect(clashes).toEqual([]);
    for (const c of SPECIALTY_COMPLAINTS) {
      const qids = COMPLAINT_BY_ID[c.id].modules.flatMap(m => MODULES[m].questions.map(q => q.id));
      expect(new Set(qids).size, c.id).toBe(qids.length);
    }
  });

  it('the modules and examinations carry the standard scores and red flags', () => {
    const q = (sec: string, id: string) => EXAM_SECTIONS[sec].questions.find(x => x.id === id);
    for (const [sec, id] of [['paed_exam', 'px_etat_emergency'], ['paed_exam', 'px_traffic_light'], ['paed_exam', 'px_westley'], ['neonate_exam', 'nnx_tsb_chart'], ['obs_exam', 'obx_shock_index'],
      ['gyn_exam', 'gyx_rmi'], ['derm_exam', 'dex_scorten'], ['mse_exam', 'ms_4at'], ['mse_exam', 'ms_capacity'], ['ent_exam', 'etx_centor'], ['ent_exam', 'etx_feverpain'], ['ent_exam', 'etx_hints'],
      ['eye_exam', 'eyx_iop'], ['uro_exam', 'urx_dre'], ['onc_exam', 'ocx_ecog'], ['onc_exam', 'ocx_t']] as const) expect(q(sec, id), `${sec}.${id}`).toBeDefined();
    for (const [m, id] of [['psych_hx', 'ps_phq9'], ['psych_hx', 'ps_gad7'], ['psych_hx', 'ps_audit_c'], ['uro_hx', 'ur_ipss'], ['ob_acute_hx', 'oa_puqe'], ['derm_hx', 'de_dlqi']] as const)
      expect(MODULES[m].questions.find(x => x.id === id), `${m}.${id}`).toBeDefined();
    expect(MODULES.paed_acute_hx.questions.find(x => x.id === 'pa_danger')?.redFlags).toContain('Convulsions in this illness');
    expect(MODULES.suicide_hx.questions.find(x => x.id === 'sr_plan')?.redFlags).toContain('Specific plan (method, time or place)');
  });

  it('new complaints are found by what clinicians type', () => {
    const first = (q: string) => searchComplaints(q, 20).map(x => x.complaint.id);
    expect(first('epistaxis')).toContain('nosebleed');
    expect(first('Apollo')).toContain('red_eye');
    expect(first('PPH')).toContain('postpartum_bleeding');
    expect(first('pre-eclampsia')).toContain('pregnancy_hypertension');
    expect(first('mkpuru mmiri')).toContain('substance_problem');
    expect(first('kwashiorkor')).toContain('child_malnutrition');
    expect(first('BPH')).toContain('luts');
    expect(first('febrile convulsion')).toContain('child_convulsion');
    expect(first('neonatal jaundice')).toContain('newborn_jaundice');
    expect(SPECIALTY_COMPLAINTS.length).toBeGreaterThanOrEqual(70);
  });

  it('existing complaints keep what they had and gain the batch 4b fields', () => {
    expect(COMPLAINT_BY_ID.rash.differentials).toEqual(expect.arrayContaining(['drug_eruption', 'sjs_ten', 'cellulitis', 'urticaria', 'psoriasis', 'dress']));
    expect(COMPLAINT_BY_ID.haematuria.differentials).toEqual(expect.arrayContaining(['uti', 'schistosomiasis', 'urological_cancer', 'glomerulonephritis', 'prostate_cancer']));
    expect(COMPLAINT_BY_ID.scrotal_swelling.differentials).toEqual(expect.arrayContaining(['testicular_torsion', 'hydrocele', 'epididymo_orchitis', 'testicular_cancer', 'varicocele']));
    expect(COMPLAINT_BY_ID.self_harm.modules).toEqual(expect.arrayContaining(['injury', 'suicide_hx']));
    expect(COMPLAINT_BY_ID.eye_problem.exams).toEqual(expect.arrayContaining(['eye', 'eye_exam']));
    for (const id of Object.keys(SPECIALTY_COMPLAINT_EXTENSIONS)) expect(COMPLAINT_BY_ID[id], id).toBeDefined();
  });
});

describe('batch 4b procedures (provisional fees)', () => {
  it('join the catalogue under their own category, mirror an existing fee, do not duplicate, and are found by what clinicians type', () => {
    const os = surgicalProcedures.filter(p => p.category === 'other_specialties');
    expect(os.length).toBeGreaterThanOrEqual(30);
    for (const p of os) {
      expect(p.feeToConfirm, p.id).toBe(true);
      const mirror = surgicalProcedures.find(x => x.id === p.feeMirrors);
      expect(mirror, p.id).toBeDefined();
      expect([p.minFee, p.maxFee, p.defaultFee]).toEqual([mirror!.minFee, mirror!.maxFee, mirror!.defaultFee]);
    }
    expect(new Set(surgicalProcedures.map(p => p.id)).size).toBe(surgicalProcedures.length);
    expect(new Set(surgicalProcedures.map(p => p.name.toLowerCase())).size).toBe(surgicalProcedures.length);
    const find = (q: string) => surgicalProcedures.filter(p => procedureMatches(p, q)).map(p => p.category);
    for (const q of ['circumcision', 'MVA', 'epistaxis', 'chalazion', 'suprapubic catheter', 'priapism', 'VIA', 'tonsillectomy']) expect(find(q), q).toContain('other_specialties');
    expect(procedureCategories().map(c => c.label).some(l => l.startsWith('Other specialty procedures — '))).toBe(true);
  });
});

describe('Claude prompts', () => {
  it('direct consultant reasoning for every remaining specialty without inventing findings, and keep batches 1–4a', () => {
    for (const re of [/consultant paediatrician/, /IMCI danger signs/, /consultant obstetrician and gynaecologist/, /pregnancy rules only for a woman aged 10–55/, /consultant dermatologist/, /SCORTEN/,
      /consultant psychiatrist/, /never use a risk score/, /consultant ENT surgeon/, /consultant ophthalmologist/, /irrigate a chemical eye injury first/, /consultant urologist/, /consultant clinical oncologist/, /tumour board/,
      /do not invent findings/, /consultant plastic, reconstructive and hand surgeon/, /consultant orthopaedic and trauma surgeon/, /consultant general surgeon with burns and wound-care expertise/, /consultant physician in general internal medicine/])
      expect(AI_SYSTEM_PROMPT, String(re)).toMatch(re);
    for (const re of [/plan as a consultant paediatrician/, /E-MOTIVE/, /magnesium sulfate/, /NICE NG225/, /plan as a consultant physician/, /NEVER invent/])
      expect(CLERKING_PLAN_SYSTEM_PROMPT, String(re)).toMatch(re);
  });
});

describe('batch 4b condition templates', () => {
  type PCtx = { ageYears?: number; ageMonths?: number; sex?: string };
  const plan = (cid: string, answers: Record<string, string | string[] | number>, o: { exam?: ClerkingData['exam']; vitals?: Record<string, number | string>; ctx?: PCtx; paediatric?: Record<string, unknown> } = {}) => {
    const data = clerking({ complaints: [complaint(cid, COMPLAINT_BY_ID[cid].label, answers)], vitals: o.vitals ?? {}, exam: o.exam ?? {} });
    if (o.paediatric) data.history.paediatric = o.paediatric;
    return buildRulesPlan({ data, ctx: o.ctx ?? { ageYears: 30, sex: 'Female' } });
  };
  const line = (p: ReturnType<typeof buildRulesPlan>, id: string) => p.lines.find(l => l.id === id);
  const GROUPS = ['Paediatrics', 'Obstetrics and gynaecology', 'Dermatology', 'Psychiatry', 'ENT', 'Ophthalmology', 'Urology', 'Oncology'];

  it('cover every specialty, each with complications, follow-up items, sources and its own complaint', () => {
    const b4 = CONDITIONS.filter(t => GROUPS.includes(t.group));
    expect(b4.map(t => t.id)).toEqual(expect.arrayContaining(['febrile_child', 'child_dehydration', 'sam_child', 'child_pneumonia', 'neonatal_jaundice', 'neonatal_sepsis', 'pre_eclampsia', 'pph', 'early_pregnancy',
      'pregnancy_safety', 'leprosy_care', 'suicide_safety', 'depression_care', 'epistaxis_care', 'sore_throat_care', 'chemical_eye_injury', 'luts_bph', 'renal_colic_care', 'cancer_care']));
    expect(new Set(b4.map(t => t.group)).size).toBe(GROUPS.length);
    for (const t of b4) {
      expect(t.anticipatedComplications?.length, t.id).toBeGreaterThan(0);
      expect(t.followUp?.items.length, t.id).toBeGreaterThan(0);
      expect(t.sources.length, t.id).toBeGreaterThan(0);
      expect(t.complaintIds.length, t.id).toBeGreaterThan(0);
    }
    expect(conditionsIn({ complaints: [complaint('pregnancy_hypertension', 'PET')] }).map(t => t.id)).toContain('pre_eclampsia');
    expect(suggestedConditions({ complaints: [complaint('low_mood', 'Low mood')] }).map(t => t.id)).toEqual(expect.arrayContaining(['suicide_safety', 'depression_care']));
  });

  it('febrile child: malaria by weight band (18 kg = 2 tablets); a danger sign means admission', () => {
    const p = plan('child_fever', { pa_malaria_test: 'Positive', pa_danger: ['None'] }, { vitals: { weight: 18 }, ctx: { ageYears: 4, sex: 'Male' } });
    expect(line(p, 'med:fch_al')?.text).toMatch(/2 tablets/);
    expect(line(p, 'med:fch_paracetamol')?.medication?.weightBasis).toMatch(/15 mg\/kg × 18 kg/);
    const red = plan('child_fever', { pa_danger: ['Convulsions in this illness'] }, { vitals: { weight: 18 }, ctx: { ageYears: 4, sex: 'Male' } });
    expect(line(red, 'ref:fch_admit')?.urgency).toBe('urgent');
    expect(red.hardRules.join(' ')).toMatch(/Test every febrile child for malaria/);
  });

  it('dehydration: Plan C volumes by weight and age; severe acute malnutrition gets ReSoMal, never Plan C', () => {
    const p = plan('child_diarrhoea', {}, { exam: { addon_paediatric_exam: { paed_ex_hydration: 'Severe dehydration' } }, vitals: { weight: 8 }, ctx: { ageYears: 0, ageMonths: 9, sex: 'Female' } });
    expect(line(p, 'proc:cdh_plan_c')?.text).toMatch(/240 mL over 1 hour, then 560 mL over 5 hours/);
    const sam = plan('child_diarrhoea', {}, { exam: { addon_paediatric_exam: { paed_ex_hydration: 'Severe dehydration' } }, vitals: { weight: 8 }, ctx: { ageYears: 0, ageMonths: 9 }, paediatric: { paed_muac: 10.5 } });
    expect(line(sam, 'proc:cdh_plan_c')).toBeUndefined();
    expect(line(sam, 'proc:cdh_resomal')).toBeDefined();
  });

  it('severe pre-eclampsia: magnesium sulfate (Zuspan / Pritchard as in the dosing guide) and urgent BP control', () => {
    const p = plan('pregnancy_hypertension', { ob_gest_weeks: 32, oa_pet: ['Severe headache'] }, { vitals: { bp_systolic: 166, bp_diastolic: 112, weight: 70 } });
    expect(line(p, 'med:pet_mgso4')?.text).toMatch(/4 g IV over 15–20 minutes/);
    expect(line(p, 'med:pet_labetalol_iv')).toBeDefined();
    expect(p.hardRules.join(' ')).toMatch(/calcium gluconate/);
  });

  it('PPH: oxytocin 10 IU and tranexamic acid 1 g within 3 hours of birth', () => {
    const p = plan('postpartum_bleeding', { pph_hours: 1 }, { exam: { cond_pph_exam: { pph_ex_cause: 'Tone (atony)' } } });
    expect(line(p, 'med:pph_oxytocin')?.text).toMatch(/10 IU/);
    expect(line(p, 'med:pph_txa')?.text).toMatch(/1 g/);
    expect(p.hardRules.join(' ')).toMatch(/within 3 hours of birth/);
  });

  it('suicide safety: constant observation for high risk, no risk score, and no line on the patient copy', () => {
    const p = plan('self_harm', { sr_plan: 'Specific plan (method, time or place)' }, { ctx: { ageYears: 22, sex: 'Male' } });
    expect(line(p, 'mon:ssf_obs')?.text).toMatch(/Constant observation/);
    expect(p.hardRules.join(' ')).toMatch(/Do not use a risk score/);
    for (const l of p.lines.filter(x => x.id.includes('ssf'))) if (l.patient) expect(PATIENT_COPY_EXCLUDE.test(l.patient), l.patient).toBe(false);
  });

  it('cancer care: suspected cord compression gets dexamethasone 16 mg and MRI within 24 hours; every cancer goes to the tumour board', () => {
    const p = plan('oncology_emergency', { oc_emergency: ['New back pain with leg weakness, numbness or bladder / bowel change'], oc_site: 'Prostate' }, { ctx: { ageYears: 68, sex: 'Male' } });
    expect(line(p, 'med:ocr_dex')?.text).toMatch(/16 mg/);
    expect(p.hardRules.join(' ')).toMatch(/MRI whole spine within 24 hours/);
    expect(line(p, 'ref:ocr_board')).toBeDefined();
  });

  it('chemical eye injury: irrigation is the first hard rule', () => {
    const p = plan('eye_injury', { cei_agent: 'Alkali (cement, lime, relaxer, drain cleaner)' }, { ctx: { ageYears: 35, sex: 'Male' } });
    expect(p.hardRules[0]).toMatch(/^IRRIGATE FIRST/);
    expect(line(p, 'proc:cei_irrigate')?.urgency).toBe('urgent');
  });
});
