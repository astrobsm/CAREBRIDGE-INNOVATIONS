/**
 * The patient's "To analyse" list: photos from a Photo series waiting to be
 * looked at properly. Each opens the assisted review here, or the wound,
 * scar, skin-graft or burns module with this patient chosen (their photo
 * pickers list these photos), and is ticked off as analysed (by whom, when).
 */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle2, ListTodo, Sparkles } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { PatientPhoto } from '../records';
import { analysedChange, analysisLinks, toAnalyse } from '../series';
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
  const [busy, setBusy] = useState('');
  const list = toAnalyse(photos);
  if (!list.length) return null;
  const links = analysisLinks(patientId);

  const done = async (p: PatientPhoto) => {
    if (!user) { toast.error('Sign in first'); return; }
    setBusy(p.id);
    try { await markPhotoAnalysed(p, analysedChange(user), user); toast.success('Marked analysed'); }
    catch { toast.error('It could not be saved. Try again.'); }
    finally { setBusy(''); }
  };

  return (
    <div className="border-b border-amber-200 bg-amber-50" data-testid="to-analyse">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full px-3 py-2 flex items-center gap-2 text-sm font-semibold text-amber-900">
        <ListTodo size={16} aria-hidden="true" /> To analyse ({list.length})
        <span className="ml-auto text-xs font-normal">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <ul className="divide-y divide-amber-100 px-3 pb-2">
          {list.map(p => (
            <li key={p.id} className="py-2 flex gap-3" data-testid="to-analyse-item">
              <img src={p.thumbDataUrl || p.dataUrl} alt={p.caption || 'Photo to analyse'} className="h-16 w-16 flex-none rounded-lg object-cover border" loading="lazy" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs text-gray-700 break-words">{[p.bodySite, p.caption].filter(Boolean).join(' · ') || fmt(p.takenAt)}</p>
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
    </div>
  );
};
