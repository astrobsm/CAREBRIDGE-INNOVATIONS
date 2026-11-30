/**
 * Implants in situ: one register per patient, derived from
 *   1. the treatment histories in the clerkings (implants placed minus
 *      implants removed, in date order, per complaint);
 *   2. this practice's own completed operations with "implant left in place"
 *      (Surgery.implantPlaced; the type, site and side read from the
 *      procedure name) and its implant-removal operations;
 *   3. the clinician's corrections and additions (patientImplants rows: a row
 *      with derivedKey corrects a derived entry; one without adds an implant).
 * Pure. Shown on the patient page, the clinical summary and the pre-op package
 * ("Antibiotic cement spacer, left knee, since 12 Oct 2026").
 */
import type { ComplaintEntry } from '../clerking/types';
import { chronological } from './priorTreatment';
import { ALL_IMPLANTS, IMPLANT_BY_LABEL, approxToDate, formatApprox, procedureKinds, type ApproxDate } from './vocabulary';

export type ImplantStatus = 'in_situ' | 'removed' | 'not_present';

/** A clinician's correction or addition (Dexie patientImplants, Supabase patient_implants). */
export interface PatientImplantRecord {
  id: string;
  patientId: string;
  hospitalId?: string;
  /** The derived entry this row corrects; absent for an implant added by hand. */
  derivedKey?: string;
  /** vocabulary IMPLANT_TYPES label. */
  type: string;
  site?: string;
  side?: string;
  placedOn?: ApproxDate;
  placedWhere?: string;
  status: ImplantStatus;
  removedOn?: ApproxDate;
  note?: string;
  authorId: string;
  authorName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImplantEntry {
  key: string;
  type: string;
  site?: string;
  side?: string;
  since?: ApproxDate;
  placedWhere?: string;
  source: 'history' | 'surgery' | 'manual';
  /** Where it came from, for the clinician ("Treatment history, clerking 3 Nov 2026"). */
  sourceLabel: string;
  status: ImplantStatus;
  removedOn?: ApproxDate;
  note?: string;
  /** The patientImplants row behind it (a correction or a manual entry). */
  recordId?: string;
}

export interface RegisterInput {
  /** Clerkings with their complaints (initial clerking data, follow-ups' new complaints), any order. */
  clerkings: Array<{ encounterId: string; at: string; complaints: ComplaintEntry[] }>;
  surgeries?: Array<{ id: string; procedureName: string; status: string; implantPlaced?: boolean; actualEndTime?: Date | string; scheduledDate?: Date | string }>;
  records?: PatientImplantRecord[];
}

const SIDE_RE: Array<[string, RegExp]> = [['Bilateral', /\b(bilateral|both)\b/i], ['Left', /\b(left|lt)\b/i], ['Right', /\b(right|rt)\b/i]];
const SITE_RE: Array<[string, RegExp]> = [
  ['Knee', /\b(knee|tka|tkr|patella)\b/i], ['Hip', /\b(hip|tha|thr|acetabul)/i], ['Thigh / femur', /\b(femur|femoral)\b/i], ['Leg / tibia', /\b(tibia|tibial|fibula|leg)\b/i],
  ['Ankle', /\b(ankle|malleol)/i], ['Foot', /\b(foot|calcane|metatars)/i], ['Wrist', /\bwrist\b/i], ['Finger(s) / thumb', /\b(finger|thumb|digit|phalan)/i],
  ['Hand', /\b(hand|metacarp)/i], ['Forearm', /\b(forearm|radius|radial|ulna)\b/i], ['Arm / humerus', /\b(humerus|humeral|arm)\b/i], ['Elbow', /\belbow|olecran/i],
  ['Shoulder', /\b(shoulder|clavicle)\b/i], ['Breast', /\bbreast\b/i], ['Abdominal wall', /\b(abdominal|hernia)\b/i], ['Head / scalp', /\bscalp\b/i], ['Face', /\b(face|mandible|maxilla|zygoma)/i],
];
const TYPE_RE: Array<[string, RegExp]> = [
  ['Antibiotic-loaded cement spacer', /\bspacer\b/i], ['Antibiotic beads', /\bbeads?\b/i], ['Intramedullary nail', /\b(nail|nailing|im nail)\b/i],
  ['External fixator', /\b(external fix|ex-?fix|ilizarov)/i], ['K-wires', /\bk-?wires?\b/i], ['Tension-band wire', /\btension.band/i], ['Cerclage wire', /\bcerclage\b/i],
  ['Plate and screws', /\b(orif|plat(e|ing))\b/i], ['Arthroplasty components — TKA', /\b(tka|tkr|total knee)\b/i], ['Arthroplasty components — THA', /\b(tha|thr|total hip)\b/i],
  ['Hemiarthroplasty', /\bhemiarthroplasty\b/i], ['Tissue expander', /\bexpander\b/i], ['Breast implant', /\bbreast (implant|augment)/i], ['Mesh', /\bmesh\b/i],
  ['Tendon spacer (Hunter rod)', /\b(hunter|silicone) rod\b/i], ['Suture anchors', /\banchors?\b/i], ['Screws alone', /\bscrews?\b/i],
];

export const sideFromText = (s: string) => SIDE_RE.find(([, re]) => re.test(s))?.[0];
export const siteFromText = (s: string) => SITE_RE.find(([, re]) => re.test(s))?.[0];
/** Implant types a procedure name implies ("ORIF left distal radius" → plate and screws). */
export function implantTypesFromText(s: string): string[] {
  const out: string[] = [];
  for (const [label, re] of TYPE_RE) if (re.test(s) && !out.includes(label)) out.push(label);
  // "Plate and screws" already covers its screws.
  return out.includes('Plate and screws') || out.includes('Intramedullary nail') ? out.filter(x => x !== 'Screws alone') : out;
}

const isRemoval = (name: string) => procedureKinds(name).includes('Implant removal') || /\b(spacer|expander|rod|nail|plate|wire|fixator)s? (removal|exchange)\b|\bremov(al|e) of (the )?(spacer|expander|rod|fixator|wires?)\b/i.test(name);

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (v?: Date | string): ApproxDate | undefined => {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : { value: isoDay(d), precision: 'day' };
};
const fmtAt = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Build the register: in situ first (newest first), then removed / not present. */
export function deriveImplantRegister(input: RegisterInput): ImplantEntry[] {
  const bySig = new Map<string, ImplantEntry>();
  const sig = (e: Pick<ImplantEntry, 'type' | 'site' | 'side' | 'since'>) => [e.type, e.site ?? '', e.side ?? '', e.since?.value ?? ''].join('|');

  // 1. Treatment histories (later clerkings win for the same implant).
  for (const c of [...input.clerkings].sort((a, b) => a.at.localeCompare(b.at))) {
    for (const complaint of c.complaints ?? []) {
      const pt = complaint.priorTreatment;
      if (!pt?.interventions?.length) continue;
      const local: ImplantEntry[] = [];
      for (const x of chronological(pt.interventions)) {
        const removed = x.implantsRemoved ?? [];
        const live = local.filter(e => e.status === 'in_situ');
        if (removed.includes(ALL_IMPLANTS)) live.forEach(e => { e.status = 'removed'; e.removedOn = x.date; });
        else for (const r of removed) { const hit = [...live].reverse().find(e => e.type === r && e.status === 'in_situ'); if (hit) { hit.status = 'removed'; hit.removedOn = x.date; } }
        (x.implantsPlaced ?? []).forEach((label, n) => local.push({
          key: `hx:${complaint.uid}:${x.uid}:${n}`, type: label, site: pt.site, side: pt.side, since: x.date,
          placedWhere: [x.where && x.where !== 'Unknown' ? x.where : '', x.facility?.trim()].filter(Boolean).join(', ') || undefined,
          source: 'history', sourceLabel: `Treatment history (${complaint.label}), clerking ${fmtAt(c.at)}`, status: 'in_situ',
        }));
      }
      for (const e of local) bySig.set(sig(e), e);
    }
  }
  const entries = [...bySig.values()];

  // 2. This practice's operations, oldest first.
  const ops = (input.surgeries ?? []).filter(s => s.status === 'completed')
    .map(s => ({ s, at: new Date(s.actualEndTime ?? s.scheduledDate ?? 0).getTime() }))
    .sort((a, b) => a.at - b.at);
  for (const { s } of ops) {
    const name = s.procedureName || '';
    const side = sideFromText(name), site = siteFromText(name);
    const when = dayOf(s.actualEndTime ?? s.scheduledDate);
    if (isRemoval(name)) {
      const types = implantTypesFromText(name);
      const here = (e: ImplantEntry) => e.status === 'in_situ' && (!side || !e.side || e.side === side) && (!site || !e.site || e.site === site);
      const hits = entries.filter(e => here(e) && (!types.length || /\b(all|implants|metalwork|hardware)\b/i.test(name) || types.includes(e.type)));
      hits.forEach(e => { e.status = 'removed'; e.removedOn = when; });
      // A removal that also places something (spacer exchange, "removal and spacer") continues below.
      if (!s.implantPlaced) continue;
    }
    if (!s.implantPlaced) continue;
    const types = implantTypesFromText(name).filter(t => !(isRemoval(name) && !/spacer|beads?/i.test(t)));
    (types.length ? types : ['Other implant']).forEach((type, n) => entries.push({
      key: `op:${s.id}:${n}`, type, site, side, since: when, placedWhere: 'This practice',
      source: 'surgery', sourceLabel: `Operation here: ${name}`, status: 'in_situ',
    }));
  }

  // 3. Corrections and additions.
  const out: ImplantEntry[] = [];
  const records = input.records ?? [];
  for (const e of entries) {
    const r = records.filter(x => x.derivedKey === e.key).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).pop();
    out.push(r ? { ...e, type: r.type || e.type, site: r.site ?? e.site, side: r.side ?? e.side, since: r.placedOn ?? e.since, status: r.status, removedOn: r.removedOn ?? e.removedOn, note: r.note, recordId: r.id } : e);
  }
  for (const r of records.filter(x => !x.derivedKey)) {
    out.push({ key: `rec:${r.id}`, type: r.type, site: r.site, side: r.side, since: r.placedOn, placedWhere: r.placedWhere, source: 'manual', sourceLabel: `Added by ${r.authorName || 'a clinician'}`, status: r.status, removedOn: r.removedOn, note: r.note, recordId: r.id });
  }
  const rank = (s: ImplantStatus) => (s === 'in_situ' ? 0 : s === 'removed' ? 1 : 2);
  const t = (e: ImplantEntry) => approxToDate(e.since)?.getTime() ?? 0;
  return out.sort((a, b) => rank(a.status) - rank(b.status) || t(b) - t(a));
}

export const inSitu = (register: ImplantEntry[]) => register.filter(e => e.status === 'in_situ');

/** The register's name for an implant ("Antibiotic cement spacer", "TKA components"). */
export function implantName(type: string): string {
  if (IMPLANT_BY_LABEL[type]?.id === 'cement_spacer') return 'Antibiotic cement spacer';
  return type.replace(/^Arthroplasty components — (.+)$/, '$1 components');
}

/** "Antibiotic cement spacer, left knee, since 12 Oct 2026". */
export function implantText(e: Pick<ImplantEntry, 'type' | 'site' | 'side' | 'since' | 'status' | 'removedOn'>): string {
  const side = e.side && !['Not applicable', 'Midline'].includes(e.side) ? e.side.toLowerCase() : '';
  const site = e.site ? e.site.charAt(0).toLowerCase() + e.site.slice(1) : '';
  const where = [side, site].filter(Boolean).join(' ');
  const since = formatApprox(e.since);
  const tail = e.status === 'removed' ? `removed${formatApprox(e.removedOn) ? ` ${formatApprox(e.removedOn)}` : ''}` : e.status === 'not_present' ? 'recorded in error' : since ? `since ${since}` : '';
  return [implantName(e.type), where, tail].filter(Boolean).join(', ');
}

/** The one-line summary for headers and the pre-op package. */
export const implantsSummary = (register: ImplantEntry[]) => inSitu(register).map(implantText);
