/**
 * "Before signing": the review-governance gate (owner 28 Dec 2026). Lists the
 * must-review items still open and the treatment gaps in the plan; each can
 * be opened ("Go to"), marked not applicable / not available with a reason,
 * or (a gap) declined with a reason. Signing waits until the list is empty;
 * a draft can always be saved, and a junior may submit it for consultant
 * approval with items still open (the list goes with the submission). Pure presentation: the gate is worked out by
 * procedureReview/governance.signingGate.
 */
import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, CornerDownRight, Undo2 } from 'lucide-react';
import type { EncounterAnswers } from '../../data/encounterModel';
import {
  GAP_PREFIX, GOVERNANCE_DRAFT_NOTE, SKIP_LABEL, SKIP_PREFIX, readSkip, type GateItem, type SkipKind, type SkipMark,
} from '../../procedureReview/governance';

interface Props {
  items: GateItem[];
  answers: EncounterAnswers;
  locked: boolean;
  /** Label of a field id, for the list of marked items. */
  labelOf: (fieldId: string) => string;
  onMark: (fieldId: string, mark: SkipMark | null) => void;
  onDecline: (gapId: string, reason: string | null) => void;
  onJump: (item: GateItem) => void;
  /** This review's lists await the owner's sign-off. */
  draft?: boolean;
}

const SigningGatePanel: React.FC<Props> = ({ items, answers, locked, labelOf, onMark, onDecline, onJump, draft }) => {
  const [reason, setReason] = useState<Record<string, string>>({});
  const marked = Object.keys(answers).filter(k => k.startsWith(SKIP_PREFIX)).map(k => k.slice(SKIP_PREFIX.length)).filter(id => readSkip(answers, id));
  const declined = Object.entries(answers).filter(([k, v]) => k.startsWith(GAP_PREFIX) && typeof v === 'string' && v.trim());
  const mark = (id: string, kind: SkipKind) => {
    const r = (reason[id] ?? '').trim();
    if (!r) return;
    onMark(id, { kind, reason: r });
    setReason(x => ({ ...x, [id]: '' }));
  };

  return (
    <div className={`rounded-xl border p-3 space-y-2 ${items.length ? 'bg-amber-50 border-amber-200' : 'bg-green-50 border-green-200'}`} data-testid="signing-gate">
      {items.length ? (
        <p className="text-sm font-semibold text-amber-900 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4" /> Before signing: {items.length} item{items.length === 1 ? '' : 's'} still open
        </p>
      ) : (
        <p className="text-sm font-semibold text-green-900 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Everything that must be reviewed has been reviewed</p>
      )}
      {draft && <p className="text-xs text-gray-600" data-testid="signing-gate-draft">{GOVERNANCE_DRAFT_NOTE}</p>}
      {items.length > 0 && <p className="text-xs text-amber-800">Answer each item, or mark it not applicable or not available with a reason. A treatment gap is fixed in the plan, or declined with a reason. You can save a draft at any time.</p>}
      <ul className="space-y-2">
        {items.map(it => (
          <li key={`${it.kind}:${it.id}`} className="bg-white rounded-lg border border-amber-100 p-2 text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="text-gray-900">
                <span className="text-[10px] uppercase text-amber-700 mr-1">{it.kind === 'must_review' ? 'Must review' : 'Treatment gap'}</span>
                {it.label}
                {it.sectionTitle && <span className="text-xs text-gray-500"> — {it.sectionTitle}</span>}
              </span>
              <button type="button" onClick={() => onJump(it)} className="text-xs text-indigo-700 flex items-center gap-1 shrink-0 hover:underline">
                <CornerDownRight className="w-3.5 h-3.5" /> Go to
              </button>
            </div>
            {!locked && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <input value={reason[it.id] ?? ''} onChange={e => setReason(x => ({ ...x, [it.id]: e.target.value }))}
                  placeholder="Reason" aria-label={`Reason for ${it.label}`} className="flex-1 min-w-[10rem] border rounded px-2 py-1 text-xs" />
                {it.kind === 'must_review' ? (
                  <>
                    <button type="button" disabled={!(reason[it.id] ?? '').trim()} onClick={() => mark(it.id, 'not_applicable')} className="px-2 py-1 border rounded text-xs disabled:opacity-40">Not applicable</button>
                    <button type="button" disabled={!(reason[it.id] ?? '').trim()} onClick={() => mark(it.id, 'not_available')} className="px-2 py-1 border rounded text-xs disabled:opacity-40">Not available</button>
                  </>
                ) : (
                  <button type="button" disabled={!(reason[it.id] ?? '').trim()} onClick={() => { onDecline(it.id, reason[it.id] ?? ''); setReason(x => ({ ...x, [it.id]: '' })); }} className="px-2 py-1 border rounded text-xs disabled:opacity-40">Decline</button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {(marked.length > 0 || declined.length > 0) && (
        <div className="text-xs text-gray-600 space-y-0.5">
          <p className="font-medium text-gray-700">Marked or declined</p>
          {marked.map(id => {
            const m = readSkip(answers, id)!;
            return (
              <p key={id} className="flex items-center gap-1.5">
                {labelOf(id)}: {SKIP_LABEL[m.kind].toLowerCase()} — {m.reason}
                {!locked && <button type="button" onClick={() => onMark(id, null)} title="Undo" className="text-indigo-700"><Undo2 className="w-3 h-3" /></button>}
              </p>
            );
          })}
          {declined.map(([k, v]) => (
            <p key={k} className="flex items-center gap-1.5">
              Declined ({k.slice(GAP_PREFIX.length)}): {String(v)}
              {!locked && <button type="button" onClick={() => onDecline(k.slice(GAP_PREFIX.length), null)} title="Undo" className="text-indigo-700"><Undo2 className="w-3 h-3" /></button>}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

export default SigningGatePanel;
