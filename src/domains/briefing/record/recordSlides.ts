/**
 * The whole record in the briefing (owner request, 23 Dec 2026: "fetch and
 * include in the slides all entries ever made on the app for the patient"):
 *   - scan and imaging reports, each with its Findings and Impression as written
 *     and its pages (staff only);
 *   - documents: scanned papers and document photos;
 *   - the clinical course: key events in date order;
 *   - the full record: every entry, by topic, newest first, in plain words.
 * Pure: the rows come in, slides go out. Nothing is summarised or reworded;
 * entries made many times a day (vital signs, fluids) are shown one day at a time.
 */
import type { Investigation } from '../../../types';
import type { PatientPhoto } from '../../photos/records';
import type { Slide, SlideBlock, SlidePhoto } from '../types';
import { authorOf, clean, cut, describe, fmtDate, fmtWhen, join, toDate, word, type Row } from './describe';
import { firstAt, isWrittenReport, NOT_CLINICAL, TABLES, TOPIC_LABEL, TOPIC_ORDER, type TableSpec, type Topic } from './tables';

export interface RecordEntry {
  id: string;
  table: string;
  topic: Topic;
  /** Epoch ms (0 when the entry carries no date). */
  at: number;
  /** "12 Dec 2026, 14:05 · Operation: Split skin graft (completed) · Dr A". */
  heading: string;
  lines: string[];
  /** Its line in the clinical course, for key events. */
  course?: string;
}

export interface RecordInput {
  /** Rows by Dexie table name. */
  rows: Record<string, Row[]>;
  /** User id → name, for entries that keep only an id. */
  names?: Record<string, string>;
  /** false: leave out substance use care (copies for caregivers and those HIV is not shared with). */
  sensitive?: boolean;
}

/**
 * Will these blocks fit on one slide? The slide (components/SlideView.tsx) picks
 * its type size from how much text it holds (less text, bigger type), so the
 * height is worked out at the size it will really use. Measured on the 1280 × 720
 * stage: a line of text is 1.72 × the type size, a heading 1.2 × + 8 px, 22 px
 * between blocks, and about 1170 px of width at 0.5 × the type size per character.
 */
type Bullets = { heading?: string; items: string[] };
export function slideFont(blocks: Bullets[]): number {
  const chars = blocks.reduce((n, b) => n + b.items.join(' ').length + 45 * b.items.length, 0);
  return chars > 1100 ? 19 : chars > 800 ? 21 : chars > 500 ? 24 : 27;
}
export function slideHeight(blocks: Bullets[]): number {
  const f = slideFont(blocks);
  const perLine = Math.floor(1170 / (0.5 * f));
  return blocks.reduce((h, b, i) => h + (i ? 22 : 0) + (b.heading ? 1.2 * f + 8 : 0)
    + b.items.reduce((n, x) => n + Math.max(1, Math.ceil((x.length + 2) / perLine)) * 1.72 * f, 0), 0);
}
/** Body height of a slide (720 less the title band, the footer and padding), with a margin. */
export const bodyRoom = (subtitle: boolean) => (subtitle ? 467 : 501) * 0.94;

const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function headingOf(spec: TableSpec, r: Row, at: number, names: Record<string, string>) {
  // "Incision and drainage, (completed)" reads "Incision and drainage (completed)".
  const t = clean(spec.title?.(r) ?? '').replace(/,\s*\(/g, ' (').replace(/^\(/, '').replace(/^([^()]*)\)$/, '$1');
  const who = authorOf(r, names);
  return join([at ? fmtWhen(new Date(at)) : 'Date not recorded', `${spec.what}${t ? `: ${t}` : ''}`, who], ' · ');
}

/** Every entry in the rows, as readable entries (newest first). */
export function recordEntries(input: RecordInput): RecordEntry[] {
  const names = input.names ?? {};
  const out: RecordEntry[] = [];
  for (const spec of TABLES) {
    if (spec.sensitive && input.sensitive === false) continue;
    const rows = (input.rows[spec.table] ?? []).filter(r => r && typeof r === 'object' && (!spec.include || spec.include(r)));
    if (!rows.length) continue;
    if (spec.daily) {
      const byDay = new Map<string, Row[]>();
      for (const r of rows) { const k = dayKey(firstAt(r, spec.at)); byDay.set(k, [...(byDay.get(k) ?? []), r]); }
      for (const [k, day] of byDay) {
        const at = Math.max(...day.map(r => firstAt(r, spec.at)));
        const lines = spec.daily(day).filter(Boolean);
        if (!lines.length) continue;
        out.push({ id: `${spec.table}:${k}`, table: spec.table, topic: spec.topic, at, heading: `${at ? fmtDate(new Date(at)) : 'Date not recorded'} · ${spec.what}`, lines });
      }
      continue;
    }
    for (const r of rows) {
      const at = firstAt(r, spec.at);
      let lines: string[];
      // The date is in the heading: its fields are not repeated as lines.
      const opts = { ...spec.describe, skip: [...(spec.describe?.skip ?? []), ...spec.at, 'admissionTime'] };
      try { lines = (spec.lines ? spec.lines(r) : describe(r, opts)).map(x => cut(clean(x))).filter(Boolean); } catch { lines = []; }
      let course: string | null = null;
      try { course = spec.course?.(r) ?? null; } catch { course = null; }
      out.push({
        id: `${spec.table}:${String(r.id ?? out.length)}`, table: spec.table, topic: spec.topic, at,
        heading: headingOf(spec, r, at, names), lines: lines.length ? lines : ['No further details were entered.'],
        ...(course && clean(course) ? { course: clean(course) } : {}),
      });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Packs bullet blocks onto slides of a fixed size; a block too long for one slide continues on the next. */
function pack(base: { id: string; section: Slide['section']; title: string; subtitle?: string; notes: string[] }, blocks: Bullets[]): Slide[] {
  const pages: Bullets[][] = [];
  let page: Bullets[] = [];
  const room = () => bodyRoom(!pages.length && !!base.subtitle);
  const flush = () => { if (page.length) pages.push(page); page = []; };
  for (const b of blocks) {
    let items = b.items;
    let heading = b.heading;
    while (items.length) {
      let take = 0;
      while (take < items.length && slideHeight([...page, { heading, items: items.slice(0, take + 1) }]) <= room()) take++;
      if (!take) {
        if (page.length) { flush(); continue; }
        take = 1; // one very long line: it gets a slide of its own
      }
      page.push({ ...(heading ? { heading } : {}), items: items.slice(0, take) });
      items = items.slice(take);
      if (items.length) { flush(); heading = b.heading ? `${b.heading} (continued)` : undefined; }
    }
  }
  flush();
  return pages.map((blocks, i) => ({
    id: i ? `${base.id}-${i + 1}` : base.id, section: base.section,
    title: pages.length > 1 ? `${base.title} (${i + 1} of ${pages.length})` : base.title,
    ...(i === 0 && base.subtitle ? { subtitle: base.subtitle } : {}),
    blocks: blocks.map(b => ({ kind: 'bullets' as const, ...b })), notes: i ? [] : base.notes,
  }));
}

/** Long text split at sentence ends into parts no longer than max. */
export function splitText(text: string, max = 700): string[] {
  const t = clean(text);
  if (t.length <= max) return t ? [t] : [];
  const parts: string[] = [];
  let rest = t;
  while (rest.length > max) {
    const slice = rest.slice(0, max);
    const cutAt = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '));
    const at = cutAt > max * 0.5 ? cutAt + 1 : slice.lastIndexOf(' ') > max * 0.5 ? slice.lastIndexOf(' ') : max;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

const photoSrc = (p: PatientPhoto) => p.dataUrl || p.thumbDataUrl || '';
/** Photographs on a slide; document pages two at a time so they can be read. */
const PHOTOS_PER_SLIDE = 4;
const PAGES_PER_SLIDE = 2;

function photoSlides(base: { id: string; section: Slide['section']; title: string }, photos: SlidePhoto[], per = PHOTOS_PER_SLIDE): Slide[] {
  const out: Slide[] = [];
  const n = Math.ceil(photos.length / per);
  for (let i = 0; i < photos.length; i += per) {
    out.push({ id: i ? `${base.id}-${i / per + 1}` : base.id, section: base.section,
      title: n > 1 ? `${base.title} (${i / per + 1} of ${n})` : base.title,
      blocks: [{ kind: 'photos', photos: photos.slice(i, i + per) }], notes: [] });
  }
  return out;
}

const resultOf = (i: Investigation, p: string) => (i.results ?? []).find(x => (x.parameter || x.parameterName || '').toLowerCase() === p.toLowerCase());

/** Every written report (ultrasound, Doppler, X-ray, CT, echo, ECG...), newest first, as written; its pages follow it. */
export function reportSlides(investigations: Investigation[], photos: PatientPhoto[]): Slide[] {
  const reports = investigations.filter(i => isWrittenReport(i as unknown as Row))
    .sort((a, b) => (toDate(b.completedAt ?? b.requestedAt ?? b.createdAt)?.getTime() ?? 0) - (toDate(a.completedAt ?? a.requestedAt ?? a.createdAt)?.getTime() ?? 0));
  const out: Slide[] = [];
  reports.forEach((inv, n) => {
    const v = (p: string) => clean(String(resultOf(inv, p)?.value ?? ''));
    const findings = v('Findings');
    const impression = v('Impression') || clean(inv.interpretation);
    const report = v('Report');
    const by = v('Reported by') || clean(inv.reportedBy) || clean(inv.completedByName);
    const when = inv.completedAt ?? inv.requestedAt ?? inv.createdAt;
    const name = clean(inv.name || inv.typeName) || 'Report';
    const others = (inv.results ?? []).filter(x => !/^(findings|impression|report|reported by)$/i.test(x.parameter || x.parameterName || ''))
      .map(x => join([x.parameter || x.parameterName, `${clean(String(x.value ?? ''))}${x.unit ? ` ${x.unit}` : ''}`], ': ')).filter(Boolean);
    const blocks: { heading?: string; items: string[] }[] = [];
    if (impression) blocks.push({ heading: 'Impression', items: splitText(impression) });
    if (findings) blocks.push({ heading: 'Findings', items: splitText(findings) });
    if (report) blocks.push({ heading: 'Report', items: splitText(report) });
    if (others.length) blocks.push({ heading: 'Measurements', items: others });
    if (inv.clinicalDetails || inv.clinicalInfo) blocks.push({ heading: 'Why it was requested', items: [clean(inv.clinicalDetails || inv.clinicalInfo)] });
    if (!blocks.length) blocks.push({ items: ['The report text was not entered; see the pages.'] });
    out.push(...pack({
      id: `report-${inv.id}`, section: 'reports', title: name,
      subtitle: join([fmtWhen(when), by ? `reported by ${by}` : '', reports.length > 1 ? `report ${n + 1} of ${reports.length}` : ''], ' · '),
      notes: n === 0 ? ['Read the impression aloud, then say what is being done about it.'] : [],
    }, blocks));
    const pages = photos.filter(p => p.investigationId === inv.id && photoSrc(p))
      .sort((a, b) => (toDate(a.takenAt)?.getTime() ?? 0) - (toDate(b.takenAt)?.getTime() ?? 0))
      .map((p, i, all) => ({ src: photoSrc(p), caption: join([name, `page ${i + 1} of ${all.length}`], ', ') }));
    out.push(...photoSlides({ id: `report-${inv.id}-pages`, section: 'reports', title: `${name}: the report pages` }, pages, PAGES_PER_SLIDE));
  });
  return out;
}

/** Scanned papers and photographed documents that are not part of a report. */
export function documentSlides(scanned: Row[], photos: PatientPhoto[], reportIds: Set<string>): Slide[] {
  const out: Slide[] = [];
  const docs = [...scanned].sort((a, b) => (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0));
  docs.forEach(d => {
    const title = clean(d.title as string) || word(String(d.documentType ?? 'Document'));
    const fields = Array.isArray(d.extractedFields) ? (d.extractedFields as Row[]).map(f => join([f.label as string, f.value as string], ': ')).filter(Boolean) : [];
    const pages = Array.isArray(d.pages) ? (d.pages as Row[]) : [];
    const text = clean(d.fullText as string) || pages.map(p => clean(p.ocrText as string)).filter(Boolean).join(' ');
    const blocks: { heading?: string; items: string[] }[] = [];
    if (fields.length) blocks.push({ heading: 'What it says', items: fields.slice(0, 20) });
    if (text) blocks.push({ heading: 'Text of the document', items: splitText(text).slice(0, 6) });
    if (!blocks.length) blocks.push({ items: ['No text was read from this document; see the pages.'] });
    out.push(...pack({ id: `doc-${String(d.id)}`, section: 'documents', title,
      subtitle: join([word(String(d.documentType ?? '')), fmtWhen(d.createdAt), clean(d.createdByName as string) ? `scanned by ${clean(d.createdByName as string)}` : ''], ' · '), notes: [] }, blocks));
    const imgs = pages.map((p, i) => ({ src: String(p.imageDataUrl ?? ''), caption: `${title}, page ${i + 1} of ${pages.length}` })).filter(p => p.src.startsWith('data:') || p.src.startsWith('http'));
    out.push(...photoSlides({ id: `doc-${String(d.id)}-pages`, section: 'documents', title: `${title}: pages` }, imgs, PAGES_PER_SLIDE));
  });
  // Document photos not filed under a report, grouped by caption and day.
  const loose = photos.filter(p => p.kind === 'document' && (!p.investigationId || !reportIds.has(p.investigationId)) && photoSrc(p));
  const groups = new Map<string, PatientPhoto[]>();
  for (const p of loose) {
    const k = `${clean(p.caption) || 'Document'}|${fmtDate(p.takenAt)}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  [...groups.values()].sort((a, b) => (toDate(b[0].takenAt)?.getTime() ?? 0) - (toDate(a[0].takenAt)?.getTime() ?? 0)).forEach((g, gi) => {
    const title = clean(g[0].caption) || 'Document';
    out.push(...photoSlides({ id: `docphoto-${g[0].id}`, section: 'documents', title: `${title} (${fmtDate(g[0].takenAt)}${g[0].authorName ? `, ${clean(g[0].authorName)}` : ''})` },
      g.map((p, i) => ({ src: photoSrc(p), caption: g.length > 1 ? `Page ${i + 1} of ${g.length}` : title })), PAGES_PER_SLIDE));
    void gi;
  });
  return out;
}

/** Photographs from home visits and other photos (kind 'other' or 'lab_slip') not shown elsewhere. */
export function otherPhotoSlides(photos: PatientPhoto[], visitPhotos: Row[]): Slide[] {
  const list: SlidePhoto[] = [
    ...photos.filter(p => (p.kind === 'other' || p.kind === 'lab_slip') && photoSrc(p))
      .map(p => ({ src: photoSrc(p), caption: join([clean(p.caption) || word(p.kind), fmtDate(p.takenAt)], ', '), t: toDate(p.takenAt)?.getTime() ?? 0 })),
    ...visitPhotos.filter(p => typeof p.data === 'string' && p.data)
      .map(p => ({ src: String(p.data).startsWith('data:') ? String(p.data) : `data:${String(p.mime || 'image/jpeg')};base64,${String(p.data)}`,
        caption: join([clean(p.caption as string) || 'Home visit photo', clean(p.memberName as string), fmtDate(p.takenAt ?? p.createdAt)], ', '), t: toDate(p.takenAt ?? p.createdAt)?.getTime() ?? 0 })),
  ].sort((a, b) => b.t - a.t).map(({ src, caption }) => ({ src, caption }));
  return photoSlides({ id: 'photos-other', section: 'photos', title: 'Other photographs' }, list);
}

/** Key events in date order: the story of the illness so far. */
export function courseSlides(entries: RecordEntry[], reports: Investigation[]): Slide[] {
  const events: { at: number; text: string }[] = [
    ...entries.filter(e => e.course).map(e => ({ at: e.at, text: e.course as string })),
    ...reports.filter(i => isWrittenReport(i as unknown as Row)).map(i => {
      const imp = clean(String((i.results ?? []).find(x => /^impression$/i.test(x.parameter || x.parameterName || ''))?.value ?? i.interpretation ?? ''));
      return { at: toDate(i.completedAt ?? i.requestedAt ?? i.createdAt)?.getTime() ?? 0, text: `${clean(i.name || i.typeName) || 'Report'}${imp ? `: ${cut(imp, 220)}` : ''}` };
    }),
  ].filter(e => e.at).sort((a, b) => a.at - b.at);
  if (!events.length) return [];
  // One block per day.
  const days: { heading: string; items: string[] }[] = [];
  for (const e of events) {
    const h = fmtDate(new Date(e.at));
    const last = days[days.length - 1];
    if (last && last.heading === h) { if (!last.items.includes(e.text)) last.items.push(e.text); } else days.push({ heading: h, items: [e.text] });
  }
  return pack({ id: 'course', section: 'course', title: 'Clinical course', subtitle: 'Key events, oldest first',
    notes: ['Walk the team through the story so far, then move to today\'s plan.'] }, days);
}

/** Every entry, topic by topic, newest first. */
export function fullRecordSlides(entries: RecordEntry[]): Slide[] {
  const out: Slide[] = [];
  const byTopic = new Map<Topic, RecordEntry[]>();
  for (const e of entries) byTopic.set(e.topic, [...(byTopic.get(e.topic) ?? []), e]);
  const counts = TOPIC_ORDER.filter(t => byTopic.has(t)).map(t => `${TOPIC_LABEL[t]}: ${byTopic.get(t)!.length}`);
  if (!counts.length) return [];
  out.push({ id: 'record-index', section: 'record', title: 'The full record', subtitle: 'Every entry made for this patient, by topic, newest first',
    blocks: [{ kind: 'bullets', heading: 'What follows', items: counts },
      { kind: 'callout', tone: 'info', text: `Bills, payments, reminders and staff rosters are left out (${NOT_CLINICAL.length} kinds of entry). Entries made many times a day, such as vital signs and fluids, are shown one day at a time.` }],
    notes: ['Use this part to answer questions; it does not need to be read out.'] });
  for (const t of TOPIC_ORDER) {
    const list = byTopic.get(t);
    if (!list?.length) continue;
    out.push(...pack({ id: `record-${t}`, section: 'record', title: TOPIC_LABEL[t], notes: [] }, list.map(e => ({ heading: e.heading, items: e.lines }))));
  }
  return out;
}

/** The tables loaded for the record (load.ts reads these). */
export const RECORD_TABLES = TABLES.map(t => ({ table: t.table, by: t.by ?? 'patientId' as const }));
