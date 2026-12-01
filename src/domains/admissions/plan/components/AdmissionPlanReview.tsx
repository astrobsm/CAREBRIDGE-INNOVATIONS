/**
 * The admission plan review: everything current about the patient, imported
 * on admission, for the admitting doctor to Continue, Modify or Stop, add new
 * orders, save part-way and approve. Nurses (and anyone who cannot sign) see
 * it read-only.
 *
 * A medicine is changed only on the medication chart: Stop withdraws the line
 * ("Stopped on admission review"); Modify is the change-dose path (withdraw
 * "Dose changed", then the prescribe form opens filled in). Any other Stop
 * says "Will be cancelled when you approve" and is cancelled in its own record
 * on approval (./stops.ts); NPWT, staged-care pathways and clerking-plan lines
 * are recorded on the plan only, and say so.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardCheck, Pill, Plus, Save, Trash2 } from 'lucide-react';
import { db } from '../../../../database';
import { useAuth } from '../../../../contexts/AuthContext';
import { Sheet } from '../../../../components/motion';
import type { MedicationRoute } from '../../../../types';
import { categoryOfDrug } from '../../../../data/prescribingCatalogue';
import { patientFullName } from '../../../../utils/patientName';
import { patientLines, type RxLine } from '../../../medications/lines';
import { draftFromLine, emptyDraft, type DraftLine } from '../../../medications/prescribe';
import PrescribeForm from '../../../medications/components/PrescribeForm';
import {
  GROUP_LABEL, GROUP_ORDER, decisionFor, decisionLines, fmtDay, reviewProgress,
  type AdmissionPlan, type DecisionKind, type OrderCategory, type ReviewItem,
} from '../admissionPlan';
import { stopBadge, stopPlanFor, unappliedStops, type StopBadge } from '../stops';
import {
  addReviewOrder, applyApprovedStops, approveAdmissionPlan, beginDoseChange, canReviewAdmissionPlan, decideItem, finishDoseChange,
  recordPrescribed, refreshAdmissionPlan, removeReviewOrder, saveProgress, stopMedicine,
} from '../service';

type Editing = { itemId: string; kind: 'modify' | 'stop'; text: string } | null;
type Prescribing =
  | { kind: 'dose_change'; item: ReviewItem; since: string; initial: DraftLine[]; replaces: { name: string; text: string } }
  | { kind: 'planned'; item: ReviewItem; since: string; initial: DraftLine[] }
  | { kind: 'new'; since: string }
  | null;

const DECISION_STYLE: Record<DecisionKind, string> = {
  continue: 'bg-emerald-100 text-emerald-800',
  modify: 'bg-sky-100 text-sky-800',
  stop: 'bg-red-100 text-red-800',
};
const DECISION_LABEL: Record<DecisionKind, string> = { continue: 'Continue', modify: 'Modified', stop: 'Stopped' };
const STOP_TONE: Record<StopBadge['tone'], string> = {
  pending: 'bg-amber-100 text-amber-900',
  done: 'bg-red-100 text-red-800',
  info: 'bg-gray-100 text-gray-700',
  warn: 'bg-orange-100 text-orange-900',
};

const NEW_ORDER_CATEGORIES: { id: OrderCategory; label: string }[] = [
  { id: 'dressing', label: 'Dressing / wound care' }, { id: 'nutrition', label: 'Nutrition' }, { id: 'monitoring', label: 'Monitoring' },
  { id: 'activity', label: 'Activity' }, { id: 'procedure', label: 'Procedure' }, { id: 'other', label: 'Other' },
];

const routeOf = (r?: string): MedicationRoute => {
  const s = (r || '').toLowerCase();
  if (/\b(iv|intraven)/.test(s)) return 'intravenous';
  if (/\b(im|intramusc)/.test(s)) return 'intramuscular';
  if (/\b(sc|s\/c|subcut)/.test(s)) return 'subcutaneous';
  if (/topic/.test(s)) return 'topical';
  if (/rect|\bpr\b/.test(s)) return 'rectal';
  return 'oral';
};

export default function AdmissionPlanReview({ plan }: { plan: AdmissionPlan }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const doctor = canReviewAdmissionPlan(user);
  const review = plan.admissionReview;
  const pending = review.state === 'pending_review';
  const mayDecide = doctor && pending;

  const patient = useLiveQuery(() => db.patients.get(plan.patientId), [plan.patientId]);
  const admission = useLiveQuery(() => db.admissions.get(review.admissionId), [review.admissionId]);
  const prescriptions = useLiveQuery(() => db.prescriptions.where('patientId').equals(plan.patientId).toArray(), [plan.patientId]);
  const lines = useMemo(() => patientLines(prescriptions ?? [], new Date()), [prescriptions]);

  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [prescribing, setPrescribing] = useState<Prescribing>(null);
  const [newOrder, setNewOrder] = useState<{ category: OrderCategory; text: string; frequency: string; duration: string }>({ category: 'dressing', text: '', frequency: '', duration: '' });

  // Bring a waiting plan up to date with the record when it is opened (prescriptions written since, results arrived).
  const refreshed = useRef(false);
  useEffect(() => {
    if (refreshed.current || !pending) return;
    refreshed.current = true;
    void refreshAdmissionPlan(plan.id).catch(e => console.error('Admission plan refresh failed:', e));
  }, [plan.id, pending]);

  const progress = reviewProgress(review);
  const byGroup = useMemo(() => GROUP_ORDER.map(g => ({ group: g, items: review.items.filter(i => i.group === g) })).filter(x => x.items.length), [review.items]);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    if (!user) return;
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
      setEditing(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That did not work');
    } finally { setBusy(null); }
  };

  const rxLineOf = (item: ReviewItem): RxLine | undefined => lines.all.find(l => `rx:${l.key}` === item.id);

  const startDoseChange = (item: ReviewItem) => run(item.id, async () => {
    const line = rxLineOf(item);
    if (!line) throw new Error('The prescription line was not found on this device.');
    const since = await beginDoseChange(plan.id, item, user!);
    setPrescribing({
      kind: 'dose_change', item, since, initial: [draftFromLine(line, uuidv4())],
      replaces: { name: line.med.name, text: [line.med.name, line.med.dosage, line.med.route, line.med.frequency].filter(Boolean).join(' ') },
    });
  });

  const startPrescribePlanned = (item: ReviewItem) => {
    const d = item.rxDraft ?? { name: item.title };
    const draft: DraftLine = {
      ...emptyDraft(uuidv4(), categoryOfDrug(d.name) ?? ''), name: d.name, dosage: d.dosage || '', route: routeOf(d.route),
      frequency: d.frequency || '', duration: d.duration || '', instructions: d.instructions || '',
    };
    setPrescribing({ kind: 'planned', item, since: new Date().toISOString(), initial: [draft] });
  };

  // The prescribe sheet may report both "done" and "closed": act once per opening.
  const prescribingRef = useRef<Prescribing>(null);
  useEffect(() => { prescribingRef.current = prescribing; }, [prescribing]);
  const prescribeDone = async (cancelled: boolean) => {
    const p = prescribingRef.current;
    prescribingRef.current = null;
    setPrescribing(null);
    if (!p || !user) return;
    try {
      if (p.kind === 'dose_change') {
        await finishDoseChange(plan.id, p.item, p.since, user);
        toast[cancelled ? 'error' : 'success'](cancelled ? `${p.item.title} stays withdrawn: the new dose was not prescribed` : `${p.item.title}: dose changed`);
      } else if (p.kind === 'planned' && !cancelled) {
        const r = await recordPrescribed(plan.id, p.item, p.since, user);
        if (r) toast.success(`${p.item.title} prescribed`);
      } else if (p.kind === 'new' && !cancelled) {
        await refreshAdmissionPlan(plan.id);
        toast.success('Prescribed: Continue it on the list to include it');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The decision could not be saved');
    }
  };

  const approve = () => run('approve', async () => {
    const r = await approveAdmissionPlan(plan.id, user!);
    if (r.sourceErrors.length) toast.error(`Approved, but some records could not be updated: ${r.sourceErrors.join('; ')}`);
  }, 'Admission plan approved');

  const unapplied = unappliedStops(review);
  const retryStops = () => run('stops', async () => {
    const r = await applyApprovedStops(plan.id, user!);
    if (r.sourceErrors.length) throw new Error(`Some records could not be updated: ${r.sourceErrors.join('; ')}`);
  }, 'Stops applied');

  const name = patient ? patientFullName(patient, 'Unnamed patient') : '';

  const renderButtons = (item: ReviewItem) => {
    if (!mayDecide || item.endedNote) return null;
    const d = decisionFor(review, item.id);
    const locked = !!d?.effect; // the chart was already changed
    if (locked) return null;
    const b = 'text-xs px-2.5 py-1.5 rounded-lg border disabled:opacity-50';
    const dis = busy === item.id;
    if (item.source === 'added') {
      return (
        <button type="button" disabled={dis} className={`${b} border-gray-300 text-gray-700`} onClick={() => run(item.id, () => removeReviewOrder(plan.id, item.id, user!), 'Order removed')}>
          <Trash2 size={12} className="inline mr-1" aria-hidden="true" />Remove
        </button>
      );
    }
    if (item.source === 'prescription') {
      return (
        <>
          <button type="button" disabled={dis} className={`${b} border-emerald-400 text-emerald-800`} onClick={() => run(item.id, () => decideItem(plan.id, item, 'continue', user!))}>Continue</button>
          <button type="button" disabled={dis} className={`${b} border-sky-400 text-sky-800`} onClick={() => startDoseChange(item)} title="Withdraw this line (Dose changed) and prescribe the new dose">Modify dose</button>
          <button type="button" disabled={dis} className={`${b} border-red-300 text-red-700`} onClick={() => setEditing({ itemId: item.id, kind: 'stop', text: '' })}>Stop</button>
        </>
      );
    }
    if (item.rxDraft) {
      return (
        <>
          <button type="button" disabled={dis} className={`${b} border-emerald-400 text-emerald-800`} onClick={() => startPrescribePlanned(item)}><Pill size={12} className="inline mr-1" aria-hidden="true" />Prescribe</button>
          <button type="button" disabled={dis} className={`${b} border-red-300 text-red-700`} onClick={() => setEditing({ itemId: item.id, kind: 'stop', text: '' })}>Not needed</button>
        </>
      );
    }
    return (
      <>
        <button type="button" disabled={dis} className={`${b} border-emerald-400 text-emerald-800`} onClick={() => run(item.id, () => decideItem(plan.id, item, 'continue', user!))}>Continue</button>
        <button type="button" disabled={dis} className={`${b} border-sky-400 text-sky-800`} onClick={() => setEditing({ itemId: item.id, kind: 'modify', text: d?.newText || item.title })}>Modify</button>
        <button type="button" disabled={dis} className={`${b} border-red-300 text-red-700`} onClick={() => setEditing({ itemId: item.id, kind: 'stop', text: '' })}>Stop</button>
      </>
    );
  };

  const renderEditor = (item: ReviewItem) => {
    if (!editing || editing.itemId !== item.id) return null;
    const medicine = item.source === 'prescription';
    const confirm = () => {
      if (editing.kind === 'modify') return run(item.id, () => decideItem(plan.id, item, 'modify', user!, { newText: editing.text }), 'Saved');
      if (medicine) return run(item.id, () => stopMedicine(plan.id, item, editing.text, user!), `${item.title} withdrawn`);
      return run(item.id, () => decideItem(plan.id, item, 'stop', user!, { note: editing.text }),
        stopPlanFor(item).timing === 'approve' ? 'Stopped: it will be cancelled when you approve' : 'Stopped: recorded on the plan');
    };
    const stopPlan = stopPlanFor(item);
    const stopLabel = medicine
      ? 'Reason (the medicine is withdrawn on the chart now: "Stopped on admission review")'
      : stopPlan.timing === 'approve'
        ? `Reason (optional). ${stopPlan.will} when you approve the plan ("Stopped on admission review").`
        : `Reason (optional). Recorded on the admission plan only: ${stopPlan.why ?? 'this record has no cancel status'}.`;
    return (
      <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2">
        {editing.kind === 'modify'
          ? <label className="block text-xs font-medium text-gray-700">The order as it should now read
            <textarea className="input mt-1 w-full" rows={2} value={editing.text} onChange={e => setEditing({ ...editing, text: e.target.value })} />
          </label>
          : <label className="block text-xs font-medium text-gray-700">{stopLabel}
            <input className="input mt-1 w-full" value={editing.text} onChange={e => setEditing({ ...editing, text: e.target.value })} placeholder="e.g. not needed on the ward" />
          </label>}
        <div className="flex gap-2 justify-end">
          <button type="button" className="btn btn-ghost text-sm" onClick={() => setEditing(null)}>Cancel</button>
          <button type="button" disabled={busy === item.id || (editing.kind === 'modify' && !editing.text.trim())}
            className={`btn text-sm ${editing.kind === 'stop' ? 'btn-danger' : 'btn-primary'}`} onClick={confirm}>
            {editing.kind === 'modify' ? 'Save change' : medicine ? 'Withdraw medicine' : 'Stop'}
          </button>
        </div>
      </div>
    );
  };

  const renderItem = (item: ReviewItem) => {
    const d = decisionFor(review, item.id);
    const stop = stopBadge(item, d, review.state);
    return (
      <li key={item.id} className={`px-4 py-3 ${item.endedNote && !d ? 'opacity-60' : ''}`} data-testid="admission-plan-item">
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1 min-w-[12rem]">
            <p className={`font-medium text-gray-900 ${d?.decision === 'stop' ? 'line-through' : ''}`}>{item.title}</p>
            {item.detail && <p className="text-sm text-gray-700">{item.detail}</p>}
            <p className="text-xs text-gray-500">{item.sourceLabel}</p>
            {(item.flags ?? []).map(f => (
              <p key={f} className={`text-xs ${f.startsWith('⚠') ? 'text-red-700' : /^(held|stopped by the nurse)/i.test(f) ? 'text-purple-800' : 'text-gray-600'}`}>{f}</p>
            ))}
            {item.endedNote && !d && <p className="text-xs text-gray-600 italic">{item.endedNote}</p>}
            {d && (
              <p className="mt-1 text-xs">
                <span className={`rounded-full px-2 py-0.5 font-medium ${DECISION_STYLE[d.decision]}`}>{item.source === 'added' ? 'Added' : DECISION_LABEL[d.decision]}</span>
                {d.decision === 'modify' && d.newText && <span className="ml-2 text-sky-900">→ {d.newText}</span>}
                {d.note && <span className="ml-2 text-gray-700">{d.note}</span>}
                {d.effect && <span className="ml-2 text-gray-500">· {d.effect}</span>}
                {d.byName && <span className="ml-2 text-gray-400">· {d.byName}</span>}
              </p>
            )}
            {stop && (
              <p className="mt-1 text-xs" data-testid="admission-plan-stop-status">
                <span className={`rounded-full px-2 py-0.5 font-medium ${STOP_TONE[stop.tone]}`}>{stop.label}</span>
                {stop.text && !d?.effect && <span className="ml-2 text-gray-600">{stop.text}</span>}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">{renderButtons(item)}</div>
        </div>
        {renderEditor(item)}
      </li>
    );
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4" data-testid="admission-plan-review">
      <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
      </button>

      <div className="card p-4 sm:p-6 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <ClipboardCheck className="text-sky-700" aria-hidden="true" />
          <h1 className="text-xl font-bold text-gray-900">{plan.title}</h1>
          {pending
            ? <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-amber-100 text-amber-800">Awaiting the admitting doctor's review</span>
            : <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-emerald-100 text-emerald-800">Approved</span>}
        </div>
        <p className="text-sm text-gray-700">
          {patient && <Link to={`/patients/${encodeURIComponent(plan.patientId)}`} className="font-medium text-sky-700 hover:underline">{name}</Link>}
          {admission && <> · {admission.admissionNumber} · {admission.wardName}{admission.bedNumber ? ` bed ${admission.bedNumber}` : ''} · admitted {fmtDay(admission.admissionDate)}</>}
        </p>
        {!pending && review.approvedAt && (
          <p className="text-sm text-emerald-800">Approved by {review.approvedByName || review.approvedById} on {fmtDay(review.approvedAt)} {new Date(review.approvedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</p>
        )}
        {pending && (
          <p className="text-sm text-gray-600">
            Imported on admission from the patient's current records. Decide on each item: <strong>Continue</strong>, <strong>Modify</strong> or <strong>Stop</strong>.
            Stopping a medicine withdraws it on the medication chart at once; anything else you stop is cancelled in its own record (lab request, investigation, consumables, infusion…) when you approve. {progress.decided} of {progress.total} decided
            {review.lastSavedAt ? ` · last saved ${fmtDay(review.lastSavedAt)} ${new Date(review.lastSavedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${review.lastSavedByName ? ` by ${review.lastSavedByName}` : ''}` : ''}.
          </p>
        )}
        {pending && !doctor && <p className="text-sm rounded-lg bg-sky-50 text-sky-900 px-3 py-2">Only a doctor can review and approve the admission plan. You can view it; the current orders stay as they are until it is approved.</p>}
      </div>

      {(review.warnings.length > 0 || review.problems.length > 0 || review.implants.length > 0) && (
        <section className="card p-4 space-y-2" aria-label="Allergies, problems and implants">
          {review.warnings.length > 0 && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2">
              <p className="text-sm font-semibold text-red-800 flex items-center gap-1"><AlertTriangle size={16} aria-hidden="true" /> Allergies and drug reactions</p>
              <ul className="text-sm text-red-800 list-disc ml-5">{review.warnings.map(w => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
          {review.warnings.length === 0 && <p className="text-sm text-gray-600">No allergies or drug reactions recorded.</p>}
          {review.problems.length > 0 && <p className="text-sm text-gray-800"><span className="font-semibold">Active problems:</span> {review.problems.join('; ')}</p>}
          {review.implants.length > 0 && <p className="text-sm text-gray-800"><span className="font-semibold">Implants in situ:</span> {review.implants.join('; ')}</p>}
        </section>
      )}

      {review.items.length === 0 && <p className="card p-4 text-sm text-gray-600">Nothing current was found to import (no running medicines, open orders or pending investigations). Add the admission orders below.</p>}

      {byGroup.map(({ group, items }) => (
        <section key={group} className="card" aria-label={GROUP_LABEL[group]}>
          <p className="px-4 pt-3 text-sm font-semibold text-gray-900">{GROUP_LABEL[group]} <span className="font-normal text-gray-500">({items.length})</span></p>
          <ul className="divide-y divide-gray-100">{items.map(renderItem)}</ul>
        </section>
      ))}

      {mayDecide && (
        <section className="card p-4 space-y-3" aria-label="Add an order">
          <p className="text-sm font-semibold text-gray-900">Add an order</p>
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
            <select className="input" value={newOrder.category} onChange={e => setNewOrder({ ...newOrder, category: e.target.value as OrderCategory })} aria-label="Order type">
              {NEW_ORDER_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <input className="input" value={newOrder.text} onChange={e => setNewOrder({ ...newOrder, text: e.target.value })} placeholder="e.g. Daily honey dressing to the right leg wound" aria-label="Order" />
            <input className="input" value={newOrder.frequency} onChange={e => setNewOrder({ ...newOrder, frequency: e.target.value })} placeholder="How often (optional)" aria-label="How often" />
            <input className="input" value={newOrder.duration} onChange={e => setNewOrder({ ...newOrder, duration: e.target.value })} placeholder="For how long (optional)" aria-label="For how long" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary text-sm" disabled={!newOrder.text.trim() || busy === 'add'}
              onClick={() => run('add', async () => { await addReviewOrder(plan.id, newOrder, user!); setNewOrder({ ...newOrder, text: '', frequency: '', duration: '' }); }, 'Order added')}>
              <Plus size={16} aria-hidden="true" /> Add order
            </button>
            <button type="button" className="btn btn-secondary text-sm" onClick={() => setPrescribing({ kind: 'new', since: new Date().toISOString() })}>
              <Pill size={16} aria-hidden="true" /> Prescribe a new medicine
            </button>
          </div>
        </section>
      )}

      {mayDecide && (
        <div className="card p-4 flex flex-wrap items-center gap-2 sticky bottom-2">
          <p className="flex-1 text-sm text-gray-700">
            {progress.remaining === 0 ? 'Every item is decided.' : `${progress.remaining} item${progress.remaining === 1 ? '' : 's'} still to decide.`}
          </p>
          <button type="button" className="btn btn-secondary text-sm" disabled={busy === 'save'}
            onClick={() => run('save', () => saveProgress(plan.id, user!), 'Saved: finish the review later')}>
            <Save size={16} aria-hidden="true" /> Save and finish later
          </button>
          <button type="button" className="btn btn-primary text-sm" disabled={progress.remaining > 0 || busy === 'approve'} onClick={approve}
            title={progress.remaining > 0 ? 'Decide on every item first' : 'Approve the admission plan'}>
            <CheckCircle2 size={16} aria-hidden="true" /> Approve plan
          </button>
        </div>
      )}

      {!pending && doctor && unapplied.length > 0 && (
        <div className="card p-4 flex flex-wrap items-center gap-2 border border-orange-200 bg-orange-50">
          <p className="flex-1 text-sm text-orange-900">
            {unapplied.length} stop{unapplied.length === 1 ? '' : 's'} not yet applied to {unapplied.length === 1 ? 'its record' : 'their records'}: {unapplied.slice(0, 3).map(i => i.title).join(', ')}{unapplied.length > 3 ? '…' : ''}
          </p>
          <button type="button" className="btn btn-secondary text-sm" disabled={busy === 'stops'} onClick={retryStops}>Apply the stops</button>
        </div>
      )}

      {!pending && (
        <section className="card p-4 space-y-2" aria-label="Decisions">
          <p className="text-sm font-semibold text-gray-900">Decisions</p>
          <ul className="text-sm text-gray-800 list-disc ml-5">{decisionLines(review).map((l, i) => <li key={i}>{l}</li>)}</ul>
          {plan.orders.length > 0 && (
            <>
              <p className="text-sm font-semibold text-gray-900 pt-2">Approved orders ({plan.orders.length})</p>
              <ul className="text-sm text-gray-800 list-disc ml-5">{plan.orders.map(o => <li key={o.id}>{o.order}{o.frequency ? ` · ${o.frequency}` : ''}{o.duration ? ` · ${o.duration}` : ''}</li>)}</ul>
            </>
          )}
        </section>
      )}

      <Sheet open={!!prescribing} onClose={() => { void prescribeDone(true); }} label={prescribing?.kind === 'dose_change' ? 'Change dose' : 'New prescription'}
        size="3xl" scroll="content" closeOnBackdrop={false}>
        {() => (patient && prescribing ? (
          <PrescribeForm patient={patient}
            active={lines.active.filter(l => prescribing.kind === 'new' || `rx:${l.key}` !== prescribing.item.id)}
            initial={prescribing.kind === 'new' ? undefined : prescribing.initial}
            replaces={prescribing.kind === 'dose_change' ? prescribing.replaces : undefined}
            note={prescribing.kind === 'new' ? undefined : `From the admission plan review: ${prescribing.item.title}`}
            onDone={() => { void prescribeDone(false); }} onCancel={() => { void prescribeDone(true); }} />
        ) : null)}
      </Sheet>
    </div>
  );
}
