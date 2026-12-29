/**
 * Putting Claude's draft into a form the surgeon may already have filled.
 *
 *   - Claude left a field blank → the form keeps what it had (blood loss from
 *     the monitoring tab, a findings paragraph typed earlier...).
 *   - Claude gave a value and the form had a different one → Claude's value is
 *     shown AND the disagreement is listed in `unresolved`, with the old value,
 *     so the surgeon decides. Nothing is silently overwritten.
 *   - Lists (prep steps, drains, specimens, held medicines) are replaced only
 *     when Claude returned some.
 */
import { FIELDS, type NoteValue, type StructuredPostOpNote } from './types';
import { showValue } from './format';

const empty = (v: NoteValue | undefined) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
const same = (a: NoteValue | undefined, b: NoteValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

export function mergeAiDraft(current: StructuredPostOpNote, ai: StructuredPostOpNote): StructuredPostOpNote {
  const note = { ...current.note };
  const conflicts: string[] = [];
  for (const f of FIELDS) {
    const was = current.note[f.key];
    const now = ai.note[f.key];
    if (empty(now)) continue;
    // hairRemoval defaults to NOT_RECORDED: never let the default override a recorded answer.
    if (f.key === 'hairRemoval' && now === 'NOT_RECORDED' && !empty(was)) continue;
    if (!empty(was) && !same(was, now) && !(f.key === 'hairRemoval' && was === 'NOT_RECORDED')) {
      conflicts.push(`${f.label}: the form had "${showValue(f.kind, was ?? null)}", the dictation gives "${showValue(f.kind, now ?? null)}". The assisted value is shown; check it.`);
    }
    note[f.key] = now;
  }
  const pick = <T,>(a: T[], b: T[]) => (b.length ? b : a);
  return {
    version: 1,
    note,
    prepSteps: pick(current.prepSteps, ai.prepSteps),
    drains: pick(current.drains, ai.drains),
    specimens: pick(current.specimens, ai.specimens),
    heldMedications: pick(current.heldMedications, ai.heldMedications),
    unresolved: [...conflicts, ...ai.unresolved],
    dictation: ai.dictation ?? current.dictation,
    ai: ai.ai ?? current.ai ?? null,
  };
}
