/**
 * MDT on the ward round: new MDT recommendations still to action and
 * medicines awaiting approval, for this patient. Renders nothing without one.
 *
 * Mount: <WardRoundMdtPanel patientId={patient.id} />
 */
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { openAdvice } from '../records';
import { mdtHref, mdtNeedsAction } from '../summary';

export default function WardRoundMdtPanel({ patientId }: { patientId: string }) {
  const entries = useLiveQuery(() => db.mdtEntries.where('patientId').equals(patientId).toArray(), [patientId]);
  const needs = mdtNeedsAction(entries ?? []);
  if (!needs.length) return null;
  return (
    <section className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-3 space-y-2" aria-label="MDT recommendations">
      <h4 className="text-sm font-semibold text-gray-900">MDT recommendations to action</h4>
      <ul className="space-y-2">
        {needs.map(({ entry: e, open, pending }) => (
          <li key={e.id} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{e.specialty}</span>
              <span className="text-xs text-gray-600">{e.mdtDoctorName} · {new Date(e.reviewedAt).toLocaleDateString()}</span>
              <Link to={mdtHref(e.patientId, e.id)} className="text-xs text-cyan-800 underline">Open</Link>
            </div>
            {open > 0 && (
              <ul className="list-disc pl-5 text-xs text-gray-700">
                {openAdvice(e).slice(0, 5).map(a => <li key={a.id}>{a.text}</li>)}
              </ul>
            )}
            {pending && <p className="text-xs text-amber-800">Medication harmonisation awaiting a doctor's approval: nothing on the chart changes until then.</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
