/**
 * MDT reviews on the patient hub: the latest entries with what still needs
 * action, and "New MDT entry". The hub passes the rows it already reads.
 *
 * Mount: <PatientMdtCard patientId={patient.id} entries={records?.mdtEntries} />
 */
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import type { MdtEntry } from '../records';
import { harmonisationWords, mdtHref, mdtNeedsAction, newMdtHref } from '../summary';

export default function PatientMdtCard({ patientId, entries }: { patientId: string; entries?: MdtEntry[] }) {
  const list = [...(entries ?? [])].sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt));
  const needs = new Map(mdtNeedsAction(list).map(x => [x.entry.id, x]));
  return (
    <div className="rounded-xl border bg-white p-4 space-y-2" data-testid="hub-mdt-card">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Users size={16} className="text-cyan-700" />MDT reviews</h3>
        <Link to={newMdtHref(patientId)} className="text-sm text-cyan-800 hover:underline">New MDT entry</Link>
      </div>
      {!list.length && <p className="text-sm text-gray-500">No MDT review recorded. When a doctor from another specialty reviews the patient, record it here (type it or scan the note).</p>}
      <ul className="divide-y divide-gray-100">
        {list.slice(0, 4).map(e => {
          const n = needs.get(e.id);
          return (
            <li key={e.id} className="py-1.5">
              <Link to={mdtHref(patientId, e.id)} className="block hover:bg-gray-50 rounded">
                <p className="text-sm font-medium text-gray-900">{e.specialty} · {e.mdtDoctorName}</p>
                <p className="text-xs text-gray-500">{new Date(e.reviewedAt).toLocaleDateString()} · {harmonisationWords(e)}</p>
                {n && (
                  <p className="text-xs text-amber-800">
                    {n.open ? `${n.open} recommendation${n.open === 1 ? '' : 's'} to action` : ''}{n.open && n.pending ? ' · ' : ''}{n.pending ? 'medicines awaiting approval' : ''}
                  </p>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {list.length > 4 && <Link to={mdtHref(patientId)} className="text-xs text-cyan-800 underline">All {list.length} MDT reviews</Link>}
    </div>
  );
}
