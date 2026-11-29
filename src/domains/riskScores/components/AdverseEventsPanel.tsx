/**
 * The patient's adverse events: red flags first, a doctor's confirm / refute
 * (with the choice to add a confirmed reaction to the allergy / intolerance
 * list), and recording a reaction to an intervention (dressing, contrast,
 * graft donor site, flap, procedure…). Medicine reactions are recorded at the
 * MAR when a dose is given. Ward round and patient page.
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import type { Patient } from '../../../types';
import { useAuth } from '../../../contexts/AuthContext';
import { canSign } from '../../clinical/clerking/lifecycle';
import { useRiskContext } from './useRiskContext';
import { agentOf, effectsText, INTERVENTION_EFFECTS, isRedFlag, wardRoundEvents } from '../adverseEvents';
import { AE_ACTION_LABEL, AE_SEVERITY_LABEL, INTERVENTION_LABEL, INTERVENTION_TYPES, type AdverseEvent, type InterventionType } from '../records';
import { recordAdverseEvent, reviewAdverseEventById, riskActorOf } from '../service';
import { AdverseEventFields, emptyAeFields, type AeFieldsValue } from './AdverseEventFields';

interface Props { patient: Patient; mode: 'ward_round' | 'patient' }

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const Review: React.FC<{ e: AdverseEvent; onDone: () => void }> = ({ e, onDone }) => {
  const { user } = useAuth();
  const [note, setNote] = useState('');
  const [add, setAdd] = useState(e.severity === 'severe' || e.severity === 'life_threatening');
  const [busy, setBusy] = useState(false);
  const go = async (confirmed: boolean) => {
    if (!user) return;
    setBusy(true);
    try {
      const r = await reviewAdverseEventById(e.id, { confirmed, note, addToAllergies: confirmed && add }, user);
      toast.success(confirmed ? `Confirmed${r.addedToAllergies ? ' and added to the allergy list' : ''}` : 'Recorded as not a reaction');
      onDone();
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <div className="mt-1 space-y-1">
      <input className="input text-xs" placeholder="Review note (optional)" value={note} onChange={x => setNote(x.target.value)} />
      <label className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={add} onChange={x => setAdd(x.target.checked)} />
        Add to the allergy / intolerance list when confirmed</label>
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => go(true)} className="px-2 py-1 text-xs rounded bg-red-700 text-white disabled:opacity-50">Confirm reaction</button>
        <button type="button" disabled={busy} onClick={() => go(false)} className="px-2 py-1 text-xs rounded border">Not a reaction</button>
      </div>
    </div>
  );
};

export const AdverseEventsPanel: React.FC<Props> = ({ patient, mode }) => {
  const { user } = useAuth();
  const risk = useRiskContext(patient.id);
  const doctor = canSign(user ? riskActorOf(user) : null);
  const list = useMemo(() => (mode === 'ward_round'
    ? wardRoundEvents(risk.events, new Date())
    : [...risk.events].filter(e => e.status !== 'entered_in_error').sort((a, b) => b.onsetAt.localeCompare(a.onsetAt))), [risk.events, mode]);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<InterventionType>('dressing');
  const [what, setWhat] = useState('');
  const [surgeryId, setSurgeryId] = useState('');
  const [fields, setFields] = useState<AeFieldsValue>(emptyAeFields);
  const [busy, setBusy] = useState(false);

  if (mode === 'ward_round' && !list.length && !adding) {
    return (
      <section className="rounded-xl border border-gray-200 bg-white p-3 flex items-center justify-between" aria-label="Adverse events">
        <p className="text-xs text-gray-500">No side effects or reactions in the last week.</p>
        <button type="button" onClick={() => setAdding(true)} className="text-xs underline">Record a reaction to an intervention</button>
      </section>
    );
  }

  const save = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await recordAdverseEvent({
        patientId: patient.id, hospitalId: risk.activeAdmission?.hospitalId || patient.hospitalId, admissionId: risk.activeAdmission?.id,
        kind: 'intervention', interventionType: type, intervention: what.trim() || INTERVENTION_LABEL[type], surgeryId: surgeryId || undefined,
        effects: fields.effects, description: fields.description, severity: fields.severity, action: fields.action, treatment: fields.treatment,
        onsetAt: new Date(fields.onsetLocal).toISOString(),
      }, user);
      toast.success('Reaction recorded');
      setAdding(false); setWhat(''); setFields(emptyAeFields());
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-2" aria-label="Adverse events" data-testid="adverse-events-panel">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-800">Side effects and reactions <span className="font-normal text-xs text-gray-500">· medicines (from the MAR) and interventions</span></h4>
        {!adding && <button type="button" onClick={() => setAdding(true)} className="text-xs underline">+ Intervention reaction</button>}
      </div>
      {list.length === 0 && !adding && <p className="text-xs text-gray-500">None recorded.</p>}
      <ul className="space-y-1.5">
        {list.map(e => (
          <li key={e.id} className={`rounded-lg border px-2 py-1.5 text-xs ${isRedFlag(e) ? 'border-red-300 bg-red-50' : 'border-gray-200'}`}>
            <p className={isRedFlag(e) ? 'text-red-800' : 'text-gray-800'}>
              {isRedFlag(e) && '⚠ '}<strong>{AE_SEVERITY_LABEL[e.severity]}</strong> reaction to <strong>{agentOf(e)}</strong>: {effectsText(e)}
            </p>
            <p className="text-gray-500">
              {when(e.onsetAt)} · {AE_ACTION_LABEL[e.action].toLowerCase()}{e.treatment ? ` · treated: ${e.treatment}` : ''}{e.reportedByName ? ` · by ${e.reportedByName}` : ''} ·{' '}
              {e.status === 'confirmed' ? `confirmed by ${e.reviewedByName || 'a doctor'}${e.addedToAllergies ? ', on the allergy list' : ''}` : e.status === 'refuted' ? 'not a reaction' : <span className="text-amber-700">awaiting a doctor</span>}
            </p>
            {e.status === 'reported' && doctor && (reviewing === e.id
              ? <Review e={e} onDone={() => setReviewing(null)} />
              : <button type="button" onClick={() => setReviewing(e.id)} className="mt-1 text-xs underline">Review</button>)}
          </li>
        ))}
      </ul>
      {adding && (
        <div className="rounded-lg border border-amber-200 p-2 space-y-2">
          <div className="grid sm:grid-cols-3 gap-2">
            <label className="text-xs text-gray-700">Intervention
              <select className="input text-sm" value={type} onChange={e => { setType(e.target.value as InterventionType); setFields(f => ({ ...f, effects: [] })); }}>
                {INTERVENTION_TYPES.map(t => <option key={t} value={t}>{INTERVENTION_LABEL[t]}</option>)}
              </select>
            </label>
            <label className="text-xs text-gray-700 sm:col-span-2">What exactly
              <input className="input text-sm" placeholder="e.g. silver alginate dressing, iodinated contrast, left thigh donor site" value={what} onChange={e => setWhat(e.target.value)} />
            </label>
          </div>
          {risk.surgeries.length > 0 && (
            <label className="text-xs text-gray-700 block">Operation (optional)
              <select className="input text-sm" value={surgeryId} onChange={e => setSurgeryId(e.target.value)}>
                <option value="">—</option>
                {risk.surgeries.map(s => <option key={s.id} value={s.id}>{s.procedureName} · {new Date(s.scheduledDate).toLocaleDateString('en-GB')}</option>)}
              </select>
            </label>
          )}
          <AdverseEventFields value={fields} onChange={setFields} common={INTERVENTION_EFFECTS[type]} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdding(false)} className="px-2 py-1 text-xs rounded border">Cancel</button>
            <button type="button" disabled={busy} onClick={save} className="px-3 py-1 text-xs rounded bg-amber-700 text-white disabled:opacity-50">Record reaction</button>
          </div>
        </div>
      )}
    </section>
  );
};

export default AdverseEventsPanel;
