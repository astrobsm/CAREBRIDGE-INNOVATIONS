/**
 * "Clinic photos": photograph now, identify and measure later.
 *
 * ClinicCaptureSheet — at the bedside. For each patient: a photo of the
 * folder or name tag, then the wounds (each with an optional note), then
 * "Next patient". Nothing else is asked. Every photo is kept on this phone as
 * soon as it is read, so the camera app reloading the page loses nothing.
 *
 * ClinicPhotosWaiting — in the consulting room. Each set is shown with its
 * folder photo; it is assigned to a patient only after the folder photo has
 * been checked against the chosen patient's name and hospital number, and
 * photo consent confirmed. Its wound photos then join that patient's
 * "Measure several wounds" batch, where they are named, matched to a wound,
 * traced and saved as usual. The folder photo is never saved to the record.
 *
 * The rules are in services/clinicPhotos.ts; the storage in clinicPhotoStore.ts.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Camera, Check, ChevronRight, Contact, ImagePlus, Loader2, Scissors, Trash2, UserCheck, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Patient } from '../../../types';
import { patientFullName } from '../../../utils/patientName';
import { listWounds } from '../services/woundMonitorService';
import {
  addClinicPhoto, assignProblems, createSet, idPhotoOf, markIdPhoto, removeClinicPhoto, setPhotoNote,
  splitSetAt, takenTimeLabel, woundPhotosOf, type ClinicPhoto, type ClinicSet,
} from '../services/clinicPhotos';
import { assignClinicSet, deleteClinicSet, listClinicSets, rememberCapturing, saveClinicSet } from '../services/clinicPhotoStore';
import { ID_PHOTO_MAX_PX, readWoundPhoto } from '../services/readWoundPhoto';
import { StoredWoundImage } from './StoredWoundImage';
import { Modal } from './monitorUi';
import { useWoundPhotoConsent } from './WoundPhotoConsent';

const nowIso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A hidden camera / file input opened by a button. */
function useFilePicker(onFile: (f: File) => void, camera: boolean) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      {...(camera ? { capture: 'environment' as const } : {})}
      className="hidden"
      onChange={e => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) onFile(f);
      }}
    />
  );
  return { input, open: () => ref.current?.click() };
}

// ════════════════════════════════════════════════════════════════════════════
// At the bedside
// ════════════════════════════════════════════════════════════════════════════

export const ClinicCaptureSheet: React.FC<{
  /** Carry on with this set (after a reload, or "add to the last patient"). */
  continueSetId?: string | null;
  onClose: () => void;
}> = ({ continueSetId, onClose }) => {
  const [set, setSet] = useState<ClinicSet | null>(null);
  const setRef = useRef<ClinicSet | null>(null);
  // Sets already finished this session (or waiting from earlier): only counted.
  const [earlier, setEarlier] = useState<ClinicSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [reading, setReading] = useState<'id' | 'wound' | null>(null);
  const [storageProblem, setStorageProblem] = useState(false);

  useEffect(() => {
    let live = true;
    void listClinicSets().then(all => {
      if (!live) return;
      const cont = continueSetId ? all.find(s => s.id === continueSetId) : undefined;
      const current = cont ?? createSet(uid(), nowIso());
      setRef.current = current;
      setSet(current);
      setEarlier(all.filter(s => s.id !== current.id));
      rememberCapturing(current.id);
      setLoading(false);
    });
    return () => { live = false; };
  }, [continueSetId]);

  const commit = useCallback(async (next: ClinicSet) => {
    setRef.current = next;
    setSet(next);
    setStorageProblem(!(await saveClinicSet(next)));
  }, []);

  const addFile = async (file: File, isId: boolean) => {
    setReading(isId ? 'id' : 'wound');
    try {
      const photo = await readWoundPhoto(file, isId ? { maxPx: ID_PHOTO_MAX_PX, detectMarker: false } : undefined);
      const current = setRef.current ?? createSet(uid(), nowIso());
      await commit(addClinicPhoto(current, photo, isId, nowIso()));
    } catch (e: any) {
      toast.error(e?.message || 'Could not read the photograph.');
    } finally {
      setReading(null);
    }
  };

  const idCam = useFilePicker(f => { void addFile(f, true); }, true);
  const woundCam = useFilePicker(f => { void addFile(f, false); }, true);
  const woundUpload = useFilePicker(f => { void addFile(f, false); }, false);

  const nextPatient = () => {
    const s = setRef.current;
    if (!s || !s.photos.length) return;
    if (!idPhotoOf(s) && !window.confirm('This patient has no photo of their folder or name tag. Matching the photos to the patient later will rely on the wound photos alone. Go on to the next patient?')) return;
    const fresh = createSet(uid(), nowIso());
    setEarlier(e => [...e, s]);
    setRef.current = fresh;
    setSet(fresh);
    rememberCapturing(fresh.id);
  };

  const finish = () => {
    rememberCapturing(null);
    onClose();
  };

  const n = earlier.length + 1;
  const wounds = set ? woundPhotosOf(set) : [];
  const idPhoto = set ? idPhotoOf(set) : undefined;
  const waitingPhotos = earlier.reduce((t, s) => t + woundPhotosOf(s).length, 0);

  return (
    <Modal title="Clinic photos" onClose={finish} wide>
      {idCam.input}{woundCam.input}{woundUpload.input}
      {loading || !set ? (
        <div className="h-40 rounded-xl bg-gray-100 animate-pulse" />
      ) : (
        <div className="space-y-4" data-testid="clinic-capture">
          <p className="text-sm text-gray-600">
            Photograph now; identify and measure in the consulting room. Photos stay on this phone
            until you assign them to a patient.
          </p>

          <div className="flex items-center justify-between gap-2">
            <h4 className="text-base font-semibold text-gray-900" data-testid="clinic-patient-number">Patient {n}</h4>
            {earlier.length > 0 && (
              <span className="text-xs text-gray-500">
                {plural(earlier.length, 'earlier patient')} waiting ({plural(waitingPhotos, 'wound photo')})
              </span>
            )}
          </div>

          {set.photos.length === 0 && earlier.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const last = earlier[earlier.length - 1];
                setEarlier(earlier.slice(0, -1));
                setRef.current = last;
                setSet(last);
                rememberCapturing(last.id);
              }}
              data-testid="clinic-continue-last"
              className="text-sm text-teal-700 underline"
            >
              Still with patient {earlier.length}? Add to their photos instead
            </button>
          )}

          {storageProblem && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-2.5 text-sm flex gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              The last photo could not be kept on this phone (is the storage full?). Free some space and take it again.
            </div>
          )}

          {reading ? (
            <div className="w-full py-6 border-2 border-dashed border-teal-300 rounded-xl text-teal-700 flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-sm font-medium">{reading === 'id' ? 'Reading the folder photo…' : 'Reading the photo…'}</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={idCam.open}
                data-testid="clinic-take-id"
                className={`py-5 border-2 rounded-xl flex flex-col items-center gap-1.5 text-sm font-medium ${
                  idPhoto ? 'border-green-300 bg-green-50 text-green-800' : 'border-dashed border-indigo-300 text-indigo-700 hover:bg-indigo-50'
                }`}
              >
                {idPhoto ? <Check className="w-6 h-6" /> : <Contact className="w-6 h-6" />}
                {idPhoto ? 'Folder photo taken (retake)' : '1. Folder or name tag'}
              </button>
              <button
                type="button"
                onClick={woundCam.open}
                data-testid="clinic-take-wound"
                className="py-5 border-2 border-dashed border-teal-300 rounded-xl flex flex-col items-center gap-1.5 text-sm font-medium text-teal-700 hover:bg-teal-50"
              >
                <Camera className="w-6 h-6" />
                {wounds.length ? 'Another wound' : '2. Wound photo'}
              </button>
            </div>
          )}
          {!reading && (
            <div className="flex justify-between items-center text-xs">
              <span className="text-gray-500">Keep the green marker in frame for measuring later.</span>
              <button type="button" onClick={woundUpload.open} className="flex items-center gap-1 text-gray-600 hover:text-gray-800 underline">
                <ImagePlus className="w-3.5 h-3.5" /> Upload a wound photo
              </button>
            </div>
          )}

          {set.photos.length > 0 && (
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="clinic-current-photos">
              {set.photos.map(p => (
                <CapturedPhotoCard
                  key={p.id}
                  photo={p}
                  onNote={note => { const s = setRef.current; if (s) void commit(setPhotoNote(s, p.id, note, nowIso())); }}
                  onRemove={() => {
                    const s = setRef.current;
                    if (s && window.confirm(p.isIdPhoto ? 'Delete the folder photo?' : 'Delete this wound photo?')) void commit(removeClinicPhoto(s, p.id, nowIso()));
                  }}
                />
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2 pt-1 border-t">
            <button
              type="button"
              onClick={nextPatient}
              disabled={!set.photos.length || !!reading}
              data-testid="clinic-next-patient"
              className="flex-1 min-w-[10rem] mt-3 flex items-center justify-center gap-2 px-4 py-3 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold"
            >
              Next patient <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={finish}
              disabled={!!reading}
              data-testid="clinic-finish"
              className="flex-1 min-w-[10rem] mt-3 px-4 py-3 border rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Finish for now
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};

const CapturedPhotoCard: React.FC<{
  photo: ClinicPhoto;
  onNote: (note: string) => void;
  onRemove: () => void;
}> = ({ photo, onNote, onRemove }) => {
  // Typed locally and kept when the box is left, so each key press is not a write.
  const [note, setNote] = useState(photo.note);
  useEffect(() => { setNote(photo.note); }, [photo.note]);
  return (
    <li className="border rounded-lg overflow-hidden bg-white" data-testid={photo.isIdPhoto ? 'clinic-id-photo' : 'clinic-wound-photo'}>
      <div className="relative aspect-[4/3] bg-gray-100">
        <StoredWoundImage src={photo.dataUrl} alt={photo.isIdPhoto ? 'Folder or name tag' : 'Wound photo'} className="w-full h-full object-cover" loading="eager" />
        {photo.isIdPhoto && (
          <span className="absolute left-1.5 top-1.5 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-medium">Folder / name tag</span>
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label="Delete photo"
          className="absolute right-1.5 top-1.5 p-1 rounded-full bg-white/90 text-gray-700 hover:text-red-600 shadow"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {!photo.isIdPhoto && (
        <input
          value={note}
          onChange={e => setNote(e.target.value)}
          onBlur={() => { if (note !== photo.note) onNote(note); }}
          placeholder="Note (optional), e.g. left heel"
          aria-label="Note for this wound photo"
          className="w-full px-2 py-1.5 text-xs border-t outline-none focus:bg-teal-50"
        />
      )}
    </li>
  );
};

// ════════════════════════════════════════════════════════════════════════════
// In the consulting room
// ════════════════════════════════════════════════════════════════════════════

type WaitingStep =
  | { kind: 'list' }
  | { kind: 'pick'; setId: string }
  | { kind: 'confirm'; setId: string; patient: Patient }
  | { kind: 'done'; patient: Patient; moved: number; remaining: number };

function ageText(p: Patient): string {
  const dob = p.dateOfBirth ? new Date(p.dateOfBirth) : null;
  if (!dob || Number.isNaN(dob.getTime())) return '';
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  if (now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())) age--;
  return age >= 0 ? `${age} y` : '';
}

export const ClinicPhotosWaiting: React.FC<{
  onClose: () => void;
  /** The monitor's patient search (with "Register a new patient"). */
  renderPatientPicker: (props: { onClose: () => void; onPick: (p: Patient) => void }) => React.ReactNode;
  /** Go to the patient's batch to name and measure the photos. */
  onMeasure: (patient: Patient) => void;
}> = ({ onClose, renderPatientPicker, onMeasure }) => {
  const [sets, setSets] = useState<ClinicSet[] | null>(null);
  const [step, setStep] = useState<WaitingStep>({ kind: 'list' });

  const reload = useCallback(async () => { setSets(await listClinicSets()); }, []);
  useEffect(() => { void reload(); }, [reload]);

  const update = async (next: ClinicSet) => {
    setSets(list => list?.map(s => (s.id === next.id ? next : s)).filter(s => s.photos.length) ?? null);
    if (!(await saveClinicSet(next))) toast.error('Could not keep the change on this phone.');
  };

  const split = async (s: ClinicSet, photoId: string) => {
    const parts = splitSetAt(s, photoId, uid(), nowIso());
    if (!parts) return;
    const ok = (await saveClinicSet(parts[1])) && (await saveClinicSet(parts[0]));
    if (!ok) toast.error('Could not keep the change on this phone.');
    await reload();
  };

  const removeSet = async (s: ClinicSet) => {
    if (!window.confirm(`Delete these ${plural(s.photos.length, 'photo')} from this phone? This cannot be undone.`)) return;
    await deleteClinicSet(s.id);
    await reload();
  };

  if (step.kind === 'pick') {
    return <>{renderPatientPicker({
      onClose: () => setStep({ kind: 'list' }),
      onPick: patient => setStep({ kind: 'confirm', setId: step.setId, patient }),
    })}</>;
  }

  const confirmSet = step.kind === 'confirm' ? sets?.find(s => s.id === step.setId) : undefined;

  return (
    <Modal title="Clinic photos to identify" onClose={onClose} wide>
      {sets === null ? (
        <div className="h-40 rounded-xl bg-gray-100 animate-pulse" />
      ) : step.kind === 'confirm' && confirmSet ? (
        <AssignConfirm
          set={confirmSet}
          patient={step.patient}
          onBack={() => setStep({ kind: 'list' })}
          onChangePatient={() => setStep({ kind: 'pick', setId: confirmSet.id })}
          onAssigned={async moved => {
            const left = await listClinicSets();
            setSets(left);
            setStep({ kind: 'done', patient: step.patient, moved, remaining: left.length });
          }}
        />
      ) : step.kind === 'done' ? (
        <div className="space-y-4 text-center py-4" data-testid="clinic-assigned">
          <div className="w-12 h-12 mx-auto rounded-full bg-green-100 text-green-700 flex items-center justify-center">
            <UserCheck className="w-6 h-6" />
          </div>
          <p className="text-sm text-gray-800">
            The photos are now with <strong>{patientFullName(step.patient) || 'the patient'}</strong>
            {' '}({plural(step.moved, 'wound')} to name and measure).
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onMeasure(step.patient)}
              data-testid="clinic-measure-now"
              className="px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-semibold"
            >
              Name and measure now
            </button>
            {step.remaining > 0 ? (
              <button
                type="button"
                onClick={() => setStep({ kind: 'list' })}
                data-testid="clinic-next-set"
                className="px-4 py-2.5 border rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Identify the next patient ({step.remaining} left)
              </button>
            ) : (
              <button type="button" onClick={onClose} className="px-4 py-2.5 border rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50">
                Close
              </button>
            )}
          </div>
        </div>
      ) : !sets.length ? (
        <div className="py-8 text-center text-sm text-gray-500">No clinic photos are waiting on this phone.</div>
      ) : (
        <div className="space-y-4" data-testid="clinic-waiting">
          <p className="text-sm text-gray-600">
            One set per patient, in the order taken. Check the folder photo, then assign the set to
            the patient. Its wound photos join the patient's <strong>Measure several wounds</strong> list.
          </p>
          {sets.map((s, i) => (
            <WaitingSetCard
              key={s.id}
              n={i + 1}
              set={s}
              onAssign={() => setStep({ kind: 'pick', setId: s.id })}
              onDelete={() => { void removeSet(s); }}
              onChange={next => { void update(next); }}
              onSplit={photoId => { void split(s, photoId); }}
            />
          ))}
        </div>
      )}
    </Modal>
  );
};

const WaitingSetCard: React.FC<{
  n: number;
  set: ClinicSet;
  onAssign: () => void;
  onDelete: () => void;
  onChange: (next: ClinicSet) => void;
  onSplit: (photoId: string) => void;
}> = ({ n, set, onAssign, onDelete, onChange, onSplit }) => {
  const id = idPhotoOf(set);
  const wounds = woundPhotosOf(set);
  const problems = assignProblems(set);
  return (
    <section className="border rounded-xl p-3 space-y-3 bg-white" data-testid="clinic-set">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold text-gray-900">Patient {n}</h4>
        <span className="text-xs text-gray-500">{takenTimeLabel(set)} · {plural(wounds.length, 'wound photo')}</span>
      </div>
      {id ? (
        <div className="rounded-lg overflow-hidden border bg-gray-100">
          <StoredWoundImage src={id.dataUrl} alt="Folder or name tag" className="w-full max-h-64 object-contain" />
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-2.5 text-sm flex gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          No folder or name tag photo in this set. Identify the patient from the wound photos with care.
        </div>
      )}
      <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {set.photos.map((p, i) => (
          <li key={p.id} className="border rounded-lg overflow-hidden">
            <div className="relative aspect-[4/3] bg-gray-100">
              <StoredWoundImage src={p.dataUrl} alt={p.note || (p.isIdPhoto ? 'Folder or name tag' : 'Wound photo')} className="w-full h-full object-cover" />
              {p.isIdPhoto && (
                <span className="absolute left-1.5 top-1.5 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-medium">Folder / name tag</span>
              )}
            </div>
            {!p.isIdPhoto && (
              <input
                defaultValue={p.note}
                onBlur={e => { if (e.target.value !== p.note) onChange(setPhotoNote(set, p.id, e.target.value, nowIso())); }}
                placeholder="Note (optional)"
                aria-label="Note for this wound photo"
                className="w-full px-2 py-1.5 text-xs border-t outline-none focus:bg-teal-50"
              />
            )}
            <div className="flex flex-wrap gap-x-2 gap-y-1 px-2 py-1.5 border-t text-[11px]">
              <button type="button" onClick={() => onChange(markIdPhoto(set, p.id, !p.isIdPhoto, nowIso()))} className="text-indigo-700 hover:underline">
                {p.isIdPhoto ? 'Not the folder' : 'Is the folder'}
              </button>
              {i > 0 && (
                <button type="button" onClick={() => onSplit(p.id)} className="text-gray-600 hover:underline flex items-center gap-0.5" title="This photo and the ones after it are another patient">
                  <Scissors className="w-3 h-3" /> New patient from here
                </button>
              )}
              <button
                type="button"
                onClick={() => { if (window.confirm('Delete this photo?')) onChange(removeClinicPhoto(set, p.id, nowIso())); }}
                className="text-red-600 hover:underline"
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {problems.length > 0 && <p className="text-xs text-amber-700">{problems.join(' ')}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAssign}
          disabled={problems.length > 0}
          data-testid="clinic-assign"
          className="flex-1 min-w-[10rem] flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold"
        >
          <UserCheck className="w-4 h-4" /> Assign to a patient
        </button>
        <button type="button" onClick={onDelete} className="px-3 py-2.5 border rounded-lg text-sm text-red-600 hover:bg-red-50 flex items-center gap-1.5">
          <Trash2 className="w-4 h-4" /> Delete set
        </button>
      </div>
    </section>
  );
};

const AssignConfirm: React.FC<{
  set: ClinicSet;
  patient: Patient;
  onBack: () => void;
  onChangePatient: () => void;
  onAssigned: (moved: number) => void;
}> = ({ set, patient, onBack, onChangePatient, onAssigned }) => {
  const [matches, setMatches] = useState(false);
  const [busy, setBusy] = useState(false);
  const consent = useWoundPhotoConsent(patient.id);
  const id = idPhotoOf(set);
  const wounds = woundPhotosOf(set);
  const name = patientFullName(patient) || 'Patient';
  const details = [patient.hospitalNumber, ageText(patient), patient.gender === 'male' ? 'Male' : patient.gender === 'female' ? 'Female' : '']
    .filter(Boolean).join(' · ');

  const assign = () => {
    consent.ensure(() => {
      void (async () => {
        setBusy(true);
        try {
          const count = (await listWounds(patient.id)).length;
          await assignClinicSet(set.id, patient.id, count);
          onAssigned(wounds.length);
        } catch (e: any) {
          toast.error(e?.message || 'Could not move the photos.');
        } finally {
          setBusy(false);
        }
      })();
    });
  };

  return (
    <div className="space-y-4" data-testid="clinic-confirm">
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="w-4 h-4" /> All clinic photos
      </button>
      <div className="grid sm:grid-cols-2 gap-3 items-start">
        <div className="rounded-lg overflow-hidden border bg-gray-100">
          {id ? (
            <StoredWoundImage src={id.dataUrl} alt="Folder or name tag" className="w-full max-h-72 object-contain" />
          ) : (
            <div className="p-4 text-sm text-amber-900 bg-amber-50 flex gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              No folder or name tag photo in this set.
            </div>
          )}
        </div>
        <div className="space-y-2">
          <div className="text-xs uppercase tracking-wide text-gray-500">Assign to</div>
          <div className="text-lg font-semibold text-gray-900" data-testid="clinic-confirm-name">{name}</div>
          {details && <div className="text-sm text-gray-600">{details}</div>}
          <button type="button" onClick={onChangePatient} className="text-sm text-teal-700 underline">Choose another patient</button>
          <div className="text-sm text-gray-600 pt-1">{plural(wounds.length, 'wound photo')} will move to this patient.</div>
        </div>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
        {wounds.map(p => (
          <div key={p.id} className="relative aspect-square rounded overflow-hidden bg-gray-100">
            <StoredWoundImage src={p.dataUrl} alt={p.note || 'Wound photo'} className="w-full h-full object-cover" />
            {p.note && <span className="absolute inset-x-0 bottom-0 bg-black/55 text-white text-[10px] px-1 truncate">{p.note}</span>}
          </div>
        ))}
      </div>
      <label className="flex items-start gap-2 text-sm text-gray-800 bg-gray-50 border rounded-lg p-3">
        <input
          type="checkbox"
          checked={matches}
          onChange={e => setMatches(e.target.checked)}
          data-testid="clinic-confirm-match"
          className="mt-0.5 w-4 h-4"
        />
        <span>
          {id
            ? <>The name and number on the folder photo match <strong>{name}</strong>.</>
            : <>I am sure these wound photos are of <strong>{name}</strong>.</>}
        </span>
      </label>
      <button
        type="button"
        onClick={assign}
        disabled={!matches || busy}
        data-testid="clinic-confirm-assign"
        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
        Move {plural(wounds.length, 'photo')} to {name}
      </button>
      {consent.sheet}
    </div>
  );
};
