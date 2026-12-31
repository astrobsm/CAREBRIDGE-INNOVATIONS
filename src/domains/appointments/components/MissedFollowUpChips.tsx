/**
 * Missed follow-up visits for one patient, as small red chips on the patient
 * page (owner request 30 Dec 2026). Tapping opens the follow-up tracker.
 */
import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarX } from 'lucide-react';
import { followUpItems, type FollowUpItem } from '../followUpTracker';
import { loadFollowUpInputs } from '../followUpTrackerData';

/** This patient's missed follow-up visits. */
export function useMissedFollowUps(patientId: string | undefined): FollowUpItem[] {
  const inputs = useLiveQuery(() => (patientId ? loadFollowUpInputs([patientId]).catch(() => null) : null), [patientId]);
  return useMemo(() => (inputs ? followUpItems(inputs).filter(i => i.group === 'missed') : []), [inputs]);
}

const dayText = (due: string) => {
  const [y, m, d] = due.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export const MissedFollowUpChips: React.FC<{ patientId: string | undefined; className?: string }> = ({ patientId, className = '' }) => {
  const missed = useMissedFollowUps(patientId);
  if (!missed.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 text-xs ${className}`} data-testid="missed-follow-ups">
      <span className="font-semibold text-red-800">Missed follow-up:</span>
      {missed.map(m => (
        <Link key={m.key} to="/follow-ups" title={m.purpose}
          className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 font-medium text-red-900">
          <CalendarX size={12} aria-hidden="true" />{m.what}, due {dayText(m.due)}
        </Link>
      ))}
    </div>
  );
};
