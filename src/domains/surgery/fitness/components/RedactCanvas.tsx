/**
 * Cover identifiers on a photographed ECG / Doppler report before it is sent
 * for an Assisted reading. Drag a box over the name, hospital number and date
 * of birth; the boxes are burnt into the pixels (redaction.ts) and only that
 * copy is ever sent or kept.
 */
import { useRef, useState } from 'react';
import { EyeOff, Undo2 } from 'lucide-react';
import { burnRedactions, normaliseBox, planUpload, type RedactBox } from '../redaction';

export function RedactCanvas({ src, onDone, onCancel }: { src: string; onDone: (redactedDataUrl: string) => void; onCancel: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<RedactBox[]>([]);
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null);
  const [none, setNone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rel = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const down = (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); const p = rel(e); setDrag({ x: p.x, y: p.y, x2: p.x, y2: p.y }); };
  const move = (e: React.PointerEvent) => { if (!drag) return; const p = rel(e); setDrag({ ...drag, x2: p.x, y2: p.y }); };
  const up = () => {
    if (!drag) return;
    const b = normaliseBox(drag.x, drag.y, drag.x2, drag.y2);
    if (b) setBoxes(bs => [...bs, b]);
    setDrag(null);
  };
  const live = drag ? normaliseBox(drag.x, drag.y, drag.x2, drag.y2) : null;

  const finish = async () => {
    const plan = planUpload(boxes, none);
    if (!plan.ok) { setError(plan.reason ?? 'Cover the identifiers first.'); return; }
    setBusy(true); setError(null);
    try { onDone(await burnRedactions(src, plan.boxes, 1280, 0.8)); } catch (e) { setError(e instanceof Error ? e.message : 'The image could not be prepared.'); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
        Drag a box over the patient&apos;s name, hospital number, date of birth and any other identifier. The boxes are burnt into the image before it leaves this device; the original is not kept or sent.
      </p>
      <div ref={ref} className="relative select-none touch-none border rounded-lg overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
        <img src={src} alt="Report to redact" className="w-full h-auto block pointer-events-none" draggable={false} />
        {[...boxes, ...(live ? [live] : [])].map((b, i) => (
          <div key={i} className="absolute bg-black/90" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="px-3 py-2 text-sm border rounded-lg flex items-center gap-1 disabled:opacity-50" disabled={!boxes.length} onClick={() => setBoxes(bs => bs.slice(0, -1))}><Undo2 className="w-4 h-4" /> Undo box</button>
        <span className="text-xs text-gray-500">{boxes.length} box{boxes.length === 1 ? '' : 'es'}</span>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={none} onChange={e => setNone(e.target.checked)} />
        <span>I have checked: there are no identifiers left on this image.</span>
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className="flex-1 py-2.5 rounded-lg bg-gray-900 text-white text-sm font-medium flex items-center justify-center gap-1 disabled:opacity-50" disabled={busy || !none} onClick={finish}>
          <EyeOff className="w-4 h-4" /> {busy ? 'Preparing…' : 'Use redacted image'}
        </button>
        <button type="button" className="px-4 py-2.5 rounded-lg border text-sm" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export function fileToDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('The file could not be read.'));
    r.readAsDataURL(f);
  });
}
