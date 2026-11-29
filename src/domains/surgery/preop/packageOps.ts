/**
 * The package as the clinician edits it, and rebuilds that never overwrite an
 * edit. Pure.
 *
 * An item is UNTOUCHED when it came from the template, its text is still the
 * template's, and it was not removed. A rebuild (rebuildPackage):
 *   - with the same template hash: nothing to do;
 *   - on a package nobody has touched (no edit, removal, added line,
 *     acceptance, consent edit or signed consent): applied straight away;
 *   - otherwise: kept as `pendingTemplate`, shown as a diff (templateDiff),
 *     and applied only when the clinician presses "Update from template"
 *     (applyTemplate) — which adds the new template lines, drops only the
 *     untouched lines the template no longer makes, and keeps every edit,
 *     removal and added line. The consent is replaced only when it was not
 *     edited and no version is signed; otherwise it is offered separately.
 */
import { v4 as uuidv4 } from 'uuid';
import type { ConsentDraft } from '../../clinical/procedureReview/types';
import { hashOf } from './sha256';
import type { PackageItem, PackageSection, PackageSectionId, PackageTemplate, PreopPackage } from './types';
import { PACKAGE_SECTIONS } from './types';

export interface Actor { id: string; name?: string }

export const untouched = (i: PackageItem) => i.source === 'template' && !i.removed && i.text === i.templateText;

export function newPackage(template: PackageTemplate, source: PreopPackage['source'], actor: Actor | undefined, at: string): PreopPackage {
  return {
    schema: 1, builtAt: at, builtBy: actor?.id, builtByName: actor?.name, source,
    moduleId: template.moduleId, moduleName: template.moduleName,
    sections: PACKAGE_SECTIONS.map(s => ({ id: s.id, items: (template.sections.find(t => t.id === s.id)?.items ?? []).map(i => ({ ...i })) })),
    consent: template.consent, consentEdited: false, template, consents: [],
  };
}

/** Whether a clinician has done anything to the package. */
export function isTouched(p: PreopPackage): boolean {
  return p.sections.some(s => !!s.accepted || s.items.some(i => !untouched(i)))
    || !!p.consentEdited || p.consents.length > 0 || !!p.investigationRequest;
}

export interface TemplateDiff {
  added: { section: PackageSectionId; item: PackageItem }[];
  /** Untouched lines the new template no longer makes. */
  removed: { section: PackageSectionId; item: PackageItem }[];
  /** Lines the clinician edited whose template line changed or went. Kept as edited. */
  editedKept: { section: PackageSectionId; item: PackageItem }[];
  consentChanged: boolean;
  /** The consent would not be replaced automatically (edited, or a version is signed). */
  consentHeld: boolean;
}

export function templateDiff(p: PreopPackage, fresh: PackageTemplate): TemplateDiff {
  const diff: TemplateDiff = { added: [], removed: [], editedKept: [], consentChanged: false, consentHeld: false };
  for (const s of PACKAGE_SECTIONS) {
    const mine = p.sections.find(x => x.id === s.id)?.items ?? [];
    const next = fresh.sections.find(x => x.id === s.id)?.items ?? [];
    const nextIds = new Set(next.map(i => i.id));
    const mineIds = new Set(mine.map(i => i.id));
    for (const i of next) if (!mineIds.has(i.id)) diff.added.push({ section: s.id, item: i });
    for (const i of mine) {
      if (i.source !== 'template' || nextIds.has(i.id)) continue;
      if (untouched(i)) diff.removed.push({ section: s.id, item: i });
      else if (!i.removed) diff.editedKept.push({ section: s.id, item: i });
    }
  }
  diff.consentChanged = hashOf(p.template.consent) !== hashOf(fresh.consent);
  diff.consentHeld = diff.consentChanged && (!!p.consentEdited || p.consents.some(c => c.status === 'signed'));
  return diff;
}

export const diffIsEmpty = (d: TemplateDiff) => !d.added.length && !d.removed.length && !d.consentChanged;

/** Apply a template, keeping every clinician edit. `replaceConsent` forces the consent (a deliberate choice). */
export function applyTemplate(p: PreopPackage, fresh: PackageTemplate, opts: { replaceConsent?: boolean } = {}): PreopPackage {
  const diff = templateDiff(p, fresh);
  const sections: PackageSection[] = PACKAGE_SECTIONS.map(s => {
    const mine = p.sections.find(x => x.id === s.id) ?? { id: s.id, items: [] };
    const drop = new Set(diff.removed.filter(r => r.section === s.id).map(r => r.item.id));
    const kept = mine.items.filter(i => !drop.has(i.id));
    const add = diff.added.filter(a => a.section === s.id).map(a => ({ ...a.item }));
    // New template lines take their template position; clinician lines stay where they were.
    const order = (fresh.sections.find(x => x.id === s.id)?.items ?? []).map(i => i.id);
    const merged = [...kept, ...add];
    const pos = (i: PackageItem) => { const k = order.indexOf(i.id); return k < 0 ? Number.MAX_SAFE_INTEGER : k; };
    const templ = merged.filter(i => i.source === 'template').sort((a, b) => pos(a) - pos(b));
    const mineOnly = merged.filter(i => i.source !== 'template');
    return { ...mine, items: [...templ, ...mineOnly] };
  });
  const replace = opts.replaceConsent || (diff.consentChanged && !diff.consentHeld);
  return {
    ...p, sections, moduleId: fresh.moduleId, moduleName: fresh.moduleName,
    consent: replace ? fresh.consent : p.consent, consentEdited: replace ? false : p.consentEdited,
    // A held consent stays offered: the template keeps the old consent, so the diff still shows it.
    template: replace || !diff.consentChanged ? fresh : { ...fresh, consent: p.template.consent },
    pendingTemplate: !replace && diff.consentChanged ? fresh : undefined,
  };
}

/**
 * A rebuild. Returns the package to store and whether there is something for
 * the clinician to review.
 */
export function rebuildPackage(p: PreopPackage, fresh: PackageTemplate): { pkg: PreopPackage; pending: boolean } {
  if (fresh.hash === p.template.hash) return { pkg: p, pending: !!p.pendingTemplate };
  if (!isTouched(p)) return { pkg: applyTemplate(p, fresh), pending: false };
  const diff = templateDiff(p, fresh);
  if (diffIsEmpty(diff)) return { pkg: { ...p, template: fresh, pendingTemplate: undefined }, pending: false };
  return { pkg: { ...p, pendingTemplate: fresh }, pending: true };
}

// ── Edits ───────────────────────────────────────────────────────────────────

function mapSection(p: PreopPackage, id: PackageSectionId, f: (s: PackageSection) => PackageSection): PreopPackage {
  const has = p.sections.some(s => s.id === id);
  const sections = has ? p.sections.map(s => (s.id === id ? f(s) : s)) : [...p.sections, f({ id, items: [] })];
  return { ...p, sections };
}

/** Editing a section withdraws its acceptance: it must be accepted again. */
const unaccept = (s: PackageSection): PackageSection => ({ ...s, accepted: undefined });

export const editItem = (p: PreopPackage, section: PackageSectionId, itemId: string, text: string) =>
  mapSection(p, section, s => unaccept({ ...s, items: s.items.map(i => (i.id === itemId ? { ...i, text: text.trim() || i.text } : i)) }));

export const removeItem = (p: PreopPackage, section: PackageSectionId, itemId: string) =>
  mapSection(p, section, s => unaccept({
    ...s,
    // A clinician's own line is deleted; a template line is kept as removed, so a rebuild does not bring it back.
    items: s.items.flatMap(i => (i.id !== itemId ? [i] : i.source === 'clinician' ? [] : [{ ...i, removed: true }])),
  }));

export const restoreItem = (p: PreopPackage, section: PackageSectionId, itemId: string) =>
  mapSection(p, section, s => unaccept({ ...s, items: s.items.map(i => (i.id === itemId ? { ...i, removed: false } : i)) }));

/** Back to the template's wording. */
export const revertItem = (p: PreopPackage, section: PackageSectionId, itemId: string) =>
  mapSection(p, section, s => unaccept({ ...s, items: s.items.map(i => (i.id === itemId && i.templateText ? { ...i, text: i.templateText, removed: false } : i)) }));

export const addItem = (p: PreopPackage, section: PackageSectionId, text: string, group?: string, id: string = uuidv4()) =>
  text.trim() ? mapSection(p, section, s => unaccept({ ...s, items: [...s.items, { id: `${section}:c-${id}`, text: text.trim(), group, source: 'clinician' }] })) : p;

export const acceptSection = (p: PreopPackage, section: PackageSectionId, actor: Actor, at: string) =>
  mapSection(p, section, s => ({ ...s, accepted: { at, by: actor.id, byName: actor.name } }));

/** Edit the consent before it is signed: one section's body / bullets. */
export function editConsentSection(p: PreopPackage, index: number, patch: { body?: string; bullets?: string[] }): PreopPackage {
  if (!p.consent) return p;
  const sections = p.consent.sections.map((s, i) => (i === index ? {
    ...s,
    ...(patch.body !== undefined ? { body: patch.body } : {}),
    ...(patch.bullets !== undefined ? { bullets: patch.bullets.map(b => b.trim()).filter(Boolean) } : {}),
  } : s));
  const consent: ConsentDraft = { ...p.consent, sections };
  return { ...p, consent, consentEdited: hashOf(consent) !== hashOf(p.template.consent) };
}

/** The lines still in force in a section (not removed), in order. */
export const liveItems = (p: PreopPackage | undefined, section: PackageSectionId) =>
  (p?.sections.find(s => s.id === section)?.items ?? []).filter(i => !i.removed);
