/**
 * MDT entries in the rest of the record. Pure:
 *
 *   mdtHref                    the patient's MDT entries page (optionally one entry)
 *   mdtTimelineItems           items for the patient timeline (patientTimeline.ts)
 *   mdtScribeText              the MDT REVIEWS block of the scribe summary
 *   mdtSnapshotItems           items for the review-share snapshot (summaryBuilder.ts)
 *   mdtTodayTasks              Today tasks: recommendations to action, harmonisation awaiting approval
 *   mdtNeedsAction             what the ward round shows for one patient
 */
import { format } from 'date-fns';
import { medText } from './medParse';
import { MDT_SETTING_LABEL, openAdvice, type MdtEntry } from './records';

type Row = Record<string, unknown>;
type DayKey = string;

const q = encodeURIComponent;
export const mdtHref = (patientId: string, entryId?: string) => `/patients/${q(patientId)}/mdt${entryId ? `?entry=${q(entryId)}` : ''}`;
export const newMdtHref = (patientId: string) => `/patients/${q(patientId)}/mdt?new=1`;

const dateOf = (v: unknown) => { const d = new Date(String(v ?? '')); return Number.isNaN(d.getTime()) ? null : d; };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const doctor = (e: Pick<MdtEntry, 'mdtDoctorName' | 'mdtDoctorDesignation'>) => [e.mdtDoctorName, e.mdtDoctorDesignation].filter(Boolean).join(', ');

/** The harmonisation in a few words. */
export function harmonisationWords(e: Pick<MdtEntry, 'harmonisationStatus' | 'harmonisation'>): string {
  if (e.harmonisationStatus === 'approved') return `medicines harmonised (approved by ${e.harmonisation.approvedByName || 'a doctor'})`;
  if (e.harmonisationStatus === 'not_needed') return 'no medicine changes';
  const changes = e.harmonisation.lines.filter(l => l.action !== 'continue').length;
  return `medicine harmonisation awaiting approval (${plural(changes, 'change')})`;
}

export interface MdtTimelineItem {
  id: string; kind: 'mdt'; at: Date | null; title: string; detail?: string; summary?: string; status?: string; href: string;
}

export function mdtTimelineItems(patientId: string, entries: MdtEntry[] = []): MdtTimelineItem[] {
  return entries.map(e => {
    const open = openAdvice(e).length;
    return {
      id: `mdt:${e.id}`, kind: 'mdt' as const, at: dateOf(e.reviewedAt) ?? dateOf(e.createdAt),
      title: `MDT review: ${e.specialty}${e.mdtDoctorName ? ` — ${e.mdtDoctorName}` : ''}`,
      detail: [e.impression, e.diagnoses.length ? e.diagnoses.join('; ') : null, plural(e.recommendations.length + e.investigations.length, 'recommendation'),
        open ? `${open} to action` : null, harmonisationWords(e), e.inputMode === 'scan' ? 'scanned note' : null, e.authorName && `recorded by ${e.authorName}`]
        .filter(Boolean).join(' · ') || undefined,
      status: e.harmonisationStatus === 'pending' ? 'pending approval' : undefined,
      href: mdtHref(patientId, e.id),
    };
  });
}

/** The MDT REVIEWS block for the scribe summary ('' when there are none). Newest first. */
export function mdtScribeText(entries: MdtEntry[] = []): string {
  if (!entries.length) return '';
  const sorted = [...entries].sort((a, b) => (dateOf(b.reviewedAt)?.getTime() ?? 0) - (dateOf(a.reviewedAt)?.getTime() ?? 0));
  let out = `**MDT REVIEWS** (${sorted.length})\n${'─'.repeat(40)}\n`;
  sorted.forEach((e, i) => {
    const at = dateOf(e.reviewedAt);
    out += `\n  [${i + 1}] ${e.specialty} — ${doctor(e) || 'MDT doctor'}${at ? ` — ${format(at, 'dd/MM/yyyy HH:mm')}` : ''} (${MDT_SETTING_LABEL[e.setting] ?? e.setting})\n`;
    if (e.reason) out += `      Question: ${e.reason}\n`;
    if (e.findings) out += `      Findings: ${e.findings}\n`;
    if (e.impression || e.diagnoses.length) out += `      Impression: ${[e.impression, ...e.diagnoses].filter(Boolean).join('; ')}\n`;
    const advice = [...e.recommendations, ...e.investigations];
    if (advice.length) out += `      Recommendations: ${advice.map(a => `${a.text}${a.decision ? ` [${a.decision.decision}]` : ' [to action]'}`).join('; ')}\n`;
    if (e.prescriptions.length) out += `      MDT prescription: ${e.prescriptions.map(p => `${p.action} ${medText(p)}`).join('; ')}\n`;
    if (e.followUp) out += `      Follow-up: ${e.followUp}\n`;
    out += `      Medicines: ${harmonisationWords(e)}\n`;
  });
  return `${out}\n`;
}

export interface MdtSnapItem { title: string; date?: string; subtitle?: string; status?: string; fields: { label: string; value: string }[] }

/** Review-share snapshot items from the raw rows (newest first). */
export function mdtSnapshotItems(rows: Row[] = []): MdtSnapItem[] {
  const entries = rows as unknown as MdtEntry[];
  return [...entries].sort((a, b) => (dateOf(b.reviewedAt)?.getTime() ?? 0) - (dateOf(a.reviewedAt)?.getTime() ?? 0)).map(e => {
    const f: { label: string; value: string }[] = [];
    const add = (label: string, v?: string | null) => { if (v && v.trim()) f.push({ label, value: v.trim() }); };
    add('MDT doctor', doctor(e));
    add('Setting', MDT_SETTING_LABEL[e.setting] ?? e.setting);
    add('Reason for referral', e.reason);
    add('Findings', e.findings);
    add('Impression', [e.impression, ...(e.diagnoses ?? [])].filter(Boolean).join('; '));
    add('Recommendations', (e.recommendations ?? []).map(a => a.text).join('\n'));
    add('Investigations advised', (e.investigations ?? []).map(a => a.text).join('\n'));
    add('MDT prescription', (e.prescriptions ?? []).map(p => `${p.action}: ${medText(p)}`).join('\n'));
    add('Follow-up', e.followUp);
    if (e.harmonisationStatus === 'approved' && e.harmonisation?.final) {
      add('Harmonised medicines', e.harmonisation.final.map(l => `${l.action === 'continue' ? '' : `${l.action.toUpperCase()}: `}${medText(l.action === 'stop' ? l.before ?? l : l)}`).join('\n'));
    }
    return {
      title: `MDT review: ${e.specialty}`,
      date: dateOf(e.reviewedAt)?.toISOString(),
      subtitle: [e.inputMode === 'scan' ? 'From the scanned note' : 'Typed', e.authorName && `recorded by ${e.authorName}`].filter(Boolean).join(' · '),
      status: e.harmonisation ? harmonisationWords(e) : undefined,
      fields: f,
    };
  });
}

// ── Today ──────────────────────────────────────────────────────────────────

export type MdtTaskSource = 'mdt_recommendations' | 'mdt_harmonisation';

export interface MdtTask {
  key: string;
  source: MdtTaskSource;
  title: string;
  patientId: string;
  why: string;
  dueDay: DayKey;
  href: string;
}

const dayKey = (v: unknown): DayKey | null => {
  const d = dateOf(v);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null;
};

/**
 * Today tasks (for doctors, who decide recommendations and approve):
 *   "MDT review from <specialty> — N recommendations to action"
 *   "Medication harmonisation awaiting approval"
 * Due on the day of the review, so an old one shows as overdue.
 */
export function mdtTodayTasks(entries: MdtEntry[] = []): MdtTask[] {
  const out: MdtTask[] = [];
  for (const e of entries) {
    const day = dayKey(e.reviewedAt) ?? dayKey(e.createdAt);
    if (!day) continue;
    const open = openAdvice(e).length;
    const by = e.mdtDoctorName ? ` by ${e.mdtDoctorName}` : '';
    if (open) {
      out.push({
        key: `mdt-advice:${e.id}`, source: 'mdt_recommendations', patientId: e.patientId, dueDay: day, href: mdtHref(e.patientId, e.id),
        title: `MDT review from ${e.specialty} — ${plural(open, 'recommendation')} to action`,
        why: `Accept or decline each into the plan${by ? ` · review${by}` : ''}`,
      });
    }
    if (e.harmonisationStatus === 'pending') {
      const lines = e.harmonisation.lines;
      const changes = lines.filter(l => l.action !== 'continue').length;
      const major = e.harmonisation.flags.filter(f => f.severity === 'major' || f.severity === 'contraindicated').length;
      out.push({
        key: `mdt-harmonise:${e.id}`, source: 'mdt_harmonisation', patientId: e.patientId, dueDay: day, href: mdtHref(e.patientId, e.id),
        title: 'Medication harmonisation awaiting approval',
        why: [`${e.specialty} review${by}`, plural(changes, 'change') + ' proposed', major ? `${plural(major, 'major safety flag')}` : null, 'nothing changes until you approve'].filter(Boolean).join(' · '),
      });
    }
  }
  return out;
}

/** What the ward round shows for one patient: entries with recommendations to action or medicines awaiting approval. */
export function mdtNeedsAction(entries: MdtEntry[] = []): Array<{ entry: MdtEntry; open: number; pending: boolean }> {
  return entries
    .map(entry => ({ entry, open: openAdvice(entry).length, pending: entry.harmonisationStatus === 'pending' }))
    .filter(x => x.open || x.pending)
    .sort((a, b) => (dateOf(b.entry.reviewedAt)?.getTime() ?? 0) - (dateOf(a.entry.reviewedAt)?.getTime() ?? 0));
}
