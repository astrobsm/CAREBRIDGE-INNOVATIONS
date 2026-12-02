/**
 * Medication harmonisation: the app's proposal (continue / start / stop /
 * change, with reason and source), the safety flags, the doctor's decision on
 * each line, the preview of every write, and approval. After approval: the
 * final list and the harmonised prescription PDF.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { messageOf } from '../../clinical/clerking/lifecycle';
import { medText } from '../medParse';
import { needsDecision, decisionFor } from '../reconcile';
import { MED_SOURCE_LABEL, type FlagSeverity, type LineApproval, type MdtEntry, type MedLineValues, type ProposedLine, type SafetyFlag } from '../records';
import { approveHarmonisation, canApproveMdt, downloadPrescriptionPdf, previewApproval, refreshProposal, type ApprovalPreview } from '../service';
import { usePrescribingSafety } from '../../medications/safety/usePrescribingSafety';
import PrescribingSafetyGate from '../../medications/safety/components/PrescribingSafetyGate';

const ACTION_STYLE: Record<string, string> = {
  start: 'bg-emerald-100 text-emerald-800', change: 'bg-amber-100 text-amber-900', stop: 'bg-red-100 text-red-800', continue: 'bg-gray-100 text-gray-700',
};
const SEV_STYLE: Record<FlagSeverity, string> = {
  contraindicated: 'border-red-400 bg-red-50 text-red-900', major: 'border-red-300 bg-red-50 text-red-900',
  caution: 'border-amber-300 bg-amber-50 text-amber-900', info: 'border-gray-200 bg-gray-50 text-gray-700',
};
const SEV_LABEL: Record<FlagSeverity, string> = { contraindicated: 'Contraindicated', major: 'Major', caution: 'Caution', info: 'Note' };
const field = 'rounded border border-gray-300 px-1.5 py-1 text-xs';

export function FlagList({ flags, ack, onAck }: { flags: SafetyFlag[]; ack?: Set<string>; onAck?: (id: string, on: boolean) => void }) {
  if (!flags.length) return <p className="text-xs text-emerald-800">No interaction, duplication, allergy, kidney, liver or child-dose problem found.</p>;
  return (
    <ul className="space-y-1.5">
      {flags.map(f => (
        <li key={f.id} className={`rounded border px-2 py-1.5 text-xs ${SEV_STYLE[f.severity]}`}>
          <p><span className="font-semibold">{SEV_LABEL[f.severity]}{f.newWithMdt ? ' · new with this MDT prescription' : ''}:</span> {f.message}</p>
          {f.action && <p className="mt-0.5">{f.action}</p>}
          {onAck && (f.severity === 'major' || f.severity === 'contraindicated') && (
            <label className="mt-1 flex items-center gap-1.5 font-medium">
              <input type="checkbox" checked={!!ack?.has(f.id)} onChange={e => onAck(f.id, e.target.checked)} /> I have reviewed this and accept the line(s) as decided
            </label>
          )}
        </li>
      ))}
    </ul>
  );
}

function LineRow({ l, approval, mayApprove, onDecide }: { l: ProposedLine; approval?: LineApproval; mayApprove: boolean; onDecide: (a: LineApproval | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState<Partial<MedLineValues> & { action?: ProposedLine['action'] }>({});
  const shown = approval?.decision === 'edited' ? { ...l, ...approval.edited } : l;
  return (
    <li className="py-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`px-1.5 py-0.5 rounded text-[11px] font-semibold uppercase ${ACTION_STYLE[shown.action ?? l.action]}`}>{shown.action ?? l.action}</span>
        <span className="font-medium">{medText(l.action === 'stop' ? l.before ?? l : shown)}</span>
        {l.action === 'change' && l.before && <span className="text-xs text-gray-500">was {medText(l.before)}</span>}
        {approval && <span className="text-[11px] text-gray-600">· {approval.decision}</span>}
      </div>
      <p className="text-xs text-gray-600">{l.reason}{l.sources.length ? ` Source: ${l.sources.map(s => s.label || MED_SOURCE_LABEL[s.kind]).join('; ')}.` : ''}</p>
      {mayApprove && !editing && (
        <div className="flex flex-wrap gap-1.5">
          {needsDecision(l) && <button type="button" className="px-2 py-0.5 text-xs rounded border border-emerald-300 text-emerald-800" onClick={() => onDecide({ lineId: l.id, decision: 'accepted' })}>Accept</button>}
          <button type="button" className="px-2 py-0.5 text-xs rounded border" onClick={() => { setV({ action: shown.action, dose: shown.dose, route: shown.route, frequency: shown.frequency, duration: shown.duration, indication: shown.indication }); setEditing(true); }}>Edit</button>
          {needsDecision(l) && <button type="button" className="px-2 py-0.5 text-xs rounded border border-red-300 text-red-800" onClick={() => onDecide({ lineId: l.id, decision: 'rejected' })}>Reject{l.action === 'start' ? ' (do not start)' : ' (keep as now)'}</button>}
          {approval && <button type="button" className="px-2 py-0.5 text-xs text-gray-500" onClick={() => onDecide(null)}>Undo</button>}
        </div>
      )}
      {editing && (
        <div className="flex flex-wrap gap-1.5 items-center">
          <select aria-label="Action" className={field} value={v.action} onChange={e => setV({ ...v, action: e.target.value as ProposedLine['action'] })}>
            {(l.before ? ['continue', 'change', 'stop'] : ['start']).map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          {(['dose', 'route', 'frequency', 'duration', 'indication'] as const).map(k => (
            <input key={k} aria-label={k} placeholder={k} className={field} value={v[k] ?? ''} onChange={e => setV({ ...v, [k]: e.target.value })} />
          ))}
          <button type="button" className="px-2 py-0.5 text-xs rounded border border-emerald-300" onClick={() => { onDecide({ lineId: l.id, decision: 'edited', edited: v }); setEditing(false); }}>Use these values</button>
          <button type="button" className="px-2 py-0.5 text-xs text-gray-500" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      )}
    </li>
  );
}

export default function HarmonisationPanel({ entry }: { entry: MdtEntry }) {
  const { user } = useAuth();
  const h = entry.harmonisation;
  const mayApprove = canApproveMdt(user);
  const [approvals, setApprovals] = useState<LineApproval[]>([]);
  const [ack, setAck] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<ApprovalPreview | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setApprovals([]); setAck(new Set()); setPreview(null); }, [entry.id, h.proposedAt]);
  const decide = (lineId: string, a: LineApproval | null) => { setApprovals(xs => [...xs.filter(x => x.lineId !== lineId), ...(a ? [a] : [])]); setPreview(null); };
  const undecided = useMemo(() => h.lines.filter(l => needsDecision(l) && !decisionFor(approvals, l.id)).length, [h.lines, approvals]);
  // The prescribing safety check (G6PD, sulphonamide allergy, peptic ulcer…) over the medicines this approval starts or changes.
  const newLines = useMemo(() => h.lines.map(l => {
    const a = decisionFor(approvals, l.id);
    if (a?.decision === 'rejected') return null;
    const v = a?.decision === 'edited' ? { ...l, ...a.edited } : l;
    return v.action === 'start' || v.action === 'change' ? { key: l.id, name: v.drug, route: v.route } : null;
  }).filter((x): x is { key: string; name: string; route: string | undefined } => !!x), [h.lines, approvals]);
  const safety = usePrescribingSafety(entry.patientId, newLines);

  if (h.status === 'not_needed') return <p className="text-sm text-gray-600">The MDT prescribed nothing: the patient's current medicines are unchanged.</p>;

  if (h.status === 'approved') {
    return (
      <div className="space-y-2">
        <p className="text-sm text-emerald-900">Approved by {h.approvedByName} on {h.approvedAt ? new Date(h.approvedAt).toLocaleString() : ''}. The harmonised prescription replaced {h.supersededPrescriptionIds?.length ?? 0} prescription(s){h.chartIds?.length ? ' and today’s medication chart was updated' : ''}.</p>
        <ul className="divide-y divide-gray-100">
          {(h.final ?? []).map(f => (
            <li key={f.lineId} className="py-1 text-sm flex flex-wrap gap-2 items-center">
              <span className={`px-1.5 py-0.5 rounded text-[11px] font-semibold uppercase ${ACTION_STYLE[f.action]}`}>{f.action}</span>
              <span>{medText(f.action === 'stop' ? f.before ?? f : f)}</span>
              {f.action === 'change' && f.before && <span className="text-xs text-gray-500">was {medText(f.before)}</span>}
              {f.edited && <span className="text-[11px] text-gray-500">edited by the doctor</span>}
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary text-sm" disabled={!user} onClick={() => user && downloadPrescriptionPdf(entry.id, user).catch(e => toast.error(messageOf(e, 'The PDF could not be made')))}>
          <Download size={16} /> Harmonised prescription (PDF)
        </button>
      </div>
    );
  }

  const showPreview = async () => {
    if (!user) return;
    setBusy(true);
    try { setPreview(await previewApproval(entry, approvals, user)); } catch (e) { toast.error(messageOf(e, 'Could not prepare the changes')); } finally { setBusy(false); }
  };
  const approve = async () => {
    if (!user) return;
    setBusy(true);
    try {
      if (!safety.ready) { toast.error(safety.problems[0] || 'Complete the prescribing safety check first'); return; }
      const overridesByDrug = Object.fromEntries(newLines.map(l => [l.name.trim().toLowerCase(), safety.overridesFor(l.key)]));
      await approveHarmonisation(entry.id, approvals, [...ack], user, { overridesByDrug, note: safety.note() });
      toast.success('Medicines harmonised: prescription and chart updated');
    } catch (e) { toast.error(messageOf(e, 'Approval failed')); } finally { setBusy(false); }
  };
  const flags = preview?.flags ?? h.flags;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-700">The app compared the current medicines with the MDT prescription. {mayApprove ? 'Decide each change, review the flags, then approve.' : 'A doctor approves it; nothing on the chart changes until then.'}</p>
        <button type="button" className="text-xs text-gray-600 inline-flex items-center gap-1" disabled={!user || busy} onClick={() => user && refreshProposal(entry.id, user).then(() => toast.success('Proposal rebuilt from the medicines as they are now')).catch(e => toast.error(messageOf(e, 'Could not rebuild')))}>
          <RefreshCw size={12} /> Rebuild from current medicines
        </button>
      </div>
      <p className="text-xs text-gray-500">Checked against: allergies {h.basis.allergies.length ? h.basis.allergies.join(', ') : 'none recorded'} · weight {h.basis.weightKg ? `${h.basis.weightKg} kg` : 'not recorded'}{h.basis.ageYears != null ? ` · age ${h.basis.ageYears}` : ''}{h.basis.egfr != null ? ` · eGFR ${h.basis.egfr}` : ''}{h.basis.hepaticConcern ? ` · ${h.basis.hepaticConcern}` : ''}</p>
      <ul className="divide-y divide-gray-100">
        {h.lines.map(l => <LineRow key={l.id} l={l} approval={decisionFor(approvals, l.id)} mayApprove={mayApprove} onDecide={a => decide(l.id, a)} />)}
      </ul>
      <div>
        <h5 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><AlertTriangle size={14} /> Safety checks{preview ? ' (on the list as decided)' : ''}</h5>
        <FlagList flags={flags} ack={ack} onAck={mayApprove && preview ? (id, on) => setAck(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; }) : undefined} />
      </div>
      {mayApprove && (
        <div className="space-y-2">
          {!preview && <button type="button" className="btn btn-secondary text-sm" disabled={busy || undecided > 0} onClick={() => void showPreview()}>{undecided ? `Decide ${undecided} more line${undecided === 1 ? '' : 's'}` : 'Show what will change'}</button>}
          {preview && (
            <div className="rounded-lg border p-3 space-y-2">
              <p className="text-sm font-semibold text-gray-900">On approval the app will:</p>
              <ul className="list-disc pl-5 text-xs text-gray-700 space-y-0.5">{preview.changeSet.describe.map((d, i) => <li key={i}>{d}</li>)}</ul>
              {preview.problems.length > 0 && <p className="text-xs text-red-700">{preview.problems.join(' · ')}</p>}
              <PrescribingSafetyGate safety={safety} autoOpen />
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary text-sm" disabled={busy || preview.problems.length > 0 || preview.mustAcknowledge.some(f => !ack.has(f.id)) || !safety.ready} onClick={() => void approve()}>Approve harmonised prescription</button>
                <button type="button" className="btn btn-secondary text-sm" onClick={() => setPreview(null)}>Back</button>
              </div>
              {preview.mustAcknowledge.some(f => !ack.has(f.id)) && <p className="text-xs text-red-700">Tick each major / contraindicated flag above to confirm you have reviewed it.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
