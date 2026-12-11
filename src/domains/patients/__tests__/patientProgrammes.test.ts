import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { LimbSalvageAssessment } from '../../../types';
import type { LymphedemaAssessment } from '../../lymphedema/types';
import type { TumourBoardCase } from '../../tumour-board/tumourBoardTypes';
import type { ShoppingChecklistRecord } from '../../shopping-checklist/types';
import {
  belongsToPatient, normaliseHospitalNumber, patientProgrammes,
  summariseLimbSalvage, summariseLymphoedema, summariseShoppingChecklist, summariseTumourBoardCase,
} from '../patientProgrammes';

// Fictional patients and records only.
const PATIENT = { id: 'pt-ada', hospitalNumber: 'TEST 0042' };

const limb = (o: Partial<LimbSalvageAssessment>): LimbSalvageAssessment => ({
  id: 'ls-1', patientId: 'pt-ada', assessmentDate: new Date('2026-11-02T09:00:00Z'), assessedBy: 'u1',
  affectedSide: 'right', wagnerGrade: 3, recommendedManagement: 'revascularization', status: 'completed',
  limbSalvageScore: { totalScore: 42, maxScore: 100, riskCategory: 'high' },
  createdAt: new Date('2026-11-02T09:00:00Z'),
  ...o,
} as unknown as LimbSalvageAssessment);

const lymph = (o: Partial<LymphedemaAssessment>): LymphedemaAssessment => ({
  id: 'ly-1', patientId: 'pt-ada', assessmentDate: new Date('2026-10-15T10:00:00Z'), status: 'cdt_intensive',
  affectedLimb: 'left_lower', islStage: '2_late', campisiStage: 'IIIA', etiology: 'secondary_surgery',
  severityScore: { severity: 'moderate' },
  createdAt: new Date('2026-10-15T10:00:00Z'),
  ...o,
} as unknown as LymphedemaAssessment);

const tb = (o: Partial<TumourBoardCase>): TumourBoardCase => ({
  id: 'tb-1', patientId: 'pt-ada', tumorFamily: 'cutaneous_melanoma', status: 'in_treatment',
  currentStageGroup: 'IIB', primarySite: 'left_heel', histologyAvailable: true,
  createdAt: '2026-09-01T08:00:00Z', updatedAt: '2026-09-01T08:00:00Z',
  ...o,
} as TumourBoardCase);

const shop = (o: Partial<ShoppingChecklistRecord>): ShoppingChecklistRecord => ({
  id: 'sc-1', patientId: 'pt-ada', patientName: 'Ada Test', hospitalNumber: 'TEST 0042', purpose: 'wound_dressing',
  items: [
    { itemId: 'i1', name: 'Gauze', category: 'dressings_bandages', unit: 'packs', quantity: 5 },
    { itemId: 'i2', name: 'Crepe bandage', category: 'dressings_bandages', unit: 'rolls', quantity: 2 },
  ],
  status: 'draft', createdBy: 'u1', createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-02T09:00:00.000Z',
  ...o,
});

describe('matching records to the patient', () => {
  it('normalises hospital numbers without case or spaces', () => {
    expect(normaliseHospitalNumber(' test 00 42 ')).toBe('test0042');
    expect(normaliseHospitalNumber(undefined)).toBe('');
  });

  it('matches by patient id, cloud patient_id, other ids and hospital number', () => {
    expect(belongsToPatient({ patientId: 'pt-ada' }, PATIENT)).toBe(true);
    expect(belongsToPatient({ patient_id: 'pt-ada' }, PATIENT)).toBe(true);
    expect(belongsToPatient({ patientId: 'pt-old' }, { ...PATIENT, otherIds: ['pt-old'] })).toBe(true);
    expect(belongsToPatient({ patientId: 'pt-x', hospitalNumber: 'test0042' }, PATIENT)).toBe(true);
    expect(belongsToPatient({ patientId: 'pt-x', patientHospitalNumber: 'Test 0042' }, PATIENT)).toBe(true);
  });

  it('does not match another patient, nor on an empty hospital number', () => {
    expect(belongsToPatient({ patientId: 'pt-bola', hospitalNumber: 'TEST0043' }, PATIENT)).toBe(false);
    expect(belongsToPatient({ patientId: 'pt-bola', hospitalNumber: '' }, { id: 'pt-ada', hospitalNumber: '' })).toBe(false);
    expect(belongsToPatient({ patientId: 'pt-bola' }, { id: 'pt-ada' })).toBe(false);
  });
});

describe('summaries', () => {
  it('limb salvage: side, Wagner grade, risk and score; opens that assessment', () => {
    const r = summariseLimbSalvage(limb({}), 'pt-ada');
    expect(r.title).toBe('Limb salvage assessment · Revascularisation');
    expect(r.summary).toBe('right limb · Wagner 3 · high risk · score 42/100');
    expect(r.status).toBe('completed');
    expect(r.at).toBe('2026-11-02T09:00:00.000Z');
    expect(r.href).toBe('/limb-salvage?patientId=pt-ada&id=ls-1');
  });

  it('limb salvage: Wagner 0 is still shown, and a missing score is left out', () => {
    const r = summariseLimbSalvage(limb({ wagnerGrade: 0, limbSalvageScore: undefined }), 'pt-ada');
    expect(r.summary).toBe('right limb · Wagner 0');
  });

  it('lymphoedema: limb, ISL and Campisi stage, severity; opens that assessment', () => {
    const r = summariseLymphoedema(lymph({}), 'pt-ada');
    expect(r.title).toBe('Lymphoedema assessment · secondary surgery');
    expect(r.summary).toBe('Left leg · ISL stage II (late) · Campisi IIIA · moderate severity');
    expect(r.status).toBe('CDT intensive');
    expect(r.href).toBe('/lymphedema?patientId=pt-ada&id=ly-1');
  });

  it('lymphoedema: ISL stage 0 is shown, not dropped', () => {
    expect(summariseLymphoedema(lymph({ islStage: 0 }), 'pt-ada').summary).toContain('ISL stage 0');
  });

  it('tumour board: diagnosis or tumour family, stage, site; opens the case itself', () => {
    const r = summariseTumourBoardCase(tb({}));
    expect(r.title).toBe('Cutaneous melanoma');
    expect(r.summary).toBe('Stage IIB · left heel');
    expect(r.status).toBe('in treatment');
    expect(r.href).toBe('/tumour-board?case=tb-1');
    const unstaged = summariseTumourBoardCase(tb({ diagnosis: 'Nodular melanoma, heel', currentStageGroup: undefined, histologyAvailable: false, primarySite: undefined, status: undefined }));
    expect(unstaged.title).toBe('Nodular melanoma, heel');
    expect(unstaged.summary).toBe('Not yet staged · histology pending');
    expect(unstaged.status).toBe('active');
  });

  it('shopping checklist: procedure, item count and first items; dated by the last save; opens ?id=', () => {
    const r = summariseShoppingChecklist(shop({ procedureName: 'Dressing change' }), 'pt-ada');
    expect(r.title).toBe('Shopping checklist · Dressing change');
    expect(r.summary).toBe('2 items · Gauze, Crepe bandage');
    expect(r.status).toBe('draft');
    expect(r.at).toBe('2026-12-02T09:00:00.000Z');
    expect(r.href).toBe('/shopping-checklist?patientId=pt-ada&id=sc-1');
  });

  it('shopping checklist: falls back to the purpose; final; long lists are cut after three', () => {
    const items = ['A', 'B', 'C', 'D'].map((name, i) => ({ itemId: `i${i}`, name, category: 'miscellaneous' as const, unit: 'pcs', quantity: 1 }));
    const r = summariseShoppingChecklist(shop({ status: 'finalised', items }), 'pt-ada');
    expect(r.title).toBe('Shopping checklist · Wound dressing');
    expect(r.summary).toBe('4 items · A, B, C, …');
    expect(r.status).toBe('final');
    expect(summariseShoppingChecklist(shop({ items: [items[0]] }), 'pt-ada').summary).toBe('1 item · A');
  });

  it('tumour board: dated by diagnosis, else first presentation, else creation', () => {
    expect(summariseTumourBoardCase(tb({ dateOfDiagnosis: '2026-08-20' })).at).toBe('2026-08-20T00:00:00.000Z');
    expect(summariseTumourBoardCase(tb({ dateFirstPresented: '2026-08-10' })).at).toBe('2026-08-10T00:00:00.000Z');
    expect(summariseTumourBoardCase(tb({})).at).toBe('2026-09-01T08:00:00.000Z');
  });
});

describe('patientProgrammes', () => {
  const sections = patientProgrammes(PATIENT, {
    limbSalvage: [
      limb({ id: 'ls-old', assessmentDate: new Date('2026-01-01T00:00:00Z') }),
      limb({ id: 'ls-new', assessmentDate: new Date('2026-12-01T00:00:00Z') }),
      limb({ id: 'ls-other', patientId: 'pt-bola' }),
    ],
    lymphoedema: [lymph({ id: 'ly-other', patientId: 'pt-bola' })],
    tumourBoard: [
      tb({ id: 'tb-by-number', patientId: 'pt-legacy', hospitalNumber: 'test0042' }),
      tb({ id: 'tb-other', patientId: 'pt-bola', hospitalNumber: 'TEST0099' }),
    ],
    shoppingChecklists: [
      shop({ id: 'sc-old', updatedAt: '2026-11-01T00:00:00.000Z' }),
      shop({ id: 'sc-new', updatedAt: '2026-12-05T00:00:00.000Z' }),
      shop({ id: 'sc-other', patientId: 'pt-bola', hospitalNumber: 'TEST0099' }),
    ],
  });
  const byId = Object.fromEntries(sections.map(s => [s.id, s]));

  it('offers the four programmes in order', () => {
    expect(sections.map(s => s.id)).toEqual(['limb-salvage', 'lymphoedema', 'tumour-board', 'shopping-checklist']);
  });

  it('lists only this patient\'s records, newest first', () => {
    expect(byId['limb-salvage'].records.map(r => r.id)).toEqual(['ls-new', 'ls-old']);
    expect(byId.lymphoedema.records).toEqual([]);
    expect(byId['tumour-board'].records.map(r => r.id)).toEqual(['tb-by-number']);
    expect(byId['shopping-checklist'].records.map(r => r.id)).toEqual(['sc-new', 'sc-old']);
  });

  it('each Start button opens the module with the patient chosen', () => {
    expect(byId['limb-salvage'].startHref).toBe('/limb-salvage?patientId=pt-ada&new=1');
    expect(byId.lymphoedema.startHref).toBe('/lymphedema?patientId=pt-ada');
    expect(byId['tumour-board'].startHref).toBe('/tumour-board?patientId=pt-ada&new=1');
    expect(byId['shopping-checklist'].startHref).toBe('/shopping-checklist?patientId=pt-ada');
  });

  it('encodes ids in links', () => {
    const s = patientProgrammes({ id: 'a b&c' }, {});
    expect(s[0].startHref).toBe('/limb-salvage?patientId=a%20b%26c&new=1');
  });

  it('copes with missing tables', () => {
    expect(patientProgrammes(PATIENT, {}).every(s => s.records.length === 0)).toBe(true);
  });
});

describe('the modules read the links the record sends', () => {
  const read = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

  it('limb salvage opens a new form (?new=1) or one assessment (?id=)', () => {
    const page = read('src/domains/limb-salvage/pages/LimbSalvagePage.tsx');
    expect(page).toMatch(/searchParams\.get\('new'\)/);
    expect(page).toMatch(/searchParams\.get\('id'\)/);
  });

  it('lymphoedema shows a saved assessment (?id=)', () => {
    expect(read('src/domains/lymphedema/pages/LymphedemaAssessmentPage.tsx')).toMatch(/searchParams\.get\('id'\)/);
  });

  it('tumour board opens ?case= and reads ?patientId= / ?new=1', () => {
    const page = read('src/domains/tumour-board/pages/TumourBoardPage.tsx');
    expect(page).toMatch(/searchParams\.get\('case'\)/);
    expect(page).toMatch(/searchParams\.get\('patientId'\)/);
    expect(page).toMatch(/searchParams\.get\('new'\)/);
  });

  it('shopping checklist preselects ?patientId= and opens a saved checklist (?id=)', () => {
    const page = read('src/domains/shopping-checklist/pages/ShoppingChecklistPage.tsx');
    expect(page).toMatch(/searchParams\.get\('patientId'\)/);
    expect(page).toMatch(/searchParams\.get\('id'\)/);
  });

  it('the patient record reads the saved shopping checklists', () => {
    expect(read('src/domains/patients/pages/PatientDetailsPage.tsx')).toMatch(/db\.shoppingChecklists\.where\('patientId'\)/);
  });

  it('the patient record renders the programme sections', () => {
    const page = read('src/domains/patients/pages/PatientDetailsPage.tsx');
    expect(page).toMatch(/patientProgrammes\(/);
    expect(page).toMatch(/<ProgrammeSection/);
  });
});
