/**
 * The structured post-operative note form (workflow step 11).
 *
 * Top: the surgeon's account (typed or dictated) and "Structure with Claude".
 * Then every field of the owner's spec, grouped as the spec groups them, with
 * the checks above the Save button: red ones stop the save, amber ones do not.
 * Claude only fills the form; the surgeon reviews and saves it.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { AlertTriangle, ArrowDown, ArrowUp, Loader2, Plus, ShieldAlert, Sparkles, Trash2, X } from 'lucide-react';
import { VoiceDictation } from '../../../components/common/VoiceDictation';
import { OTHER_PAIRS, TIME_PAIRS } from './checks';
import { requestStructuredNote } from './extract';
import { mergeAiDraft } from './merge';
import {
  FIELDS, SECTIONS, emptyDrain, emptyHeldMedication, emptyPrepStep, emptySpecimen,
  type FieldSpec, type NoteProblem, type NoteValue, type StructuredPostOpNote,
} from './types';
import { V, vocabLabel, type VocabName } from './vocab';

interface Props {
  value: StructuredPostOpNote;
  onChange: (next: StructuredPostOpNote) => void;
  problems: NoteProblem[];
  /** yyyy-MM-dd of the operation, for resolving "at 6pm" in the dictation. */
  operationDate: string;
  /** The patient's own identifiers, removed before the text leaves the device. */
  identifiers: Array<string | null | undefined>;
  /**
   * Fields the host page already shows (e.g. the full form's own findings box).
   * They are not drawn here, but Claude still fills them through onChange.
   */
  hiddenFields?: string[];
  /** The host page has its own specimens list (with lab-request ticks). */
  hideSpecimens?: boolean;
}

/** Fields shown only when their parent choice needs them (or they already hold a value). */
const SHOW_IF: Record<string, (n: StructuredPostOpNote['note']) => boolean> = {
  ...Object.fromEntries(OTHER_PAIRS.map(([multi, other]) => [other, n => Array.isArray(n[multi]) && (n[multi] as string[]).includes('OTHER')])),
  ...Object.fromEntries(TIME_PAIRS.map(([timing, at, when]) => [when, n => n[timing] === at])),
  hairRemovalOther: n => n.hairRemovalMethod === 'OTHER',
  sutureMaterialOther: n => n.sutureMaterial === 'OTHER',
  analgesiaOther: n => n.analgesiaPlan === 'OTHER',
  implantDetails: n => n.implantPlaced === true,
  complicationDetails: n => n.complicationOccurred === true,
  procedureChangeReason: n => n.procedureChanged === true,
  vteWithheldReason: n => n.vtePlan === 'DEFERRED' || n.vtePlan === 'NOT_INDICATED',
};

const inputCls = 'w-full border rounded-lg px-3 py-2 text-sm';
const isoToLocal = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : format(d, "yyyy-MM-dd'T'HH:mm"); };
const localToIso = (local: string) => (local ? new Date(local).toISOString() : null);
const filled = (v: NoteValue | undefined) => !(v == null || v === '' || (Array.isArray(v) && v.length === 0));

function Field({ spec, value, onChange, flagged }: { spec: FieldSpec; value: NoteValue | undefined; onChange: (v: NoteValue) => void; flagged: boolean }) {
  const ring = flagged ? ' border-red-400 ring-1 ring-red-300' : '';
  const label = <label className="block text-xs font-medium text-gray-700 mb-1">{spec.label}</label>;
  switch (spec.kind) {
    case 'longtext':
      return <div className="sm:col-span-2">{label}<textarea rows={5} className={inputCls + ring} value={(value as string) ?? ''} onChange={e => onChange(e.target.value || null)} /></div>;
    case 'number':
      return <div>{label}<input type="number" inputMode="decimal" className={inputCls + ring} value={value == null ? '' : String(value)}
        onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} /></div>;
    case 'datetime':
      return <div>{label}<input type="datetime-local" className={inputCls + ring} value={value ? isoToLocal(String(value)) : ''} onChange={e => onChange(localToIso(e.target.value))} /></div>;
    case 'bool':
      return (
        <div>{label}
          <div className={'inline-flex rounded-lg border overflow-hidden text-sm' + ring}>
            {([[true, 'Yes'], [false, 'No'], [null, 'Not stated']] as const).map(([v, t]) => (
              <button key={t} type="button" onClick={() => onChange(v)}
                className={`px-3 py-1.5 ${value === v || (v === null && value == null) ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{t}</button>
            ))}
          </div>
        </div>
      );
    case 'enum':
      return (
        <div>{label}
          <select className={inputCls + ring} value={(value as string) ?? ''} onChange={e => onChange(e.target.value || null)}>
            <option value="">— not stated —</option>
            {V[spec.vocab as VocabName].map(c => <option key={c} value={c}>{vocabLabel(c)}</option>)}
          </select>
        </div>
      );
    case 'multi': {
      const sel = Array.isArray(value) ? value : [];
      return (
        <div className="sm:col-span-2">{label}
          <div className={'flex flex-wrap gap-1.5 rounded-lg' + (flagged ? ' p-1 ring-1 ring-red-300' : '')}>
            {V[spec.vocab as VocabName].map(c => {
              const on = sel.includes(c);
              return (
                <button key={c} type="button" onClick={() => onChange(on ? sel.filter(x => x !== c) : [...sel, c])}
                  className={`px-2.5 py-1 rounded-full border text-xs ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white text-gray-700 hover:border-blue-400'}`}>
                  {vocabLabel(c)}
                </button>
              );
            })}
          </div>
        </div>
      );
    }
    default:
      return <div>{label}<input className={inputCls + ring} value={(value as string) ?? ''} onChange={e => onChange(e.target.value || null)} /></div>;
  }
}

type RowCol<T> = { key: keyof T & string; label: string; vocab?: VocabName; time?: boolean };

function RowList<T extends object>({ title, rows, cols, onChange, make, ordered, flaggedPrefix, problemKeys }: {
  title: string; rows: T[]; cols: RowCol<T>[]; onChange: (rows: T[]) => void; make: (i: number) => T;
  ordered?: boolean; flaggedPrefix: string; problemKeys: Set<string>;
}) {
  const set = (i: number, k: keyof T, v: string | null) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const renumber = (list: T[]) => (ordered ? list.map((r, i) => ({ ...r, sequence: i + 1 })) : list);
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(renumber(next));
  };
  return (
    <div className="mt-3">
      <h4 className="text-xs font-bold text-gray-800 mb-1">{title}</h4>
      {rows.length === 0 && <p className="text-xs text-gray-500 mb-1">None recorded.</p>}
      {rows.map((r, i) => {
        const flagged = [...problemKeys].some(k => k === `${flaggedPrefix}.${i}` || k.startsWith(`${flaggedPrefix}.${i}.`));
        return (
          <div key={i} className={`border rounded-lg p-2 mb-2 bg-gray-50 ${flagged ? 'border-red-400' : ''}`}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold text-gray-700">{ordered ? `Step ${i + 1}` : `${title.replace(/s$/, '')} ${i + 1}`}</span>
              <span className="flex gap-1">
                {ordered && <>
                  <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="p-1 text-gray-500 hover:text-gray-800"><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="p-1 text-gray-500 hover:text-gray-800"><ArrowDown className="w-3.5 h-3.5" /></button>
                </>}
                <button type="button" aria-label="Remove" onClick={() => onChange(renumber(rows.filter((_, j) => j !== i)))} className="p-1 text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {cols.map(c => {
                const v = r[c.key] as unknown as string | null;
                return (
                  <div key={c.key}>
                    <label className="block text-[11px] text-gray-600">{c.label}</label>
                    {c.vocab ? (
                      <select className="w-full border rounded px-2 py-1 text-sm" value={v ?? ''} onChange={e => set(i, c.key, e.target.value || null)}>
                        <option value="">—</option>
                        {V[c.vocab].map(x => <option key={x} value={x}>{vocabLabel(x)}</option>)}
                      </select>
                    ) : c.time ? (
                      <input type="datetime-local" className="w-full border rounded px-2 py-1 text-sm" value={v ? isoToLocal(v) : ''} onChange={e => set(i, c.key, localToIso(e.target.value))} />
                    ) : (
                      <input className="w-full border rounded px-2 py-1 text-sm" value={v ?? ''} onChange={e => set(i, c.key, e.target.value || null)} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...rows, make(rows.length + 1)])} className="text-sm text-blue-600 hover:text-blue-800 flex items-center gap-1">
        <Plus className="w-4 h-4" /> Add {ordered ? 'step' : title.toLowerCase().replace(/s$/, '')}
      </button>
    </div>
  );
}

export function StructuredPostOpNoteEditor({ value, onChange, problems, operationDate, identifiers, hiddenFields = [], hideSpecimens = false }: Props) {
  const [busy, setBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const n = value.note;
  const setField = (k: string, v: NoteValue) => onChange({ ...value, note: { ...n, [k]: v } });
  const problemKeys = new Set(problems.map(p => p.field));
  const blocking = problems.filter(p => p.severity === 'blocking');
  const advisory = problems.filter(p => p.severity === 'advisory');

  const structure = async () => {
    setBusy(true);
    setAiError(null);
    try {
      const draft = await requestStructuredNote({ dictation: value.dictation ?? '', operationDate, identifiers });
      onChange(mergeAiDraft(value, draft));
    } catch (e) {
      setAiError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const extras: Partial<Record<string, JSX.Element>> = {
    hair: (
      <RowList title="Skin preparation (one row per step, in order)" ordered rows={value.prepSteps} onChange={prepSteps => onChange({ ...value, prepSteps })}
        make={emptyPrepStep} flaggedPrefix="prepSteps" problemKeys={problemKeys}
        cols={[{ key: 'kind', label: 'Step', vocab: 'prepKind' }, { key: 'agent', label: 'Agent', vocab: 'prepAgent' }, { key: 'agentOther', label: 'Other agent' },
          { key: 'dryingMethod', label: 'Dried with', vocab: 'dryingMethod' }, { key: 'site', label: 'Site' }, { key: 'notes', label: 'Notes' }]} />
    ),
    closure: (
      <>
        <RowList title="Drains" rows={value.drains} onChange={drains => onChange({ ...value, drains })} make={emptyDrain} flaggedPrefix="drains" problemKeys={problemKeys}
          cols={[{ key: 'drainType', label: 'Type', vocab: 'drainType' }, { key: 'drainTypeOther', label: 'Other type' }, { key: 'site', label: 'Site (required)' },
            { key: 'sizeFr', label: 'Size (Fr)' }, { key: 'suction', label: 'Suction', vocab: 'suction' }, { key: 'fixation', label: 'Fixation' },
            { key: 'monitoring', label: 'Monitoring' }, { key: 'removalCriteria', label: 'Remove when' }]} />
        {!hideSpecimens && <RowList title="Specimens" rows={value.specimens} onChange={specimens => onChange({ ...value, specimens })} make={emptySpecimen} flaggedPrefix="specimens" problemKeys={problemKeys}
          cols={[{ key: 'label', label: 'Label (required)' }, { key: 'description', label: 'Description (required)' }, { key: 'site', label: 'Site' },
            { key: 'destination', label: 'Sent to', vocab: 'destination' }, { key: 'destinationOther', label: 'Other destination' }]} />}
      </>
    ),
    oralMeds: (
      <RowList title="Held medicines" rows={value.heldMedications} onChange={heldMedications => onChange({ ...value, heldMedications })} make={emptyHeldMedication}
        flaggedPrefix="heldMedications" problemKeys={problemKeys}
        cols={[{ key: 'drugName', label: 'Drug' }, { key: 'previousDose', label: 'Usual dose' }, { key: 'reasonHeld', label: 'Why held' },
          { key: 'restartInstruction', label: 'Restart', vocab: 'restartInstruction' }, { key: 'restartAt', label: 'Restart at', time: true }, { key: 'restartOther', label: 'Other instruction' }]} />
    ),
  };

  return (
    <div className="space-y-4">
      {/* The surgeon's account */}
      <div className="border rounded-lg p-4 bg-indigo-50/40">
        <VoiceDictation
          label="Account of the operation (type or dictate)"
          value={value.dictation ?? ''}
          onChange={t => onChange({ ...value, dictation: t })}
          rows={6}
          medicalContext="clinical_notes"
          showAIEnhance={false}
          showScanToText={false}
          placeholder="e.g. Under GA, supine. Cleaned with cetrimide then savlon, dried with sterile gauze, prepped with povidone iodine and draped. Elliptical incision over the right forearm..."
          helpText="Claude sorts what you said into the fields below. It never adds a fact you did not state; anything unclear is listed for you to check."
        />
        <div className="flex flex-wrap items-center gap-3 mt-2">
          <button type="button" onClick={structure} disabled={busy || !(value.dictation ?? '').trim()}
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-2 text-sm">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {busy ? 'Structuring…' : 'Structure with Claude'}
          </button>
          {value.ai && <span className="text-xs text-indigo-700">Fields drafted by Claude: check each one before saving.</span>}
        </div>
        {aiError && <p className="text-sm text-red-700 mt-2">{aiError} You can still fill the fields by hand.</p>}
      </div>

      {/* Things a human must look at */}
      {value.unresolved.length > 0 && (
        <div className="border border-gray-300 rounded-lg p-3 bg-gray-50">
          <h4 className="text-sm font-bold text-gray-800 mb-1">Check these ({value.unresolved.length})</h4>
          <ul className="space-y-1">
            {value.unresolved.map((u, i) => (
              <li key={i} className="text-sm text-gray-800 flex items-start gap-2">
                <span className="flex-1">• {u}</span>
                <button type="button" aria-label="Done" title="Checked" onClick={() => onChange({ ...value, unresolved: value.unresolved.filter((_, j) => j !== i) })}
                  className="text-gray-500 hover:text-gray-800"><X className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* The fields */}
      {SECTIONS.map(sec => {
        const specs = FIELDS.filter(f => f.section === sec.id && !hiddenFields.includes(f.key))
          .filter(f => !SHOW_IF[f.key] || SHOW_IF[f.key](n) || filled(n[f.key]));
        const count = FIELDS.filter(f => f.section === sec.id && filled(n[f.key]) && !(f.key === 'hairRemoval' && n[f.key] === 'NOT_RECORDED')).length;
        const flagged = FIELDS.some(f => f.section === sec.id && problemKeys.has(f.key));
        return (
          <details key={sec.id} open={sec.id === 'operation' || flagged || count > 0} className={`border rounded-lg ${flagged ? 'border-red-300' : ''}`}>
            <summary className="cursor-pointer select-none px-4 py-2 text-sm font-semibold text-gray-800 flex items-center justify-between">
              <span>{sec.orders && <span className="text-xs font-normal text-gray-500 mr-1">Orders ·</span>}{sec.title}</span>
              <span className="text-xs font-normal text-gray-500">{count ? `${count} filled` : 'empty'}</span>
            </summary>
            <div className="px-4 pb-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {specs.map(spec => <Field key={spec.key} spec={spec} value={n[spec.key]} onChange={v => setField(spec.key, v)} flagged={problemKeys.has(spec.key)} />)}
              </div>
              {extras[sec.id]}
            </div>
          </details>
        );
      })}

      {/* The checks */}
      {(blocking.length > 0 || advisory.length > 0) && (
        <div className="space-y-2">
          {blocking.length > 0 && (
            <div className="border border-red-300 bg-red-50 rounded-lg p-3">
              <h4 className="text-sm font-bold text-red-800 flex items-center gap-1"><ShieldAlert className="w-4 h-4" /> Must be fixed before saving</h4>
              <ul className="mt-1 text-sm text-red-800 list-disc pl-5">{blocking.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
            </div>
          )}
          {advisory.length > 0 && (
            <div className="border border-amber-300 bg-amber-50 rounded-lg p-3">
              <h4 className="text-sm font-bold text-amber-800 flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> Please check (you may still save)</h4>
              <ul className="mt-1 text-sm text-amber-900 list-disc pl-5">{advisory.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
