/**
 * The shared record context for the assistants: what it contains, that a
 * scanned document's OCR text loses every identifier before it can be sent,
 * and that the text stays within its size budget. Fictional patient.
 */
import { describe, it, expect } from 'vitest';
import {
  buildRecordContext, recordContextText, scrubDocumentText, safeDocumentFields, ago, RECORD_CONTEXT_BUDGET_CHARS,
  type RecordContextSources,
} from '../recordContext';
import { buildDeidentifiedPrompt, AI_DRAFT_MODES, type PatientContext } from '../../ai-assistant/services/aiClinicalAssistantService';
import type { Patient, ScannedDocument } from '../../../types';

const NOW = new Date('2026-12-07T10:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const patient = {
  id: 'p-fict', firstName: 'Adaeze', middleName: 'Chiamaka', lastName: 'Okonkwo-Eze',
  hospitalNumber: 'CB2612345', phone: '08031112233', email: 'adaeze.oe@example.com',
  address: '14 Zik Avenue, Uwani, Enugu', gender: 'female', dateOfBirth: '1971-05-20',
  allergies: ['Sulfonamides'], chronicConditions: ['Type 2 diabetes mellitus'],
  nextOfKin: { name: 'Obinna Okonkwo', relationship: 'Son', phone: '+234 809 555 0101', address: '3 Ogui Road, Enugu' },
} as unknown as Patient;

const ocr = [
  'ENUGU DIAGNOSTIC LABORATORY',
  'Patient Name: Adaeze C. Okonkwo-Eze',
  'Hosp No: CB2612345    Folder: EN/2026/88812',
  'Age/Sex: 55 / F      Ward: Female Surgical',
  'Address: 14 Zik Avenue, Uwani, Enugu',
  'Phone 0803 111 2233',
  'Date collected 03/12/2026',
  'Potassium 5.9 mmol/L (3.5-5.0) H',
  'Creatinine 210 umol/L',
  'Albumin 26 g/L',
  'Reviewed by Dr. Nnamdi Ude, Consultant Pathologist',
  'Call Adaeze on 08031112233 or obinna.ok@example.com, NOK Obinna Okonkwo',
  'Lab ref 123456789',
].join('\n');

const doc: ScannedDocument = {
  id: 'd1', patientId: 'p-fict', patientName: 'Adaeze Okonkwo-Eze', documentType: 'lab_result', title: 'U&E Adaeze Okonkwo-Eze',
  pages: [], fullText: ocr,
  extractedFields: [
    { key: 'patient_name', label: 'Patient name', value: 'Adaeze Okonkwo-Eze' },
    { key: 'hospital_number', label: 'Hospital number', value: 'CB2612345' },
    { key: 'k', label: 'Potassium', value: '5.9 mmol/L' },
    { key: 'requested', label: 'Requested by', value: 'Dr Ude' },
  ],
  createdBy: 'u1', createdAt: new Date(daysAgo(4)), updatedAt: new Date(daysAgo(4)),
};

const IDENTIFIERS = [
  'Adaeze', 'Chiamaka', 'Okonkwo', 'CB2612345', 'EN/2026/88812', '08031112233', '0803 111 2233', '809 555 0101',
  'adaeze.oe@example.com', 'obinna.ok@example.com', 'Obinna', 'Zik Avenue', 'Uwani', 'Ogui Road', 'Nnamdi', 'Ude',
  '1971-05-20', '03/12/2026', '123456789',
];

const sources: RecordContextSources = {
  patient,
  now: NOW,
  facts: {
    allergies: ['Sulfonamides'],
    comorbidities: [{ label: 'Type 2 diabetes mellitus', source: 'Chronic conditions' }],
    bloodGroup: null, genotype: null,
    weightKg: { value: 72, source: 'Vital signs', at: daysAgo(1) }, heightCm: { value: 160, source: 'Vital signs', at: daysAgo(1) },
    bmi: { value: 28.1, source: 'Calculated from the latest weight and height', at: daysAgo(1) },
    vitals: { at: daysAgo(0.1), temperature: 37.9, pulse: 104, systolic: 128, diastolic: 80, respiratoryRate: 20, spo2: 97 },
  },
  labs: {
    k: { value: 5.9, unit: 'mmol/L', at: daysAgo(1), flag: 'high', label: 'K', source: 'laboratory' },
    hb: { value: 9.6, unit: 'g/dL', at: daysAgo(50), flag: 'low', label: 'Hb', source: 'results' },
  },
  meds: [{ key: 'enoxaparin', drug: 'Enoxaparin', dose: '40 mg', route: 'SC', frequency: 'once daily', sources: [{ kind: 'prescription', label: 'Prescription' }], conflicts: [] }],
  risks: {
    caprini: { id: 'r1', type: 'caprini', at: daysAgo(2), day: '2026-12-05', score: 6, band: 'high' } as never,
    braden: null,
    asa: { value: 3, at: daysAgo(3), source: 'Pre-anaesthetic assessment', assessmentId: 'a1' },
  },
  problems: [
    { label: 'Diabetic foot ulcer, left heel', status: 'active', createdAt: daysAgo(10), updatedAt: daysAgo(2), dangerous: false },
    { label: 'Chronic kidney disease stage 3', status: 'active', createdAt: daysAgo(30), updatedAt: daysAgo(30) },
    { label: 'Old resolved cellulitis', status: 'resolved', createdAt: daysAgo(300), updatedAt: daysAgo(200) },
  ],
  wounds: [{ id: 'w1', patientId: 'p-fict', label: 'Left heel ulcer', woundType: 'Diabetic foot ulcer', anatomicalLocation: 'heel', bodySide: 'left', status: 'active', createdAt: daysAgo(10) } as never],
  woundAssessments: [
    { id: 'wa0', woundId: 'w1', patientId: 'p-fict', assessedAt: daysAgo(9), areaCm2: 9, createdAt: daysAgo(9), updatedAt: daysAgo(9) },
    { id: 'wa1', woundId: 'w1', patientId: 'p-fict', assessedAt: daysAgo(2), areaCm2: 7.5, lengthCm: 3, widthCm: 2.5, sloughPct: 30, granulationPct: 60, exudateAmount: 'moderate', infectionSigns: ['erythema'], createdAt: daysAgo(2), updatedAt: daysAgo(2) },
  ] as never,
  documents: [doc, { ...doc, id: 'd2', documentType: 'consent_form', title: 'Consent', fullText: 'I, Adaeze Okonkwo-Eze, consent to debridement' }],
};

describe('record context: contents', () => {
  const ctx = buildRecordContext(sources);
  const text = recordContextText(ctx, { now: NOW });

  it('carries allergies, live problems, medicines, vitals, results, risks, wounds and documents', () => {
    expect(text).toContain('ALLERGIES: Sulfonamides');
    expect(text).toContain('Diabetic foot ulcer, left heel');
    expect(text).not.toContain('Old resolved cellulitis');
    expect(text).toContain('Enoxaparin 40 mg SC once daily');
    expect(text).toContain('HR 104');
    expect(text).toMatch(/Potassium 5\.9 mmol\/L \[high\] \(yesterday\)/);
    expect(text).toMatch(/Hb 9\.6 g\/dL \[low\] \(7 wk ago, older than its usual window\)/);
    expect(text).toContain('Caprini 6 (high');
    expect(text).toContain('ASA 3');
    expect(text).toMatch(/Left heel ulcer \(left heel\).*latest assessment 2 d ago: area 7\.5 cm²/);
    expect(text).toContain('Lab report');
    expect(text).toContain('Potassium: 5.9 mmol/L');
  });

  it('puts fresh results before old ones', () => {
    expect(text.indexOf('Potassium')).toBeLessThan(text.indexOf('Hb 9.6'));
  });

  it('sets the engine flags the record states, and leaves out consent forms', () => {
    expect(ctx.flags).toMatchObject({ onAnticoagulant: true, anticoagulantName: 'Enoxaparin', knownCKD: true, pregnant: false });
    expect(ctx.documents).toHaveLength(1);
  });

  it('dates are relative', () => {
    expect(ago(daysAgo(3), NOW)).toBe('3 d ago');
    expect(text).not.toMatch(/2026-12-0\d/);
  });
});

describe('record context: de-identification of scanned documents', () => {
  const ids = ['Adaeze Okonkwo-Eze', 'Okonkwo-Eze', 'Adaeze', 'CB2612345', '08031112233', 'Obinna Okonkwo', 'Obinna', 'Okonkwo'];

  it('drops identifier lines and scrubs the rest of the OCR text', () => {
    const out = scrubDocumentText(ocr, ids, ['14 Zik Avenue, Uwani, Enugu'], 5000);
    for (const leak of IDENTIFIERS) expect(out).not.toContain(leak);
    expect(out).toContain('Potassium 5.9 mmol/L (3.5-5.0) H');
    expect(out).toContain('Creatinine 210 umol/L');
    expect(out).toContain('[DATE]');
    expect(out).toContain('[NUMBER]');
  });

  it('keeps only extracted fields with no identifier in label or value', () => {
    expect(safeDocumentFields(doc.extractedFields, ids)).toEqual([{ label: 'Potassium', value: '5.9 mmol/L' }]);
  });

  it('nothing identifying reaches the built context, its text, or the assistant prompt', () => {
    const lean = buildRecordContext({ ...sources, documents: [{ ...doc, extractedFields: [] }] });
    expect(lean.documents[0].excerpt).toBeTruthy();
    const ctxText = recordContextText(lean, { now: NOW });
    const assistant: PatientContext = {
      patient, vitals: [], encounters: [], prescriptions: [], investigations: [], surgeries: [],
      admissions: [{ status: 'active', admissionDate: daysAgo(5), wardName: 'Female Surgical', bedNumber: '4' } as never],
      record: lean,
    };
    const prompt = buildDeidentifiedPrompt(assistant, AI_DRAFT_MODES[0].instruction, NOW);
    for (const out of [JSON.stringify(lean), ctxText, prompt]) {
      for (const leak of IDENTIFIERS) expect(out).not.toContain(leak);
    }
    expect(prompt).toContain('admitted 5 d ago');
    expect(prompt).toContain('Creatinine 210 umol/L');
    expect(prompt).toMatch(/PATIENT: 55y female/);
  });
});

describe('record context: size budget', () => {
  it('stays within the budget, keeps the first sections, and says what was left out', () => {
    const many: RecordContextSources = {
      ...sources,
      problems: Array.from({ length: 15 }, (_, i) => ({ label: `Problem ${i} ${'x'.repeat(200)}`, status: 'active', createdAt: daysAgo(i), updatedAt: daysAgo(i) })),
      meds: Array.from({ length: 25 }, (_, i) => ({ key: `m${i}`, drug: `Drug${i} ${'y'.repeat(150)}`, sources: [], conflicts: [] })),
      documents: Array.from({ length: 6 }, (_, i) => ({ ...doc, id: `d${i}`, extractedFields: [], fullText: `Result line ${'z'.repeat(800)}` })),
    };
    const text = recordContextText(buildRecordContext(many), { now: NOW });
    expect(text.length).toBeLessThanOrEqual(RECORD_CONTEXT_BUDGET_CHARS);
    expect(text).toContain('ALLERGIES: Sulfonamides');
    expect(text).toContain('Problem 0');
    expect(text).toMatch(/\[\d+ more record item\(s\) left out to keep the request within its size limit\]/);
  });

  it('a document excerpt is cut to its own limit', () => {
    expect(scrubDocumentText('Result '.repeat(400)).length).toBeLessThanOrEqual(502);
  });
});
