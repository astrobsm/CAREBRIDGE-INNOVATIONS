/**
 * Step 6 uploads are stored (and survive a reload / reach another device),
 * picked documents are attached without copying, and readiness finds a
 * report by PATIENT. Fictional patients and documents only.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const store = vi.hoisted(() => ({ scannedDocuments: new Map<string, any>(), surgeries: new Map<string, any>() }));

vi.mock('../../../database', () => {
  const table = (m: Map<string, any>) => ({
    get: async (id: string) => structuredClone(m.get(id)),
    add: async (r: any) => { if (m.has(r.id)) throw new Error('exists'); m.set(r.id, structuredClone(r)); return r.id; },
    put: async (r: any) => { m.set(r.id, structuredClone(r)); return r.id; },
    update: async (id: string, patch: any) => { m.set(id, { ...m.get(id), ...structuredClone(patch) }); return 1; },
    where: (field: string) => ({
      equals: (v: string) => ({ toArray: async () => [...m.values()].filter(x => x[field] === v).map(x => structuredClone(x)) }),
    }),
  });
  return { db: { scannedDocuments: table(store.scannedDocuments), surgeries: table(store.surgeries) } };
});
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn() }));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock('../preop/preopPackageService', () => ({
  buildPreopPackage: vi.fn(async (id: string) => {
    const s = { ...store.surgeries.get(id), preopPackage: { schema: 1, sections: [], consents: [] } };
    store.surgeries.set(id, s);
    return { surgery: structuredClone(s), pending: false, created: true };
  }),
}));

import { syncRecord } from '../../../services/cloudSyncService';
import {
  attachDocumentsToSurgery, detachDocumentFromSurgery, mergeAttachedRefs, storeInvestigationUpload, withdrawInvestigationUpload, MAX_UPLOAD_PDF_BYTES,
} from '../services/surgeryDocuments';
import { buildPatientDocuments, type PatientDocument } from '../../patient-record/documents';
import { surgicalReadiness } from '../journey/readiness';
import { reportsOnFile, documentNamesTest } from '../journey/documentEvidence';
import type { Investigation, Surgery, User } from '../../../types';

const USER = { id: 'u-surgeon', firstName: 'Ngozi', lastName: 'Example', hospitalId: 'h1', role: 'surgeon' } as unknown as User;
const SURGERY = { id: 'sx-1', patientId: 'pt-obi', hospitalId: 'h1', procedureName: 'Excision of keloid' };
const IMG = 'data:image/jpeg;base64,/9j/AAAA';
const PDF = 'data:application/pdf;base64,JVBERi0xLjQK';

/** What the cloud keeps of a scanned_documents row: everything but `pages` (cloudSyncService). */
const throughCloud = (r: any) => { const { pages: _pages, ...rest } = r; return rest; };

beforeEach(() => {
  store.scannedDocuments.clear();
  store.surgeries.clear();
  store.surgeries.set('sx-1', { ...SURGERY, createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z') });
  vi.mocked(syncRecord).mockClear();
});

describe('new investigation uploads are stored', () => {
  it('an image is compressed, wrapped in a PDF, stored under the surgery and synced', async () => {
    const compress = vi.fn(async () => 'data:image/jpeg;base64,SMALL');
    const toPdf = vi.fn(async () => PDF);
    const doc = await storeInvestigationUpload({ surgery: SURGERY, patientName: 'Obi Example', file: { name: 'fbc.jpg', data: IMG }, user: USER, compress, toPdf });
    expect(compress).toHaveBeenCalledWith(IMG);
    const saved = store.scannedDocuments.get(doc.id);
    expect(saved).toMatchObject({ patientId: 'pt-obi', encounterId: 'sx-1', documentType: 'lab_result', pdfDataUrl: PDF });
    expect(saved.pages[0].imageDataUrl).toBe('data:image/jpeg;base64,SMALL');
    expect(syncRecord).toHaveBeenCalledWith('scannedDocuments', expect.objectContaining({ id: doc.id }));
  });

  it('survives a reload on another device: without the pages it still lists, linked, with the PDF as its preview', async () => {
    const doc = await storeInvestigationUpload({ surgery: SURGERY, file: { name: 'fbc.jpg', data: IMG }, user: USER, compress: async s => s, toPdf: async () => PDF });
    const other = buildPatientDocuments({ scanned: [throughCloud(store.scannedDocuments.get(doc.id))] }, { surgeryId: 'sx-1' });
    expect(other).toHaveLength(1);
    expect(other[0]).toMatchObject({ linkedToSurgery: true, linkVia: 'stored', module: 'Surgery · uploads', preview: { type: 'pdf', src: PDF } });
  });

  it('a PDF is stored as is; an oversized PDF or another file type is refused', async () => {
    const doc = await storeInvestigationUpload({ surgery: SURGERY, file: { name: 'xray.pdf', data: PDF }, user: USER });
    expect(store.scannedDocuments.get(doc.id)).toMatchObject({ pdfDataUrl: PDF, pages: [] });
    const big = `data:application/pdf;base64,${'A'.repeat(Math.ceil((MAX_UPLOAD_PDF_BYTES + 10) * 4 / 3))}`;
    await expect(storeInvestigationUpload({ surgery: SURGERY, file: { name: 'big.pdf', data: big }, user: USER })).rejects.toThrow(/larger than/);
    await expect(storeInvestigationUpload({ surgery: SURGERY, file: { name: 'a.txt', data: 'data:text/plain;base64,aGk=' }, user: USER })).rejects.toThrow(/Only images and PDF/);
  });

  it('a wrong upload is withdrawn: kept, re-labelled, no longer listed', async () => {
    const doc = await storeInvestigationUpload({ surgery: SURGERY, file: { name: 'x.pdf', data: PDF }, user: USER });
    await withdrawInvestigationUpload(doc.id);
    expect(store.scannedDocuments.get(doc.id).title).toMatch(/\[withdrawn\]$/);
    expect(buildPatientDocuments({ scanned: [...store.scannedDocuments.values()] }, { surgeryId: 'sx-1' })).toHaveLength(0);
  });
});

describe('attaching existing documents (the picker)', () => {
  const picked = (ref: string, o: Partial<PatientDocument> = {}) => ({ ref, patientId: 'pt-obi', ...o }) as PatientDocument;

  it('merges without duplicates and skips what is already stored under the surgery', () => {
    const { list, added } = mergeAttachedRefs(
      [{ ref: 'photo:a', role: 'clinical_photo', at: '2026-12-01T00:00:00Z' }],
      [picked('photo:a'), picked('scanned:w'), picked('scanned:w'), picked('scanned:s', { linkVia: 'stored' })],
      'investigation', { id: 'u1', name: 'Dr Example' }, '2026-12-07T10:00:00Z',
    );
    expect(list.map(r => r.ref)).toEqual(['photo:a', 'scanned:w']);
    expect(added).toEqual([{ ref: 'scanned:w', role: 'investigation', at: '2026-12-07T10:00:00Z', by: 'u1', byName: 'Dr Example' }]);
  });

  it('stores the references on the surgery\'s pre-op package (built when missing), and detaching removes only the reference', async () => {
    expect(await attachDocumentsToSurgery('sx-1', [picked('scanned:ward-fbc')], 'investigation', USER)).toBe(1);
    expect(store.surgeries.get('sx-1').preopPackage.attachedDocuments).toEqual([
      expect.objectContaining({ ref: 'scanned:ward-fbc', role: 'investigation', by: 'u-surgeon' }),
    ]);
    expect(await attachDocumentsToSurgery('sx-1', [picked('scanned:ward-fbc')], 'investigation', USER)).toBe(0);
    await detachDocumentFromSurgery('sx-1', 'scanned:ward-fbc');
    expect(store.surgeries.get('sx-1').preopPackage.attachedDocuments).toEqual([]);
  });

  it('refuses another patient\'s document', async () => {
    await expect(attachDocumentsToSurgery('sx-1', [picked('scanned:x', { patientId: 'pt-someone-else' })], 'investigation', USER)).rejects.toThrow(/another patient/);
  });
});

describe('readiness finds the report by patient', () => {
  const surgery = { ...SURGERY, type: 'elective', category: 'minor', status: 'incomplete_preparation', surgeon: 'Dr Example',
    preOperativeAssessment: { asaScore: 1, npoStatus: true, consentSigned: false, bloodTyped: false, investigations: [], riskFactors: [] },
    scheduledDate: new Date('2026-12-10T08:00:00Z'), createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'),
  } as unknown as Surgery;
  const fbc = { id: 'inv-fbc', patientId: 'pt-obi', hospitalId: 'h1', type: 'full_blood_count', typeName: 'Full blood count', category: 'haematology',
    priority: 'routine', status: 'requested', requestedBy: 'u1', requestedAt: new Date('2026-12-01T09:00:00Z'), createdAt: new Date('2026-12-01T09:00:00Z'), updatedAt: new Date('2026-12-01T09:00:00Z'),
  } as unknown as Investigation;
  const wardReport = (o: Record<string, unknown> = {}) => buildPatientDocuments({
    scanned: [{ id: 'ward-fbc', patientId: 'pt-obi', wardRoundId: 'wr-3', documentType: 'lab_result', title: 'Lab report', pages: [],
      fullText: 'FBC  Hb 11.4 g/dL  WBC 6.1', extractedFields: [], createdBy: 'u2', createdAt: new Date('2026-12-03T10:00:00Z'), updatedAt: new Date('2026-12-03T10:00:00Z'), ...o } as never],
  }, { surgeryId: surgery.id });
  const item = (docs: PatientDocument[]) => surgicalReadiness({ surgery, investigations: [fbc], documents: [], preAnaesthetic: [], patientDocuments: docs, stage: 'booking' })
    .items.find(i => i.id === 'investigations')!;

  it('before: with nothing on file the FBC is awaited', () => {
    expect(item([])).toMatchObject({ status: 'missing', detail: 'Awaiting 1 of 1: Full blood count' });
  });

  it('a lab report scanned on a ward round counts, and says where it came from', () => {
    const it2 = item(wardReport());
    expect(it2.status).toBe('warning');
    expect(it2.detail).toContain('Report on file');
    expect(it2.detail).toContain('Ward round');
    expect(it2.detail).toContain('3 Dec 2026');
  });

  it('a report too old for the request, or naming another test, does not count', () => {
    expect(item(wardReport({ createdAt: new Date('2026-11-01T00:00:00Z') })).status).toBe('missing');
    expect(item(wardReport({ fullText: 'Serum lipid profile' })).status).toBe('missing');
  });

  it('a document linked to the surgery counts first', () => {
    const docs = [
      ...wardReport(),
      ...buildPatientDocuments({ scanned: [{ id: 'up', patientId: 'pt-obi', encounterId: 'sx-1', documentType: 'lab_result', title: 'FBC upload', pages: [], fullText: '', extractedFields: [], createdBy: 'u1', createdAt: new Date('2026-12-02T00:00:00Z'), updatedAt: new Date('2026-12-02T00:00:00Z') } as never] }, { surgeryId: 'sx-1' }),
    ];
    expect(reportsOnFile(surgery, [fbc], docs).get('inv-fbc')?.id).toBe('up');
  });

  it('a lab slip photographed for the investigation matches by its link', () => {
    const slip = buildPatientDocuments({ photos: [{ id: 'slip', patientId: 'pt-obi', takenAt: '2026-12-04T00:00:00Z', kind: 'lab_slip', investigationId: 'inv-fbc', consentForPhotography: false, dataUrl: IMG, thumbDataUrl: IMG, authorId: 'u1', createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z' }] });
    expect(reportsOnFile(surgery, [fbc], slip).get('inv-fbc')?.ref).toBe('photo:slip');
  });

  it('names tests by their usual abbreviations', () => {
    expect(documentNamesTest({ title: 'E/U/Cr', text: '', kind: 'lab_result' }, { type: 'renal_function' } as Investigation)).toBe(true);
    expect(documentNamesTest({ title: 'Report', text: 'Chest X-ray: clear', kind: 'radiology_report' }, { type: 'xray' } as Investigation)).toBe(true);
    expect(documentNamesTest({ title: 'Report', text: 'Urinalysis', kind: 'lab_result' }, { type: 'full_blood_count' } as Investigation)).toBe(false);
  });
});

describe('the store chosen for uploads syncs its image field', () => {
  const sync = readFileSync(join(process.cwd(), 'src/services/cloudSyncService.ts'), 'utf8');
  it('scanned_documents excludes only the page images (pdf_data_url syncs)', () => {
    expect(sync).toMatch(/excludedColumnsPerTable\.set\('scanned_documents', new Set\(\['pages'\]\)\)/);
  });
  it('patient_photos has no excluded column', () => {
    expect(sync).not.toMatch(/excludedColumnsPerTable\.set\('patient_photos'/);
  });
});
