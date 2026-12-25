/**
 * The browser compressor: draw on a canvas at a given long edge, export JPEG
 * (which also drops EXIF such as GPS and the device). Never enlarges.
 *
 * Its own small file, with no imports, so the patient's teleconsultation page
 * (a separate, light start-up) can shrink photos the same way as the EMR
 * without loading the review-link summary code. review-share/photoCompress.ts
 * re-exports it for the EMR's existing callers.
 */
export const compressOnCanvas = (dataUrl: string, maxEdgePx: number, jpegQuality: number): Promise<{ dataUrl: string; width: number; height: number }> => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, maxEdgePx / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) { reject(new Error('No canvas')); return; }
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    resolve({ dataUrl: canvas.toDataURL('image/jpeg', jpegQuality), width, height });
  };
  img.onerror = () => reject(new Error('Image could not be read'));
  img.src = dataUrl;
});
