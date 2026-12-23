import { describe as group, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join as pjoin } from 'node:path';
import { buildBriefing, type BriefingData } from '../buildBriefing';
import type { Admission, Investigation, Patient } from '../../../types';
import type { PatientPhoto } from '../../photos/records';
import { describe, label, valueText, word } from '../record/describe';
import { bodyRoom, courseSlides, documentSlides, fullRecordSlides, recordEntries, reportSlides, slideHeight, splitText } from '../record/recordSlides';
import { NOT_CLINICAL, OWN_SLIDES, TABLES } from '../record/tables';
import { fitToSize, MAX_STORED_BYTES, toStored, withoutPhotos } from '../stored';
import { familyDeck } from '../family/shareService';
import { briefingRows } from '../publish';
import type { Slide } from '../types';

// Fictional people and records only.
const NOW = new Date('2026-12-23T10:00:00Z');
const patient = { id: 'p1', hospitalNumber: 'TEST-0001', firstName: 'Ada', lastName: 'Testcase', dateOfBirth: new Date('1970-01-01'), gender: 'female', allergies: [] } as unknown as Patient;
const admission = { id: 'a1', patientId: 'p1', hospitalId: 'h1', status: 'active', admissionDate: new Date('2026-12-15T09:00:00Z'), wardName: 'Ward 2', bedNumber: '4', admissionDiagnosis: 'Right leg abscess' } as unknown as Admission;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const usReport = {
  id: 'inv-us', patientId: 'p1', name: 'Abdominopelvic ultrasound', category: 'imaging', status: 'completed',
  completedAt: new Date('2026-12-20T11:00:00Z'), requestedAt: new Date('2026-12-19T09:00:00Z'), createdAt: new Date('2026-12-19T09:00:00Z'),
  results: [
    { parameter: 'Findings', value: 'Liver normal in size and echotexture. A 3 cm hypoechoic collection in the right iliac fossa. No free fluid.' },
    { parameter: 'Impression', value: 'Right iliac fossa collection, likely abscess.' },
    { parameter: 'Reported by', value: 'Dr Fictional Sonologist' },
  ],
} as unknown as Investigation;
const fbc = { id: 'inv-fbc', patientId: 'p1', name: 'Full blood count', status: 'completed', completedAt: new Date('2026-12-18T10:00:00Z'),
  results: [{ parameter: 'Haemoglobin', value: 9.8, unit: 'g/dL', flag: 'low' }, { parameter: 'Blood culture', value: 'No growth after 48 hours' }] } as unknown as Investigation;
const reportPage = (id: string, at: string): PatientPhoto => ({ id, patientId: 'p1', hospitalId: 'h1', takenAt: at, kind: 'document', bodySite: '', view: '', problemId: '', progressEntryId: '',
  investigationId: 'inv-us', caption: 'Ultrasound report', consentForPhotography: true, dataUrl: PNG, thumbDataUrl: PNG, width: 1, height: 1, bytes: 10, authorId: 'u1', authorName: 'Nurse Test', authorRole: 'nurse', createdAt: at, updatedAt: at } as unknown as PatientPhoto);
const loosePage = { ...reportPage('ph-loose', '2026-12-21T08:00:00Z'), investigationId: '', caption: 'Referral letter from General Hospital' } as PatientPhoto;
const scanned = { id: 'doc1', patientId: 'p1', documentType: 'operative_note', title: 'Operation note from referring hospital', createdAt: new Date('2026-12-14T10:00:00Z'), createdByName: 'Dr Test',
  pages: [{ id: 'pg1', imageDataUrl: PNG, ocrText: 'Incision and drainage of right thigh abscess. 200 mL pus drained.' }], fullText: '', extractedFields: [{ key: 'proc', label: 'Procedure', value: 'Incision and drainage' }] };

const rows = {
  surgeries: [{ id: 's1', patientId: 'p1', procedureName: 'Incision and drainage', status: 'completed', actualStartTime: '2026-12-16T12:00:00Z', surgeon: 'Dr Fictional Surgeon', anaesthesiaType: 'general', operativeNotes: 'Pus drained, cavity packed.', bloodLoss: 50, surgeonFee: 150000, surgeonId: '11111111-2222-3333-4444-555555555555' }],
  vitalSigns: [
    { id: 'v1', patientId: 'p1', recordedAt: '2026-12-22T06:00:00Z', temperature: 38.4, pulse: 110, oxygenSaturation: 96 },
    { id: 'v2', patientId: 'p1', recordedAt: '2026-12-22T14:00:00Z', temperature: 37.2, pulse: 88, oxygenSaturation: 98, notes: 'Settled' },
  ],
  fluidBalanceEntries: [
    { id: 'f1', patientId: 'p1', direction: 'in', category: 'iv_fluid', volumeMl: 1000, at: '2026-12-22T08:00:00Z' },
    { id: 'f2', patientId: 'p1', direction: 'out', category: 'urine', volumeMl: 600, at: '2026-12-22T12:00:00Z' },
    { id: 'f3', patientId: 'p1', direction: 'out', category: 'urine', volumeMl: 9999, at: '2026-12-22T13:00:00Z', enteredInErrorAt: '2026-12-22T13:05:00Z' },
  ],
  referrals: [{ id: 'r1', patientId: 'p1', toSpecialty: 'Infectious diseases', status: 'pending', referralDate: '2026-12-21', reason: 'Persistent fever', patientPhone: '08000000000' }],
  substanceUseAssessments: [{ id: 'su1', patientId: 'p1', assessmentDate: '2026-12-15', primarySubstance: 'alcohol', status: 'completed', clinicalSummary: 'Daily use.' }],
  invoices: [{ id: 'inv1', patientId: 'p1', total: 5000 }],
  investigations: [usReport, fbc],
};
type Rows = Record<string, Record<string, unknown>[]>;
const record = (extra: Record<string, unknown[]> = {}) => ({ rows: { ...rows, ...extra } as unknown as Rows, scannedDocuments: [scanned] as Record<string, unknown>[], visitPhotos: [] });

const data = (over: Partial<BriefingData> = {}): BriefingData => ({
  setting: 'ward', patient, admission, problems: [], treatmentPlans: [], prescriptions: [], vitals: [], labRequests: [], surgeries: [], wounds: [], nutritionPlans: [],
  investigations: [usReport, fbc], photos: [reportPage('ph2', '2026-12-20T11:05:00Z'), reportPage('ph1', '2026-12-20T11:04:00Z'), loosePage],
  record: record(), ...over,
});
const text = (s: Slide[]) => JSON.stringify(s);

group('describe: plain labels, no identifiers or fees', () => {
  it('turns field names and codes into words', () => {
    expect(label('historyOfPresentIllness')).toBe('History of present illness');
    expect(label('tbsaPercentage')).toBe('TBSA (%)');
    expect(label('volumeMl')).toBe('Volume (mL)');
    expect(label('bloodLoss')).toBe('Blood loss (mL)');
    expect(label('areaCm2')).toBe('Area (cm²)');
    expect(word('day_case')).toBe('Day case');
    expect(word('Pus drained, cavity packed.')).toBe('Pus drained, cavity packed.');
  });
  it('leaves out ids, fees, pictures and the patient\'s identifiers', () => {
    const lines = describe({ id: 'x', surgeonId: 'u1', surgeonFee: 5000, imageDataUrl: PNG, patientPhone: '0800', hospitalNumber: 'TEST-1', findings: 'Clean wound', exudateAmount: 'moderate', hospitalCourse: 'Recovered well', height: 170 });
    expect(lines).toEqual(['Findings: Clean wound', 'Exudate amount: Moderate', 'Hospital course: Recovered well', 'Height: 170']);
  });
  it('does not repeat the date from the heading, and shows names, not user ids', () => {
    const e = recordEntries({ rows: { adverseEvents: [{ id: 'ae', patientId: 'p1', drug: 'Drug X', onsetAt: '2026-12-20T10:00:00Z', description: 'Rash', createdBy: 'user-1', reportedByName: '' }] }, names: { 'user-1': 'Nurse Fictional' } });
    expect(e[0].lines.join(' ')).not.toMatch(/Onset/);
    expect(e[0].heading).toMatch(/Nurse Fictional$/);
    const e2 = recordEntries({ rows: { adverseEvents: [{ id: 'ae', patientId: 'p1', drug: 'Drug X', onsetAt: '2026-12-20T10:00:00Z', createdBy: 'user-o' }] } });
    expect(e2[0].heading).not.toMatch(/user-o/);
  });
  it('summarises lists of objects on one line', () => {
    expect(valueText([{ name: 'Paracetamol', dose: '1 g', frequency: '8 hourly' }])).toBe('Paracetamol: 1 g, 8 hourly');
  });
  it('splits long text at sentence ends', () => {
    const parts = splitText('One sentence here. '.repeat(80), 200);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every(p => p.length <= 200)).toBe(true);
    expect(parts.join(' ')).toBe(('One sentence here. '.repeat(80)).trim());
  });
});

group('scan and imaging reports', () => {
  it('shows the report as written, impression first, with its pages in order', () => {
    const slides = reportSlides([usReport, fbc], data().photos!);
    expect(slides[0].section).toBe('reports');
    expect(slides[0].title).toBe('Abdominopelvic ultrasound');
    expect(slides[0].subtitle).toContain('reported by Dr Fictional Sonologist');
    const b = slides[0].blocks as { heading?: string; items: string[] }[];
    expect(b[0]).toEqual({ kind: 'bullets', heading: 'Impression', items: ['Right iliac fossa collection, likely abscess.'] });
    expect(b[1].items[0]).toContain('3 cm hypoechoic collection');
    const pages = slides.find(s => s.id === 'report-inv-us-pages')!;
    expect(pages.blocks[0]).toMatchObject({ kind: 'photos' });
    expect((pages.blocks[0] as { photos: { caption: string }[] }).photos.map(p => p.caption)).toEqual(['Abdominopelvic ultrasound, page 1 of 2', 'Abdominopelvic ultrasound, page 2 of 2']);
    // A lab with values is not a report.
    expect(text(slides)).not.toContain('Full blood count');
  });
  it('a long report continues on further slides rather than shrinking off the slide', () => {
    const long = { ...usReport, id: 'inv-long', results: [{ parameter: 'Findings', value: 'The liver is normal. '.repeat(150) }] } as unknown as Investigation;
    const slides = reportSlides([long], []);
    expect(slides.length).toBeGreaterThan(1);
    expect(slides[1].title).toMatch(/\(2 of \d+\)/);
  });
});

group('documents', () => {
  it('shows scanned documents with their text and pages, and loose document photos', () => {
    const slides = documentSlides([scanned], data().photos!, new Set(['inv-us']));
    const t = text(slides);
    expect(t).toContain('Operation note from referring hospital');
    expect(t).toContain('Procedure: Incision and drainage');
    expect(t).toContain('200 mL pus drained');
    expect(t).toContain('Referral letter from General Hospital');
    // Pages of the ultrasound are with the report, not here.
    expect(slides.filter(s => s.blocks.some(b => b.kind === 'photos')).length).toBe(2);
  });
});

group('the full record', () => {
  const entries = recordEntries({ rows: record().rows });
  it('reads every kind of entry, newest first, in plain words', () => {
    const t = JSON.stringify(entries);
    expect(t).toContain('Operation: Incision and drainage (completed)');
    expect(t).toContain('Pus drained, cavity packed.');
    expect(t).toContain('Referral: Infectious diseases');
    expect(t).not.toContain('150000');
    expect(t).not.toContain('08000000000');
    expect(t).not.toContain('5000'); // invoices are not clinical
    expect(entries.map(e => e.at)).toEqual([...entries.map(e => e.at)].sort((a, b) => b - a));
  });
  it('shows many-a-day entries one day at a time', () => {
    const v = entries.filter(e => e.table === 'vitalSigns');
    expect(v).toHaveLength(1);
    expect(v[0].lines[0]).toMatch(/^2 sets recorded\. Latest/);
    expect(v[0].lines.join(' ')).toContain('temperature 37.2–38.4 °C');
    const f = entries.find(e => e.table === 'fluidBalanceEntries')!;
    expect(f.lines[0]).toBe('In 1000 mL, out 600 mL, balance +400 mL (2 entries)'); // the entry in error is left out
  });
  it('the written report is in the reports, not repeated as a lab entry', () => {
    const inv = entries.filter(e => e.table === 'investigations');
    expect(inv).toHaveLength(1);
    expect(inv[0].lines.join(' ')).toContain('Blood culture: No growth after 48 hours');
  });
  it('substance use care is left out of copies without sensitive information', () => {
    expect(recordEntries({ rows: record().rows }).some(e => e.topic === 'substance')).toBe(true);
    expect(recordEntries({ rows: record().rows, sensitive: false }).some(e => e.topic === 'substance')).toBe(false);
  });
  it('the clinical course lists key events oldest first', () => {
    const c = courseSlides(entries, [usReport]);
    const items = c.flatMap(s => s.blocks.flatMap(b => ('items' in b ? b.items : [])));
    expect(items.indexOf('Operation: Incision and drainage')).toBeLessThan(items.findIndex(x => x.startsWith('Abdominopelvic ultrasound: Right iliac fossa')));
  });
  it('every slide fits: no slide holds more than the room it has', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, patientId: 'p1', toSpecialty: 'Surgery', referralDate: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`, reason: 'Reason text. '.repeat(10) }));
    const slides = fullRecordSlides(recordEntries({ rows: { referrals: many } }));
    expect(slides.length).toBeGreaterThan(5);
    for (const s of slides.slice(1)) expect(slideHeight(s.blocks as { heading?: string; items: string[] }[])).toBeLessThanOrEqual(bodyRoom(!!s.subtitle));
  });
  it('short lines get big type, so fewer fit: the course does not run off the slide', () => {
    const events = Array.from({ length: 6 }, (_, i) => ({ heading: `1${i} Dec 2026`, items: ['Admitted to Ward 2: Right thigh abscess with sepsis'] }));
    // Measured in the browser: these six days at 24 px overflow one slide.
    expect(slideHeight(events)).toBeGreaterThan(bodyRoom(true));
  });
  it('every patient table is either read, shown in its own slides, or listed as not clinical', () => {
    const db = readFileSync(pjoin(__dirname, '../../../database/db.ts'), 'utf8');
    const latest = new Map<string, string>();
    for (const m of db.matchAll(/(\w+):\s*'([^']*)'/g)) latest.set(m[1], m[2]);
    const patientTables = [...latest].filter(([, idx]) => idx.split(',').map(x => x.trim()).includes('patientId')).map(([t]) => t);
    const covered = new Set([...TABLES.map(t => t.table), ...NOT_CLINICAL, ...OWN_SLIDES, 'patients']);
    expect(patientTables.filter(t => !covered.has(t))).toEqual([]);
  });
});

group('the deck', () => {
  it('includes the reports, documents, course and full record', () => {
    const b = buildBriefing(data(), NOW);
    const sections = new Set(b.slides.map(s => s.section));
    for (const s of ['reports', 'documents', 'course', 'record'] as const) expect(sections.has(s)).toBe(true);
    // Reports come after the investigations; the full record after the summary.
    const ids = b.slides.map(s => s.id);
    expect(ids.indexOf('report-inv-us')).toBeLessThan(ids.indexOf('summary'));
    expect(ids.indexOf('record-index')).toBeGreaterThan(ids.indexOf('summary'));
  });
  it('a block whose heading mentions HIV is dropped from copies without HIV', () => {
    const hivTest = { id: 'inv-hiv', patientId: 'p1', name: 'HIV 1 and 2 screening', status: 'completed', completedAt: new Date('2026-12-18T10:00:00Z'), results: [{ parameter: 'Result', value: 'Reactive' }] };
    const b = buildBriefing(data({ hiv: false, record: record({ investigations: [hivTest] }) }), NOW);
    expect(text(b.slides)).not.toMatch(/HIV|Reactive/);
    const full = buildBriefing(data({ record: record({ investigations: [hivTest] }) }), NOW);
    expect(text(full.slides)).toContain('Reactive');
  });
  it('the family copy leaves out the team-only record', () => {
    const f = familyDeck(data(), NOW);
    expect(f.slides.some(s => ['reports', 'documents', 'course', 'record'].includes(s.section))).toBe(false);
  });
  it('the team-link copy is cut to the server limit, oldest record first, and says so', () => {
    const many = Array.from({ length: 1500 }, (_, i) => ({ id: `n${i}`, patientId: 'p1', toSpecialty: 'Surgery', referralDate: new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString(), reason: 'A long reason for the referral. '.repeat(12) }));
    const b = withoutPhotos(buildBriefing(data({ record: record({ referrals: many }) }), NOW));
    expect(new TextEncoder().encode(JSON.stringify(toStored(b))).length).toBeGreaterThan(MAX_STORED_BYTES);
    const fit = fitToSize(b);
    expect(new TextEncoder().encode(JSON.stringify(toStored(fit))).length).toBeLessThanOrEqual(MAX_STORED_BYTES);
    expect(fit.slides[fit.slides.length - 1].id).toBe('record-trimmed');
    expect(fit.slides.some(s => s.id === 'report-inv-us')).toBe(true);
    // Before this change an oversized deck was not sent at all.
    expect(briefingRows(data({ record: record({ referrals: many }) }), NOW)).toHaveLength(1);
  });
});
