/**
 * The shared documents reader and the picker's selection. Fictional patients
 * and documents only.
 */
import { describe, expect, it } from 'vitest';
import {
  buildPatientDocuments, filterPatientDocuments, scannedPreview, selectedDocuments, toggleSelection,
  INVESTIGATION_KINDS, PHOTO_DOCUMENT_KINDS,
} from '../documents';
import type { ScannedDocument } from '../../../types';
import type { PatientPhoto } from '../../photos/records';

const PDF = 'data:application/pdf;base64,JVBERi0xLjQK';
const IMG = 'data:image/jpeg;base64,/9j/AAAA';

const scanned = (id: string, o: Partial<ScannedDocument> = {}): ScannedDocument => ({
  id, patientId: 'pt-ada', documentType: 'lab_result', title: `Doc ${id}`, pages: [], fullText: '', extractedFields: [],
  createdBy: 'u1', createdAt: new Date('2026-12-01T09:00:00Z'), updatedAt: new Date('2026-12-01T09:00:00Z'), ...o,
});

const photo = (id: string, o: Partial<PatientPhoto> = {}): PatientPhoto => ({
  id, patientId: 'pt-ada', takenAt: '2026-12-02T10:00:00Z', kind: 'clinical', consentForPhotography: true,
  dataUrl: IMG, thumbDataUrl: `${IMG}thumb`, authorId: 'u1', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z', ...o,
});

describe('buildPatientDocuments: one list, by patient', () => {
  const src = {
    scanned: [
      scanned('ward', { wardRoundId: 'wr-1', title: 'FBC from ward round', fullText: 'Haemoglobin 11.2 g/dL' }),
      scanned('surg', { encounterId: 'sx-1', title: 'Chest X-ray report', documentType: 'radiology_report', createdAt: new Date('2026-11-20T09:00:00Z') }),
      scanned('consent-old', {
        encounterId: 'sx-1', documentType: 'consent_form', title: 'Signed consent [withdrawn]',
        extractedFields: [{ key: 'surgeryAttachment', label: 'Surgery attachment', value: 'consent_withdrawn' }],
      }),
    ],
    photos: [photo('ph-1'), photo('slip-1', { kind: 'lab_slip', investigationId: 'inv-9', takenAt: '2026-11-30T08:00:00Z' })],
    encounters: [{ id: 'enc-1', createdAt: new Date('2026-11-15T08:00:00Z'), clinicalPhotos: [{ id: 'cp-1', imageData: IMG, description: 'Scar, left cheek', capturedAt: new Date('2026-11-15T08:05:00Z') }] }],
    surgeryIds: ['sx-1'],
    attached: [{ ref: 'photo:ph-1', role: 'clinical_photo' as const, at: '2026-12-03T00:00:00Z' }],
  };

  it('finds a report scanned on a ward round, not only the ones stored under the surgery', () => {
    const docs = buildPatientDocuments(src, { surgeryId: 'sx-1' });
    const ward = docs.find(d => d.id === 'ward')!;
    expect(ward).toMatchObject({ source: 'scanned', kind: 'lab_result', module: 'Ward round', linkedToSurgery: false, group: 'investigations' });
    expect(docs.find(d => d.id === 'surg')).toMatchObject({ module: 'Surgery', linkedToSurgery: true, linkVia: 'stored' });
  });

  it('merges patient photos and encounter photos, and marks attached items', () => {
    const docs = buildPatientDocuments(src, { surgeryId: 'sx-1' });
    expect(docs.find(d => d.ref === 'photo:ph-1')).toMatchObject({ linkedToSurgery: true, linkVia: 'attached', kind: 'clinical' });
    expect(docs.find(d => d.ref === 'photo:slip-1')).toMatchObject({ kind: 'lab_slip', module: 'Results (lab slip)', investigationId: 'inv-9' });
    expect(docs.find(d => d.ref === 'encounter_photo:enc-1:cp-1')).toMatchObject({ module: 'Clinical encounter', title: 'Scar, left cheek' });
  });

  it('linked items come first, then the newest; withdrawn attachments are left out', () => {
    const docs = buildPatientDocuments(src, { surgeryId: 'sx-1' });
    expect(docs.slice(0, 2).every(d => d.linkedToSurgery)).toBe(true);
    expect(docs.some(d => d.id === 'consent-old')).toBe(false);
    expect(buildPatientDocuments(src, { includeWithdrawn: true }).some(d => d.id === 'consent-old')).toBe(true);
  });

  it('filters by kind and by date', () => {
    expect(buildPatientDocuments(src, { kinds: INVESTIGATION_KINDS }).map(d => d.id).sort()).toEqual(['slip-1', 'surg', 'ward']);
    expect(buildPatientDocuments(src, { kinds: PHOTO_DOCUMENT_KINDS }).map(d => d.id).sort()).toEqual(['cp-1', 'ph-1']);
    expect(buildPatientDocuments(src, { since: '2026-12-01T00:00:00Z' }).map(d => d.id).sort()).toEqual(['ph-1', 'ward']);
  });
});

describe('previews on any device', () => {
  it('uses the page image on the device that scanned it', () => {
    expect(scannedPreview({ pages: [{ id: 'p', imageDataUrl: IMG, ocrText: '', confidence: 0 }], pdfDataUrl: PDF })).toEqual({ type: 'image', src: IMG, thumb: IMG });
  });

  it('falls back to the synced PDF when the pages are absent (they never sync)', () => {
    expect(scannedPreview({ pages: [], pdfDataUrl: PDF })).toEqual({ type: 'pdf', src: PDF });
    expect(scannedPreview({ pages: undefined as never, pdfDataUrl: PDF })).toEqual({ type: 'pdf', src: PDF });
    const fromCloud = buildPatientDocuments({ scanned: [scanned('cloud', { pages: undefined as never, pdfDataUrl: PDF })] });
    expect(fromCloud[0].preview).toEqual({ type: 'pdf', src: PDF });
  });

  it('says so when there is neither', () => {
    expect(scannedPreview({ pages: [], pdfDataUrl: undefined })).toEqual({ type: 'none' });
  });
});

describe('picker search and selection', () => {
  const docs = buildPatientDocuments({
    scanned: [scanned('a', { title: 'Electrolytes', fullText: 'Potassium 3.1', wardRoundId: 'wr' }), scanned('b', { title: 'ECG', documentType: 'ecg', createdAt: new Date('2026-10-01T00:00:00Z') })],
    photos: [photo('c')],
  });

  it('searches the title, the module and the report text; filters by group and date', () => {
    expect(filterPatientDocuments(docs, { text: 'potassium' }).map(d => d.id)).toEqual(['a']);
    expect(filterPatientDocuments(docs, { text: 'ward round' }).map(d => d.id)).toEqual(['a']);
    expect(filterPatientDocuments(docs, { group: 'photos' }).map(d => d.id)).toEqual(['c']);
    expect(filterPatientDocuments(docs, { from: '2026-11-01' }).map(d => d.id).sort()).toEqual(['a', 'c']);
    expect(filterPatientDocuments(docs, { to: '2026-10-01' }).map(d => d.id)).toEqual(['b']);
  });

  it('maps taps to the picked documents, in the order picked; single mode keeps one', () => {
    let sel: string[] = [];
    sel = toggleSelection(sel, 'scanned:b', true);
    sel = toggleSelection(sel, 'photo:c', true);
    expect(selectedDocuments(docs, sel).map(d => d.id)).toEqual(['b', 'c']);
    sel = toggleSelection(sel, 'scanned:b', true);
    expect(selectedDocuments(docs, sel).map(d => d.id)).toEqual(['c']);
    expect(toggleSelection(['photo:c'], 'scanned:a', false)).toEqual(['scanned:a']);
    expect(selectedDocuments(docs, ['gone', 'scanned:a']).map(d => d.id)).toEqual(['a']);
  });
});
