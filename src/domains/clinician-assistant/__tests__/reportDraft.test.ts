/**
 * Report pages added to "Scan diagnostic reports" survive a reload (16 Dec
 * 2026): kept on the device as they are added, the address marked, and the
 * assistant page reopening the panel for that patient. Fictional data only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { dataUrlToFile, draftToFiles, nameKey, reportDraftKey, toDraftPage } from '../services/reportDraft';

const root = resolve(__dirname, '../../../..');
const src = (p: string) => readFileSync(join(root, p), 'utf8');

describe('report page drafts', () => {
  it('one draft per patient, apart from the other scanners', () => {
    expect(reportDraftKey('pt-1')).toBe('reports:pt-1');
  });

  it('a stored page comes back as the same file: bytes, type and name', async () => {
    const f = dataUrlToFile('data:image/jpeg;base64,/9j/AAEC', 'fbc.jpg')!;
    expect(f.name).toBe('fbc.jpg');
    expect(f.type).toBe('image/jpeg');
    expect([...new Uint8Array(await f.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02]);
    const pdf = dataUrlToFile('data:application/pdf;base64,JVBERi0=', 'abg.pdf')!;
    expect(pdf.type).toBe('application/pdf');
    expect(await pdf.text()).toBe('%PDF-');
  });

  it('keeps the order and names, and drops anything that is not a stored page', () => {
    const pages = [
      toDraftPage('a', 'data:image/png;base64,iVBORw==', 4),
      toDraftPage('b', 'https://example.test/x.png', 4),
      toDraftPage('c', 'data:application/pdf;base64,JVBERi0=', 5),
    ];
    const files = draftToFiles(pages, { [nameKey('a')]: 'culture.png', [nameKey('c')]: 'u-and-e.pdf' });
    expect(files.map(f => [f.id, f.file.name])).toEqual([['a', 'culture.png'], ['c', 'u-and-e.pdf']]);
  });

  it('a page with no stored name still gets one', () => {
    expect(draftToFiles([toDraftPage('a', 'data:image/png;base64,iVBORw==', 4)], {})[0].file.name).toBe('page-1');
  });
});

describe('wiring', () => {
  const panel = src('src/domains/clinician-assistant/components/ScanReportsPanel.tsx');
  const page = src('src/domains/clinician-assistant/pages/ClinicianAssistantPage.tsx');

  it('the panel saves pages as they are added and marks the address', () => {
    expect(panel).toMatch(/await savePageDraft\(draftKey, pages, meta\)/);
    expect(panel).toMatch(/next\.set\(SCAN_DRAFT_PARAM, want\)/);
    expect(panel).toMatch(/loadPageDraft\(draftKey\)/);
  });

  it('the draft is dropped once the pages are read, and closing asks first', () => {
    expect(panel).toMatch(/setResult\(r\);[\s\S]{0,200}setQueue\(\[\]\);/);
    expect(panel).toMatch(/onClick=\{close\} aria-label="Close the scan panel"/);
    expect(panel).toMatch(/window\.confirm\(`Discard the/);
    expect(panel).toMatch(/clearPageDraft\(draftKey\)/);
  });

  it('the assistant page reopens the scan panel from ?scanDraft=', () => {
    expect(page).toMatch(/searchParams\.get\(SCAN_DRAFT_PARAM\)/);
    expect(page).toMatch(/choosePatient\(row\)\.then\(\(\) => \{ setMode\('scan'\)/);
  });
});
