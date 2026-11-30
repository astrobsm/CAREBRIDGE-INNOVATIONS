import { describe, it, expect } from 'vitest';
import { COMPLAINTS, COMPLAINT_BY_ID } from '../clerking/complaints';
import { MODULES } from '../clerking/modules';
import { DIFFERENTIALS } from '../clerking/differentials';
import { emptyClerking, isGenericKey, rankDifferentials, ruleFitsPatient, ruleSuggestions } from '../clerking/engine';
import { AI_SYSTEM_PROMPT } from '../clerking/aiSuggestions';
import type { ClerkingData } from '../clerking/types';
import { labsFromInvestigations } from '../clerking/labs';
import type { Investigation } from '../../../types';

// Owner report (30 Nov 2026): a child clerked for a facial laceration was offered
// testicular torsion — "sudden onset" (3) + "age under 40" (1) reached the
// unlinked threshold of 4 with nothing about the scrotum documented.

const ids = (d: ClerkingData, ctx: { ageYears?: number; sex?: string }) => rankDifferentials(d, ctx).map(r => r.rule.id);

function facialLaceration(): ClerkingData {
  const d = emptyClerking();
  d.complaints = [{ uid: '1', complaintId: 'facial_injury', label: 'Facial injury', duration: { value: 2, unit: 'hours' },
    answers: { onset: 'Sudden (seconds–minutes)', precipitant: 'Trauma / injury', severity: 'Severe — limits all activity' } }];
  return d;
}

describe('differentials stay relevant to the presenting complaint', () => {
  it('a child with a facial laceration is never offered testicular torsion (boy or girl)', () => {
    for (const sex of ['Male', 'Female', undefined]) {
      const got = ids(facialLaceration(), { ageYears: 7, sex });
      expect(got).not.toContain('testicular_torsion');
      expect(got).not.toContain('epididymo_orchitis');
      expect(got).toContain('simple_laceration');
    }
    const text = ruleSuggestions(facialLaceration(), { ageYears: 7, sex: 'Male' }).map(s => s.text).join(' | ');
    expect(text).not.toMatch(/torsion/i);
  });

  it('a fresh wound in an adult woman brings no scrotal or pregnancy diagnoses', () => {
    const d = emptyClerking();
    d.complaints = [{ uid: '1', complaintId: 'acute_wound', label: 'Fresh wound / laceration', duration: { value: 1, unit: 'hours' }, answers: { onset: 'Sudden (seconds–minutes)', precipitant: 'Trauma / injury' } }];
    const got = ids(d, { ageYears: 25, sex: 'Female' });
    for (const x of ['testicular_torsion', 'hydrocele', 'epididymo_orchitis', 'miscarriage', 'pregnancy', 'ectopic_pregnancy']) expect(got).not.toContain(x);
  });

  it('with only general answers, age and sex documented, no complaint pulls in an unrelated diagnosis', () => {
    // Every option of every general symptom-analysis question at once is impossible; use each question's
    // first option (the most acute: sudden, progressively worsening…) as the worst case.
    const general = Object.fromEntries((MODULES.general?.questions ?? []).map(q => [q.id, q.type === 'multiselect' ? [q.options?.[0] ?? ''] : q.options?.[0] ?? ''])) as Record<string, string | string[]>;
    const leaks: string[] = [];
    for (const c of COMPLAINTS) {
      for (const ctx of [{ ageYears: 6, sex: 'Male' }, { ageYears: 30, sex: 'Female' }, { ageYears: 70, sex: 'Male' }]) {
        const d = emptyClerking();
        d.complaints = [{ uid: '1', complaintId: c.id, label: c.label, duration: { value: 1, unit: 'days' }, answers: { ...general } }];
        for (const r of rankDifferentials(d, ctx)) if (!r.forComplaints.length) leaks.push(`${c.id} (${ctx.sex} ${ctx.ageYears}): ${r.rule.id}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('the same, with a full set of NORMAL entered results: normal labs pull in nothing', () => {
    const general = Object.fromEntries((MODULES.general?.questions ?? []).map(q => [q.id, q.type === 'multiselect' ? [q.options?.[0] ?? ''] : q.options?.[0] ?? ''])) as Record<string, string | string[]>;
    const at = new Date(2026, 10, 24, 12);
    const taken = new Date(2026, 10, 24, 8);
    const normal = [
      ['Haemoglobin', 14.2], ['WBC', 6.8], ['Neutrophils', 4.1], ['Platelets', 260], ['INR', 1.0], ['D-dimer', 0.3], ['Creatinine', 78], ['Urea', 4.5],
      ['Sodium', 139], ['Potassium', 4.2], ['Bicarbonate', 25], ['Calcium', 2.35], ['Glucose', 5.4], ['HbA1c', 5.2], ['ALT', 22], ['Albumin', 42],
      ['pH', 7.4], ['Lactate', 1.1], ['CRP', 3], ['ESR', 8], ['Troponin', 4], ['Osmolality', 290], ['Blood ketones', 0.2], ['Malaria RDT', 'Negative'],
    ].map(([parameter, value]) => ({ parameter, value }));
    const investigations = [{ id: 'n', patientId: 'P', hospitalId: 'H', status: 'completed', completedAt: taken, requestedAt: taken, createdAt: taken, updatedAt: taken, results: normal }] as unknown as Investigation[];
    const leaks: string[] = [];
    for (const c of COMPLAINTS) {
      for (const base of [{ ageYears: 6, sex: 'Male' }, { ageYears: 30, sex: 'Female' }, { ageYears: 70, sex: 'Male' }]) {
        const ctx = { ...base, labs: labsFromInvestigations(investigations, { at, sex: base.sex }) };
        expect(Object.keys(ctx.labs).length).toBeGreaterThan(20);
        const d = emptyClerking();
        d.complaints = [{ uid: '1', complaintId: c.id, label: c.label, duration: { value: 1, unit: 'days' }, answers: { ...general } }];
        for (const r of rankDifferentials(d, ctx)) if (!r.forComplaints.length) leaks.push(`${c.id} (${base.sex} ${base.ageYears}): ${r.rule.id}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('real site-specific findings still bring in an unlinked diagnosis', () => {
    const d = emptyClerking();
    d.complaints = [{ uid: '1', complaintId: 'facial_injury', label: 'Facial injury', duration: { value: 3, unit: 'hours' }, answers: { onset: 'Sudden (seconds–minutes)' } }];
    d.exam = { genital: { gen_testes: 'High-riding / horizontal lie' } };
    expect(ids(d, { ageYears: 15, sex: 'Male' })).toContain('testicular_torsion');
  });

  it('abnormal vital signs still raise sepsis whatever the complaint', () => {
    const d = facialLaceration();
    d.vitals = { temperature: 39.2, pulse: 128, bp_systolic: 82, respiratory_rate: 26 };
    expect(ids(d, { ageYears: 30, sex: 'Male' })).toContain('sepsis');
  });
});

describe('sex and age gates', () => {
  it('single-sex diagnoses are never offered to the other sex', () => {
    const scrotal = emptyClerking();
    scrotal.complaints = [{ uid: '1', complaintId: 'scrotal_swelling', label: 'Scrotal swelling', duration: { value: 3, unit: 'hours' }, answers: { onset: 'Sudden (seconds–minutes)' } }];
    expect(ids(scrotal, { ageYears: 15, sex: 'Female' })).not.toContain('testicular_torsion');
    expect(ids(scrotal, { ageYears: 15, sex: 'Male' })).toContain('testicular_torsion');
    // Sex not recorded: still listed when the chosen complaint calls for it.
    expect(ids(scrotal, { ageYears: 15 })).toContain('testicular_torsion');
  });

  it('pregnancy diagnoses need a female of reproductive age', () => {
    expect(ruleFitsPatient(DIFFERENTIALS.pregnancy, { ageYears: 30, sex: 'Male' }, true)).toBe(false);
    expect(ruleFitsPatient(DIFFERENTIALS.pregnancy, { ageYears: 6, sex: 'Female' }, true)).toBe(false);
    expect(ruleFitsPatient(DIFFERENTIALS.pregnancy, { ageYears: 28, sex: 'Female' }, false)).toBe(true);
    expect(ruleFitsPatient(DIFFERENTIALS.ectopic_pregnancy, { ageYears: 40, sex: 'male' }, true)).toBe(false);
  });

  it('the gated rules are the ones expected', () => {
    const male = Object.values(DIFFERENTIALS).filter(r => r.sex === 'male').map(r => r.id).sort();
    const female = Object.values(DIFFERENTIALS).filter(r => r.sex === 'female').map(r => r.id).sort();
    // Specialty audit batch 3 added undescended testis (male) and the gynaecological causes of lower abdominal pain (female).
    // Batch 4b added the urology / angiofibroma rules (male) and the obstetric, gynaecological and perinatal mental-health rules (female).
    expect(male).toEqual(['angiofibroma', 'balanitis', 'bph', 'circumcision_complication', 'epididymo_orchitis', 'erectile_dysfunction', 'gynaecomastia', 'hydrocele', 'hypospadias',
      'paraphimosis', 'phimosis', 'posterior_urethral_valves', 'priapism', 'prostate_cancer', 'testicular_cancer', 'testicular_torsion', 'undescended_testis', 'urethral_stricture',
      'urethrocutaneous_fistula', 'varicocele']);
    expect(female).toEqual(['abnormal_uterine_bleeding', 'cervical_cancer', 'eclampsia', 'ectopic_pregnancy', 'endometrial_cancer', 'gynaecological_pain', 'hyperemesis_gravidarum',
      'miscarriage', 'molar_pregnancy', 'ovarian_cancer', 'pcos', 'pid', 'placenta_praevia', 'placental_abruption', 'postnatal_depression', 'postpartum_psychosis', 'pph',
      'pre_eclampsia', 'pregnancy', 'preterm_labour', 'puerperal_sepsis', 'retained_products', 'septic_abortion', 'tuberous_breast', 'uterine_fibroids', 'uterine_rupture', 'vaginitis']);
  });

  it('only general symptom analysis, age/sex and background count as non-specific', () => {
    expect(isGenericKey('c.onset')).toBe(true);
    expect(isGenericKey('d.age_under_40')).toBe(true);
    expect(isGenericKey('d.male')).toBe(true);
    expect(isGenericKey('pmh.diabetes')).toBe(true);
    expect(isGenericKey('d.fever')).toBe(false);
    expect(isGenericKey('exam.genital.gen_testes')).toBe(false);
    expect(isGenericKey('c.wound_site')).toBe(false);
    expect(COMPLAINT_BY_ID.facial_injury.differentials).not.toContain('testicular_torsion');
  });

  it('the Claude prompt forbids unrelated-site and impossible-sex diagnoses', () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/Never list a diagnosis from an unrelated site or system/);
    expect(AI_SYSTEM_PROMPT).toMatch(/impossible for the patient's sex or age/);
  });
});
