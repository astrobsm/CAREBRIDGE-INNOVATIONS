import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { libraryFrom } from '../photoLibrary';

// Fictional records only.
const IMG = (n: number) => `data:image/jpeg;base64,${'A'.repeat(300)}${n}`;

describe('the patient photo library for wound assessments', () => {
  const lib = libraryFrom({
    photos: [
      { id: 'c1', kind: 'clinical', dataUrl: IMG(1), bodySite: 'Right leg', takenAt: '2026-12-20T10:00:00Z' },
      { id: 'd1', kind: 'document', dataUrl: IMG(2), caption: 'Referral letter', takenAt: '2026-12-18T10:00:00Z' },
      { id: 'o1', kind: 'other', thumbDataUrl: IMG(3), takenAt: '2026-12-22T10:00:00Z' },
      { id: 'dup', kind: 'wound', dataUrl: IMG(1), takenAt: '2026-12-20T10:00:00Z' },
      { id: 'none', kind: 'clinical', dataUrl: '' },
    ],
    assessments: [{ id: 'a1', assessedAt: '2026-12-19T09:00:00Z', photos: [{ id: 'ph', imageData: IMG(4) }, { id: 'up', url: 'https://example.test/w.jpg' }] }],
    encounters: [{ id: 'e1', startedAt: '2026-12-17T09:00:00Z', clinicalPhotos: [{ id: 'cp', imageData: IMG(5), bodyLocation: 'Thigh', capturedAt: '2026-12-17T09:05:00Z' }] }],
    visitPhotos: [{ id: 'v1', data: 'B'.repeat(300), mime: 'image/png', caption: 'Dressing', memberName: 'Nurse Test', takenAt: '2026-12-21T10:00:00Z' }],
  });

  it('gathers clinical, document, other, wound assessment, consultation and home visit photos, newest first', () => {
    expect(lib.map(p => p.source)).toEqual(['other', 'home_visit', 'clinical', 'assessment', 'assessment', 'document', 'consultation']);
    expect(lib.map(p => p.at)).toEqual([...lib.map(p => p.at)].sort((a, b) => b - a));
  });
  it('lists the same image once and skips empty ones', () => {
    expect(lib.filter(p => p.src === IMG(1))).toHaveLength(1);
    expect(lib.some(p => p.key === 'patientPhotos:none')).toBe(false);
  });
  it('turns a stored home visit photo into an image the browser can show', () => {
    expect(lib.find(p => p.source === 'home_visit')!.src.startsWith('data:image/png;base64,')).toBe(true);
  });
  it('the wound monitor offers the patient\'s photos on both photo buttons and in the guided capture', () => {
    const page = readFileSync(join(__dirname, '../pages/WoundProgressMonitorPage.tsx'), 'utf8');
    const uses = page.split('<PhotoSourceButtons').slice(1);
    expect(uses).toHaveLength(2);
    for (const u of uses) expect(u.slice(0, 400)).toContain('loadPatientPhotos={loadPatientPhotoLibrary}');
    expect(page).toMatch(/<CalibratedWoundCapture[\s\S]{0,200}loadPatientPhotos=\{loadPatientPhotoLibrary\}/);
    const guided = readFileSync(join(__dirname, '../components/CalibratedWoundCapture.tsx'), 'utf8');
    expect(guided).toContain('data-testid="guided-photo-from-patient"');
  });
});
