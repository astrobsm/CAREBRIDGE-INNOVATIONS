/**
 * Builds the patient briefing deck from the records (pure: no database, no
 * network). Every clinical sentence comes from the patient's record or from the
 * owner-approved care text (careTaskProtocol, tubeFeeding, physioProtocol,
 * the dosing records). The only wording written here is the slide titles and
 * the presenter prompts, which say what to check with the team and never give
 * clinical advice.
 */
import type { Admission, LabRequest, Patient, Prescription, Surgery, TreatmentPlan, VitalSigns } from '../../types';
import type { HomeCareEnrolment } from '../home-care/types';
import { ESCALATION_URGENCY_LABEL, TEAM_ROLE_LABEL } from '../home-care/types';
import { careTaskPlanLines, doneByName, exercisePlanLines, isHivMedicine, medicinePlanLines, taskSteps, taskTitle } from '../home-care/careTasks';
import { mentionsHiv } from '../home-care/conditions';
import { MEDICINE_STEPS } from '../home-care/careTaskProtocol';
import { labPlanLines } from '../home-care/labs/labSchedule';
import type { ClinicalProblem } from '../clinical/clerking/records';
import { sortProblems } from '../clinical/clerking/problemTracking';
import type { MonitoredWound } from '../wounds/monitorTypes';
import type { NutritionPlan } from '../nutrition/types';
import type { FeedingInput } from '../nutrition/engine/types';
import { feedingSections, feedingSummary } from '../nutrition/planner/feeding';
import { everyLabel } from '../treatment-planning/carePlan/frequency';
import type { CarePlan } from '../treatment-planning/carePlan/types';
import { lineText, patientLines, type RxLine } from '../medications/lines';
import { drugRecord, routeLabel } from '../../data/dosing';
import { searchMedications } from '../../data/bnfMedicationDatabase';
import type { Briefing, Slide, SlideBlock } from './types';
import type { ClinicalEncounter, Investigation } from '../../types';
import type { WoundAssessment } from '../wounds/monitorTypes';
import type { PatientPhoto } from '../photos/records';
import type { ProblemProgressEntry } from '../clinical/clerking/records';
import type { MdtEntry } from '../mdt/records';
import { clinicalPhotoSlides, labSlides, reviewSlides, vitalsSince, vitalsSlides, woundMonitorSlides, HOME_CARE_VITALS_DAYS, CLINICAL_PHOTOS, orNotAvailable } from './extraSlides';
import { courseSlides, documentSlides, fullRecordSlides, otherPhotoSlides, recordEntries, reportSlides } from './record/recordSlides';
import { isWrittenReport } from './record/tables';
import { videoVisitSlides } from './videoSlides';
import type { PatientVideoVisit } from '../teleconsult/record/patientVisits';
import type { Row } from './record/describe';
import type { TransfusionSources } from '../results/keyTrends';

export interface BriefingData {
  setting: 'home_care' | 'ward';
  patient: Patient;
  admission?: Admission | null;
  enrolment?: HomeCareEnrolment | null;
  problems?: ClinicalProblem[];
  treatmentPlans?: TreatmentPlan[];
  prescriptions?: Prescription[];
  vitals?: VitalSigns[];
  labRequests?: LabRequest[];
  surgeries?: Surgery[];
  wounds?: MonitoredWound[];
  nutritionPlans?: NutritionPlan[];
  woundAssessments?: WoundAssessment[];
  /** Investigations with results (the lab requests are in labRequests). */
  investigations?: Investigation[];
  /** Blood transfusions and transfusion orders: marked on the result trend charts. */
  transfusions?: TransfusionSources;
  /** Clinical photographs (patientPhotos). */
  photos?: PatientPhoto[];
  mdtEntries?: MdtEntry[];
  encounters?: ClinicalEncounter[];
  progress?: ProblemProgressEntry[];
  /** User id → name, for the doctors on the encounters. */
  clinicianNames?: Record<string, string>;
  /**
   * Every other entry made for the patient (owner, 23 Dec 2026: the briefing
   * includes all entries): rows by table name (record/tables.ts), the scanned
   * documents and the home visit photographs.
   */
  record?: { rows: Record<string, Row[]>; scannedDocuments?: Row[]; visitPhotos?: Row[] };
  hospitalName?: string;
  /**
   * The patient's video consultations (cloud only, loaded by the page when
   * online: usePatientVideoVisits). Absent offline or for staff who may not
   * see teleconsultations; the deck is built without them.
   */
  videoVisits?: PatientVideoVisit[];
  /**
   * false: leave out everything that mentions HIV (HIV medicines, diagnoses,
   * tests), for team members HIV is not shared with and for caregivers, the
   * same rule as their links (conditions.ts hivSharedWith). Default true.
   */
  hiv?: boolean;
}

/** Bullets on one slide before the rest move to a continuation slide. */
export const PER_SLIDE = 7;
/** Table rows on one slide. */
export const ROWS_PER_SLIDE = 6;

const DAY = 86_400_000;
/** A clinic (not admitted) briefing shows the doctors' reviews of the last 90 days. */
export const OUTPATIENT_REVIEW_DAYS = 90;
const clean = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
const uniq = (xs: (string | null | undefined)[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of xs) {
    const v = clean(x);
    if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
  }
  return out;
};
const toDate = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(v as string);
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmtDate = (v: unknown) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
const fmtDateTime = (v: unknown) => {
  const d = toDate(v);
  return d ? `${fmtDate(d)}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';
};
const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());

export function ageText(dob: unknown, now: Date): string {
  const d = toDate(dob);
  if (!d) return '';
  let years = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) years--;
  if (years >= 2) return `${years} years`;
  const months = Math.max(0, Math.floor((now.getTime() - d.getTime()) / (30.44 * DAY)));
  return months >= 1 ? `${months} months` : `${Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY))} days`;
}

/** Splits long content over continuation slides ("Medicines (2 of 3)"). */
function paged(base: Omit<Slide, 'blocks'>, items: string[], toBlocks: (part: string[]) => SlideBlock[], per = PER_SLIDE): Slide[] {
  if (!items.length) return [];
  const parts: string[][] = [];
  for (let i = 0; i < items.length; i += per) parts.push(items.slice(i, i + per));
  return parts.map((part, i) => ({
    ...base,
    id: i ? `${base.id}-${i + 1}` : base.id,
    title: parts.length > 1 ? `${base.title} (${i + 1} of ${parts.length})` : base.title,
    blocks: toBlocks(part),
    notes: i ? [] : base.notes,
  }));
}

function pagedRows(base: Omit<Slide, 'blocks'>, head: string[], rows: string[][], heading?: string): Slide[] {
  if (!rows.length) return [];
  const out: Slide[] = [];
  const pages = Math.ceil(rows.length / ROWS_PER_SLIDE);
  for (let i = 0; i < pages; i++) {
    out.push({
      ...base,
      id: i ? `${base.id}-${i + 1}` : base.id,
      title: pages > 1 ? `${base.title} (${i + 1} of ${pages})` : base.title,
      blocks: [{ kind: 'table', heading, head, rows: rows.slice(i * ROWS_PER_SLIDE, (i + 1) * ROWS_PER_SLIDE) }],
      notes: i ? [] : base.notes,
    });
  }
  return out;
}

/** The newest active treatment plan's care plan (the structured one). */
function currentCarePlan(plans: TreatmentPlan[]): { plan?: TreatmentPlan; care?: CarePlan } {
  const live = plans.filter(p => p.status === 'active' || p.status === 'scheduled' || p.status === 'pending_review')
    .sort((a, b) => (toDate(b.updatedAt)?.getTime() ?? 0) - (toDate(a.updatedAt)?.getTime() ?? 0));
  const withCare = live.find(p => p.carePlan);
  return { plan: withCare ?? live[0], care: withCare?.carePlan };
}

/** The basic facts the team needs about one medicine (the dosing records, else the formulary). */
export function drugFacts(name: string, genericName?: string): string[] {
  const r = drugRecord(name, genericName);
  if (r) {
    return uniq([
      r.instructions,
      r.maxDaily ? `Maximum daily: ${r.maxDaily}` : '',
      r.renal ? `Kidneys: ${r.renal}` : '',
      r.hepatic ? `Liver: ${r.hepatic}` : '',
      r.elderly ? `Older people: ${r.elderly}` : '',
    ]);
  }
  const key = clean(genericName || name).toLowerCase();
  const bnf = key ? searchMedications(key).find(m => m.name.toLowerCase() === key || m.genericName.toLowerCase() === key) : undefined;
  if (!bnf) return [];
  return uniq([
    bnf.specialInstructions,
    bnf.maxDaily ? `Maximum daily: ${bnf.maxDaily}` : '',
    bnf.renalAdjust ? 'Kidneys: the formulary marks a dose adjustment.' : '',
    bnf.hepaticAdjust ? 'Liver: the formulary marks a dose adjustment.' : '',
    bnf.controlledDrug ? 'Controlled drug.' : '',
  ]);
}

function feedingOf(plans: NutritionPlan[]): { plan?: NutritionPlan; feeding?: FeedingInput } {
  const live = [...plans].filter(p => p.status !== 'discontinued' && p.status !== 'completed')
    .sort((a, b) => (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0));
  const plan = live.find(p => p.status === 'active') ?? live[0];
  return { plan, feeding: plan?.optimiser?.plan?.restrictions?.feeding };
}

const ACTIVE_SURGERY = new Set(['incomplete_preparation', 'ready_for_preanaesthetic_review', 'scheduled', 'postponed']);
const PROBLEM_LABEL: Record<string, string> = {
  active: 'Active', improving: 'Improving', worsening: 'Worsening', resolved: 'Resolved', ruled_out: 'Ruled out', withdrawn: 'Withdrawn',
};

/** Every slide with each line, row and callout that mentions HIV taken out; slides left empty are dropped. */
export function withoutHiv(slides: Slide[]): Slide[] {
  const keep = (s: string) => !mentionsHiv(s);
  const out: Slide[] = [];
  for (const s of slides) {
    const blocks = s.blocks.map((b): SlideBlock | null => {
      switch (b.kind) {
        case 'bullets': case 'steps': { if (!keep(b.heading ?? '')) return null; const items = b.items.filter(keep); return items.length ? { ...b, items } : null; }
        case 'kv': { if (!keep(b.heading ?? '')) return null; const rows = b.rows.filter(r => keep(r.join(' '))); return rows.length ? { ...b, rows } : null; }
        case 'table': { if (!keep(b.heading ?? '')) return null; const rows = b.rows.filter(r => keep(r.join(' '))); return rows.length ? { ...b, rows } : null; }
        case 'callout': return keep(b.text) ? b : null;
        case 'chart': return keep(`${b.heading ?? ''} ${b.series.map(x => x.name).join(' ')}`) ? b : null;
        case 'photos': { const photos = b.photos.filter(p => keep(p.caption)); return photos.length ? { ...b, photos } : null; }
      }
    }).filter((b): b is SlideBlock => !!b);
    if (blocks.length || s.section === 'title') {
      const { subtitle, ...rest } = s;
      out.push({ ...rest, ...(subtitle && keep(subtitle) ? { subtitle } : {}), title: keep(s.title) ? s.title : 'Care plan', blocks });
    }
  }
  return out;
}

export function buildBriefing(d: BriefingData, now: Date = new Date()): Briefing {
  const p = d.patient;
  const hiv = d.hiv !== false;
  const e0 = d.setting === 'home_care' ? d.enrolment ?? null : null;
  const e = e0 && !hiv
    ? { ...e0, plan: { ...e0.plan, careTasks: (e0.plan?.careTasks ?? []).filter(t => !isHivMedicine(t)), medications: (e0.plan?.medications ?? []).filter(m => !mentionsHiv(`${m.name} ${m.notes ?? ''}`)) } }
    : e0;
  const a = d.setting === 'ward' ? d.admission ?? null : null;
  // A hospital patient who is not admitted: a clinic briefing.
  const outpatient = d.setting === 'ward' && !a;
  const lastSeen = outpatient
    ? Math.max(0, ...(d.encounters ?? []).map(x => toDate(x.startedAt ?? x.createdAt)?.getTime() ?? 0))
    : 0;
  const name = uniq([p.firstName, p.middleName, p.lastName]).join(' ');
  const where = a ? uniq([a.wardName, a.bedNumber ? `bed ${a.bedNumber}` : '']).join(', ') || 'Ward' : outpatient ? 'Clinic' : 'Home care';
  const { plan: tPlan, care } = currentCarePlan(d.treatmentPlans ?? []);
  const lines = patientLines(d.prescriptions ?? [], now);
  const isHivLine = (l: RxLine) => l.med.category === 'antiretrovirals' || mentionsHiv(`${l.med.name} ${l.med.genericName ?? ''} ${l.med.instructions ?? ''}`);
  const active: RxLine[] = hiv ? lines.active : lines.active.filter(l => !isHivLine(l));
  const problems = sortProblems((d.problems ?? []).filter(x => x.status !== 'withdrawn' && x.status !== 'ruled_out'));
  const openProblems = problems.filter(x => x.status !== 'resolved');
  const { plan: nPlan, feeding } = feedingOf(d.nutritionPlans ?? []);
  const vitals = [...(d.vitals ?? [])].sort((x, y) => (toDate(y.recordedAt)?.getTime() ?? 0) - (toDate(x.recordedAt)?.getTime() ?? 0));
  const slides: Slide[] = [];
  const add = (...s: Slide[]) => slides.push(...s);

  // ── Title ────────────────────────────────────────────────────────────────
  const sinceText = a ? `Admitted ${fmtDate(a.admissionDate)}` : outpatient ? (lastSeen ? `Last seen ${fmtDate(new Date(lastSeen))}` : '') : e?.activatedAt ? `Home care since ${fmtDate(e.activatedAt)}` : '';
  add({
    id: 'title', section: 'title', title: `${name}: team briefing`,
    subtitle: uniq([where, d.hospitalName]).join(' · '),
    blocks: [{ kind: 'kv', rows: ([
      ['Hospital number', clean(p.hospitalNumber)],
      ['Age and sex', uniq([ageText(p.dateOfBirth, now), p.gender ? titleCase(p.gender) : '']).join(', ')],
      ['Care setting', a ? `Admitted: ${where}` : outpatient ? 'Outpatient (not admitted)' : 'Home care'],
      ['Since', sinceText],
      ['Briefing built', fmtDateTime(now)],
    ] as [string, string][]).filter(r => r[1]) }],
    notes: [
      'This deck is built from the record and changes as new entries are made. Check the time it was built.',
      'Ask everyone to say their name and role before you start.',
    ],
  });

  // ── At a glance ─────────────────────────────────────────────────────────
  const mainDiagnosis = uniq([
    ...(care?.diagnoses ?? []).filter(x => x.kind === 'primary').map(x => x.title),
    a?.admissionDiagnosis,
  ])[0];
  const glance: [string, string][] = ([
    ['Main diagnosis', mainDiagnosis ?? ''],
    ['Blood group', clean(p.bloodGroup)],
    ['Genotype', clean(p.genotype)],
    ['Severity', a?.severity ? titleCase(a.severity) : ''],
    ['Days in hospital', a ? String(Math.max(1, Math.floor((now.getTime() - (toDate(a.admissionDate)?.getTime() ?? now.getTime())) / DAY) + 1)) : ''],
    ['Consultant', clean(a?.primaryManagingConsultantName)],
    ['Coordinator', e ? uniq([e.coordinatorName, e.coordinatorPhone]).join(', ') : ''],
    ['Home care plan', e?.schedule ? uniq([e.schedule.startDate ? `from ${fmtDate(e.schedule.startDate)}` : '', e.schedule.endDate ? `to ${fmtDate(e.schedule.endDate)}` : '', e.schedule.reviewDate ? `review ${fmtDate(e.schedule.reviewDate)}` : '']).join(', ') : ''],
    ['Next of kin', p.nextOfKin ? uniq([p.nextOfKin.name, p.nextOfKin.relationship, p.nextOfKin.phone]).join(', ') : ''],
    ['Active medicines', active.length ? String(active.length) : ''],
    ['Open problems', openProblems.length ? String(openProblems.length) : ''],
  ] as [string, string][]).filter(r => r[1]);
  add({ id: 'glance', section: 'glance', title: 'At a glance', blocks: [{ kind: 'kv', rows: glance }], notes: ['Read the main diagnosis aloud and check everyone has the same picture.'] });

  // ── Safety alerts ───────────────────────────────────────────────────────
  const allergies = uniq([...(p.allergies ?? []), ...(a?.allergies ?? []), ...(e?.plan?.allergies ?? [])]);
  const held = active.filter(l => l.held);
  const dangerous = openProblems.filter(x => x.dangerous).map(x => x.label);
  const highRisks = (a?.riskAssessments?.summary ?? []).filter(r => /high|severe|very/i.test(`${r.severity} ${r.bandLabel}`))
    .map(r => `${r.toolName}: ${uniq([r.scoreText, r.bandLabel]).join(', ')}`);
  const safety: SlideBlock[] = [
    allergies.length
      ? { kind: 'callout', tone: 'danger', text: `Allergies: ${allergies.join('; ')}` }
      : { kind: 'callout', tone: 'warn', text: 'No allergies are recorded. Confirm with the patient or family before giving anything new.' },
  ];
  if (held.length) safety.push({ kind: 'bullets', heading: 'Medicines on hold after a reaction', items: held.map(l => uniq([l.med.name, l.med.heldReason]).join(': ')) });
  if (dangerous.length) safety.push({ kind: 'bullets', heading: 'Dangerous problems', items: dangerous });
  if (highRisks.length) safety.push({ kind: 'bullets', heading: 'High risk scores', items: highRisks });
  add({ id: 'safety', section: 'safety', title: 'Safety alerts', blocks: safety, notes: ['Make sure every person giving care knows the allergies before they leave.'] });

  // ── Diagnosis ───────────────────────────────────────────────────────────
  const diag = uniq([
    ...(care?.diagnoses ?? []).map(x => `${x.kind === 'primary' ? 'Primary' : 'Secondary'}: ${x.title}${x.code ? ` (${x.code})` : ''}${x.comment ? `. ${x.comment}` : ''}`),
    !care?.diagnoses?.length && a?.admissionDiagnosis ? `Admission diagnosis: ${a.admissionDiagnosis}` : '',
    ...(a?.provisionalDiagnosis ?? []).map(x => `Provisional: ${x}`),
  ]);
  const background = uniq([...(p.chronicConditions ?? []), ...(a?.comorbidities ?? []), ...(p.comorbidities ?? []).map(c => c.condition)]);
  if (diag.length || background.length) {
    add({
      id: 'diagnosis', section: 'diagnosis', title: 'Diagnosis',
      blocks: [
        ...(diag.length ? [{ kind: 'bullets', heading: 'Diagnoses', items: diag } as SlideBlock] : []),
        ...(background.length ? [{ kind: 'bullets', heading: 'Other conditions', items: background } as SlideBlock] : []),
        ...(a?.chiefComplaint ? [{ kind: 'kv', rows: [['Presenting complaint', clean(a.chiefComplaint)]] } as SlideBlock] : []),
      ],
      notes: [],
    });
  }

  // ── Problems ────────────────────────────────────────────────────────────
  const problemItems = uniq([
    ...problems.map(x => `${x.label} (${PROBLEM_LABEL[x.status] ?? x.status})${x.dangerous ? ': dangerous' : ''}`),
    ...(e?.plan?.problems ?? []),
  ]);
  add(...paged({ id: 'problems', section: 'problems', title: 'Problems', notes: ['For each problem, ask who is acting on it and what has changed since the last briefing.'] },
    problemItems, part => [{ kind: 'bullets', items: part }]));

  // ── Doctors' and MDT reviews (since admission / since home care began) ──
  const careSince = a ? toDate(a.admissionDate)?.getTime() ?? 0
    : outpatient ? now.getTime() - OUTPATIENT_REVIEW_DAYS * DAY
      : toDate(e?.activatedAt ?? e?.createdAt)?.getTime() ?? 0;
  add(...reviewSlides({
    mdt: d.mdtEntries ?? [], encounters: d.encounters ?? [], progress: d.progress ?? [], problems: d.problems ?? [],
    names: d.clinicianNames ?? {}, since: careSince, hiv,
  }));
  add(...videoVisitSlides(d.videoVisits ?? [], { hiv }));

  // ── Aims of treatment ───────────────────────────────────────────────────
  const aims = uniq([
    ...(tPlan?.clinicalGoals ?? []).map(g => `${g.description}${g.targetDate ? ` (by ${fmtDate(g.targetDate)})` : ''}${g.status && g.status !== 'pending' ? `: ${titleCase(g.status)}` : ''}`),
    ...(e?.plan?.goals ?? []),
  ]);
  add(...paged({ id: 'aims', section: 'aims', title: 'Aims of treatment', notes: ['Agree what success looks like by the next review.'] },
    aims, part => [{ kind: 'bullets', items: part }]));

  // ── The team ────────────────────────────────────────────────────────────
  if (e?.team?.length) {
    const rows = e.team.map(m => [
      TEAM_ROLE_LABEL[m.role] ?? titleCase(String(m.role)),
      clean(m.name),
      m.visitsPerWeek ? `${m.visitsPerWeek} a week` : '',
      clean(m.duties),
    ]);
    add(...pagedRows({ id: 'team', section: 'team', title: 'The team and their roles', notes: ['Each member confirms their visit days and duties.'] },
      ['Role', 'Name', 'Visits', 'Duties'], rows));
    const byRole = (e.plan?.interventions ?? []).map(x => `${TEAM_ROLE_LABEL[x.role] ?? x.role}: ${x.text}`);
    add(...paged({ id: 'team-work', section: 'team', title: 'What each discipline does', notes: [] }, byRole, part => [{ kind: 'bullets', items: part }]));
  }

  // ── Medicines ───────────────────────────────────────────────────────────
  const medRows = active.map(l => [
    clean(l.med.name),
    clean(l.med.dosage),
    clean(routeLabel(l.med.route) || l.med.route),
    clean(l.med.frequency),
    l.held ? 'ON HOLD' : l.prn ? 'When needed' : l.stat ? 'Once only' : l.daysLeft != null ? `${l.daysLeft} day${l.daysLeft === 1 ? '' : 's'} left` : '',
  ]);
  add(...pagedRows({ id: 'medicines', section: 'medicines', title: 'Current medicines', notes: ['Check each medicine against the chart and say who gives it.'] },
    ['Medicine', 'Dose', 'Route', 'How often', 'Course'], medRows));
  if (e) {
    const homeMeds = medicinePlanLines(e);
    add(...paged({ id: 'home-medicines', section: 'medicines', title: 'Medicines given at home', notes: [] }, homeMeds, part => [{ kind: 'bullets', items: part }]));
    add({ id: 'medicine-steps', section: 'medicines', title: 'How to give medicines safely', blocks: [{ kind: 'steps', items: [...MEDICINE_STEPS] }], notes: ['Ask a family member to repeat the steps back.'] });
  }

  // ── Drug information ────────────────────────────────────────────────────
  const seenDrug = new Set<string>();
  const facts: { title: string; items: string[] }[] = [];
  for (const l of active) {
    const k = clean(l.med.genericName || l.med.name).toLowerCase();
    if (!k || seenDrug.has(k)) continue;
    seenDrug.add(k);
    const f = drugFacts(l.med.name, l.med.genericName);
    if (f.length) facts.push({ title: `${clean(l.med.name)}: ${lineText(l.med).replace(clean(l.med.name), '').trim()}`, items: f });
  }
  for (let i = 0; i < facts.length; i += 2) {
    add({
      id: `drug-info-${i / 2 + 1}`, section: 'drug_info', title: facts.length > 2 ? `Drug information (${i / 2 + 1} of ${Math.ceil(facts.length / 2)})` : 'Drug information',
      blocks: facts.slice(i, i + 2).map(x => ({ kind: 'bullets', heading: x.title, items: x.items } as SlideBlock)),
      notes: i ? [] : ['These are the basic facts from the formulary. Check the full entry for anything not covered.'],
    });
  }

  // ── Investigations ──────────────────────────────────────────────────────
  const labs = d.labRequests ?? [];
  const pending = labs.filter(r => r.status === 'pending' || r.status === 'collected' || r.status === 'processing')
    .flatMap(r => (r.tests ?? []).map(t => `${t.name}: ${titleCase(r.status)}${r.priority !== 'routine' ? ` (${r.priority})` : ''}, requested ${fmtDate(r.requestedAt)}`));
  const recentAbnormal = labs.filter(r => r.status === 'completed' && (now.getTime() - (toDate(r.completedAt ?? r.requestedAt)?.getTime() ?? 0)) < 30 * DAY)
    .flatMap(r => (r.tests ?? []).filter(t => t.isAbnormal && t.result).map(t => `${t.name}: ${t.result}${t.unit ? ` ${t.unit}` : ''}${t.referenceRange ? ` (normal ${t.referenceRange})` : ''}, ${fmtDate(r.completedAt ?? r.requestedAt)}`));
  const scheduled = uniq([
    ...(care?.investigations ?? []).map(x => `${x.label}: ${everyLabel(x.every)}${x.note ? `. ${x.note}` : ''}`),
    ...(e ? labPlanLines(e) : []),
  ]);
  const invBlocks: SlideBlock[] = [
    ...(recentAbnormal.length ? [{ kind: 'bullets', heading: 'Abnormal results (last 30 days)', items: recentAbnormal.slice(0, PER_SLIDE) } as SlideBlock] : []),
    ...(pending.length ? [{ kind: 'bullets', heading: 'Waiting for results', items: pending.slice(0, PER_SLIDE) } as SlideBlock] : []),
  ];
  add(...labSlides(d.investigations ?? [], labs, { sex: p.gender === 'male' || p.gender === 'female' ? p.gender : undefined, now, hiv, transfusions: d.transfusions }));
  if (invBlocks.length) add({ id: 'investigations', section: 'investigations', title: 'Investigations', blocks: invBlocks, notes: ['Say who will chase each pending result.'] });
  add(...paged({ id: 'investigations-plan', section: 'investigations', title: 'Planned tests', notes: [] }, scheduled, part => [{ kind: 'bullets', items: part }]));
  // Written reports (ultrasound, Doppler, X-ray, echo, ECG...) and scanned documents, as written.
  add(...reportSlides(d.investigations ?? [], d.photos ?? []));
  add(...documentSlides(d.record?.scannedDocuments ?? [], d.photos ?? [],
    new Set((d.investigations ?? []).filter(i => isWrittenReport(i as unknown as Row)).map(i => i.id))));

  // ── Monitoring and review ───────────────────────────────────────────────
  const v = vitals[0];
  const vitalRows: [string, string][] = v ? ([
    ['Recorded', fmtDateTime(v.recordedAt)],
    // A reading marked "Not available" says so; one never taken stays out.
    ['Temperature', orNotAvailable(v, 'temperature', v.temperature ? `${v.temperature} °C` : '')],
    ['Pulse', orNotAvailable(v, 'pulse', v.pulse || v.heartRate ? `${v.pulse || v.heartRate} /min` : '')],
    ['Blood pressure', orNotAvailable(v, 'bloodPressureSystolic', v.bloodPressureSystolic ? `${v.bloodPressureSystolic}/${v.bloodPressureDiastolic} mmHg` : '')],
    ['Breathing rate', orNotAvailable(v, 'respiratoryRate', v.respiratoryRate ? `${v.respiratoryRate} /min` : '')],
    ['Oxygen saturation', orNotAvailable(v, 'oxygenSaturation', v.oxygenSaturation ? `${v.oxygenSaturation}%` : '')],
    ['Pain score', orNotAvailable(v, 'painScore', v.painScore != null ? `${v.painScore}/10` : '')],
    ['Blood glucose', orNotAvailable(v, 'bloodGlucose', v.bloodGlucose ? `${v.bloodGlucose} mmol/L` : '')],
    ['Weight', v.weight ? `${v.weight} kg${v.weightMethod === 'knee_height_muac' ? ' (estimated)' : ''}` : ''],
  ] as [string, string][]).filter(r => r[1]) : [];
  const monitorLines = uniq([
    ...(care?.monitoring ?? []).map(x => `${x.label}: ${everyLabel(x.every)}${x.note ? `. ${x.note}` : ''}`),
    ...(care?.nursing ?? []).map(x => `${x.label}: ${everyLabel(x.every)}`),
    e?.plan?.monitoring?.vitalsFrequency ? `Vital signs: ${e.plan.monitoring.vitalsFrequency}` : '',
    ...(e?.plan?.monitoring?.record ?? []).map(x => `Record: ${x}`),
    e?.plan?.monitoring?.notes,
    e?.plan?.reviewCriteria ? `Review: ${e.plan.reviewCriteria}` : '',
    e?.schedule?.reviewDate ? `Next review date: ${fmtDate(e.schedule.reviewDate)}` : '',
  ]);
  if (vitalRows.length || monitorLines.length) {
    add({
      id: 'monitoring', section: 'monitoring', title: 'Monitoring and review',
      blocks: [
        ...(vitalRows.length ? [{ kind: 'kv', heading: 'Latest vital signs', rows: vitalRows } as SlideBlock] : [{ kind: 'callout', tone: 'warn', text: 'No vital signs have been recorded yet.' } as SlideBlock]),
        ...(monitorLines.length ? [{ kind: 'bullets', heading: 'What to monitor', items: monitorLines.slice(0, PER_SLIDE) } as SlideBlock] : []),
      ],
      notes: ['Agree who records the observations and where.'],
    });
    if (monitorLines.length > PER_SLIDE) add(...paged({ id: 'monitoring-more', section: 'monitoring', title: 'What to monitor (continued)', notes: [] }, monitorLines.slice(PER_SLIDE), part => [{ kind: 'bullets', items: part }]));
  }
  add(...vitalsSlides(d.vitals ?? [], vitalsSince(d.setting, a?.admissionDate, now), now,
    a ? `since admission (${fmtDate(a.admissionDate)})` : `in the last ${HOME_CARE_VITALS_DAYS} days`));

  // ── Wound care ──────────────────────────────────────────────────────────
  for (const w of care?.wounds ?? []) {
    const rows: [string, string][] = ([
      ['Stage', clean(w.stage)],
      ['Phase', clean(w.phase)],
      ['Cleanse with', clean(w.cleansing)],
      ['Primary dressing', (w.primary ?? []).join(', ')],
      ['Secondary dressing', (w.secondary ?? []).join(', ')],
      ['Change', everyLabel(w.every)],
      ['Who dresses', clean(w.whoDresses)],
      ['Debridement', (w.debridement ?? []).map(x => uniq([x.method, x.when, x.note]).join(', ')).join('; ')],
      ['Note', clean(w.note)],
    ] as [string, string][]).filter(r => r[1]);
    add({ id: `wound-${w.id}`, section: 'wounds', title: `Wound care: ${uniq([w.side, w.site]).join(' ') || 'wound'}`, blocks: [{ kind: 'kv', rows }], notes: ['Confirm the dressings are in stock for the next change.'] });
  }
  const tracked = (d.wounds ?? []).filter(w => w.status !== 'healed' && w.status !== 'archived')
    .map(w => uniq([w.label, w.woundType, uniq([w.bodySide, w.anatomicalLocation]).join(' '), w.stage ? `stage ${w.stage}` : '', w.etiology]).join(', '));
  const woundExtra = uniq([e?.plan?.woundCare, ...tracked.map(t => `Being tracked: ${t}`)]);
  if (woundExtra.length && !(care?.wounds?.length)) {
    add(...paged({ id: 'wounds', section: 'wounds', title: 'Wound care', notes: [] }, woundExtra, part => [{ kind: 'bullets', items: part }]));
  } else if (tracked.length) {
    add(...paged({ id: 'wounds-tracked', section: 'wounds', title: 'Wounds being tracked', notes: [] }, tracked, part => [{ kind: 'bullets', items: part }]));
  }
  add(...woundMonitorSlides(d.wounds ?? [], d.woundAssessments ?? []));
  add(...clinicalPhotoSlides(d.photos ?? []));

  // ── Feeding and nutrition ───────────────────────────────────────────────
  const n = care?.nutrition;
  const nutRows: [string, string][] = ([
    ['Feeding', feeding ? feedingSummary(feeding) : clean(n?.route)],
    ['Diet', clean(n?.diet) || (nPlan?.dietaryRestrictions ?? []).filter(x => !/^feeding:/.test(x)).join('; ')],
    ['Energy', n?.energyKcal ? `${n.energyKcal} kcal a day` : nPlan?.calorieTarget ? `${Math.round(nPlan.calorieTarget)} kcal a day` : ''],
    ['Protein', n?.proteinG ? `${n.proteinG} g a day` : nPlan?.proteinTarget ? `${Math.round(nPlan.proteinTarget)} g a day` : ''],
    ['Fluid', n?.fluidMl ? `${n.fluidMl} mL a day` : nPlan?.fluidTarget ? `${Math.round(nPlan.fluidTarget)} mL a day` : ''],
    ['Supplements', clean(n?.supplements) || (nPlan?.supplements ?? []).map(s => uniq([s.name, s.dosage, s.frequency]).join(' ')).join('; ')],
    ['Nutrition risk', n?.riskLevel ? titleCase(n.riskLevel) : ''],
    ['Meal plan', nPlan ? `${titleCase(nPlan.approvalStatus ?? nPlan.status)}, made ${fmtDate(nPlan.createdAt)}` : ''],
  ] as [string, string][]).filter(r => r[1]);
  const nutMonitor = (n?.monitoring ?? []).map(x => `${x.label}: ${everyLabel(x.every)}`);
  const dietLines = uniq([...(e?.diet?.summary ?? []), e?.diet?.instructions]);
  if (nutRows.length || nutMonitor.length || dietLines.length) {
    add({
      id: 'nutrition', section: 'feeding', title: 'Feeding and nutrition',
      blocks: [
        ...(nutRows.length ? [{ kind: 'kv', rows: nutRows } as SlideBlock] : []),
        ...(nutMonitor.length ? [{ kind: 'bullets', heading: 'Nutrition monitoring', items: nutMonitor } as SlideBlock] : []),
        ...(dietLines.length ? [{ kind: 'bullets', heading: 'Diet plan', items: dietLines.slice(0, PER_SLIDE) } as SlideBlock] : []),
      ],
      notes: ['Ask who prepares the food or feeds and check they have the plan.'],
    });
  }
  for (const [i, s] of feedingSections(feeding).entries()) {
    add(...paged({ id: `feeding-${i + 1}`, section: 'feeding', title: s.heading, notes: i ? [] : ['Walk through each step; ask the person who feeds to show how they do it.'], draft: s.draft || undefined },
      s.lines, part => [{ kind: 'steps', items: part }]));
  }

  // ── Care tasks (home care) ──────────────────────────────────────────────
  if (e) {
    const taskLines = careTaskPlanLines(e);
    add(...paged({ id: 'tasks', section: 'tasks', title: 'Care tasks: who does what', notes: ['Each person confirms the tasks that are theirs.'] }, taskLines, part => [{ kind: 'bullets', items: part }]));
    for (const t of (e.plan?.careTasks ?? []).filter(x => x.kind !== 'medicine' && x.kind !== 'exercise')) {
      const steps = taskSteps(t);
      add(...paged({ id: `task-${t.id}`, section: 'tasks', title: `How to do it: ${taskTitle(t)}`, subtitle: `Done by ${doneByName(e, t.doneBy)}`, notes: [] },
        steps, part => [{ kind: 'steps', items: part }], 9));
    }
  }

  // ── Physiotherapy ───────────────────────────────────────────────────────
  const physio = uniq([
    ...(care?.physio ?? []).map(x => `${x.label}: ${everyLabel(x.every)}${x.note ? `. ${x.note}` : ''}`),
    ...(e ? exercisePlanLines(e) : []),
  ]);
  add(...paged({ id: 'physio', section: 'physio', title: 'Physiotherapy and exercises', notes: [] }, physio, part => [{ kind: 'bullets', items: part }]));
  if (e) {
    for (const t of (e.plan?.careTasks ?? []).filter(x => x.kind === 'exercise' && x.exercise)) {
      add(...paged({ id: `exercise-${t.id}`, section: 'physio', title: `How to do it: ${taskTitle(t)}`, subtitle: `Done by ${doneByName(e, t.doneBy)}`, notes: [] },
        taskSteps(t), part => [{ kind: 'steps', items: part }], 9));
    }
  }

  // ── Planned procedures ──────────────────────────────────────────────────
  const procs = uniq([
    ...(d.surgeries ?? []).filter(s => ACTIVE_SURGERY.has(s.status))
      .sort((x, y) => (toDate(x.scheduledDate)?.getTime() ?? 0) - (toDate(y.scheduledDate)?.getTime() ?? 0))
      .map(s => `${s.procedureName}: ${fmtDate(s.scheduledDate)} (${titleCase(s.status)})${s.outstandingItems?.length ? `. Outstanding: ${s.outstandingItems.length}` : ''}`),
    ...(care?.procedures ?? []).map(x => `${x.name}: ${uniq([x.timing, x.date ? fmtDate(x.date) : '', x.note]).join(', ')}`),
  ]);
  add(...paged({ id: 'procedures', section: 'procedures', title: 'Planned procedures', notes: ['Check fasting, consent and blood are arranged for each procedure.'] }, procs, part => [{ kind: 'bullets', items: part }]));

  // ── When to call for help ───────────────────────────────────────────────
  if (e) {
    const esc = (e.plan?.escalation ?? []).map(r => [clean(r.sign), clean(r.action), ESCALATION_URGENCY_LABEL[r.urgency] ?? r.urgency]);
    add(...pagedRows({ id: 'escalation', section: 'escalation', title: 'When to call for help', notes: ['Everyone must know these signs and who to call.'] },
      ['Sign', 'What to do', 'How urgent'], esc));
    const contacts = uniq([
      e.coordinatorName ? `Coordinator: ${uniq([e.coordinatorName, e.coordinatorPhone]).join(', ')}` : '',
      ...(e.plan?.emergencyContacts ?? []).map(c => `${c.name}${c.relationship ? ` (${c.relationship})` : ''}: ${c.phone}`),
      e.plan?.nearestFacility?.name ? `Nearest hospital: ${uniq([e.plan.nearestFacility.name, e.plan.nearestFacility.address, e.plan.nearestFacility.phone]).join(', ')}` : '',
    ]);
    if (contacts.length) add({ id: 'contacts', section: 'escalation', title: 'Contacts', blocks: [{ kind: 'bullets', items: contacts }], notes: [] });
  }

  // ── Summary ─────────────────────────────────────────────────────────────
  const nextProc = (d.surgeries ?? []).filter(s => ACTIVE_SURGERY.has(s.status)).map(s => toDate(s.scheduledDate)).filter((x): x is Date => !!x && x.getTime() >= now.getTime() - DAY)
    .sort((x, y) => x.getTime() - y.getTime())[0];
  const summary = uniq([
    `Allergies: ${allergies.length ? allergies.join(', ') : 'none recorded'}`,
    mainDiagnosis ? `Main diagnosis: ${mainDiagnosis}` : '',
    openProblems.length ? `Open problems: ${openProblems.length}${dangerous.length ? ` (${dangerous.length} dangerous)` : ''}` : '',
    active.length ? `Active medicines: ${active.length}${held.length ? ` (${held.length} on hold)` : ''}` : 'No active medicines',
    pending.length ? `Results awaited: ${pending.length}` : '',
    (care?.wounds ?? []).length ? `Wound dressings: ${(care?.wounds ?? []).map(w => `${w.site} ${everyLabel(w.every)}`).join('; ')}` : '',
    feeding ? `Feeding: ${feedingSummary(feeding)}` : '',
    nextProc ? `Next procedure: ${fmtDate(nextProc)}` : '',
    e?.schedule?.reviewDate ? `Next review: ${fmtDate(e.schedule.reviewDate)}` : '',
  ]);
  // ── The whole record ────────────────────────────────────────────────────
  const entries = d.record ? recordEntries({ rows: d.record.rows, names: d.clinicianNames, sensitive: hiv }) : [];
  add(...courseSlides(entries, d.investigations ?? []));
  add({ id: 'summary', section: 'summary', title: 'Summary', blocks: [{ kind: 'bullets', items: summary }], notes: ['Ask for questions. Note anything that must be entered in the record.'] });
  add(...fullRecordSlides(entries));
  // Clinical photographs beyond the most recent ones shown earlier, then every other photograph.
  const earlier = (d.photos ?? []).filter(x => (x.kind === 'clinical' || x.kind === 'wound') && (x.thumbDataUrl || x.dataUrl))
    .sort((x, y) => (toDate(y.takenAt || y.createdAt)?.getTime() ?? 0) - (toDate(x.takenAt || x.createdAt)?.getTime() ?? 0)).slice(CLINICAL_PHOTOS);
  for (let i = 0; i < earlier.length; i += 4) {
    const pages = Math.ceil(earlier.length / 4);
    add({ id: i ? `photos-earlier-${i / 4 + 1}` : 'photos-earlier', section: 'photos', title: pages > 1 ? `Earlier clinical photographs (${i / 4 + 1} of ${pages})` : 'Earlier clinical photographs',
      blocks: [{ kind: 'photos', photos: earlier.slice(i, i + 4).map(x => ({ src: x.thumbDataUrl || x.dataUrl || '', caption: uniq([x.bodySite, x.caption, fmtDate(x.takenAt)]).join(', ') })) }], notes: [] });
  }
  add(...otherPhotoSlides(d.photos ?? [], d.record?.visitPhotos ?? []));

  return { setting: d.setting, patientName: name, where, builtAt: now, slides: hiv ? slides : withoutHiv(slides), ...(outpatient ? { outpatient: true } : {}) };
}
