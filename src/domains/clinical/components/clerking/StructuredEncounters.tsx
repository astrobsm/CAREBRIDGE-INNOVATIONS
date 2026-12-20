/**
 * Patient panels for structured encounters:
 *   StructuredEncountersPanel  start / continue the initial clerking,
 *                              follow-ups, review & sign, problem list and
 *                              plan tracking, encounter history.
 *   ClinicalOutcomesSummary    outcomes of every tracked problem and plan
 *                              item across encounters (clinical summary).
 *
 * Both read Dexie live, so a clerking signed on this device, or pulled in by
 * sync from another, appears without a reload.
 */
import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../../../../contexts/AuthContext';
import type { PatientContext } from '../../clerking/engine';
import type { ClinicalPlanItem, ClinicalProblem } from '../../clerking/records';
import {
  actorOf, appSummaryFor, listForPatient, localDraft, markEncounterInError, planLinesForSummary, saveProseSummary, updateTracked, type ClerkedEncounter,
} from '../../services/clerkingService';
import { canSign as roleCanSign, messageOf } from '../../clerking/lifecycle';
import { isNurseClerking, NURSE_LABEL, openReturn, provenanceLine } from '../../clerking/nurseClerking';
import type { ProseSummary } from '../../clerking/records';
import { factsForClerking, noteWithSummary } from '../../clerking/summary';
import { requestClaudeSummary } from '../../clerking/summaryAi';
import { AsyncButton, useActionStatus } from '../../../../components/motion';
import InitialEncounterForm from './InitialEncounterForm';
import FollowUpEncounterForm from './FollowUpEncounterForm';
import { ProseSummaryBlock } from './ProseSummaryBlock';
import { ReadableClerking } from './ReadableClerking';
import { READABLE_PRINT_CSS, readableClerking, readableHtml } from '../../clerking/readable';
import { ProblemTracker } from './ProblemTracker';

const STATUS_STYLE: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700', pending_review: 'bg-amber-100 text-amber-800', signed: 'bg-green-100 text-green-800', entered_in_error: 'bg-red-100 text-red-700 line-through',
  active: 'bg-blue-100 text-blue-800', improving: 'bg-green-100 text-green-800', worsening: 'bg-red-100 text-red-800', resolved: 'bg-emerald-100 text-emerald-800', ruled_out: 'bg-slate-100 text-slate-700',
  pending: 'bg-gray-100 text-gray-700', in_progress: 'bg-blue-100 text-blue-800', done: 'bg-green-100 text-green-800', not_done: 'bg-amber-100 text-amber-800', stopped: 'bg-slate-100 text-slate-700',
};
const label = (s: string) => s.replace(/_/g, ' ');
const Badge: React.FC<{ s: string }> = ({ s }) => <span className={`text-[11px] px-2 py-0.5 rounded-full capitalize ${STATUS_STYLE[s] || 'bg-gray-100'}`}>{label(s)}</span>;
/** "Initial clerking" / "Follow-up", or "Nurse's clerking (initial)" when a nurse wrote it. */
const kindLabel = (c: ClerkedEncounter['clerking']) => (isNurseClerking(c)
  ? `${NURSE_LABEL} (${c.kind === 'initial' ? 'initial' : 'follow-up'})`
  : c.kind === 'initial' ? 'Initial clerking' : 'Follow-up');
const fmt = (d?: string | Date | null) => (d ? new Date(d).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

/** The patient's structured encounters, problems and plan, live. */
function usePatientClerking(patientId: string) {
  return useLiveQuery(() => listForPatient(patientId), [patientId]);
}

export interface StructuredEncountersPanelProps {
  patientId: string;
  patientLabel: string;
  ctx: PatientContext;
  /** Names, hospital number, phone — removed from anything sent to the AI. */
  identifiers?: string[];
  hospitalId?: string;
  /** Open straight into a form (e.g. from the encounter page). */
  autoOpen?: 'initial' | 'follow_up';
  /** With autoOpen 'initial': start the clerking with this complaint (wound clinic visit). */
  initialComplaintId?: string;
}

export const StructuredEncountersPanel: React.FC<StructuredEncountersPanelProps> = ({ patientId, patientLabel, ctx, identifiers, hospitalId, autoOpen, initialComplaintId }) => {
  const { user } = useAuth();
  const state = usePatientClerking(patientId);
  const [form, setForm] = useState<{ type: 'initial' | 'follow_up'; existing?: ClerkedEncounter | null } | null>(autoOpen ? { type: autoOpen } : null);
  const [viewing, setViewing] = useState<string | null>(null);
  const userName = user ? actorOf(user).name || 'Clinician' : 'Clinician';

  const all = state?.encounters || [];
  const encounters = all.filter(e => e.clerking.status !== 'entered_in_error' || viewing === e.id);
  const initial = all.find(e => e.clerking.kind === 'initial' && !['entered_in_error', 'draft'].includes(e.clerking.status))
    || all.find(e => e.clerking.kind === 'initial' && e.clerking.status !== 'entered_in_error');
  const myDraft = all.find(e => e.clerking.status === 'draft' && String(e.clerking.createdBy) === String(user?.id));
  const localInitial = localDraft.load<unknown>(patientId, 'initial');
  const pending = all.filter(e => e.clerking.status === 'pending_review');
  // What clerkings awaiting approval propose: nothing of it is tracked until a doctor approves.
  const proposed = pending.reduce((n, e) => n + (e.clerking.suggestions || []).filter(s => s.decision === 'accepted').length, 0);
  const problems = state?.problems || [];
  const planItems = state?.planItems || [];
  const canSign = roleCanSign(user ? actorOf(user) : null);

  const openExisting = (e: ClerkedEncounter) => setForm({ type: e.clerking.kind, existing: e });

  const changeStatus = async (kind: 'problem' | 'plan', id: string, status: string) => {
    if (!user) return;
    try { await updateTracked(kind, id, status, undefined, user); }
    catch (e) { toast.error(messageOf(e, 'Could not update')); }
  };

  const markError = async (e: ClerkedEncounter) => {
    if (!user) return;
    const reason = window.prompt('Why is this encounter entered in error? (required)');
    if (!reason) return;
    try { await markEncounterInError(e.id, user, reason); toast.success('Marked entered in error'); }
    catch (err) { toast.error(messageOf(err, 'Could not update')); }
  };

  const common = { patientId, patientLabel, ctx, userName, canSign, identifiers, hospitalId, onClose: () => setForm(null), onSaved: () => undefined };

  return (
    <div className="bg-white rounded-xl border-2 border-green-200 overflow-hidden">
      <div className="bg-gradient-to-r from-green-50 to-emerald-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-gray-900">🩺 Initial Patient Encounter <span className="text-xs font-normal text-gray-500">· structured clerking</span></h3>
          <p className="text-xs text-gray-600">Detailed review by the nurse, house officer or junior registrar, with rule-based and AI-assisted differentials for a doctor's approval.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {myDraft ? (
            <button type="button" onClick={() => openExisting(myDraft)} className="px-3 py-2 text-sm rounded-lg bg-green-600 text-white">Continue draft ({myDraft.clerking.kind === 'initial' ? 'initial' : 'follow-up'})</button>
          ) : (
            <button type="button" onClick={() => setForm({ type: 'initial' })} className="px-3 py-2 text-sm rounded-lg bg-green-600 text-white">
              {localInitial ? 'Continue clerking (saved on this device)' : initial ? 'New initial clerking' : 'Start initial clerking'}
            </button>
          )}
          <button type="button" disabled={!initial && problems.length === 0} onClick={() => setForm({ type: 'follow_up' })}
            title={!initial ? 'Complete an initial clerking first' : undefined}
            className="px-3 py-2 text-sm rounded-lg border border-green-600 text-green-700 disabled:opacity-40">Follow-up encounter</button>
          <Link to={`/patients/${patientId}/clinical-summary`} className="px-3 py-2 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50">
            Scribe summary &amp; treatment plan
          </Link>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {!state && <p className="text-xs text-gray-500">Loading…</p>}

        {canSign && pending.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
            <p className="text-sm font-semibold text-amber-900 mb-2">Awaiting your review</p>
            {pending.map(e => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm py-1">
                <span>{kindLabel(e.clerking)} by {e.clerking.createdByName || 'unknown'} · {fmt(e.clerking.submittedAt || e.updatedAt)}</span>
                <button type="button" onClick={() => openExisting(e)} className="px-3 py-1 text-xs rounded bg-amber-600 text-white">
                  {isNurseClerking(e.clerking) ? 'Review & approve' : 'Review & sign'}
                </button>
              </div>
            ))}
          </div>
        )}

        {proposed > 0 && (
          <p className="text-xs rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-2 text-amber-900" data-testid="proposed-note">
            {proposed} item(s) proposed in {pending.length} clerking(s) awaiting a doctor's approval are not tracked yet: they join the problem list and plan when approved.
          </p>
        )}

        {state && (problems.length > 0 || planItems.length > 0) && (
          <ProblemTracker patientId={patientId} hospitalId={hospitalId} problems={problems} planItems={planItems}
            onProblemStatus={(id, s) => changeStatus('problem', id, s)} onPlanStatus={(id, s) => changeStatus('plan', id, s)} />
        )}

        {state && encounters.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-gray-700 mb-2">Structured encounters</h4>
            <ul className="divide-y divide-gray-100 border rounded-lg">
              {encounters.map(e => (
                <li key={e.id} className="p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm">
                      <span className="font-medium">{kindLabel(e.clerking)}</span>{' '}
                      <Badge s={e.clerking.status} />
                      {openReturn(e.clerking) && <span className="ml-1 text-[11px] px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">returned with comments</span>}
                      <span className="block text-[11px] text-gray-500">
                        {isNurseClerking(e.clerking)
                          ? `${fmt(e.createdAt)} · ${provenanceLine(e.clerking)}`
                          : `${fmt(e.createdAt)} · ${e.clerking.createdByName || 'unknown'}${e.clerking.signedByName ? ` · signed by ${e.clerking.signedByName} ${fmt(e.clerking.signedAt)}` : ''}`}
                      </span>
                      {openReturn(e.clerking) && <span className="block text-xs text-orange-800">{openReturn(e.clerking)!.byName || 'Doctor'}: {openReturn(e.clerking)!.comment}</span>}
                      {e.clerking.summary?.complaints?.length > 0 && <span className="block text-xs text-gray-600">{e.clerking.summary.complaints.map((c: { label: string }) => c.label).join(' · ')}</span>}
                    </div>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => setViewing(viewing === e.id ? null : e.id)} className="px-2 py-1 text-xs rounded border">{viewing === e.id ? 'Hide' : 'View note'}</button>
                      {['draft', 'pending_review'].includes(e.clerking.status) && (String(e.clerking.createdBy) === String(user?.id) || canSign) && (
                        <button type="button" onClick={() => openExisting(e)} className="px-2 py-1 text-xs rounded border border-green-600 text-green-700">Open</button>
                      )}
                      {e.clerking.status !== 'entered_in_error' && (
                        <button type="button" onClick={() => markError(e)} className="px-2 py-1 text-xs rounded border text-red-600">Entered in error</button>
                      )}
                    </div>
                  </div>
                  {viewing === e.id && <EncounterNoteView encounter={e} ctx={ctx} identifiers={identifiers} patientLabel={patientLabel} />}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {form?.type === 'initial' && <InitialEncounterForm {...common} existing={form.existing} initialComplaintId={form.existing ? undefined : initialComplaintId} />}
      {form?.type === 'follow_up' && (
        <FollowUpEncounterForm {...common} problems={problems} planItems={planItems} initial={initial} existing={form.existing} />
      )}
    </div>
  );
};

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Print a note in its own window, laid out like the screen (captions, bold values). */
function printNote(title: string, text: string) {
  const w = window.open('', '_blank');
  if (!w) { toast.error('Allow pop-ups to print'); return; }
  w.document.write(`<!DOCTYPE html><html><head><title>${escapeHtml(title)}</title><style>${READABLE_PRINT_CSS}</style></head><body><h2>${escapeHtml(title)}</h2>${readableHtml(readableClerking(text))}</body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

/**
 * A stored clerking's note, with its summary block on top: written by the app
 * or by Claude (the clinician chooses each time), editable, saved on the
 * clerking even after signing; copied and printed with the summary first.
 */
const EncounterNoteView: React.FC<{ encounter: ClerkedEncounter; ctx: PatientContext; identifiers?: string[]; patientLabel: string }> = ({ encounter: e, ctx, identifiers = [], patientLabel }) => {
  const { user } = useAuth();
  const fx = useActionStatus();
  const stored = e.clerking.proseSummary ?? null;
  const [draft, setDraft] = useState<ProseSummary | null>(stored);
  const dirty = (draft?.text || '') !== (stored?.text || '');
  const voided = e.clerking.status === 'entered_in_error';
  const note = `${noteWithSummary(e.clerking.narrative || 'No note generated.', voided ? stored : draft)}${e.clerking.errorReason ? `\n\nENTERED IN ERROR: ${e.clerking.errorReason}` : ''}`;
  const userName = user ? actorOf(user).name || 'Clinician' : undefined;

  const save = async () => {
    if (!user) return;
    fx.start();
    try { await saveProseSummary(e.id, draft, user); fx.done(); toast.success('Summary saved'); }
    catch (err) { fx.error(); toast.error(messageOf(err, 'Could not save the summary')); }
  };

  return (
    <div className="mt-2 space-y-2">
      <ProseSummaryBlock value={draft} onChange={setDraft} userName={userName} readOnly={voided}
        writeWithApp={async () => (await appSummaryFor(e, userName)).text}
        writeWithClaude={async () => requestClaudeSummary(factsForClerking(e.clerking, ctx, await planLinesForSummary(e.id)), identifiers)}
        actions={dirty && (
          <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={save}
            className="px-3 py-1.5 text-xs rounded-lg border border-green-600 text-green-700">Save summary</AsyncButton>
        )} />
      <div className="flex justify-end gap-3">
        <button type="button" className="text-xs underline" onClick={() => { navigator.clipboard?.writeText(note); toast.success('Copied'); }}>Copy</button>
        <button type="button" className="text-xs underline" onClick={() => printNote(`${e.clerking.kind === 'initial' ? 'Clerking' : 'Follow-up'} — ${patientLabel}`, note)}>Print</button>
      </div>
      <div className="bg-gray-50 border rounded-lg px-3.5 py-3 max-h-[32rem] overflow-auto">
        <ReadableClerking text={e.clerking.narrative} empty={<p className="text-sm text-gray-500">No note generated.</p>} />
        {e.clerking.errorReason && <p className="mt-3 text-[13.2px] font-bold text-red-700">ENTERED IN ERROR: {e.clerking.errorReason}</p>}
      </div>
    </div>
  );
};

/** Outcomes of the structured encounters, for the clinical summary. */
export const ClinicalOutcomesSummary: React.FC<{ patientId: string }> = ({ patientId }) => {
  const state = usePatientClerking(patientId);
  if (!state) return null;
  const live = state.encounters.filter(e => e.clerking.status !== 'entered_in_error');
  if (!live.length) return null;

  const initial = live.filter(e => e.clerking.kind === 'initial').slice(-1)[0] || live[live.length - 1];
  const latest = live[0];
  const followUps = live.filter(e => e.clerking.kind === 'follow_up');
  const problems = state.problems;
  const plan = state.planItems;
  const count = (arr: Array<{ status: string }>, ...s: string[]) => arr.filter(x => s.includes(x.status)).length;
  const planDone = count(plan, 'done');
  const planPct = plan.length ? Math.round((planDone / plan.length) * 100) : 0;
  const latestFlags: string[] = latest.clerking.summary?.red_flags || [];
  const initialSummary = initial.clerking.summary || {};

  return (
    <div className="bg-white rounded-xl border-2 border-green-200 p-4 space-y-4 mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-gray-900">🩺 Clinical encounters — outcomes</h3>
        <span className="text-xs text-gray-500">{live.length} encounter(s) · first {fmt(initial.createdAt)} · last {fmt(latest.createdAt)}</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
        {[
          ['Active', count(problems, 'active'), 'text-blue-700'],
          ['Improving', count(problems, 'improving'), 'text-green-700'],
          ['Worsening', count(problems, 'worsening'), 'text-red-700'],
          ['Resolved', count(problems, 'resolved', 'ruled_out'), 'text-emerald-700'],
          ['Plan done', `${planDone}/${plan.length}`, 'text-gray-800'],
        ].map(([l, v, c]) => (
          <div key={String(l)} className="rounded-lg bg-gray-50 p-2">
            <div className={`text-xl font-bold ${c}`}>{v}</div>
            <div className="text-[11px] text-gray-500">{l}</div>
          </div>
        ))}
      </div>
      {plan.length > 0 && (
        <div className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-label={`Plan ${planPct}% complete`}>
          <div className="h-full bg-green-500" style={{ width: `${planPct}%` }} />
        </div>
      )}

      {initialSummary.complaints?.length > 0 && (
        <p className="text-sm"><strong>Presenting complaints:</strong> {initialSummary.complaints.map((c: { label: string; duration?: { value: number | null; unit: string } }) => `${c.label}${c.duration?.value ? ` (${c.duration.value} ${c.duration.unit})` : ''}`).join(' · ')}</p>
      )}
      {initialSummary.risk_factors?.length > 0 && (
        <p className="text-xs text-amber-900 bg-amber-50 rounded p-2"><strong>Risk factors:</strong> {initialSummary.risk_factors.join(' · ')}</p>
      )}
      {latestFlags.length > 0 && (
        <p className="text-xs text-red-800 bg-red-50 rounded p-2"><strong>⚠ Red flags at last encounter:</strong> {latestFlags.join(' · ')}</p>
      )}

      {problems.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-gray-700 mb-1">Problem outcomes</h4>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500"><th className="py-1">Problem</th><th>Since</th><th>Status</th><th className="hidden sm:table-cell">Latest review</th></tr></thead>
            <tbody>
              {problems.map(p => (
                <tr key={p.id} className="border-t">
                  <td className="py-1.5 pr-2">{p.dangerous && <span className="text-red-600">⚠ </span>}{p.label}</td>
                  <td className="pr-2 whitespace-nowrap">{new Date(p.createdAt).toLocaleDateString()}</td>
                  <td className="pr-2"><Badge s={p.status} /></td>
                  <td className="hidden sm:table-cell text-gray-600">{p.lastReview?.note || (p.lastReview?.status ? label(p.lastReview.status) : '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {plan.filter(p => !['done', 'stopped'].includes(p.status)).length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-gray-700 mb-1">Outstanding plan items</h4>
          <ul className="text-xs space-y-0.5">
            {plan.filter(p => !['done', 'stopped'].includes(p.status)).map(p => (
              <li key={p.id} className="flex items-center gap-2"><Badge s={p.status} /> {p.kind === 'investigation' ? '🔬' : '💊'} {p.text}{p.priority === 'urgent' && <span className="text-orange-600">(urgent)</span>}</li>
            ))}
          </ul>
        </div>
      )}

      {followUps.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-gray-700 mb-1">Follow-up trajectory</h4>
          <ol className="text-xs space-y-1">
            {[...followUps].reverse().map(f => (
              <li key={f.id} className="border-l-2 border-green-300 pl-2">
                <span className="text-gray-500">{fmt(f.createdAt)} · {f.clerking.createdByName}</span>
                <span className="block">{(f.clerking.summary?.problems || []).filter((p: { status: string }) => p.status !== 'not_reviewed').map((p: { label: string; status: string }) => `${p.label}: ${label(p.status)}`).join(' · ') || 'No problem updates'}</span>
                {f.clerking.summary?.new_complaints?.length > 0 && <span className="block text-amber-700">New: {f.clerking.summary.new_complaints.join(', ')}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
};

export default StructuredEncountersPanel;
