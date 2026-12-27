/**
 * The dressing protocol for the wound's phase, in every wound review: the
 * phase (suggested from the wound bed, always the reviewer's choice), the
 * unit's steps, and the materials to provide until the next review with
 * editable quantities. The reviewer approves it; only then can it be
 * exported. Any edit drops the approval.
 */
import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CheckCircle2, Download, Loader2, Plus, Trash2 } from 'lucide-react';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { FollowUpVisit } from '../../procedureReview/types';
import type { PDFPatientInfo } from '../../../../utils/pdfUtils';
import {
  DRESSING_PHASES, MATERIAL_AMOUNTS_CONFIRMED, OPTIONAL_MATERIALS, PROTOCOL_MATERIALS, approvedDressingProtocol, approveRecord,
  daysToNextReview, draftRecord, editRecord, isApproved, phaseProtocol, quantityFor, suggestPhase,
  type DressingPhase, type DressingProtocolRecord, type MaterialLine,
} from '../../procedureReview/dressingProtocol';
import { exportDressingProtocolPDF } from '../../procedureReview/dressingProtocolPdf';

export interface DressingProtocolPanelProps {
  answers: EncounterAnswers;
  followUp: readonly FollowUpVisit[];
  reviewName: string;
  patient: PDFPatientInfo;
  hospitalName?: string;
  /** The approved record kept on the review, if any. */
  stored?: DressingProtocolRecord;
  /** False on a review entered in error. */
  canApprove: boolean;
  approver: { id?: string; name?: string } | null;
  /** Saves the review if needed, then keeps the approved record. True when kept. */
  onApprove: (r: DressingProtocolRecord) => Promise<boolean>;
}

const plural = (n: number, unit: string) => `${unit}${n === 1 ? '' : 's'}`;

export const DressingProtocolPanel: React.FC<DressingProtocolPanelProps> = ({
  answers, followUp, reviewName, patient, hospitalName, stored, canApprove, approver, onApprove,
}) => {
  const suggestion = useMemo(() => suggestPhase(answers), [answers]);
  const defaultDays = useMemo(() => daysToNextReview(followUp), [followUp]);
  const [record, setRecord] = useState<DressingProtocolRecord | null>(stored ?? (suggestion ? draftRecord(suggestion.phase, defaultDays, answers) : null));
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState('');

  // The approved record, once kept, is what the panel shows.
  useEffect(() => { if (stored) setRecord(stored); }, [stored]);
  // Before the reviewer has chosen, follow the wound bed as it is recorded.
  useEffect(() => {
    if (!record && suggestion) setRecord(draftRecord(suggestion.phase, defaultDays, answers));
  }, [suggestion?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const choosePhase = (phase: DressingPhase) => setRecord(draftRecord(phase, record?.days ?? defaultDays, answers));
  const setDays = (days: number) => {
    if (!record) return;
    const d = Math.max(1, Math.min(90, Math.round(days) || 1));
    // A new period recomputes the quantities from the per-change amounts.
    setRecord(draftRecord(record.phase, d, answers));
  };
  const setMaterials = (materials: MaterialLine[]) => record && setRecord(editRecord(record, { materials }));
  const setQty = (id: string, q: number) => record && setMaterials(record.materials.map(m => (m.id === id ? { ...m, quantity: Math.max(0, Math.round(q) || 0) } : m)));
  const remove = (id: string) => record && setMaterials(record.materials.filter(m => m.id !== id));
  const addable = [...PROTOCOL_MATERIALS, ...OPTIONAL_MATERIALS].filter(s => !record?.materials.some(m => m.id === s.id));
  const add = () => {
    const s = addable.find(x => x.id === extra);
    if (!s || !record) return;
    setMaterials([...record.materials, { id: s.id, name: s.name, unit: s.unit, quantity: quantityFor(s, record.changes) || 1 }]);
    setExtra('');
  };

  const approved = isApproved(record);
  const p = record ? phaseProtocol(record.phase) : null;

  const approve = async () => {
    if (!record || !approver?.name) { toast.error('Sign in to approve'); return; }
    setBusy(true);
    try {
      const r = approveRecord(record, { id: approver.id, name: approver.name }, new Date().toISOString());
      if (await onApprove(r)) { setRecord(r); toast.success('Dressing protocol approved'); }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not approve'); }
    finally { setBusy(false); }
  };
  const exportPdf = () => {
    const a = approvedDressingProtocol({ dressingProtocol: record });
    if (!a) return;
    const site = answers['core.wound_site'];
    exportDressingProtocolPDF({ protocol: a, patient, hospitalName, reviewName, site: typeof site === 'string' && site ? site : undefined, date: new Date() });
  };

  return (
    <div className="bg-white rounded-xl border p-4 space-y-3" data-testid="dressing-protocol-panel">
      <div>
        <p className="text-sm font-semibold text-gray-900">Dressing protocol</p>
        <p className="text-xs text-gray-500">The unit's steps for the wound's phase, and what to provide until the next review. Approve it before export.</p>
      </div>

      <div>
        <p className="text-sm text-gray-800 mb-1">Wound phase</p>
        <div className="flex flex-wrap gap-1.5">
          {DRESSING_PHASES.map(ph => (
            <button key={ph} type="button" onClick={() => choosePhase(ph)} data-testid={`dressing-phase-${ph}`}
              className={`px-3 py-1.5 rounded-lg border text-xs ${record?.phase === ph ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-200'}`}>
              {phaseProtocol(ph).label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-gray-500 mt-1">
          {suggestion ? `Suggested from the wound bed: ${phaseProtocol(suggestion.phase).label} (${suggestion.why}).` : 'Record the tissue in the wound bed for a suggestion, or choose the phase.'}
        </p>
      </div>

      {record && p && (
        <>
          <div className="text-xs bg-gray-50 rounded-lg p-2 space-y-1">
            <p><b>{p.label}</b>: {p.description}. Looks like: {p.looksLike}.</p>
            <p>Dressing: <b>{p.frequency}</b></p>
            <ul className="list-none space-y-0.5">
              {record.steps.map((s, i) => <li key={i} className={s.startsWith('──') ? 'font-semibold mt-1' : ''}>{s}</li>)}
            </ul>
            {record.draftSteps.length > 0 && (
              <ul className="list-none space-y-0.5 text-amber-800">
                {record.draftSteps.map((s, i) => <li key={i} className={s.startsWith('──') ? 'font-semibold mt-1' : ''}>{s}</li>)}
              </ul>
            )}
          </div>

          <label className="block text-sm">Days until the next review
            <input type="number" min={1} max={90} value={record.days} onChange={e => setDays(Number(e.target.value))}
              className="w-24 border rounded-lg p-1.5 text-sm ml-2" data-testid="dressing-days" />
            <span className="text-xs text-gray-500 ml-2">{record.changes} dressing {plural(record.changes, 'change')}</span>
          </label>

          <div>
            <p className="text-sm text-gray-800 mb-1">Dressing materials to provide</p>
            <table className="w-full text-sm">
              <tbody>
                {record.materials.map(m => (
                  <tr key={m.id} className="border-t">
                    <td className="py-1 pr-2">{m.name}</td>
                    <td className="py-1 whitespace-nowrap">
                      <input type="number" min={0} value={m.quantity} onChange={e => setQty(m.id, Number(e.target.value))}
                        className="w-16 border rounded p-1 text-sm" aria-label={`${m.name} quantity`} data-testid={`dressing-qty-${m.id}`} />
                      <span className="text-xs text-gray-500 ml-1">{plural(m.quantity, m.unit)}</span>
                    </td>
                    <td className="py-1 text-right">
                      <button type="button" onClick={() => remove(m.id)} aria-label={`Remove ${m.name}`} className="text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {addable.length > 0 && (
              <div className="flex gap-2 mt-2">
                <select value={extra} onChange={e => setExtra(e.target.value)} className="border rounded-lg p-1.5 text-sm flex-1" data-testid="dressing-add-item">
                  <option value="">Add an item…</option>
                  {addable.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <button type="button" onClick={add} disabled={!extra} className="px-3 py-1.5 border rounded-lg text-sm flex items-center gap-1 disabled:opacity-50"><Plus className="w-4 h-4" /> Add</button>
              </div>
            )}
            {!MATERIAL_AMOUNTS_CONFIRMED && <p className="text-[11px] text-amber-700 mt-1">Quantities are suggested per dressing change (DRAFT): check and change them before approving.</p>}
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            {!approved && canApprove && (
              <button type="button" onClick={approve} disabled={busy || !record.materials.length} data-testid="dressing-approve"
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm flex items-center gap-2 disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Approve dressing protocol
              </button>
            )}
            <button type="button" onClick={exportPdf} disabled={!approved} data-testid="dressing-export"
              title={approved ? undefined : 'Approve the dressing protocol first'}
              className="px-4 py-2 border rounded-lg text-sm flex items-center gap-2 disabled:opacity-50">
              <Download className="w-4 h-4" /> Export dressing protocol
            </button>
            {approved
              ? <span className="text-xs text-green-700">Approved by {record.approvedBy}, {record.approvedAt!.slice(0, 16).replace('T', ' ')}</span>
              : <span className="text-xs text-gray-500">Not yet approved{stored ? ' (changed since the last approval)' : ''}.</span>}
          </div>
        </>
      )}
    </div>
  );
};

export default DressingProtocolPanel;
