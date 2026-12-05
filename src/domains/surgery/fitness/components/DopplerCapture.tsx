/**
 * Arterial / venous Doppler for the diabetic foot (self-contained and
 * reusable: value in, value out). Enter the values, or photograph the report
 * for an Assisted extraction that copies only what is printed ("not stated in
 * the report" otherwise). Each side and the conclusion must be confirmed
 * before the engine uses it. ABI and TBI are calculated here, never taken
 * from the reading.
 */
import { useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { PhotoSourceButtons } from '../../../wounds/components/PhotoSourceButtons';
import { withAbi } from '../readings';
import type { ConfirmState, DopplerField, DopplerLeg, DopplerReport, Waveform } from '../types';
import { RedactCanvas, fileToDataUrl } from './RedactCanvas';

const NUM: { k: keyof DopplerLeg; label: string }[] = [
  { k: 'brachialMmHg', label: 'Brachial (mmHg)' }, { k: 'dpMmHg', label: 'Dorsalis pedis (mmHg)' }, { k: 'ptMmHg', label: 'Posterior tibial (mmHg)' },
  { k: 'toePressureMmHg', label: 'Toe pressure (mmHg)' }, { k: 'tcpo2MmHg', label: 'TcPO₂ (mmHg)' },
];
const WAVES: Waveform[] = ['triphasic', 'biphasic', 'monophasic', 'absent'];
const STATE_STYLE: Record<ConfirmState, string> = { draft: 'bg-amber-100 text-amber-800', confirmed: 'bg-green-100 text-green-800', edited: 'bg-blue-100 text-blue-800', rejected: 'bg-gray-200 text-gray-600' };

export function DopplerCapture({ value, onChange, ctx, online }: {
  value: DopplerReport | null | undefined;
  onChange: (r: DopplerReport | null) => void;
  ctx: { ageBand: string; sex: string };
  online: boolean;
}) {
  const [raw, setRaw] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notStated, setNotStated] = useState<string[]>([]);
  const r: DopplerReport = value ?? { origin: 'manual' };
  const assisted = r.origin === 'assisted';

  const touch = (f: DopplerField, next: DopplerReport) => onChange(assisted ? { ...next, confirm: { ...next.confirm, [f]: 'edited' } } : next);
  const setLeg = (side: 'right' | 'left', patch: Partial<DopplerLeg>) => touch(side, { ...r, at: r.at ?? new Date().toISOString(), [side]: { ...(r[side] ?? {}), ...patch } });
  const setState = (f: DopplerField, s: ConfirmState) => onChange({ ...r, confirm: { ...r.confirm, [f]: s } });

  const readImage = async (image: string) => {
    setRaw(null);
    if (!online) { onChange({ ...r, image }); setError('Offline: the image is kept. Enter the values by hand, or extract them when back online.'); return; }
    setBusy(true); setError(null);
    try {
      const { requestDopplerReading } = await import('../assistedClient');
      const d = await requestDopplerReading(image, ctx) as DopplerReport & { notStated?: string[]; notes?: string | null };
      setNotStated(d.notStated ?? []);
      onChange({ origin: 'assisted', at: r.at ?? new Date().toISOString(), right: d.right, left: d.left, conclusion: d.conclusion, confirm: d.confirm, image });
    } catch (e) { onChange({ ...r, image }); setError(e instanceof Error ? e.message : 'The extraction failed.'); } finally { setBusy(false); }
  };

  const confirmBar = (f: DopplerField) => assisted && r.confirm?.[f] ? (
    <span className="flex items-center gap-1 ml-auto">
      <span className={`text-xs px-1.5 py-0.5 rounded ${STATE_STYLE[r.confirm[f]!]}`}>{r.confirm[f]}</span>
      <button type="button" aria-label="Confirm" className="p-1 rounded border text-green-700" onClick={() => setState(f, 'confirmed')}><Check className="w-4 h-4" /></button>
      <button type="button" aria-label="Reject" className="p-1 rounded border text-red-700" onClick={() => setState(f, 'rejected')}><X className="w-4 h-4" /></button>
    </span>
  ) : null;

  const leg = (side: 'right' | 'left') => {
    const l = r[side] ?? {};
    const calc = withAbi(l);
    return (
      <div className="border rounded-lg p-2 space-y-1.5">
        <div className="flex items-center"><span className="font-medium text-sm capitalize">{side} leg</span>{confirmBar(side)}</div>
        {NUM.map(({ k, label }) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <span className="w-44 text-gray-700">{label}</span>
            <input type="number" inputMode="decimal" className="border rounded px-2 py-1 w-24" value={(l[k] as number | null | undefined) ?? ''} onChange={e => setLeg(side, { [k]: e.target.value === '' ? null : Number(e.target.value) })} />
            {assisted && l[k] == null && <span className="text-xs text-gray-400">not stated in the report</span>}
          </label>
        ))}
        <p className="text-xs text-gray-600">ABI {calc.abi ?? '—'}{calc.nonCompressible ? ' (non-compressible: use toe pressure / TBI)' : ''} · TBI {calc.tbi ?? '—'}</p>
        <div className="grid grid-cols-2 gap-1">
          {(['femoral', 'popliteal', 'pt', 'dp'] as const).map(a => (
            <label key={a} className="text-xs flex items-center gap-1">
              <span className="w-16 uppercase">{a}</span>
              <select className="border rounded px-1 py-0.5" value={l.waveforms?.[a] ?? ''} onChange={e => setLeg(side, { waveforms: { ...l.waveforms, [a]: (e.target.value || undefined) as Waveform | undefined } })}>
                <option value="">—</option>{WAVES.map(w => <option key={w} value={w}>{w}</option>)}
              </select>
            </label>
          ))}
        </div>
        <input className="border rounded px-2 py-1 w-full text-sm" placeholder="Stenosis / occlusion (site, %)" value={l.stenosis ?? ''} onChange={e => setLeg(side, { stenosis: e.target.value || null })} />
        <div className="flex flex-wrap gap-3 text-sm">
          {([['nonCompressible', 'Non-compressible vessels'], ['dvt', 'DVT on venous scan'], ['venousReflux', 'Venous reflux']] as const).map(([k, label]) => (
            <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={!!l[k]} onChange={e => setLeg(side, { [k]: e.target.checked })} />{label}</label>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium">Doppler date</span>
        <input type="date" className="border rounded px-2 py-1" value={r.at?.slice(0, 10) ?? ''} onChange={e => onChange({ ...r, at: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />
        {value && <button type="button" className="ml-auto text-red-700" onClick={() => onChange(null)}>Clear Doppler</button>}
      </div>
      {raw ? <RedactCanvas src={raw} onDone={readImage} onCancel={() => setRaw(null)} /> : (
        <PhotoSourceButtons busy={busy} busyText="Reading the report…" onFile={async f => setRaw(await fileToDataUrl(f))} takeLabel="Photograph report" uploadLabel="Upload report" hint={online ? 'The whole report, flat. You will cover identifiers next.' : 'Offline: the photo is kept; extraction needs a connection.'} />
      )}
      {r.image && !raw && <img src={r.image} alt="Redacted Doppler report" className="w-full rounded border" />}
      {error && <p className="text-sm text-amber-800">{error}</p>}
      {assisted && <p className="text-xs flex items-start gap-1 text-violet-800 bg-violet-50 border border-violet-200 rounded p-2"><Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0" />Assisted extraction: confirm each side and the conclusion; unconfirmed parts are not used.{notStated.length ? ` Not stated in the report: ${notStated.join(', ')}.` : ''}</p>}
      <div className="grid gap-2 sm:grid-cols-2">{leg('right')}{leg('left')}</div>
      <div className="flex items-start gap-2">
        <textarea className="flex-1 border rounded p-2 text-sm" rows={2} placeholder="Conclusion of the report" value={r.conclusion ?? ''} onChange={e => touch('conclusion', { ...r, conclusion: e.target.value || null })} />
        {confirmBar('conclusion')}
      </div>
    </div>
  );
}

export default DopplerCapture;
