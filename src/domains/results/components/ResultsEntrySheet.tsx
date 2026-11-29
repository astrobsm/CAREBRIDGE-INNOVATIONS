/**
 * Entering lab results on the patient page — two ways, chosen each time:
 *
 *   Type results      pick a test (a common panel, or any catalogue test) →
 *                     a form of its components with units and the app's
 *                     reference ranges; the printed range may be typed too
 *   Scan with Claude  photograph the slip → Claude reads it through the
 *                     server proxy → an EDITABLE table; nothing is saved
 *                     until the clinician confirms. The slip photo is kept
 *                     (patientPhotos, kind lab_slip) linked to the results.
 *
 * Both save into the existing `investigations` store (one InvestigationResult
 * per component), optionally linked to a problem / plan item, or completing a
 * requested investigation. If Claude fails, the reason is shown and the
 * clinician can type the results instead.
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, Keyboard, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { aiFailureReason } from '../../../services/aiProxy';
import { INVESTIGATION_CATALOG } from '../../../services/investigationRequestService';
import type { Investigation, Patient } from '../../../types';
import type { ClinicalPlanItem, ClinicalProblem } from '../../clinical/clerking/records';
import { capturePhoto, photoRows, type CapturedPhoto } from '../../photos/photoService';
import { nowLocalInput } from '../../photos/components/PhotoCapture';
import { LAB_PANELS, PANEL_BY_ID, buildResultRows, flagOfResult, panelRows, unitsFor, type EntryRow, type Flag, type Sex } from '../labPanels';
import { saveResults, scanLabSlip } from '../resultsService';
import { FLAG_LABEL } from './TrendChart';

type Mode = 'type' | 'scan';
interface Row extends EntryRow {
  id: string;
  units?: string[];
  rangeText?: string;
  hasRange?: boolean;
  options?: string[];
  multiline?: boolean;
  attention?: string;
  free?: boolean;
}

const toRows = (panelId: string): Row[] => panelRows(panelId).map((r, i) => ({ ...r, id: `${panelId}_${i}` }));
const blank = (n: number): Row => ({ id: `free_${Date.now()}_${n}`, name: '', value: '', unit: '', free: true });
const toLocalInput = (iso?: string) => {
  if (!iso) return nowLocalInput();
  const d = new Date(iso);
  d.setHours(9, 0, 0, 0);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

interface Props {
  patient: Patient;
  problems: ClinicalProblem[];
  planItems: ClinicalPlanItem[];
  investigations: Investigation[];
  admissionId?: string;
  initialMode: Mode;
  onClose: () => void;
}

const CATALOG_ITEMS = INVESTIGATION_CATALOG.flatMap(c => c.groups.flatMap(g => g.items.map(i => ({ ...i, group: g.group }))));

export const ResultsEntrySheet: React.FC<Props> = ({ patient, problems, planItems, investigations, admissionId, initialMode, onClose }) => {
  const { user } = useAuth();
  const fx = useActionStatus();
  const sex: Sex = patient.gender === 'male' || patient.gender === 'female' ? patient.gender : 'unspecified';
  const [mode, setMode] = useState<Mode>(initialMode);
  const [panelId, setPanelId] = useState<string>(initialMode === 'type' ? 'fbc' : '');
  const [catalogCode, setCatalogCode] = useState('');
  const [testName, setTestName] = useState(initialMode === 'type' ? PANEL_BY_ID.fbc.label : '');
  const [rows, setRows] = useState<Row[]>(initialMode === 'type' ? toRows('fbc') : []);
  const [at, setAt] = useState(nowLocalInput);
  const [problemId, setProblemId] = useState('');
  const [planItemId, setPlanItemId] = useState('');
  const [completePlanItem, setCompletePlanItem] = useState(true);
  const [requestedId, setRequestedId] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Scan
  const [slip, setSlip] = useState<CapturedPhoto | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanned, setScanned] = useState(false);
  const [unreadable, setUnreadable] = useState<string[]>([]);

  const offered = problems.filter(p => p.status !== 'withdrawn' && p.status !== 'ruled_out');
  const openItems = planItems.filter(i => i.kind === 'investigation' && (i.status === 'pending' || i.status === 'in_progress') && (!problemId || !i.problemId || i.problemId === problemId));
  const requested = investigations.filter(i => !['completed', 'cancelled'].includes(i.status));

  const choosePanel = (id: string) => {
    setPanelId(id);
    setCatalogCode('');
    if (id === 'other') { setTestName(''); setRows([blank(0), blank(1), blank(2)]); }
    else { setTestName(PANEL_BY_ID[id]?.label ?? ''); setRows(toRows(id)); }
  };
  const chooseCatalog = (code: string) => {
    setCatalogCode(code);
    const item = CATALOG_ITEMS.find(i => i.code === code);
    const panel = LAB_PANELS.find(p => p.catalogCodes.includes(code));
    if (panel) { setPanelId(panel.id); setRows(toRows(panel.id)); setTestName(item?.name ?? panel.label); }
    else { setTestName(item?.name ?? ''); if (!rows.some(r => r.free)) setRows([blank(0), blank(1), blank(2)]); }
  };
  const setRow = (id: string, patch: Partial<Row>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...patch, attention: patch.value !== undefined ? undefined : r.attention } : r)));

  const atDate = useMemo(() => new Date(at), [at]);
  // Live preview: what each row would save as, and its flag.
  const preview = useMemo(() => new Map(rows.map(r => [r.id, buildResultRows([r], { sex, at: Number.isNaN(atDate.getTime()) ? new Date() : atDate })])), [rows, sex, atDate]);

  const pickSlip = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    try {
      setSlip(await capturePhoto(f));
      setScanned(false); setScanError(null); setRows([]);
    } catch (e) { toast.error(messageOf(e, 'The photo could not be read')); }
  };

  const readSlip = async () => {
    if (!slip) return;
    setScanning(true); setScanError(null);
    try {
      const out = await scanLabSlip(slip.dataUrl);
      setScanned(true);
      setUnreadable(out.unreadable);
      setTestName(out.testName || (out.panelId ? PANEL_BY_ID[out.panelId]?.label : '') || '');
      setPanelId(out.panelId || '');
      if (out.sampleDate) setAt(toLocalInput(out.sampleDate));
      setRows(out.rows.map(r => ({ ...r, id: r.id, units: r.key ? unitsFor(r.key) : undefined, free: true })));
      if (!out.rows.length) setScanError('Claude found no results on this photo. Retake it closer and in good light, or type the results.');
    } catch (e) {
      setScanError(aiFailureReason(e));
    } finally {
      setScanning(false);
    }
  };

  const save = async (close: () => void) => {
    if (!user) { toast.error('Sign in to save results'); return; }
    if (!testName.trim()) { setError('Name the test'); fx.error(); return; }
    if (Number.isNaN(atDate.getTime()) || atDate.getTime() > Date.now() + 5 * 60_000) { setError('Give the date the sample was taken (not in the future)'); fx.error(); return; }
    const built = buildResultRows(rows, { sex, at: atDate });
    if (built.problems.length) { setError(built.problems.map(p => `${p.name}: ${p.problem}`).join(' · ')); fx.error(); return; }
    if (!built.results.length) { setError('Enter at least one result'); fx.error(); return; }
    fx.start();
    try {
      const slipRow = mode === 'scan' && slip
        ? photoRows([slip], { patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId, kind: 'lab_slip', takenAt: atDate.toISOString(), consentForPhotography: false, caption: `Lab slip: ${testName.trim()}`, problemId: problemId || undefined }, user)[0]
        : undefined;
      await saveResults({
        patient, testName: testName.trim(), panelId: panelId && panelId !== 'other' ? panelId : undefined, catalogCode: catalogCode || undefined,
        results: built.results, at: atDate, mode: mode === 'scan' ? 'scan' : 'typed',
        problemId: problemId || undefined, planItemId: planItemId || undefined, completePlanItem: !!planItemId && completePlanItem,
        investigationId: requestedId || undefined, slip: slipRow, admissionId,
      }, user);
      fx.done();
      toast.success(`${built.results.length} result${built.results.length === 1 ? '' : 's'} saved`);
      close();
    } catch (e) {
      setError(messageOf(e, 'Could not save'));
      fx.error();
    }
  };

  const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';
  const cell = 'w-full rounded border border-gray-300 px-1.5 py-1 text-sm';
  const flagChip = (f?: Flag) => f && f !== 'normal'
    ? <span className={`text-[10px] font-semibold uppercase ${f.startsWith('critical') ? 'text-red-700' : 'text-amber-700'}`}>{FLAG_LABEL[f]}</span>
    : f === 'normal' ? <span className="text-[10px] text-gray-500">normal</span> : null;

  const showForm = mode === 'type' || scanned;

  return (
    <Sheet onClose={onClose} label="Enter results" size="3xl" closeOnBackdrop={false}>
      {close => (
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-gray-900">Enter results</h3>
            <div role="tablist" aria-label="How to enter the results" className="inline-flex rounded-lg border overflow-hidden text-sm">
              <button type="button" role="tab" aria-selected={mode === 'type'} onClick={() => { setMode('type'); if (!rows.length) choosePanel('fbc'); }}
                className={`px-3 py-1.5 inline-flex items-center gap-1 ${mode === 'type' ? 'bg-sky-700 text-white' : 'bg-white text-gray-700'}`}><Keyboard size={14} /> Type results</button>
              <button type="button" role="tab" aria-selected={mode === 'scan'} onClick={() => { setMode('scan'); setRows([]); setScanned(false); }}
                className={`px-3 py-1.5 inline-flex items-center gap-1 ${mode === 'scan' ? 'bg-sky-700 text-white' : 'bg-white text-gray-700'}`}><Sparkles size={14} /> Scan with Claude</button>
            </div>
          </div>

          {mode === 'type' && (
            <div className="grid sm:grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-gray-600">Test
                <select className={field} value={panelId} onChange={e => choosePanel(e.target.value)}>
                  {LAB_PANELS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                  <option value="other">Other test from the catalogue…</option>
                </select>
              </label>
              {panelId === 'other' && (
                <label className="block text-xs font-medium text-gray-600">Catalogue test
                  <select className={field} value={catalogCode} onChange={e => chooseCatalog(e.target.value)}>
                    <option value="">Choose…</option>
                    {CATALOG_ITEMS.map(i => <option key={i.code} value={i.code}>{i.name}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          {mode === 'scan' && (
            <div className="rounded-lg border border-dashed border-gray-300 p-3 space-y-2">
              <p className="text-xs text-gray-600">Photograph the whole slip, flat and in good light. Claude reads the results only; no patient details are sent with the photo, and nothing is saved until you confirm the table.</p>
              <div className="flex flex-wrap items-center gap-3">
                {slip && <img src={slip.thumbDataUrl} alt="Lab slip" className="h-20 rounded border object-cover" />}
                <label className="btn btn-secondary text-sm cursor-pointer inline-flex items-center gap-1">
                  <Camera size={16} /> {slip ? 'Retake' : 'Photograph slip'}
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => void pickSlip(e.target.files)} />
                </label>
                <AsyncButton type="button" status={scanning ? 'working' : 'idle'} workingLabel="Claude is reading…" disabled={!slip || scanning} onClick={readSlip}
                  className="px-3 py-2 text-sm rounded-lg bg-indigo-700 text-white disabled:opacity-50">Read with Claude</AsyncButton>
              </div>
              {scanError && (
                <div className="rounded bg-amber-50 border border-amber-200 p-2 text-xs text-amber-900 space-y-1">
                  <p>{scanError}</p>
                  <button type="button" className="underline" onClick={() => { setMode('type'); choosePanel(panelId && panelId !== 'other' && PANEL_BY_ID[panelId] ? panelId : 'fbc'); }}>Type the results instead</button>
                </div>
              )}
              {unreadable.length > 0 && <p className="text-xs text-amber-800">Could not read: {unreadable.join('; ')}</p>}
            </div>
          )}

          {showForm && (<>
            <div className="grid sm:grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-gray-600">Test name on the record
                <input className={field} value={testName} onChange={e => setTestName(e.target.value)} />
              </label>
              <label className="block text-xs font-medium text-gray-600">Sample taken
                <input type="datetime-local" className={field} value={at} max={nowLocalInput()} onChange={e => setAt(e.target.value)} />
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[11px] text-gray-500 text-left">
                  <tr><th className="py-1 pr-2 font-medium">Component</th><th className="py-1 pr-2 font-medium">Value</th><th className="py-1 pr-2 font-medium">Unit</th><th className="py-1 pr-2 font-medium">Reference range</th><th className="py-1 font-medium">Flag</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map(r => {
                    const p = preview.get(r.id);
                    const res = p?.results[0];
                    const prob = p?.problems[0]?.problem;
                    return (
                      <tr key={r.id} className={r.attention || prob ? 'bg-amber-50' : ''}>
                        <td className="py-1 pr-2 align-top min-w-[8rem]">
                          {r.free ? <input aria-label="Component name" className={cell} value={r.name} onChange={e => setRow(r.id, { name: e.target.value, key: undefined })} /> : <span className="text-gray-800">{r.name}</span>}
                          {r.attention && <span className="block text-[10px] text-amber-800">{r.attention}</span>}
                          {prob && <span className="block text-[10px] text-red-700">{prob}</span>}
                        </td>
                        <td className="py-1 pr-2 align-top min-w-[6rem]">
                          {r.options ? (
                            <select aria-label={`${r.name} value`} className={cell} value={r.value} onChange={e => setRow(r.id, { value: e.target.value })}>
                              <option value="" />
                              {r.options.map(o => <option key={o} value={o}>{o}</option>)}
                            </select>
                          ) : r.multiline ? (
                            <textarea aria-label={`${r.name} value`} rows={2} className={cell} value={r.value} onChange={e => setRow(r.id, { value: e.target.value })} />
                          ) : (
                            <input aria-label={`${r.name} value`} className={cell} inputMode={r.key && !r.free ? 'decimal' : undefined} value={r.value} onChange={e => setRow(r.id, { value: e.target.value })} />
                          )}
                        </td>
                        <td className="py-1 pr-2 align-top min-w-[5rem]">
                          {r.units && r.units.length > 1 && !r.free ? (
                            <select aria-label={`${r.name} unit`} className={cell} value={r.unit} onChange={e => setRow(r.id, { unit: e.target.value })}>
                              {r.units.map(u => <option key={u} value={u}>{u || '—'}</option>)}
                            </select>
                          ) : r.options || r.multiline ? <span className="text-gray-400">—</span> : (
                            <input aria-label={`${r.name} unit`} className={cell} value={r.unit ?? ''} onChange={e => setRow(r.id, { unit: e.target.value })} />
                          )}
                        </td>
                        <td className="py-1 pr-2 align-top min-w-[7rem]">
                          {r.options || r.multiline ? <span className="text-gray-400">—</span> : (<>
                            <input aria-label={`${r.name} printed range`} className={cell} value={r.referenceRange ?? ''} placeholder={r.rangeText ? `app: ${r.rangeText}` : 'printed range'} onChange={e => setRow(r.id, { referenceRange: e.target.value })} />
                            {!r.free && r.hasRange === false && <span className="block text-[10px] text-amber-700">No app range: type the printed one</span>}
                          </>)}
                        </td>
                        <td className="py-1 pr-2 align-top whitespace-nowrap">{res ? flagChip(flagOfResult(res)) : null}</td>
                        <td className="py-1 align-top">
                          {r.free && <button type="button" aria-label="Remove row" onClick={() => setRows(rs => rs.filter(x => x.id !== r.id))} className="p-1 text-gray-400 hover:text-red-600"><Trash2 size={14} /></button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {(panelId === 'other' || mode === 'scan') && (
                <button type="button" onClick={() => setRows(rs => [...rs, blank(rs.length)])} className="mt-1 text-xs text-sky-700 inline-flex items-center gap-1"><Plus size={12} /> Add a row</button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-2">
              {offered.length > 0 && (
                <label className="block text-xs font-medium text-gray-600">For problem (optional)
                  <select className={field} value={problemId} onChange={e => setProblemId(e.target.value)}>
                    <option value="">Not linked</option>
                    {offered.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
              )}
              {openItems.length > 0 && (
                <label className="block text-xs font-medium text-gray-600">Answers plan item (optional)
                  <select className={field} value={planItemId} onChange={e => { setPlanItemId(e.target.value); const it = openItems.find(i => i.id === e.target.value); if (it?.problemId && !problemId) setProblemId(it.problemId); }}>
                    <option value="">—</option>
                    {openItems.map(i => <option key={i.id} value={i.id}>{i.text}</option>)}
                  </select>
                  {planItemId && <span className="mt-1 flex items-center gap-1 font-normal"><input type="checkbox" checked={completePlanItem} onChange={e => setCompletePlanItem(e.target.checked)} /> Mark the plan item done</span>}
                </label>
              )}
              {requested.length > 0 && (
                <label className="block text-xs font-medium text-gray-600">Completes a requested investigation (optional)
                  <select className={field} value={requestedId} onChange={e => setRequestedId(e.target.value)}>
                    <option value="">No — save as a new result</option>
                    {requested.map(i => <option key={i.id} value={i.id}>{i.typeName || i.name || String(i.type)} · requested {new Date(i.requestedAt).toLocaleDateString()}</option>)}
                  </select>
                </label>
              )}
            </div>
          </>)}

          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={close} className="px-3 py-2 text-sm rounded-lg border">Cancel</button>
            {showForm && (
              <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={() => save(close)}
                className="px-4 py-2 text-sm rounded-lg bg-sky-700 text-white">{mode === 'scan' ? 'Confirm and save' : 'Save results'}</AsyncButton>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
};

export default ResultsEntrySheet;
