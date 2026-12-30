/**
 * The briefing as stored on the server for the team links
 * (patient_briefings.deck, supabase/migrations/20270101100000_patient_briefings.sql).
 */
import type { Briefing, BriefingSection, ChartSeries, Slide, SlideBlock } from './types';
import { SECTION_LABEL } from './types';

export const STORED_VERSION = 1;
/** The server refuses a deck larger than this (octet_length of the JSON). */
export const MAX_STORED_BYTES = 600_000;

export interface StoredBriefing {
  v: typeof STORED_VERSION;
  setting: Briefing['setting'];
  patientName: string;
  where: string;
  builtAt: string;
  slides: Slide[];
  audience?: 'family';
}

/**
 * The deck without its photographs: the owner chose (21 Dec 2026) that photos
 * are for signed-in staff only, so the team-link copy says how many there are
 * and never carries the images.
 */
export function withoutPhotos(b: Briefing): Briefing {
  if (!b.slides.some(s => s.blocks.some(x => x.kind === 'photos'))) return b;
  return {
    ...b,
    slides: b.slides.map(s => (s.blocks.some(x => x.kind === 'photos') ? {
      ...s,
      blocks: s.blocks.map(x => (x.kind === 'photos'
        ? { kind: 'callout', tone: 'info', text: `${x.photos.length} photograph${x.photos.length === 1 ? '' : 's'}: shown only to signed-in staff. Ask the clinic team to show you.` } as SlideBlock
        : x)),
    } : s)),
  };
}

/** Sections dropped, last slide first, when a team-link copy is too large for the server. */
const TRIM_ORDER: BriefingSection[] = ['record', 'documents', 'course', 'reports'];

/**
 * The deck cut to the server's size limit: slides of the full record go first
 * (from the end, so the oldest entries of each topic go before the newest),
 * then documents, the course and the reports. A last slide says what is left out.
 * The signed-in slideshow always shows everything.
 */
export function fitToSize(b: Briefing, max = MAX_STORED_BYTES): Briefing {
  const size = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;
  const base = size(toStored({ ...b, slides: [] }));
  const sizes = b.slides.map(s => size(s) + 1);
  let total = base + sizes.reduce((n, x) => n + x, 0);
  if (total <= max) return b;
  const NOTE = 400; // room for the closing note
  const drop = new Set<number>();
  for (const section of TRIM_ORDER) {
    for (let i = b.slides.length - 1; i >= 0 && total + NOTE > max; i--) {
      if (b.slides[i].section !== section || drop.has(i)) continue;
      drop.add(i);
      total -= sizes[i];
    }
    if (total + NOTE <= max) break;
  }
  if (!drop.size) return b;
  const slides = b.slides.filter((_, i) => !drop.has(i));
  slides.push({ id: 'record-trimmed', section: 'record', title: 'More in the full deck', notes: [],
    blocks: [{ kind: 'callout', tone: 'info', text: `${drop.size} slide${drop.size === 1 ? '' : 's'} of older records did not fit in this copy. Signed-in staff see the whole record in the app.` }] });
  return { ...b, slides };
}

export function toStored(b: Briefing): StoredBriefing {
  const s = withoutPhotos(b);
  return { v: STORED_VERSION, setting: s.setting, patientName: s.patientName, where: s.where, builtAt: s.builtAt.toISOString(), slides: s.slides, ...(s.audience ? { audience: s.audience } : {}) };
}

const finite = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
function chartSeries(x: unknown): ChartSeries[] {
  return (Array.isArray(x) ? x : []).slice(0, 4).map(s => {
    const o = (s ?? {}) as Record<string, unknown>;
    const points = (Array.isArray(o.points) ? o.points : []).slice(0, 120)
      .map(p => ({ t: finite((p as Record<string, unknown>)?.t), v: finite((p as Record<string, unknown>)?.v) }))
      .filter((p): p is { t: number; v: number } => p.t != null && p.v != null);
    return { name: str(o.name, 80), points };
  }).filter(s => s.points.length);
}

const str = (x: unknown, max = 4000) => (typeof x === 'string' ? x.slice(0, max) : '');
const strs = (x: unknown) => (Array.isArray(x) ? x.map(v => str(v)).filter(Boolean).slice(0, 80) : []);

function block(x: unknown): SlideBlock | null {
  if (!x || typeof x !== 'object') return null;
  const b = x as Record<string, unknown>;
  const heading = str(b.heading, 300) || undefined;
  switch (b.kind) {
    case 'bullets': case 'steps': return { kind: b.kind, heading, items: strs(b.items) };
    case 'kv': return { kind: 'kv', heading, rows: (Array.isArray(b.rows) ? b.rows : []).slice(0, 40).map(r => [str((r as unknown[])?.[0], 200), str((r as unknown[])?.[1])] as [string, string]) };
    case 'table': return { kind: 'table', heading, head: strs(b.head).slice(0, 8), rows: (Array.isArray(b.rows) ? b.rows : []).slice(0, 40).map(r => strs(r).slice(0, 8)) };
    case 'callout': return ['danger', 'warn', 'info', 'ok'].includes(b.tone as string) ? { kind: 'callout', tone: b.tone as 'danger', text: str(b.text) } : null;
    case 'chart': { const series = chartSeries(b.series); if (!series.length) return null;
      const band = b.band && typeof b.band === 'object' ? { low: finite((b.band as Record<string, unknown>).low) ?? undefined, high: finite((b.band as Record<string, unknown>).high) ?? undefined } : undefined;
      const markers = (Array.isArray(b.markers) ? b.markers : []).slice(0, 20)
        .map(m => ({ t: finite((m as Record<string, unknown>)?.t), label: str((m as Record<string, unknown>)?.label, 120) }))
        .filter((m): m is { t: number; label: string } => m.t != null && !!m.label);
      return { kind: 'chart', heading, unit: str(b.unit, 20), series, band: band && (band.low != null || band.high != null) ? band : undefined, ...(markers.length ? { markers } : {}) }; }
    // Photographs never come from the network (staff only).
    default: return null;
  }
}

/** Reads a stored deck defensively (it came over the network); null when it is not one. */
export function fromStored(x: unknown): Briefing | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Record<string, unknown>;
  if (s.v !== STORED_VERSION || !Array.isArray(s.slides)) return null;
  const builtAt = new Date(str(s.builtAt, 40));
  const slides: Slide[] = s.slides.slice(0, 300).map((y, i) => {
    const o = (y ?? {}) as Record<string, unknown>;
    const section = (str(o.section, 40) in SECTION_LABEL ? o.section : 'summary') as BriefingSection;
    return {
      id: str(o.id, 120) || `s${i}`, section, title: str(o.title, 300), subtitle: str(o.subtitle, 300) || undefined,
      blocks: (Array.isArray(o.blocks) ? o.blocks : []).map(block).filter((b): b is SlideBlock => !!b),
      notes: strs(o.notes), draft: o.draft === true || undefined,
    };
  });
  return {
    setting: s.setting === 'ward' ? 'ward' : 'home_care',
    patientName: str(s.patientName, 200), where: str(s.where, 200),
    builtAt: Number.isNaN(builtAt.getTime()) ? new Date(0) : builtAt, slides,
    ...(s.audience === 'family' ? { audience: 'family' as const } : {}),
  };
}

/** Changes when what the slides say changes (not when only the build time does). */
export function contentHash(b: Briefing): string {
  const text = JSON.stringify([b.patientName, b.where, b.slides]);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 + c, 2246822519) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}${text.length.toString(16)}`;
}
