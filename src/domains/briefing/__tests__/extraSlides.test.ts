import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildBriefing, type BriefingData } from '../buildBriefing';
import { clinicalPhotoSlides, labSlides, reviewSlides, vitalsSince, vitalsSlides, woundMonitorSlides, CLINICAL_PHOTOS, HOME_CARE_VITALS_DAYS } from '../extraSlides';
import { fromStored, toStored, withoutPhotos } from '../stored';
import { briefingRows } from '../publish';
import { buildPptx } from '../pptx';
import type { Admission, ClinicalEncounter, Investigation, Patient, VitalSigns } from '../../../types';
import type { MonitoredWound, WoundAssessment } from '../../wounds/monitorTypes';
import type { PatientPhoto } from '../../photos/records';
import type { MdtEntry } from '../../mdt/records';
import type { ClinicalProblem, ProblemProgressEntry } from '../../clinical/clerking/records';
import type { Slide } from '../types';
import { encounterTypeLabel } from '../../clinical/data/encounterTypes';

// Fictional people and records only.
const NOW = new Date('2026-12-21T10:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const known = { state: 'known', since: ago(10), source: 'photo' } as const;

const patient = { id: 'p1', hospitalNumber: 'TEST-0002', firstName: 'Ada', lastName: 'Testcase', gender: 'female', dateOfBirth: new Date('1970-01-01'), allergies: [], chronicConditions: [] } as unknown as Patient;
const admission = { id: 'a1', patientId: 'p1', hospitalId: 'h1', status: 'active', admissionDate: new Date(ago(5)), wardName: 'Ward 2', bedNumber: '4' } as unknown as Admission;

const vital = (days: number, t: number, pulse: number): VitalSigns => ({
  id: `v${days}`, patientId: 'p1', temperature: t, pulse, respiratoryRate: 18, bloodPressureSystolic: 120, bloodPressureDiastolic: 80, oxygenSaturation: 97, recordedBy: 'u1', recordedAt: new Date(ago(days)),
} as unknown as VitalSigns);

const blocksOf = (slides: Slide[], kind: string) => slides.flatMap(s => s.blocks).filter(b => b.kind === kind);

describe('vital-sign trends', () => {
  const readings = [vital(9, 37, 80), vital(4, 38.4, 104), vital(2, 37.8, 96), vital(1, 37.1, 84)];

  it('on the ward, starts at the admission: an earlier reading is left out', () => {
    const slides = vitalsSlides(readings, vitalsSince('ward', admission.admissionDate, NOW), NOW, 'since admission');
    expect(slides.map(s => s.id)).toEqual(['vitals-trends', 'vitals-table']);
    expect(slides[0].subtitle).toContain('3 readings');
    const charts = blocksOf(slides, 'chart');
    expect(charts.map(c => c.kind === 'chart' && c.heading)).toEqual(['Temperature', 'Pulse and breathing rate', 'Blood pressure', 'Oxygen saturation']);
    const temp = charts[0].kind === 'chart' ? charts[0].series[0].points.map(p => p.v) : [];
    expect(temp).toEqual([38.4, 37.8, 37.1]);
    const table = slides[1].blocks[0];
    expect(table.kind === 'table' && table.rows[0][1]).toBe('37.1 °C');
  });

  it(`in home care, goes back ${HOME_CARE_VITALS_DAYS} days`, () => {
    const since = vitalsSince('home_care', undefined, NOW);
    expect(NOW.getTime() - since).toBe(HOME_CARE_VITALS_DAYS * DAY);
    const slides = vitalsSlides([...readings, vital(20, 36.9, 70)], since, NOW, 'in the last 14 days');
    expect(slides[0].subtitle).toContain('4 readings');
  });

  it('one reading: a table, no graph', () => {
    const slides = vitalsSlides([vital(1, 37, 80)], 0, NOW, '');
    expect(slides.map(s => s.id)).toEqual(['vitals-table']);
  });
});

describe('laboratory results', () => {
  const inv = (days: number, hb: number, extra: Investigation['results'] = []): Investigation => ({
    id: `i${days}`, patientId: 'p1', hospitalId: 'h1', type: 'fbc', category: 'haematology', priority: 'routine', status: 'completed',
    requestedBy: 'u1', requestedAt: new Date(ago(days)), completedAt: new Date(ago(days)),
    results: [{ parameter: 'Haemoglobin', value: hb, unit: 'g/dL' }, { parameter: 'Sodium', value: 139, unit: 'mmol/L' }, ...extra],
  } as unknown as Investigation);
  const invs = [inv(10, 10.2), inv(5, 9.1), inv(1, 7.9, [{ parameter: 'CD4 count', value: 350, unit: 'cells/uL' }])];

  it('lists the latest value of each test, abnormal first, with its range and pattern', () => {
    const slides = labSlides(invs, [], { sex: 'female', now: NOW, hiv: true });
    expect(slides[0].id).toBe('labs');
    const t = slides[0].blocks[0];
    if (t.kind !== 'table') throw new Error('table expected');
    expect(t.head).toEqual(['Test', 'Latest', 'Flag', 'Normal', 'Date', 'Pattern']);
    const hb = t.rows.find(r => /haemoglobin|hemoglobin/i.test(r[0]))!;
    expect(hb[1]).toBe('7.9 g/dL');
    expect(hb[2]).toMatch(/LOW/);
    expect(hb[5]).toContain('−1.2 since');
    expect(hb[5]).toContain('falling over the last 3');
    expect(t.rows.indexOf(hb)).toBeLessThan(t.rows.findIndex(r => /sodium/i.test(r[0])));
  });

  it('draws a graph for each repeated test, with the normal range as a band', () => {
    const slides = labSlides(invs, [], { sex: 'female', now: NOW, hiv: true });
    const trends = slides.find(s => s.id === 'labs-trends')!;
    const hb = trends.blocks.find(b => b.kind === 'chart' && /haemoglobin|hemoglobin/i.test(b.heading ?? ''));
    expect(hb?.kind === 'chart' && hb.series[0].points.map(p => p.v)).toEqual([10.2, 9.1, 7.9]);
    expect(hb?.kind === 'chart' && hb.band?.low).toBeGreaterThan(0);
  });

  it('the no-HIV copy leaves out HIV tests', () => {
    const text = (hiv: boolean) => JSON.stringify(labSlides(invs, [], { now: NOW, hiv }));
    expect(text(true)).toMatch(/CD4/i);
    expect(text(false)).not.toMatch(/CD4/i);
  });
});

describe('photographs (staff only, consent first)', () => {
  const photo = (i: number, consent = true): PatientPhoto => ({
    id: `ph${i}`, patientId: 'p1', takenAt: ago(i), kind: 'clinical', bodySite: 'Right leg', consentForPhotography: consent,
    dataUrl: PNG, thumbDataUrl: PNG, authorId: 'u1', createdAt: ago(i), updatedAt: ago(i),
  });
  const photos = Array.from({ length: 8 }, (_, i) => photo(i + 1));

  it(`shows the ${CLINICAL_PHOTOS} most recent when consent is known`, () => {
    const [s] = clinicalPhotoSlides(photos, known);
    const b = s.blocks[0];
    expect(b.kind === 'photos' && b.photos.length).toBe(CLINICAL_PHOTOS);
    expect(s.subtitle).toBe('The 6 most recent of 8');
  });

  it('shows no photo without recorded consent, or when it was declined', () => {
    for (const consent of [{ state: 'unknown' } as const, { state: 'declined', declinedAt: ago(1), source: 'photo' } as const, null]) {
      const [s] = clinicalPhotoSlides(photos, consent);
      expect(blocksOf([s], 'photos')).toHaveLength(0);
      expect(s.blocks[0].kind === 'callout' && s.blocks[0].text).toContain('not shown');
    }
  });

  it('a photo saved without consent is never shown', () => {
    expect(clinicalPhotoSlides([photo(1, false)], known)).toEqual([]);
  });
});

describe('wound monitoring', () => {
  const wound = { id: 'w1', patientId: 'p1', label: 'Leg ulcer', bodySide: 'Right', anatomicalLocation: 'leg', status: 'active' } as MonitoredWound;
  const a = (days: number, area: number, withPhoto = true): WoundAssessment => ({
    id: `wa${days}`, woundId: 'w1', patientId: 'p1', assessedAt: ago(days), areaCm2: area, granulationPct: 60, sloughPct: 40,
    exudateAmount: 'moderate', painLevel: 3, infectionSigns: [],
    photos: withPhoto ? [{ id: `f${days}`, imageData: PNG, takenAt: ago(days), consentForPhotography: true }] : [],
    createdAt: ago(days), updatedAt: ago(days),
  } as unknown as WoundAssessment);
  const list = [a(21, 20), a(14, 17), a(7, 14, false), a(1, 12)];

  it('gives the healing status, an area graph, recent assessments and the first and latest photos', () => {
    const slides = woundMonitorSlides([wound], list, known);
    expect(slides.map(s => s.id)).toEqual(['wm-w1', 'wm-w1-table', 'wm-w1-photos']);
    const kv = slides[0].blocks[0];
    expect(kv.kind === 'kv' && Object.fromEntries(kv.rows)['Healing status']).toBe('Improving');
    expect(kv.kind === 'kv' && Object.fromEntries(kv.rows).Change).toBe('smaller by 40%');
    expect(blocksOf(slides, 'chart')).toHaveLength(1);
    const table = slides[1].blocks[0];
    expect(table.kind === 'table' && table.rows[0][1]).toBe('12');
    const ph = slides[2].blocks[0];
    expect(ph.kind === 'photos' && ph.photos.map(p => p.caption.split(' · ')[0])).toEqual(['First', 'Latest']);
  });

  it('healed wounds are left out; photos wait for consent', () => {
    expect(woundMonitorSlides([{ ...wound, status: 'healed' }], list, known)).toEqual([]);
    const slides = woundMonitorSlides([wound], list, { state: 'unknown' });
    expect(blocksOf(slides, 'photos')).toHaveLength(0);
  });
});

describe("doctors' and MDT reviews", () => {
  const mdt = {
    id: 'm1', patientId: 'p1', specialty: 'Endocrinology', mdtDoctorName: 'Dr Fictional Endo', mdtDoctorDesignation: 'Consultant',
    reviewedAt: ago(2), setting: 'ward', reason: 'Glucose control', findings: 'Glucose 14-18 mmol/L', impression: 'Poorly controlled type 2 diabetes',
    diagnoses: [], recommendations: [{ id: 'r1', text: 'Start basal insulin' }, { id: 'r2', text: 'HbA1c', decision: { decision: 'accepted', by: 'u1' } }],
    investigations: [], prescriptions: [{ id: 'x1', action: 'start', drug: 'Insulin glargine', dose: '10 units', frequency: 'nocte' }], followUp: 'Review in 3 days',
    inputMode: 'typed', harmonisationStatus: 'pending', harmonisation: { status: 'pending', proposedAt: ago(2), lines: [], flags: [], basis: { allergies: [] } },
    authorId: 'u1', createdAt: ago(2), updatedAt: ago(2),
  } as unknown as MdtEntry;
  const enc = (days: number) => ({
    id: `e${days}`, patientId: 'p1', hospitalId: 'h1', type: 'follow_up', status: 'completed', chiefComplaint: 'Leg ulcer review',
    diagnosis: [{ id: 'd', description: 'Venous leg ulcer', type: 'primary', status: 'confirmed' }], treatmentPlan: 'Continue compression; debride on Friday',
    attendingClinician: 'u9', startedAt: new Date(ago(days)), createdAt: new Date(ago(days)), updatedAt: new Date(ago(days)),
  } as unknown as ClinicalEncounter);
  const problems = [{ id: 'pr1', label: 'Leg ulcer' }] as ClinicalProblem[];
  const note = (role: string, days: number, text: string) => ({
    id: `n${role}${days}`, patientId: 'p1', problemId: 'pr1', at: ago(days), kind: 'review', note: text, authorId: 'u', authorName: `${role} Fictional`, authorRole: role, roundId: 'r', createdAt: ago(days), updatedAt: ago(days),
  } as ProblemProgressEntry);
  const input = {
    mdt: [mdt], encounters: [enc(1), enc(30)], problems, names: { u9: 'Dr Fictional Surgeon' }, since: new Date(ago(5)).getTime(), hiv: true,
    progress: [note('consultant', 1.5, 'Slough reducing'), note('nurse', 1, 'Dressing changed')],
  };

  it('lists every review since admission, newest first, in the doctors’ own words', () => {
    const slides = reviewSlides(input);
    const list = slides[0].blocks[0];
    if (list.kind !== 'table') throw new Error('table expected');
    expect(list.rows.map(r => r[2])).toEqual([encounterTypeLabel('follow_up'), 'Ward round', 'MDT: Endocrinology']);
    expect(list.rows.map(r => r[1])).toEqual(['Dr Fictional Surgeon', 'consultant Fictional', 'Dr Fictional Endo, Consultant']);
    expect(JSON.stringify(slides)).not.toContain('Dressing changed');
    expect(JSON.stringify(slides)).toContain('Slough reducing');
    expect(slides.filter(s => s.id.startsWith('enc-')).map(s => s.id)).toEqual(['enc-e1']);
    expect(slides.find(s => s.id === 'enc-e1')?.subtitle).toContain('Dr Fictional Surgeon');
  });

  it('brings together the MDT advice still to action and the harmonisation awaiting approval', () => {
    const open = reviewSlides(input).find(s => s.id === 'reviews-open')!;
    expect(JSON.stringify(open.blocks)).toContain('Endocrinology: Start basal insulin');
    expect(JSON.stringify(open.blocks)).not.toContain('HbA1c');
    expect(open.blocks.some(b => b.kind === 'callout' && /waiting for a doctor to approve/.test(b.text))).toBe(true);
    const entry = reviewSlides(input).find(s => s.id === 'mdt-m1')!;
    expect(JSON.stringify(entry.blocks)).toContain('Start basal insulin [to action]');
    expect(JSON.stringify(entry.blocks)).toContain('HbA1c [accepted]');
    expect(JSON.stringify(entry.blocks)).toContain('start: Insulin glargine');
  });

  it('nothing to show: no slides', () => {
    expect(reviewSlides({ ...input, mdt: [], encounters: [], progress: [] })).toEqual([]);
  });
});

describe('the whole deck, the team-link copy and the PowerPoint', () => {
  const data: BriefingData = {
    setting: 'ward', patient, admission,
    vitals: [vital(3, 37.5, 90), vital(1, 37, 82)],
    photos: [{ id: 'ph', patientId: 'p1', takenAt: ago(1), kind: 'clinical', consentForPhotography: true, dataUrl: PNG, thumbDataUrl: PNG, authorId: 'u1', createdAt: ago(1), updatedAt: ago(1) }],
    photoConsent: known,
  };

  it('the slideshow has the graphs and the photo', () => {
    const b = buildBriefing(data, NOW);
    expect(b.slides.map(s => s.id)).toEqual(expect.arrayContaining(['vitals-trends', 'vitals-table', 'photos-clinical']));
    expect(blocksOf(b.slides, 'photos')).toHaveLength(1);
  });

  it('the team-link copy keeps the graphs but never carries a photo', () => {
    const b = buildBriefing(data, NOW);
    const stored = JSON.stringify(toStored(b));
    expect(stored).not.toContain('data:image');
    expect(stored).toContain('shown only to signed-in staff');
    const back = fromStored(JSON.parse(stored))!;
    expect(blocksOf(back.slides, 'chart').length).toBeGreaterThan(0);
    // A photo block arriving over the network is dropped.
    const forged = JSON.parse(stored);
    forged.slides[0].blocks.push({ kind: 'photos', photos: [{ src: PNG, caption: 'x' }] });
    expect(blocksOf(fromStored(forged)!.slides, 'photos')).toHaveLength(0);
    for (const r of briefingRows(data, NOW)) expect(JSON.stringify(r.deck)).not.toContain('data:image');
    expect(withoutPhotos(withoutPhotos(b))).toEqual(withoutPhotos(b));
  });

  it('the PowerPoint has native charts and the photo', async () => {
    const pptx = await buildPptx(buildBriefing(data, NOW));
    const zip = await JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
    const names = Object.keys(zip.files);
    expect(names.some(n => /ppt\/charts\/chart\d+\.xml$/.test(n))).toBe(true);
    expect(names.some(n => /ppt\/media\/image.*\.png$/.test(n))).toBe(true);
  });
});
