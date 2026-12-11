/**
 * /patients/:patientId/mdt — the patient's MDT entries: record a new one
 * (?new=1), open one (?entry=<id>), decide its recommendations into the plan
 * and approve the medication harmonisation.
 */
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { ArrowLeft, Plus } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { patientLabelOf } from '../../clinical/services/clerkingService';
import { messageOf } from '../../clinical/clerking/lifecycle';
import type { PatientPhoto } from '../../photos/records';
import { MDT_SETTING_LABEL, type MdtAdvice, type MdtEntry } from '../records';
import { harmonisationWords } from '../summary';
import { medText } from '../medParse';
import { canApproveMdt, decideAdvice } from '../service';
import MdtEntryForm from './MdtEntryForm';
import HarmonisationPanel from './HarmonisationPanel';
import { useFormScanJobs } from '../../scan-queue/hooks';
import { ScanBanner } from '../../scan-queue/components/ScanParts';

function AdviceRow({ entry, a, kind }: { entry: MdtEntry; a: MdtAdvice; kind: 'recommendation' | 'investigation' }) {
  const { user } = useAuth();
  const may = canApproveMdt(user);
  const problems = useLiveQuery(() => db.clinicalProblems.where('patientId').equals(entry.patientId).toArray(), [entry.patientId]);
  const open = (problems ?? []).filter(p => !['resolved', 'ruled_out', 'withdrawn'].includes(p.status));
  const [problemId, setProblemId] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (decision: 'accepted' | 'rejected') => {
    if (!user) return;
    setBusy(true);
    try {
      await decideAdvice(entry.id, a.id, decision, user, { problemId: problemId || undefined });
      toast.success(decision === 'accepted' ? `Added to the plan as ${kind === 'investigation' ? 'an investigation' : 'a treatment'}` : 'Declined');
    } catch (e) { toast.error(messageOf(e, 'Could not record the decision')); } finally { setBusy(false); }
  };
  return (
    <li className="py-1.5 space-y-1">
      <p className={`text-sm ${a.unreadable ? 'text-amber-900' : 'text-gray-900'}`}>{a.text}{a.unreadable ? ' (partly unreadable on the note)' : ''}</p>
      {a.decision ? (
        <p className="text-xs text-gray-500">{a.decision.decision === 'accepted' ? 'In the plan' : 'Declined'} by {a.decision.byName || 'a doctor'} · {new Date(a.decision.at).toLocaleDateString()}</p>
      ) : may ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {open.length > 0 && (
            <select aria-label="For problem" className="rounded border border-gray-300 px-1.5 py-0.5 text-xs" value={problemId} onChange={e => setProblemId(e.target.value)}>
              <option value="">For problem… (optional)</option>
              {open.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          )}
          <button type="button" disabled={busy} className="px-2 py-0.5 text-xs rounded border border-emerald-300 text-emerald-800" onClick={() => void act('accepted')}>Accept into plan</button>
          <button type="button" disabled={busy} className="px-2 py-0.5 text-xs rounded border border-gray-300 text-gray-700" onClick={() => void act('rejected')}>Decline</button>
        </div>
      ) : <p className="text-xs text-amber-800">Suggested: a doctor accepts it into the plan.</p>}
    </li>
  );
}

function EntryDetail({ entry }: { entry: MdtEntry }) {
  const photos = useLiveQuery(async (): Promise<PatientPhoto[]> => (entry.scan?.photoIds.length ? (await db.patientPhotos.bulkGet(entry.scan.photoIds)).filter((p): p is PatientPhoto => !!p) : []), [entry.id]);
  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-white p-4 space-y-2">
        <h3 className="font-semibold text-gray-900">{entry.specialty} · {entry.mdtDoctorName}{entry.mdtDoctorDesignation ? `, ${entry.mdtDoctorDesignation}` : ''}</h3>
        <p className="text-xs text-gray-500">{new Date(entry.reviewedAt).toLocaleString()} · {MDT_SETTING_LABEL[entry.setting]} · {entry.inputMode === 'scan' ? 'from the scanned note' : 'typed'} · recorded by {entry.authorName || 'staff'}</p>
        {entry.reason && <p className="text-sm"><span className="text-gray-500">Question: </span>{entry.reason}</p>}
        {entry.findings && <p className="text-sm whitespace-pre-line"><span className="text-gray-500">Findings: </span>{entry.findings}</p>}
        {(entry.impression || entry.diagnoses.length > 0) && <p className="text-sm"><span className="text-gray-500">Impression: </span>{[entry.impression, ...entry.diagnoses].filter(Boolean).join('; ')}</p>}
        {entry.followUp && <p className="text-sm"><span className="text-gray-500">Follow-up: </span>{entry.followUp}</p>}
        {entry.scan?.unreadable.length ? <p className="text-xs text-amber-800">Not readable on the note: {entry.scan.unreadable.join('; ')}</p> : null}
        {photos && photos.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            {photos.map(p => <a key={p.id} href={p.dataUrl} target="_blank" rel="noreferrer"><img src={p.thumbDataUrl} alt="MDT note" className="h-24 rounded border" /></a>)}
          </div>
        )}
      </div>

      {(entry.recommendations.length > 0 || entry.investigations.length > 0) && (
        <div className="rounded-xl border bg-white p-4 space-y-2">
          <h4 className="font-semibold text-gray-900">Recommendations → Problems & plan</h4>
          <p className="text-xs text-gray-500">Each is a suggestion until a doctor accepts it; accepted ones become plan items (on Today and the problem list).</p>
          {entry.recommendations.length > 0 && <ul className="divide-y divide-gray-100">{entry.recommendations.map(a => <AdviceRow key={a.id} entry={entry} a={a} kind="recommendation" />)}</ul>}
          {entry.investigations.length > 0 && (
            <>
              <p className="text-xs font-semibold text-gray-600 pt-1">Investigations advised</p>
              <ul className="divide-y divide-gray-100">{entry.investigations.map(a => <AdviceRow key={a.id} entry={entry} a={a} kind="investigation" />)}</ul>
            </>
          )}
        </div>
      )}

      <div className="rounded-xl border bg-white p-4 space-y-2">
        <h4 className="font-semibold text-gray-900">Medication harmonisation</h4>
        {entry.prescriptions.length > 0 && (
          <p className="text-xs text-gray-500">MDT prescription: {entry.prescriptions.map(p => `${p.action} ${medText(p)}`).join('; ')}</p>
        )}
        <HarmonisationPanel entry={entry} />
      </div>
    </div>
  );
}

export default function MdtEntriesPage() {
  const { patientId = '' } = useParams<{ patientId: string }>();
  const [params, setParams] = useSearchParams();
  const patient = useLiveQuery(() => db.patients.get(patientId), [patientId]);
  const admission = useLiveQuery(() => db.admissions.where('patientId').equals(patientId).filter(a => a.status === 'active').first(), [patientId]);
  const entries = useLiveQuery(() => db.mdtEntries.where('patientId').equals(patientId).toArray(), [patientId]);
  const list = [...(entries ?? [])].sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt));
  const creating = params.get('new') === '1';
  // A scanned MDT note to review (?scanJob=: the toast's Open, the tray, the banner).
  const scanJobId = params.get('scanJob') || undefined;
  const scanJobs = useFormScanJobs('mdt_note', { patientId });
  const selected = list.find(e => e.id === params.get('entry')) ?? (!creating ? list[0] : undefined);
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v == null) next.delete(k); else next.set(k, v); }
    setParams(next, { replace: true });
  };

  return (
    <div className="max-w-4xl mx-auto p-3 sm:p-5 space-y-3">
      <Link to={`/patients/${encodeURIComponent(patientId)}`} className="inline-flex items-center gap-1 text-sm text-indigo-700"><ArrowLeft size={16} /> {patientLabelOf(patient)}</Link>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">MDT reviews</h2>
        {!creating && <button type="button" className="btn btn-primary text-sm" onClick={() => go({ new: '1', entry: null })}><Plus size={16} /> New MDT entry</button>}
      </div>
      {!creating && <ScanBanner jobs={scanJobs} onReview={j => go({ new: '1', entry: null, scanJob: j.status === 'ready' ? j.id : null })} />}
      {creating && (
        <MdtEntryForm key={scanJobId ?? 'new'} patientId={patientId} hospitalId={patient?.hospitalId || patient?.registeredHospitalId} admissionId={admission?.id}
          patient={patient} initialJobId={scanJobId}
          onSaved={e => go({ new: null, entry: e.id, scanJob: null })} onCancel={() => go({ new: null, scanJob: null })} />
      )}
      {entries === undefined && <p className="text-sm text-gray-500">Loading…</p>}
      {entries && !list.length && !creating && <p className="text-sm text-gray-600">No MDT review recorded for this patient yet.</p>}
      {list.length > 0 && (
        <div className="grid md:grid-cols-[16rem_1fr] gap-3">
          <ul className="space-y-1.5">
            {list.map(e => (
              <li key={e.id}>
                <button type="button" onClick={() => go({ entry: e.id, new: null })}
                  className={`w-full text-left rounded-lg border px-3 py-2 ${selected?.id === e.id && !creating ? 'border-cyan-500 bg-cyan-50' : 'bg-white hover:bg-gray-50'}`}>
                  <p className="text-sm font-medium text-gray-900">{e.specialty}</p>
                  <p className="text-xs text-gray-500">{e.mdtDoctorName} · {new Date(e.reviewedAt).toLocaleDateString()}</p>
                  <p className="text-[11px] text-gray-500">{harmonisationWords(e)}</p>
                </button>
              </li>
            ))}
          </ul>
          {selected && !creating ? <EntryDetail entry={selected} /> : <div />}
        </div>
      )}
    </div>
  );
}
