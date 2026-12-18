/**
 * The management plan: problems, goals, interventions per discipline,
 * medicines, wound care, equipment, monitoring, red flags, contacts, IPC,
 * documentation, review / discharge; the age prompts (child, older adult)
 * with the admission risk tools; sickle cell and HIV.
 */
import { Plus, Trash2 } from 'lucide-react';
import { ITEM_TOOLS, type ItemToolId } from '../../admissions/risk/tools';
import ScoredToolPicker from '../../../components/clinical/ScoredToolPicker';
import { BRADEN_TOOL, totalAfterPick, type ScoredResult, type ToolAnswers } from '../../../components/clinical/scoredTools';
import { CLINICAL_FRAILTY_SCALE, PAIN_TOOLS, riskToolsFor, suggestedPainTool, type AgeProfile } from '../ageProfile';
import type { HivPlan, SickleCellPlan } from '../conditions';
import { missingRedFlags } from '../model';
import {
  ESCALATION_URGENCY_LABEL, TEAM_ROLE_LABEL, type EscalationRule, type HomeCareEnrolment, type HomeMedication,
  type ManagementPlan, type OlderAdultPlan, type PaediatricPlan, type TeamRole,
} from '../types';
import { Area, Lines, Num, Section, Select, Text, Toggle, btn } from './ui';
import CareTasksEditor from './CareTasksEditor';
import MedicinesEditor from './MedicinesEditor';
import ExercisesEditor from './ExercisesEditor';
import LabScheduleEditor from '../labs/LabScheduleEditor';

const URGENCY = (Object.keys(ESCALATION_URGENCY_LABEL) as EscalationRule['urgency'][]).map(id => ({ id, label: ESCALATION_URGENCY_LABEL[id] }));

export default function PlanEditor({ e, onChange, disabled, profile, onPrefill }: {
  e: HomeCareEnrolment; onChange: (plan: ManagementPlan) => void; disabled: boolean; profile: AgeProfile; onPrefill?: () => void;
}) {
  const p = e.plan;
  const set = (patch: Partial<ManagementPlan>) => onChange({ ...p, ...patch });
  const roles = [...new Set(e.team.map(m => m.role))] as TeamRole[];
  const interv = (role: TeamRole) => (p.interventions ?? []).filter(i => i.role === role).map(i => i.text).join('\n');
  const setInterv = (role: TeamRole, text: string) => set({
    interventions: [...(p.interventions ?? []).filter(i => i.role !== role), // Blank lines are kept while typing; the documents skip them.
    ...(text ? text.split('\n').map(t => ({ role, text: t })) : [])],
  });
  const meds = p.medications ?? [];
  const setMed = (i: number, patch: Partial<HomeMedication>) => set({ medications: meds.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const esc = p.escalation ?? [];
  const setEsc = (i: number, patch: Partial<EscalationRule>) => set({ escalation: esc.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const contacts = p.emergencyContacts ?? [];
  const missing = missingRedFlags(e, profile.group);
  const paed: PaediatricPlan = p.paediatric ?? {};
  const setPaed = (patch: Partial<PaediatricPlan>) => set({ paediatric: { ...paed, ...patch } });
  const old: OlderAdultPlan = p.older ?? {};
  const setOld = (patch: Partial<OlderAdultPlan>) => set({ older: { ...old, ...patch } });
  const sc: SickleCellPlan = p.conditions?.sickleCell ?? {};
  const setSc = (patch: Partial<SickleCellPlan>) => set({ conditions: { ...p.conditions, sickleCell: { ...sc, ...patch } } });
  const hiv: HivPlan = p.conditions?.hiv ?? {};
  const setHiv = (patch: Partial<HivPlan>) => set({ conditions: { ...p.conditions, hiv: { ...hiv, ...patch } } });
  const tools = riskToolsFor(profile);
  const ctx = { ageYears: profile.age?.years ?? null, ageMonths: profile.age?.months ?? null };

  const answerTool = (id: ItemToolId, answers: ToolAnswers, s: ScoredResult) => {
    set({ riskTools: { ...p.riskTools, [id]: { answers, score: s.score, complete: s.complete, band: s.band?.label, at: new Date().toISOString() } } });
  };

  return (
    <fieldset disabled={disabled} className="space-y-3" data-testid="hc-plan">
      {onPrefill && !disabled && <button type="button" className={btn} onClick={onPrefill}>Fill from the record (problems, allergies, medicines, next of kin)</button>}
      <Lines label="Problems / diagnoses" value={p.problems} onChange={v => set({ problems: v })} />
      <Lines label="Allergies" value={p.allergies} onChange={v => set({ allergies: v })} rows={2} />
      <Lines label="Goals of home care" value={p.goals} onChange={v => set({ goals: v })} placeholder="e.g. Wound healed by 6 weeks" />
      {roles.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Interventions by discipline</p>
          {roles.map(r => <Area key={r} label={TEAM_ROLE_LABEL[r]} value={interv(r)} onChange={t => setInterv(r, t)} rows={2} help="One per line." />)}
        </div>
      )}

      <MedicinesEditor e={e} tasks={p.careTasks ?? []} onChange={careTasks => set({ careTasks, careTasksChangedAt: new Date().toISOString() })} />
      {meds.length > 0 && (
      <div className="space-y-2" data-testid="hc-legacy-medicines">
        <p className="text-sm font-semibold">Medicines typed into the plan (older list)</p>
        <p className="text-xs text-gray-500">Kept as written. New medicines come from the prescriptions above.</p>
        {meds.map((m, i) => (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
            <div className="col-span-2"><Text label="Medicine" value={m.name} onChange={v => setMed(i, { name: v })} /></div>
            <Text label="Dose" value={m.dose} onChange={v => setMed(i, { dose: v })} />
            <Text label="How often" value={m.frequency} onChange={v => setMed(i, { frequency: v })} />
            <Text label="Given by" value={m.givenBy} onChange={v => setMed(i, { givenBy: v })} placeholder="self / family / nurse" />
            <button type="button" className={btn} aria-label="Remove medicine" onClick={() => set({ medications: meds.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
      )}

      <Area label="Wound care" value={p.woundCare} onChange={v => set({ woundCare: v })} placeholder="Site, cleaning, dressing, frequency, what to watch for" />
      <CareTasksEditor e={e} tasks={p.careTasks ?? []} onChange={careTasks => set({ careTasks, careTasksChangedAt: new Date().toISOString() })} />
      <ExercisesEditor e={e} tasks={p.careTasks ?? []} onChange={careTasks => set({ careTasks, careTasksChangedAt: new Date().toISOString() })} />
      <LabScheduleEditor e={e} items={p.labSchedule ?? []} onChange={labSchedule => set({ labSchedule })} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Lines label="Equipment" value={p.equipment} onChange={v => set({ equipment: v })} rows={2} />
        <Lines label="Consumables" value={p.consumables} onChange={v => set({ consumables: v })} rows={2} />
      </div>
      <Text label="Vital signs: how often" value={p.monitoring?.vitalsFrequency} onChange={v => set({ monitoring: { ...p.monitoring, vitalsFrequency: v } })} placeholder="Every visit" />
      <Lines label="Record at each visit" value={p.monitoring?.record} onChange={v => set({ monitoring: { ...p.monitoring, record: v } })} rows={3} />

      <div className="space-y-2" data-testid="hc-escalation">
        <p className="text-sm font-semibold">Red flags and what to do</p>
        {missing.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm">
            <p>{missing.length} red flag(s) suggested for this patient are not in the plan yet.</p>
            <button type="button" className={`${btn} mt-1`} onClick={() => set({ escalation: [...esc, ...missing] })}>Add them</button>
          </div>
        )}
        {esc.map((r, i) => (
          <div key={i} className="rounded-lg border border-gray-200 p-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Text label="Sign" value={r.sign} onChange={v => setEsc(i, { sign: v })} />
            <Text label="Action" value={r.action} onChange={v => setEsc(i, { action: v })} />
            <div className="flex gap-2 items-end">
              <div className="flex-1"><Select label="Urgency" value={r.urgency} options={URGENCY} onChange={v => setEsc(i, { urgency: v })} /></div>
              <button type="button" className={btn} aria-label="Remove red flag" onClick={() => set({ escalation: esc.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
            </div>
          </div>
        ))}
        <button type="button" className={btn} onClick={() => set({ escalation: [...esc, { sign: '', action: '', urgency: 'call_coordinator' }] })}><Plus size={16} className="inline" /> Red flag</button>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold">Emergency contacts</p>
        {contacts.map((c, i) => (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
            <Text label="Name" value={c.name} onChange={v => set({ emergencyContacts: contacts.map((x, j) => (j === i ? { ...x, name: v } : x)) })} />
            <Text label="Relationship" value={c.relationship} onChange={v => set({ emergencyContacts: contacts.map((x, j) => (j === i ? { ...x, relationship: v } : x)) })} />
            <Text label="Phone" inputMode="tel" value={c.phone} onChange={v => set({ emergencyContacts: contacts.map((x, j) => (j === i ? { ...x, phone: v } : x)) })} />
            <button type="button" className={btn} aria-label="Remove contact" onClick={() => set({ emergencyContacts: contacts.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" className={btn} onClick={() => set({ emergencyContacts: [...contacts, { name: '', phone: '' }] })}><Plus size={16} className="inline" /> Contact</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Text label="Nearest hospital" value={p.nearestFacility?.name} onChange={v => set({ nearestFacility: { ...p.nearestFacility, name: v } })} />
        <Text label="Its address" value={p.nearestFacility?.address} onChange={v => set({ nearestFacility: { ...p.nearestFacility, address: v } })} />
        <Text label="Its phone" inputMode="tel" value={p.nearestFacility?.phone} onChange={v => set({ nearestFacility: { ...p.nearestFacility, phone: v } })} />
      </div>
      <Lines label="Infection prevention" value={p.infectionPrevention} onChange={v => set({ infectionPrevention: v })} rows={3} />
      <Lines label="Documentation" value={p.documentation} onChange={v => set({ documentation: v })} rows={3} />
      <Area label="When to review the plan" value={p.reviewCriteria} onChange={v => set({ reviewCriteria: v })} rows={2} />
      <Area label="When home care ends (discharge criteria)" value={p.dischargeCriteria} onChange={v => set({ dischargeCriteria: v })} rows={2} />

      {profile.group === 'child' && (
        <Section title="Child: paediatric plan" tone="amber" open summary={profile.ageText}>
          <div className="grid grid-cols-2 gap-2">
            <Num label="Weight (kg)" value={paed.weightKg} onChange={v => setPaed({ weightKg: v })} />
            <Text label="Weighed on" type="date" value={paed.weighedOn} onChange={v => setPaed({ weighedOn: v })} />
          </div>
          <Text label="Re-weigh how often" value={paed.weightCheckFrequency} onChange={v => setPaed({ weightCheckFrequency: v })} placeholder="Weekly" />
          <Toggle checked={!!paed.weightBasedDoses} onChange={v => setPaed({ weightBasedDoses: v })}>Doses are weight-based (mg/kg) and re-checked at each weighing</Toggle>
          <Area label="Dosing notes" value={paed.dosingNotes} onChange={v => setPaed({ dosingNotes: v })} rows={2} />
          <Area label="Growth and feeding" value={paed.growthFeeding} onChange={v => setPaed({ growthFeeding: v })} rows={2} help="Link the nutrition plan in Diet." />
          <Area label="Development" value={paed.development} onChange={v => setPaed({ development: v })} rows={2} />
          <Area label="School" value={paed.school} onChange={v => setPaed({ school: v })} rows={2} />
          <Area label="Immunisations" value={paed.immunisations} onChange={v => setPaed({ immunisations: v })} rows={2} />
          <Select label={`Pain tool (suggested: ${suggestedPainTool(profile.age)})`} value={paed.painTool} options={PAIN_TOOLS.map(t => ({ id: t, label: t }))} onChange={v => setPaed({ painTool: v })} />
          <Text label="Parents / guardians with parental responsibility" value={paed.parentsGuardians} onChange={v => setPaed({ parentsGuardians: v })} />
          <Text label="Responsible adult present at every visit" value={paed.responsibleAdult} onChange={v => setPaed({ responsibleAdult: v })} />
        </Section>
      )}

      {profile.group === 'older' && (
        <Section title="Older adult: frailty, falls, skin, mind, medicines" tone="amber" open summary={profile.ageText}>
          <Select label="Clinical Frailty Scale" value={old.frailtyScore != null ? String(old.frailtyScore) : ''} options={CLINICAL_FRAILTY_SCALE.map(c => ({ id: String(c.score), label: `${c.score} — ${c.label}` }))} onChange={v => setOld({ frailtyScore: Number(v) })} />
          <Area label="Falls history" value={old.fallsHistory} onChange={v => setOld({ fallsHistory: v })} rows={2} />
          <ScoredToolPicker tool={BRADEN_TOOL} ctx={{ ...ctx, inpatient: false }} answers={old.bradenItems} legacyTotal={old.bradenScore} testId="hc-braden"
            intro="Pick each Braden subscale: the app adds the total and suggests the pressure-care plan."
            onChange={(answers, r) => setOld({ bradenItems: answers, bradenScore: totalAfterPick(answers, r, old.bradenScore) ?? undefined })} />
          <Area label="Pressure care" value={old.pressureCare} onChange={v => setOld({ pressureCare: v })} rows={2} />
          <Area label="Usual cognition (and what a change would look like — delirium watch)" value={old.cognition} onChange={v => setOld({ cognition: v })} rows={2} />
          <Area label="Concern about capacity to decide" value={old.capacityConcern} onChange={v => setOld({ capacityConcern: v })} rows={2} />
          <Area label="Continence" value={old.continence} onChange={v => setOld({ continence: v })} rows={2} />
          <Area label="Nutrition and hydration" value={old.nutritionHydration} onChange={v => setOld({ nutritionHydration: v })} rows={2} />
          <Area label="Medicines review" value={old.medicinesReview} onChange={v => setOld({ medicinesReview: v })} rows={2} />
          <Toggle checked={!!old.polypharmacy} onChange={v => setOld({ polypharmacy: v })}>Five or more regular medicines (polypharmacy)</Toggle>
          <Text label="Who gives medicines and keeps the medicines chart (MAR)" value={old.marKeptBy} onChange={v => setOld({ marKeptBy: v })} />
          <Text label="Hearing / vision aids" value={old.hearingVisionAids} onChange={v => setOld({ hearingVisionAids: v })} />
          <Area label="Social isolation" value={old.socialIsolation} onChange={v => setOld({ socialIsolation: v })} rows={2} />
          <Area label="Carer strain" value={old.carerStrain} onChange={v => setOld({ carerStrain: v })} rows={2} />
          <Area label="Support for the carer" value={old.carerSupport} onChange={v => setOld({ carerSupport: v })} rows={2} />
          <Area label="Advance care planning / wishes" value={old.advanceCarePlan} onChange={v => setOld({ advanceCarePlan: v })} rows={2} />
          <Area label="Wishes about hospital transfer and resuscitation" value={old.escalationWishes} onChange={v => setOld({ escalationWishes: v })} rows={2} />
        </Section>
      )}

      {tools.filter(t => t.id !== 'braden').map(t => {
        const tool = ITEM_TOOLS[t.id as ItemToolId];
        const res = p.riskTools?.[t.id];
        return (
          <Section key={t.id} title={tool.name} summary={res ? `${res.score}${res.band ? ` · ${res.band}` : ' · incomplete'}` : 'not scored'}>
            <p className="text-xs text-gray-600">{t.reason}</p>
            <ScoredToolPicker tool={tool} ctx={ctx} answers={res?.answers} hideTitle testId={`hc-tool-${t.id}`}
              onChange={(answers, s) => answerTool(t.id as ItemToolId, answers, s)} />
          </Section>
        );
      })}

      <Section title="Sickle cell disease" summary={sc.enabled ? sc.genotype || 'on' : 'off'}>
        <Toggle checked={!!sc.enabled} onChange={v => setSc({ enabled: v })} testId="hc-sickle">This patient has sickle cell disease</Toggle>
        {sc.enabled && (
          <>
            <Text label="Genotype" value={sc.genotype} onChange={v => setSc({ genotype: v })} placeholder="SS, SC, Sβ-thalassaemia" />
            <Text label="Fluid target" value={sc.hydrationTarget} onChange={v => setSc({ hydrationTarget: v })} placeholder="e.g. 3 litres a day" />
            <Toggle checked={!!sc.fluidChart} onChange={v => setSc({ fluidChart: v })}>Keep a fluid chart</Toggle>
            <Area label="Keeping warm" value={sc.warmth} onChange={v => setSc({ warmth: v })} rows={2} />
            <Area label="Home pain plan (doses and maximums agreed by the doctor)" value={sc.painPlan} onChange={v => setSc({ painPlan: v })} rows={3} />
            <Text label="Hydroxyurea" value={sc.hydroxyurea} onChange={v => setSc({ hydroxyurea: v })} />
            <Text label="Folic acid" value={sc.folicAcid} onChange={v => setSc({ folicAcid: v })} />
            <Text label="Penicillin prophylaxis" value={sc.penicillinProphylaxis} onChange={v => setSc({ penicillinProphylaxis: v })} />
            <Text label="Vaccinations" value={sc.vaccinations} onChange={v => setSc({ vaccinations: v })} />
            <Area label="Leg-ulcer care" value={sc.legUlcerCare} onChange={v => setSc({ legUlcerCare: v })} rows={2} />
            <Text label="Incentive spirometry" value={sc.incentiveSpirometry} onChange={v => setSc({ incentiveSpirometry: v })} />
            <Text label="School / work notes" value={sc.schoolWorkNotes} onChange={v => setSc({ schoolWorkNotes: v })} />
            <Text label="Nearest facility able to transfuse" value={sc.transfusionFacility} onChange={v => setSc({ transfusionFacility: v })} />
          </>
        )}
      </Section>

      <Section title="HIV" summary={hiv.enabled ? 'on — shared only as set per member' : 'off'}>
        <Toggle checked={!!hiv.enabled} onChange={v => setHiv({ enabled: v })} testId="hc-hiv">This patient is living with HIV</Toggle>
        {hiv.enabled && (
          <>
            <p className="text-xs text-gray-600">Confidential: shown only in the duty links of members marked "share the HIV section" in Team (doctors, nurses and pharmacists by default), never in the general team summary. It must never limit the care offered.</p>
            <Text label="ART regimen" value={hiv.artRegimen} onChange={v => setHiv({ artRegimen: v })} />
            <Area label="Adherence support" value={hiv.adherenceSupport} onChange={v => setHiv({ adherenceSupport: v })} rows={2} />
            <Text label="Doses supervised by" value={hiv.dosesSupervisedBy} onChange={v => setHiv({ dosesSupervisedBy: v })} />
            <div className="grid grid-cols-2 gap-2">
              <Text label="Next refill" type="date" value={hiv.nextRefill} onChange={v => setHiv({ nextRefill: v })} />
              <Text label="ART clinic" value={hiv.clinic} onChange={v => setHiv({ clinic: v })} />
            </div>
            <Text label="Cotrimoxazole" value={hiv.cotrimoxazole} onChange={v => setHiv({ cotrimoxazole: v })} />
            <Text label="TB preventive therapy" value={hiv.tbPreventiveTherapy} onChange={v => setHiv({ tbPreventiveTherapy: v })} />
            <div className="grid grid-cols-3 gap-2">
              <Text label="Latest CD4" value={hiv.latestCd4} onChange={v => setHiv({ latestCd4: v })} />
              <Text label="Viral load" value={hiv.latestViralLoad} onChange={v => setHiv({ latestViralLoad: v })} />
              <Text label="Date" type="date" value={hiv.resultsDate} onChange={v => setHiv({ resultsDate: v })} />
            </div>
            <Area label="Nutrition" value={hiv.nutrition} onChange={v => setHiv({ nutrition: v })} rows={2} />
            <Area label="Wound / infection watch" value={hiv.woundInfectionWatch} onChange={v => setHiv({ woundInfectionWatch: v })} rows={2} />
          </>
        )}
      </Section>
    </fieldset>
  );
}
