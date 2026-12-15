/**
 * "Assisted review" of a wound photograph: request a draft, edit it, approve it.
 *
 * Opened from the Wound Progress Monitor (an assessment's photo) and from the
 * patient's photo gallery. The draft is private to this screen until a doctor
 * approves it (see ./core.ts). The provider is never named on screen.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, FileEdit, Sparkles, Trash2, X } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { Sheet, LongTaskProgress } from '../../../components/motion';
import {
  REVIEW_FOCUS_LABEL, canApproveWoundReview, canRequestWoundReview, currentReviewOf, focusOf, reviewSections,
  type ReviewFocus, type WoundReview, type WoundReviewSource, type WoundReviewText, type WoundReviewPhotoRef,
} from './core';
import { approveWoundReview, discardWoundReview, requestWoundReview, saveReviewEdits } from './service';

export interface AssistedReviewTarget {
  patientId: string;
  hospitalId?: string;
  source: WoundReviewSource;
  sourceId: string;
  woundId?: string;
  bodySite?: string;
  /** Newest first; the first is the photo reviewed. */
  photos: Array<WoundReviewPhotoRef & { src: string }>;
  context: Record<string, unknown>;
  /** e.g. "Sacral pressure injury, 14 Dec 2026". */
  title: string;
  /** When the photo could show several things (a gallery photo): the clinician picks before asking. */
  focusChoices?: readonly ReviewFocus[];
}

const SUBJECT: Record<ReviewFocus, string> = {
  wound: 'wound', scar: 'scar', burn: 'burn', npwt: 'wound and its response to NPWT', graft: 'skin graft', donor: 'donor site',
};

const ROLE_LABEL = (r?: string) => (r ? r.replace(/_/g, ' ') : '');
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

/** A small status chip for lists (wound timeline, gallery). */
export function AssistedReviewBadge({ review }: { review: WoundReview | null | undefined }) {
  if (!review || review.status === 'discarded') return null;
  return review.status === 'approved' ? (
    <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800" data-testid="assisted-review-badge-approved">
      Reviewed ✓ {review.approvedByName ?? ''}
    </span>
  ) : (
    <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800" data-testid="assisted-review-badge-draft">
      Review draft
    </span>
  );
}

/** The current (approved, else newest draft) review of each record, for lists. */
export function useCurrentReviews(patientId: string): Map<string, WoundReview> {
  const rows = useLiveQuery(() => db.woundReviews.where('patientId').equals(patientId).toArray(), [patientId]);
  return useMemo(() => {
    const m = new Map<string, WoundReview>();
    const all = rows ?? [];
    for (const id of new Set(all.map(r => r.sourceId))) {
      const c = currentReviewOf(all, id);
      if (c) m.set(id, c);
    }
    return m;
  }, [rows]);
}

/** The same, for a list that spans patients (the NPWT sessions list): every review of one source. */
export function useCurrentReviewsOfSource(source: WoundReviewSource): Map<string, WoundReview> {
  const rows = useLiveQuery(() => db.woundReviews.filter(r => r.source === source).toArray(), [source]);
  return useMemo(() => {
    const m = new Map<string, WoundReview>();
    const all = rows ?? [];
    for (const id of new Set(all.map(r => r.sourceId))) {
      const c = currentReviewOf(all, id);
      if (c) m.set(id, c);
    }
    return m;
  }, [rows]);
}

export function AssistedReviewSheet({ target, onClose, zClassName }: { target: AssistedReviewTarget; onClose: () => void; zClassName?: string }) {
  const { user } = useAuth();
  const role = user?.role as string | undefined;
  const actor = user ? { id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email, role } : null;
  const mayRequest = canRequestWoundReview(role);
  const mayApprove = canApproveWoundReview(role);

  const reviews = useLiveQuery(() => db.woundReviews.where('sourceId').equals(target.sourceId).toArray(), [target.sourceId]);
  const current = useMemo(() => currentReviewOf(reviews ?? [], target.sourceId), [reviews, target.sourceId]);

  const [text, setText] = useState<WoundReviewText | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<null | 'request' | 'save' | 'approve' | 'discard'>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<ReviewFocus>(() => focusOf(target.context));
  const shownFocus = current ? focusOf(current) : focus;
  const sections = reviewSections(shownFocus);

  // Load the current text when the review changes (not while typing).
  useEffect(() => {
    if (!current) { setText(null); return; }
    setText(current.review);
    setEditing(current.status === 'draft');
  }, [current?.id, current?.status, current?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!(current && text && sections.some(s => (text[s.key] ?? '') !== (current.review[s.key] ?? '')));

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>) => {
    setBusy(kind); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  };

  const request = () => run('request', async () => {
    if (!actor) throw new Error('Sign in again to request a review.');
    if (current?.status === 'draft') await discardWoundReview(current, actor);
    // A gallery photo is asked about as the kind the clinician picked (a wound adds no key).
    const context = { ...target.context };
    if (focus === 'wound') delete context.focus; else context.focus = focus;
    await requestWoundReview({ ...target, context, by: actor });
  });
  const save = () => run('save', async () => {
    if (!actor || !current || !text) return;
    await saveReviewEdits(current, text, actor);
  });
  const approve = () => run('approve', async () => {
    if (!actor || !current || !text) return;
    const saved = dirty ? await saveReviewEdits(current, text, actor) : current;
    await approveWoundReview(saved, actor);
  });
  const discard = () => run('discard', async () => {
    if (!actor || !current) return;
    if (!window.confirm('Discard this draft? It stays in the record as discarded and is never shown as advice.')) return;
    await discardWoundReview(current, actor);
  });

  const approved = current?.status === 'approved';

  return (
    <Sheet onClose={onClose} label="Assisted review" size="2xl" scroll="content" hasUnsavedInput={dirty} zClassName={zClassName}
      discardMessage="Your edits to the review are not saved. Close anyway?">
      {(close) => (
        <div className="flex flex-col min-h-0 max-h-[90vh]" data-testid="assisted-review-sheet">
          <div className="flex items-start justify-between gap-3 p-4 border-b">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2"><Sparkles className="w-4 h-4 text-indigo-600" /> Assisted review</h2>
              <p className="text-xs text-gray-500 truncate">{target.title}</p>
            </div>
            <button type="button" onClick={close} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close"><X className="w-4 h-4" /></button>
          </div>

          <div className="overflow-y-auto p-4 space-y-4">
            <div className="flex gap-2 overflow-x-auto">
              {target.photos.slice(0, 3).map((p, i) => (
                <figure key={p.id} className="shrink-0">
                  <img src={p.src} alt={i === 0 ? 'The photo being reviewed' : 'An earlier photo of the same site'}
                    className={`rounded-lg object-cover bg-gray-100 ${i === 0 ? 'h-32 w-32 ring-2 ring-indigo-500' : 'h-20 w-20 opacity-80'}`} />
                  <figcaption className="text-[10px] text-gray-500 mt-0.5">{i === 0 ? 'Reviewed' : 'Earlier'}{p.takenAt ? ` · ${new Date(p.takenAt).toLocaleDateString('en-GB')}` : ''}</figcaption>
                </figure>
              ))}
            </div>

            {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3" role="alert" data-testid="assisted-review-error">{error}</p>}

            {busy === 'request' && (
              <LongTaskProgress label="Reviewing the photo…" hint="This usually takes 20–60 seconds." />
            )}

            {!current && busy !== 'request' && (
              <div className="rounded-lg border border-indigo-100 bg-indigo-50 p-4 text-sm text-indigo-900 space-y-2">
                {target.focusChoices && target.focusChoices.length > 1 && (
                  <fieldset className="space-y-1" data-testid="assisted-review-focus">
                    <legend className="text-xs font-semibold uppercase tracking-wide">What does the photo show?</legend>
                    <div className="flex flex-wrap gap-2">
                      {target.focusChoices.map(f => (
                        <label key={f} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 cursor-pointer ${focus === f ? 'border-indigo-600 bg-white font-medium' : 'border-indigo-200'}`}>
                          <input type="radio" name="assisted-review-focus" value={f} checked={focus === f} onChange={() => setFocus(f)}
                            data-testid={`assisted-review-focus-${f}`} className="text-indigo-600" />
                          {REVIEW_FOCUS_LABEL[f]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                <p>An assisted review drafts the {SUBJECT[focus]}&apos;s characteristics, a differential diagnosis and a holistic treatment plan from this photo{target.photos.length > 1 ? ' and the earlier ones' : ''} and the recorded details.</p>
                <p>The draft is not part of the record. A doctor edits it and approves it first.</p>
                {mayRequest ? (
                  <button type="button" onClick={request} disabled={!!busy} data-testid="assisted-review-request"
                    className="mt-1 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
                    <Sparkles className="w-4 h-4" /> Request assisted review
                  </button>
                ) : <p className="text-xs">Your role cannot request a review.</p>}
              </div>
            )}

            {current && text && (
              <>
                {approved ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 flex items-start gap-2" data-testid="assisted-review-approved">
                    <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                    <div>Approved by <strong>{current.approvedByName}</strong> ({ROLE_LABEL(current.approvedRole)}), {when(current.approvedAt)}. Part of the record.</div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="assisted-review-draft">
                    <strong>Draft, not approved.</strong> Not part of the record until a doctor approves it. Check every line against the patient before approving.
                    <div className="text-xs mt-1 text-amber-800">Requested by {current.requestedByName} {when(current.requestedAt)}{current.editedAt ? ` · edited by ${current.editedByName} ${when(current.editedAt)}` : ''}</div>
                  </div>
                )}

                {sections.map(s => (
                  <label key={s.key} className="block">
                    <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">{s.label}</span>
                    {editing && mayRequest ? (
                      <textarea value={text[s.key] ?? ''} rows={s.rows} data-testid={`assisted-review-${s.key}`}
                        onChange={e => setText({ ...text, [s.key]: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-sm leading-relaxed focus:border-indigo-500 focus:ring-indigo-500" />
                    ) : (
                      <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800" data-testid={`assisted-review-${s.key}`}>{text[s.key]?.trim() || <span className="text-gray-400">—</span>}</p>
                    )}
                  </label>
                ))}
                {current.draft.confidence != null && (
                  <p className="text-xs text-gray-500">Draft confidence: {Math.round(current.draft.confidence * 100)}%</p>
                )}
              </>
            )}
          </div>

          {current && mayRequest && (
            <div className="border-t p-3 flex flex-wrap items-center justify-end gap-2">
              {approved && !editing && (
                <button type="button" onClick={() => setEditing(true)} data-testid="assisted-review-edit"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm hover:bg-gray-50">
                  <FileEdit className="w-4 h-4" /> Edit (needs approving again)
                </button>
              )}
              {!approved && (
                <>
                  <button type="button" onClick={discard} disabled={!!busy} data-testid="assisted-review-discard"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-50">
                    <Trash2 className="w-4 h-4" /> Discard
                  </button>
                  <button type="button" onClick={request} disabled={!!busy} data-testid="assisted-review-again"
                    className="px-3 py-2 rounded-lg text-sm text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
                    Ask again
                  </button>
                </>
              )}
              {editing && (
                <button type="button" onClick={save} disabled={!!busy || !dirty} data-testid="assisted-review-save"
                  className="px-3 py-2 rounded-lg border text-sm hover:bg-gray-50 disabled:opacity-50">
                  {busy === 'save' ? 'Saving…' : approved ? 'Save (back to draft)' : 'Save draft'}
                </button>
              )}
              {!approved && mayApprove && (
                <button type="button" onClick={approve} disabled={!!busy} data-testid="assisted-review-approve"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50">
                  <CheckCircle2 className="w-4 h-4" /> {busy === 'approve' ? 'Approving…' : 'Approve'}
                </button>
              )}
              {!approved && !mayApprove && <span className="text-xs text-gray-500">A doctor approves this review.</span>}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
