/**
 * Allergies and drug reactions under the patient's name, so everyone who
 * prescribes or gives a medicine sees them: confirmed reactions in red,
 * reported ones awaiting a doctor's review in amber. Compact chips, expandable;
 * tapping opens the patient's Side effects and reactions (Medications tab).
 * The content is reactionAlerts.reactionBanner.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle } from 'lucide-react';
import { db } from '../../../database';
import type { Patient } from '../../../types';
import { reactionBanner } from '../reactionAlerts';

interface Props {
  patient: Pick<Patient, 'id' | 'allergies'>;
  /** Fewer chips before "more". */
  compact?: boolean;
  className?: string;
}

const STYLE = { allergy: 'bg-red-100 text-red-800 border-red-200', confirmed: 'bg-red-100 text-red-800 border-red-300', reported: 'bg-amber-100 text-amber-900 border-amber-300' } as const;

export default function ReactionBanner({ patient, compact, className = '' }: Props) {
  const events = useLiveQuery(() => db.adverseEvents.where('patientId').equals(patient.id).toArray(), [patient.id]);
  const [open, setOpen] = useState(false);
  const banner = reactionBanner(patient, events ?? []);
  if (!banner.alerts.length) return null;
  const max = compact ? 2 : 4;
  const shown = open ? banner.alerts : banner.alerts.slice(0, max);
  const href = `/patients/${encodeURIComponent(patient.id)}?tab=medications`;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} aria-label="Allergies and drug reactions" data-testid="reaction-banner">
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700"><AlertTriangle size={14} aria-hidden="true" /> Allergies and reactions:</span>
      {shown.map(a => (
        <Link key={a.key} to={href} className={`text-xs rounded-full border px-2 py-0.5 ${STYLE[a.source]}`} title={a.text}>
          {compact && a.source !== 'allergy' ? `${a.source === 'reported' ? 'Reported: ' : ''}${a.agent}` : a.text}
        </Link>
      ))}
      {banner.alerts.length > max && (
        <button type="button" onClick={() => setOpen(o => !o)} className="text-xs text-sky-700 underline">
          {open ? 'Show fewer' : `+${banner.alerts.length - max} more`}
        </button>
      )}
    </div>
  );
}
