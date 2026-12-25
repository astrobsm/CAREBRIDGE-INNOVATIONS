/**
 * The patient's "To analyse" list: photos from a Photo series waiting to be
 * looked at properly. Each opens the assisted review here, or the wound,
 * scar, skin-graft or burns module with this patient chosen (their photo
 * pickers list these photos), and is ticked off as analysed (by whom, when).
 * An analysed photo can be put back on the list; every step is kept in its
 * history line ("Marked analysed by …, 24 Dec · put back by …, 25 Dec").
 */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle2, ListTodo, RotateCcw, Sparkles } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { PatientPhoto } from '../records';
import { analysedChange, analysedPhotos, analysisHistoryLine, analysisLinks, putBackChange, toAnalyse } from '../series';
import { markPhotoAnalysed } from '../photoService';

const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const ToAnalyseList: React.FC<{
  patientId: string;
  photos: PatientPhoto[];
  /** Opens the assisted review for this photo (the gallery supplies it). */
  onAssisted?: (photo: PatientPhoto) => void;
}> = ({ patientId, photos, onAssisted }) => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [openDone, setOpenDone] = useState(false);
  const [busy, setBusy] = useState('');
  const list = toAnalyse(photos);
  const doneList = analysedPhotos(photos);
  if (!list.length && !doneList.length) return null;
  const links = analysisLinks(patientId);

  const done = async (p: PatientPhoto) => {
    if (!user) { toast.error('Sign in first'); return; }
    setBusy(p.id);
    try { await markPhotoAnalysed(p, analysedChange(user, undefined, p), user); toast.success('Marked analysed'); }
    catch { toast.error('It could not be saved. Try again.'); }
    finally { setBusy(''); }
  };

  return (
    <div className="border-b border-amber-200 bg-amber-50" data-testid="to-analyse">
      {list.length > 0 && (
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full px-3 py-2 flex items-center gap-2 text-sm font-semibold text-amber-900">
        <ListTodo size={16} aria-hidden="true" /> To analyse ({list.length})
        <span className="ml-auto text-xs font-normal">{open ? 'Hide' : 'Show'}</span>
      </button>
      )}
      {open && list.length > 0 && (
        <ul className="divide-y divide-amber-100 px-3 pb-2">
          {list.map(p => (
            <li key={p.id} className="py-2 flex gap-3" data-testid="to-analyse-item">
              <img src={p.thumbDataUrl || p.dataUrl} alt={p.caption || 'Photo to analyse'} className="h-16 w-16 flex-none rounded-lg object-cover border" loading="lazy" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs text-gray-700 break-words">{[p.bodySite, p.caption].filter(Boolean).join(' · ') || fmt(p.takenAt)}</p>
                <AnalysisHistory photo={p} />
                <div className="flex flex-wrap gap-1.5">
                  {onAssisted && (
                    <button type="button" onClick={() => onAssisted(p)} className="px-2 py-1 text-xs rounded border border-violet-300 text-violet-800 bg-white inline-flex items-center gap-1">
                      <Sparkles size={12} aria-hidden="true" /> Assisted review
                    </button>
                  )}
                  {links.map(l => (
                    <Link key={l.id} to={l.href} className="px-2 py-1 text-xs rounded border border-gray-300 text-gray-700 bg-white">{l.label}</Link>
                  ))}
                  <button type="button" disabled={busy === p.id} onClick={() => void done(p)} className="px-2 py-1 text-xs rounded border border-emerald-400 text-emerald-800 bg-white inline-flex items-center gap-1 disabled:opacity-50" data-testid="to-analyse-done">
                    <CheckCircle2 size={12} aria-hidden="true" /> {busy === p.id ? 'Saving…' : 'Mark analysed'}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {doneList.length > 0 && (
        <button type="button" onClick={() => setOpenDone(o => !o)} aria-expanded={openDone}
          className="w-full px-3 py-1.5 flex items-center gap-2 text-xs font-medium text-emerald-900 border-t border-amber-100" data-testid="analysed-toggle">
          <CheckCircle2 size={14} aria-hidden="true" /> Analysed ({doneList.length})
          <span className="ml-auto font-normal">{openDone ? 'Hide' : 'Show'}</span>
        </button>
      )}
      {openDone && doneList.length > 0 && (
        <ul className="divide-y divide-amber-100 px-3 pb-2" data-testid="analysed-list">
          {doneList.map(p => (
            <li key={p.id} className="py-2 flex gap-3" data-testid="analysed-item">
              <img src={p.thumbDataUrl || p.dataUrl} alt={p.caption || 'Analysed photo'} className="h-12 w-12 flex-none rounded-lg object-cover border" loading="lazy" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs text-gray-700 break-words">{[p.bodySite, p.caption].filter(Boolean).join(' · ') || fmt(p.takenAt)}</p>
                <AnalysisHistory photo={p} />
                <PutBackButton photo={p} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** The small history line: who ticked it off and who put it back, with the day. */
export const AnalysisHistory: React.FC<{ photo: PatientPhoto; className?: string }> = ({ photo, className }) => {
  const line = analysisHistoryLine(photo);
  if (!line) return null;
  return <p className={className ?? 'text-[11px] text-gray-500 break-words'} data-testid="analysis-history">{line}</p>;
};

/** "Put back on list": an analysed photo waits to be analysed again; the history keeps who and when. */
export const PutBackButton: React.FC<{ photo: PatientPhoto; className?: string }> = ({ photo, className }) => {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  if (photo.analysisStatus !== 'analysed') return null;
  const putBack = async () => {
    if (!user) { toast.error('Sign in first'); return; }
    setBusy(true);
    try { await markPhotoAnalysed(photo, putBackChange(photo, user), user); toast.success('Put back on the To analyse list'); }
    catch { toast.error('It could not be saved. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void putBack()} data-testid="put-back"
      className={className ?? 'px-2 py-1 text-xs rounded border border-amber-400 text-amber-900 bg-white inline-flex items-center gap-1 disabled:opacity-50'}>
      <RotateCcw size={12} aria-hidden="true" /> {busy ? 'Saving…' : 'Put back on list'}
    </button>
  );
};
