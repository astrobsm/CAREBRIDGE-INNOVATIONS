/**
 * Feedback after the call, on the patient's private page (20270122100000).
 * Shown only when the server says it is due (the note is signed, not a
 * practice booking, within 30 days, not answered or skipped yet). If the
 * server has not got the feedback file yet, or anything fails while asking,
 * nothing is shown: feedback must never get in the way of the page.
 * Wording: content/feedback.ts (DRAFT).
 */

import { useEffect, useId, useState } from 'react';
import { CheckCircle2, MessageSquare } from 'lucide-react';
import {
  AGAIN_OPTIONS, AGAIN_QUESTION, COMMENT_HINT, COMMENT_LABEL, DEALT_OPTIONS, DEALT_QUESTION,
  FEEDBACK_COMMENT_MAX, FEEDBACK_INTRO, FEEDBACK_PRIVACY, FEEDBACK_SEND, FEEDBACK_SKIP, FEEDBACK_SKIPPED,
  FEEDBACK_THANKS, FEEDBACK_TITLE, QUALITY_LABELS, QUALITY_QUESTION, feedbackErrorText, feedbackProblem,
  type DealtWith, type FeedbackAnswers, type UseAgain,
} from '../content/feedback';
import { TeleconsultApiError, type TeleconsultApi } from './api';
import { btnPlain, btnPrimary } from './ui';

export type FeedbackPhase = 'checking' | 'hidden' | 'asking' | 'thanks' | 'skipped';

/** Ask the server whether to show the questions. Any failure: hidden. */
export async function feedbackStartPhase(api: Pick<TeleconsultApi, 'feedbackStatus'>, token: string, pin: string): Promise<FeedbackPhase> {
  try {
    const r = await api.feedbackStatus(token, pin);
    return r.ok && r.state === 'due' ? 'asking' : 'hidden';
  } catch {
    return 'hidden';
  }
}

/** Send the answers (or the skip): the next phase, or a problem to show. */
export async function submitFeedback(
  api: Pick<TeleconsultApi, 'sendFeedback'>, token: string, pin: string, a: FeedbackAnswers, skip: boolean,
): Promise<{ phase: FeedbackPhase } | { problem: string }> {
  if (!skip) {
    const p = feedbackProblem(a);
    if (p) return { problem: p };
  }
  try {
    const r = await api.sendFeedback(token, pin, skip ? { skip: true } : {
      quality: a.quality!, dealtWith: a.dealtWith!, useAgain: a.useAgain!, ...(a.comment.trim() ? { comment: a.comment.trim() } : {}),
    });
    if (r.ok) return { phase: r.state === 'skipped' ? 'skipped' : 'thanks' };
    if (r.error === 'already') return { phase: 'thanks' };
    if (r.error === 'not_offered') return { phase: 'hidden' };
    return { problem: feedbackErrorText(r.error, r.detail) };
  } catch (err) {
    return { problem: err instanceof TeleconsultApiError ? err.message : feedbackErrorText('x') };
  }
}

const optionClass = 'flex min-h-[48px] cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-teal-700';

function Choice<T extends string | number>({ legend, name, options, value, onChange }: {
  legend: string; name: string; options: readonly { value: T; label: string }[]; value: T | null; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-semibold text-gray-900">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(o => (
          <label key={String(o.value)} className={optionClass}>
            <input type="radio" name={name} value={String(o.value)} checked={value === o.value} onChange={() => onChange(o.value)} className="h-4 w-4 accent-teal-700" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function FeedbackDone({ phase }: { phase: 'thanks' | 'skipped' }) {
  return (
    <p className="flex items-center gap-2 rounded-xl border border-teal-300 bg-teal-50 p-3 text-sm" role="status" data-testid="tc-feedback-done">
      <CheckCircle2 size={18} aria-hidden="true" className="shrink-0 text-teal-700" />
      {phase === 'thanks' ? FEEDBACK_THANKS : FEEDBACK_SKIPPED}
    </p>
  );
}

export function FeedbackQuestions({ answers: a, onChange, problem, busy, onSend, onSkip }: {
  answers: FeedbackAnswers;
  onChange: (next: FeedbackAnswers) => void;
  problem: string;
  busy: boolean;
  onSend: () => void;
  onSkip: () => void;
}) {
  const id = useId();
  const left = FEEDBACK_COMMENT_MAX - a.comment.trim().length;
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-3" aria-labelledby={`${id}-t`} data-testid="tc-feedback">
      <h2 id={`${id}-t`} className="flex items-center gap-2 text-base font-semibold"><MessageSquare size={18} aria-hidden="true" /> {FEEDBACK_TITLE}</h2>
      <p className="text-sm text-gray-700">{FEEDBACK_INTRO}</p>
      <Choice legend={QUALITY_QUESTION} name={`${id}-q`} value={a.quality}
        options={QUALITY_LABELS.map((label, i) => ({ value: i + 1, label: `${i + 1} ${label}` }))}
        onChange={v => onChange({ ...a, quality: v })} />
      <Choice<DealtWith> legend={DEALT_QUESTION} name={`${id}-d`} value={a.dealtWith} options={DEALT_OPTIONS} onChange={v => onChange({ ...a, dealtWith: v })} />
      <Choice<UseAgain> legend={AGAIN_QUESTION} name={`${id}-a`} value={a.useAgain} options={AGAIN_OPTIONS} onChange={v => onChange({ ...a, useAgain: v })} />
      <div className="space-y-1">
        <label htmlFor={`${id}-c`} className="block text-sm font-semibold text-gray-900">{COMMENT_LABEL}</label>
        <p id={`${id}-h`} className="text-xs text-gray-700">{COMMENT_HINT}</p>
        <textarea id={`${id}-c`} aria-describedby={`${id}-h ${id}-n`} rows={3} maxLength={FEEDBACK_COMMENT_MAX + 50}
          className="w-full rounded-lg border border-gray-300 p-2 text-base" value={a.comment}
          onChange={e => onChange({ ...a, comment: e.target.value })} data-testid="tc-feedback-comment" />
        <p id={`${id}-n`} className={`text-xs ${left < 0 ? 'text-red-700 font-semibold' : 'text-gray-600'}`}>{left >= 0 ? `${left} characters left` : `${-left} characters too many`}</p>
      </div>
      <p className="text-xs text-gray-600">{FEEDBACK_PRIVACY}</p>
      {problem && <p className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-800" role="alert" data-testid="tc-feedback-problem">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy} onClick={onSend} data-testid="tc-feedback-send">{FEEDBACK_SEND}</button>
        <button type="button" className={btnPlain} disabled={busy} onClick={onSkip} data-testid="tc-feedback-skip">{FEEDBACK_SKIP}</button>
      </div>
    </section>
  );
}

export default function FeedbackCard({ api, token, pin }: { api: TeleconsultApi; token: string; pin: string }) {
  const [phase, setPhase] = useState<FeedbackPhase>('checking');
  const [answers, setAnswers] = useState<FeedbackAnswers>({ quality: null, dealtWith: null, useAgain: null, comment: '' });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void feedbackStartPhase(api, token, pin).then(p => { if (live) setPhase(p); });
    return () => { live = false; };
  }, [api, token, pin]);

  async function send(skip: boolean) {
    setBusy(true); setProblem('');
    const r = await submitFeedback(api, token, pin, answers, skip);
    setBusy(false);
    if ('problem' in r) setProblem(r.problem); else setPhase(r.phase);
  }

  if (phase === 'checking' || phase === 'hidden') return null;
  if (phase === 'thanks' || phase === 'skipped') return <FeedbackDone phase={phase} />;
  return <FeedbackQuestions answers={answers} onChange={setAnswers} problem={problem} busy={busy}
    onSend={() => void send(false)} onSkip={() => void send(true)} />;
}
