/**
 * "Draft clerking fields with Claude" on a free-text complaint (a condition
 * with no template). The fields are validated (rejected if invalid), labelled
 * "AI-drafted fields", can be trimmed and relabelled, and are approved by a
 * clinician.
 *
 * Every draft is saved at once as the practice's template for the condition
 * (savedTemplates.ts, synced to every device): from then on the condition is
 * offered in the complaint search with its fields. An edit or an approval
 * updates the saved template. A draft made before templates were shared (on
 * this complaint, or in this device's old cache) is saved the first time the
 * complaint is opened.
 */
import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { ComplaintEntry } from '../../clerking/types';
import type { PatientContext } from '../../clerking/engine';
import { approveFields, editFields, fieldsCache, requestDraftFields } from '../aiFields';
import { findCondition } from '../conditions';
import { fieldsFromTemplate, sameFields, type SavedClerkingTemplate } from '../savedTemplates';
import { saveTemplate } from '../savedTemplateStore';
import type { AiDraftedFields } from '../types';

export const AiFieldsDrafter: React.FC<{
  entry: ComplaintEntry; ctx: PatientContext; identifiers: string[]; userName: string; userId?: string;
  /** The practice's saved template for this condition, if there is one. */
  saved?: SavedClerkingTemplate;
  onChange: (f: AiDraftedFields | undefined) => void;
}> = ({ entry, ctx, identifiers, userName, userId, saved, onChange }) => {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const f = entry.aiFields;
  const template = findCondition(entry.label);
  const cached = !f && !saved ? fieldsCache.load(entry.label) : null;
  const actor = { id: userId, name: userName || undefined };

  const store = async (next: AiDraftedFields) => {
    try { return !!(await saveTemplate(entry.label, next, actor)); } catch { return false; }
  };

  // A draft made before templates were shared: save it once, so the practice has it.
  const adopted = useRef(false);
  useEffect(() => {
    if (adopted.current || template || saved) return;
    const old = f ?? cached;
    if (!old) return;
    adopted.current = true;
    void store(old);
  }, [f, cached, saved, template]); // eslint-disable-line react-hooks/exhaustive-deps

  const draft = async () => {
    if (!navigator.onLine) { toast.error('Offline — Claude needs a connection'); return; }
    setBusy(true);
    const r = await requestDraftFields(entry.label, ctx, identifiers);
    setBusy(false);
    if (r.status === 'error') { toast.error(r.message); return; }
    fieldsCache.save(entry.label, r.fields);
    onChange(r.fields);
    if (await store(r.fields)) toast.success(`Saved as a template: “${entry.label}” is now in the complaint search for everyone`);
  };
  const set = (next: AiDraftedFields) => { fieldsCache.save(entry.label, next); onChange(next); void store(next); };

  if (template) return <p className="text-xs text-blue-800 bg-blue-50 rounded p-2">“{entry.label}” has a condition template: add “{template.label}” from the complaint search to get its fields.</p>;

  if (!f) {
    const reuse = saved ? fieldsFromTemplate(saved) : cached;
    return (
      <div className="rounded-lg border border-purple-200 bg-purple-50 p-2 text-xs flex flex-wrap items-center gap-2">
        <span className="text-purple-900">{saved ? `“${saved.label}” has a saved template.` : `No condition template for “${entry.label}”.`}</span>
        {reuse && <button type="button" onClick={() => onChange(reuse)} className="px-2 py-1 rounded border border-purple-500 text-purple-800" data-testid="use-saved-template">Use the saved template ({reuse.status === 'approved' ? 'approved' : 'AI-drafted'})</button>}
        <button type="button" disabled={busy} onClick={draft} className="px-2 py-1 rounded bg-purple-700 text-white disabled:opacity-50" data-testid="draft-fields">{busy ? 'Claude is drafting…' : saved ? '✨ Draft afresh with Claude' : '✨ Draft clerking fields with Claude'}</button>
      </div>
    );
  }
  const newer = saved && !sameFields(fieldsFromTemplate(saved), f) ? saved : null;
  return (
    <div className="rounded-lg border border-purple-300 bg-purple-50 p-2 text-xs space-y-1">
      <p className="font-semibold text-purple-900">AI-drafted fields — {f.status === 'approved' ? `approved by ${f.approvedBy}` : 'check before use'}</p>
      {saved && !newer && <p className="text-purple-800" data-testid="saved-template-note">Saved as a template: anyone can pick “{saved.label}” in the complaint search. Your edits and approval update it.</p>}
      {newer && (
        <p className="text-purple-800">
          The saved template has changed since these fields were added ({newer.status === 'approved' ? `approved by ${newer.approvedBy}` : 'draft'}).{' '}
          <button type="button" className="underline" onClick={() => onChange(fieldsFromTemplate(newer))} data-testid="use-newer-template">Use the saved version</button>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {f.status !== 'approved' && <button type="button" onClick={() => set(approveFields(f, userName))} className="px-2 py-1 rounded bg-green-600 text-white" data-testid="approve-fields">Approve fields</button>}
        <button type="button" onClick={() => setEditing(e => !e)} className="px-2 py-1 rounded border border-purple-500 text-purple-800">{editing ? 'Done editing' : 'Edit fields'}</button>
        <button type="button" onClick={() => onChange(undefined)} className="px-2 py-1 rounded border border-red-300 text-red-700" title="Take the fields off this complaint (the saved template stays)">Remove</button>
      </div>
      {editing && f.modules.map(m => (
        <div key={m.id}>
          <p className="font-semibold text-purple-900">{m.title}</p>
          <ul className="space-y-1">{m.questions.map(q => (
            <li key={q.id} className="flex items-center gap-1">
              <input className="flex-1 border rounded px-1.5 py-0.5" defaultValue={q.label} onBlur={e => e.target.value !== q.label && set(editFields(f, { relabel: { id: q.id, label: e.target.value } }))} aria-label="Question label" />
              <button type="button" className="text-red-600 px-1" onClick={() => set(editFields(f, { removeId: q.id }))} aria-label="Remove question">✕</button>
            </li>
          ))}</ul>
        </div>
      ))}
    </div>
  );
};
