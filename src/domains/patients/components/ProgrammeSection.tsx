/**
 * One specialty programme in the patient's record (limb salvage, lymphoedema,
 * tumour board, shopping checklist): the patient's records in it, each opening
 * that record, and a button that opens the module with the patient chosen.
 */
import { Link } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import type { Programme } from '../patientProgrammes';
import { formatDate } from '../../../utils/formatDate';

export default function ProgrammeSection({ programme }: { programme: Programme }) {
  const { records } = programme;
  return (
    <section className="rounded-xl border border-gray-200" aria-label={programme.label} data-testid={`programme-${programme.id}`}>
      <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">
          {programme.label}
          {records.length > 0 && <span className="ml-1.5 text-xs font-normal text-gray-400">{records.length}</span>}
        </h3>
        <div className="flex items-center gap-3">
          {programme.allHref && records.length > 0 && (
            <Link to={programme.allHref} className="text-sm text-sky-700 whitespace-nowrap">View in module</Link>
          )}
          <Link to={programme.startHref} className="btn btn-secondary text-sm" data-testid={`programme-${programme.id}-start`}>
            <Plus size={16} /> {records.length > 0 ? programme.startLabel : 'Start'}
          </Link>
        </div>
      </div>
      {records.length === 0 ? (
        <p className="px-4 py-4 text-sm text-gray-500">{programme.empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100">
          {records.map(r => (
            <li key={r.id}>
              <Link to={r.href} className="flex items-start gap-3 px-4 py-3 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none">
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-gray-900">{r.title}</span>
                  {r.summary && <span className="block text-sm text-gray-600 line-clamp-2">{r.summary}</span>}
                  <span className="block text-xs text-gray-500 mt-0.5">
                    {r.at ? formatDate(r.at) : 'Date not recorded'}
                    {r.status && <span className="ml-2 capitalize">· {r.status}</span>}
                  </span>
                </span>
                <ChevronRight size={16} className="text-gray-300 mt-1 flex-shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
