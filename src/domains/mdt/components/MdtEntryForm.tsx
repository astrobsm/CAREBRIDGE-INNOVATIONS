/**
 * Record an MDT entry: TYPE it, or SCAN WITH CLAUDE (photographs of the MDT
 * doctor's note read into this same form). Nothing is saved until "Save MDT
 * entry"; the photographs are saved with the entry.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { Camera, Keyboard, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { aiFailureReason, AI_MAX_IMAGES } from '../../../services/aiProxy';
import { capturePhoto, type CapturedPhoto } from '../../photos/photoService';
import { messageOf } from '../../clinical/clerking/lifecycle';
import { emptyForm, formProblems, type MdtEntryForm as Form } from '../entry';
import { MDT_RX_ACTIONS, MDT_SETTINGS, MDT_SETTING_LABEL, MDT_SPECIALTIES, type MdtAdvice, type MdtEntry, type MdtPrescriptionLine } from '../records';
import { saveMdtEntry, scanMdtNote } from '../service';

const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';
const label = 'block text-xs font-medium text-gray-600 mb-0.5';
const toLocal = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : format(d, "yyyy-MM-dd'T'HH:mm"); };
let seq = 0;
const newId = (p: string) => `${p}_${Date.now().toString(36)}_${++seq}`;

interface Props {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  onSaved: (e: MdtEntry) => void;
  onCancel: () => void;
}

function AdviceList({ title, items, onChange, placeholder }: { title: string; items: MdtAdvice[]; onChange: (x: MdtAdvice[]) => void; placeholder: string }) {
  return (
    <div className="space-y-1.5">
      <p className={label}>{title}</p>
      {items.map((a, i) => (
        <div key={a.id} className="flex gap-1.5 items-start">
          <input className={`${field} ${a.unreadable ? 'border-amber-400 bg-amber-50' : ''}`} value={a.text} placeholder={placeholder}
            aria-label={`${title} ${i + 1}`} onChange={e => onChange(items.map(x => (x.id === a.id ? { ...x, text: e.target.value, unreadable: false } : x)))} />
          <button type="button" className="p-1.5 text-gray-400 hover:text-red-600" aria-label="Remove" onClick={() => onChange(items.filter(x => x.id !== a.id))}><Trash2 size={16} /></button>
        </div>
      ))}
      <button type="button" className="text-xs text-cyan-800 inline-flex items-center gap-1" onClick={() => onChange([...items, { id: newId('adv'), text: '' }])}><Plus size={14} /> Add</button>
    </div>
  );
}

export default function MdtEntryForm({ patientId, hospitalId, admissionId, onSaved, onCancel }: Props) {
  const { user } = useAuth();
  const [mode, setMode] = useState<'type' | 'scan' | null>(null);
  const [f, setF] = useState<Form>(() => ({ ...emptyForm(), admissionId }));
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Form>) => setF(x => ({ ...x, ...patch }));
  const setRx = (id: string, patch: Partial<MdtPrescriptionLine>) => set({ prescriptions: f.prescriptions.map(p => (p.id === id ? { ...p, ...patch, unreadable: patch.drug !== undefined || patch.dose !== undefined || patch.frequency !== undefined ? false : p.unreadable } : p)) });

  const pick = async (files: FileList | null) => {
    const list = Array.from(files ?? []).slice(0, AI_MAX_IMAGES - photos.length);
    try {
      const got: CapturedPhoto[] = [];
      for (const file of list) got.push(await capturePhoto(file));
      setPhotos(p => [...p, ...got].slice(0, AI_MAX_IMAGES));
      setScanned(false);
    } catch (e) { toast.error(messageOf(e, 'The photo could not be read')); }
  };

  const read = async () => {
    if (!photos.length) return;
    setScanning(true); setScanError(null);
    try {
      const s = await scanMdtNote(photos.map(p => p.dataUrl));
      setScanned(true);
      setUnreadable(s.unreadable);
      setF(x => ({
        ...x, inputMode: 'scan',
        specialty: s.specialty ?? x.specialty, mdtDoctorName: s.mdtDoctorName ?? x.mdtDoctorName, mdtDoctorDesignation: s.mdtDoctorDesignation ?? x.mdtDoctorDesignation,
        reviewedAt: s.reviewedAt ?? x.reviewedAt, setting: s.setting ?? x.setting, reason: s.reason ?? x.reason, findings: s.findings ?? x.findings,
        impression: s.impression ?? x.impression, diagnoses: s.diagnoses.length ? s.diagnoses : x.diagnoses,
        recommendations: s.recommendations.length ? s.recommendations : x.recommendations, investigations: s.investigations.length ? s.investigations : x.investigations,
        prescriptions: s.prescriptions.length ? s.prescriptions : x.prescriptions, followUp: s.followUp ?? x.followUp,
      }));
      if (!s.recommendations.length && !s.prescriptions.length && !s.findings && !s.impression) setScanError('Claude found nothing it could read on these photos. Retake them closer and in good light, or type the entry.');
    } catch (e) {
      setScanError(aiFailureReason(e));
    } finally { setScanning(false); }
  };

  const save = async () => {
    if (!user) { toast.error('Sign in to save'); return; }
    const problems = formProblems(f);
    if (problems.length) { setError(problems.join(' · ')); return; }
    setSaving(true); setError(null);
    try {
      const e = await saveMdtEntry({ ...f, inputMode: mode === 'scan' ? 'scan' : 'typed' }, user, { patientId, hospitalId, photos: mode === 'scan' ? photos : [], unreadable });
      toast.success(e.harmonisationStatus === 'pending' ? 'MDT entry saved. The medicines are waiting for a doctor to approve the harmonisation.' : 'MDT entry saved');
      onSaved(e);
    } catch (err) { setError(messageOf(err, 'The MDT entry could not be saved')); } finally { setSaving(false); }
  };

  if (!mode) {
    return (
      <div className="rounded-xl border bg-white p-4 space-y-3">
        <h3 className="font-semibold text-gray-900">New MDT entry</h3>
        <p className="text-sm text-gray-600">How do you want to record the MDT doctor's review?</p>
        <div className="grid sm:grid-cols-2 gap-2">
          <button type="button" className="rounded-lg border p-3 text-left hover:bg-gray-50" onClick={() => setMode('type')}>
            <p className="font-medium flex items-center gap-2"><Keyboard size={16} /> Type it</p>
            <p className="text-xs text-gray-500">Enter the review in the form.</p>
          </button>
          <button type="button" className="rounded-lg border p-3 text-left hover:bg-gray-50" onClick={() => setMode('scan')} data-testid="mdt-scan-mode">
            <p className="font-medium flex items-center gap-2"><Sparkles size={16} className="text-cyan-700" /> Scan with Claude</p>
            <p className="text-xs text-gray-500">Photograph the handwritten or printed note; Claude fills the form for you to check. Nothing is saved until you confirm.</p>
          </button>
        </div>
        <button type="button" className="text-sm text-gray-600" onClick={onCancel}>Cancel</button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border bg-white p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-900">New MDT entry · {mode === 'scan' ? 'scan with Claude' : 'typed'}</h3>
        <button type="button" className="text-sm text-gray-600" onClick={onCancel}>Cancel</button>
      </div>

      {mode === 'scan' && (
        <section className="rounded-lg border border-cyan-200 bg-cyan-50/40 p-3 space-y-2">
          <p className="text-sm text-gray-700">Photograph the MDT note (up to {AI_MAX_IMAGES} pages). Claude reads only what is written and marks what it cannot read; check every field before saving.</p>
          <div className="flex flex-wrap gap-2">
            {photos.map(p => (
              <div key={p.id} className="relative">
                <img src={p.thumbDataUrl} alt="MDT note page" className="h-20 w-16 object-cover rounded border" />
                <button type="button" className="absolute -top-1.5 -right-1.5 bg-white rounded-full border p-0.5" aria-label="Remove photo" onClick={() => { setPhotos(ps => ps.filter(x => x.id !== p.id)); setScanned(false); }}><Trash2 size={12} /></button>
              </div>
            ))}
            {photos.length < AI_MAX_IMAGES && (
              <label className="h-20 w-16 rounded border border-dashed flex flex-col items-center justify-center text-xs text-gray-500 cursor-pointer">
                <Camera size={18} /> Add
                <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={e => { void pick(e.target.files); e.target.value = ''; }} />
              </label>
            )}
          </div>
          <button type="button" className="btn btn-primary text-sm" disabled={!photos.length || scanning} onClick={() => void read()}>
            <Sparkles size={16} /> {scanning ? 'Claude is reading the note…' : scanned ? 'Read again' : 'Read with Claude'}
          </button>
          {scanError && <p className="text-sm text-red-700">{scanError}</p>}
          {scanned && (
            <p className="text-xs text-gray-600">Filled from the note. Fields Claude could not read are left blank or marked in amber{unreadable.length ? `: ${unreadable.join('; ')}` : ''}.</p>
          )}
        </section>
      )}

      <section className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="mdt-specialty">Specialty</label>
          <input id="mdt-specialty" className={field} list="mdt-specialties" value={f.specialty} onChange={e => set({ specialty: e.target.value })} />
          <datalist id="mdt-specialties">{MDT_SPECIALTIES.map(s => <option key={s} value={s} />)}</datalist>
        </div>
        <div>
          <label className={label} htmlFor="mdt-doctor">MDT doctor's name</label>
          <input id="mdt-doctor" className={field} value={f.mdtDoctorName} placeholder="Dr …" onChange={e => set({ mdtDoctorName: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="mdt-designation">Designation</label>
          <input id="mdt-designation" className={field} value={f.mdtDoctorDesignation} placeholder="Consultant, Senior Registrar…" onChange={e => set({ mdtDoctorDesignation: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={label} htmlFor="mdt-at">Date and time</label>
            <input id="mdt-at" type="datetime-local" className={field} value={toLocal(f.reviewedAt)} onChange={e => set({ reviewedAt: e.target.value ? new Date(e.target.value).toISOString() : '' })} />
          </div>
          <div>
            <label className={label} htmlFor="mdt-setting">Setting</label>
            <select id="mdt-setting" className={field} value={f.setting} onChange={e => set({ setting: e.target.value as Form['setting'] })}>
              {MDT_SETTINGS.map(s => <option key={s} value={s}>{MDT_SETTING_LABEL[s]}</option>)}
            </select>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <label className={label} htmlFor="mdt-reason">Reason for referral / question asked</label>
          <textarea id="mdt-reason" className={field} rows={2} value={f.reason} onChange={e => set({ reason: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="mdt-findings">Findings</label>
          <textarea id="mdt-findings" className={field} rows={3} value={f.findings} onChange={e => set({ findings: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="mdt-impression">Impression</label>
          <textarea id="mdt-impression" className={field} rows={2} value={f.impression} onChange={e => set({ impression: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="mdt-dx">Diagnoses (one per line)</label>
          <textarea id="mdt-dx" className={field} rows={2} value={f.diagnoses.join('\n')} onChange={e => set({ diagnoses: e.target.value.split('\n') })} />
        </div>
        <AdviceList title="Recommendations" items={f.recommendations} placeholder="e.g. Optimise BP before surgery" onChange={recommendations => set({ recommendations })} />
        <AdviceList title="Investigations advised" items={f.investigations} placeholder="e.g. Echocardiogram" onChange={investigations => set({ investigations })} />
      </section>

      <section className="space-y-2">
        <p className={label}>MDT prescription</p>
        <p className="text-xs text-gray-500">Each line is compared with the patient's current medicines; a doctor approves the harmonised list before anything changes.</p>
        {f.prescriptions.map((p, i) => (
          <div key={p.id} className={`rounded-lg border p-2 grid grid-cols-2 sm:grid-cols-7 gap-1.5 ${p.unreadable ? 'border-amber-400 bg-amber-50' : ''}`}>
            <select aria-label={`Line ${i + 1} action`} className={field} value={p.action} onChange={e => setRx(p.id, { action: e.target.value as MdtPrescriptionLine['action'] })}>
              {MDT_RX_ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <input aria-label={`Line ${i + 1} drug`} className={`${field} sm:col-span-2`} placeholder="Drug" value={p.drug} onChange={e => setRx(p.id, { drug: e.target.value })} />
            <input aria-label={`Line ${i + 1} dose`} className={field} placeholder="Dose" value={p.dose ?? ''} onChange={e => setRx(p.id, { dose: e.target.value })} />
            <input aria-label={`Line ${i + 1} route`} className={field} placeholder="Route" value={p.route ?? ''} onChange={e => setRx(p.id, { route: e.target.value })} />
            <input aria-label={`Line ${i + 1} frequency`} className={field} placeholder="Frequency" value={p.frequency ?? ''} onChange={e => setRx(p.id, { frequency: e.target.value })} />
            <input aria-label={`Line ${i + 1} duration`} className={field} placeholder="Duration" value={p.duration ?? ''} onChange={e => setRx(p.id, { duration: e.target.value })} />
            <input aria-label={`Line ${i + 1} indication`} className={`${field} col-span-2 sm:col-span-6`} placeholder="Indication / note" value={p.indication ?? ''} onChange={e => setRx(p.id, { indication: e.target.value })} />
            <button type="button" className="text-xs text-red-700 inline-flex items-center gap-1 justify-end" onClick={() => set({ prescriptions: f.prescriptions.filter(x => x.id !== p.id) })}><Trash2 size={14} /> Remove</button>
            {p.unreadable && <p className="col-span-2 sm:col-span-7 text-xs text-amber-800">Part of this line could not be read on the note: check it.</p>}
          </div>
        ))}
        <button type="button" className="text-xs text-cyan-800 inline-flex items-center gap-1" onClick={() => set({ prescriptions: [...f.prescriptions, { id: newId('rx'), action: 'start', drug: '' }] })}><Plus size={14} /> Add medicine</button>
      </section>

      <div>
        <label className={label} htmlFor="mdt-fu">Follow-up</label>
        <input id="mdt-fu" className={field} value={f.followUp} onChange={e => set({ followUp: e.target.value })} />
      </div>

      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={saving || (mode === 'scan' && !scanned && !f.mdtDoctorName)} onClick={() => void save()}>{saving ? 'Saving…' : 'Save MDT entry'}</button>
      </div>
    </div>
  );
}
