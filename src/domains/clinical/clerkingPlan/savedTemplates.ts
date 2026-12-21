/**
 * Saved clerking templates: clerking fields drafted for a complaint with no
 * built-in template (e.g. "Ingrown toe nail") are saved for the whole practice
 * the moment they are drafted (Dexie clerkingTemplates, synced to
 * clerking_condition_templates). From then on every doctor on every device
 * finds the condition in the complaint search and gets its fields without
 * drafting again. An edit or an approval updates the saved template too; an
 * edit sends it back to draft until a clinician approves it again.
 *
 * This file is pure (no database): the store is savedTemplateStore.ts.
 * Only the condition name and its questions are kept here: never a patient's
 * name, number or answers.
 */
import type { AiDraftedFields } from './types';

export interface SavedClerkingTemplate {
  /** 'tpl_' + slug. */
  id: string;
  slug: string;
  /** The condition as the doctor typed it, e.g. "INGROWN TOE NAIL". */
  label: string;
  modules: AiDraftedFields['modules'];
  status: 'draft' | 'approved';
  source?: string;
  draftedAt: string;
  draftedBy?: string;
  draftedByName?: string;
  /** The approving clinician's name (as aiFields.approvedBy). Null (not left out) when draft, so the cloud copy is cleared too. */
  approvedBy?: string | null;
  approvedAt?: string | null;
  updatedBy?: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateActor { id?: string; name?: string }

/** The condition's key: the same text however it was typed ("Ingrown toe-nail " = "ingrown toe nail"). */
export const templateSlug = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'condition';

export const templateId = (label: string) => `tpl_${templateSlug(label)}`;

const iso = (v: unknown): string | undefined => {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString();
  return typeof v === 'string' && v ? v : undefined;
};

const cleanLabel = (label: string) => label.trim().replace(/\s+/g, ' ').slice(0, 120);

/** The saved template for these fields: a new row, or the existing one updated. */
export function templateFromFields(label: string, fields: AiDraftedFields, by: TemplateActor, existing?: SavedClerkingTemplate | null, now = new Date().toISOString()): SavedClerkingTemplate {
  const approved = fields.status === 'approved';
  return {
    id: templateId(label),
    slug: templateSlug(label),
    label: existing?.label || cleanLabel(label),
    modules: fields.modules,
    status: approved ? 'approved' : 'draft',
    source: fields.source,
    draftedAt: iso(existing?.draftedAt) || iso(fields.draftedAt) || now,
    draftedBy: existing?.draftedBy ?? by.id,
    draftedByName: existing?.draftedByName ?? by.name,
    approvedBy: approved ? fields.approvedBy ?? null : null,
    approvedAt: approved ? iso(fields.approvedAt) || now : null,
    updatedBy: by.id,
    updatedByName: by.name,
    createdAt: iso(existing?.createdAt) || now,
    updatedAt: now,
  };
}

/** The fields to put on a complaint from a saved template. */
export function fieldsFromTemplate(t: SavedClerkingTemplate): AiDraftedFields {
  return {
    modules: t.modules,
    status: t.status === 'approved' ? 'approved' : 'draft',
    draftedAt: iso(t.draftedAt) || new Date(0).toISOString(),
    ...(t.status === 'approved' ? { approvedBy: t.approvedBy ?? undefined, approvedAt: iso(t.approvedAt) } : {}),
    source: t.source || 'Saved template',
  };
}

/** Whether two copies of the fields ask the same questions with the same status. */
export const sameFields = (a: AiDraftedFields, b: AiDraftedFields) =>
  a.status === b.status && JSON.stringify(a.modules) === JSON.stringify(b.modules);

const usable = (t: SavedClerkingTemplate) => Array.isArray(t.modules) && t.modules.length > 0 && !!t.label;

/** The saved template for a complaint typed as free text, if there is one. */
export function savedTemplateFor(label: string, saved: readonly SavedClerkingTemplate[]): SavedClerkingTemplate | undefined {
  const slug = templateSlug(label);
  return saved.find(t => usable(t) && t.slug === slug);
}

/**
 * Saved templates for the complaint search: the query found in the label
 * (word starts first), approved before draft. Leaves out the ones already
 * added to this clerking.
 */
export function searchSavedTemplates(query: string, saved: readonly SavedClerkingTemplate[], excludeLabels: readonly string[] = [], limit = 5): SavedClerkingTemplate[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (q.length < 2) return [];
  const qSlug = templateSlug(q);
  const taken = new Set(excludeLabels.map(templateSlug));
  const scored: Array<{ t: SavedClerkingTemplate; score: number }> = [];
  for (const t of saved) {
    if (!usable(t) || taken.has(t.slug)) continue;
    const label = t.label.toLowerCase();
    let score = -1;
    if (t.slug === qSlug) score = 0;
    else if (label.startsWith(q)) score = 1;
    else if (label.split(/[^a-z0-9]+/).some(w => w.startsWith(q))) score = 2;
    else if (t.slug.includes(qSlug)) score = 3;
    if (score >= 0) scored.push({ t, score: score * 2 + (t.status === 'approved' ? 0 : 1) });
  }
  return scored.sort((a, b) => a.score - b.score || a.t.label.localeCompare(b.t.label)).slice(0, limit).map(x => x.t);
}
