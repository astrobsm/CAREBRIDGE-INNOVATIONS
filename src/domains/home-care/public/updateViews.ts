/**
 * The weekly updates on the patient's plan link, as the page shows them.
 * Pure. The server already leaves out drafts, the clinician's notes and every
 * report that includes HIV information (the link may be held by family);
 * this shapes what it sent and defends against anything unexpected.
 */
import type { LinkReport } from './api';

export const PRIVATE_UPDATE_LINE = 'An update was sent to you privately.';

export type UpdateView =
  | { id: string; kind: 'private'; sentAt: string | null; line: string }
  | {
    id: string; kind: 'update'; sentAt: string | null; periodStart: string; periodEnd: string;
    title: string; greeting: string; sections: { title: string; lines: string[] }[]; closing: string; photoCount: number;
  };

const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');

export function updateViews(reports: LinkReport[] | null | undefined): UpdateView[] {
  const out: UpdateView[] = [];
  for (const r of Array.isArray(reports) ? reports : []) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string') continue;
    // Anything not plainly marked as an ordinary update is shown as the private line only.
    if (r.private !== false) { out.push({ id: r.id, kind: 'private', sentAt: r.sent_at ?? null, line: PRIVATE_UPDATE_LINE }); continue; }
    const sections = (Array.isArray(r.sections) ? r.sections : [])
      .map(s => ({ title: str(s?.title, 200), lines: (Array.isArray(s?.lines) ? s.lines : []).map(l => str(l, 1000)).filter(Boolean) }))
      .filter(s => s.title || s.lines.length);
    out.push({
      id: r.id, kind: 'update', sentAt: r.sent_at ?? null, periodStart: str(r.period_start, 10), periodEnd: str(r.period_end, 10),
      title: str(r.title, 200) || 'Weekly update', greeting: str(r.greeting), sections, closing: str(r.closing),
      photoCount: typeof r.photo_count === 'number' ? r.photo_count : 0,
    });
  }
  return out.sort((a, b) => ((b.sentAt ?? '') > (a.sentAt ?? '') ? 1 : (b.sentAt ?? '') < (a.sentAt ?? '') ? -1 : 0));
}
