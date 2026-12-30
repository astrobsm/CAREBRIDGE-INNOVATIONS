/**
 * Antibiotic stewardship on screen (antibioticRules.ts, owner 30 Dec 2026):
 *   - AbxReviewControl: a running antibiotic's stop / review date, and for a
 *     doctor the indication + date to record one (default by indication,
 *     editable). Shown on the Medications tab and the medication chart.
 *   - useAbxWardRound + AbxWardChips: overdue antibiotic reviews and surgical
 *     prophylaxis beyond 24 hours, beside each admitted patient on the ward
 *     round.
 * Rules DRAFT until the owner confirms them (ABX_STEWARDSHIP_CONFIRMED).
 */
import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pill } from 'lucide-react';
import toast from 'react-hot-toast';
import { db } from '../../../../database';
import type { User } from '../../../../types';
import { patientLines, type RxLine } from '../../lines';
import { lineRefOfMed } from '../../withdrawal';
import { setAntibioticReview } from '../../service';
import {
  ABX_INDICATIONS, ABX_INDICATION_BY_KEY, ABX_STEWARDSHIP_CONFIRMED, abxReviewState, abxWardItems, defaultReviewAt, isAbxLine, reviewStateText, type AbxWardItem,
} from '../antibioticRules';

export { isAbxLine, abxWardItems, type AbxWardItem };

const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const dateInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const AbxDraftBadge: React.FC = () => (ABX_STEWARDSHIP_CONFIRMED ? null : (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="abx-draft">Draft rules</span>
));

interface ControlProps { line: RxLine; doctor: boolean; user: User | null | undefined; now: Date }

/** The stop / review date of one running antibiotic, and the doctor's form to record it. */
export const AbxReviewControl: React.FC<ControlProps> = ({ line, doctor, user, now }) => {
  const state = abxReviewState({ courseAssumed: line.courseAssumed, courseEndsAt: line.courseEndsAt, reviewAt: line.med.abxReviewAt, indication: line.med.abxIndication }, now);
  const [open, setOpen] = useState(false);
  const [indication, setIndication] = useState(line.med.abxIndication ?? '');
  const [date, setDate] = useState(line.med.abxReviewAt ? dateInput(new Date(line.med.abxReviewAt)) : '');
  const [busy, setBusy] = useState(false);
  const tone = state.state === 'overdue' ? 'border-red-300 bg-red-50 text-red-900'
    : state.state === 'missing' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-gray-200 bg-gray-50 text-gray-700';
  const pick = (key: string) => {
    setIndication(key);
    if (key) setDate(dateInput(defaultReviewAt(key, line.startedAt)));
  };
  const save = async () => {
    if (!user) return;
    setBusy(true);
    try {
      // The review is due at the end of the chosen day.
      const at = new Date(`${date}T23:59:00`);
      await setAntibioticReview(line.prescription.id, lineRefOfMed(line.med), { indication, reviewAt: at.toISOString() }, user);
      toast.success(`${line.med.name}: review date saved`);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the review date');
    } finally { setBusy(false); }
  };
  return (
    <div className={`mt-1 rounded-lg border px-2 py-1.5 text-xs ${tone}`} data-testid={`abx-review-${state.state}`}>
      <p>
        <span className="font-medium">Antibiotic: </span>{reviewStateText(state, fmt)}
        {state.state === 'missing' && ': record the indication and a stop or review date.'}
        {state.state !== 'course' && <AbxDraftBadge />}
        {doctor && state.state !== 'course' && !open && (
          <button type="button" onClick={() => setOpen(true)} className="ml-2 underline font-medium" data-testid="abx-review-open">
            {state.state === 'missing' ? 'Set review date' : 'Change'}
          </button>
        )}
      </p>
      {open && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <select value={indication} onChange={e => pick(e.target.value)} aria-label="Indication" className="input text-xs" data-testid="abx-indication">
            <option value="">Indication…</option>
            {ABX_INDICATIONS.map(i => <option key={i.key} value={i.key}>{i.label}</option>)}
          </select>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Review date" className="input text-xs" data-testid="abx-review-date" />
          <button type="button" disabled={busy || !indication || !date} onClick={save} data-testid="abx-review-save"
            className="text-xs px-2.5 py-1.5 rounded-lg bg-gray-800 text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={() => setOpen(false)} className="text-xs px-2.5 py-1.5 rounded-lg border border-gray-300">Cancel</button>
          {indication && <p className="w-full text-[11px]">{ABX_INDICATION_BY_KEY[indication]?.note}</p>}
        </div>
      )}
    </div>
  );
};

/** The ward round's antibiotic items for these patients, live. */
export function useAbxWardRound(patientIds: string[], now: Date = new Date()): AbxWardItem[] {
  const key = patientIds.join('|');
  const rx = useLiveQuery(() => (patientIds.length ? db.prescriptions.where('patientId').anyOf(patientIds).toArray() : []), [key]);
  const nowMs = Math.floor(now.getTime() / 60_000);
  return useMemo(() => (rx ? abxWardItems(patientLines(rx, new Date(nowMs * 60_000)).active, new Date(nowMs * 60_000)) : []), [rx, nowMs]);
}

/** Antibiotic chips beside a patient on the ward round. */
export const AbxWardChips: React.FC<{ items: AbxWardItem[] }> = ({ items }) => {
  if (!items.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid="abx-ward-chips">
      {items.map(i => (
        <span key={`${i.kind}-${i.name}`} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${i.kind === 'overdue' ? 'border-red-300 bg-red-50 text-red-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}
          data-testid={`abx-ward-${i.kind}`}>
          <Pill size={12} aria-hidden="true" />{i.text}
        </span>
      ))}
    </span>
  );
};
