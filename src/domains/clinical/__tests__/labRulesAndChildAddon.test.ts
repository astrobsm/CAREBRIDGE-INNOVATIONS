import { describe, it, expect } from 'vitest';
import type { Investigation } from '../../../types';
import {
  aiPayload, childHistoryQuestions, emptyClerking, examSectionsFor, generateNarrative, isGenericKey, labsUsedByRules, rankDifferentials, ruleSuggestions, valuesForKey, derivedFlags,
  type PatientContext,
} from '../clerking/engine';
import { DIFFERENTIALS } from '../clerking/differentials';
import { LAB_WINDOWS, labValues, labsFromInvestigations, steadyHbLower, whoAnaemiaHb, type PatientLabs } from '../clerking/labs';
import type { ClerkingData } from '../clerking/types';

// ── Fixtures ──────────────────────────────────────────────────────────────

const NOW = new Date(2026, 10, 24, 12, 0); // 24 Nov 2026, 12:00 local
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000);
const inv = (id: string, at: Date, results: Array<Record<string, unknown>>, extra: Partial<Investigation> = {}) =>
  ({ id, patientId: 'P1', hospitalId: 'H', status: 'completed', completedAt: at, requestedAt: at, createdAt: at, updatedAt: at, results, ...extra } as unknown as Investigation);
const labsOf = (invs: Investigation[], sex = 'Male') => labsFromInvestigations(invs, { at: NOW, sex });

const clerking = (complaintId: string, label: string, answers: Record<string, unknown> = {}): ClerkingData => {
  const d = emptyClerking();
  d.complaints = [{ uid: '1', complaintId, label, duration: { value: 1, unit: 'days' }, answers: answers as any }];
  return d;
};
const rank = (d: ClerkingData, ctx: PatientContext) => rankDifferentials(d, ctx);
const find = (d: ClerkingData, ctx: PatientContext, id: string) => rank(d, ctx).find(r => r.rule.id === id);

// ── Lab key resolution ────────────────────────────────────────────────────

describe('lab.<analyte> resolution from entered results', () => {
  it('converts to canonical units with the Results-tab series logic', () => {
    const labs = labsOf([inv('a', hoursAgo(5), [{ parameter: 'Creatinine', value: 1.2, unit: 'mg/dL' }, { parameter: 'Hemoglobin', value: 92, unit: 'g/L' }])]);
    expect(labs.creatinine.value).toBeCloseTo(106.08);
    expect(labs.hb.value).toBeCloseTo(9.2);
    expect(labs.hb.unit).toBe('g/dL');
  });

  it('takes the latest value inside the analyte window, never one after the clerking', () => {
    const labs = labsOf([
      inv('old', hoursAgo(30), [{ parameter: 'Potassium', value: 5.1 }]),
      inv('new', hoursAgo(2), [{ parameter: 'Potassium', value: 6.8 }]),
      inv('later', new Date(NOW.getTime() + 48 * 3600_000), [{ parameter: 'Potassium', value: 3.9 }]),
    ]);
    expect(labs.k.value).toBe(6.8);
  });

  it('applies the windows: 72 h for acute markers, 30 days for Hb, 90 days for HbA1c', () => {
    expect(LAB_WINDOWS.k.hours).toBe(72);
    expect(LAB_WINDOWS.hb.hours).toBe(30 * 24);
    expect(LAB_WINDOWS.hba1c.hours).toBe(90 * 24);
    const labs = labsOf([
      inv('k', hoursAgo(4 * 24), [{ parameter: 'Potassium', value: 6.9 }]),
      inv('hb', hoursAgo(20 * 24), [{ parameter: 'Haemoglobin', value: 8.1, unit: 'g/dL' }]),
      inv('a1c', hoursAgo(80 * 24), [{ parameter: 'HbA1c', value: 9.1, unit: '%' }]),
      inv('plt', hoursAgo(40 * 24), [{ parameter: 'Platelets', value: 40 }]),
    ]);
    expect(labs.k).toBeUndefined();
    expect(labs.hb.value).toBe(8.1);
    expect(labs.hba1c.value).toBe(9.1);
    expect(labs.plt).toBeUndefined();
  });

  it('carries flags (stored or graded) and reads critical as high / low', () => {
    const labs = labsOf([inv('a', hoursAgo(2), [{ parameter: 'Potassium', value: 6.8 }, { parameter: 'Sodium', value: 128, flag: 'L' }])]);
    expect(labs.k.flag).toBe('critical_high');
    expect(labValues('k', labs.k)).toEqual(expect.arrayContaining(['6.8', 'critical_high', 'high']));
    expect(labs.na.flag).toBe('low');
  });

  it('derives osmolality, corrected calcium, the creatinine ratio, malaria and ketones', () => {
    const labs = labsOf([
      inv('base', hoursAgo(20 * 24), [{ parameter: 'Creatinine', value: 80 }]),
      inv('a', hoursAgo(3), [
        { parameter: 'Sodium', value: 150 }, { parameter: 'Glucose', value: 40 }, { parameter: 'Urea', value: 20 }, { parameter: 'Creatinine', value: 160 },
        { parameter: 'Calcium', value: 2.5 }, { parameter: 'Albumin', value: 25 }, { parameter: 'Blood ketones', value: 4.2, unit: 'mmol/L' },
        { parameter: 'Malaria RDT', value: 'Positive (P. falciparum)' }, { parameter: 'Total bilirubin', value: 2.1, unit: 'mg/dL' },
      ]),
    ]);
    expect(labs.osmolality).toMatchObject({ value: 360, calculated: true });
    expect(labs.calcium_adj.value).toBeCloseTo(2.8);
    expect(labs.creatinine_ratio.value).toBe(2);
    expect(labs.malaria.value).toBe(1);
    expect(labs.ketones.value).toBe(4.2);
    expect(labs.bilirubin).toBeUndefined(); // mg/dL is not converted here
  });

  it('lab.* keys are specific evidence; derived helpers behave', () => {
    expect(isGenericKey('lab.crp')).toBe(false);
    expect(steadyHbLower('6–8 g/dL')).toBe(6);
    expect(steadyHbLower('Over 10 g/dL')).toBe(10);
    expect(steadyHbLower('Under 6 g/dL')).toBeNull();
    expect(whoAnaemiaHb(30, null, 'Male')).toBe(13);
    expect(whoAnaemiaHb(30, null, 'Female')).toBe(12);
    expect(whoAnaemiaHb(3, 36, 'Male')).toBe(11);
    const d = clerking('facial_injury', 'Facial injury');
    const ctx: PatientContext = { ageYears: 30, sex: 'Male', labs: { k: { value: 6.8, at: hoursAgo(2).toISOString(), flag: 'critical_high' } } };
    expect(valuesForKey('lab.k', d, derivedFlags(d, ctx), ctx)).toContain('6.8');
    expect(valuesForKey('lab.k', d, derivedFlags(d, ctx))).toEqual([]);
  });
});

// ── The rules reading entered results ─────────────────────────────────────

describe('differential rules read entered results', () => {
  const kocherLabs = () => labsOf([inv('a', hoursAgo(6), [{ parameter: 'WBC', value: 15.2 }, { parameter: 'ESR', value: 55 }, { parameter: 'CRP', value: 86 }])]);

  it('Kocher criteria from entered results alone rank septic arthritis first for a limping child', () => {
    const d = clerking('child_limp', 'Limp or refusal to walk in a child');
    const child: PatientContext = { ageYears: 5, ageMonths: 60, sex: 'Male' };
    const without = rank(d, child);
    const withLabs = rank(d, { ...child, labs: kocherLabs() });
    expect(without.find(r => r.rule.id === 'septic_arthritis')!.score).toBe(0);
    expect(withLabs[0].rule.id).toBe('septic_arthritis');
    const sa = withLabs.find(r => r.rule.id === 'septic_arthritis')!;
    expect(sa.score).toBe(3); // one Kocher group, counted once however many markers are raised
    expect(sa.reasons).toContain('CRP over 20 mg/L (Caird) — CRP 86 mg/L (24 Nov)');
    expect(sa.reasons.some(r => /WBC 15\.2/.test(r))).toBe(true);
    expect(withLabs.find(r => r.rule.id === 'transient_synovitis')!.score).toBeLessThan(0);
    // The suggestion card shows the lab-derived reason.
    const card = ruleSuggestions(d, { ...child, labs: kocherLabs() }).find(s => s.id === 'rules:dx:septic_arthritis')!;
    expect(card.reasons.join(' | ')).toMatch(/CRP 86 mg\/L \(24 Nov\)/);
  });

  it('never double-counts: a history answer and an entered result for the same CRP score once', () => {
    const child: PatientContext = { ageYears: 5, ageMonths: 60, sex: 'Male' };
    const d = clerking('child_limp', 'Limp', { cm_kocher_labs: ['CRP over 20 mg/L'] });
    const answerOnly = find(d, child, 'septic_arthritis')!;
    const both = find(d, { ...child, labs: labsOf([inv('a', hoursAgo(6), [{ parameter: 'CRP', value: 86 }])]) }, 'septic_arthritis')!;
    expect(answerOnly.score).toBe(3);
    expect(both.score).toBe(3);
    expect(both.reasons).toEqual(expect.arrayContaining(['Raised ESR / WBC / CRP (Kocher / Caird)', 'CRP over 20 mg/L (Caird) — CRP 86 mg/L (24 Nov)']));
  });

  it('hyperkalaemia from a K of 6.8 entered 2 hours ago — not from one 10 days ago', () => {
    const d = clerking('facial_injury', 'Facial injury');
    const adult = { ageYears: 55, sex: 'Female' };
    const recent = find(d, { ...adult, labs: labsOf([inv('a', hoursAgo(2), [{ parameter: 'Potassium', value: 6.8, unit: 'mmol/L' }])], 'Female') }, 'hyperkalaemia');
    expect(recent).toBeDefined();
    expect(recent!.score).toBe(8);
    expect(recent!.reasons[0]).toMatch(/K 6\.8 mmol\/L \(24 Nov\)/);
    expect(find(d, { ...adult, labs: labsOf([inv('a', hoursAgo(240), [{ parameter: 'Potassium', value: 6.8 }])], 'Female') }, 'hyperkalaemia')).toBeUndefined();
  });

  it('DKA from entered results (glucose, ketones, pH, bicarbonate)', () => {
    const d = clerking('facial_injury', 'Facial injury');
    const labs = labsOf([inv('a', hoursAgo(1), [
      { parameter: 'Glucose', value: 24, unit: 'mmol/L' }, { parameter: 'Blood ketones', value: 4.5, unit: 'mmol/L' }, { parameter: 'pH', value: 7.12 }, { parameter: 'Bicarbonate', value: 10 },
    ])]);
    const dka = find(d, { ageYears: 19, sex: 'Female', labs }, 'dka');
    expect(dka).toBeDefined();
    expect(dka!.score).toBe(11);
    expect(dka!.reasons.join(' | ')).toMatch(/Ketones 4\.5 mmol\/L/);
    // The vitals glucose and the lab glucose are one fact.
    const withVitals = clerking('facial_injury', 'Facial injury');
    withVitals.vitals = { glucose: 25 };
    expect(find(withVitals, { ageYears: 19, sex: 'Female', labs }, 'dka')!.score).toBe(11);
    // Glucose alone (a hyperglycaemic diabetic) does not bring DKA in for an unrelated complaint.
    expect(find(d, { ageYears: 19, sex: 'Female', labs: labsOf([inv('a', hoursAgo(1), [{ parameter: 'Glucose', value: 18 }])]) }, 'dka')).toBeUndefined();
  });

  it('a lab alone never pulls in a non-systemic diagnosis unrelated to the complaint', () => {
    const d = clerking('facial_injury', 'Facial injury');
    d.vitals = { temperature: 39 };
    const ids = rank(d, { ageYears: 30, sex: 'Male', labs: kocherLabs() }).map(r => r.rule.id);
    expect(ids).not.toContain('septic_arthritis');
    expect(ids).not.toContain('acute_haematogenous_osteomyelitis');
  });

  it('other rules read their analytes', () => {
    const d = clerking('facial_injury', 'Facial injury');
    const at = hoursAgo(2);
    const ids = (labs: PatientLabs, ctx: PatientContext = { ageYears: 40, sex: 'Male' }) => rank(d, { ...ctx, labs }).map(r => r.rule.id);
    expect(ids(labsOf([inv('a', at, [{ parameter: 'Sodium', value: 118 }])]))).toContain('hyponatraemia');
    expect(ids(labsOf([inv('a', at, [{ parameter: 'Sodium', value: 133 }])]))).not.toContain('hyponatraemia');
    expect(ids(labsOf([inv('a', at, [{ parameter: 'Glucose', value: 2.4 }])]))).toContain('hypoglycaemia');
    expect(ids(labsOf([inv('a', at, [{ parameter: 'Platelets', value: 30 }])]))).toContain('thrombocytopenia');
    expect(ids(labsOf([inv('a', at, [{ parameter: 'Haemoglobin', value: 7.5 }])]))).toContain('anaemia');
    expect(ids(labsOf([inv('a', at, [{ parameter: 'Glucose', value: 38 }, { parameter: 'Sodium', value: 150 }, { parameter: 'Urea', value: 25 }])]))).toContain('hhs');
    expect(ids(labsOf([inv('b', hoursAgo(10 * 24), [{ parameter: 'Creatinine', value: 80 }]), inv('a', at, [{ parameter: 'Creatinine', value: 210 }])]))).toContain('aki');
    // Hb 2 g/dL below the recorded steady state in sickle cell disease (a sickle complaint: not lab-diagnostic on its own).
    const sc = clerking('sickle_pain_crisis', 'Sickle cell painful crisis');
    sc.history.pmh = { sickle_cell: { status: 'Yes', steady_hb: '8–10 g/dL' } };
    const seq = find(sc, { ageYears: 8, sex: 'Male', labs: labsOf([inv('a', at, [{ parameter: 'Haemoglobin', value: 5.4 }])]) }, 'splenic_sequestration');
    expect(seq?.reasons).toEqual(expect.arrayContaining(['Hb 2 g/dL or more below the recorded steady state — Hb 5.4 g/dL (24 Nov)']));
  });

  it('lists the results the rules read in the note and sends them (as text) to Claude', () => {
    const d = clerking('child_limp', 'Limp');
    const ctx: PatientContext = { ageYears: 5, ageMonths: 60, sex: 'Male', labs: kocherLabs() };
    expect(labsUsedByRules(ctx)).toEqual(expect.arrayContaining(['CRP 86 mg/L (24 Nov)']));
    expect(generateNarrative({ ctx, data: d })).toMatch(/Recent results read by the rules \(Results tab\): .*CRP 86 mg\/L \(24 Nov\)/);
    expect(generateNarrative({ ctx: { ageYears: 5 }, data: d })).not.toMatch(/Recent results/);
    expect(aiPayload(d, ctx).recent_results).toMatchObject({ crp: 'CRP 86 mg/L (24 Nov)' });
  });

  it('every lab support reads a known key and every grouped support has a twin', () => {
    const known = new Set([...Object.keys(LAB_WINDOWS), 'creatinine_ratio', 'calcium_adj', 'hb_drop', 'hb_who', 'osmolality']);
    const groups = new Map<string, number>();
    for (const r of Object.values(DIFFERENTIALS)) {
      for (const s of [...r.supports, ...(r.against || [])]) {
        if (s.key.startsWith('lab.')) expect(known.has(s.key.slice(4)), `${r.id}: ${s.key}`).toBe(true);
        if (s.group) groups.set(`${r.id}/${s.group}`, (groups.get(`${r.id}/${s.group}`) ?? 0) + 1);
      }
    }
    for (const [g, n] of groups) expect(n, g).toBeGreaterThan(1);
  });
});

// ── The child add-on ──────────────────────────────────────────────────────

describe('child add-on: shown, stored, read by the rules and the note — under 16 only', () => {
  const toddler: PatientContext = { ageYears: 3, ageMonths: 38, sex: 'Female' };
  const adult: PatientContext = { ageYears: 30, ageMonths: 360, sex: 'Female' };
  const data = () => {
    const d = clerking('child_injury_concern', 'Injury in a child with a safeguarding concern');
    d.history.paediatric = {
      paed_imm_status: 'Never immunised', paed_weight: 14, paed_milestones: 'Appropriate for age',
      paed_sg_pattern: ['Bruises on the ears, neck, torso or buttocks'], paed_sg_consistent: 'No: mechanism does not explain the injury',
    };
    return d;
  };

  it('a 3-year-old gets the child history and examination sections; a 30-year-old never does', () => {
    expect(childHistoryQuestions(toddler).map(q => q.id)).toEqual(expect.arrayContaining(['paed_gestation', 'paed_imm_status', 'paed_weight', 'paed_milestones', 'paed_feeding', 'paed_sg_pattern']));
    expect(examSectionsFor(data(), toddler)).toContain('addon_paediatric_exam');
    expect(childHistoryQuestions(adult)).toEqual([]);
    expect(examSectionsFor(data(), adult)).not.toContain('addon_paediatric_exam');
  });

  it('its answers reach rankDifferentials through paed. keys and the narrative', () => {
    const nai = find(data(), toddler, 'child_maltreatment');
    expect(nai).toBeDefined();
    expect(nai!.reasons).toEqual(expect.arrayContaining(['Injury pattern of concern', 'The account does not explain the injury']));
    const note = generateNarrative({ ctx: toddler, data: data() });
    expect(note).toContain('CHILD: BIRTH, IMMUNISATION, GROWTH AND DEVELOPMENT');
    expect(note).toContain('Weight today: 14 kg');
    expect(note).toContain('Never immunised');
    const adultNote = generateNarrative({ ctx: adult, data: data() });
    expect(adultNote).not.toContain('CHILD: BIRTH');
    expect(find(data(), adult, 'child_maltreatment')).toBeUndefined();
    // Answers kept from childhood are never read for an adult, even by a rule open to adults.
    const d = data();
    expect(valuesForKey('paed.paed_imm_status', d, derivedFlags(d, adult), adult)).toEqual([]);
    expect(valuesForKey('paed.paed_imm_status', d, derivedFlags(d, toddler), toddler)).toEqual(['Never immunised']);
  });

  it('goes to Claude without the safeguarding answers, and not at all for an adult', () => {
    const child = aiPayload(data(), toddler).child as Record<string, unknown>;
    expect(child).toMatchObject({ 'Weight today': '14 kg', 'Immunisation status (Nigerian NPI)': 'Never immunised' });
    expect(JSON.stringify(child)).not.toMatch(/Bruises|mechanism does not explain/);
    expect(aiPayload(data(), adult).child).toBeUndefined();
  });
});
