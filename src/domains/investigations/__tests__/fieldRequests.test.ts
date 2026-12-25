/**
 * "Not available" / "Request" on value fields: the mapping to the catalogue,
 * the status kept in the answers, the note it writes, and that the engines
 * read a value marked "not available" as missing, never as zero.
 * Fictional data only.
 */
import { describe, it, expect } from 'vitest';
import { ALL_RULE_CODES, catalogEntry, isValueField, requestTestsFor } from '../fieldRequests';
import {
  collectRequested, encodeStatus, parseStatus, readStatus, statusKey, withStatus, withValue, type FieldStatus,
} from '../fieldStatus';
import { PROCEDURE_MODULES } from '../../clinical/procedureReview/registry';
import { composeTemplate } from '../../clinical/procedureReview/engine';
import { CONDITIONS } from '../../clinical/clerkingPlan/conditions';
import { completeness, renderFieldValue } from '../../clinical/services/templateEngine';
import { scuInputFrom } from '../../clinical/procedureReview/procedures/wound/sickleCellUlcerReview';
import { adult } from '../../clinical/procedureReview/__tests__/fixtures';
import type { EncounterField } from '../../clinical/data/encounterModel';
import { completeness as clerkingCompleteness, emptyClerking, generateNarrative, isVisible, questionsForComplaint, sharedSections } from '../../clinical/clerking/engine';
import { setSharedAnswer } from '../../clinical/clerking/smart';

const codesOf = (f: { id: string; label: string; kind: string; options?: string[] }) => requestTestsFor(f)?.map(t => t.code) ?? null;

/** Every review field and clerking condition question, as the chips see them. */
function allFields() {
  const out = new Map<string, { id: string; label: string; kind: string; options?: string[] }>();
  for (const m of PROCEDURE_MODULES) for (const ph of m.phases) for (const ageYears of [40, 5]) {
    let t; try { t = composeTemplate(m, ph, { ageYears }); } catch { continue; }
    for (const s of t.sections) for (const f of s.fields) out.set(f.id, { id: f.id, label: f.label, kind: f.kind, options: (f.options ?? []).map(o => o.label) });
  }
  for (const c of CONDITIONS) for (const q of [...c.history.questions, ...(c.exam.questions ?? [])]) {
    out.set(q.id, { id: q.id, label: q.label, kind: q.type, options: q.options ?? [] });
  }
  return [...out.values()];
}

describe('field → catalogue test', () => {
  it('every code a rule can produce is a real catalogue item', () => {
    const missing = ALL_RULE_CODES.filter(c => !catalogEntry(c));
    expect(missing).toEqual([]);
  });

  it('every requestable field in every template resolves to real catalogue items', () => {
    const fields = allFields();
    const requestable = fields.filter(f => requestTestsFor(f));
    expect(requestable.length).toBeGreaterThan(40);
    for (const f of requestable) for (const t of requestTestsFor(f)!) expect(catalogEntry(t.code), `${f.id} → ${t.code}`).toBeTruthy();
  });

  it('maps the lab and imaging fields of the sickle cell ulcer review', () => {
    const f = (id: string, label: string, kind = 'number', options?: string[]) => codesOf({ id: `sickle_cell_ulcer_review.${id}`, label, kind, options });
    expect(f('hb', 'Haemoglobin today')).toEqual(['hb']);
    expect(f('egfr', 'eGFR')).toEqual(['egfr']);
    expect(f('crp', 'CRP')).toEqual(['crp']);
    expect(f('duplex', 'Venous duplex', 'select', ['Reflux present', 'No reflux', 'Not done'])).toEqual(['duplex_ven']);
    expect(f('albuminuria', 'Urine albumin', 'select', ['None', 'Present', 'Marked', 'Not tested'])).toEqual(['acr']);
    expect(codesOf({ id: 'core.albumin', label: 'Serum albumin', kind: 'number' })).toEqual(['albumin']);
  });

  it('the five tests added to the catalogue (owner, 25 Dec) can be requested', () => {
    const f = (id: string, label: string) => codesOf({ id: `sickle_cell_ulcer_review.${id}`, label, kind: 'number' });
    expect(f('retics', 'Reticulocytes')).toEqual(['reticulocytes']);
    expect(f('ldh', 'LDH')).toEqual(['ldh']);
    expect(f('zinc', 'Zinc')).toEqual(['zinc']);
    expect(codesOf({ id: 'core.prealbumin', label: 'Prealbumin (if available)', kind: 'number' })).toEqual(['prealbumin']);
    expect(codesOf({ id: 'x.cohb', label: 'Carboxyhaemoglobin (COHb)', kind: 'number' })).toEqual(['cohb']);
    expect(catalogEntry('reticulocytes')?.category).toBe('hematology');
    for (const c of ['ldh', 'zinc', 'prealbumin', 'cohb']) expect(catalogEntry(c)?.category).toBe('biochemistry');
    // Not a lactate request, and not the reticulocyte index or a zinc dose.
    expect(codesOf({ id: 'x.l', label: 'Lactate dehydrogenase', kind: 'number' })).toEqual(['ldh']);
    expect(codesOf({ id: 'x.r', label: 'Reticulocyte production index', kind: 'number' })).toBeNull();
    expect(codesOf({ id: 'x.z', label: 'Zinc dose', kind: 'number' })).toBeNull();
  });

  it('offers no Request for bedside measures, history values or things that are not tests', () => {
    const none = [
      { id: 'sickle_cell_ulcer_review.abpi_left', label: 'ABPI left (if measured elsewhere)', kind: 'number' },
      { id: 'wound_care_review.abpi', label: 'ABPI (ankle-brachial pressure index)', kind: 'number' },
      { id: 'sickle_cell_ulcer_review.usual_hb', label: 'Usual (steady-state) haemoglobin', kind: 'number' },
      { id: 'akm_baseline_creat', label: 'Baseline creatinine (last 3 months)', kind: 'number' },
      { id: 'core.weight_kg', label: 'Weight', kind: 'number' },
      { id: 'core.obs_sbp', label: 'Systolic BP', kind: 'number' },
      { id: 'core.obs_temp', label: 'Temperature', kind: 'number' },
      { id: 'diabetic_foot_debridement.ankle_pressure', label: 'Ankle systolic pressure (highest pedal artery), affected side', kind: 'number' },
      { id: 'scalp_reconstruction.expander_state', label: 'Tissue expander', kind: 'select', options: ['Insertion wound healing', 'Inflating as planned'] },
      { id: 'mlr_ex_glucose', label: 'Capillary glucose', kind: 'number' },
      // A choice that is not a test result (no "not done" among its options).
      { id: 'x.biopsy_site', label: 'CRP trend', kind: 'select', options: ['Rising', 'Falling'] },
    ];
    for (const f of none) expect(codesOf(f), f.id).toBeNull();
  });

  it('a number field is a value field ("Not available" only); a text field is not', () => {
    expect(isValueField({ id: 'core.weight_kg', label: 'Weight', kind: 'number' })).toBe(true);
    expect(isValueField({ id: 'x.note', label: 'Current dressing', kind: 'text' })).toBe(false);
    expect(isValueField({ id: 'x.sel', label: 'Exudate', kind: 'select', options: ['None', 'Light'] })).toBe(false);
  });

  it('a scan asked for by field id carries its site', () => {
    expect(requestTestsFor({ id: 'scalp_tumour_excision.ct', label: 'CT head (bone windows)', kind: 'select', options: ['Not done'] }))
      .toEqual([{ code: 'ct_no_contrast', modifiers: { site: 'Head (bone windows)' } }]);
  });
});

describe('status kept in the answers', () => {
  it('encodes and parses', () => {
    expect(parseStatus(encodeStatus({ kind: 'na' }))).toEqual({ kind: 'na' });
    expect(parseStatus(encodeStatus({ kind: 'req', codes: ['hb', 'crp'] }))).toEqual({ kind: 'req', codes: ['hb', 'crp'] });
    expect(parseStatus('req:')).toBeNull();
    expect(parseStatus(7)).toBeNull();
  });

  it('"Not available" clears the value, so nothing reads a stale number; a typed value lifts it', () => {
    const a = withStatus({ 'core.albumin': 31 }, 'core.albumin', { kind: 'na' });
    expect(a['core.albumin']).toBeUndefined();
    expect(readStatus(a, 'core.albumin')).toEqual({ kind: 'na' });
    const b = withValue(a, 'core.albumin', 33);
    expect(b['core.albumin']).toBe(33);
    expect(readStatus(b, 'core.albumin')).toBeNull();
  });

  it('a request keeps a value already there (a repeat test) and survives a typed value', () => {
    const a = withStatus({ 'core.hb': 9.1 }, 'core.hb', { kind: 'req', codes: ['hb'] });
    expect(a['core.hb']).toBe(9.1);
    expect(readStatus(withValue(a, 'core.hb', 9.4), 'core.hb')).toEqual({ kind: 'req', codes: ['hb'] });
    expect(readStatus(withStatus(a, 'core.hb', null), 'core.hb')).toBeNull();
  });

  it('survives a save and reload (plain JSON)', () => {
    const a = withStatus({}, 'core.hb', { kind: 'req', codes: ['hb'] });
    const back = JSON.parse(JSON.stringify(a));
    expect(readStatus(back, 'core.hb')).toEqual({ kind: 'req', codes: ['hb'] });
  });

  it('collects every requested test from nested answers, each code once, in order', () => {
    const clerking = {
      complaints: [
        { answers: { [statusKey('nsti_lab_crp')]: 'req:crp', [statusKey('nsti_lab_hb')]: 'na' } },
        { answers: { [statusKey('app_ex_crp')]: 'req:crp' } },
      ],
      exam: { foot: { [statusKey('df_ex_xray')]: 'req:xr_foot_ap,xr_foot_lat,xr_foot_obl' } },
    };
    expect(collectRequested(clerking)).toEqual([
      { code: 'crp', fieldIds: ['nsti_lab_crp', 'app_ex_crp'] },
      { code: 'xr_foot_ap', fieldIds: ['df_ex_xray'] },
      { code: 'xr_foot_lat', fieldIds: ['df_ex_xray'] },
      { code: 'xr_foot_obl', fieldIds: ['df_ex_xray'] },
    ]);
    expect(collectRequested({})).toEqual([]);
  });
});

describe('the note and the engines', () => {
  const albumin: EncounterField = { id: 'core.albumin', label: 'Serum albumin', kind: 'number', unit: 'g/L', important: true };

  it('the note says "not available" or "requested", never a number', () => {
    expect(renderFieldValue(albumin, withStatus({}, albumin.id, { kind: 'na' }))).toBe('Serum albumin: not available');
    expect(renderFieldValue(albumin, withStatus({}, albumin.id, { kind: 'req', codes: ['albumin'] }))).toBe('Serum albumin: requested');
    expect(renderFieldValue(albumin, {})).toBeNull();
    expect(renderFieldValue(albumin, { 'core.albumin': 30 })).toBe('Serum albumin: 30 g/L');
  });

  it('completeness counts a requested or not-available field as answered (the engines still read no value)', () => {
    const tpl = { id: 't', name: 'T', summary: '', complaints: [], sections: [{ id: 's', title: 'S', fields: [albumin] }] } as any;
    const marks: FieldStatus[] = [{ kind: 'req', codes: ['albumin'] }, { kind: 'na' }];
    for (const s of marks) {
      const c = completeness(tpl, withStatus({}, albumin.id, s));
      expect(c.answered).toBe(1);
      expect(c.missing).toEqual([]);
    }
    expect(completeness(tpl, {}).missing).toEqual(['Serum albumin']);
  });

  it('the clerking completeness counts a marked question as answered', () => {
    const d = emptyClerking();
    d.complaints = [{ uid: '1', complaintId: 'rif_pain', label: 'Right lower abdominal pain', duration: { value: 2, unit: 'days' }, answers: {} }];
    const before = clerkingCompleteness(d, {}).find(x => x.section === 'Right lower abdominal pain');
    const qs = questionsForComplaint(d.complaints[0]).flatMap(m => m.questions).filter(q => isVisible(q, d.complaints[0].answers));
    d.complaints[0].answers = Object.fromEntries(qs.map(q => [statusKey(q.id), 'na']));
    const after = clerkingCompleteness(d, {}).find(x => x.section === 'Right lower abdominal pain');
    expect(before?.missing).toMatch(/question\(s\) not answered/);
    expect(after).toBeUndefined();
  });

  it('an "About the patient" mark is kept with every complaint and shown in the shared section', () => {
    const two = [
      { uid: '1', complaintId: 'limb_injury', label: 'Limb injury', duration: { value: 1, unit: 'days' }, answers: {} },
      { uid: '2', complaintId: 'rta', label: 'Road traffic injury', duration: { value: 1, unit: 'days' }, answers: {} },
    ] as any[];
    const marked = setSharedAnswer(two, statusKey('ot_last_meal'), 'na');
    for (const c of marked) expect(readStatus(c.answers, 'ot_last_meal')).toEqual({ kind: 'na' });
    const patient = sharedSections(marked).find(s => s.id === 'patient');
    expect(patient?.questions.some(q => q.id === 'ot_last_meal')).toBe(true);
    expect(readStatus(patient!.answers, 'ot_last_meal')).toEqual({ kind: 'na' });
    // Cleared again everywhere.
    const cleared = setSharedAnswer(marked, statusKey('ot_last_meal'), undefined);
    expect(readStatus(sharedSections(cleared).find(s => s.id === 'patient')!.answers, 'ot_last_meal')).toBeNull();
  });

  it('the clerking note says it too, for a condition examination question', () => {
    const d = emptyClerking();
    d.complaints = [{ uid: '1', complaintId: 'cond_necrotising_soft_tissue_infection', label: 'Necrotising soft-tissue infection', duration: { value: 2, unit: 'days' }, answers: {} }];
    d.exam = { cond_nsti_exam: { [statusKey('nsti_lab_crp')]: 'req:crp', [statusKey('nsti_lab_wbc')]: 'na', nsti_lab_hb: 11.2 } };
    const text = generateNarrative({ ctx: {}, data: d });
    expect(text).toContain('CRP: requested');
    expect(text).toContain('White cell count: not available');
    expect(text).toContain('Haemoglobin: 11.2 g/dL');
  });

  it('the sickle cell ulcer engine reads a value marked not available as missing, not zero', () => {
    const id = 'sickle_cell_ulcer_review.hb';
    const a = withStatus({ [id]: 9 }, id, { kind: 'na' });
    const input = scuInputFrom({ answers: a, patient: adult({ ageYears: 30 }), prior: [] }, {}, '2026-12-25T09:00:00Z');
    expect(input.hb).toBeNull();
    const withValueBack = scuInputFrom({ answers: withValue(a, id, 9) as any, patient: adult({ ageYears: 30 }), prior: [] }, {}, '2026-12-25T09:00:00Z');
    expect(withValueBack.hb).toBe(9);
  });
});
