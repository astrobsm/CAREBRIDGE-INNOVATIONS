/**
 * One quick prescription pack (Analgesics, Antibiotics, DVT prophylaxis) inside
 * the prescribe form. The rows come from packs/quickPacks.ts buildPack (pure,
 * tested); this panel holds the choices the prescriber makes here (pain level,
 * nil by mouth, infection type, Caprini band, bleeding risk, cancer surgery),
 * the ticks and the edits. NOTHING is ticked when it opens; suggested rows are
 * marked. A disabled row shows why. Ticking a row unticks any row it cannot go
 * with (one NSAID, one opioid, one prophylactic antibiotic, one anticoagulant).
 * "Add to prescription" hands the ticked rows, as edited, to the form.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertOctagon, AlertTriangle, Plus, Sparkles, X } from 'lucide-react';
import type { MedicationRoute } from '../../../types';
import { drugRecord, routeLabel } from '../../../data/dosing';
import {
  buildPack, capriniBand, GROUP_LABELS, guessCancer, guessGustilo3, guessInfection, guessLegProblem, guessMrsa, INFECTION_LABELS, toggleRow, VTE_BAND_LABELS,
  type InfectionType, type PackKind, type PackRow, type PainLevel, type SafetyAnswers, type VteBand,
} from '../packs/quickPacks';

export type RowEdit = Partial<Pick<PackRow, 'dose' | 'route' | 'frequency' | 'duration'>>;

interface Props {
  kind: PackKind;
  ageYears?: number | null;
  weightKg?: number | null;
  egfr?: number | null;
  answers: SafetyAnswers;
  /** The active admission's diagnosis text (infection type, Gustilo III, cancer, leg problems are guessed from it). */
  diagnosis: string;
  /** The Caprini score on the active admission, if any. */
  caprini?: number | null;
  hasAdmission: boolean;
  onAdd: (rows: Array<{ row: PackRow; edit: RowEdit }>) => void;
  onClose: () => void;
}

const PAIN: PainLevel[] = ['mild', 'moderate', 'severe'];

function Toggle({ id, label, checked, onChange, hint }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 text-sm">
      <input id={id} type="checkbox" className="h-4 w-4 mt-0.5" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>{label}{hint && <span className="block text-xs text-gray-500">{hint}</span>}</span>
    </label>
  );
}

export default function QuickPackPanel({ kind, ageYears, weightKg, egfr, answers, diagnosis, caprini, hasAdmission, onAdd, onClose }: Props) {
  const [pain, setPain] = useState<PainLevel>('moderate');
  const [nilByMouth, setNbm] = useState(false);
  const [infection, setInfection] = useState<InfectionType>(() => guessInfection(diagnosis));
  const [gustilo3, setGustilo3] = useState(() => guessGustilo3(diagnosis));
  const [mrsa, setMrsa] = useState(() => guessMrsa(diagnosis));
  const [band, setBand] = useState<VteBand | ''>(() => capriniBand(caprini) ?? '');
  const [bleedingRisk, setBleeding] = useState(() => answers.bleeding?.answer === 'yes');
  const [cancerSurgery, setCancer] = useState(() => guessCancer(diagnosis));
  const [legProblem, setLeg] = useState(() => guessLegProblem(diagnosis));
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});

  const pack = useMemo(() => buildPack(kind, {
    ageYears, weightKg, egfr, answers, nilByMouth, pain, infection, gustilo3, mrsa,
    vteBand: band || null, bleedingRisk, cancerSurgery, legProblem,
  }), [kind, ageYears, weightKg, egfr, answers, nilByMouth, pain, infection, gustilo3, mrsa, band, bleedingRisk, cancerSurgery, legProblem]);

  // A change of choices rebuilds the rows: drop ticks on rows now gone or disabled (the prescriber's edits are kept).
  useEffect(() => {
    setTicked(t => {
      const kept = [...t].filter(id => pack.rows.some(r => r.id === id && !r.disabled));
      return kept.length === t.size ? t : new Set(kept);
    });
  }, [pack]);

  const valueOf = (r: PackRow) => ({ ...r, ...edits[r.id] });
  const edit = (id: string, patch: RowEdit) => setEdits(e => ({ ...e, [id]: { ...e[id], ...patch } }));
  const chosen = pack.rows.filter(r => ticked.has(r.id));
  const panelId = `pack-${kind}`;

  return (
    <section className="rounded-xl border-2 border-sky-200 bg-sky-50/40 p-3 space-y-3" aria-label={`${pack.title} pack`} data-testid={panelId}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-gray-900">{pack.title}: quick pack</h3>
        <button type="button" onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg" aria-label={`Close the ${pack.title} pack`}><X size={18} /></button>
      </div>
      <p className="text-xs text-gray-600">Nothing is ticked: tick what you want. Rows marked Suggested fit this patient; every dose and field can be changed before adding.</p>
      {pack.using.length > 0 && <p className="text-xs text-gray-700"><span className="font-medium">Using:</span> {pack.using.join(' · ')}</p>}

      {/* The choices this pack reads. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {kind === 'analgesics' && (
          <fieldset className="sm:col-span-2">
            <legend className="text-xs font-medium text-gray-700 mb-1">Pain</legend>
            <div className="flex gap-2" role="radiogroup" aria-label="Pain level">
              {PAIN.map(p => (
                <button key={p} type="button" role="radio" aria-checked={pain === p} onClick={() => setPain(p)}
                  className={`px-3 py-1.5 rounded-lg border text-sm capitalize ${pain === p ? 'bg-sky-600 border-sky-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>{p}</button>
              ))}
            </div>
          </fieldset>
        )}
        {kind !== 'vte' && <Toggle id={`${panelId}-nbm`} label="Nil by mouth" hint="Injections instead of tablets" checked={nilByMouth} onChange={setNbm} />}
        {kind === 'antibiotics' && (
          <>
            <div className="sm:col-span-2">
              <label className="label text-xs" htmlFor={`${panelId}-inf`}>Infection {diagnosis ? '(guessed from the diagnosis — change it if wrong)' : ''}</label>
              <select id={`${panelId}-inf`} className="input text-sm" value={infection} onChange={e => setInfection(e.target.value as InfectionType)}>
                {(Object.keys(INFECTION_LABELS) as InfectionType[]).map(k => <option key={k} value={k}>{INFECTION_LABELS[k]}</option>)}
              </select>
            </div>
            {infection === 'open_fracture' && <Toggle id={`${panelId}-g3`} label="Gustilo III" hint="Adds gentamicin" checked={gustilo3} onChange={setGustilo3} />}
            {infection === 'necrotising' && <Toggle id={`${panelId}-mrsa`} label="MRSA suspected" hint="Adds vancomycin" checked={mrsa} onChange={setMrsa} />}
          </>
        )}
        {kind === 'vte' && (
          <>
            <div className="sm:col-span-2">
              <label className="label text-xs" htmlFor={`${panelId}-band`}>VTE risk {caprini != null ? `(Caprini ${caprini} on the admission)` : hasAdmission ? '(no Caprini score on the admission — choose)' : '(no active admission — choose)'}</label>
              <select id={`${panelId}-band`} className="input text-sm" value={band} onChange={e => setBand(e.target.value as VteBand | '')}>
                <option value="">Not scored</option>
                {(Object.keys(VTE_BAND_LABELS) as VteBand[]).map(b => <option key={b} value={b}>{VTE_BAND_LABELS[b]}</option>)}
              </select>
            </div>
            <Toggle id={`${panelId}-bleed`} label="Bleeding risk" hint="No anticoagulant; stockings still allowed" checked={bleedingRisk} onChange={setBleeding} />
            <Toggle id={`${panelId}-cancer`} label="Cancer surgery" hint="Anticoagulant for 28 days" checked={cancerSurgery} onChange={setCancer} />
            <Toggle id={`${panelId}-leg`} label="Ischaemic limb, grafted / flapped leg or severe oedema" hint="No stockings" checked={legProblem} onChange={setLeg} />
          </>
        )}
      </div>

      {pack.empty && <p className="text-sm rounded-lg px-3 py-2 border bg-white border-gray-300 text-gray-800" role="status">{pack.empty}</p>}

      <ul className="space-y-2">
        {pack.rows.map(r => {
          const v = valueOf(r);
          const on = ticked.has(r.id);
          const rec = r.kind === 'drug' ? drugRecord(r.name) : undefined;
          const routes = [...new Set([...(rec?.routes.map(x => x.route) ?? []), v.route])] as MedicationRoute[];
          const fid = (k: string) => `${panelId}-${r.id}-${k}`;
          return (
            <li key={r.id} data-row={r.id} data-disabled={r.disabled ? 'true' : 'false'}
              className={`rounded-lg border p-2.5 ${r.disabled ? 'bg-gray-50 border-gray-200 opacity-90' : on ? 'bg-white border-sky-400' : 'bg-white border-gray-200'}`}>
              <div className="flex items-start gap-2">
                <input id={fid('tick')} type="checkbox" className="h-5 w-5 mt-0.5 flex-shrink-0" checked={on} disabled={r.disabled}
                  onChange={() => setTicked(t => toggleRow(pack.rows, t, r.id))} aria-describedby={r.disabled ? fid('why') : undefined} />
                <label htmlFor={fid('tick')} className={`flex-1 text-sm ${r.disabled ? 'text-gray-500' : 'text-gray-900'}`}>
                  <span className="font-semibold">{r.label}</span>
                  {r.kind === 'drug' && <span className="text-gray-600"> · {v.dose || 'dose?'} {routeLabel(v.route).toLowerCase()} {v.frequency}{v.duration ? `, ${v.duration}` : ''}</span>}
                  {r.suggested && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-xs font-medium"><Sparkles size={11} /> Suggested</span>}
                  {r.group && GROUP_LABELS[r.group] && <span className="ml-2 text-xs text-gray-500">(choose {GROUP_LABELS[r.group]})</span>}
                  {r.suggested && r.why && <span className="block text-xs text-emerald-800">{r.why}</span>}
                  {r.note && <span className="block text-xs text-gray-600">{r.note}</span>}
                  {r.doseFrom === 'engine' && <span className="block text-xs text-gray-500">Dose from the dosing list for this patient.</span>}
                </label>
              </div>
              {r.disabled && (
                <div id={fid('why')} className="mt-1.5 rounded border border-red-300 bg-red-50 px-2 py-1 text-xs text-red-900">
                  {r.reasons.map(x => <p key={x} className="flex items-start gap-1"><AlertOctagon size={12} className="mt-0.5 flex-shrink-0" />{x}</p>)}
                </div>
              )}
              {!r.disabled && r.cautions.length > 0 && (
                <div className="mt-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">
                  {r.cautions.map(x => <p key={x} className="flex items-start gap-1"><AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />{x}</p>)}
                </div>
              )}
              {r.kind === 'drug' && !r.disabled && (
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="text-xs text-gray-600" htmlFor={fid('dose')}>Dose</label>
                    <input id={fid('dose')} className="input text-sm" value={v.dose} onChange={e => edit(r.id, { dose: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600" htmlFor={fid('route')}>Route</label>
                    <select id={fid('route')} className="input text-sm" value={v.route} onChange={e => edit(r.id, { route: e.target.value as MedicationRoute })}>
                      {routes.map(x => <option key={x} value={x}>{routeLabel(x)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-600" htmlFor={fid('freq')}>How often</label>
                    <input id={fid('freq')} className="input text-sm" value={v.frequency} onChange={e => edit(r.id, { frequency: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600" htmlFor={fid('dur')}>Duration</label>
                    <input id={fid('dur')} className="input text-sm" value={v.duration} onChange={e => edit(r.id, { duration: e.target.value })} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {pack.footer && <p className="text-sm font-medium rounded-lg px-3 py-2 border bg-amber-50 border-amber-200 text-amber-900">{pack.footer}</p>}

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-gray-600">{chosen.length ? `${chosen.length} ticked` : 'Nothing ticked'}</p>
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost text-sm" onClick={onClose}>Close</button>
          <button type="button" className="btn btn-primary text-sm" disabled={!chosen.length}
            onClick={() => onAdd(chosen.map(row => ({ row, edit: edits[row.id] ?? {} })))}>
            <Plus size={16} /> Add {chosen.length || ''} to prescription
          </button>
        </div>
      </div>
    </section>
  );
}
