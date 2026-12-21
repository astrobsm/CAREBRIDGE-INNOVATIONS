/**
 * Taking clinical photographs.
 *
 *   PhotoPickerField   camera / file input (phones open the camera), each
 *                      photo compressed on the device; thumbnails with remove.
 *                      Used inside other forms (the progress sheet).
 *   ConsentCheckbox    the consent-for-photography tick clinical photos need
 *   AddPhotoSheet      a standalone "Add photo": kind, date, site, view,
 *                      problem, caption, consent → saved to patientPhotos
 */
import React, { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import type { ClinicalProblem } from '../../clinical/clerking/records';
import { PatientSelector } from '../../../components/patient/PatientSelector';
import { CONSENT_KINDS, PHOTO_KINDS, PHOTO_KIND_LABEL, PHOTO_OCCASIONS, PHOTO_VIEWS, captionWithOccasion, type PatientPhoto, type PhotoKind } from '../records';
import { capturePhoto, photoRows, savePhotos, type CapturedPhoto } from '../photoService';

const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export const nowLocalInput = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

interface PickerProps {
  value: CapturedPhoto[];
  onChange: (next: CapturedPhoto[]) => void;
  label?: string;
  max?: number;
}

export const PhotoPickerField: React.FC<PickerProps> = ({ value, onChange, label = 'Add photo', max = 6 }) => {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const out: CapturedPhoto[] = [];
    for (const f of Array.from(files).slice(0, Math.max(0, max - value.length))) {
      try { out.push(await capturePhoto(f)); }
      catch (e) { toast.error(messageOf(e, 'The photo could not be read')); }
    }
    setBusy(false);
    if (out.length) onChange([...value, ...out]);
    if (input.current) input.current.value = '';
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {value.map(p => (
          <div key={p.id} className="relative">
            <img src={p.thumbDataUrl} alt="Photo to save" className="h-16 w-16 rounded-lg object-cover border" />
            <button type="button" aria-label="Remove photo" onClick={() => onChange(value.filter(x => x.id !== p.id))}
              className="absolute -top-1.5 -right-1.5 rounded-full bg-white border shadow p-0.5"><X size={12} /></button>
          </div>
        ))}
        {value.length < max && (
          <button type="button" disabled={busy} onClick={() => input.current?.click()}
            className="h-16 px-3 rounded-lg border-2 border-dashed border-gray-300 text-xs text-gray-600 inline-flex items-center gap-1.5 disabled:opacity-50">
            <Camera size={16} /> {busy ? 'Compressing…' : label}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" multiple className="hidden"
        aria-label={label} onChange={e => void pick(e.target.files)} />
    </div>
  );
};

export const ConsentCheckbox: React.FC<{ checked: boolean; onChange: (v: boolean) => void }> = ({ checked, onChange }) => (
  <label className="flex items-start gap-2 text-xs text-gray-700">
    <input type="checkbox" className="mt-0.5" checked={checked} onChange={e => onChange(e.target.checked)} />
    <span>The patient (or guardian) consented to clinical photography for the medical record.</span>
  </label>
);

interface SheetProps {
  /** Leave empty to let the user search for the patient first (Today home). */
  patientId?: string;
  hospitalId?: string;
  /** Ask when the lesion was seen (review, ward round, clinic, home visit...). */
  askOccasion?: boolean;
  title?: string;
  problems?: ClinicalProblem[];
  defaultKind?: PhotoKind;
  defaultProblemId?: string;
  onSaved?: (rows: PatientPhoto[]) => void;
  onClose: () => void;
}

export const AddPhotoSheet: React.FC<SheetProps> = ({ patientId: fixedPatientId, hospitalId: fixedHospitalId, askOccasion = false, title = 'Add photo', problems = [], defaultKind = 'clinical', defaultProblemId, onSaved, onClose }) => {
  const { user } = useAuth();
  const fx = useActionStatus();
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [kind, setKind] = useState<PhotoKind>(defaultKind);
  const [takenAt, setTakenAt] = useState(nowLocalInput);
  const [bodySite, setBodySite] = useState('');
  const [view, setView] = useState('');
  const [problemId, setProblemId] = useState(defaultProblemId || '');
  const [caption, setCaption] = useState('');
  const [consent, setConsent] = useState(false);
  const [occasion, setOccasion] = useState('');
  const [picked, setPicked] = useState<{ id: string; hospitalId?: string } | null>(null);
  const patientId = fixedPatientId || picked?.id;
  const hospitalId = fixedPatientId ? fixedHospitalId : picked?.hospitalId;
  const [error, setError] = useState<string | null>(null);
  const offered = problems.filter(p => p.status !== 'withdrawn');

  const save = async (close: () => void) => {
    if (!user) { toast.error('Sign in to save photos'); return; }
    if (!patientId) { setError('Choose the patient first'); fx.error(); return; }
    if (!photos.length) { setError('Take or choose a photo first'); fx.error(); return; }
    fx.start();
    try {
      const rows = photoRows(photos, {
        patientId, hospitalId, kind, takenAt: new Date(takenAt).toISOString(), consentForPhotography: consent,
        bodySite, view, problemId: problemId || undefined, caption: captionWithOccasion(occasion, caption),
      }, user);
      await savePhotos(rows, user);
      fx.done();
      toast.success(rows.length === 1 ? 'Photo saved' : `${rows.length} photos saved`);
      onSaved?.(rows);
      close();
    } catch (e) {
      setError(messageOf(e, 'Could not save'));
      fx.error();
    }
  };

  const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';
  return (
    <Sheet onClose={onClose} label={title} size="lg" closeOnBackdrop={false}>
      {close => (
        <div className="p-4 space-y-3" data-testid="add-photo-sheet">
          <h3 className="text-base font-semibold text-gray-900">{title}</h3>
          {!fixedPatientId && (
            <PatientSelector
              value={picked?.id}
              onChange={(id, p) => setPicked(id ? { id, hospitalId: p?.hospitalId || p?.registeredHospitalId } : null)}
              label="Patient"
              showAddNew={false}
            />
          )}
          {askOccasion && (
            <div>
              <p className="text-xs font-medium text-gray-600 mb-1">Seen during</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Seen during">
                {PHOTO_OCCASIONS.map(o => (
                  <button key={o} type="button" aria-pressed={occasion === o} onClick={() => setOccasion(occasion === o ? '' : o)}
                    className={`px-3 py-1.5 text-xs rounded-full border ${occasion === o ? 'bg-sky-700 text-white border-sky-700' : 'border-gray-300 text-gray-700'}`}>
                    {o}
                  </button>
                ))}
              </div>
            </div>
          )}
          <PhotoPickerField value={photos} onChange={setPhotos} />
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-gray-600">Kind
              <select className={field} value={kind} onChange={e => setKind(e.target.value as PhotoKind)}>
                {PHOTO_KINDS.map(k => <option key={k} value={k}>{PHOTO_KIND_LABEL[k]}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-gray-600">Taken
              <input type="datetime-local" className={field} value={takenAt} max={nowLocalInput()} onChange={e => setTakenAt(e.target.value)} />
            </label>
            <label className="block text-xs font-medium text-gray-600">Body site
              <input className={field} value={bodySite} onChange={e => setBodySite(e.target.value)} placeholder={askOccasion ? 'Where is the lesion? e.g. Left leg, anterior shin' : 'e.g. Left leg, anterior shin'} />
            </label>
            <label className="block text-xs font-medium text-gray-600">View
              <input className={field} list="photo-views" value={view} onChange={e => setView(e.target.value)} />
              <datalist id="photo-views">{PHOTO_VIEWS.map(v => <option key={v} value={v} />)}</datalist>
            </label>
          </div>
          {offered.length > 0 && (
            <label className="block text-xs font-medium text-gray-600">Problem
              <select className={field} value={problemId} onChange={e => setProblemId(e.target.value)}>
                <option value="">Not linked to a problem</option>
                {offered.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
          )}
          <label className="block text-xs font-medium text-gray-600">{askOccasion ? 'Description of the lesion' : 'Caption'}
            <input className={field} value={caption} onChange={e => setCaption(e.target.value)} placeholder={askOccasion ? 'e.g. 2 cm ulcer, raised rolled edge' : undefined} />
          </label>
          {CONSENT_KINDS.includes(kind) && <ConsentCheckbox checked={consent} onChange={setConsent} />}
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={close} className="px-3 py-2 text-sm rounded-lg border">Cancel</button>
            <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={() => save(close)}
              className="px-4 py-2 text-sm rounded-lg bg-sky-700 text-white">Save photo</AsyncButton>
          </div>
        </div>
      )}
    </Sheet>
  );
};
