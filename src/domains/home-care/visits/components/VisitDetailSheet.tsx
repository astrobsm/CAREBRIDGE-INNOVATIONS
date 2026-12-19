/** One recorded visit in full, and the coordinator's review (reviewed / query the member). */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, MapPin } from 'lucide-react';
import { AsyncButton, Sheet } from '../../../../components/motion';
import { btn, btnPrimary } from '../../components/ui';
import { explainError } from '../../homeCareService';
import { distanceText, mapUrl } from '../geo';
import { reviewVisit } from '../visitService';
import { VISIT_FLAG_LABEL, VISIT_STATUS_LABEL, type HomeCareVisit, type StoredPoint } from '../visitTypes';
import { doseText, tissueText, woundProductNames } from '../visitText';
import VisitPhotoGallery from './VisitPhotoGallery';

const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }) : '—');

function Point({ label, p }: { label: string; p?: StoredPoint | null }) {
  if (!p) return null;
  const fix = typeof p.lat === 'number' && typeof p.lng === 'number';
  return (
    <p className="text-sm">
      <strong>{label}</strong> phone {when(p.deviceAt)}{p.serverAt ? ` · server ${when(p.serverAt)}` : ''}
      {fix ? <> · <a className="text-teal-700 underline inline-flex items-center gap-0.5" href={mapUrl(p.lat!, p.lng!)} target="_blank" rel="noreferrer"><MapPin size={12} />{p.lat!.toFixed(5)}, {p.lng!.toFixed(5)}</a> ±{p.accuracyM ?? '?'} m{p.distanceM != null ? ` · ${distanceText(p.distanceM)} from home` : ''}</> : ` · no location (${p.error ?? 'unavailable'})`}
    </p>
  );
}

export default function VisitDetailSheet({ visit, onClose, canReview, actor, onChanged }: {
  visit: HomeCareVisit; onClose: () => void; canReview: boolean; actor: { id: string; name: string }; onChanged?: (v: HomeCareVisit) => void;
}) {
  const [note, setNote] = useState(visit.reviewNote ?? '');
  const [busy, setBusy] = useState(false);
  const v = visit;
  const review = async (status: 'reviewed' | 'queried') => {
    setBusy(true);
    try { const next = await reviewVisit(v.id, status, note, actor); toast.success(status === 'reviewed' ? 'Marked reviewed' : 'Query sent to the member\'s link'); onChanged?.(next); onClose(); }
    catch (err) { toast.error(explainError(err).message); } finally { setBusy(false); }
  };
  const vit = v.vitals ?? {};
  const vitals = [
    vit.sbp != null && `BP ${vit.sbp}/${vit.dbp ?? '?'}`, vit.hr != null && `pulse ${vit.hr}`, vit.temp != null && `temp ${vit.temp} °C`,
    vit.spo2 != null && `SpO₂ ${vit.spo2}%`, vit.rr != null && `resp ${vit.rr}`, vit.glucose != null && `glucose ${vit.glucose} mmol/L`,
    vit.pain != null && `pain ${vit.pain}/10${vit.painTool ? ` (${vit.painTool})` : ''}`,
  ].filter(Boolean) as string[];
  return (
    <Sheet open onClose={onClose} label="Visit" size="lg">
      <div className="p-4 space-y-3 text-sm" data-testid="hc-visit-detail">
        <h2 className="text-lg font-bold">{v.memberName || 'Team member'} · {v.memberRole}</h2>
        <p className="text-gray-600">{VISIT_STATUS_LABEL[v.status]}{v.durationMinutes != null ? ` · ${v.durationMinutes} min${v.plannedMinutes ? ` (planned ${v.plannedMinutes})` : ''}` : ''}</p>
        {v.urgent && <p className="rounded-lg bg-red-700 text-white p-2 flex gap-2"><AlertTriangle size={18} />Red flag raised at this visit</p>}
        {v.flags.filter(f => f !== 'red_flag').map(f => <p key={f} className="text-amber-800">⚠ {VISIT_FLAG_LABEL[f] ?? f}</p>)}
        {v.clockSkewSeconds != null && Math.abs(v.clockSkewSeconds) > 60 && <p className="text-xs text-gray-600">Phone clock {Math.abs(Math.round(v.clockSkewSeconds / 60))} min {v.clockSkewSeconds > 0 ? 'behind' : 'ahead of'} the server.</p>}
        <Point label="Arrived" p={v.arrive} />
        <Point label="Left" p={v.leave} />
        {v.submittedAt && <p className="text-xs text-gray-600">Received by the server {when(v.submittedAt)}</p>}
        {v.services && (
          <div><p className="font-semibold">Services</p>
            <ul className="list-disc pl-5">{v.services.items.map(i => <li key={i.id} className={i.done ? '' : 'text-gray-400 line-through'}>{i.text}</li>)}</ul>
            {v.services.other && <p>Other: {v.services.other}</p>}</div>
        )}
        {vitals.length > 0 && <p><strong>Vitals:</strong> {vitals.join(' · ')}</p>}
        {v.wound && <p><strong>Wound:</strong> {[v.wound.lengthCm != null && `${v.wound.lengthCm}×${v.wound.widthCm ?? '?'}${v.wound.depthCm != null ? `×${v.wound.depthCm}` : ''} cm`, v.wound.exudate && `exudate ${v.wound.exudate}`, v.wound.infectionSigns?.length && `signs: ${v.wound.infectionSigns.join(', ')}`, tissueText(v.wound) && `tissue: ${tissueText(v.wound)}`, woundProductNames(v.wound).join(', '), v.wound.dressing, v.wound.note].filter(Boolean).join(' · ')}</p>}
        {v.medicines?.length ? <p><strong>Medicines:</strong> {v.medicines.map(doseText).join('; ')}</p> : null}
        {v.redFlags?.some(r => r.present) && <div className="rounded-lg border border-red-300 bg-red-50 p-2">{v.redFlags.filter(r => r.present).map(r => <p key={r.id}><strong>{r.sign}</strong> → {r.action}</p>)}</div>}
        <VisitPhotoGallery visitId={v.id} />
        {v.notes && <p><strong>Notes:</strong> {v.notes}</p>}
        {v.handover && <p><strong>SBAR:</strong> {(['s', 'b', 'a', 'r'] as const).map(k => v.handover?.[k] && `${k.toUpperCase()}: ${v.handover[k]}`).filter(Boolean).join(' · ')}</p>}
        <p><strong>Confirmed by:</strong> {v.confirmedByName || '—'}{v.confirmedByRelationship ? ` (${v.confirmedByRelationship})` : ''}</p>
        {v.signature && /^[A-Za-z0-9+/]+={0,2}$/.test(v.signature) && <img src={`data:image/png;base64,${v.signature}`} alt="Signature" className="h-16 border rounded bg-white" />}
        {v.reviewedAt && <p className="text-xs text-gray-600">Reviewed by {v.reviewedByName} {when(v.reviewedAt)}{v.reviewNote ? ` — ${v.reviewNote}` : ''}</p>}
        {canReview && v.status !== 'in_progress' && (
          <div className="space-y-2 border-t pt-2">
            <label className="block"><span className="font-medium">Review note (needed to query)</span>
              <textarea className="w-full rounded-lg border border-gray-300 px-3 py-2" rows={2} value={note} onChange={x => setNote(x.target.value)} /></label>
            <div className="flex gap-2">
              <AsyncButton type="button" className={btnPrimary} busy={busy} onClick={() => void review('reviewed')}>Mark reviewed</AsyncButton>
              <button type="button" className={btn} disabled={busy || !note.trim()} onClick={() => void review('queried')}>Query the member</button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
