/**
 * The prescribing safety check: every applicable item answered Yes / No /
 * Not known (G6PD: Not tested; pregnancy: Possible) before a medicine is
 * prescribed. Items the patient record already mentions arrive ticked Yes and
 * marked "from the patient record — confirm"; nothing is saved until the
 * prescriber ticks that they confirmed the answers today and presses
 * "Save and continue".
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ShieldAlert, X } from 'lucide-react';
import { Sheet } from '../../../../components/motion';
import { useAuth } from '../../../../contexts/AuthContext';
import type { Patient } from '../../../../types';
import {
  ANSWER_LABEL, answerValid, applicableItems, GROUP_LABEL, patientFacts, prefillFromRecord, SAFETY_ITEMS,
  type AnswerInput, type SafetyGroup, type SafetyItemId,
} from '../safetyItems';
import { saveSafetyAnswers } from '../service';

interface Props {
  open: boolean;
  patient: Patient;
  onClose: () => void;
  /** Saved and confirmed. */
  onSaved: () => void;
}

type Draft = Partial<Record<SafetyItemId, AnswerInput & { recordSource?: string }>>;

export default function PrescribingSafetySheet({ open, patient, onClose, onSaved }: Props) {
  return (
    <Sheet open={open} onClose={onClose} label="Prescribing safety check" size="2xl" scroll="content" closeOnBackdrop={false} zClassName="z-[80]">
      {close => <SheetBody patient={patient} onCancel={close} onSaved={() => { onSaved(); close(); }} />}
    </Sheet>
  );
}

function SheetBody({ patient, onCancel, onSaved }: { patient: Patient; onCancel: () => void; onSaved: () => void }) {
  const { user } = useAuth();
  const facts = useMemo(() => patientFacts(patient), [patient]);
  const items = useMemo(() => applicableItems(facts), [facts]);
  const [draft, setDraft] = useState<Draft>({});
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const saved = patient.prescribingSafety?.answers ?? {};
    const pre = prefillFromRecord(patient, facts);
    const d: Draft = {};
    for (const i of items) {
      const s = saved[i.id];
      if (s) d[i.id] = { answer: s.answer, detail: s.detail, fromRecord: s.fromRecord };
      else if (pre[i.id]) d[i.id] = { answer: pre[i.id]!.answer, detail: pre[i.id]!.detail, fromRecord: true, recordSource: pre[i.id]!.source };
    }
    setDraft(d);
    // Only when the sheet opens for this patient.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id]);

  const missing = items.filter(i => !answerValid(i, draft[i.id]));
  const auto = SAFETY_ITEMS.filter(i => i.auto?.(facts));

  /** Bring the first unanswered item into view inside the sheet. */
  const showNextMissing = () => {
    const first = missing[0];
    if (!first) return;
    document.getElementById(`rxs-item-${first.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const set = (id: SafetyItemId, patch: Partial<AnswerInput>) =>
    setDraft(d => ({ ...d, [id]: { ...(d[id] ?? { answer: 'no' }), ...patch, ...(patch.answer ? { recordSource: undefined } : {}) } as AnswerInput }));

  const save = async () => {
    if (!user) return;
    if (missing.length) { toast.error(`Answer: ${missing[0].label}`); return; }
    if (!confirmed) { toast.error('Tick that you have confirmed these answers with the patient / record today'); return; }
    setBusy(true);
    try {
      const answers = Object.fromEntries(items.map(i => [i.id, { answer: draft[i.id]!.answer, detail: draft[i.id]!.detail, fromRecord: draft[i.id]!.fromRecord }]));
      await saveSafetyAnswers(patient.id, answers, user, { confirm: true });
      toast.success('Prescribing safety check saved');
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The safety check could not be saved');
    } finally { setBusy(false); }
  };

  const groups: SafetyGroup[] = ['allergy', 'condition'];
  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-4 sm:px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-3 flex-shrink-0">
        <div>
          <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2"><ShieldAlert size={20} className="text-red-600" /> Prescribing safety check</h2>
          <p className="text-xs text-gray-600 mt-0.5">Answer every item before any medicine is prescribed. Ask the patient (or carer) and check the record.</p>
        </div>
        <button type="button" onClick={onCancel} className="p-2 hover:bg-gray-100 rounded-lg" aria-label="Close"><X size={20} /></button>
      </div>
      <div className="px-4 sm:px-6 py-4 space-y-5 overflow-y-auto flex-1">
        {auto.length > 0 && (
          <p className="text-sm rounded-lg px-3 py-2 border bg-amber-50 border-amber-200 text-amber-900">
            {auto.map(i => i.label).join(' · ')} — from the date of birth: start low, go slow.
          </p>
        )}
        {groups.map(g => (
          <section key={g} aria-label={GROUP_LABEL[g]} className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">{GROUP_LABEL[g]}</h3>
            {items.filter(i => i.group === g).map(i => {
              const a = draft[i.id];
              const name = `rxs-${i.id}`;
              return (
                <fieldset key={i.id} id={`rxs-item-${i.id}`} className={`relative min-w-0 scroll-mt-4 rounded-xl border p-3 ${a?.answer === 'yes' ? 'border-red-300 bg-red-50/50' : !a ? 'border-amber-300' : 'border-gray-200'}`}>
                  <legend className="sr-only">{i.label}</legend>
                  <p className="text-sm font-medium text-gray-900" aria-hidden>{i.label}</p>
                  {i.help && <p className="text-xs text-gray-600 mt-0.5">{i.help}</p>}
                  {a?.fromRecord && a.recordSource && <p className="text-xs text-amber-800 mt-1">From the patient record — confirm: {a.recordSource}</p>}
                  <div role="radiogroup" aria-label={i.label} className="flex flex-wrap gap-2 mt-2">
                    {i.options.map(o => (
                      <label key={o} className={`relative cursor-pointer focus-within:ring-2 focus-within:ring-sky-400 px-3 py-1.5 rounded-full border text-sm select-none ${a?.answer === o ? (o === 'yes' ? 'border-red-600 bg-red-600 text-white' : 'border-sky-600 bg-sky-50 text-sky-900') : 'border-gray-300 bg-white text-gray-700'}`}>
                        <input type="radio" className="sr-only" name={name} value={o} checked={a?.answer === o} onChange={() => set(i.id, { answer: o })} />
                        {ANSWER_LABEL[o]}
                      </label>
                    ))}
                  </div>
                  {(i.needsDetail || i.id === 'allergy_opioid') && a?.answer === 'yes' && (
                    <input value={a.detail ?? ''} onChange={e => set(i.id, { detail: e.target.value })} className="input text-sm mt-2"
                      placeholder={i.needsDetail ? 'The drug and the reaction (required)' : 'Which opioid, and what happened (optional)'} aria-label={`${i.label}: details`} />
                  )}
                </fieldset>
              );
            })}
          </section>
        ))}
      </div>
      <div className="px-4 sm:px-6 py-4 border-t border-gray-200 space-y-3 flex-shrink-0">
        <label className="flex items-start gap-2 text-sm text-gray-900">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
          I have confirmed these answers with the patient / record today.
        </label>
        <div className="flex items-center justify-between gap-3">
          {missing.length ? (
            <button type="button" onClick={showNextMissing} className="text-xs text-amber-800 underline underline-offset-2 text-left">
              {`${missing.length} item${missing.length === 1 ? '' : 's'} still to answer — show next`}
            </button>
          ) : (
            <p className="text-xs text-gray-600">Every item answered</p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
            <button type="button" onClick={save} disabled={busy || missing.length > 0 || !confirmed} className="btn btn-primary">Save and continue</button>
          </div>
        </div>
      </div>
    </div>
  );
}
