/**
 * The treatment plan's sections (owner request 19 Dec 2026), in order:
 * diagnosis, investigations, nursing care, risk assessment and monitoring,
 * nutrition, prescriptions, wound care, physiotherapy, planned procedures.
 * Used on the New treatment plan page and in the plan's "Edit sections" sheet.
 */
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { differenceInYears } from 'date-fns';
import { Plus, Trash2 } from 'lucide-react';
import { db } from '../../../../database';
import type { Patient } from '../../../../types';
import { useAuth } from '../../../../contexts/AuthContext';
import { Sheet } from '../../../../components/motion';
import PrescribeForm from '../../../medications/components/PrescribeForm';
import { canPrescribe } from '../../../medications/prescribe';
import { lineText, patientLines } from '../../../medications/lines';
import { categoryLabel, categoryOfDrug } from '../../../../data/prescribingCatalogue';
import { calculateNutrition, sexOrNull } from '../../../calculators/engine/calculationEngine';
import {
  CARE_PLAN_LISTS_CONFIRMED, CLEANSING, DEBRIDEMENT_METHODS, DEBRIDEMENT_WHEN, DRESSINGS, DRESSING_EVERY, MONITORING_OPTIONS, NURSING_OPTIONS,
  NUTRITION_DIETS, NUTRITION_RISK_LEVELS, NUTRITION_ROUTES, PROCEDURE_GROUPS, PROCEDURE_WHEN, WHO_DRESSES_OPTIONS, WOUND_PHASES, WOUND_SCALES, WOUND_SIDES,
  investigationOptions, nutritionMonitoringLines, physioOptions, riskOptions, type PlanOption,
} from '../catalogues';
import { everyLabel } from '../frequency';
import type { CarePlan, PlanDiagnosis, PlanProcedure, PlanWound } from '../types';
import { IcdPicker } from './IcdPicker';
import { ScheduledList } from './ScheduledList';
import { asOptions, btnCls, Chip, Field, inputCls, SectionCard, Select } from './ui';

interface Props {
  patient: Patient;
  value: CarePlan;
  onChange: (next: CarePlan) => void;
  newId: () => string;
}

const primaryDressings = DRESSINGS.filter(d => !/coban|bandage|secondary/i.test(`${d.id} ${d.label}`));
const secondaryDressings = DRESSINGS.filter(d => /coban|bandage|secondary/i.test(`${d.id} ${d.label}`));

export default function CarePlanEditor({ patient, value: cp, onChange, newId }: Props) {
  const set = <K extends keyof CarePlan>(k: K, v: CarePlan[K]) => onChange({ ...cp, [k]: v });
  const investigations: PlanOption[] = useMemo(
    () => investigationOptions().flatMap(c => c.groups.flatMap(g => g.options.map(o => ({ ...o, group: `${c.label} — ${g.label}` })))),
    [],
  );
  const risks = useMemo(() => riskOptions(patient.dateOfBirth), [patient.dateOfBirth]);
  const physio = useMemo(() => physioOptions(), []);

  return (
    <div className="space-y-4" data-testid="cp-editor">
      {!CARE_PLAN_LISTS_CONFIRMED && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          The nursing, monitoring and therapy lists and their suggested frequencies are a draft awaiting clinical sign-off. Every line stays editable.
        </p>
      )}
      <Diagnoses value={cp.diagnoses} onChange={v => set('diagnoses', v)} newId={newId} />
      <SectionCard title="Investigations" hint="Choose each test and how often it is done (once, daily, twice weekly, weekly…)." count={cp.investigations.length}>
        <ScheduledList name="Investigations" lines={cp.investigations} options={investigations} onChange={v => set('investigations', v)} newId={newId} testId="cp-inv" defaultEvery="once" />
      </SectionCard>
      <SectionCard title="Nursing care" count={cp.nursing.length}>
        <ScheduledList name="Nursing care" lines={cp.nursing} options={NURSING_OPTIONS} onChange={v => set('nursing', v)} newId={newId} testId="cp-nursing" />
      </SectionCard>
      <SectionCard title="Risk assessment" hint="The tools suited to the patient's age come first; each is repeated as often as set here." count={cp.risks.length}>
        <ScheduledList name="Risk assessment" lines={cp.risks} options={risks} onChange={v => set('risks', v)} newId={newId} testId="cp-risks" />
      </SectionCard>
      <SectionCard title="Monitoring" count={cp.monitoring.length}>
        <ScheduledList name="Monitoring" lines={cp.monitoring} options={MONITORING_OPTIONS} onChange={v => set('monitoring', v)} newId={newId} testId="cp-monitoring" />
      </SectionCard>
      <Nutrition patient={patient} value={cp.nutrition} onChange={v => set('nutrition', v)} newId={newId} />
      <Medicines patient={patient} value={cp.medicines} onChange={v => set('medicines', v)} />
      <Wounds value={cp.wounds} onChange={v => set('wounds', v)} newId={newId} />
      <SectionCard title="Physiotherapy" count={cp.physio.length}>
        <ScheduledList name="Physiotherapy" lines={cp.physio} options={physio} onChange={v => set('physio', v)} newId={newId} testId="cp-physio" defaultEvery="twice_daily" />
      </SectionCard>
      <Procedures value={cp.procedures} onChange={v => set('procedures', v)} newId={newId} />
    </div>
  );
}

// ── Diagnosis ──────────────────────────────────────────────────────────────

function Diagnoses({ value, onChange, newId }: { value: PlanDiagnosis[]; onChange: (v: PlanDiagnosis[]) => void; newId: () => string }) {
  const set = (id: string, patch: Partial<PlanDiagnosis>) => onChange(value.map(d => (d.id === id ? { ...d, ...patch } : d)));
  const makePrimary = (id: string) => onChange(value.map(d => ({ ...d, kind: d.id === id ? 'primary' : 'secondary' })));
  return (
    <SectionCard title="Diagnosis" hint="From ICD-10 (search by words or code); add a comment to each. The first is the primary diagnosis unless you choose another." count={value.length} testId="cp-diagnoses">
      {value.map(d => (
        <div key={d.id} className="rounded-lg border border-gray-200 p-2" data-testid="cp-diagnosis">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-sm">
              {d.code && <span className="mr-1.5 font-mono text-xs font-semibold text-primary-700">{d.code}</span>}
              <span className="font-medium text-gray-900">{d.title}</span>
              {d.kind === 'primary' && <span className="ml-1.5 rounded-full bg-primary-100 px-2 py-0.5 text-[11px] text-primary-800">Primary</span>}
            </p>
            <span className="flex gap-1">
              {d.kind !== 'primary' && <button type="button" className={btnCls} onClick={() => makePrimary(d.id)}>Make primary</button>}
              <button type="button" className={btnCls} aria-label={`Remove ${d.title}`} onClick={() => onChange(value.filter(x => x.id !== d.id))}><Trash2 className="h-3.5 w-3.5" /></button>
            </span>
          </div>
          <Field label="Comment" className="mt-1.5">
            <input className={inputCls} aria-label={`${d.title}: comment`} maxLength={500} value={d.comment ?? ''} placeholder="e.g. left, stage, since when, how it was confirmed"
              onChange={e => set(d.id, { comment: e.target.value || undefined })} data-testid="cp-diagnosis-comment" />
          </Field>
        </div>
      ))}
      <IcdPicker onPick={({ code, title }) => {
        if (code && value.some(d => d.code === code)) return;
        onChange([...value, { id: newId(), code, title, kind: value.some(d => d.kind === 'primary') ? 'secondary' : 'primary' }]);
      }} />
    </SectionCard>
  );
}

// ── Nutrition ──────────────────────────────────────────────────────────────

function Nutrition({ patient, value: n, onChange, newId }: { patient: Patient; value: CarePlan['nutrition']; onChange: (v: CarePlan['nutrition']) => void; newId: () => string }) {
  const vitals = useLiveQuery(async () => {
    const all = await db.vitalSigns.where('patientId').equals(patient.id).toArray();
    all.sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
    return all.find(v => v.weight && v.height) ?? null;
  }, [patient.id]);
  const targets = useMemo(() => {
    // No recorded sex: no figures (the energy equation differs by sex and is never guessed).
    const sex = sexOrNull(patient.gender);
    if (!vitals?.weight || !vitals?.height || !patient.dateOfBirth || !sex) return null;
    const ageYears = differenceInYears(new Date(), new Date(patient.dateOfBirth));
    return calculateNutrition({ weightKg: vitals.weight, heightCm: vitals.height, ageYears, sex });
  }, [vitals, patient.dateOfBirth, patient.gender]);
  const num = (s: string) => (s.trim() === '' ? undefined : Math.max(0, Math.round(Number(s))));

  return (
    <SectionCard title="Nutrition planning and monitoring" testId="cp-nutrition">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="Feeding route"><Select label="Feeding route" value={n.route ?? ''} options={asOptions(NUTRITION_ROUTES)} onChange={v => onChange({ ...n, route: v || undefined })} /></Field>
        <Field label="Diet"><Select label="Diet" value={n.diet ?? ''} options={asOptions(NUTRITION_DIETS)} onChange={v => onChange({ ...n, diet: v || undefined })} /></Field>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Field label="Energy (kcal a day)"><input type="number" min={0} className={inputCls} aria-label="Energy kcal a day" value={n.energyKcal ?? ''} onChange={e => onChange({ ...n, energyKcal: num(e.target.value) })} /></Field>
        <Field label="Protein (g a day)"><input type="number" min={0} className={inputCls} aria-label="Protein g a day" value={n.proteinG ?? ''} onChange={e => onChange({ ...n, proteinG: num(e.target.value) })} /></Field>
        <Field label="Fluid (ml a day)"><input type="number" min={0} className={inputCls} aria-label="Fluid ml a day" value={n.fluidMl ?? ''} onChange={e => onChange({ ...n, fluidMl: num(e.target.value) })} /></Field>
      </div>
      {targets ? (
        <button type="button" className={btnCls} data-testid="cp-nutrition-fill"
          onClick={() => onChange({ ...n, energyKcal: Math.round(targets.tdee), proteinG: Math.round(targets.proteinGramsPerDay), fluidMl: Math.round(targets.fluidMlPerDay) })}>
          Fill from the latest weight and height ({Math.round(targets.tdee)} kcal, {Math.round(targets.proteinGramsPerDay)} g protein, {Math.round(targets.fluidMlPerDay)} ml)
        </button>
      ) : <p className="text-xs text-gray-500">Record the weight and height to fill the targets from the calculator.</p>}
      <Field label="Supplements"><input className={inputCls} aria-label="Supplements" maxLength={500} value={n.supplements ?? ''} placeholder="e.g. oral nutrition supplement twice daily; zinc; vitamin C" onChange={e => onChange({ ...n, supplements: e.target.value || undefined })} /></Field>
      <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[16rem_auto]">
        <Field label="Nutrition risk (fills the monitoring below)">
          <Select label="Nutrition risk" value={n.riskLevel ?? ''} options={NUTRITION_RISK_LEVELS.map(r => ({ id: r.id, label: r.label }))} onChange={v => onChange({ ...n, riskLevel: (v || undefined) as CarePlan['nutrition']['riskLevel'] })} />
        </Field>
        <button type="button" className={btnCls} disabled={!n.riskLevel} data-testid="cp-nutrition-schedule"
          onClick={() => {
            if (!n.riskLevel) return;
            const fresh = nutritionMonitoringLines(n.riskLevel, newId).filter(l => !n.monitoring.some(m => m.key === l.key));
            onChange({ ...n, monitoring: [...n.monitoring, ...fresh] });
          }}>
          Add the monitoring schedule for this risk
        </button>
      </div>
      <ScheduledList name="Nutrition monitoring" lines={n.monitoring} options={[]} onChange={v => onChange({ ...n, monitoring: v })} newId={newId} testId="cp-nut-mon" />
      <Field label="Nutrition note"><input className={inputCls} aria-label="Nutrition note" maxLength={500} value={n.note ?? ''} onChange={e => onChange({ ...n, note: e.target.value || undefined })} /></Field>
    </SectionCard>
  );
}

// ── Prescriptions ──────────────────────────────────────────────────────────

function Medicines({ patient, value, onChange }: { patient: Patient; value: CarePlan['medicines']; onChange: (v: CarePlan['medicines']) => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState<null | Set<string>>(null);
  const rx = useLiveQuery(() => db.prescriptions.where('patientId').equals(patient.id).toArray(), [patient.id]);
  const lines = useMemo(() => patientLines(rx ?? [], new Date()), [rx]);
  const onPlan = new Set(value.map(m => m.key));
  const asPlan = (l: (typeof lines.active)[number]) => ({
    key: l.key, prescriptionId: l.prescription.id, name: l.med.name, category: l.med.category || categoryOfDrug(l.med.name) || undefined,
    text: `${lineText(l.med)}${l.med.duration ? `, for ${l.med.duration}` : ''}`,
  });
  const toggle = (l: (typeof lines.active)[number]) => onChange(onPlan.has(l.key) ? value.filter(m => m.key !== l.key) : [...value, asPlan(l)]);
  const groups = useMemo(() => {
    const g = new Map<string, typeof lines.active>();
    for (const l of lines.active) { const c = l.med.category || categoryOfDrug(l.med.name) || 'others'; g.set(c, [...(g.get(c) ?? []), l]); }
    return [...g.entries()].map(([c, ls]) => ({ c, label: categoryLabel(c) || 'Other medicines', ls })).sort((a, b) => a.label.localeCompare(b.label));
  }, [lines]);
  const stopped = value.filter(m => !lines.active.some(l => l.key === m.key));

  return (
    <SectionCard title="Prescriptions" count={value.length} testId="cp-medicines"
      hint="Prescribed through the normal prescription form (category → drug; route, dose and how often filled in and editable; allergy and dose checks). Tick the ones that belong to this plan: new ones are ticked for you.">
      {canPrescribe(user) ? (
        <button type="button" className={btnCls} data-testid="cp-prescribe" onClick={() => setOpen(new Set(lines.active.map(l => l.key)))}>
          <Plus className="h-3.5 w-3.5" /> Prescribe
        </button>
      ) : <p className="text-xs text-gray-500">Only a doctor can prescribe. Existing prescriptions can be ticked onto the plan.</p>}
      {rx && !lines.active.length && <p className="text-sm text-gray-600">No active prescriptions yet.</p>}
      {groups.map(g => (
        <div key={g.c} className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{g.label}</p>
          {g.ls.map(l => (
            <label key={l.key} className="flex items-start gap-2 rounded-md border border-gray-200 px-2 py-1.5 text-sm" data-testid="cp-med-line">
              <input type="checkbox" className="mt-0.5" checked={onPlan.has(l.key)} onChange={() => toggle(l)} aria-label={`${l.med.name} on this plan`} />
              <span>{lineText(l.med)}{l.med.duration ? `, for ${l.med.duration}` : ''}</span>
            </label>
          ))}
        </div>
      ))}
      {stopped.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          Stopped or course finished, still on the plan: {stopped.map(m => m.text).join('; ')}.
          <button type="button" className="ml-1 underline" onClick={() => onChange(value.filter(m => !stopped.includes(m)))}>Remove them</button>
        </div>
      )}
      <Sheet open={!!open} onClose={() => setOpen(null)} label="New prescription" size="3xl" scroll="content" closeOnBackdrop={false}>
        {() => (open ? (
          <PrescribeForm patient={patient} active={lines.active} note="Treatment plan."
            onCancel={() => setOpen(null)}
            onDone={async () => {
              // The new lines join the plan: those active now that were not before the form opened.
              const before = open;
              setOpen(null);
              const fresh = patientLines(await db.prescriptions.where('patientId').equals(patient.id).toArray(), new Date()).active.filter(l => !before.has(l.key) && !onPlan.has(l.key));
              if (fresh.length) onChange([...value, ...fresh.map(asPlan)]);
            }} />
        ) : null)}
      </Sheet>
    </SectionCard>
  );
}

// ── Wound care ─────────────────────────────────────────────────────────────

const SCALE_OF = (stage?: string) => WOUND_SCALES.find(s => (s.stages as readonly string[]).includes(stage ?? ''))?.id ?? 'npiap';

function Wounds({ value, onChange, newId }: { value: PlanWound[]; onChange: (v: PlanWound[]) => void; newId: () => string }) {
  const set = (id: string, patch: Partial<PlanWound>) => onChange(value.map(w => (w.id === id ? { ...w, ...patch } : w)));
  const add = () => onChange([...value, { id: newId(), site: '', primary: [], secondary: [], every: 'daily', debridement: [] }]);
  return (
    <SectionCard title="Wound care plan" count={value.length} testId="cp-wounds"
      hint="Add each wound or ulcer on its own: its site and side, stage, clinical phase, dressing agents, how often it is changed and any debridement. A patient with several pressure sores at different stages gets one entry for each.">
      {value.map((w, i) => <WoundCard key={w.id} n={i + 1} w={w} set={p => set(w.id, p)} remove={() => onChange(value.filter(x => x.id !== w.id))} newId={newId} />)}
      <button type="button" className={btnCls} onClick={add} data-testid="cp-wound-add"><Plus className="h-3.5 w-3.5" /> Add {value.length ? 'another wound' : 'a wound'}</button>
    </SectionCard>
  );
}

function WoundCard({ n, w, set, remove, newId }: { n: number; w: PlanWound; set: (p: Partial<PlanWound>) => void; remove: () => void; newId: () => string }) {
  const [scale, setScale] = useState<string>(SCALE_OF(w.stage));
  const stages = WOUND_SCALES.find(s => s.id === scale)!.stages;
  const toggle = (k: 'primary' | 'secondary', label: string) => set({ [k]: w[k].includes(label) ? w[k].filter(x => x !== label) : [...w[k], label] });
  const title = w.site ? `${w.site}${w.side ? ` (${w.side.toLowerCase()})` : ''}` : `Wound ${n}`;
  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3" data-testid="cp-wound">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900">{n}. {title}</p>
        <button type="button" className={btnCls} aria-label={`Remove ${title}`} onClick={remove}><Trash2 className="h-3.5 w-3.5" /></button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_10rem]">
        <Field label="Site"><input className={inputCls} aria-label={`Wound ${n}: site`} value={w.site} placeholder="e.g. sacrum, heel, lateral malleolus" onChange={e => set({ site: e.target.value })} data-testid="cp-wound-site" /></Field>
        <Field label="Side"><Select label={`Wound ${n}: side`} value={w.side ?? ''} options={asOptions(WOUND_SIDES)} onChange={v => set({ side: v || undefined })} /></Field>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[14rem_1fr]">
        <Field label="Scale"><Select label={`Wound ${n}: scale`} value={scale} placeholder={null} options={WOUND_SCALES.map(s => ({ id: s.id, label: s.label }))} onChange={v => { setScale(v); set({ stage: undefined }); }} /></Field>
        <Field label="Stage"><Select label={`Wound ${n}: stage`} value={w.stage ?? ''} options={asOptions(stages)} onChange={v => set({ stage: v || undefined })} testId="cp-wound-stage" /></Field>
      </div>
      <Field label="Clinical phase"><Select label={`Wound ${n}: clinical phase`} value={w.phase ?? ''} options={WOUND_PHASES} onChange={v => set({ phase: v || undefined })} testId="cp-wound-phase" /></Field>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Field label="Cleansing"><Select label={`Wound ${n}: cleansing`} value={w.cleansing ?? ''} options={CLEANSING.map(c => ({ id: c.label, label: c.label }))} onChange={v => set({ cleansing: v || undefined })} /></Field>
        <Field label="Change the dressing"><Select label={`Wound ${n}: how often`} value={w.every} placeholder={null} options={DRESSING_EVERY.map(e => ({ id: e, label: everyLabel(e) }))} onChange={v => set({ every: v as PlanWound['every'] })} /></Field>
        <Field label="Who dresses it"><Select label={`Wound ${n}: who dresses`} value={w.whoDresses ?? ''} options={WHO_DRESSES_OPTIONS.map(c => ({ id: c.label, label: c.label }))} onChange={v => set({ whoDresses: v || undefined })} /></Field>
      </div>
      <div>
        <p className="mb-1 text-[11px] font-medium text-gray-600">Primary dressing agents</p>
        <div className="flex flex-wrap gap-1.5">{primaryDressings.map(d => <Chip key={d.id} on={w.primary.includes(d.label)} onClick={() => toggle('primary', d.label)} testId="cp-wound-primary">{d.label}</Chip>)}</div>
      </div>
      {secondaryDressings.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-medium text-gray-600">Secondary dressing</p>
          <div className="flex flex-wrap gap-1.5">{secondaryDressings.map(d => <Chip key={d.id} on={w.secondary.includes(d.label)} onClick={() => toggle('secondary', d.label)}>{d.label}</Chip>)}</div>
        </div>
      )}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-gray-600">Debridement</p>
        {w.debridement.map(d => (
          <div key={d.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_12rem_1fr_auto]" data-testid="cp-wound-debridement">
            <Select label={`Wound ${n}: debridement method`} value={d.method} options={asOptions(DEBRIDEMENT_METHODS)} onChange={v => set({ debridement: w.debridement.map(x => (x.id === d.id ? { ...x, method: v } : x)) })} />
            <Select label={`Wound ${n}: debridement when`} value={d.when} placeholder={null} options={asOptions(DEBRIDEMENT_WHEN)} onChange={v => set({ debridement: w.debridement.map(x => (x.id === d.id ? { ...x, when: v } : x)) })} />
            <input className={inputCls} aria-label={`Wound ${n}: debridement note`} placeholder="Note" value={d.note ?? ''} onChange={e => set({ debridement: w.debridement.map(x => (x.id === d.id ? { ...x, note: e.target.value || undefined } : x)) })} />
            <button type="button" className={btnCls} aria-label="Remove debridement" onClick={() => set({ debridement: w.debridement.filter(x => x.id !== d.id) })}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
        <button type="button" className={btnCls} data-testid="cp-wound-debride-add" onClick={() => set({ debridement: [...w.debridement, { id: newId(), method: '', when: DEBRIDEMENT_WHEN[0] }] })}>
          <Plus className="h-3.5 w-3.5" /> Add debridement
        </button>
      </div>
      <Field label="Note"><input className={inputCls} aria-label={`Wound ${n}: note`} maxLength={500} value={w.note ?? ''} onChange={e => set({ note: e.target.value || undefined })} /></Field>
    </div>
  );
}

// ── Planned procedures ─────────────────────────────────────────────────────

function Procedures({ value, onChange, newId }: { value: PlanProcedure[]; onChange: (v: PlanProcedure[]) => void; newId: () => string }) {
  const groups = useMemo(() => PROCEDURE_GROUPS(), []);
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const pool = cat ? groups.find(g => g.id === cat)?.procedures ?? [] : groups.flatMap(g => g.procedures);
    return words.length || cat ? pool.filter(p => words.every(w => p.name.toLowerCase().includes(w))).slice(0, 60) : [];
  }, [groups, cat, q]);
  const add = (procedureId: string, name: string) => onChange([...value, { id: newId(), procedureId, name, timing: PROCEDURE_WHEN[PROCEDURE_WHEN.length - 1].id }]);
  const set = (id: string, patch: Partial<PlanProcedure>) => onChange(value.map(p => (p.id === id ? { ...p, ...patch } : p)));
  return (
    <SectionCard title="Planned procedures" count={value.length} testId="cp-procedures" hint="Each procedure with when it is needed, and a target date if there is one.">
      {value.map(p => (
        <div key={p.id} className="rounded-lg border border-gray-200 p-2" data-testid="cp-procedure">
          <div className="mb-1.5 flex items-start justify-between gap-2">
            <p className="text-sm font-medium text-gray-900">{p.name}</p>
            <button type="button" className={btnCls} aria-label={`Remove ${p.name}`} onClick={() => onChange(value.filter(x => x.id !== p.id))}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_10rem_1fr]">
            <Field label="When"><Select label={`${p.name}: when`} value={p.timing} placeholder={null} options={PROCEDURE_WHEN} onChange={v => set(p.id, { timing: v })} /></Field>
            <Field label="Target date"><input type="date" className={inputCls} aria-label={`${p.name}: target date`} value={p.date ?? ''} onChange={e => set(p.id, { date: e.target.value || undefined })} /></Field>
            <Field label="Note"><input className={inputCls} aria-label={`${p.name}: note`} maxLength={500} value={p.note ?? ''} onChange={e => set(p.id, { note: e.target.value || undefined })} /></Field>
          </div>
        </div>
      ))}
      <div className="rounded-lg border border-dashed border-gray-300 p-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[14rem_1fr]">
          <Select label="Procedure category" value={cat} placeholder="All categories" options={groups.map(g => ({ id: g.id, label: g.label }))} onChange={setCat} />
          <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder="Search procedures or type one…" aria-label="Search procedures" data-testid="cp-proc-search" />
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {list.map(p => (
            <button key={p.id} type="button" onClick={() => add(p.id, p.name)} data-testid="cp-proc-option"
              className="rounded-full border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-primary-400">+ {p.name}</button>
          ))}
          {q.trim() && <button type="button" className={btnCls} onClick={() => { add('', q.trim()); setQ(''); }}><Plus className="h-3.5 w-3.5" /> Add "{q.trim()}"</button>}
        </div>
      </div>
    </SectionCard>
  );
}
