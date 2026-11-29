/**
 * Nurse's clerking in the clerking forms (clerking/nurseClerking.ts):
 *
 *   ReturnedNotice   the doctor's comments, shown to the author of a
 *                    clerking returned for changes.
 *   ReviewBanner     shown to a doctor opening a clerking sent for approval:
 *                    who wrote it, what they changed so far, and an accept /
 *                    reject for each step of the form.
 *   useClerkingReview  the doctor's two actions — "Approve clerking and plan"
 *                    and "Return with comments" — and the author's "Send for
 *                    approval", so both forms behave the same.
 */
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../../../contexts/AuthContext';
import { useActionStatus } from '../../../../components/motion';
import { canSign, messageOf } from '../../clerking/lifecycle';
import type { StructuredClerking } from '../../clerking/records';
import {
  editedParts, isNurseClerking, isNurseRole, NURSE_LABEL, openReturn, partFingerprints, type SectionDecision,
} from '../../clerking/nurseClerking';
import { actorOf, returnClerking, type ClerkedEncounter } from '../../services/clerkingService';
import { approveClerkingAndPlan, submitForApproval } from '../../services/nurseClerkingService';

const fmt = (d?: string) => (d ? new Date(d).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

/** The heading for the form: "Nurse's clerking" when a nurse wrote it (or is writing it). */
export function formTitle(base: string, clerking: Pick<StructuredClerking, 'createdByRole'> | null | undefined, userRole?: string | null): string {
  const nurse = clerking ? isNurseClerking(clerking) : isNurseRole(userRole);
  return nurse ? `${NURSE_LABEL} — ${base}` : base;
}

export const ReturnedNotice: React.FC<{ clerking?: StructuredClerking | null }> = ({ clerking }) => {
  const r = openReturn(clerking);
  if (!r) return null;
  return (
    <div className="rounded-xl border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900" data-testid="returned-notice">
      <p className="font-semibold">Returned to you by {r.byName || 'the doctor'} · {fmt(r.at)}</p>
      <p className="whitespace-pre-wrap mt-1">{r.comment}</p>
      <p className="text-xs mt-1">Make the changes, then send it for approval again. Nothing in it is actioned until a doctor approves it.</p>
    </div>
  );
};

interface BannerProps {
  clerking: StructuredClerking;
  steps: string[];
  sections: Record<string, SectionDecision>;
  onSection: (step: string, d: SectionDecision | null) => void;
  /** Open a step of the form. */
  onOpen?: (index: number) => void;
  /** The form as it stands now, to tell what the doctor has changed. */
  current: Pick<StructuredClerking, 'data' | 'suggestions' | 'proseSummary'>;
}

export const ReviewBanner: React.FC<BannerProps> = ({ clerking: c, steps, sections, onSection, onOpen, current }) => {
  const sent = c.review?.submitted;
  const changed = editedParts(sent?.parts, partFingerprints(current));
  const nurse = isNurseClerking(c);
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 space-y-2" data-testid="review-banner">
      <p className="font-semibold">
        {nurse ? NURSE_LABEL : 'Clerking'} by {c.createdByName || 'unknown'} · sent for your approval {fmt(sent?.at || c.submittedAt)}
      </p>
      <p className="text-xs">
        Nothing in it is active yet: no problem, plan item, booking, request or patient copy exists until you approve.
        Accept, edit or reject each section, suggestion and plan line; add your own; then approve, or return it with comments.
        {sent?.planLines ? ` The plan was sent with ${sent.planLines.length} line(s).` : ''}
      </p>
      <ul className="flex flex-wrap gap-2" aria-label="Sections">
        {steps.map((s, i) => {
          const d = sections[s];
          return (
            <li key={s} className={`flex items-center gap-1 rounded-lg border px-2 py-1 bg-white ${d === 'rejected' ? 'border-red-400' : d === 'accepted' ? 'border-green-500' : 'border-gray-300'}`}>
              {onOpen ? <button type="button" className="underline text-xs" onClick={() => onOpen(i)}>{s}</button> : <span className="text-xs">{s}</span>}
              <button type="button" aria-label={`Accept ${s}`} onClick={() => onSection(s, d === 'accepted' ? null : 'accepted')}
                className={`px-1.5 rounded border text-xs ${d === 'accepted' ? 'bg-green-600 text-white border-green-600' : 'border-green-600 text-green-700'}`}>✓</button>
              <button type="button" aria-label={`Reject ${s}`} onClick={() => onSection(s, d === 'rejected' ? null : 'rejected')}
                className={`px-1.5 rounded border text-xs ${d === 'rejected' ? 'bg-red-600 text-white border-red-600' : 'border-red-300 text-red-600'}`}>✕</button>
            </li>
          );
        })}
      </ul>
      {changed.length > 0 && <p className="text-xs" data-testid="review-changed">You changed: {changed.join('; ')}. The record will say “edited by the doctor”.</p>}
      {Object.values(sections).includes('rejected') && <p className="text-xs text-red-700">A rejected section cannot be approved: return the clerking with your comments.</p>}
    </div>
  );
};

interface ReviewOptions {
  encounter: ClerkedEncounter | null;
  /** Save the form as it stands (returns the saved encounter). */
  save: () => Promise<ClerkedEncounter | null>;
  /** Save the plan from the form as it stands; returns its id when there is one. */
  savePlan: (saved: ClerkedEncounter) => Promise<string | null | undefined>;
  clearLocal: (saved: ClerkedEncounter) => void;
  onDone: () => void;
}

export function useClerkingReview({ encounter, save, savePlan, clearLocal, onDone }: ReviewOptions) {
  const { user } = useAuth();
  const [sections, setSections] = useState<Record<string, SectionDecision>>(() => encounter?.clerking.review?.sections ?? {});
  const approveFx = useActionStatus();
  const returnFx = useActionStatus();
  const c = encounter?.clerking;
  const mine = !!c && String(c.createdBy) === String(user?.id);
  /** A doctor opening someone else's clerking sent for approval. */
  const reviewing = !!c && c.status === 'pending_review' && !mine && canSign(user ? actorOf(user) : null);

  const onSection = (step: string, d: SectionDecision | null) => setSections(s => {
    const next = { ...s };
    if (d) next[step] = d; else delete next[step];
    return next;
  });

  const approve = async () => {
    if (!user) return;
    if (Object.values(sections).includes('rejected')) { toast.error('A section is rejected: return the clerking with your comments instead'); return; }
    approveFx.start();
    try {
      const saved = await save();
      if (!saved) { approveFx.error(); return; }
      const planId = await savePlan(saved);
      await approveClerkingAndPlan(saved.id, saved.clerking.version, user, { planId, sections });
      clearLocal(saved);
      approveFx.done();
      toast.success('Approved: the problems, plan and follow-up are now active');
      onDone();
    } catch (e) {
      approveFx.error();
      toast.error(messageOf(e, 'Could not approve'));
    }
  };

  const giveBack = async () => {
    if (!user) return;
    const comment = window.prompt(`What should ${c?.createdByName || 'the author'} change? (required — shown to them)`);
    if (!comment || !comment.trim()) return;
    returnFx.start();
    try {
      const saved = await save();
      if (!saved) { returnFx.error(); return; }
      await returnClerking(saved.id, saved.clerking.version, user, comment);
      clearLocal(saved);
      returnFx.done();
      toast.success('Returned with your comments');
      onDone();
    } catch (e) {
      returnFx.error();
      toast.error(messageOf(e, 'Could not return it'));
    }
  };

  /** The author who cannot sign: send it (and the plan as it stands) for approval. */
  const sendForApproval = async (saved: ClerkedEncounter) => {
    if (!user) throw new Error('Sign in first');
    const planId = await savePlan(saved);
    return submitForApproval(saved.id, saved.clerking.version, user, planId);
  };

  return { reviewing, sections, onSection, approve, giveBack, sendForApproval, approveFx, returnFx };
}
