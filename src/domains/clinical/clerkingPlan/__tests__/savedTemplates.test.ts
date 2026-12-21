import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  fieldsFromTemplate, sameFields, savedTemplateFor, searchSavedTemplates, templateFromFields, templateId, templateSlug,
  type SavedClerkingTemplate,
} from '../savedTemplates';
import { validateFields } from '../aiFields';
import type { AiDraftedFields } from '../types';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const NOW = '2026-12-21T10:00:00.000Z';

// A reply in the drafter's own shape, validated as a real draft would be.
const reply = JSON.stringify({ modules: [
  { id: 'history', title: 'Ingrown toe nail history', questions: [
    { id: 'toe', label: 'Which toe', type: 'select', options: ['Right hallux', 'Left hallux', 'Other'] },
    { id: 'pus', label: 'Pus discharge', type: 'select', options: ['Yes', 'No'], redFlags: ['Yes'] },
  ] },
  { id: 'examination', title: 'Ingrown toe nail examination', questions: [
    { id: 'stage', label: 'Stage', type: 'select', options: ['1', '2', '3'] },
  ] },
] });
const v = validateFields(reply, 'INGROWN TOE NAIL');
if (!v.ok) throw new Error(v.errors.join('; '));
const draft: AiDraftedFields = { modules: v.value, status: 'draft', draftedAt: NOW, source: 'test' };
const by = { id: 'user-fictional', name: 'Dr Fictional Test' };

describe('saved clerking templates', () => {
  it('one key per condition, however it was typed', () => {
    expect(templateSlug('INGROWN TOE NAIL')).toBe('ingrown_toe_nail');
    expect(templateSlug('  Ingrown toe-nail ')).toBe('ingrown_toe_nail');
    expect(templateId('Ingrown Toe Nail')).toBe('tpl_ingrown_toe_nail');
    expect(templateSlug('!!!')).toBe('condition');
  });

  it('a draft becomes a template with no patient details, and comes back as the same fields', () => {
    const t = templateFromFields('INGROWN TOE NAIL', draft, by, null, NOW);
    expect(t).toMatchObject({ id: 'tpl_ingrown_toe_nail', slug: 'ingrown_toe_nail', label: 'INGROWN TOE NAIL', status: 'draft', draftedBy: 'user-fictional', createdAt: NOW, updatedAt: NOW });
    expect(t.approvedAt).toBeNull();
    expect(Object.keys(t)).not.toEqual(expect.arrayContaining(['patientId']));
    expect(sameFields(fieldsFromTemplate(t), draft)).toBe(true);
  });

  it('approval and edits update the same template; the first drafter and label are kept', () => {
    const t = templateFromFields('INGROWN TOE NAIL', draft, by, null, NOW);
    const approved = { ...draft, status: 'approved' as const, approvedBy: 'Dr Other Fictional', approvedAt: NOW };
    const t2 = templateFromFields('ingrown toe nail', approved, { id: 'u2', name: 'Dr Other Fictional' }, t, '2026-12-22T10:00:00.000Z');
    expect(t2).toMatchObject({ id: t.id, label: 'INGROWN TOE NAIL', status: 'approved', approvedBy: 'Dr Other Fictional', draftedBy: 'user-fictional', updatedBy: 'u2', createdAt: NOW });
    expect(fieldsFromTemplate(t2)).toMatchObject({ status: 'approved', approvedBy: 'Dr Other Fictional' });
    // An edit after approval: back to draft, and the approval is cleared with an explicit null
    // (a key left out would keep the cloud's old approved_at and break its status check).
    const t3 = templateFromFields('ingrown toe nail', { ...draft }, by, t2, '2026-12-23T10:00:00.000Z');
    expect(t3.status).toBe('draft');
    expect(JSON.parse(JSON.stringify(t3))).toMatchObject({ approvedAt: null, approvedBy: null });
  });

  it('dates read back from sync as Date objects still give strings', () => {
    const t = templateFromFields('INGROWN TOE NAIL', draft, by, null, NOW);
    const pulled = { ...t, draftedAt: new Date(NOW) as unknown as string };
    expect(fieldsFromTemplate(pulled).draftedAt).toBe(NOW);
  });

  const saved: SavedClerkingTemplate[] = [
    templateFromFields('INGROWN TOE NAIL', draft, by, null, NOW),
    templateFromFields('Pyogenic granuloma of toe', { ...draft, status: 'approved', approvedBy: 'Dr X', approvedAt: NOW }, by, null, NOW),
    { ...templateFromFields('Empty one', draft, by, null, NOW), modules: [] },
  ];

  it('the complaint search finds saved templates by the start of any word', () => {
    expect(searchSavedTemplates('ingrown', saved).map(t => t.label)).toEqual(['INGROWN TOE NAIL']);
    // Both match a word start: the approved one comes first.
    expect(searchSavedTemplates('toe', saved).map(t => t.label)).toEqual(['Pyogenic granuloma of toe', 'INGROWN TOE NAIL']);
    expect(searchSavedTemplates('i', saved)).toEqual([]);
    expect(searchSavedTemplates('empty', saved)).toEqual([]);
  });

  it('a template already added to this clerking is not offered again', () => {
    expect(searchSavedTemplates('ingrown', saved, ['Ingrown toe nail'])).toEqual([]);
  });

  it('a complaint typed as written finds its saved template', () => {
    expect(savedTemplateFor('ingrown toe-nail', saved)?.id).toBe('tpl_ingrown_toe_nail');
    expect(savedTemplateFor('toe pain', saved)).toBeUndefined();
  });
});

describe('wiring', () => {
  it('the drafter saves every draft, edit and approval as the shared template', () => {
    const src = read('src/domains/clinical/clerkingPlan/components/AiFieldsDrafter.tsx');
    expect(src).toMatch(/onChange\(r\.fields\);\s*if \(await store\(r\.fields\)\)/);
    expect(src).toMatch(/const set = \(next: AiDraftedFields\) => \{[^}]*void store\(next\)/);
  });

  it('the complaint search offers saved templates and fills their fields', () => {
    const sections = read('src/domains/clinical/components/clerking/sections.tsx');
    expect(sections).toMatch(/onPickSaved=\{t => addEntry\(\{[^}]*complaintId: 'other'[^)]*aiFields: fieldsFromTemplate\(t\)/);
    expect(sections).toMatch(/savedTemplateFor\(label, savedTemplates\)/);
  });

  it('is synced like the other tables', () => {
    expect(read('src/database/db.ts')).toMatch(/clerkingTemplates: 'id, slug, status, updatedAt'/);
    expect(read('src/services/supabaseClient.ts').match(/clerkingTemplates: 'clerking_condition_templates'/g)).toHaveLength(2);
    const sync = read('src/services/cloudSyncService.ts');
    expect(sync).toMatch(/pullTable\(TABLES\.clerkingTemplates, 'clerkingTemplates'\)/);
    expect(sync).toMatch(/pushTable\('clerkingTemplates', TABLES\.clerkingTemplates\)/);
  });

  it('the SQL: members read and write, nobody deletes, anon gets nothing, registered for scoping', () => {
    const sql = read('supabase/migrations/20270103100000_clerking_condition_templates.sql');
    expect(sql).toMatch(/GRANT SELECT, INSERT, UPDATE ON public\.clerking_condition_templates TO authenticated;/);
    expect(sql).toMatch(/REVOKE ALL ON public\.clerking_condition_templates FROM anon, authenticated;/);
    expect(sql).toMatch(/AS RESTRICTIVE FOR DELETE TO authenticated\s+USING \(false\)/);
    expect(sql).not.toMatch(/patient_id/);
    expect(read('supabase/manual/20261020100000_hospital_scoping.sql')).toMatch(/\('clerking_condition_templates',\s+'members'/);
  });
});
