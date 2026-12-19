/**
 * What a member's visit-log link shows, built on the coordinator's device
 * and frozen with the link. Pure. Starts from the member's duty document
 * (documents.memberDocument: minimum necessary, HIV only for members it is
 * shared with) and adds the visit checklist, the home GPS, the plan's home
 * medicines, the red-flag questions and the pain tool for the patient's age.
 */

import { hashOf } from '../../surgery/preop/sha256';
import { WOUND_FORMULARY } from '../../../data/woundFormulary';
import { ageProfile } from '../ageProfile';
import { hivSharedWith, redactHiv, mentionsHiv, SICKLE_RED_FLAGS, HIV_RED_FLAGS, sickleOn, hivOn } from '../conditions';
import { memberDocument, type PatientBasics } from '../documents';
import { doneByName, isHivMedicine, memberTasks, stepBlocks, taskLine } from '../careTasks';
import type { HomeCareEnrolment, HomeCareSettings, TeamMember } from '../types';
import { readPattern } from './schedule';
import { AWAY_THRESHOLD_M, MAX_VISITS_PER_DAY, type PainTool, type VisitLinkDocument, type VisitLinkSnapshot, type VisitWoundProduct } from './visitTypes';

/** The formulary for the wound section, the products on this member's wound tasks marked planned. */
export function woundProductsFor(planned: string[]): VisitWoundProduct[] {
  const on = new Set(planned);
  return WOUND_FORMULARY.map(p => ({ id: p.id, name: p.name, role: p.role, ...(on.has(p.id) ? { planned: true } : {}) }));
}

const clean = (xs: (string | undefined | null)[]) => xs.map(x => (x ?? '').trim()).filter(Boolean);

/** The pain tool for this patient: the child plan's choice, else by age. */
export function painToolFor(e: HomeCareEnrolment, p: PatientBasics, now: Date): PainTool {
  const prof = ageProfile(p.dateOfBirth, now);
  if (prof.group === 'child') {
    const chosen = e.plan?.paediatric?.painTool;
    if (chosen) return chosen;
    return (prof.age?.years ?? 0) < 3 ? 'FLACC' : 'Wong-Baker FACES';
  }
  if (prof.group === 'older' && e.plan?.older?.cognition && /dementia|confus|delirium|cannot (speak|communicate)/i.test(e.plan.older.cognition)) return 'PAINAD';
  return 'Numeric 0–10';
}

/** The visit checklist: the member's duties (one per line) and the plan's interventions for their role. */
export function memberServices(e: HomeCareEnrolment, m: TeamMember): string[] {
  const hiv = hivSharedWith(m);
  // The member's care tasks come first, word for word (the tracking matches them by text).
  const tasks = memberTasks(e, m).filter(t => hiv || !isHivMedicine(t)).map(taskLine);
  const lines = [
    ...tasks,
    ...(m.duties ?? '').split(/\n+|;\s*/),
    ...(e.plan?.interventions ?? []).filter(i => i.role === m.role).map(i => i.text),
  ].map(s => s.replace(/^[-•*\d.)\s]+/, '').trim()).filter(s => s.length >= 2);
  const unique = [...new Map(lines.map(l => [l.toLowerCase(), l])).values()];
  const kept = hiv ? unique : redactHiv(unique);
  return kept.length ? kept.slice(0, 40) : ['Visit and assessment as planned'];
}

export function visitDocument(e: HomeCareEnrolment, m: TeamMember, p: PatientBasics, s: HomeCareSettings, now: Date): VisitLinkDocument {
  const md = memberDocument(e, m, p, s, now);
  const hiv = hivSharedWith(m);
  const gps = e.address?.gps;
  const flags = [
    ...md.escalation,
    // Condition red flags not already in the plan's escalation list.
    ...(sickleOn(e.plan?.conditions) ? SICKLE_RED_FLAGS : []).map(r => ({ sign: r.sign, action: r.action, urgency: r.urgency })),
    ...(hivOn(e.plan?.conditions) && hiv ? HIV_RED_FLAGS : []).map(r => ({ sign: r.sign, action: r.action, urgency: r.urgency })),
  ];
  const seen = new Set<string>();
  const redFlags = flags.filter(r => { const k = r.sign.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 60).map((r, i) => ({ id: `r${i + 1}`, sign: r.sign, action: r.action || '', urgency: r.urgency }));
  const meds = (e.plan?.medications ?? []).filter(x => x.name?.trim())
    .filter(x => hiv || !mentionsHiv(`${x.name} ${x.notes ?? ''}`))
    .slice(0, 30)
    .map((x, i) => ({ id: `m${i + 1}`, name: x.name.trim(), detail: clean([x.dose, x.frequency, x.route, x.givenBy && `given by ${x.givenBy}`]).join(' · ') || undefined }));
  // Prescribed medicines in the plan (every giver), first; HIV medicines only where HIV is shared.
  const rxMeds = (e.plan?.careTasks ?? []).filter(t => t?.kind === 'medicine' && t.rx && (hiv || !isHivMedicine(t)))
    .map((t, i) => ({ id: `rx${i + 1}`, name: `${t.rx!.name} ${t.rx!.dosage}`.trim(), detail: clean([t.rx!.route, t.rx!.frequency, t.rx!.duration && `for ${t.rx!.duration}`, `given by ${doneByName(e, t.doneBy)}`]).join(' · ') }));
  meds.unshift(...rxMeds);
  meds.splice(30);
  const woundTasks = memberTasks(e, m).filter(t => t.kind === 'wound');
  const woundTask = woundTasks.length > 0;
  const woundText = e.plan?.woundCare?.trim();
  const reading = readPattern(m.visitPattern, m.visitsPerWeek);
  return {
    kind: 'visit_log',
    practice: { name: s.practiceName, phone: s.practicePhone || undefined },
    patient: {
      name: md.patient.name, age: md.patient.age, sex: md.patient.sex, ageGroup: md.patient.ageGroup,
      address: md.patient.address, landmark: md.patient.landmark, accessNotes: md.patient.accessNotes, whoIsHome: md.patient.whoIsHome,
      home: gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lng) ? { lat: gps.lat, lng: gps.lng, accuracyM: gps.accuracyM } : undefined,
      allergies: md.patient.allergies, diagnosisSummary: md.patient.diagnosisSummary, weightKg: md.patient.weightKg,
    },
    member: {
      id: m.id, name: m.name, role: md.member.role, duties: md.member.duties,
      visitsPerWeek: m.visitsPerWeek, visitMinutes: m.visitMinutes, visitPattern: m.visitPattern || undefined,
    },
    schedule: { ...md.schedule, whenText: reading.readAs },
    services: memberServices(e, m).map((text, i) => ({ id: `s${i + 1}`, text })),
    medicines: meds,
    redFlags,
    // Staff give medicines from the prescription line on their checklist; the home steps are for the family.
    precautions: [...stepBlocks(memberTasks(e, m).filter(t => t.kind !== 'medicine')), ...md.agePrecautions, ...md.conditions],
    painTool: painToolFor(e, p, now),
    woundCare: !!woundText || woundTask || m.role === 'wound_care_nurse',
    woundCareText: woundText || undefined,
    woundProducts: woundProductsFor(woundTasks.flatMap(t => t.products ?? [])),
    coordinator: md.coordinator,
    nearestFacility: md.nearestFacility,
    emergencyNumber: s.emergencyNumber || '112',
    thresholds: { awayM: AWAY_THRESHOLD_M, maxPerDay: MAX_VISITS_PER_DAY },
  };
}

const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function visitSnapshotOf(doc: VisitLinkDocument, now: Date): VisitLinkSnapshot {
  const d = plain(doc);
  return { v: 1, kind: 'visit_log', snapshotAt: now.toISOString(), contentHash: hashOf(d), document: d };
}
