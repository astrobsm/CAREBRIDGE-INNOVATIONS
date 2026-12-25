/**
 * Choose one of the photographs the app already holds for this patient
 * (clinical, wound, document, consultation and home visit photos), to use for
 * a wound assessment instead of taking a new one.
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Sheet } from '../../../components/motion/Sheet';
import { LIBRARY_SOURCE_LABEL, type LibraryPhoto, type LibrarySource, type LoadPatientPhotos } from '../photoLibrary';

const fmt = (t: number) => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date not recorded');

export function PatientPhotoPicker({ patientId, load, onPick, onClose }: {
  patientId: string;
  load: LoadPatientPhotos;
  onPick: (p: LibraryPhoto) => void;
  onClose: () => void;
}) {
  const [photos, setPhotos] = useState<LibraryPhoto[] | null>(null);
  const [filter, setFilter] = useState<LibrarySource | 'all'>('all');

  useEffect(() => {
    let alive = true;
    load(patientId).then(p => { if (alive) setPhotos(p); }, () => { if (alive) setPhotos([]); });
    return () => { alive = false; };
  }, [patientId, load]);

  const sources = useMemo(() => [...new Set((photos ?? []).map(p => p.source))], [photos]);
  const shown = (photos ?? []).filter(p => filter === 'all' || p.source === filter);

  return (
    <Sheet onClose={onClose} label="Choose from this patient's photos" size="2xl" scroll="content" className="max-h-[calc(100vh-2rem)]" dragToDismiss>
      {close => (
        <div className="flex flex-col min-h-0" data-testid="patient-photo-picker">
          <div className="px-4 pt-4 pb-2 border-b border-gray-100">
            <h2 className="text-base font-semibold text-gray-900">Choose from this patient's photos</h2>
            <p className="text-xs text-gray-500 mt-0.5">The photo is measured as if it was just taken. For a size, a marker of known length must be in it.</p>
            {sources.length > 1 && (
              <div className="flex flex-wrap gap-1.5 mt-2" role="group" aria-label="Show">
                {(['all', ...sources] as const).map(s => (
                  <button key={s} type="button" onClick={() => setFilter(s)} aria-pressed={filter === s}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border ${filter === s ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>
                    {s === 'all' ? `All (${photos?.length ?? 0})` : LIBRARY_SOURCE_LABEL[s]}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="overflow-y-auto p-4 min-h-0">
            {photos === null ? (
              <div className="py-10 flex justify-center text-teal-700"><Loader2 className="w-6 h-6 animate-spin" aria-label="Loading photos" /></div>
            ) : !photos.length ? (
              <p className="py-8 text-center text-sm text-gray-500" data-testid="patient-photo-picker-empty">No photos of this patient are on this device yet.</p>
            ) : (
              <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {shown.map(p => (
                  <li key={p.key}>
                    <button type="button" onClick={() => { onPick(p); close(); }} data-testid="patient-photo-option"
                      className="w-full text-left rounded-lg border border-gray-200 overflow-hidden hover:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500">
                      <img src={p.src} alt={p.caption || LIBRARY_SOURCE_LABEL[p.source]} loading="lazy" className="w-full h-32 object-cover bg-gray-100" />
                      <span className="block px-2 py-1.5">
                        <span className="block text-xs font-medium text-gray-800 truncate">{LIBRARY_SOURCE_LABEL[p.source]}{p.toAnalyse && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-900" data-testid="library-to-analyse">To analyse</span>}</span>
                        <span className="block text-[11px] text-gray-500 truncate">{[fmt(p.at), p.caption].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

export default PatientPhotoPicker;
