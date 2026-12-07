/**
 * Files chosen from the phone → result pages for Claude to read: each photo
 * as it is (compressed like every clinical photo), each PDF page drawn as an
 * image (lab results sent on WhatsApp are often PDFs). pdf.js is loaded only
 * when a PDF is chosen, and runs on the device.
 */
import { capturePhoto, type CapturedPhoto } from '../photos/photoService';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImage = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);

async function pdfPages(file: File, max: number): Promise<File[]> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts: true }).promise;
  const out: File[] = [];
  try {
    for (let i = 1; i <= doc.numPages && out.length < max; i++) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', 0.9));
      page.cleanup();
      if (blob) out.push(new File([blob], `${file.name.replace(/\.pdf$/i, '')}-p${i}.jpg`, { type: 'image/jpeg' }));
    }
  } finally {
    await doc.destroy();
  }
  return out;
}

/**
 * Up to `room` pages from the chosen files, in the order chosen. Files that
 * are neither a photo nor a PDF, or that could not be opened, are named in
 * `skipped`.
 */
export async function filesToSlips(
  files: File[],
  room: number,
  onProgress?: (done: number) => void,
): Promise<{ slips: CapturedPhoto[]; skipped: string[]; truncated: boolean }> {
  const slips: CapturedPhoto[] = [];
  const skipped: string[] = [];
  let truncated = false;
  for (const f of files) {
    if (slips.length >= room) { truncated = true; break; }
    try {
      if (isPdf(f)) {
        const pages = await pdfPages(f, room - slips.length);
        for (const p of pages) slips.push(await capturePhoto(p));
      } else if (isImage(f)) {
        slips.push(await capturePhoto(f));
      } else {
        skipped.push(`${f.name} (not a photo or PDF)`);
      }
    } catch {
      skipped.push(`${f.name} (could not be opened)`);
    }
    onProgress?.(slips.length);
  }
  return { slips, skipped, truncated };
}
