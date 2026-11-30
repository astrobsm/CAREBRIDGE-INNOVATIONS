/**
 * New prescription for one patient (the Medications tab). Category → drug
 * from the practice catalogue, or "All drugs in the database" (the BNF list
 * through MedicationTypeahead); the drug's usual doses, routes and frequencies
 * offered but free text allowed; quantity calculated and editable; several
 * medicines per prescription. Live safety checks (prescribe.prescribeSafety);
 * major / contraindicated flags need a tick each. The kidney note from the
 * patient's eGFR, as the Pharmacy page shows it. Doctors only.
 *
 * Content only: the host shows it in a Sheet.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import { AlertCircle, Plus, Save, Trash2, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { MedicationRoute, Patient } from '../../../types';
import MedicationTypeahead from '../../../components/pharmacy/MedicationTypeahead';
import { drugsInCategory, medicationCategories, PRESCRIPTION_ROUTES, type CatalogueDrug } from '../../../data/prescribingCatalogue';
import { getGFRForPatient, type GFRResult } from '../../../services/gfrCalculationService';
import { getDrugDosingRecommendation } from '../../../services/renalDosingService';
import { canSign } from '../../clinical/clerking/lifecycle';
import { actorOf } from '../../clinical/services/clerkingService';
import { loadMedContext, type MedContext } from '../../mdt/service';
import type { SafetyFlag } from '../../mdt/records';
import type { RxLine } from '../lines';
import { draftProblems, draftQuantity, emptyDraft, MIN_REASON, missingReasons, needsOverride, prescribeSafety, reasonOk, type DraftLine } from '../prescribe';
import { relatedReactionWarnings } from '../reactionAlerts';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import type { AdverseEvent } from '../../riskScores/records';
import { savePrescription } from '../service';

export const ALL_DRUGS = 'all_bnf';

interface Props {
  patient: Pick<Patient, 'id' | 'hospitalId' | 'registeredHospitalId' | 'allergies'>;
  active: RxLine[];
  initial?: DraftLine[];
  /** A dose change: the line withdrawn for it. */
  replaces?: { name: string; text: string };
  note?: string;
  onDone: () => void;
  onCancel: () => void;
}

interface Choices { doses: string[]; routes: string[]; frequency: string[]; maxDaily?: string; renalAdjust?: boolean }

const SEV_STYLE: Record<SafetyFlag['severity'], string> = {
  contraindicated: 'bg-red-50 border-red-300 text-red-900',
  major: 'bg-orange-50 border-orange-300 text-orange-900',
  caution: 'bg-amber-50 border-amber-200 text-amber-900',
  info: 'bg-sky-50 border-sky-200 text-sky-900',
};
const SEV_LABEL: Record<SafetyFlag['severity'], string> = { contraindicated: 'Contraindicated', major: 'Major', caution: 'Caution', info: 'Note' };

function LineEditor({ d, n, onChange, onRemove, gfr, allergies, events }: { d: DraftLine; n: number; onChange: (d: DraftLine) => void; onRemove?: () => void; gfr: GFRResult | null; allergies: string[]; events: AdverseEvent[] }) {
  // The moment a drug is picked: a reaction or allergy to it, or to a related medicine.
  const related = useMemo(() => (d.name ? relatedReactionWarnings(d.name, { allergies, events }) : []), [d.name, allergies, events]);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [search, setSearch] = useState(d.category === ALL_DRUGS ? d.name : '');
  const catalogue = useMemo(() => (d.category && d.category !== ALL_DRUGS ? drugsInCategory(d.category) : []), [d.category]);
  useEffect(() => {
    const hit = catalogue.find(x => x.name === d.name);
    if (hit) setChoices({ doses: hit.doses, routes: hit.routes, frequency: hit.frequency, maxDaily: hit.maxDaily, renalAdjust: hit.renalAdjust });
  }, [catalogue, d.name]);
  const set = (patch: Partial<DraftLine>) => {
    const next = { ...d, ...patch };
    onChange({ ...next, quantity: draftQuantity(next) });
  };
  const pickCatalogue = (drug?: CatalogueDrug) => {
    if (!drug) { set({ name: '', genericName: '' }); setChoices(null); return; }
    setChoices({ doses: drug.doses, routes: drug.routes, frequency: drug.frequency, maxDaily: drug.maxDaily, renalAdjust: drug.renalAdjust });
    set({ name: drug.name, genericName: drug.genericName, dosage: drug.doses[0] || '', route: (drug.routes[0] as MedicationRoute) || d.route, frequency: drug.frequency[0] || '' });
  };
  const renal = useMemo(() => {
    if (!gfr || !d.name || !(choices?.renalAdjust) || gfr.gfrCKDEPI >= 60) return null;
    try { return getDrugDosingRecommendation((d.genericName || d.name).toLowerCase().replace(/\s+/g, '_'), gfr.gfrCKDEPI); } catch { return null; }
  }, [gfr, d.name, d.genericName, choices?.renalAdjust]);
  const listId = (k: string) => `rx-${d.id}-${k}`;
  const routeOptions = [...new Set([...(choices?.routes ?? []), ...PRESCRIPTION_ROUTES.map(r => r.value)])];

  return (
    <div className="rounded-xl border border-gray-200 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-gray-900">Medicine {n + 1}{d.name ? `: ${d.name}` : ''}</p>
        {onRemove && <button type="button" onClick={onRemove} className="p-1.5 text-gray-400 hover:text-red-600" aria-label="Remove this medicine"><Trash2 size={16} /></button>}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="label text-xs" htmlFor={listId('cat')}>Category</label>
          <select id={listId('cat')} value={d.category} onChange={e => { setChoices(null); setSearch(''); onChange({ ...d, category: e.target.value, name: '', genericName: '' }); }} className="input text-sm">
            <option value="">Choose a category…</option>
            <option value={ALL_DRUGS}>All drugs in the database (search)</option>
            {medicationCategories.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('drug')}>Drug</label>
          {d.category === ALL_DRUGS ? (
            <MedicationTypeahead
              value={search}
              onChange={(med, custom) => {
                if (med) {
                  setSearch(med.name);
                  setChoices({ doses: med.doses, routes: med.routes, frequency: med.frequency, maxDaily: med.maxDaily, renalAdjust: med.renalAdjust });
                  set({ name: med.name, genericName: med.genericName, dosage: med.doses[0] || '', route: med.routes[0] || d.route, frequency: med.frequency[0] || '' });
                } else if (custom) { setSearch(custom); setChoices(null); set({ name: custom, genericName: '' }); }
                else { setSearch(''); setChoices(null); set({ name: '', genericName: '' }); }
              }}
              placeholder="Type a drug name…"
              showCategoryFilter={false}
            />
          ) : (
            <select id={listId('drug')} value={catalogue.some(x => x.name === d.name) ? d.name : ''} disabled={!d.category}
              onChange={e => pickCatalogue(catalogue.find(x => x.name === e.target.value))} className="input text-sm">
              <option value="">{d.category ? 'Choose the drug…' : 'Choose a category first'}</option>
              {catalogue.map(x => <option key={x.name} value={x.name}>{x.name}{x.genericName && x.genericName !== x.name ? ` (${x.genericName})` : ''}</option>)}
            </select>
          )}
          {!d.category && d.name && <p className="text-xs text-gray-600 mt-1">{d.name}</p>}
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('dose')}>Dose</label>
          <input id={listId('dose')} list={listId('doses')} value={d.dosage} onChange={e => set({ dosage: e.target.value })} className="input text-sm" placeholder="e.g. 500mg" />
          <datalist id={listId('doses')}>{(choices?.doses ?? []).map(x => <option key={x} value={x} />)}</datalist>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('route')}>Route</label>
          <select id={listId('route')} value={d.route} onChange={e => set({ route: e.target.value as MedicationRoute })} className="input text-sm">
            {routeOptions.map(r => <option key={r} value={r}>{PRESCRIPTION_ROUTES.find(x => x.value === r)?.label ?? r}</option>)}
          </select>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('freq')}>How often</label>
          <input id={listId('freq')} list={listId('freqs')} value={d.frequency} onChange={e => set({ frequency: e.target.value })} className="input text-sm" placeholder="e.g. 8 hourly" />
          <datalist id={listId('freqs')}>{(choices?.frequency ?? ['Once daily', '12 hourly', '8 hourly', '6 hourly', 'At night', 'When needed', 'Stat']).map(x => <option key={x} value={x} />)}</datalist>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('dur')}>Duration</label>
          <input id={listId('dur')} list={listId('durs')} value={d.duration} onChange={e => set({ duration: e.target.value })} className="input text-sm" placeholder="e.g. 5 days" />
          <datalist id={listId('durs')}>{['1 day', '3 days', '5 days', '7 days', '10 days', '14 days', '1 month', 'Stat'].map(x => <option key={x} value={x} />)}</datalist>
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('qty')}>Quantity{!d.quantityEdited && d.frequency && d.duration ? ' (calculated)' : ''}</label>
          <input id={listId('qty')} type="number" min={0} value={d.quantity || ''} onChange={e => onChange({ ...d, quantity: Number(e.target.value) || 0, quantityEdited: true })} className="input text-sm" />
        </div>
        <div>
          <label className="label text-xs" htmlFor={listId('ins')}>Instructions</label>
          <input id={listId('ins')} value={d.instructions || ''} onChange={e => set({ instructions: e.target.value })} className="input text-sm" placeholder="e.g. after food" />
        </div>
      </div>
      {related.map(w => (
        <p key={w.key} className={`text-sm rounded-lg px-3 py-2 border ${w.source === 'reported' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-red-50 border-red-200 text-red-800'}`}>⚠ {w.text}</p>
      ))}
      {choices?.maxDaily && <p className="text-xs text-gray-600">Maximum daily: {choices.maxDaily}</p>}
      {renal && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800">
          <p className="font-semibold">Kidney dosing (eGFR {gfr!.gfrCKDEPI.toFixed(0)}): {renal.recommendedDose}</p>
          {renal.warnings?.length > 0 && <p>{renal.warnings.join('; ')}</p>}
        </div>
      )}
    </div>
  );
}

export default function PrescribeForm({ patient, active, initial, replaces, note, onDone, onCancel }: Props) {
  const { user } = useAuth();
  const doctor = canSign(user ? actorOf(user) : null);
  const [drafts, setDrafts] = useState<DraftLine[]>(() => (initial?.length ? initial : [emptyDraft(uuidv4())]));
  const [notes, setNotes] = useState(note ?? '');
  // The typed reason for each warning prescribed through (flag id → reason).
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const events = useLiveQuery(() => db.adverseEvents.where('patientId').equals(patient.id).toArray(), [patient.id]) ?? [];
  const allergies = useMemo(() => patient.allergies ?? [], [patient.allergies]);
  const [ctx, setCtx] = useState<MedContext | null>(null);
  const [gfr, setGfr] = useState<GFRResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    loadMedContext(patient.id).then(c => { if (live) setCtx(c); }).catch(() => undefined);
    getGFRForPatient(patient.id).then(g => { if (live) setGfr(g); }).catch(() => undefined);
    return () => { live = false; };
  }, [patient.id]);

  const flags = useMemo(() => (ctx ? prescribeSafety(drafts, active, ctx.basis) : []), [drafts, active, ctx]);
  const missing = missingReasons(flags, reasons);
  const problems = [...draftProblems(drafts), ...(missing.length ? [`Type the reason for each warning you prescribe through (at least ${MIN_REASON} characters)`] : [])];

  const save = async () => {
    if (!user || !doctor) return;
    if (problems.length) { toast.error(problems[0]); return; }
    setBusy(true);
    try {
      await savePrescription({
        drafts, patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId || user.hospitalId || '',
        flags, reasons, notes, replaces,
      }, user);
      toast.success('Prescribed: it is with the pharmacy for dispensing');
      onDone();
    } catch (e) {
      console.error('Error prescribing:', e);
      toast.error(e instanceof Error ? e.message : 'The prescription could not be saved');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-4 sm:px-6 py-4 border-b border-gray-200 flex items-center justify-between flex-shrink-0">
        <h2 className="text-lg font-bold text-gray-900">{replaces ? `Change dose: ${replaces.name}` : 'New prescription'}</h2>
        <button type="button" onClick={onCancel} className="p-2 hover:bg-gray-100 rounded-lg" aria-label="Close"><X size={20} /></button>
      </div>
      <div className="px-4 sm:px-6 py-4 space-y-4 overflow-y-auto flex-1">
        {!doctor && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Only a doctor can prescribe.</p>}
        {replaces && <p className="text-sm text-sky-900 bg-sky-50 rounded-lg px-3 py-2">{replaces.text} was withdrawn (dose changed). Enter the new dose below.</p>}
        {ctx && ctx.basis.allergies.length > 0 && <p className="text-sm text-red-800"><AlertCircle size={14} className="inline mr-1" />Allergies: {ctx.basis.allergies.join(', ')}</p>}
        {gfr && (
          <p className={`text-sm rounded-lg px-3 py-2 border ${gfr.gfrCKDEPI < 30 ? 'bg-red-50 border-red-200 text-red-800' : gfr.gfrCKDEPI < 60 ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-green-50 border-green-200 text-green-800'}`}>
            Kidney function: eGFR {Math.round(gfr.gfrCKDEPI)} mL/min/1.73m² — {gfr.stageDescription}{gfr.gfrCKDEPI < 60 ? '. Doses may need adjusting.' : ''}
          </p>
        )}

        {drafts.map((d, n) => (
          <LineEditor key={d.id} d={d} n={n} gfr={gfr} allergies={allergies} events={events}
            onChange={x => setDrafts(ds => ds.map(y => (y.id === d.id ? x : y)))}
            onRemove={drafts.length > 1 ? () => setDrafts(ds => ds.filter(y => y.id !== d.id)) : undefined} />
        ))}
        <button type="button" onClick={() => setDrafts(ds => [...ds, emptyDraft(uuidv4(), ds[ds.length - 1]?.category === ALL_DRUGS ? ALL_DRUGS : '')])} className="btn btn-secondary text-sm">
          <Plus size={16} /> Add another medicine
        </button>

        {flags.length > 0 && (
          <section className="space-y-2" aria-label="Safety checks">
            <p className="text-sm font-semibold text-gray-900">Safety checks</p>
            {flags.map(f => (
              <div key={f.id} className={`rounded-lg border p-2 text-sm ${SEV_STYLE[f.severity]}`}>
                <p><span className="font-semibold">{SEV_LABEL[f.severity]}:</span> {f.message}</p>
                {f.action && <p className="text-xs mt-0.5">{f.action}</p>}
                {needsOverride(f) && (
                  <div className="mt-1">
                    <label className="text-xs font-medium" htmlFor={`why-${f.id}`}>Not refused: to prescribe anyway, type your reason (kept with the prescription and your name) *</label>
                    <input id={`why-${f.id}`} value={reasons[f.id] ?? ''} onChange={e => setReasons(r => ({ ...r, [f.id]: e.target.value }))}
                      className={`input text-sm mt-1 ${reasons[f.id] && !reasonOk(reasons[f.id]) ? 'border-red-400' : ''}`} placeholder={`At least ${MIN_REASON} characters`} />
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
        {!ctx && <p className="text-xs text-gray-500">Loading allergies, kidney function and current medicines for the safety checks…</p>}

        <div>
          <label className="label" htmlFor="rx-notes">Notes (optional)</label>
          <input id="rx-notes" value={notes} onChange={e => setNotes(e.target.value)} className="input" placeholder="For the pharmacy or the nurses" />
        </div>
      </div>
      <div className="px-4 sm:px-6 py-4 border-t border-gray-200 flex items-center justify-between gap-3 flex-shrink-0">
        <p className="text-xs text-gray-500 truncate">{problems[0] || `${drafts.length} medicine${drafts.length === 1 ? '' : 's'}`}</p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
          <button type="button" onClick={save} disabled={busy || !doctor || problems.length > 0} className="btn btn-primary"><Save size={18} /> Prescribe</button>
        </div>
      </div>
    </div>
  );
}
