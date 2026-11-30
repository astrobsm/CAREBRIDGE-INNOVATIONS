/**
 * Specialty audit, batch 4a (adult internal medicine): consultant-level
 * clinical cases for the rule engine, the new complaints, history modules,
 * examinations, condition templates, provisional-fee procedures and the Claude
 * prompts. The integrity suites (clerkingEngine.test.ts,
 * differentialRelevance.test.ts) cover every new rule key and the
 * unrelated-diagnosis leak check across all complaints; batches 1–3 keep their
 * own case files.
 */
import { describe, it, expect } from 'vitest';
import { COMPLAINT_BY_ID, searchComplaints } from '../clerking/complaints';
import { DIFFERENTIALS } from '../clerking/differentials';
import { MEDICINE_DIFFERENTIALS } from '../clerking/differentialsMedicine';
import { MEDICINE_COMPLAINTS, MEDICINE_COMPLAINT_EXTENSIONS } from '../clerking/complaintsMedicine';
import { EXAM_SECTIONS } from '../clerking/examination';
import { MODULES } from '../clerking/modules';
import { MEDICINE_MODULES } from '../clerking/modulesMedicine';
import { MEDICINE_EXAM_SECTIONS } from '../clerking/examinationMedicine';
import { emptyClerking, isGenericKey, rankDifferentials, ruleFitsPatient, ruleSuggestions, valuesForKey, derivedFlags } from '../clerking/engine';
import { AI_SYSTEM_PROMPT } from '../clerking/aiSuggestions';
import { CLERKING_PLAN_SYSTEM_PROMPT } from '../clerkingPlan/aiPlan';
import type { ClerkingData } from '../clerking/types';
import { CONDITIONS, CONDITION_BY_ID, conditionsIn, suggestedConditions } from '../clerkingPlan/conditions';
import { buildRulesPlan } from '../clerkingPlan/rulesPlan';
import { procedureCategories } from '../clerkingPlan/manualPlan';
import { clerking, complaint } from '../clerkingPlan/__tests__/fixtures';
import { surgicalProcedures, procedureMatches } from '../../../data/surgicalFees';

type Ctx = { ageYears?: number; sex?: string };
const ranked = (d: ClerkingData, ctx: Ctx) => rankDifferentials(d, ctx);
const ids = (d: ClerkingData, ctx: Ctx) => ranked(d, ctx).map(r => r.rule.id);
function one(complaintId: string, answers: Record<string, string | string[]>, exam: ClerkingData['exam'] = {}, vitals: ClerkingData['vitals'] = {}, pmh: Record<string, Record<string, string>> = {}): ClerkingData {
  const d = emptyClerking();
  d.complaints = [{ uid: '1', complaintId, label: COMPLAINT_BY_ID[complaintId].label, duration: { value: 1, unit: 'days' }, answers }];
  d.exam = exam;
  d.vitals = vitals;
  d.history.pmh = pmh;
  return d;
}
const MEDICINE_IDS = new Set(MEDICINE_DIFFERENTIALS.map(r => r.id));

describe('consultant clinical cases (rules)', () => {
  it('crushing central chest pain radiating to the arm with sweating ranks ACS first (dangerous)', () => {
    const d = one('chest_pain', { pain_character: 'Tight / pressing / crushing', pain_radiation: 'To the arm', cvs_sweating: 'Yes', hrt_chest_site: 'Central / retrosternal' });
    const r = ranked(d, { ageYears: 56, sex: 'Male' });
    expect(r[0].rule.id).toBe('acs');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.investigations.join(' ')).toMatch(/ECG within 10 minutes/);
    expect(r[0].rule.management.join(' ')).toMatch(/exclude it before any antiplatelet/);
  });

  it('tearing pain through to the back with a BP difference between the arms flags aortic dissection first', () => {
    const d = one('chest_pain', { pain_character: 'Tearing', pain_radiation: 'To the back', hrt_dissection: 'Yes' }, { cvs_med: { cvx_arm_bp: 'Over 20 mmHg difference' } });
    const r = ranked(d, { ageYears: 48, sex: 'Male' });
    expect(r[0].rule.id).toBe('aortic_dissection');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].reasons).toContain('BP difference or pulse deficit between the arms');
    expect(r[0].rule.management[0]).toMatch(/Do NOT give antiplatelets, anticoagulants or thrombolysis/);
    expect(ruleSuggestions(d, { ageYears: 48, sex: 'Male' }).find(s => s.id === 'rules:dx:aortic_dissection')?.priority).toBe('urgent');
  });

  it('fever with rigors and altered consciousness in Enugu ranks severe malaria first (IV artesunate) and considers meningitis', () => {
    const d = one('fever', { fever_pattern: 'With chills / rigors' }, {}, { temperature: 39.6, pulse: 112, consciousness: 'New confusion' });
    const r = ranked(d, { ageYears: 27, sex: 'Male' });
    expect(r[0].rule.id).toBe('severe_malaria');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management.join(' ')).toMatch(/IV artesunate 2\.4 mg\/kg/);
    const top = r.slice(0, 4).map(x => x.rule.id);
    expect(top).toContain('meningitis');
    expect(DIFFERENTIALS.meningitis.management.join(' ')).toMatch(/do not wait for the LP/);
    // Uncomplicated malaria is never treated without a test.
    expect(DIFFERENTIALS.malaria.investigations.join(' ')).toMatch(/BEFORE treatment/);
  });

  it('fever with bleeding and rodents at home flags Lassa fever first, with isolation and notification', () => {
    const d = one('fever_bleeding', { fv_bleeding: 'Yes', fv_lassa_exposure: ['Rats / rodents in the home or food store'] }, {}, { temperature: 39.1 });
    const r = ranked(d, { ageYears: 34, sex: 'Female' });
    expect(r[0].rule.id).toBe('lassa_fever');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].rule.management[0]).toMatch(/^ISOLATE NOW/);
    expect(r[0].rule.management.join(' ')).toMatch(/NCDC/);
    expect(r[0].rule.management.join(' ')).toMatch(/ribavirin/);
  });

  it('HbSS with chest pain, fever, hypoxia and a new infiltrate flags acute chest syndrome first', () => {
    const d = one('chest_pain', {}, { resp_med: { rsx_cxr: 'New infiltrate in sickle cell disease' } }, { temperature: 38.6, spo2: 89 }, { sickle_cell: { status: 'Yes', genotype: 'SS' } });
    const r = ranked(d, { ageYears: 19, sex: 'Female' });
    expect(r[0].rule.id).toBe('acute_chest_syndrome');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r[0].reasons).toEqual(expect.arrayContaining(['New infiltrate on chest X-ray', 'Hypoxia', 'Sickle genotype recorded']));
    expect(r[0].rule.management.join(' ')).toMatch(/exchange transfusion/);
  });

  it('polyuria, vomiting, Kussmaul breathing and glucose over 14 ranks DKA first (HHS argued against)', () => {
    const d = one('high_sugar', { en_osmotic: 'Days', en_dka_features: ['Vomiting', 'Deep, sighing breathing'] },
      { acute_med: { cc_kussmaul: 'Deep, sighing (Kussmaul — acidosis)' } }, { glucose: 27, respiratory_rate: 30, pulse: 118 });
    d.history.ros = { 'Passing a lot of urine': 'present' };
    const r = ranked(d, { ageYears: 23, sex: 'Male' });
    expect(r[0].rule.id).toBe('dka');
    expect(r[0].rule.management.join(' ')).toMatch(/fixed-rate IV insulin 0\.1 unit\/kg\/h/);
    const hhs = r.find(x => x.rule.id === 'hhs');
    expect(hhs?.against).toContain('Kussmaul breathing — DKA');
    expect(hhs!.score).toBeLessThan(r[0].score);
  });

  it('a sudden, worst-ever headache ranks subarachnoid haemorrhage first; migraine is argued against', () => {
    const d = one('headache', { onset: 'Sudden (seconds–minutes)', neuro_headache_red: 'Yes', nm_headache_onset: 'Thunderclap — worst ever, maximal within a minute' });
    const r = ranked(d, { ageYears: 41, sex: 'Female' });
    expect(r[0].rule.id).toBe('sah');
    expect(r[0].rule.dangerous).toBe(true);
    expect(r.find(x => x.rule.id === 'migraine')?.against).toContain('Thunderclap onset — exclude SAH');
  });

  it('a 30-year-old man with a facial laceration never gets testicular torsion or any medical diagnosis', () => {
    const d = one('facial_injury', { onset: 'Sudden (seconds–minutes)', precipitant: 'Trauma / injury', severity: 'Severe — limits most activities' });
    const r = ranked(d, { ageYears: 30, sex: 'Male' });
    expect(r.map(x => x.rule.id)).not.toContain('testicular_torsion');
    expect(r.filter(x => !x.forComplaints.length)).toEqual([]);
    expect(r.filter(x => MEDICINE_IDS.has(x.rule.id))).toEqual([]);
    expect(ruleSuggestions(d, { ageYears: 30, sex: 'Male' }).map(s => s.text).join(' | ')).not.toMatch(/torsion|malaria|Lassa|sickle/i);
  });

  it('a potassium of 6.8 with little urine ranks hyperkalaemia first with calcium gluconate', () => {
    const d = one('reduced_urine', { rn_output: 'Very little (under 400 mL)' }, { acute_med: { cc_potassium: 6.8 } });
    const r = ranked(d, { ageYears: 62, sex: 'Male' });
    expect(r[0].rule.id).toBe('hyperkalaemia');
    expect(r[0].rule.management[0]).toMatch(/calcium gluconate 10% 30 mL/);
    expect(ids(d, { ageYears: 62, sex: 'Male' })).toContain('aki');
  });

  it('insecticide ingestion with a cholinergic picture ranks organophosphate poisoning first (atropine)', () => {
    const d = one('poisoning', { tox_agent: ['Organophosphate / carbamate insecticide ("Sniper", DDVP, Otapiapia)'], tox_features: ['Salivation, sweating, vomiting, diarrhoea, small pupils (cholinergic)'], tox_intent: 'Deliberate self-harm' });
    const r = ranked(d, { ageYears: 22, sex: 'Female' });
    expect(r[0].rule.id).toBe('organophosphate_poisoning');
    expect(r[0].rule.management.join(' ')).toMatch(/Atropine 1–3 mg IV, doubling every 5 minutes/);
    expect(r[0].rule.management.join(' ')).toMatch(/mental-health assessment/i);
  });

  it('a category III bite from a stray dog needs rabies vaccine and immunoglobulin; category I needs neither', () => {
    const d = one('rabies_exposure', { rb_animal: 'Dog', rb_category: 'III — bite or scratch through skin, lick on broken skin or mucosa, any bat contact', rb_animal_status: 'Unvaccinated / stray / unknown' });
    const r = ranked(d, { ageYears: 12, sex: 'Male' });
    expect(r[0].rule.id).toBe('rabies_exposure');
    expect(r[0].rule.management.join(' ')).toMatch(/vaccine AND rabies immunoglobulin/);
    const cat1 = ranked(one('rabies_exposure', { rb_animal: 'Dog', rb_category: 'I — touched / fed, intact skin' }), { ageYears: 12, sex: 'Male' }).find(x => x.rule.id === 'rabies_exposure');
    expect(cat1?.against).toContain('Category I — no prophylaxis needed');
  });

  it('lip swelling and wheeze with hypotension after an antibiotic ranks anaphylaxis first (IM adrenaline 0.5 mg)', () => {
    const d = one('anaphylaxis', { an_trigger: 'Antibiotic (penicillin, ceftriaxone)', an_features: ['Lip / tongue / throat swelling', 'Wheeze / breathless'], an_onset: 'Under 5' }, {}, { bp_systolic: 78, pulse: 128 });
    const r = ranked(d, { ageYears: 40, sex: 'Female' });
    expect(r[0].rule.id).toBe('anaphylaxis');
    expect(r[0].rule.management[0]).toMatch(/IM adrenaline 0\.5 mg/);
  });

  it('a fit lasting over 5 minutes ranks status epilepticus first', () => {
    const d = one('seizure', { nm_seizure_duration: 'Over 5 minutes', nm_seizure_type: 'Generalised shaking with loss of consciousness' });
    const r = ranked(d, { ageYears: 33, sex: 'Male' });
    expect(r[0].rule.id).toBe('status_epilepticus');
    expect(r[0].rule.management.join(' ')).toMatch(/levetiracetam 60 mg\/kg/);
  });

  it('a carpet-viper bite with unclotted blood ranks haemotoxic envenoming first; ptosis after a cobra bite ranks neurotoxic envenoming', () => {
    const haem = one('snake_bite', { sb_snake: 'Carpet / saw-scaled viper (Echis)', sb_bleeding: 'Yes', sb_20wbct: 'Not clotted (coagulopathy)' });
    const r = ranked(haem, { ageYears: 38, sex: 'Male' });
    expect(r[0].rule.id).toBe('envenomation');
    expect(r[0].rule.management.join(' ')).toMatch(/EchiTAb/);
    const neuro = one('snakebite_systemic', { sb_snake: 'Cobra / spitting cobra', sb_neuro: ['Drooping eyelids', 'Difficulty swallowing / speaking'] });
    expect(ids(neuro, { ageYears: 38, sex: 'Male' })[0]).toBe('snakebite_neurotoxic');
  });

  it('sudden breathlessness with tension signs and hypotension ranks tension pneumothorax first (decompress, no X-ray)', () => {
    const d = one('sudden_breathlessness', { rs_onset: 'Suddenly (minutes)' }, { resp_med: { rsx_tension: 'Yes' } }, { bp_systolic: 76, spo2: 84, pulse: 135 });
    const r = ranked(d, { ageYears: 24, sex: 'Male' });
    expect(r[0].rule.id).toBe('tension_pneumothorax');
    expect(r[0].rule.investigations[0]).toMatch(/do not wait for an X-ray/);
  });

  it('a step-ladder fever over 1–2 weeks with abdominal pain ranks enteric fever, diagnosed by culture not Widal', () => {
    const d = one('fever_prolonged', { fv_duration: '1–2 weeks', fv_enteric: ['Step-ladder fever over days', 'Abdominal pain', 'Relative bradycardia'] }, {}, { temperature: 39 });
    const r = ranked(d, { ageYears: 29, sex: 'Female' });
    expect(r[0].rule.id).toBe('typhoid_fever');
    expect(r[0].rule.investigations.join(' ')).toMatch(/Widal test is not diagnostic/);
  });

  it('age gate: giant cell arteritis only from 50, even when the headache complaint links it', () => {
    expect(ruleFitsPatient(DIFFERENTIALS.giant_cell_arteritis, { ageYears: 40, sex: 'Female' }, true)).toBe(false);
    expect(ruleFitsPatient(DIFFERENTIALS.giant_cell_arteritis, { ageYears: 68, sex: 'Female' }, true)).toBe(true);
    const d = one('headache', { nm_headache_red: ['New headache over 50 with scalp tenderness or jaw pain on chewing'] });
    expect(ids(d, { ageYears: 35, sex: 'Female' })).not.toContain('giant_cell_arteritis');
  });
});

describe('history, examination and complaints', () => {
  it('comorbidity details are read only when the comorbidity is present, and count as background', () => {
    const d = emptyClerking();
    d.history.pmh = { hiv: { status: 'Yes', cd4_count: 'Under 100' }, sickle_cell: { status: 'No', genotype: 'SS' } };
    const flags = derivedFlags(d, {});
    expect(valuesForKey('pmhx.hiv.cd4_count', d, flags)).toEqual(['Under 100']);
    expect(valuesForKey('pmhx.sickle_cell.genotype', d, flags)).toEqual([]);
    expect(isGenericKey('pmhx.hiv.cd4_count')).toBe(true);
  });

  it('no batch 4a question id is shared with another module or examination (answers are keyed by id)', () => {
    const medModules = new Set([...Object.keys(MEDICINE_MODULES), ...CONDITIONS.filter(t => t.group === 'Internal medicine').map(t => t.history.id)]);
    const medExams = new Set([...Object.keys(MEDICINE_EXAM_SECTIONS), ...CONDITIONS.filter(t => t.group === 'Internal medicine').map(t => t.exam.id)]);
    const owners = new Map<string, string[]>();
    for (const m of Object.values(MODULES)) for (const q of m.questions) owners.set(`c.${q.id}`, [...(owners.get(`c.${q.id}`) ?? []), m.id]);
    for (const e of Object.values(EXAM_SECTIONS)) for (const q of e.questions) owners.set(`e.${q.id}`, [...(owners.get(`e.${q.id}`) ?? []), e.id]);
    const clashes = [...owners.entries()].filter(([, o]) => o.length > 1 && o.some(x => medModules.has(x) || medExams.has(x)));
    expect(clashes).toEqual([]);
    // Every medicine complaint shows each question once.
    for (const c of MEDICINE_COMPLAINTS) {
      const qids = COMPLAINT_BY_ID[c.id].modules.flatMap(m => MODULES[m].questions.map(q => q.id));
      expect(new Set(qids).size, c.id).toBe(qids.length);
    }
  });

  it('the medicine history modules and examinations exist with their scores and red flags', () => {
    for (const m of ['cardio_hx', 'resp_med_hx', 'fever_med_hx', 'neuro_med_hx', 'liver_gi_hx', 'diarrhoea_hx', 'renal_hx', 'diabetes_hx', 'thyroid_fn_hx', 'haem_hx', 'sickle_hx', 'hiv_tb_hx', 'rheum_hx', 'tox_hx', 'rabies_hx', 'snake_systemic_hx', 'tetanus_hx', 'anaphylaxis_hx', 'periop_med_hx']) expect(MODULES[m], m).toBeDefined();
    for (const e of ['cvs_med', 'resp_med', 'abdo_med', 'neuro_med', 'haem_exam', 'rheum_exam', 'infect_exam', 'acute_med', 'endo_exam', 'periop_med']) expect(EXAM_SECTIONS[e], e).toBeDefined();
    const q = (sec: string, id: string) => EXAM_SECTIONS[sec].questions.find(x => x.id === id)!;
    for (const [sec, id] of [['cvs_med', 'cvx_heart_score'], ['cvs_med', 'cvx_cha2ds2vasc'], ['cvs_med', 'cvx_wells_pe'], ['resp_med', 'rsx_curb65'], ['acute_med', 'cc_news2'], ['acute_med', 'cc_qsofa'], ['neuro_med', 'nmx_rosier'], ['neuro_med', 'nmx_nihss'], ['abdo_med', 'abm_meld'], ['rheum_exam', 'rhx_schober']]) expect(q(sec, id), id).toBeDefined();
    expect(MODULES.fever_med_hx.questions.find(x => x.id === 'fv_lassa_exposure')?.redFlags).toContain('Contact with a suspected or confirmed Lassa case');
    expect(MODULES.sickle_hx.questions.find(x => x.id === 'sk_genotype')?.options).toEqual(expect.arrayContaining(['HbSS', 'HbSC', 'HbAS (trait — not disease)']));
  });

  it('new complaints are found by what clinicians type', () => {
    const first = (q: string) => searchComplaints(q, 20).map(x => x.complaint.id);
    expect(first('Lassa')).toContain('fever_bleeding');
    expect(first('Sniper')).toContain('poisoning');
    expect(first('DKA')).toContain('diabetic_emergency');
    expect(first('SS crisis')).toContain('sickle_pain_crisis');
    expect(first('hypertension')).toContain('raised_bp');
    expect(first('dog bite')).toContain('rabies_exposure');
    expect(first('pre-op assessment')).toContain('preop_medical');
    expect(MEDICINE_COMPLAINTS.length).toBeGreaterThanOrEqual(30);
  });

  it('existing complaints keep what they had and gain the medicine fields', () => {
    expect(COMPLAINT_BY_ID.fever.modules).toEqual(expect.arrayContaining(['fever', 'fever_med_hx']));
    expect(COMPLAINT_BY_ID.fever.differentials).toEqual(expect.arrayContaining(['malaria', 'sepsis', 'surgical_site_infection', 'severe_malaria', 'lassa_fever']));
    expect(COMPLAINT_BY_ID.chest_pain.differentials).toEqual(expect.arrayContaining(['acs', 'pe', 'pneumonia', 'musculoskeletal_chest', 'aortic_dissection', 'pericarditis']));
    expect(COMPLAINT_BY_ID.jaundice.differentials).toEqual(expect.arrayContaining(['malignant_biliary_obstruction', 'cholangitis', 'viral_hepatitis']));
    for (const id of Object.keys(MEDICINE_COMPLAINT_EXTENSIONS)) expect(COMPLAINT_BY_ID[id], id).toBeDefined();
  });
});

describe('internal medicine condition templates', () => {
  const plan = (cid: string, answers: Record<string, string | string[] | number>, o: { exam?: ClerkingData['exam']; vitals?: Record<string, number | string>; pmh?: Record<string, string>; ctx?: Ctx } = {}) =>
    buildRulesPlan({ data: clerking({ complaints: [complaint(cid, COMPLAINT_BY_ID[cid].label, answers)], vitals: { weight: 70, ...(o.vitals ?? {}) }, exam: o.exam ?? {}, pmh: o.pmh ?? {} }), ctx: o.ctx ?? { ageYears: 35, sex: 'Male' } });
  const lineIds = (p: ReturnType<typeof buildRulesPlan>) => p.lines.map(l => l.id);

  it('cover the perioperative and acute conditions, each with complications and follow-up items', () => {
    const med = CONDITIONS.filter(t => t.group === 'Internal medicine');
    expect(med.map(t => t.id)).toEqual(expect.arrayContaining(['hypertension', 'diabetes', 'ckd', 'heart_failure', 'asthma_copd', 'sickle_cell_periop', 'hiv_care', 'anticoagulation_bridging', 'thyroid_medical', 'epilepsy', 'liver_disease',
      'sickle_crisis_acute', 'sepsis_medical', 'malaria', 'typhoid_fever', 'tuberculosis', 'stroke', 'dka_hhs', 'aki', 'acs_chest_pain', 'pneumonia_cap', 'lassa_fever', 'poisoning', 'anaphylaxis']));
    for (const t of med) {
      expect(t.anticipatedComplications?.length, t.id).toBeGreaterThan(0);
      expect(t.followUp?.items.length, t.id).toBeGreaterThan(0);
      expect(t.sources.length, t.id).toBeGreaterThan(0);
    }
  });

  it('are offered before surgery and join their complaints', () => {
    const d = emptyClerking();
    d.complaints = [{ uid: '1', complaintId: 'preop_medical', label: 'Medical review before surgery', answers: {} }];
    const offered = suggestedConditions(d).map(t => t.id);
    expect(offered).toEqual(expect.arrayContaining(['hypertension', 'diabetes', 'sickle_cell_periop', 'anticoagulation_bridging']));
    d.complaints = [{ uid: '1', complaintId: 'fever_bleeding', label: 'Fever with bleeding', answers: {} }];
    expect(conditionsIn(d).map(t => t.id)).toContain('lassa_fever');
  });

  it('malaria: a danger sign gives IV artesunate by weight; uncomplicated malaria an ACT', () => {
    const severe = plan('fever_malaria', { fv_malaria_test: 'Positive', fv_severe: ['Confusion / drowsiness'] }, { vitals: { weight: 60 } });
    expect(lineIds(severe)).toContain('med:mlr_artesunate');
    expect(severe.lines.find(l => l.id === 'med:mlr_artesunate')?.text).toMatch(/144 mg/);
    const simple = plan('fever_malaria', { fv_malaria_test: 'Positive', fv_severe: ['None'] });
    expect(lineIds(simple)).toContain('med:mlr_al');
    expect(lineIds(simple)).not.toContain('med:mlr_artesunate');
  });

  it('sickle cell disease before medium-risk surgery: HbSS gets a top-up transfusion to Hb 10 g/dL', () => {
    const p = buildRulesPlan({ data: clerking({ complaints: [complaint('cond_sickle_cell_periop', CONDITION_BY_ID.sickle_cell_periop.label, { scp_genotype: 'HbSS', scp_risk: 'Medium (most limb, abdominal, reconstructive)' })] }), ctx: { ageYears: 24, sex: 'Female' } });
    expect(lineIds(p)).toContain('proc:scp_topup');
    expect(p.lines.find(l => l.id === 'proc:scp_topup')?.text).toMatch(/Hb 10 g\/dL/);
  });

  it('diabetes before surgery: HbA1c over 69 is optimised first and more than one missed meal needs a VRIII', () => {
    const p = plan('diabetes_review', { dmp_type: 'Type 2', dmp_starve: 'More than one missed meal' }, { exam: { cond_diabetes_exam: { dmp_ex_hba1c: 82 } } });
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:dm_intensify', 'med:dm_vriii', 'proc:dm_periop_drugs']));
    expect(p.hardRules.join(' ')).toMatch(/Stop SGLT2 inhibitors 3 days before surgery/);
  });

  it('DKA: fixed-rate insulin by weight, never before the potassium is known', () => {
    const p = plan('diabetic_emergency', { en_dka_features: ['Vomiting', 'Deep, sighing breathing'] }, { vitals: { weight: 60, glucose: 28 } });
    expect(lineIds(p)).toContain('med:dkh_insulin');
    expect(p.lines.find(l => l.id === 'med:dkh_insulin')?.text).toMatch(/6\.0 units\/h/);
    expect(p.hardRules.join(' ')).toMatch(/Do not start insulin until potassium is known/);
  });

  it('suspected Lassa fever: isolation and notification are hard rules', () => {
    const p = plan('fever_bleeding', { fv_bleeding: 'Yes' }, { vitals: { temperature: 39 } });
    expect(p.hardRules.join(' ')).toMatch(/Isolate at once/);
    expect(p.hardRules.join(' ')).toMatch(/NCDC/);
    expect(lineIds(p)).toEqual(expect.arrayContaining(['proc:lsf_isolate', 'ref:lsf_notify']));
  });
});

describe('internal medicine procedures (provisional fees)', () => {
  it('join the catalogue under their own category, mirror an existing fee and are found by what clinicians type', () => {
    const im = surgicalProcedures.filter(p => p.category === 'internal_medicine');
    expect(im.length).toBeGreaterThanOrEqual(15);
    for (const p of im) {
      expect(p.feeToConfirm, p.id).toBe(true);
      const mirror = surgicalProcedures.find(x => x.id === p.feeMirrors);
      expect(mirror, p.id).toBeDefined();
      expect([p.minFee, p.maxFee, p.defaultFee]).toEqual([mirror!.minFee, mirror!.maxFee, mirror!.defaultFee]);
    }
    const find = (q: string) => surgicalProcedures.filter(p => procedureMatches(p, q)).map(p => p.category);
    for (const q of ['thoracentesis', 'ascitic tap', 'lumbar puncture', 'chest drain', 'ECG', 'nebulisation']) expect(find(q), q).toContain('internal_medicine');
    const cats = procedureCategories().map(c => c.label);
    expect(cats.some(l => l.startsWith('Internal medicine procedures — '))).toBe(true);
  });
});

describe('Claude prompts', () => {
  it('direct consultant physician reasoning without inventing findings, and keep batches 1–3', () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant physician in general internal medicine/);
    expect(AI_SYSTEM_PROMPT).toMatch(/every febrile patient needs a malaria test/);
    expect(AI_SYSTEM_PROMPT).toMatch(/Lassa fever/);
    expect(AI_SYSTEM_PROMPT).toMatch(/IV artesunate for severe malaria/);
    expect(AI_SYSTEM_PROMPT).toMatch(/antiplatelets, anticoagulants or thrombolysis before aortic dissection is excluded/);
    expect(AI_SYSTEM_PROMPT).toMatch(/do not invent findings/);
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant plastic, reconstructive and hand surgeon/);
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant orthopaedic and trauma surgeon/);
    expect(AI_SYSTEM_PROMPT).toMatch(/consultant general surgeon with burns and wound-care expertise/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/plan as a consultant physician/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/isolate, full PPE, notify/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/consultant general surgeon with burns and wound-care expertise/);
    expect(CLERKING_PLAN_SYSTEM_PROMPT).toMatch(/NEVER invent/);
  });
});
