/**
 * A medicine's Change / stop panel and the one-medicine Withhold panel, shared
 * by the patient's Medications tab and the medication chart page (owner 30 Dec
 * 2026: the chart page's result warnings get the same buttons). Doctors only
 * on the chart page; the services decide who may act.
 */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import { useAuth } from '../../../contexts/AuthContext';
import { categoryOfDrug } from '../../../data/prescribingCatalogue';
import { lineText, type RxLine } from '../lines';
import { WITHHOLD_REASONS, lineRefOfMed } from '../withdrawal';
import { draftFromLine, emptyDraft, type DraftLine, type Replaces } from '../prescribe';
import { completeMedication, withdrawMedication, withholdMedications } from '../service';

const STOP_REASONS = ['Side effect or reaction', 'No longer needed', 'Course changed', 'Wrong prescription', 'Patient declined'];

type ChangeChoice = 'dose' | 'switch' | 'stop' | 'complete';
const CHANGE_CHOICES: { id: ChangeChoice; label: string; hint: string }[] = [
  { id: 'dose', label: 'Change the dose', hint: 'Type the new dose, how often and for how long' },
  { id: 'switch', label: 'Change to another medicine', hint: 'Prescribe a different medicine in its place' },
  { id: 'stop', label: 'Stop', hint: 'Withdraw it now, with a reason' },
  { id: 'complete', label: 'Mark course completed', hint: 'The course is finished: no more doses' },
];

/**
 * One medicine's Change panel (doctors): a new dose (typed freely), another
 * medicine, stop (withdraw), or course completed. A new dose / medicine opens
 * the prescribe sheet with its safety checks; the old line is withdrawn only
 * when that saves.
 */
export function ChangeForm({ line, onPrescribe, onDone, onCancel }: {
  line: RxLine; onPrescribe: (initial: DraftLine[], replaces: Replaces) => void; onDone: () => void; onCancel: () => void;
}) {
  const { user } = useAuth();
  const [choice, setChoice] = useState<ChangeChoice | null>(null);
  const [dosage, setDosage] = useState(line.med.dosage || '');
  const [frequency, setFrequency] = useState(line.med.frequency || '');
  const [duration, setDuration] = useState(line.med.duration || '');
  const [newName, setNewName] = useState('');
  const [pick, setPick] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const lineRef = lineRefOfMed(line.med);
  const replaces = (kind: 'dose' | 'switch'): Replaces => ({ name: line.med.name, text: lineText(line.med), kind, prescriptionId: line.prescription.id, lineRef });
  const reason = [pick, text.trim()].filter(Boolean).join(': ');
  const doseChanged = dosage.trim() !== (line.med.dosage || '').trim() || frequency.trim() !== (line.med.frequency || '').trim() || duration.trim() !== (line.med.duration || '').trim();

  const run = async (what: 'stop' | 'complete') => {
    if (!user) return;
    if (what === 'stop' && !reason) return;
    setBusy(true);
    try {
      if (what === 'stop') { await withdrawMedication(line.prescription.id, lineRef, reason, user); toast.success(`${line.med.name} stopped`); }
      else { await completeMedication(line.prescription.id, lineRef, text, user); toast.success(`${line.med.name}: course marked completed`); }
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The medicine could not be changed');
    } finally { setBusy(false); }
  };

  return (
    <div className="p-4 sm:p-6 space-y-4" data-testid="mt-change-form">
      <h2 className="text-lg font-bold text-gray-900">Change or stop: {line.med.name}</h2>
      <p className="text-sm text-gray-700">{lineText(line.med)}{line.med.duration ? ` for ${line.med.duration}` : ''}</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="What to do">
        {CHANGE_CHOICES.map(c => (
          <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} data-testid={`mt-change-${c.id}`}
            onClick={() => { setChoice(c.id); setPick(''); setText(''); }}
            className={`text-left rounded-lg border px-3 py-2 ${choice === c.id ? (c.id === 'stop' ? 'border-red-500 bg-red-50' : 'border-sky-600 bg-sky-50') : 'border-gray-200 hover:bg-gray-50'}`}>
            <span className={`block text-sm font-medium ${c.id === 'stop' ? 'text-red-800' : 'text-gray-900'}`}>{c.label}</span>
            <span className="block text-xs text-gray-600">{c.hint}</span>
          </button>
        ))}
      </div>

      {choice === 'dose' && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="label">New dose</span>
              <input value={dosage} onChange={e => setDosage(e.target.value)} className="input" placeholder="e.g. 750 mg" data-testid="mt-change-dosage" /></label>
            <label className="block"><span className="label">How often</span>
              <input value={frequency} onChange={e => setFrequency(e.target.value)} className="input" placeholder="e.g. 12 hourly" data-testid="mt-change-frequency" /></label>
            <label className="block"><span className="label">For how long</span>
              <input value={duration} onChange={e => setDuration(e.target.value)} className="input" placeholder="e.g. 5 days" data-testid="mt-change-duration" /></label>
          </div>
          <p className="text-xs text-gray-600">Type anything. The prescription opens next with the safety checks; the current dose stops only when you save it.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" disabled={!dosage.trim() || !doseChanged} data-testid="mt-change-continue"
              onClick={() => onPrescribe([{ ...draftFromLine(line, uuidv4()), dosage: dosage.trim(), frequency: frequency.trim(), duration: duration.trim() }], replaces('dose'))}
              className="btn btn-primary">{doseChanged ? 'Continue' : 'Type the new dose first'}</button>
          </div>
        </div>
      )}

      {choice === 'switch' && (
        <div className="space-y-3">
          <label className="block"><span className="label">New medicine (optional: you can also pick it on the next screen)</span>
            <input value={newName} onChange={e => setNewName(e.target.value)} className="input" placeholder="e.g. Ceftriaxone" data-testid="mt-change-newname" /></label>
          <p className="text-xs text-gray-600">{line.med.name} stops only when you save the new prescription.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" data-testid="mt-change-continue"
              onClick={() => onPrescribe([{ ...emptyDraft(uuidv4(), newName.trim() ? (categoryOfDrug(newName.trim()) ?? '') : ''), name: newName.trim(), route: line.med.route }], replaces('switch'))}
              className="btn btn-primary">Continue</button>
          </div>
        </div>
      )}

      {choice === 'stop' && (
        <div className="space-y-3">
          <p className="label">Reason *</p>
          <div className="flex flex-wrap gap-2">
            {STOP_REASONS.map(r => (
              <button key={r} type="button" onClick={() => setPick(r)} className={`px-3 py-1.5 rounded-full border text-sm ${pick === r ? 'border-sky-600 bg-sky-50 text-sky-800' : 'border-gray-200'}`}>{r}</button>
            ))}
          </div>
          <input value={text} onChange={e => setText(e.target.value)} className="input" placeholder="Details (optional, or the reason if none above fits)" data-testid="mt-change-reason" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" onClick={() => void run('stop')} disabled={busy || !reason} className="btn btn-danger" data-testid="mt-change-confirm">Stop {line.med.name}</button>
          </div>
        </div>
      )}

      {choice === 'complete' && (
        <div className="space-y-3">
          <input value={text} onChange={e => setText(e.target.value)} className="input" placeholder="Note (optional), e.g. infection settled" data-testid="mt-change-note" />
          <p className="text-xs text-gray-600">It moves to "Withdrawn and completed" and no more doses are due.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" onClick={() => void run('complete')} disabled={busy} className="btn btn-primary" data-testid="mt-change-confirm">Mark course completed</button>
          </div>
        </div>
      )}

      {!choice && <div className="flex justify-end"><button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button></div>}
    </div>
  );
}

/** Withhold one medicine (the chart page's result warning): a reason, then the same service as the Medications tab. */
export function WithholdForm({ patientId, line, onDone, onCancel }: { patientId: string; line: RxLine; onDone: () => void; onCancel: () => void }) {
  const { user } = useAuth();
  const [why, setWhy] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const reason = [why === 'other' ? '' : why, text.trim()].filter(Boolean).join(': ');
  const run = async () => {
    if (!user || !reason) return;
    setBusy(true);
    try {
      const names = await withholdMedications(patientId, [{ prescriptionId: line.prescription.id, lineRef: lineRefOfMed(line.med) }], reason, user);
      toast.success(names.length ? `Withheld: ${names.join(', ')}` : 'Already on hold');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not withhold');
    } finally { setBusy(false); }
  };
  return (
    <div className="p-4 sm:p-6 space-y-4" data-testid="chart-withhold-form">
      <h2 className="text-lg font-bold text-gray-900">Withhold: {line.med.name}</h2>
      <p className="text-sm text-gray-700">{lineText(line.med)}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Reason">
        {[...WITHHOLD_REASONS, 'other'].map(r => (
          <button key={r} type="button" role="radio" aria-checked={why === r} onClick={() => setWhy(r)}
            className={`text-xs px-2 py-1 rounded-full border ${why === r ? 'border-purple-600 bg-purple-600 text-white' : 'border-purple-200 bg-white text-purple-900'}`}>
            {r === 'other' ? 'Other reason' : r}
          </button>
        ))}
      </div>
      <label className="block text-sm text-gray-800">{why === 'other' ? 'Reason' : 'Note (optional)'}
        <input value={text} onChange={e => setText(e.target.value)} maxLength={300} className="input mt-1"
          placeholder={why === 'other' ? 'Why this medicine is withheld' : 'e.g. until the potassium is rechecked'} data-testid="chart-withhold-note" />
      </label>
      <p className="text-xs text-gray-600">No doses are due while a medicine is withheld; a doctor taps Resume when it can be given again.</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
        <button type="button" disabled={busy || !reason} onClick={() => void run()} className="btn btn-primary" data-testid="chart-withhold-confirm">
          {busy ? 'Withholding…' : `Withhold ${line.med.name}`}
        </button>
      </div>
    </div>
  );
}
