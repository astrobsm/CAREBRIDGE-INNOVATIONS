/**
 * The report pages picked in "Scan diagnostic reports" but not yet read, kept
 * on this device as they are added (16 Dec 2026). A phone short of memory may
 * reload the app while the camera is open; the pages then come back instead
 * of being lost. Pages are kept as they were picked (a photo or a PDF), never
 * recompressed, so what is read later is what was taken.
 *
 * Stored in the same device-only draft store as the other scanners
 * (results/slipTrayDraft), under "reports:<patientId>".
 */
import type { CapturedPhoto } from '../../photos/photoService';
import type { PageDraftMeta } from '../../results/slipTrayDraft';

export const reportDraftKey = (patientId: string) => `reports:${patientId}`;

/** One picked page with the id its stored copy is kept under. */
export interface DraftFile { id: string; file: File }

/** A page as the draft store keeps it; the file name travels in the meta. */
export function toDraftPage(id: string, dataUrl: string, bytes: number): CapturedPhoto {
  return { id, dataUrl, thumbDataUrl: '', width: 0, height: 0, bytes };
}

export const nameKey = (id: string) => `name:${id}`;

/** The stored pages back into files, in the order they were picked. Pure. */
export function draftToFiles(pages: CapturedPhoto[], meta: PageDraftMeta): DraftFile[] {
  const out: DraftFile[] = [];
  for (const p of pages) {
    const file = dataUrlToFile(p.dataUrl, meta[nameKey(p.id)] || `page-${out.length + 1}`);
    if (file) out.push({ id: p.id, file });
  }
  return out;
}

/** A data URL back into a File, or null when it is not one. */
export function dataUrlToFile(dataUrl: string, name: string): File | null {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) return null;
  const type = m[1] || 'application/octet-stream';
  try {
    const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new File([bytes], name, { type });
  } catch {
    return null;
  }
}
