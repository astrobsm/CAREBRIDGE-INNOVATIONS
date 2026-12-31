/**
 * Follow-up tracker (owner request 30 Dec 2026): every follow-up visit that is
 * due from a condition review or a discharge summary, in one list — due today
 * (or a little late), due this week, and missed. Pure: the page and the
 * patient-page flag load the records and call followUpItems().
 *
 * Where the visits come from (no second schedule is invented):
 *   - condition reviews: the follow-up visits saved with the review
 *     (StoredProcedureReview.followUp), using each visit's booking schedule
 *     (types.ts FollowUpSchedule). Days count from the review. Only the
 *     newest review of a condition counts: a newer review replaces the older
 *     one's visits. Visits with no schedule (text only) and inpatient
 *     frequencies ("ward") are not tracked; a "recall" with a due day is
 *     listed as "to confirm".
 *   - discharge summaries: their follow-up appointments (scheduledDate).
 *   - operations (owner 31 Dec 2026): the post-op visits of the surgery's
 *     follow-up plan (Surgery.followUpPlan, built and booked by the surgery
 *     journey: journey/followUpPlan.ts + followUpBooking.ts). Each item with a
 *     planned date is tracked; a visit already booked in the diary is shown
 *     as booked; a recall is "to confirm"; cancelled or stopped items are not
 *     listed.
 *
 * When a visit counts as attended: the patient has any later encounter (a
 * clinic note, a review, a ward round note…) or a diary appointment that was
 * checked in or completed, dated after the review/discharge and no more than
 * FOLLOW_UP_RULES.attendWindowDaysBefore days before the due date. A
 * discharge appointment already marked completed is attended; one marked
 * missed is missed.
 *
 * Nothing is ever sent: the WhatsApp message is opened for staff to send.
 * Owner-confirmed 31 Dec 2026 (all PR #308 items, plus the post-op visits).
 */
import { format } from 'date-fns';
import type { FollowUpVisit } from '../clinical/procedureReview/types';

/** Owner-confirmed 31 Dec 2026: no "Draft rules" badge. */
export const FOLLOW_UP_TRACKER_CONFIRMED = true;

export const FOLLOW_UP_RULES = {
  /** A visit more than this many days late is "missed" (owner, 30 Dec 2026). */
  missedAfterDays: 3,
  /** A visit this many days before the due date still counts as attending it. */
  attendWindowDaysBefore: 3,
  /** "This week": due in the next this-many days. */
  weekAheadDays: 7,
  /** Missed visits older than this are no longer listed. */
  missedLookbackDays: 90,
} as const;

const DAY = 86_400_000;

export interface ReviewSource {
  encounterId: string;
  patientId: string;
  moduleId: string;
  /** "Venous leg ulcer review". */
  label: string;
  /** When the review was done (ISO). */
  at: string;
  status: string;
  followUp: FollowUpVisit[];
}

export interface DischargeSource {
  id: string;
  patientId: string;
  dischargeDate: string | Date;
  appointments: Array<{
    id: string;
    type?: string;
    department?: string;
    scheduledDate: string | Date;
    status?: string;
    instructions?: string;
  }>;
}

/** An operation's post-op follow-up plan (Surgery.followUpPlan), as the tracker reads it. */
export interface OperationSource {
  surgeryId: string;
  patientId: string;
  procedureName: string;
  /** When the operation was done (journey/procedureLink operationDate). */
  operatedAt: string | Date;
  items: Array<{
    key: string;
    when: string;
    purpose: string;
    /** yyyy-MM-dd; undefined until the discharge date is known, or an untimed recall. */
    dueDate?: string;
    status: 'booked' | 'pending_discharge' | 'recall' | 'cancelled' | 'stopped';
  }>;
}

/** Something that shows the patient came back: an encounter or an attended diary appointment. */
export interface VisitEvent {
  patientId: string;
  at: string | Date;
  /** The encounter itself (a review is not its own follow-up). */
  id?: string;
}

export type FollowUpGroup = 'missed' | 'today' | 'week';

export interface FollowUpItem {
  key: string;
  patientId: string;
  source: 'review' | 'discharge' | 'operation';
  sourceId: string;
  /** An operation's visit already booked in the diary. */
  booked?: boolean;
  /** "Venous leg ulcer review" or "Discharge: Plastic surgery clinic". */
  what: string;
  purpose: string;
  /** The due day, yyyy-MM-dd (local). */
  due: string;
  /** Days late (0 = today; negative = still to come). */
  daysLate: number;
  group: FollowUpGroup;
  /** A conditional "recall" visit: confirm it is still wanted. */
  toConfirm?: boolean;
  /** A wound condition: the message asks the patient to come with the dressing on. */
  wound: boolean;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const toDate = (v: string | Date | undefined | null): Date | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayDiff = (a: Date, b: Date) => Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / DAY);

const WOUND_RE = /ulcer|wound|sore|burn|fournier|hidradenitis|keloid|graft|cellulitis|abscess|fracture|sjs|drug_reaction|albinism|scalp|hand_infection|tendon|abdominal/i;
export const isWoundModule = (moduleId: string) => WOUND_RE.test(moduleId);

/** The days (from the review) a visit is due on, as the schedule books them. */
export function scheduledDays(v: FollowUpVisit): { days: number[]; toConfirm: boolean } {
  const s = v.schedule;
  if (!s) return { days: [], toConfirm: false };
  switch (s.kind) {
    case 'once': return { days: [s.startDay], toConfirm: false };
    case 'multi': return { days: [...s.days].sort((a, b) => a - b), toConfirm: false };
    case 'next': return { days: [s.startDay], toConfirm: false };
    case 'recall': return { days: s.dueDay != null ? [s.dueDay] : [], toConfirm: true };
    default: return { days: [], toConfirm: false };
  }
}

/** True when the patient came back after `after`, no earlier than the window before `due`. */
export function attended(events: VisitEvent[], patientId: string, after: Date, due: Date, excludeId?: string): boolean {
  const from = addDays(due, -FOLLOW_UP_RULES.attendWindowDaysBefore).getTime();
  return events.some(e => {
    if (e.patientId !== patientId || (excludeId && e.id === excludeId)) return false;
    const t = toDate(e.at)?.getTime();
    return t != null && t > after.getTime() && t >= from;
  });
}

function groupOf(daysLate: number): FollowUpGroup | null {
  if (daysLate > FOLLOW_UP_RULES.missedAfterDays) return daysLate <= FOLLOW_UP_RULES.missedLookbackDays ? 'missed' : null;
  if (daysLate >= 0) return 'today';
  if (-daysLate <= FOLLOW_UP_RULES.weekAheadDays) return 'week';
  return null;
}

const USABLE_STATUS = new Set(['pending_review', 'signed']);

/** Every follow-up visit due today, this week or missed, most urgent first. */
export function followUpItems(input: {
  reviews: ReviewSource[];
  discharges: DischargeSource[];
  /** Operations' post-op visits (owner 31 Dec 2026). */
  operations?: OperationSource[];
  events: VisitEvent[];
  now?: Date;
}): FollowUpItem[] {
  const now = input.now ?? new Date();
  const out: FollowUpItem[] = [];

  // The newest usable review of each condition, per patient.
  const newest = new Map<string, ReviewSource>();
  for (const r of input.reviews) {
    if (!USABLE_STATUS.has(r.status)) continue;
    const k = `${r.patientId}|${r.moduleId}`;
    const cur = newest.get(k);
    if (!cur || r.at > cur.at) newest.set(k, r);
  }
  for (const r of newest.values()) {
    const from = toDate(r.at);
    if (!from) continue;
    r.followUp.forEach((v, i) => {
      const { days, toConfirm } = scheduledDays(v);
      // The first visit of this line not yet attended.
      const due = days.map(d => addDays(from, d)).find(d => !attended(input.events, r.patientId, from, d, r.encounterId));
      if (!due) return;
      const daysLate = dayDiff(now, due);
      const group = groupOf(daysLate);
      if (!group) return;
      out.push({
        key: `rv:${r.encounterId}:${i}`, patientId: r.patientId, source: 'review', sourceId: r.encounterId,
        what: r.label, purpose: v.purpose, due: format(due, 'yyyy-MM-dd'), daysLate, group,
        ...(toConfirm ? { toConfirm } : {}), wound: isWoundModule(r.moduleId),
      });
    });
  }

  for (const d of input.discharges) {
    const discharged = toDate(d.dischargeDate);
    for (const a of d.appointments ?? []) {
      const due = toDate(a.scheduledDate);
      if (!due || !discharged) continue;
      const status = (a.status ?? 'scheduled').toLowerCase();
      if (status === 'completed' || status === 'rescheduled' || status === 'cancelled') continue;
      if (status !== 'missed' && attended(input.events, d.patientId, discharged, due)) continue;
      const daysLate = dayDiff(now, due);
      const group = status === 'missed' ? (daysLate <= FOLLOW_UP_RULES.missedLookbackDays ? 'missed' : null) : groupOf(daysLate);
      if (!group) continue;
      const where = [a.type, a.department].filter(Boolean).join(', ');
      out.push({
        key: `dc:${d.id}:${a.id}`, patientId: d.patientId, source: 'discharge', sourceId: d.id,
        what: `Discharge follow-up${where ? `: ${where}` : ''}`, purpose: a.instructions?.trim() || 'Review after discharge',
        due: format(due, 'yyyy-MM-dd'), daysLate, group, wound: /wound|dressing|burn|graft|ulcer/i.test(`${where} ${a.instructions ?? ''}`),
      });
    }
  }

  // Operations: the post-op visits of each surgery's follow-up plan (the surgery journey's own schedule).
  for (const o of input.operations ?? []) {
    const operated = toDate(o.operatedAt);
    if (!operated) continue;
    for (const v of o.items) {
      if (v.status === 'cancelled' || v.status === 'stopped' || !v.dueDate) continue;
      const [y, m, d] = v.dueDate.split('-').map(Number);
      const due = new Date(y, (m ?? 1) - 1, d ?? 1);
      if (Number.isNaN(due.getTime()) || attended(input.events, o.patientId, operated, due)) continue;
      const daysLate = dayDiff(now, due);
      const group = groupOf(daysLate);
      if (!group) continue;
      out.push({
        key: `op:${o.surgeryId}:${v.key}`, patientId: o.patientId, source: 'operation', sourceId: o.surgeryId,
        what: `After the operation: ${o.procedureName}${v.when ? ` (${v.when})` : ''}`, purpose: v.purpose || 'Post-operative review',
        due: format(due, 'yyyy-MM-dd'), daysLate, group,
        ...(v.status === 'recall' ? { toConfirm: true } : {}), ...(v.status === 'booked' ? { booked: true } : {}),
        wound: /wound|dressing|graft|flap|burn|ulcer|suture|stitch|drain/i.test(`${o.procedureName} ${v.purpose}`),
      });
    }
  }

  const rank: Record<FollowUpGroup, number> = { missed: 0, today: 1, week: 2 };
  return out.sort((a, b) => rank[a.group] - rank[b.group] || b.daysLate - a.daysLate || a.due.localeCompare(b.due));
}

export const GROUP_LABEL: Record<FollowUpGroup, string> = {
  missed: `Missed (more than ${FOLLOW_UP_RULES.missedAfterDays} days late)`,
  today: 'Due today or a few days late',
  week: `Due in the next ${FOLLOW_UP_RULES.weekAheadDays} days`,
};

/** "Due today", "2 days late", "in 3 days", "missed: 9 days ago". */
export function dueText(it: Pick<FollowUpItem, 'daysLate' | 'group'>): string {
  if (it.group === 'missed') return `missed: due ${it.daysLate} days ago`;
  if (it.daysLate === 0) return 'due today';
  if (it.daysLate > 0) return `${it.daysLate} day${it.daysLate === 1 ? '' : 's'} late`;
  return `in ${-it.daysLate} day${it.daysLate === -1 ? '' : 's'}`;
}

/** The WhatsApp message for one visit. Staff open it and send it themselves. */
export function followUpMessage(args: {
  firstName?: string;
  item: Pick<FollowUpItem, 'due' | 'group' | 'purpose' | 'wound'>;
  place?: string;
}): string {
  const first = (args.firstName || '').trim().split(/\s+/)[0] || 'there';
  const [y, m, d] = args.item.due.split('-').map(Number);
  const day = format(new Date(y, m - 1, d), 'EEEE, d MMMM yyyy');
  const place = args.place?.trim() || 'the clinic';
  const bring = ['your hospital card', 'all the medicines you are taking', 'any test results or scans'];
  const lines = args.item.group === 'missed'
    ? [
        `Dear ${first},`,
        '',
        `We were expecting you for your follow-up visit at ${place} on ${day}, and we did not see you.`,
        'Please reply to this message so we can give you a new day. If you are unwell, please come to the clinic or call us.',
      ]
    : [
        `Dear ${first},`,
        '',
        `This is a reminder of your follow-up visit at ${place} on ${day}.`,
        `Please bring ${bring.slice(0, -1).join(', ')} and ${bring[bring.length - 1]}.`,
        ...(args.item.wound ? ['Please come with your dressing on; we will change it here.'] : []),
        '',
        'Please reply to confirm, or tell us if this day does not suit you.',
      ];
  return [...lines, '', 'CareBridge Health'].join('\n');
}
