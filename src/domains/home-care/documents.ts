/**
 * What each public link shows, built on the coordinator's device and frozen
 * with the link. Pure.
 *
 *  memberDocument   the minimum necessary for one team member: who the
 *                   patient is and where, the diagnosis summary and allergies,
 *                   THEIR duties and schedule, the coordinator, the escalation
 *                   plan, and the standards of practice (standards.ts).
 *  patientDocument  the plan in plain language, the team, the schedule, the
 *                   fee summary and up-front requirement, the payment
 *                   instructions, and the agreement (agreement.ts).
 *
 * Age-specific content (ageProfile.ts): a child's or older person's team
 * link carries the age precautions and extra confirmations; the patient
 * document carries the age GROUP (not the age), which decides who may sign
 * and which agreement sections and clauses apply.
 *
 * The patient document is deterministic (no clock; the age group only
 * changes at 18 and 65 — and, from agreement v3, at 16, when the young person
 * starts to co-sign — when a new signature is right anyway): its SHA-256
 * (contentHash) is what the signature covers, and recomputing it later tells
 * whether the plan changed after it was signed.
 */

import { careTaskPlanLines, exercisePlanLines, medicinePlanLines } from './careTasks';
import { labPlanLines } from './labs/labSchedule';
import { hashOf } from '../surgery/preop/sha256';
import { AGREEMENT_VERSION, AGREEMENT_VERSION_V1, agreementVersionOr, hasSigningRules, renderAgreement } from './agreement';
import { FEES_EXCLUSION_NOTICE } from './intake';
import { ageConfirmations, agePrecautions, ageProfile, AGE_GROUP_TEXT, CLINICAL_FRAILTY_SCALE } from './ageProfile';
import { safeguardingOf } from './settings';
import { hivSharedWith, memberConditionBlocks, mentionsHiv, patientConditionSections, redactHiv, sickleOn } from './conditions';
import { feeSummary, naira, ownWeeks, planOf, planOptionTotals } from './fees';
import { MEMBER_CONFIRMATIONS, TEAM_STANDARDS } from './standards';
import {
  ESCALATION_URGENCY_LABEL, PLAN_OPTIONS, TEAM_ROLE_LABEL, type HomeCareEnrolment, type HomeCareSettings, type LinkSnapshot,
  type MemberLinkDocument, type PatientLinkDocument, type TeamMember,
} from './types';

export interface PatientBasics {
  firstName?: string;
  lastName?: string;
  middleName?: string;
  hospitalNumber?: string;
  dateOfBirth?: Date | string;
  gender?: string;
  allergies?: string[];
}

export const patientName = (p: PatientBasics) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ').trim() || 'The patient';

export function ageText(dob: Date | string | undefined, now: Date): string | undefined {
  if (!dob) return undefined;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return undefined;
  let y = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) y--;
  return y >= 0 && y < 130 ? `${y} years` : undefined;
}

const clean = (xs: (string | undefined | null)[] | undefined) => (xs ?? []).map(x => (x ?? '').trim()).filter(Boolean);

export const fmtDay = (s?: string) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '';
  const d = new Date(`${s}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** Care assistants (and "other") may have no professional registration. */
export const registrationRequired = (role: TeamMember['role']) => role !== 'care_assistant' && role !== 'other';

const roleName = (m: Pick<TeamMember, 'role' | 'roleDetail'>) => m.roleDetail?.trim() || TEAM_ROLE_LABEL[m.role] || 'Team member';

function addressLine(e: HomeCareEnrolment): string {
  return clean([e.address?.houseAddress, e.address?.lga, e.address?.state]).join(', ');
}

function facilityLine(e: HomeCareEnrolment): string {
  const f = e.plan?.nearestFacility;
  return clean([f?.name, f?.address, f?.phone]).join(', ');
}

const lead = (e: HomeCareEnrolment) => (e.team ?? []).find(m => m.isLead);
export const coordinatorOf = (e: HomeCareEnrolment) => ({
  name: e.coordinatorName || lead(e)?.name,
  phone: e.coordinatorPhone || lead(e)?.phone,
});

export function memberDocument(e: HomeCareEnrolment, member: TeamMember, p: PatientBasics, s: HomeCareSettings, now: Date): MemberLinkDocument {
  const profile = ageProfile(p.dateOfBirth, now);
  // HIV stays out of this link unless it is shared with this member (conditions.ts).
  const hiv = hivSharedWith(member);
  const keep = (xs: string[]) => (hiv ? xs : redactHiv(xs));
  const interventions = keep((e.plan?.interventions ?? []).filter(i => i.role === member.role && i.text?.trim()).map(i => i.text.trim()));
  const duties = member.duties && !hiv && mentionsHiv(member.duties)
    ? redactHiv(member.duties.split(/\n+/)).join('\n') || undefined
    : member.duties || undefined;
  return {
    kind: 'member',
    practice: { name: s.practiceName, phone: s.practicePhone || undefined, email: s.practiceEmail || undefined },
    patient: {
      name: patientName(p),
      age: ageText(p.dateOfBirth, now),
      sex: p.gender || undefined,
      address: addressLine(e) || undefined,
      landmark: clean([e.address?.landmark, e.address?.directions]).join('. ') || undefined,
      lga: e.address?.lga || undefined,
      accessNotes: e.address?.accessNotes || undefined,
      whoIsHome: e.address?.whoIsHome || undefined,
      diagnosisSummary: keep(clean(e.plan?.problems)),
      allergies: clean(e.plan?.allergies?.length ? e.plan.allergies : p.allergies),
      ageGroup: profile.group,
      weightKg: profile.group === 'child' ? e.plan?.paediatric?.weightKg : undefined,
    },
    agePrecautions: [...agePrecautions(profile.group), ...ageLines(e, profile.group)].map(b => ({ title: b.title, points: keep(b.points) })).filter(b => b.points.length),
    conditions: memberConditionBlocks(e.plan?.conditions, member),
    safeguarding: safeguardingOf(s),
    member: {
      id: member.id,
      name: member.name,
      role: roleName(member),
      duties,
      visitsPerWeek: member.visitsPerWeek,
      ...(ownWeeks(member) != null ? { weeks: ownWeeks(member)! } : {}),
      visitMinutes: member.visitMinutes,
      visitPattern: member.visitPattern || undefined,
      registrationBody: member.registrationBody || undefined,
      registrationNumber: member.registrationNumber || undefined,
      feePerVisit: member.feeSource === 'coordinator' ? member.feePerVisit : undefined,
      isLead: !!member.isLead,
      registrationRequired: registrationRequired(member.role),
    },
    schedule: { startDate: e.schedule?.startDate, endDate: e.schedule?.endDate, reviewDate: e.schedule?.reviewDate },
    interventions,
    coordinator: coordinatorOf(e),
    escalation: (e.plan?.escalation ?? []).filter(r => r.sign?.trim() && (hiv || !mentionsHiv(`${r.sign} ${r.action}`))).map(r => ({ sign: r.sign, action: r.action, urgency: ESCALATION_URGENCY_LABEL[r.urgency] ?? r.urgency })),
    nearestFacility: facilityLine(e) || undefined,
    infectionPrevention: clean(e.plan?.infectionPrevention),
    documentation: clean(e.plan?.documentation),
    standards: TEAM_STANDARDS.map(b => ({ title: b.title, points: [...b.points] })),
    confirmations: [...MEMBER_CONFIRMATIONS.map(c => ({ ...c })), ...ageConfirmations(profile.group)],
  };
}

/** The plan in plain language, section by section (also used by the PDF). */
/** The age-specific plan lines (children, older people), for the duty link and the plan. */
export function ageLines(e: HomeCareEnrolment, group: string): { title: string; points: string[] }[] {
  const out: { title: string; points: string[] }[] = [];
  if (group === 'child') {
    const c = e.plan?.paediatric ?? {};
    const pts = clean([
      c.weightKg ? `Weight ${c.weightKg} kg${c.weighedOn ? ` (weighed ${fmtDay(c.weighedOn)})` : ''}` : '',
      c.weightCheckFrequency && `Weigh: ${c.weightCheckFrequency}`,
      c.weightBasedDoses ? `Doses are weight-based: re-check every dose against the current weight${c.dosingNotes ? ` — ${c.dosingNotes}` : ''}` : c.dosingNotes,
      c.painTool && `Pain score: ${c.painTool}`,
      c.growthFeeding && `Growth and feeding: ${c.growthFeeding}`,
      c.development && `Development: ${c.development}`,
      c.school && `School / education: ${c.school}`,
      c.immunisations && `Immunisations: ${c.immunisations}`,
      c.parentsGuardians && `Parent(s) / guardian(s): ${c.parentsGuardians}`,
      c.responsibleAdult && `Responsible adult at visits: ${c.responsibleAdult}`,
    ]);
    if (pts.length) out.push({ title: 'Child-specific plan', points: pts });
  }
  if (group === 'older') {
    const o = e.plan?.older ?? {};
    const cfs = CLINICAL_FRAILTY_SCALE.find(x => x.score === o.frailtyScore);
    const pts = clean([
      cfs && `Clinical Frailty Scale ${cfs.score}: ${cfs.label}`,
      o.fallsHistory && `Falls: ${o.fallsHistory}`,
      o.bradenScore != null ? `Braden score ${o.bradenScore}${o.bradenScore <= 18 ? ' (at risk of pressure injury)' : ''}` : '',
      o.pressureCare && `Pressure care: ${o.pressureCare}`,
      o.cognition && `Usual cognition / delirium watch: ${o.cognition}`,
      o.capacityConcern && `Capacity: ${o.capacityConcern}`,
      o.continence && `Continence: ${o.continence}`,
      o.nutritionHydration && `Nutrition and hydration: ${o.nutritionHydration}`,
      o.medicinesReview && `Medicines review: ${o.medicinesReview}`,
      o.polypharmacy ? 'Five or more regular medicines (polypharmacy): watch for side effects and interactions' : '',
      o.marKeptBy && `Medicines given by / MAR kept by: ${o.marKeptBy}`,
      o.hearingVisionAids && `Hearing / vision aids: ${o.hearingVisionAids}`,
      o.socialIsolation && `Social contact: ${o.socialIsolation}`,
      o.carerStrain && `Carer strain: ${o.carerStrain}`,
      o.carerSupport && `Carer support: ${o.carerSupport}`,
      o.advanceCarePlan && `Wishes about future care: ${o.advanceCarePlan}`,
      o.escalationWishes && `Escalation wishes (e.g. hospital transfer): ${o.escalationWishes}`,
    ]);
    if (pts.length) out.push({ title: 'Older-person plan', points: pts });
  }
  const tools = Object.entries(e.plan?.riskTools ?? {}).filter(([, r]) => r?.complete);
  if (tools.length) out.push({ title: 'Risk assessments', points: tools.map(([id, r]) => `${RISK_TOOL_NAMES[id] ?? id}: ${r.score}${r.band ? ` — ${r.band}` : ''}`) });
  return out;
}

/** Display names of the admission risk tools (ids from admissions/risk/tools.ts). */
export const RISK_TOOL_NAMES: Record<string, string> = {
  morse: 'Morse Fall Scale', humptyDumpty: 'Humpty Dumpty Falls Scale', bradenQ: 'Braden Q', braden: 'Braden',
  strongKids: 'STRONGkids', mnaSf: 'MNA-SF', neonatalSkin: 'Neonatal skin check', paedVte: 'Paediatric VTE risk factors',
};

export function planSections(e: HomeCareEnrolment, group: string = 'adult'): { title: string; lines: string[] }[] {
  const pl = e.plan ?? {};
  const out: { title: string; lines: string[] }[] = [];
  const add = (title: string, lines: string[]) => { if (lines.length) out.push({ title, lines }); };
  if (group === 'child' || group === 'older') add('Age group', [AGE_GROUP_TEXT[group as 'child' | 'older']]);
  add('Health problems we are caring for', clean(pl.problems));
  add('Allergies', clean(pl.allergies));
  add('Goals of care', clean(pl.goals));
  add('What each team member will do', (pl.interventions ?? []).filter(i => i.text?.trim()).map(i => `${TEAM_ROLE_LABEL[i.role] ?? 'Team'}: ${i.text.trim()}`));
  add('Medicines at home', [...medicinePlanLines(e), ...(pl.medications ?? []).filter(m => m.name?.trim()).map(m => clean([m.name, m.dose, m.frequency, m.route, m.givenBy && `given by ${m.givenBy}`, m.notes]).join(' — '))]);
  add('Wound care', clean([pl.woundCare]));
  add('Care tasks: who does what, how often', careTaskPlanLines(e));
  add('Exercises (physiotherapy)', exercisePlanLines(e));
  add('Lab tests and swabs', labPlanLines(e));
  for (const b of ageLines(e, group)) add(b.title, b.points);
  for (const b of patientConditionSections(pl.conditions)) add(b.title, b.lines);
  add('Equipment', clean(pl.equipment));
  add('Consumables', clean(pl.consumables));
  add('Monitoring', clean([
    pl.monitoring?.vitalsFrequency && `Vital signs: ${pl.monitoring.vitalsFrequency}`,
    pl.monitoring?.record?.length ? `Recorded at visits: ${clean(pl.monitoring.record).join(', ')}` : '',
    pl.monitoring?.notes,
  ]));
  add('Diet', clean([...(e.diet?.summary ?? []), e.diet?.instructions]));
  add('Warning signs — what to do', (pl.escalation ?? []).filter(r => r.sign?.trim()).map(r => `${r.sign}: ${r.action || ESCALATION_URGENCY_LABEL[r.urgency]}`));
  add('Emergency contacts', (pl.emergencyContacts ?? []).filter(c => c.name?.trim() || c.phone?.trim()).map(c => clean([c.name, c.relationship && `(${c.relationship})`, c.phone]).join(' ')));
  add('Nearest hospital', clean([facilityLine(e)]));
  add('Infection prevention', clean(pl.infectionPrevention));
  add('Recorded after every visit', clean(pl.documentation));
  add('Review and ending home care', clean([pl.reviewCriteria && `Review: ${pl.reviewCriteria}`, pl.dischargeCriteria && `Home care ends when: ${pl.dischargeCriteria}`]));
  add('Home and access', clean([addressLine(e), e.address?.landmark && `Landmark: ${e.address.landmark}`, e.address?.accessNotes, e.address?.whoIsHome && `At home during visits: ${e.address.whoIsHome}`]));
  return out;
}

/**
 * The agreement version a document is built on: the version the enrolment's
 * agreement was signed on (so its hash still verifies), else the current one.
 */
export const agreementVersionFor = (e: Pick<HomeCareEnrolment, 'agreement'>) => agreementVersionOr(e.agreement?.agreementVersion);

/** From this age a child patient co-signs the agreement (v3 on). */
export const YOUNG_PERSON_SIGNS_FROM = 16;

/** The last day of a period of `weeks` weeks starting on `start` (YYYY-MM-DD), or undefined. */
export function periodEnd(start: string | undefined, weeks: number): string | undefined {
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return undefined;
  const t = Date.parse(`${start}T00:00:00Z`);
  if (Number.isNaN(t)) return undefined;
  return new Date(t + (weeks * 7 - 1) * 86_400_000).toISOString().slice(0, 10);
}

export function patientDocument(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date, version: string = AGREEMENT_VERSION): PatientLinkDocument {
  const f = feeSummary(e);
  const plan = planOf(e.fees);
  const profile = ageProfile(p.dateOfBirth, now);
  // v3: a patient of 16 or 17 signs too (so the document also changes at 16).
  const rules = hasSigningRules(agreementVersionOr(version));
  const youngPerson = rules && profile.group === 'child' && !!profile.age && profile.age.years >= YOUNG_PERSON_SIGNS_FROM;
  const sg = safeguardingOf(s);
  const coord = coordinatorOf(e);
  const members = (e.team ?? []).filter(m => m.response?.decision !== 'decline');
  const agreement = renderAgreement({
    practiceName: s.practiceName, practiceAddress: s.practiceAddress, practicePhone: s.practicePhone, practiceEmail: s.practiceEmail,
    patientName: patientName(p), coordinatorName: coord.name ?? '', coordinatorPhone: coord.phone || s.practicePhone,
    emergencyNumber: s.emergencyNumber, visitCancellationHours: s.visitCancellationHours, terminationNoticeDays: s.terminationNoticeDays,
    refundDays: s.refundDays, complaintsContact: s.complaintsContact, disputeVenue: s.disputeVenue,
    startDate: fmtDay(e.schedule?.startDate) || 'the agreed start date', weeks: f.weeks,
    packageTotal: naira(f.packageTotal), requiredUpfront: naira(f.requiredUpfront), upfrontLabel: f.upfrontLabel,
    nearestFacility: facilityLine(e) || 'as listed in the Care Plan',
    safeguardingLead: sg.lead ?? '', safeguardingPhone: sg.phone ?? '',
  }, profile.group, { sickleCell: sickleOn(e.plan?.conditions), ...(youngPerson ? { youngPerson: true } : {}) }, version);
  return {
    kind: 'patient',
    practice: { name: s.practiceName, address: s.practiceAddress || undefined, phone: s.practicePhone || undefined, email: s.practiceEmail || undefined, whatsapp: s.practiceWhatsApp || undefined },
    patient: {
      name: patientName(p), hospitalNumber: p.hospitalNumber || undefined, address: addressLine(e) || undefined,
      ageGroup: profile.group, assentExpected: profile.assentExpected,
    },
    // v1 / v2 documents are rebuilt exactly as they were signed (no rules in them).
    ...(rules ? { signingRules: { youngPersonSigns: youngPerson, nextOfKinOrder: profile.group !== 'child' } } : {}),
    // Plan options only (older documents are rebuilt exactly as they were signed).
    ...(plan ? { planOption: { id: plan.id, label: plan.label, weeks: plan.weeks, total: f.packageTotal } } : {}),
    safeguarding: sg,
    plan: planSections(e, profile.group),
    // A member's own weeks only when set (documents already signed are rebuilt exactly as they were).
    team: members.map(m => ({ role: roleName(m), name: m.name, visitsPerWeek: m.visitsPerWeek, feePerVisit: m.feePerVisit, isLead: !!m.isLead, ...(ownWeeks(m) != null ? { weeks: Math.min(ownWeeks(m)!, f.weeks) } : {}) })),
    schedule: {
      startDate: e.schedule?.startDate,
      // Plan options: the first period's end (renewals extend it later, outside the signed document).
      endDate: plan ? periodEnd(e.schedule?.startDate, plan.weeks) : e.schedule?.endDate,
      reviewDate: e.schedule?.reviewDate, weeks: f.weeks, visitsPerWeek: f.visitsPerWeek,
    },
    fees: {
      lines: f.lines.map(l => ({ label: l.label, amount: l.amount, note: l.basis === 'per_visit' ? `per visit · ${l.note}` : l.note })),
      perWeek: f.perWeek, perVisitAverage: f.perVisitAverage, packageTotal: f.packageTotal, requiredUpfront: f.requiredUpfront,
      upfrontLabel: f.upfrontLabel, weeks: f.weeks,
      // v1 documents are rebuilt exactly as they were signed (no notice in them).
      ...(agreement.version === AGREEMENT_VERSION_V1 ? {} : { excludedNotice: FEES_EXCLUSION_NOTICE }),
    },
    payment: { bankName: s.bankName || undefined, accountName: s.accountName || undefined, accountNumber: s.accountNumber || undefined, note: s.paymentNote || undefined },
    agreement,
  };
}

/** Strip undefined so the hash and the JSON stored are the same thing. */
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export const documentHash = (doc: MemberLinkDocument | PatientLinkDocument) => hashOf(plain(doc));

export function snapshotOf(doc: MemberLinkDocument | PatientLinkDocument, now: Date): LinkSnapshot {
  const d = plain(doc);
  return { v: 1, kind: d.kind, snapshotAt: now.toISOString(), contentHash: hashOf(d), document: d };
}

/**
 * Plan options on: the patient link carries one complete document per plan
 * (2-weekly, monthly), each with its own hash. The family chooses one and
 * signs exactly that document; the first is also the link's own document.
 */
export function patientOptionsSnapshot(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date): LinkSnapshot {
  const options = PLAN_OPTIONS.map(o => {
    const d = plain(patientDocument({ ...e, fees: { ...e.fees, planOptions: true, planChoice: o.id } }, p, s, now));
    return { id: o.id, label: o.label, weeks: o.weeks, total: d.fees.packageTotal, contentHash: hashOf(d), document: d };
  });
  return { v: 1, kind: 'patient', snapshotAt: now.toISOString(), contentHash: options[0].contentHash, document: options[0].document, options };
}

/** The document and hash the family chose (or the link's own document). */
export function chosenDocument(snap: Pick<LinkSnapshot, 'document' | 'contentHash' | 'options'>, choice: string | undefined): { document: LinkSnapshot['document']; contentHash: string } {
  const o = choice ? snap.options?.find(x => x.id === choice) : undefined;
  return o ? { document: o.document, contentHash: o.contentHash } : { document: snap.document, contentHash: snap.contentHash };
}

/** The short fee summary sent to the patient on WhatsApp. */
export function feeSummaryText(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings): string {
  const f = feeSummary(e);
  const lines = [
    `${s.practiceName} — home-care fee summary for ${patientName(p)}`,
    '',
    ...f.lines.map(l => `• ${l.label}: ${naira(l.amount)} ${l.basis === 'per_visit' ? `per visit (${l.note})` : l.note ?? ''}`.trimEnd()),
    '',
    `Per week: ${naira(f.perWeek)}`,
    ...(e.fees?.planOptions && !e.fees.planChoice
      ? [
        'Choose one plan (each paid in full before it starts, then renewed):',
        ...planOptionTotals(e).map(o => `• ${o.label} (${o.weeks} weeks): ${naira(o.total)}${o.renewal !== o.total ? `, then ${naira(o.renewal)} each renewal` : ''}`),
      ]
      : [
        `${e.fees?.planOptions ? planOf(e.fees)?.label ?? 'Plan' : 'Package'} (${f.weeks} week${f.weeks === 1 ? '' : 's'}${f.weeksAssumed ? ', assumed' : ''}): ${naira(f.packageTotal)}`,
        `To pay before care starts: ${naira(f.requiredUpfront)} — ${f.upfrontLabel}.`,
      ]),
    '',
    FEES_EXCLUSION_NOTICE,
  ];
  if (s.bankName && s.accountNumber) lines.push('', `Pay to: ${s.accountName} · ${s.bankName} · ${s.accountNumber}`);
  if (s.paymentNote) lines.push(s.paymentNote);
  return lines.join('\n');
}
