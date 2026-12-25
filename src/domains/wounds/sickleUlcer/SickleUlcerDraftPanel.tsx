/**
 * The sickle cell ulcer review's "Draft plan" (stage 2), on the plan step
 * under the rules' protocol report.
 *
 * Draft → the rules check every figure → the clinician edits (or removes the
 * flagged lines) → a doctor approves. Only an approved draft goes into the
 * PDF. The draft is kept on the review, so it syncs with it.
 */
import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, FileText, Loader2, Scissors, Sparkles } from 'lucide-react';
import type { Patient, User } from '../../../types';
import type { ProtocolDraft, ProtocolDraftSection } from '../../clinical/procedureReview/types';
import { actorOf } from '../../clinical/services/clerkingService';
import type { ScuInput, ScuResult } from './engine';
import {
  HANDOUT_LANGUAGES, SCU_TASKS, approveScuDraft, canApproveScuDraft, checkScuDraft, editScuDraft, figuresChanged, stripFlagged,
  type HandoutLanguage, type ScuTask,
} from './draft';

export interface SickleUlcerDraftPanelProps {
  patient: Patient;
  user: User | null;
  input: ScuInput;
  result: ScuResult;
  draft?: ProtocolDraft;
  /** The review can still be changed (not signed). */
  editable: boolean;
  /** Save the review first (a draft is kept on it); null when the save failed. */
  ensureSaved: () => Promise<{ id: string } | null>;
  /** Keep the draft on the saved review; returns the updated draft. */
  store: (encounterId: string, d: ProtocolDraft, mode: 'edit' | 'approve') => Promise<void>;
  encounterId?: string;
}

const actorFrom = (u: User | null) => (u ? { ...actorOf(u), role: u.role as string | undefined } : { id: '', name: undefined, role: undefined });

export const SickleUlcerDraftPanel: React.FC<SickleUlcerDraftPanelProps> = ({ patient, user, input, result, draft, editable, ensureSaved, store, encounterId }) => {
  const [task, setTask] = useState<ScuTask>((draft?.task as ScuTask) ?? 'PLAN');
  const [language, setLanguage] = useState<HandoutLanguage>((draft?.language as HandoutLanguage) ?? 'en');
  const [busy, setBusy] = useState<null | 'draft' | 'save' | 'approve'>(null);
  const [sections, setSections] = useState<ProtocolDraftSection[]>(draft?.sections ?? []);
  useEffect(() => { setSections(draft?.sections ?? []); }, [draft]);

  const check = useMemo(() => (sections.length ? checkScuDraft(sections, input, result) : null), [sections, input, result]);
  const changed = useMemo(() => (draft ? figuresChanged(draft, result) : []), [draft, result]);
  const dirty = !!draft && JSON.stringify(sections) !== JSON.stringify(draft.sections);
  const actor = actorFrom(user);

  const makeDraft = async () => {
    setBusy('draft');
    try {
      const saved = await ensureSaved();
      if (!saved) return;
      const { requestScuDraft } = await import('./draftService');
      const d = await requestScuDraft({ patient, task, language: task === 'HANDOUT' ? language : undefined, input, result, by: actor });
      await store(saved.id, d, 'edit');
      toast.success('Draft ready: check the flagged lines, edit, then approve');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The draft could not be made'); }
    finally { setBusy(null); }
  };

  const saveEdits = async (next: ProtocolDraftSection[] = sections) => {
    if (!draft || !encounterId) return;
    setBusy('save');
    try { await store(encounterId, editScuDraft(draft, next, actor, new Date().toISOString()), 'edit'); toast.success('Draft saved'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save the draft'); }
    finally { setBusy(null); }
  };

  const strip = () => {
    if (!check) return;
    const next = stripFlagged(sections, check);
    setSections(next);
    void saveEdits(next);
  };

  const approve = async () => {
    if (!draft || !encounterId || !check) return;
    setBusy('approve');
    try {
      const edited = editScuDraft(draft, sections, actor, new Date().toISOString());
      const approved = approveScuDraft(edited, check, result, actor, new Date().toISOString());
      await store(encounterId, approved, 'approve');
      toast.success('Drafted plan approved');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not approve'); }
    finally { setBusy(null); }
  };

  return (
    <div className="border rounded-lg p-2.5 space-y-2 bg-white" data-testid="scu-draft">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><FileText className="w-4 h-4 text-indigo-600" /> Drafted plan</p>
        {draft && (
          <span className={`text-[11px] px-2 py-0.5 rounded-full ${draft.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`} data-testid="scu-draft-status">
            {draft.status === 'approved' ? `Approved by ${draft.approvedByName ?? 'a doctor'}` : 'DRAFT: not approved'}
          </span>
        )}
      </div>
      <p className="text-xs text-gray-600">Writes the narrative from the rules above, in the protocol's order. The rules' figures are fixed: any other figure is flagged. A doctor approves before it is printed.</p>

      {editable && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">
            <span className="block text-gray-600 mb-0.5">Task</span>
            <select value={task} onChange={e => setTask(e.target.value as ScuTask)} className="border rounded-lg px-2 py-1.5 text-sm" data-testid="scu-draft-task">
              {SCU_TASKS.map(t => <option key={t.id} value={t.id}>{t.id}: {t.label}</option>)}
            </select>
          </label>
          {task === 'HANDOUT' && (
            <label className="text-xs">
              <span className="block text-gray-600 mb-0.5">Language</span>
              <select value={language} onChange={e => setLanguage(e.target.value as HandoutLanguage)} className="border rounded-lg px-2 py-1.5 text-sm" data-testid="scu-draft-language">
                {HANDOUT_LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={makeDraft} disabled={busy !== null}
            className="px-3 py-2 rounded-lg bg-indigo-700 text-white text-sm inline-flex items-center gap-1.5 disabled:opacity-50" data-testid="scu-draft-make">
            {busy === 'draft' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {draft ? 'Draft again' : 'Draft plan'}
          </button>
        </div>
      )}
      {result.planningStopped && (
        <p className="text-xs text-red-800 bg-red-50 border border-red-200 rounded p-2">Red flag: the draft must lead with it; routine planning stays stopped until you respond.</p>
      )}

      {draft && check && (
        <div className="space-y-2">
          {check.refused && (
            <p className="text-sm text-red-800 bg-red-50 border border-red-300 rounded p-2 flex gap-1.5" data-testid="scu-draft-refused"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {check.refusedReason}</p>
          )}
          {changed.length > 0 && (
            <p className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded p-2" data-testid="scu-draft-stale">The answers changed the rules' figures since this draft ({changed.join(', ')}). Draft again before approving.</p>
          )}
          {check.problems.length > 0 ? (
            <div className="text-xs border border-amber-300 bg-amber-50 rounded p-2 space-y-1" data-testid="scu-draft-problems">
              <p className="font-semibold text-amber-900">{check.problems.length} flagged line{check.problems.length === 1 ? '' : 's'}: edit them or remove them</p>
              <ul className="space-y-1">
                {check.problems.map((p, i) => (
                  <li key={i}><span className="font-medium">{sections[p.section]?.heading}:</span> "{p.sentence}" <span className="text-amber-900">— {p.issue}</span></li>
                ))}
              </ul>
              {editable && (
                <button type="button" onClick={strip} disabled={busy !== null} className="mt-1 px-2.5 py-1.5 rounded bg-amber-700 text-white inline-flex items-center gap-1" data-testid="scu-draft-strip">
                  <Scissors className="w-3.5 h-3.5" /> Remove the flagged lines
                </button>
              )}
            </div>
          ) : !check.refused && (
            <p className="text-xs text-emerald-800 flex items-center gap-1" data-testid="scu-draft-clean"><CheckCircle2 className="w-3.5 h-3.5" /> Every checked figure matches the rules.</p>
          )}

          {sections.map((s, i) => (
            <label key={s.heading} className="block">
              <span className="block text-xs font-semibold text-gray-700 mb-0.5">{s.heading}</span>
              {s.heading === 'Sign-off' || !editable ? (
                <p className="text-sm whitespace-pre-wrap border rounded-lg p-2 bg-gray-50">{s.text}</p>
              ) : (
                <textarea value={s.text} rows={s.heading === 'Main output' ? 10 : 3} data-testid={`scu-draft-section-${i}`}
                  onChange={e => setSections(prev => prev.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                  className="w-full border rounded-lg p-2 text-sm" />
              )}
            </label>
          ))}

          {editable && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void saveEdits()} disabled={!dirty || busy !== null}
                className="px-3 py-2 rounded-lg border text-sm disabled:opacity-50" data-testid="scu-draft-save">
                {busy === 'save' ? 'Saving…' : 'Save edits'}
              </button>
              {canApproveScuDraft(actor.role) ? (
                <button type="button" onClick={approve} disabled={busy !== null || check.refused || check.problems.length > 0 || changed.length > 0 || draft.status === 'approved' && !dirty}
                  className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-sm inline-flex items-center gap-1.5 disabled:opacity-50" data-testid="scu-draft-approve">
                  {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Approve the drafted plan
                </button>
              ) : <p className="text-xs text-gray-500 self-center">A doctor approves the drafted plan.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SickleUlcerDraftPanel;
