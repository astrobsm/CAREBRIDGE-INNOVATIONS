/**
 * Published (or draft) content over the starter text.
 *
 *   - A part (section) the database does not have: the starter text.
 *   - A field the stored part does not have, or of the wrong type: the
 *     starter text for that field.
 *   - A field the stored part has: the stored value, even when it is empty
 *     (an editor who clears a line means "show nothing"), cut to its longest
 *     length. Lists replace the starter list as a whole.
 *   - Anything not in the schema is dropped; a picture or video that is not a
 *     valid path is dropped (empty).
 *
 * Pure; shared by the public site and the editor.
 */

import { DEFAULT_CONTENT, type SiteContent } from './defaults';
import { isMediaPath, SECTIONS, SECTION_KEYS, type Field, type MediaRef, type SectionKey } from './schema';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

export function normaliseMedia(v: unknown, kind?: MediaRef['kind']): MediaRef | null {
  if (!isObj(v)) return null;
  const k = v.kind === 'video' ? 'video' : v.kind === 'image' ? 'image' : null;
  if (!k || (kind && k !== kind) || !isMediaPath(v.path)) return null;
  const out: MediaRef = { kind: k, path: v.path };
  if (isMediaPath(v.small)) out.small = v.small;
  if (isMediaPath(v.poster)) out.poster = v.poster;
  if (typeof v.w === 'number' && v.w > 0 && v.w < 20000) out.w = Math.round(v.w);
  if (typeof v.h === 'number' && v.h > 0 && v.h < 20000) out.h = Math.round(v.h);
  if (typeof v.alt === 'string' && v.alt.trim()) out.alt = cut(v.alt, 300);
  return out;
}

/** The empty value of a field (a new list item starts with these). */
export function emptyValue(f: Field): unknown {
  switch (f.type) {
    case 'text': case 'textarea': return '';
    case 'select': return f.options[0]?.value ?? '';
    case 'toggle': return true;
    case 'media': return null;
    case 'strings': case 'list': return [];
  }
}

/** One stored value, checked against its field; `fallback` when it does not fit. */
function fieldValue(f: Field, v: unknown, fallback: unknown): unknown {
  switch (f.type) {
    case 'text': case 'textarea':
      return typeof v === 'string' ? cut(v, f.max) : fallback;
    case 'select':
      return typeof v === 'string' && f.options.some(o => o.value === v) ? v : fallback;
    case 'toggle':
      return typeof v === 'boolean' ? v : fallback;
    case 'media':
      if (v === null) return null;
      return v === undefined ? fallback : normaliseMedia(v, f.accept);
    case 'strings':
      if (!Array.isArray(v)) return fallback;
      return v.filter((s): s is string => typeof s === 'string').map(s => cut(s, f.itemMax)).slice(0, f.maxItems);
    case 'list':
      if (!Array.isArray(v)) return fallback;
      return v.filter(isObj).slice(0, f.maxItems).map(item => normaliseFields(f.fields, item, null));
  }
}

/** A stored object, field by field; missing fields from `defaults` (or empty). */
export function normaliseFields(fields: Field[], stored: unknown, defaults: Obj | null): Obj {
  const src = isObj(stored) ? stored : {};
  const out: Obj = {};
  for (const f of fields) {
    const fallback = defaults && f.key in defaults ? defaults[f.key] : emptyValue(f);
    out[f.key] = f.key in src ? fieldValue(f, src[f.key], fallback) : fallback;
  }
  return out;
}

export function normaliseSection(key: SectionKey, stored: unknown): SiteContent[SectionKey] {
  const def = SECTIONS.find(s => s.key === key)!;
  return normaliseFields(def.fields, stored, DEFAULT_CONTENT[key] as unknown as Obj) as unknown as SiteContent[SectionKey];
}

/** The site's content: each part from `stored` (by key) over the starter text. */
export function mergeContent(stored: unknown): SiteContent {
  const src = isObj(stored) ? stored : {};
  const out = {} as Record<SectionKey, unknown>;
  for (const key of SECTION_KEYS) out[key] = key in src && isObj(src[key]) ? normaliseSection(key, src[key]) : DEFAULT_CONTENT[key];
  return out as unknown as SiteContent;
}

/** Whether two section values are the same (for "unpublished changes"). */
export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
