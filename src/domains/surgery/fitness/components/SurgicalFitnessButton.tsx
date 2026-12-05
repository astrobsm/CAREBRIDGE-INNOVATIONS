/**
 * "Surgical fitness" button for any surgical flow. The sheet (and the engine)
 * load only when it is opened.
 */
import { lazy, Suspense, useState } from 'react';
import { HeartPulse } from 'lucide-react';
import type { Surgery } from '../../../../types';

const SurgicalFitnessSheet = lazy(() => import('./SurgicalFitnessSheet'));

export function SurgicalFitnessButton({ patientId, surgeryId, surgery, onInsert, label = 'Surgical fitness', variant = 'default', className = '' }: {
  patientId: string | null | undefined;
  surgeryId?: string | null;
  surgery?: Partial<Surgery> | null;
  onInsert?: (text: string) => void;
  label?: string;
  variant?: 'default' | 'compact';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!patientId) return null;
  const cls = variant === 'compact'
    ? 'inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100'
    : 'inline-flex items-center gap-2 px-3 py-2 text-sm rounded-lg border border-rose-200 text-rose-800 bg-rose-50 hover:bg-rose-100 font-medium';
  return (
    <>
      <button type="button" className={`${cls} ${className}`} onClick={e => { e.stopPropagation(); setOpen(true); }}>
        <HeartPulse className={variant === 'compact' ? 'w-3.5 h-3.5' : 'w-4 h-4'} /> {label}
      </button>
      {open && (
        <Suspense fallback={null}>
          <SurgicalFitnessSheet open={open} onClose={() => setOpen(false)} patientId={patientId} surgeryId={surgeryId} surgery={surgery} onInsert={onInsert} />
        </Suspense>
      )}
    </>
  );
}

export default SurgicalFitnessButton;
