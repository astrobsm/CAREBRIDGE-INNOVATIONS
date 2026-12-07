/**
 * What the pre-surgical conference shows from the shared patient record.
 * Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import { buildConferenceRecord, capList, conferencePhotos } from '../recordSlides';
import { buildPatientDocuments } from '../../patient-record/documents';
import type { PatientFacts } from '../../patient-record/facts';
import type { LatestRisks } from '../../patient-record/risks';
import type { RecordLabs } from '../../patient-record/labs';

const NOW = new Date('2026-12-07T10:00:00Z');
const IMG = 'data:image/jpeg;base64,/9j/AAAA';
const PDF = 'data:application/pdf;base64,JVBERi0xLjQK';

const facts: PatientFacts = {
  allergies: ['Penicillin', 'Latex'],
  comorbidities: [],
  bloodGroup: { value: 'O+', source: 'Registration' },
  genotype: null,
  weightKg: { value: 82, source: 'Vital signs', at: '2026-12-05T08:00:00Z' },
  heightCm: { value: 170, source: 'Vital signs', at: '2026-12-05T08:00:00Z' },
  bmi: { value: 28.4, source: 'Calculated', at: '2026-12-05T08:00:00Z' },
  vitals: { at: '2026-12-06T08:00:00Z', systolic: 132, diastolic: 84, pulse: 78, spo2: 98 },
};

const risks: LatestRisks = {
  caprini: { id: 'c1', type: 'caprini', at: '2026-12-02T09:00:00Z', day: '2026-12-02', score: 5, band: 'high' } as never,
  braden: null,
  asa: { value: 3, at: '2026-12-04T09:00:00Z', source: 'Pre-anaesthetic review', assessmentId: 'a1' },
};

const labs: RecordLabs = {
  hb: { value: 9.1, unit: 'g/dL', at: '2026-12-05T07:00:00Z', flag: 'low', source: 'results' },
  k: { value: 6.4, unit: 'mmol/L', at: '2026-12-04T07:00:00Z', flag: 'critical_high', source: 'laboratory' },
  na: { value: 138, unit: 'mmol/L', at: '2026-12-06T07:00:00Z', flag: 'normal', source: 'results' },
  creatinine: { value: 88, unit: 'umol/L', at: '2026-12-06T07:00:00Z', source: 'results' },
};

const med = (drug: string, i: number) => ({
  key: `${drug}-${i}`, drug, dose: '5 mg', route: 'oral', frequency: 'daily',
  sources: [{ kind: 'prescription' as const, label: 'Prescription 1 Dec 2026' }], conflicts: [],
});

describe('buildConferenceRecord', () => {
  const rec = buildConferenceRecord({ facts, risks, labs, medicines: [med('Amlodipine', 1)], documents: [], ageYears: 54, sex: 'male', now: NOW });

  it('lists every allergy (never capped)', () => {
    expect(rec.allergies).toEqual(['Penicillin', 'Latex']);
  });

  it('shows Caprini, Braden and ASA each with its date, or says it is missing', () => {
    expect(rec.risks[0]).toMatchObject({ label: 'Caprini', value: expect.stringMatching(/^5 \(/), meta: 'Risk history · 2 Dec 2026' });
    expect(rec.risks[1]).toMatchObject({ label: 'Braden', value: 'not assessed', tone: 'muted' });
    expect(rec.risks[2]).toMatchObject({ label: 'ASA', value: '3', meta: 'Pre-anaesthetic review · 4 Dec 2026', tone: 'abnormal' });
  });

  it('shows the latest vitals, weight, BMI and blood group with their source', () => {
    expect(rec.vitals[0]).toMatchObject({ label: 'Vital signs', value: 'BP 132/84 mmHg · Pulse 78/min · SpO₂ 98%', meta: 'Vital signs · 6 Dec 2026' });
    expect(rec.vitals.find(v => v.label === 'BMI')).toMatchObject({ value: '28.4' });
    expect(rec.vitals.find(v => v.label === 'Blood group')).toMatchObject({ value: 'O+', meta: 'Registration' });
  });

  it('labs: abnormal first (critical, then high/low), in the stored unit, with the flag and date', () => {
    const labels = rec.labs.items.map(l => l.label);
    expect(labels[0]).toBe('Potassium');
    expect(rec.labs.items[0]).toMatchObject({ value: '6.4 mmol/L (critically high)', tone: 'critical', meta: 'Laboratory · 4 Dec 2026 · old' });
    // A 3-day-old potassium is old, but a critical value still leads.
    expect(rec.labs.items[1]).toMatchObject({ label: 'Hb', value: '9.1 g/dL (low)', tone: 'abnormal' });
    expect(rec.labs.items.find(l => l.label === 'Creatinine')?.value).toBe('88 µmol/L');
  });

  it('medicines with dose, route, frequency and source; long lists show "+N more"', () => {
    expect(rec.medicines.items[0]).toMatchObject({ label: 'Amlodipine', value: '5 mg oral daily', meta: 'Prescription 1 Dec 2026' });
    const many = buildConferenceRecord({ facts, risks, labs, medicines: Array.from({ length: 11 }, (_, i) => med(`Drug ${i}`, i)), documents: [], now: NOW });
    expect(many.medicines.items).toHaveLength(8);
    expect(many.medicines.more).toBe(3);
  });

  it('reports: investigation documents only, linked to the planned operation first', () => {
    const documents = buildPatientDocuments({
      scanned: [
        { id: 'ward', patientId: 'p', wardRoundId: 'w', documentType: 'lab_result', title: 'FBC', pages: [], fullText: '', extractedFields: [], pdfDataUrl: PDF, createdBy: 'u', createdAt: new Date('2026-12-05T00:00:00Z'), updatedAt: new Date('2026-12-05T00:00:00Z') },
        { id: 'xr', patientId: 'p', encounterId: 'sx', documentType: 'radiology_report', title: 'CXR', pages: [], fullText: '', extractedFields: [], pdfDataUrl: PDF, createdBy: 'u', createdAt: new Date('2026-11-20T00:00:00Z'), updatedAt: new Date('2026-11-20T00:00:00Z') },
        { id: 'ref', patientId: 'p', documentType: 'referral_letter', title: 'Referral', pages: [], fullText: '', extractedFields: [], createdBy: 'u', createdAt: new Date('2026-12-06T00:00:00Z'), updatedAt: new Date('2026-12-06T00:00:00Z') },
      ],
    }, { surgeryId: 'sx' });
    const r = buildConferenceRecord({ facts: null, risks: null, labs: null, medicines: null, documents, now: NOW });
    expect(r.reports.items.map(d => d.id)).toEqual(['xr', 'ward']);
    expect(r.reports.items[1].preview).toEqual({ type: 'pdf', src: PDF });
  });

  it('an empty record says what is missing instead of failing', () => {
    const r = buildConferenceRecord({ facts: null, risks: null, labs: null, medicines: null, documents: null, now: NOW });
    expect(r.allergies).toEqual([]);
    expect(r.risks.every(l => l.tone === 'muted')).toBe(true);
    expect(r.labs).toEqual({ items: [], more: 0 });
  });
});

describe('capList', () => {
  it('keeps the first N and counts the rest', () => {
    expect(capList([1, 2, 3], 5)).toEqual({ items: [1, 2, 3], more: 0 });
    expect(capList([1, 2, 3, 4], 2)).toEqual({ items: [1, 2], more: 2 });
  });
});

describe('conferencePhotos', () => {
  it('patient photos, encounter photos, wound-monitor photos and legacy wound photos, each once, newest first', () => {
    const photos = buildPatientDocuments({
      photos: [{ id: 'ph', patientId: 'p', takenAt: '2026-12-05T00:00:00Z', kind: 'clinical', consentForPhotography: true, dataUrl: IMG, thumbDataUrl: `${IMG}t`, authorId: 'u', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z' }],
      encounters: [{ id: 'e', createdAt: new Date('2026-11-01T00:00:00Z'), clinicalPhotos: [{ id: 'cp', imageData: IMG, capturedAt: new Date('2026-11-01T00:00:00Z') }] }],
    });
    const out = conferencePhotos({
      photos,
      gallery: [
        { id: 'ph', source: 'patient', takenAt: '2026-12-05T00:00:00Z', src: IMG, thumb: IMG },
        { id: 'wa:1:a', source: 'wound_monitor', takenAt: '2026-12-03T00:00:00Z', src: IMG, thumb: IMG, label: 'Wound monitor · Sacral ulcer' },
      ],
      wounds: [{ id: 'w', label: 'Burn', location: 'Left arm', photos: [{ id: 'wp', url: IMG, capturedAt: '2026-10-01T00:00:00Z' }] }],
    });
    expect(out.map(p => p.source)).toEqual(['Photos', 'Wound monitor · Sacral ulcer', 'Clinical encounter', 'Wound - Burn']);
    expect(out[0].thumb).toBe(`${IMG}t`);
  });
});
