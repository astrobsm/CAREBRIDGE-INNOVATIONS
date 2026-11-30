/**
 * Implants in situ — the patient's implant register (derived from the
 * treatment histories and this practice's operations, corrected and extended
 * by hand). The card sits with the patient's summary cards; the banner is the
 * one-line version for the pre-op package and other headers.
 */
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../../components/motion';
import { messageOf } from '../../clerking/lifecycle';
import { saveImplantRecord } from '../../services/stagedCareService';
import { implantText, inSitu, type ImplantEntry, type ImplantStatus } from '../../stagedCare/implants';
import { IMPLANT_LABELS, SIDES, SITES, WHERE_OPTIONS, type ApproxDate } from '../../stagedCare/vocabulary';
import { ApproxDateInput } from './PriorTreatmentEditor';
import { usePatientImplants } from './useStagedCare';

const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm';

/** One line for headers and the pre-op package; nothing when no implant is in situ. */
export const ImplantsInSituBanner: React.FC<{ patientId: string; className?: string }> = ({ patientId, className = '' }) => {
  const register = usePatientImplants(patientId);
  const live = inSitu(register ?? []);
  if (!live.length) return null;
  return (
    <p className={`text-xs rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-2 py-1.5 ${className}`} data-testid="implants-in-situ">
      <strong>Implants in situ:</strong> {live.map(implantText).join('; ')}
    </p>
  );
};

export const PatientImplantsCard: React.FC<{ patientId: string; hospitalId?: string }> = ({ patientId, hospitalId }) => {
  const register = usePatientImplants(patientId);
  const [edit, setEdit] = useState<{ entry?: ImplantEntry } | null>(null);
  if (!register) return null;
  const live = inSitu(register);
  const past = register.filter(e => e.status !== 'in_situ');
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4" data-testid="implants-card">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-sm font-semibold text-gray-800">Implants in situ <span className="font-normal text-gray-500">· {live.length}</span></h3>
        <button type="button" onClick={() => setEdit({})} className="px-2 py-0.5 text-xs rounded border border-gray-400 text-gray-700">＋ Add</button>
      </div>
      {live.length === 0 && <p className="text-xs text-gray-500">None recorded.</p>}
      <ul className="space-y-1">
        {live.map(e => (
          <li key={e.key} className="flex items-start justify-between gap-2 text-xs">
            <span className="min-w-0"><span className="text-gray-900 font-medium">{implantText(e)}</span><span className="block text-[11px] text-gray-500">{e.sourceLabel}{e.note ? ` · ${e.note}` : ''}</span></span>
            <button type="button" onClick={() => setEdit({ entry: e })} className="shrink-0 text-[11px] underline text-gray-600">Update</button>
          </li>
        ))}
      </ul>
      {past.length > 0 && (
        <details className="mt-2 text-[11px] text-gray-600"><summary className="cursor-pointer">Removed / not present ({past.length})</summary>
          <ul className="mt-1 space-y-0.5">{past.map(e => <li key={e.key}>{implantText(e)} <span className="text-gray-400">({e.sourceLabel})</span></li>)}</ul>
        </details>
      )}
      {edit && <ImplantSheet patientId={patientId} hospitalId={hospitalId} entry={edit.entry} onClose={() => setEdit(null)} />}
    </div>
  );
};

const ImplantSheet: React.FC<{ patientId: string; hospitalId?: string; entry?: ImplantEntry; onClose: () => void }> = ({ patientId, hospitalId, entry, onClose }) => {
  const { user } = useAuth();
  const fx = useActionStatus();
  const [type, setType] = useState(entry?.type ?? '');
  const [site, setSite] = useState(entry?.site ?? '');
  const [side, setSide] = useState(entry?.side ?? '');
  const [placedOn, setPlacedOn] = useState<ApproxDate | undefined>(entry?.since);
  const [placedWhere, setPlacedWhere] = useState(entry?.placedWhere ?? '');
  const [status, setStatus] = useState<ImplantStatus>(entry?.status ?? 'in_situ');
  const [removedOn, setRemovedOn] = useState<ApproxDate | undefined>(entry?.removedOn);
  const [note, setNote] = useState(entry?.note ?? '');
  const save = async (close: () => void) => {
    if (!user) { toast.error('Sign in first'); return; }
    fx.start();
    try {
      await saveImplantRecord({
        id: entry?.recordId, patientId, hospitalId, derivedKey: entry && entry.source !== 'manual' ? entry.key : undefined,
        type, site: site || undefined, side: side || undefined, placedOn, placedWhere: placedWhere || undefined,
        status, removedOn: status === 'removed' ? removedOn : undefined, note: note.trim() || undefined,
      }, user);
      fx.done();
      toast.success('Implant register updated');
      close();
    } catch (e) { toast.error(messageOf(e, 'Could not save')); fx.error(); }
  };
  return (
    <Sheet onClose={onClose} label={entry ? 'Update implant' : 'Add implant'} size="lg" closeOnBackdrop={false}>
      {close => (
        <div className="p-4 space-y-3">
          <h3 className="text-base font-semibold text-gray-900">{entry ? 'Update implant' : 'Add an implant'}</h3>
          {entry && <p className="text-[11px] text-gray-500">From: {entry.sourceLabel}. Your correction is kept beside the original record.</p>}
          <label className="block text-xs font-medium text-gray-600">Implant
            <select className={field} value={type} onChange={e => setType(e.target.value)}>
              <option value="">— choose —</option>
              {[...new Set([...(type && !IMPLANT_LABELS.includes(type) ? [type] : []), ...IMPLANT_LABELS])].map(l => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-gray-600">Site
              <select className={field} value={site} onChange={e => setSite(e.target.value)}><option value="">—</option>{SITES.map(s => <option key={s}>{s}</option>)}</select>
            </label>
            <label className="block text-xs font-medium text-gray-600">Side
              <select className={field} value={side} onChange={e => setSide(e.target.value)}><option value="">—</option>{SIDES.map(s => <option key={s}>{s}</option>)}</select>
            </label>
          </div>
          <ApproxDateInput label="Placed" value={placedOn} onChange={setPlacedOn} />
          <label className="block text-xs font-medium text-gray-600">Where
            <select className={field} value={placedWhere} onChange={e => setPlacedWhere(e.target.value)}><option value="">—</option>{WHERE_OPTIONS.map(s => <option key={s}>{s}</option>)}</select>
          </label>
          <label className="block text-xs font-medium text-gray-600">Status
            <select className={field} value={status} onChange={e => setStatus(e.target.value as ImplantStatus)}>
              <option value="in_situ">In situ</option><option value="removed">Removed</option><option value="not_present">Not present (recorded in error)</option>
            </select>
          </label>
          {status === 'removed' && <ApproxDateInput label="Removed" value={removedOn} onChange={setRemovedOn} />}
          <label className="block text-xs font-medium text-gray-600">Note
            <input className={field} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. gentamicin + vancomycin articulating spacer; MRI conditional" />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="px-3 py-2 text-sm rounded-lg border">Cancel</button>
            <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" disabled={!type} onClick={() => save(close)} className="px-4 py-2 text-sm rounded-lg bg-indigo-700 text-white disabled:opacity-50">Save</AsyncButton>
          </div>
        </div>
      )}
    </Sheet>
  );
};

export default PatientImplantsCard;
