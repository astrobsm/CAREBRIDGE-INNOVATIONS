/**
 * What the consent link shows about the signed consent (owner, 7 Dec 2026:
 * "Show reason, sign again").
 *
 *   open      never signed: the form
 *   pending   signed; the surgeon will countersign (as before)
 *   accepted  countersigned: the date and the surgeon's name
 *   rejected  not accepted: the surgeon's reason, and the form again while the
 *             link takes another signature (canSignAgain)
 *
 * A server without 20261214100000_consent_link_reject_resign.sql sends no
 * `decision`: the page then behaves as before (signed -> pending, else open).
 */
import type { ConsentShareMeta } from './api';

export type LinkSigningState =
  | { kind: 'open' }
  | { kind: 'pending'; submittedAt: string | null }
  | { kind: 'accepted'; decidedAt: string | null; decidedBy: string | null }
  | { kind: 'rejected'; submittedAt: string | null; decidedAt: string | null; reason: string; canSignAgain: boolean };

export function linkSigningState(share: ConsentShareMeta): LinkSigningState {
  const d = share.decision;
  if (d === undefined) return share.submitted ? { kind: 'pending', submittedAt: share.submitted_at } : { kind: 'open' };
  if (d === null) return share.can_sign === false ? { kind: 'pending', submittedAt: share.submitted_at } : { kind: 'open' };
  if (d.status === 'accepted') return { kind: 'accepted', decidedAt: d.decided_at ?? null, decidedBy: d.decided_by_name?.trim() || null };
  if (d.status === 'rejected') {
    return { kind: 'rejected', submittedAt: d.submitted_at ?? null, decidedAt: d.decided_at ?? null, reason: d.decision_note?.trim() ?? '', canSignAgain: share.can_sign === true };
  }
  return { kind: 'pending', submittedAt: d.submitted_at ?? share.submitted_at };
}

/** The page may show the signing form. */
export const mayShowForm = (s: LinkSigningState) => s.kind === 'open' || (s.kind === 'rejected' && s.canSignAgain);
