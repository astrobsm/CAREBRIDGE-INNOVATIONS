/**
 * Settings → Letters & reports: what the Medical Scribe prints under the
 * clinician's name on letters and case summaries — qualifications, an MDCN
 * number override, a signature image (downscaled to a small PNG) and an
 * optional letter footer. Kept on this device only (letterStore.ts).
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FileSignature, Trash2, Upload } from 'lucide-react';
import { emptyLetterProfile, loadLetterProfile, saveLetterProfile, type LetterProfile } from '../../clinical/scribe/report/letterStore';

/** Downscale an uploaded image to a PNG data URL no wider than maxW (keeps transparency). */
export async function signatureToPng(file: File, maxW = 600, maxH = 200): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read the image')); i.src = url; });
    const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}

export default function LetterProfileSettings({ userId, licenseNumber }: { userId?: string; licenseNumber?: string }) {
  const [p, setP] = useState<LetterProfile>(emptyLetterProfile());
  useEffect(() => { setP(loadLetterProfile(userId)); }, [userId]);
  if (!userId) return null;

  const upload = async (f?: File | null) => {
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast.error('Choose an image of your signature (PNG or JPEG)'); return; }
    try { setP({ ...p, signatureDataUrl: await signatureToPng(f) }); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not read the image'); }
  };
  const save = () => { saveLetterProfile(userId, p); toast.success('Letter details saved on this device'); };

  return (
    <div className="rounded-xl border border-gray-200 p-4 sm:p-5 space-y-3">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2"><FileSignature className="w-5 h-5 text-indigo-600" /> Letters &amp; reports</h3>
        <p className="text-sm text-gray-500">Printed under your name on medical report letters and case summaries from the Medical Scribe. Kept on this device only — set it on each device you write letters from.</p>
      </div>
      <div className="form-grid-2">
        <label className="text-sm">Qualifications
          <input className="input" value={p.qualifications} onChange={e => setP({ ...p, qualifications: e.target.value })} placeholder="e.g. MBBS, FWACS (Plastic Surgery)" />
        </label>
        <label className="text-sm">MDCN registration number
          <input className="input" value={p.mdcnNumber} onChange={e => setP({ ...p, mdcnNumber: e.target.value })} placeholder={licenseNumber ? `From your profile: ${licenseNumber}` : 'e.g. 12345'} />
        </label>
      </div>
      <label className="text-sm block">Letter footer (optional)
        <input className="input" value={p.footer} onChange={e => setP({ ...p, footer: e.target.value })} placeholder="e.g. Confidential: for the addressee only" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        {p.signatureDataUrl
          ? <img src={p.signatureDataUrl} alt="Your signature" className="h-14 max-w-[220px] object-contain border rounded bg-white" />
          : <span className="text-sm text-gray-500">No signature image — letters print a line to sign by hand.</span>}
        <label className="btn btn-secondary text-sm cursor-pointer">
          <Upload className="w-4 h-4" /> {p.signatureDataUrl ? 'Replace signature' : 'Upload signature'}
          <input type="file" accept="image/*" className="sr-only" onChange={e => void upload(e.target.files?.[0])} />
        </label>
        {p.signatureDataUrl && <button type="button" onClick={() => setP({ ...p, signatureDataUrl: '' })} className="btn btn-secondary text-sm"><Trash2 className="w-4 h-4" /> Remove</button>}
      </div>
      <div className="flex justify-end"><button type="button" onClick={save} className="btn btn-primary w-full sm:w-auto">Save letter details</button></div>
    </div>
  );
}
