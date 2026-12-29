/**
 * Scan a 12-lead ECG tracing: photograph → cover identifiers → two reads side
 * by side (the on-device waveform engine and Claude's vision reading) with
 * disagreements flagged → the clinician confirms, edits or rejects each field
 * → pre-operative suggestions and a one-line summary from the confirmed
 * fields only. A draft: never a substitute for a clinician's reading.
 *
 * Only the redacted image is analysed, kept or sent. Offline, the engine still
 * runs on this device and the image is kept; Claude's reading waits for a
 * connection.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Cpu, ScanLine, Sparkles, X } from 'lucide-react';
import { PhotoSourceButtons } from '../../wounds/components/PhotoSourceButtons';
import { RedactCanvas, fileToDataUrl } from '../fitness/components/RedactCanvas';
import { ECG_FIELDS, ECG_FIELD_LABEL } from '../fitness/readings';
import { ageBandOf } from '../fitness/ageBands';
import type { EcgRuleContext } from '../fitness/ecgRules';
import type { ConfirmState, EcgField, EcgReading, Level } from '../fitness/types';
import type { WaveformAnalysis } from '../../clinician-assistant/services/ecg/types';
import { Sheet } from '../../../components/motion';
import {
  buildDraft, compareReadings, ecgSummary, engineReading, engineUnreadable, pendingFields, tracingSuggestions,
  type Disagreement, type Draft,
} from './ecgTracing';

export interface EcgTracingReaderProps {
  ageYears?: number | null;
  sex?: 'male' | 'female' | string | null;
  /** Called with the summary line (confirmed fields only) and the reading it came from. */
  onUse: (summary: string, reading: EcgReading) => void;
  /** A photo to start from (data URL); it still goes through redaction first. */
  initialImage?: string;
  /** What is known of the patient, for the suggestion wording. */
  ruleContext?: Partial<EcgRuleContext>;
}

const CHOICES: Partial<Record<EcgField, string[]>> = {
  rhythm: ['sinus', 'af', 'flutter', 'svt', 'vt', 'paced', 'other', 'cannot_determine'],
  avBlock: ['none', 'first', 'mobitz1', 'mobitz2', 'complete', 'cannot_determine'],
  bundleBranchBlock: ['none', 'rbbb', 'lbbb', 'bifascicular', 'cannot_determine'],
};
const BOOL: EcgField[] = ['acuteIschaemia', 'oldInfarct', 'lvh', 'lvhStrain'];
const STATE_STYLE: Record<ConfirmState, string> = { draft: 'bg-amber-100 text-amber-800', confirmed: 'bg-green-100 text-green-800', edited: 'bg-blue-100 text-blue-800', rejected: 'bg-gray-200 text-gray-600 line-through' };
const LEVEL_STYLE: Record<Level, string> = { info: 'bg-gray-100 text-gray-700', precaution: 'bg-amber-100 text-amber-800', optimise: 'bg-orange-100 text-orange-800', postpone: 'bg-red-100 text-red-800' };

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

const show = (v: unknown): string => (v == null || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v === 'cannot_determine' ? 'cannot determine' : String(v));

async function pixelsOf(dataUrl: string): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('This device cannot read the image.');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, canvas.width, canvas.height);
  return { pixels: d.data, width: d.width, height: d.height };
}

export function EcgTracingReader({ ageYears, sex, onUse, initialImage, ruleContext }: EcgTracingReaderProps) {
  const online = useOnline();
  const [raw, setRaw] = useState<string | null>(initialImage ?? null);
  const [image, setImage] = useState<string | null>(null);
  const [engineBusy, setEngineBusy] = useState(false);
  const [claudeBusy, setClaudeBusy] = useState(false);
  const [analysis, setAnalysis] = useState<WaveformAnalysis | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [engine, setEngine] = useState<EcgReading | null>(null);
  const [claude, setClaude] = useState<EcgReading | null>(null);
  const [claudeNote, setClaudeNote] = useState<string | null>(null);
  const [claudeConfidence, setClaudeConfidence] = useState<Partial<Record<EcgField, string>>>({});
  const [claudeError, setClaudeError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  const sexOpt = sex === 'male' || sex === 'female' ? sex : 'unspecified';
  const ctx = { ageBand: ageBandOf(ageYears != null && ageYears > 0 ? ageYears * 365.25 : null), sex: sexOpt === 'unspecified' ? 'sex not recorded' : sexOpt };

  const runEngine = async (img: string): Promise<EcgReading | null> => {
    setEngineBusy(true); setEngineError(null);
    try {
      const { pixels, width, height } = await pixelsOf(img);
      const { analyseEcgImage } = await import('../../clinician-assistant/services/ecg/client');
      const out = await analyseEcgImage(pixels, width, height, { sex: sexOpt, age: ageYears != null && ageYears > 0 ? ageYears : null });
      setAnalysis(out.analysis); setEngineError(out.error);
      const r = out.analysis ? engineReading(out.analysis) : null;
      setEngine(r);
      return r;
    } catch (e) {
      setAnalysis(null); setEngine(null); setEngineError(e instanceof Error ? e.message : 'The engine failed.');
      return null;
    } finally { setEngineBusy(false); }
  };

  const runClaude = async (img: string): Promise<EcgReading | null> => {
    if (!navigator.onLine) { setClaudeError('Offline: the image is kept. The assisted reading needs internet — run it when back online. The engine has read the tracing on this device.'); return null; }
    setClaudeBusy(true); setClaudeError(null);
    try {
      const { requestEcgReading } = await import('../fitness/assistedClient');
      const reply = await requestEcgReading(img, ctx) as EcgReading & { draft?: { confidence: Partial<Record<EcgField, string>>; notes: string | null } };
      const { draft: extras, ...reading } = reply;
      setClaudeConfidence(extras?.confidence ?? {}); setClaudeNote(extras?.notes ?? null);
      setClaude(reading);
      return reading;
    } catch (e) {
      setClaudeError(e instanceof Error ? e.message : 'The assisted reading failed.');
      return null;
    } finally { setClaudeBusy(false); }
  };

  const onRedacted = async (img: string) => {
    setRaw(null); setImage(img); setDraft(null); setClaude(null); setEngine(null); setAnalysis(null);
    const [e, c] = await Promise.all([runEngine(img), runClaude(img)]);
    setDraft(buildDraft(e, c));
  };

  const retryClaude = async () => {
    if (!image) return;
    const c = await runClaude(image);
    if (c) setDraft(d => buildDraft(engine, c, d));
  };

  const unreadable = image && !engineBusy ? engineUnreadable(analysis, engineError) : null;
  const disagreements = useMemo(() => (image && !engineBusy ? compareReadings(engine, claude, unreadable) : []), [image, engineBusy, engine, claude, unreadable]);
  const byField = useMemo(() => {
    const m = new Map<string, Disagreement>();
    for (const d of disagreements) m.set(d.field, d);
    return m;
  }, [disagreements]);

  const reading = draft?.reading ?? null;
  const suggestions = useMemo(() => tracingSuggestions(reading, ruleContext), [reading, ruleContext]);
  const summary = useMemo(() => ecgSummary(reading), [reading]);
  const pending = pendingFields(reading);

  const setValue = (f: EcgField, v: unknown, from?: 'engine' | 'claude') => setDraft(d => {
    if (!d) return d;
    const r = { ...d.reading, [f]: v === '' ? null : v, confirm: { ...d.reading.confirm, [f]: 'edited' as ConfirmState } } as EcgReading;
    return { reading: r, source: { ...d.source, [f]: from ?? d.source[f] } };
  });
  const setState = (f: EcgField, s: ConfirmState) => setDraft(d => (d ? { ...d, reading: { ...d.reading, confirm: { ...d.reading.confirm, [f]: s } } } : d));

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
        <p className="text-base font-bold leading-snug">Draft — confirm against the tracing. Not a substitute for a clinician&apos;s reading.</p>
      </div>

      {raw ? (
        <RedactCanvas src={raw} onDone={onRedacted} onCancel={() => setRaw(null)} />
      ) : (
        <PhotoSourceButtons busy={engineBusy || claudeBusy} busyText="Reading the ECG…" onFile={async f => setRaw(await fileToDataUrl(f))} takeLabel={image ? 'Photograph again' : 'Photograph ECG'} uploadLabel={image ? 'Upload another' : 'Upload ECG'}
          hint={online ? 'Whole tracing flat and in focus, all 12 leads and the printed measurements. You will cover identifiers next.' : 'Offline: the engine still reads the tracing on this device; the assisted reading needs internet.'} />
      )}
      {image && !raw && <img src={image} alt="Redacted ECG" className="w-full rounded border" />}

      {image && (
        <div className="grid gap-2 sm:grid-cols-2 text-sm">
          <div className="rounded-lg border p-2">
            <p className="font-medium flex items-center gap-1"><Cpu className="w-4 h-4" /> Waveform engine (on this device)</p>
            {engineBusy ? <p className="text-gray-500">Digitising the trace…</p> : analysis ? (
              <>
                <p className="text-gray-700">{analysis.rhythm.label} · confidence {Math.round(analysis.rhythm.confidence * 100)}% · quality {Math.round(analysis.quality.score * 100)}%</p>
                <p className="text-xs text-gray-500">{analysis.rhythm.narrative}</p>
                {analysis.quality.warnings.length > 0 && <ul className="text-xs text-amber-800 list-disc ml-4">{analysis.quality.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
                {analysis.statements.length > 0 && (
                  <details className="text-xs mt-1"><summary className="cursor-pointer text-gray-600">Engine statements ({analysis.statements.length})</summary>
                    <ul className="list-disc ml-4">{analysis.statements.map(s => <li key={s}>{s}</li>)}</ul>
                  </details>
                )}
              </>
            ) : <p className="text-amber-800">{engineError ?? 'No reading.'}</p>}
          </div>
          <div className="rounded-lg border p-2">
            <p className="font-medium flex items-center gap-1"><Sparkles className="w-4 h-4" /> Assisted reading (of the redacted photo)</p>
            {claudeBusy ? <p className="text-gray-500">Reading…</p> : claude ? (
              <p className="text-gray-700">Read. {claudeNote ? `Note: ${claudeNote}` : ''}</p>
            ) : (
              <>
                <p className="text-amber-800">{claudeError ?? 'Not read.'}</p>
                <button type="button" className="mt-1 px-3 py-1.5 border rounded-lg text-sm disabled:opacity-50" disabled={!online || claudeBusy} onClick={retryClaude}>Run the assisted reading</button>
              </>
            )}
          </div>
        </div>
      )}

      {disagreements.length > 0 && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-900">
          <p className="font-semibold flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> {disagreements.length} disagreement{disagreements.length === 1 ? '' : 's'} — check the tracing before confirming</p>
          <ul className="list-disc ml-5">
            {disagreements.map(d => <li key={d.field}>{d.field === 'engine' ? '' : `${ECG_FIELD_LABEL[d.field]}: engine ${d.engine}, assisted reading ${d.claude}. `}{d.note}</li>)}
          </ul>
        </div>
      )}

      {reading && (
        <>
          <p className="text-xs text-gray-600">
            {pending.length ? `${pending.length} field${pending.length === 1 ? '' : 's'} still to confirm — unconfirmed fields are not used.` : 'All fields reviewed.'} Only confirmed or edited fields feed the suggestions and the summary.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border rounded-lg">
              <thead className="bg-gray-50 text-xs text-gray-600">
                <tr><th className="text-left p-1.5">Field</th><th className="text-left p-1.5">Engine</th><th className="text-left p-1.5">Assisted</th><th className="text-left p-1.5">Value to use</th><th className="p-1.5" /></tr>
              </thead>
              <tbody className="divide-y">
                {ECG_FIELDS.map(f => {
                  const v = reading[f] as unknown;
                  const st = reading.confirm?.[f];
                  const dis = byField.get(f);
                  const e = engine?.[f]; const c = claude?.[f];
                  return (
                    <tr key={f} className={dis ? 'bg-red-50' : ''}>
                      <td className="p-1.5 text-gray-700">{ECG_FIELD_LABEL[f]}{dis && <AlertTriangle className="inline w-3.5 h-3.5 ml-1 text-red-600" aria-label="Engine and assisted reading disagree" />}</td>
                      <td className="p-1.5">{show(e)}{e != null && c != null && e !== c && <button type="button" className="ml-1 text-xs underline text-gray-600" onClick={() => setValue(f, e, 'engine')}>use</button>}</td>
                      <td className="p-1.5">{show(c)}{claudeConfidence[f] ? <span className="text-xs text-gray-500"> ({claudeConfidence[f]})</span> : null}{e != null && c != null && e !== c && <button type="button" className="ml-1 text-xs underline text-gray-600" onClick={() => setValue(f, c, 'claude')}>use</button>}</td>
                      <td className="p-1.5">
                        {CHOICES[f] ? (
                          <select className="border rounded px-1.5 py-1" value={(v as string) ?? ''} onChange={ev => setValue(f, ev.target.value)}>
                            <option value="">—</option>
                            {CHOICES[f]!.map(o => <option key={o} value={o}>{o === 'cannot_determine' ? 'cannot determine' : o}</option>)}
                          </select>
                        ) : BOOL.includes(f) ? (
                          <select className="border rounded px-1.5 py-1" value={v == null ? '' : v ? 'yes' : 'no'} onChange={ev => setValue(f, ev.target.value === '' ? null : ev.target.value === 'yes')}>
                            <option value="">—</option><option value="yes">Yes</option><option value="no">No</option>
                          </select>
                        ) : f === 'axis' ? (
                          <input className="border rounded px-1.5 py-1 w-24" value={(v as string) ?? ''} onChange={ev => setValue(f, ev.target.value)} />
                        ) : (
                          <input type="number" inputMode="numeric" className="border rounded px-1.5 py-1 w-20" value={(v as number) ?? ''} onChange={ev => setValue(f, ev.target.value === '' ? null : Number(ev.target.value))} />
                        )}
                        {st && <span className={`ml-1 text-xs px-1.5 py-0.5 rounded ${STATE_STYLE[st]}`}>{st}{draft?.source[f] ? ` · ${draft.source[f]}` : ''}</span>}
                      </td>
                      <td className="p-1.5 whitespace-nowrap">
                        {v != null && v !== 'cannot_determine' && (
                          <span className="flex gap-1">
                            <button type="button" aria-label={`Confirm ${ECG_FIELD_LABEL[f]}`} className="p-1 rounded border text-green-700" onClick={() => setState(f, 'confirmed')}><Check className="w-4 h-4" /></button>
                            <button type="button" aria-label={`Reject ${ECG_FIELD_LABEL[f]}`} className="p-1 rounded border text-red-700" onClick={() => setState(f, 'rejected')}><X className="w-4 h-4" /></button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-1">
            <p className="text-sm font-semibold">Pre-operative suggestions (from confirmed fields)</p>
            {suggestions.length === 0 ? <p className="text-xs text-gray-500">Confirm fields to see suggestions.</p> : (
              <ul className="space-y-1">
                {suggestions.map((s, i) => (
                  <li key={i} className="text-sm border rounded-lg p-2">
                    <span className={`text-xs px-1.5 py-0.5 rounded mr-1 ${LEVEL_STYLE[s.level]}`}>{s.level}</span>{s.text}
                    <p className="text-xs text-gray-500 mt-0.5">Triggered by: {s.trigger} (confirmed){s.source === 'fitness-engine' ? ' · surgical fitness engine rule' : ''}</p>
                  </li>
                ))}
              </ul>
            )}
            {!ruleContext?.knownArrhythmia && !ruleContext?.knownIhd && suggestions.some(s => s.source === 'fitness-engine') && (
              <p className="text-xs text-gray-500">Suggestions assume no recorded arrhythmia or coronary disease and no QT-prolonging drugs — adjust for the patient&apos;s history.</p>
            )}
          </div>

          <div className="rounded-lg border bg-gray-50 p-2 text-sm">
            <p className="text-xs text-gray-500">Will be written to the 12-lead ECG box:</p>
            <p className="font-mono text-xs">{summary || 'Nothing confirmed yet.'}</p>
          </div>
          <button type="button" className="w-full py-2.5 rounded-lg bg-gray-900 text-white text-sm font-medium disabled:opacity-50" disabled={!summary} onClick={() => onUse(summary, { ...reading, image })}>
            Use this reading
          </button>
        </>
      )}
    </div>
  );
}

/** "Scan ECG tracing" button that opens the reader in a sheet. */
export function ScanEcgTracingButton(props: Omit<EcgTracingReaderProps, 'onUse'> & { onUse: (summary: string, reading: EcgReading) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex items-center gap-1 px-3 py-1.5 border border-violet-300 text-violet-800 bg-violet-50 rounded-lg text-xs font-medium">
        <ScanLine className="w-4 h-4" /> Scan ECG tracing
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Scan ECG tracing" size="lg" closeOnBackdrop={false}>
        {open && (
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-bold text-gray-900">Scan ECG tracing</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <EcgTracingReader {...props} onUse={(s, r) => { props.onUse(s, r); setOpen(false); }} />
          </div>
        )}
      </Sheet>
    </>
  );
}

export default EcgTracingReader;
