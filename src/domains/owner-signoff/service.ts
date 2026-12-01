/**
 * Persistence for the owner's sign-off answers (Dexie ownerSignoffAnswers,
 * mirrored on the existing sync path to owner_signoff_answers). Nothing is
 * deleted. Only the super administrator answers (the page is guarded, and
 * the cloud refuses anyone else).
 */
import { db } from '../../database/db';
import { syncRecord } from '../../services/cloudSyncService';
import type { User } from '../../types';
import { discardDraft, saveDraft, SignoffAnswerError, submitAnswer } from './answers';
import type { OwnerSignoffAnswer, SignoffActor, SignoffAnswerInput, SignoffItem } from './types';

const nowIso = () => new Date().toISOString();

export const mayAnswerSignoff = (u?: Pick<User, 'role'> | null) => u?.role === 'super_admin';

export const signoffActor = (u: Pick<User, 'id' | 'firstName' | 'lastName'>): SignoffActor => ({
  id: u.id, name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined,
});

function guard(u: Pick<User, 'role'> | null | undefined) {
  if (!mayAnswerSignoff(u)) throw new SignoffAnswerError('Only the owner (super administrator) answers the sign-off items.');
}

async function putAll(rows: OwnerSignoffAnswer[]) {
  if (!rows.length) return;
  await db.ownerSignoffAnswers.bulkPut(rows);
  for (const r of rows) await syncRecord('ownerSignoffAnswers', r as unknown as Record<string, unknown>);
}

/** Save (autosave) an answer as a draft. */
export async function saveSignoffDraft(item: SignoffItem, input: SignoffAnswerInput, user: User): Promise<OwnerSignoffAnswer> {
  guard(user);
  const existing = await db.ownerSignoffAnswers.get(item.id);
  const next = saveDraft(existing, item, input, signoffActor(user), nowIso());
  if (next !== existing) await putAll([next]);
  return next;
}

/** Submit the drafts among these item ids (a section, or everything). Returns how many were submitted. */
export async function submitSignoff(itemIds: string[], user: User): Promise<number> {
  guard(user);
  const ids = new Set(itemIds);
  const drafts = (await db.ownerSignoffAnswers.where('status').equals('draft').toArray()).filter(a => ids.has(a.itemId));
  const now = nowIso();
  const actor = signoffActor(user);
  const done = drafts.map(a => submitAnswer(a, actor, now));
  await putAll(done);
  return done.length;
}

/** Undo a change to a submitted answer. */
export async function discardSignoffDraft(itemId: string, user: User): Promise<void> {
  guard(user);
  const a = await db.ownerSignoffAnswers.get(itemId);
  if (!a) return;
  await putAll([discardDraft(a, nowIso())]);
}
