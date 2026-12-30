/**
 * "Request" beside a check-and-act line that says to repeat a test
 * (repeatRequests.ts). Tapping opens the request pre-filled (tests, due
 * time, reason); staff confirm and it becomes a real investigation request
 * through the existing request path (createRequestsFromReview), printed on
 * the existing request PDF. Nothing is sent. Also the due/overdue chips for
 * the patient page and the ward round. Wording DRAFT (REPEAT_WORDING_CONFIRMED).
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useLiveQuery } from 'dexie-react-hooks';
import { Clock, FlaskConical } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import type { Patient } from '../../../types';
import { createRequestsFromReview } from '../../investigations/reviewRequests';
import {
  dueLabel, pendingRepeats, pendingText, repeatFromLine, REPEAT_SOURCE_PREFIX, REPEAT_WORDING_CONFIRMED,
  type PendingRepeat, type RepeatContext,
} from '../repeatRequests';

const DraftWording: React.FC = () => (REPEAT_WORDING_CONFIRMED ? null : (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="repeat-draft">Draft wording</span>
));

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** The button and, once tapped, the pre-filled request to confirm. Renders nothing when the line asks for no lab repeat. */
export const RepeatRequestButton: React.FC<{ patient: Pick<Patient, 'id' | 'hospitalId' | 'registeredHospitalId'>; line: string; ctx: RepeatContext }> = ({ patient, line, ctx }) => {
  const { user } = useAuth();
  const suggestion = useMemo(() => repeatFromLine(line, ctx), [line, ctx.title, ctx.severity, ctx.nextOperationAt, (ctx.contextCodes ?? []).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [due, setDue] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  if (!suggestion) return null;

  const start = () => {
    setTicks(Object.fromEntries(suggestion.tests.map(t => [t.code, t.ticked])));
    setDue(toLocalInput(suggestion.dueAt));
    setReason(suggestion.reason);
    setOpen(true);
  };
  const dueAt = due ? new Date(due) : null;
  const chosen = suggestion.tests.filter(t => ticks[t.code]);
  const urgent = dueAt ? dueAt.getTime() - Date.now() <= 24 * 3_600_000 : suggestion.priority === 'urgent';

  const confirm = async () => {
    if (!user) { toast.error('Sign in to request tests'); return; }
    if (!chosen.length) { toast.error('Tick at least one test'); return; }
    if (!dueAt || !Number.isFinite(dueAt.getTime())) { toast.error('Set when the test is due'); return; }
    setBusy(true);
    try {
      const mods = { due: dueLabel(dueAt), _dueAt: dueAt.toISOString() };
      const res = await createRequestsFromReview({
        patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId,
        sourceKey: `${REPEAT_SOURCE_PREFIX}${Date.now().toString(36)}`, diagnosis: reason.trim() || suggestion.reason,
        context: `Repeat test: ${reason.trim() || suggestion.reason}. ${line}`,
        lines: chosen.map(t => ({ code: t.code, priority: urgent ? 'urgent' : 'routine', modifiers: mods })),
      }, user);
      const made = res.bundles.flatMap(b => b.items.filter(i => i.ticked).map(i => i.name));
      const skipped = res.skipped.map(s => `${suggestion.tests.find(t => t.code === s.code)?.label ?? s.code} (already requested ${s.at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})`);
      const msg = [made.length ? `Requested: ${made.join(', ')} — ${dueLabel(dueAt)}` : '', skipped.length ? `Not requested again: ${skipped.join(', ')}` : ''].filter(Boolean).join('. ');
      setDone(msg || 'Nothing new to request');
      if (made.length) toast.success('Repeat test requested'); else toast('Already requested');
      setOpen(false);
    } catch (e) {
      toast.error(`Could not request: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  if (done) return <span className="ml-1 text-[11px] text-emerald-800" data-testid="repeat-done">✓ {done}</span>;
  if (!open) {
    return (
      <button type="button" onClick={start} data-testid="repeat-request"
        className="ml-1.5 inline-flex items-center gap-1 rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-indigo-800 align-middle">
        <FlaskConical size={11} aria-hidden="true" /> Request
      </button>
    );
  }
  return (
    <div className="mt-1 rounded border border-indigo-200 bg-white p-2 text-xs text-gray-900 space-y-1.5" data-testid="repeat-sheet">
      <p className="font-semibold">Request a repeat test<DraftWording /></p>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Tests</legend>
        {suggestion.tests.map(t => (
          <label key={t.code} className="inline-flex items-center gap-1">
            <input type="checkbox" checked={!!ticks[t.code]} onChange={e => setTicks(v => ({ ...v, [t.code]: e.target.checked }))} />{t.label}
          </label>
        ))}
      </fieldset>
      <label className="block">Due <span className="text-gray-500">({suggestion.dueText})</span>
        <input type="datetime-local" value={due} onChange={e => setDue(e.target.value)} className="ml-1 rounded border border-gray-300 px-1 py-0.5" data-testid="repeat-due" />
      </label>
      <label className="block">Reason
        <input type="text" value={reason} onChange={e => setReason(e.target.value)} className="mt-0.5 w-full rounded border border-gray-300 px-1 py-0.5" />
      </label>
      <p className="text-gray-600">{urgent ? 'Urgent (due within 24 hours).' : 'Routine.'} It goes on the patient's investigation requests and the request form; nothing is sent.</p>
      <div className="flex gap-1.5">
        <button type="button" disabled={busy} onClick={confirm} className="rounded bg-indigo-700 px-2 py-1 font-medium text-white disabled:opacity-60" data-testid="repeat-confirm">Confirm request</button>
        <button type="button" onClick={() => setOpen(false)} className="rounded border border-gray-300 px-2 py-1">Cancel</button>
      </div>
    </div>
  );
};

/** Repeats still waiting for these patients (live). */
export function usePendingRepeats(patientIds: string[]): PendingRepeat[] {
  const key = patientIds.join('|');
  const rows = useLiveQuery(async () => {
    if (!patientIds.length) return { bundles: [], investigations: [] };
    const bundles = (await db.investigationRequestBundles.where('patientId').anyOf(patientIds).toArray())
      .filter(b => b.sourceAssessmentId?.startsWith(REPEAT_SOURCE_PREFIX));
    if (!bundles.length) return { bundles, investigations: [] };
    const investigations = await db.investigations.where('patientId').anyOf([...new Set(bundles.map(b => b.patientId))]).toArray();
    return { bundles, investigations };
  }, [key]);
  return useMemo(() => (rows ? pendingRepeats(rows.bundles, rows.investigations) : []), [rows]);
}

/** Due/overdue repeat tests, as small chips (patient page, ward round). */
export const PendingRepeatChips: React.FC<{ pending: PendingRepeat[]; className?: string }> = ({ pending, className = '' }) => {
  if (!pending.length) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`} data-testid="repeat-pending">
      {pending.map(p => (
        <span key={`${p.bundleId}-${p.code}`} title={p.reason}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${p.overdue ? 'border-red-300 bg-red-50 text-red-900' : 'border-sky-300 bg-sky-50 text-sky-900'}`}
          data-testid={p.overdue ? 'repeat-overdue' : 'repeat-due-chip'}>
          <Clock size={12} aria-hidden="true" />{pendingText(p)}
        </span>
      ))}
    </span>
  );
};
