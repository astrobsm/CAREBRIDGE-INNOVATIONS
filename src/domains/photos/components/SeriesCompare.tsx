/**
 * Photo series side by side (owner request, 25 Dec 2026): tick two or more of
 * the patient's photo series and see them in columns, oldest on the left,
 * with the date and "n of m" under each photo, so a wound's change can be
 * seen. On a phone the columns swipe sideways; on a wider screen they sit
 * together. "Print comparison" makes a one-page PDF.
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeft, Columns3, Printer, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { PatientPhoto } from '../records';
import { SERIES_COMPARE_MAX, orderChosen, seriesCompareProblem, seriesGroups, seriesHeading, seriesPhotoLabel } from '../series';

export const SeriesCompare: React.FC<{
  photos: PatientPhoto[];
  patientName: string;
  hospitalNumber?: string;
  onClose: () => void;
}> = ({ photos, patientName, hospitalNumber, onClose }) => {
  const { user } = useAuth();
  const groups = useMemo(() => seriesGroups(photos), [photos]);
  const [chosen, setChosen] = useState<string[]>(() => groups.slice(-2).map(g => g.seriesId));
  const [viewing, setViewing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const problem = seriesCompareProblem(chosen.length);
  const shown = orderChosen(groups, chosen);

  const toggle = (id: string) => setChosen(c => c.includes(id) ? c.filter(x => x !== id) : [...c, id]);

  const print = async () => {
    setPrinting(true);
    try {
      const { downloadSeriesComparePdf } = await import('../seriesComparePdf');
      const by = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '';
      downloadSeriesComparePdf({ patientName, hospitalNumber, groups: shown, preparedBy: by || undefined });
    } catch {
      toast.error('The comparison could not be printed. Try again.');
    } finally { setPrinting(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Compare photo series" className="fixed inset-0 z-[70] bg-white flex flex-col" data-testid="series-compare">
      <div className="flex items-center gap-2 px-3 py-2 border-b">
        {viewing && (
          <button type="button" onClick={() => setViewing(false)} aria-label="Back to the list of series" className="p-1.5 rounded hover:bg-gray-100"><ArrowLeft size={18} /></button>
        )}
        <div className="min-w-0 mr-auto">
          <p className="text-sm font-semibold text-gray-800 truncate">Compare photo series</p>
          <p className="text-xs text-gray-500 truncate">{[patientName, hospitalNumber].filter(Boolean).join(' · ')}</p>
        </div>
        {viewing && (
          <button type="button" disabled={printing} onClick={() => void print()} data-testid="series-print"
            className="px-2.5 py-1.5 text-xs rounded border border-gray-300 inline-flex items-center gap-1 disabled:opacity-50">
            <Printer size={14} aria-hidden="true" /> {printing ? 'Preparing…' : 'Print comparison'}
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded hover:bg-gray-100"><X size={20} /></button>
      </div>

      {!viewing && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
          <p className="text-xs text-gray-600">Tick two to {SERIES_COMPARE_MAX} series. They are shown oldest on the left.</p>
          <ul className="space-y-2">
            {groups.map((g, i) => {
              const on = chosen.includes(g.seriesId);
              const first = g.photos[0];
              return (
                <li key={g.seriesId}>
                  <label className={`flex items-center gap-3 rounded-lg border p-2 ${on ? 'border-sky-500 bg-sky-50' : 'border-gray-200'}`} data-testid="series-option">
                    <input type="checkbox" checked={on} onChange={() => toggle(g.seriesId)} className="h-4 w-4" />
                    {first && <img src={first.thumbDataUrl || first.dataUrl} alt="" className="h-12 w-12 rounded object-cover border flex-none" loading="lazy" />}
                    <span className="text-sm text-gray-800">{seriesHeading(g, i + 1)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {problem && <p className="text-xs text-amber-800" role="status">{problem}</p>}
          <button type="button" disabled={!!problem} onClick={() => setViewing(true)} data-testid="series-show"
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-sky-600 text-white text-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-40">
            <Columns3 size={16} aria-hidden="true" /> Show side by side
          </button>
        </div>
      )}

      {viewing && (
        <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto snap-x snap-mandatory sm:snap-none" data-testid="series-columns">
          <div className="flex gap-3 p-3 min-w-min sm:min-w-0">
            {shown.map(g => {
              const position = groups.findIndex(x => x.seriesId === g.seriesId) + 1;
              return (
                <section key={g.seriesId} className="snap-start flex-none w-[82vw] sm:w-auto sm:flex-1 sm:min-w-0 space-y-2" data-testid="series-column">
                  <h3 className="text-xs font-semibold text-gray-700 sticky top-0 bg-white py-1">{seriesHeading(g, position)}</h3>
                  {g.photos.map((p, i) => (
                    <figure key={p.id} className="space-y-0.5">
                      <img src={p.dataUrl || p.thumbDataUrl} alt={p.caption || `Photo ${i + 1}`} className="w-full rounded-lg border object-contain bg-gray-50" loading="lazy" />
                      <figcaption className="text-[11px] text-gray-600">{seriesPhotoLabel(p.takenAt, i + 1, g.photos.length)}</figcaption>
                    </figure>
                  ))}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default SeriesCompare;
