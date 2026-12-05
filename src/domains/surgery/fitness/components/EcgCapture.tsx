/**
 * ECG for the fitness sheet: type the measurements, paste the machine's printed
 * interpretation, or photograph the tracing for an Assisted reading. An
 * assisted reading is a draft: each field must be confirmed, edited or
 * rejected, and only confirmed / edited fields reach the engine.
 * Offline: entry by hand and the photo still work; the reading waits.
 */
import { useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { PhotoSourceButtons } from '../../../wounds/components/PhotoSourceButtons';
import { ECG_FIELDS, ECG_FIELD_LABEL, qtc, unconfirmedEcgFields } from '../readings';
import { ecgFromMachineText } from '../imaging';
import type { ConfirmState, EcgField, EcgReading } from '../types';
import { RedactCanvas, fileToDataUrl } from './RedactCanvas';

const CHOICES: Partial<Record<EcgField, string[]>> = {
  rhythm: ['sinus', 'af', 'flutter', 'svt', 'vt', 'paced', 'other', 'cannot_determine'],
  avBlock: ['none', 'first', 'mobitz1', 'mobitz2', 'complete', 'cannot_determine'],
  bundleBranchBlock: ['none', 'rbbb', 'lbbb', 'bifascicular', 'cannot_determine'],
};
const BOOL: EcgField[] = ['acuteIschaemia', 'oldInfarct', 'lvh', 'lvhStrain'];
const STATE_STYLE: Record<ConfirmState, string> = { draft: 'bg-amber-100 text-amber-800', confirmed: 'bg-green-100 text-green-800', edited: 'bg-blue-100 text-blue-800', rejected: 'bg-gray-200 text-gray-600 line-through' };

export function EcgCapture({ value, onChange, ctx, online }: {
  value: EcgReading | null | undefined;
  onChange: (r: EcgReading | null) => void;
  ctx: { ageBand: string; sex: string };
  online: boolean;
}) {
  const [raw, setRaw] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [machine, setMachine] = useState('');
  const [extras, setExtras] = useState<{ confidence: Partial<Record<EcgField, string>>; notes: string | null } | null>(null);
  const r: EcgReading = value ?? { origin: 'manual' };
  const assisted = r.origin === 'assisted';

  const setField = (f: EcgField, v: unknown) => {
    const next = { ...r, [f]: v === '' ? null : v } as EcgReading;
    if (assisted) next.confirm = { ...r.confirm, [f]: 'edited' };
    if (!next.at) next.at = new Date().toISOString();
    onChange(next);
  };
  const setState = (f: EcgField, s: ConfirmState) => onChange({ ...r, confirm: { ...r.confirm, [f]: s } });

  const readImage = async (redacted: string) => {
    setRaw(null);
    const image = redacted;
    if (!online) { onChange({ ...r, image, at: r.at ?? new Date().toISOString() }); setError('Offline: the image is kept. Enter the measurements by hand, or run the reading when back online.'); return; }
    setBusy(true); setError(null);
    try {
      const { requestEcgReading } = await import('../assistedClient');
      const draft = await requestEcgReading(image, ctx) as EcgReading & { draft?: { confidence: Partial<Record<EcgField, string>>; notes: string | null } };
      setExtras(draft.draft ?? null);
      const { draft: _d, ...reading } = draft; void _d;
      onChange({ ...reading, image, at: r.at ?? new Date().toISOString() });
    } catch (e) { onChange({ ...r, image }); setError(e instanceof Error ? e.message : 'The reading failed.'); } finally { setBusy(false); }
  };

  const pending = unconfirmedEcgFields(r);
  const calc = r.qtMs && r.rate ? qtc(r.qtMs, r.rate) : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium">ECG date</span>
        <input type="date" className="border rounded px-2 py-1" value={r.at?.slice(0, 10) ?? ''} onChange={e => onChange({ ...r, at: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />
        <span className="text-gray-500">{assisted ? 'Assisted reading — confirm each field' : r.origin === 'machine' ? 'Machine interpretation' : 'Entered by clinician'}</span>
        {value && <button type="button" className="ml-auto text-red-700" onClick={() => { onChange(null); setExtras(null); }}>Clear ECG</button>}
      </div>

      {raw ? (
        <RedactCanvas src={raw} onDone={readImage} onCancel={() => setRaw(null)} />
      ) : (
        <PhotoSourceButtons busy={busy} busyText="Reading the ECG…" onFile={async f => setRaw(await fileToDataUrl(f))} takeLabel="Photograph ECG" uploadLabel="Upload ECG" hint={online ? 'Whole tracing flat and in focus, all 12 leads and the printed measurements. You will cover identifiers next.' : 'Offline: the photo is kept; the Assisted reading needs a connection.'} />
      )}
      {r.image && !raw && <img src={r.image} alt="Redacted ECG" className="w-full rounded border" />}
      {error && <p className="text-sm text-amber-800">{error}</p>}
      {assisted && (
        <p className="text-xs flex items-start gap-1 text-violet-800 bg-violet-50 border border-violet-200 rounded p-2"><Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          Assisted reading: a draft. {pending.length ? `${pending.length} field${pending.length === 1 ? '' : 's'} still to confirm — unconfirmed fields are not used.` : 'All fields reviewed.'}{extras?.notes ? ` Note: ${extras.notes}` : ''}
        </p>
      )}

      <div className="divide-y border rounded-lg">
        {ECG_FIELDS.map(f => {
          const v = r[f] as unknown;
          const st = r.confirm?.[f];
          return (
            <div key={f} className="flex flex-wrap items-center gap-2 px-2 py-1.5 text-sm">
              <span className="w-40 text-gray-700">{ECG_FIELD_LABEL[f]}</span>
              {CHOICES[f] ? (
                <select className="border rounded px-2 py-1" value={(v as string) ?? ''} onChange={e => setField(f, e.target.value)}>
                  <option value="">—</option>
                  {CHOICES[f]!.map(c => <option key={c} value={c}>{c === 'cannot_determine' ? 'cannot determine' : c}</option>)}
                </select>
              ) : BOOL.includes(f) ? (
                <select className="border rounded px-2 py-1" value={v == null ? '' : v ? 'yes' : 'no'} onChange={e => setField(f, e.target.value === '' ? null : e.target.value === 'yes')}>
                  <option value="">—</option><option value="yes">Yes</option><option value="no">No</option>
                </select>
              ) : f === 'axis' ? (
                <input className="border rounded px-2 py-1 w-28" value={(v as string) ?? ''} onChange={e => setField(f, e.target.value)} />
              ) : (
                <input type="number" inputMode="numeric" className="border rounded px-2 py-1 w-24" value={(v as number) ?? ''} onChange={e => setField(f, e.target.value === '' ? null : Number(e.target.value))} />
              )}
              {assisted && st && <span className={`text-xs px-1.5 py-0.5 rounded ${STATE_STYLE[st]}`}>{st}{extras?.confidence[f] ? ` · ${extras.confidence[f]} confidence` : ''}</span>}
              {assisted && v != null && v !== 'cannot_determine' && (
                <span className="ml-auto flex gap-1">
                  <button type="button" aria-label={`Confirm ${ECG_FIELD_LABEL[f]}`} className="p-1 rounded border text-green-700" onClick={() => setState(f, 'confirmed')}><Check className="w-4 h-4" /></button>
                  <button type="button" aria-label={`Reject ${ECG_FIELD_LABEL[f]}`} className="p-1 rounded border text-red-700" onClick={() => setState(f, 'rejected')}><X className="w-4 h-4" /></button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      {calc && <p className="text-xs text-gray-600">From QT {r.qtMs} ms at {r.rate}/min: QTc Bazett {calc.bazett} ms, Fridericia {calc.fridericia} ms (Fridericia is more accurate at fast or slow rates).</p>}

      <details className="text-sm">
        <summary className="cursor-pointer text-gray-700">Paste the machine&apos;s printed interpretation</summary>
        <textarea className="w-full border rounded p-2 mt-2 text-sm" rows={3} value={machine} onChange={e => setMachine(e.target.value)} placeholder="e.g. Sinus rhythm. Vent rate 72. PR 160 ms. QRS 90 ms. QT/QTcB 400/430 ms." />
        <button type="button" className="mt-1 px-3 py-1.5 border rounded-lg text-sm disabled:opacity-50" disabled={!machine.trim()} onClick={() => onChange({ ...ecgFromMachineText(machine, r.at ?? new Date().toISOString()), image: r.image })}>Read the text</button>
        <p className="text-xs text-gray-500 mt-1">Machine interpretations over-call findings: check the tracing yourself.</p>
      </details>
    </div>
  );
}
