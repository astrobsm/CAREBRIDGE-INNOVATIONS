/**
 * Sign the consent on screen: the consent from the procedure review (what
 * the operation is, benefits, risks with their frequency, the risks for this
 * patient, alternatives, the risk of not treating), then capacity / who
 * signs, teach-back and questions, the anaesthetic, photography / blood /
 * specimen, and signature pads for the patient (or parent / guardian), the
 * witness or interpreter, and the surgeon. A thumbprint can be photographed,
 * or applied on the printed copy. Saving freezes it (signed PDF + SHA-256).
 * English only for now.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { X, ShieldCheck, Printer } from 'lucide-react';
import { db } from '../../../../database';
import { useAuth } from '../../../../contexts/AuthContext';
import { Sheet } from '../../../../components/motion';
import { reviewPatientFrom } from '../../../clinical/procedureReview/engine';
import { actorName } from '../../journey/surgeryWrite';
import { ADULT_AGE, signingProblems, type ConsentSigningInput, type SignatureInput } from '../consentRecord';
import { downloadBlankConsent, signConsent } from '../preopPackageService';
import SignaturePad, { type SignatureValue } from './SignaturePad';
import type { ConsentSignature } from '../types';
import { patientFullName } from '../../../../utils/patientName';

const nowIso = () => new Date().toISOString();
const device = () => (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 160) : 'unknown device');

export default function ConsentSheet({ surgeryId, open, onClose }: { surgeryId: string; open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const surgery = useLiveQuery(() => db.surgeries.get(surgeryId), [surgeryId]);
  const patient = useLiveQuery(() => (surgery ? db.patients.get(surgery.patientId) : undefined), [surgery?.patientId]);
  const draft = surgery?.preopPackage?.consent ?? null;
  const age = useMemo(() => (patient ? reviewPatientFrom(patient, new Date()).ageYears : null), [patient]);
  const minor = age != null && age < ADULT_AGE;
  const patientName = patient ? patientFullName(patient).trim() : '';

  const [capacity, setCapacity] = useState<ConsentSigningInput['capacity']>('has_capacity');
  const [signer, setSigner] = useState<ConsentSigningInput['signer']>('patient');
  const [rep, setRep] = useState({ name: '', relationship: '', reason: '' });
  const [interpreterUsed, setInterpreterUsed] = useState(false);
  const [teachBack, setTeachBack] = useState(false);
  const [questionsAnswered, setQuestionsAnswered] = useState(false);
  const [questionsNote, setQuestionsNote] = useState('');
  const [anaesthesia, setAnaesthesia] = useState('');
  const [photo, setPhoto] = useState<'' | 'yes' | 'no'>('');
  const [blood, setBlood] = useState<'' | 'yes' | 'no' | 'not_applicable'>('');
  const [specimen, setSpecimen] = useState(false);
  const [names, setNames] = useState<Record<ConsentSignature['role'], string>>({ patient: '', representative: '', witness: '', interpreter: '', surgeon: '' });
  const [marks, setMarks] = useState<Record<ConsentSignature['role'], SignatureValue>>({
    patient: { method: 'signature' }, representative: { method: 'signature' }, witness: { method: 'signature' }, interpreter: { method: 'signature' }, surgeon: { method: 'signature' },
  });
  const [times, setTimes] = useState<Partial<Record<ConsentSignature['role'], string>>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNames(n => ({ ...n, patient: n.patient || patientName, surgeon: n.surgeon || actorName(user) || '' }));
    if (minor) { setCapacity('child'); setSigner('representative'); setRep(r => ({ ...r, reason: r.reason || `The patient is ${age} years old` })); }
    if (draft && !anaesthesia) setAnaesthesia(draft.anaesthesiaOptions[0] ?? '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, patientName, minor, draft?.procedureName]);

  const mark = (role: ConsentSignature['role']) => (v: SignatureValue) => {
    setMarks(m => ({ ...m, [role]: v }));
    setTimes(t => ({ ...t, [role]: nowIso() }));
  };

  const signerRole: ConsentSignature['role'] = signer === 'patient' ? 'patient' : 'representative';
  const roles: ConsentSignature['role'][] = [signerRole, 'witness', ...(interpreterUsed ? ['interpreter' as const] : []), 'surgeon'];
  const input: ConsentSigningInput = {
    capacity, signer, representative: signer === 'representative' ? rep : undefined, interpreterUsed,
    teachBack, questionsAnswered, questionsNote, anaesthesiaAgreed: anaesthesia,
    photographyConsent: photo, bloodConsent: draft?.bloodProducts === 'unlikely' ? 'not_applicable' : blood, specimenAcknowledged: specimen,
    signatures: roles
      .filter(r => names[r].trim() && (marks[r].imageDataUrl || marks[r].method === 'thumbprint_on_paper'))
      .map((r): SignatureInput => ({
        role: r, name: names[r], method: marks[r].method, imageDataUrl: marks[r].imageDataUrl, at: times[r] ?? nowIso(),
        ...(r === 'representative' ? { relationship: rep.relationship } : {}),
      })),
    device: device(),
  };
  const problems = signingProblems(draft, input, age);

  const save = async () => {
    if (!user || problems.length) return;
    setBusy(true);
    try {
      const r = await signConsent(surgeryId, input, user);
      toast.success(`Consent version ${r.version} signed and saved`);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the consent');
    } finally { setBusy(false); }
  };

  const LABEL: Record<ConsentSignature['role'], string> = {
    patient: 'Patient', representative: 'Parent / guardian / representative', witness: 'Witness', interpreter: 'Interpreter', surgeon: 'Surgeon',
  };

  return (
    <Sheet open={open} onClose={onClose} label="Sign the consent" size="lg" closeOnBackdrop={false}>
      {() => (
        <div className="p-4 space-y-4" data-testid="consent-sheet">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">Consent: {draft?.procedureName ?? 'operation'}</h2>
            <button type="button" onClick={onClose} aria-label="Close"><X className="w-5 h-5" /></button>
          </div>
          {!draft ? <p className="text-sm text-gray-600">Build the pre-op package first.</p> : (
            <>
              <p className="text-xs text-gray-500">Language: English. Read this with the patient; they keep a copy.</p>
              <div className="max-h-72 overflow-y-auto border rounded-lg p-3 bg-gray-50 text-sm space-y-3">
                {draft.sections.map((s, i) => (
                  <div key={i}>
                    <h3 className="font-semibold text-gray-800">{s.title}</h3>
                    {s.body && <p className="text-gray-700">{s.body}</p>}
                    {s.bullets?.length ? <ul className="list-disc pl-5 text-gray-700">{s.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul> : null}
                  </div>
                ))}
              </div>

              <fieldset className="grid sm:grid-cols-2 gap-3 text-sm">
                <label className="flex flex-col gap-1">Capacity
                  <select value={capacity} onChange={e => setCapacity(e.target.value as typeof capacity)} className="border rounded px-2 py-1">
                    <option value="has_capacity">Has capacity to consent</option>
                    <option value="child">Child (parent / guardian consents)</option>
                    <option value="lacks_capacity">Lacks capacity for this decision</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">Who signs
                  <select value={signer} onChange={e => setSigner(e.target.value as typeof signer)} className="border rounded px-2 py-1">
                    <option value="patient">The patient</option>
                    <option value="representative">Parent / guardian / representative</option>
                  </select>
                </label>
                {signer === 'representative' && (
                  <>
                    <input value={rep.name} onChange={e => { setRep({ ...rep, name: e.target.value }); setNames(n => ({ ...n, representative: e.target.value })); }} placeholder="Representative's full name" className="border rounded px-2 py-1" />
                    <input value={rep.relationship} onChange={e => setRep({ ...rep, relationship: e.target.value })} placeholder="Relationship (mother, father, guardian...)" className="border rounded px-2 py-1" />
                    <input value={rep.reason} onChange={e => setRep({ ...rep, reason: e.target.value })} placeholder="Why the representative signs" className="border rounded px-2 py-1 sm:col-span-2" />
                  </>
                )}
                <label className="flex items-center gap-2"><input type="checkbox" checked={interpreterUsed} onChange={e => setInterpreterUsed(e.target.checked)} />An interpreter was used</label>
              </fieldset>

              <fieldset className="space-y-2 text-sm">
                <label className="flex items-start gap-2"><input type="checkbox" checked={teachBack} onChange={e => setTeachBack(e.target.checked)} className="mt-1" />
                  Teach-back: the {signer === 'patient' ? 'patient' : 'representative'} explained back what the operation is, why it is done and its main risks</label>
                <label className="flex items-start gap-2"><input type="checkbox" checked={questionsAnswered} onChange={e => setQuestionsAnswered(e.target.checked)} className="mt-1" />
                  Questions were invited and answered</label>
                <textarea value={questionsNote} onChange={e => setQuestionsNote(e.target.value)} rows={2} placeholder="Questions asked (optional)" className="w-full border rounded px-2 py-1" />
                <label className="flex flex-col gap-1">Anaesthetic agreed
                  <input list="consent-anaesthesia" value={anaesthesia} onChange={e => setAnaesthesia(e.target.value)} className="border rounded px-2 py-1" />
                  <datalist id="consent-anaesthesia">{draft.anaesthesiaOptions.map(o => <option key={o} value={o} />)}</datalist>
                </label>
                {draft.photography && (
                  <div className="flex items-center gap-3">Clinical photography:
                    <label><input type="radio" checked={photo === 'yes'} onChange={() => setPhoto('yes')} /> Yes</label>
                    <label><input type="radio" checked={photo === 'no'} onChange={() => setPhoto('no')} /> No</label>
                  </div>
                )}
                {draft.bloodProducts !== 'unlikely' && (
                  <div className="flex items-center gap-3">Blood transfusion if needed ({draft.bloodProducts}):
                    <label><input type="radio" checked={blood === 'yes'} onChange={() => setBlood('yes')} /> Yes</label>
                    <label><input type="radio" checked={blood === 'no'} onChange={() => setBlood('no')} /> No</label>
                  </div>
                )}
                {draft.specimen && (
                  <label className="flex items-center gap-2"><input type="checkbox" checked={specimen} onChange={e => setSpecimen(e.target.checked)} />Understands tissue goes for laboratory examination</label>
                )}
              </fieldset>

              {/* One pad per row: a full-width pad is easier to sign on a phone or tablet. */}
              <div className="grid gap-3">
                {roles.map(r => (
                  <div key={r} className="space-y-1">
                    <input value={names[r]} onChange={e => setNames(n => ({ ...n, [r]: e.target.value }))}
                      placeholder={`${LABEL[r]}: full name`} className="w-full border rounded px-2 py-1 text-sm" disabled={r === 'representative'} />
                    <SignaturePad label={LABEL[r]} value={marks[r]} onChange={mark(r)} allowThumbprint={r === 'patient' || r === 'representative'} />
                  </div>
                ))}
              </div>

              {problems.length > 0 && (
                <ul className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 list-disc pl-5">
                  {problems.map(p => <li key={p}>{p}</li>)}
                </ul>
              )}
              <div className="flex flex-wrap gap-2 justify-end">
                <button type="button" onClick={() => { void downloadBlankConsent(surgeryId).catch(e => toast.error(String(e))); }} className="border px-3 py-2 rounded-lg text-sm flex items-center gap-1">
                  <Printer className="w-4 h-4" />Print blank copy
                </button>
                <button type="button" disabled={busy || problems.length > 0} onClick={save} className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-1 disabled:opacity-50">
                  <ShieldCheck className="w-4 h-4" />Sign and freeze consent
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
