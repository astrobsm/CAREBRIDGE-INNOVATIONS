import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  DEFAULT_DAYS_TO_REVIEW, INDOLENT_DRAFT_STEPS, INDOLENT_EXTRAS_CONFIRMED, MATERIAL_AMOUNTS_CONFIRMED, approvedDressingProtocol,
  approveRecord, changesIn, daysToNextReview, draftRecord, editRecord, isApproved, materialsFor, phaseProtocol, suggestPhase,
} from '../dressingProtocol';
import { buildDressingProtocolDocument } from '../dressingProtocolPdf';
import { WOUND_PHASES } from '../../../../utils/dressingProtocolPrint';
import { PROCEDURE_MODULES } from '../registry';

const reviewer = { id: 'u-test', name: 'Dr Test Reviewer' };

describe('phase suggestion from the wound bed', () => {
  it('suggests nothing when the bed is not recorded (never assumed)', () => {
    expect(suggestPhase({})).toBeNull();
  });
  it('dead tissue with no granulation is the extension phase', () => {
    expect(suggestPhase({ 'core.wound_tissue': ['slough'] })?.phase).toBe('extension');
    expect(suggestPhase({ 'core.wound_tissue': ['necrotic', 'eschar'] })?.phase).toBe('extension');
    expect(suggestPhase({ 'core.wound_slough_pct': 60, 'core.wound_granulation_pct': 0 })?.phase).toBe('extension');
  });
  it('granulation up to 40% is transition, over 40% is repair', () => {
    expect(suggestPhase({ 'core.wound_tissue': ['granulation', 'slough'], 'core.wound_granulation_pct': 40 })?.phase).toBe('transition');
    expect(suggestPhase({ 'core.wound_tissue': ['granulation'], 'core.wound_granulation_pct': 41 })?.phase).toBe('repair');
  });
  it('without percentages: granulation beside dead tissue is transition, granulation alone is repair', () => {
    expect(suggestPhase({ 'core.wound_tissue': ['granulation', 'slough'] })?.phase).toBe('transition');
    expect(suggestPhase({ 'core.wound_tissue': ['granulation', 'epithelial'] })?.phase).toBe('repair');
  });
  it('a static (not advancing or rolled) edge is suggested as indolent, but not over dead tissue alone', () => {
    expect(suggestPhase({ 'core.wound_tissue': ['granulation'], 'core.wound_edge': 'non_advancing' })?.phase).toBe('indolent');
    expect(suggestPhase({ 'core.wound_tissue': ['granulation'], 'core.wound_edge': 'rolled' })?.phase).toBe('indolent');
    expect(suggestPhase({ 'core.wound_tissue': ['slough'], 'core.wound_edge': 'rolled' })?.phase).toBe('extension');
  });
});

describe('phase protocols', () => {
  it("uses the unit's own steps and frequencies: extension daily, transition and repair alternate day", () => {
    expect(phaseProtocol('extension')).toMatchObject({ frequency: 'Daily', everyDays: 1, steps: WOUND_PHASES.extension.protocol });
    expect(phaseProtocol('transition')).toMatchObject({ frequency: 'Alternate Day', everyDays: 2, steps: WOUND_PHASES.transition.protocol });
    expect(phaseProtocol('repair')).toMatchObject({ everyDays: 2, steps: WOUND_PHASES.repair.protocol, draftSteps: [] });
  });
  it('names the materials the owner listed', () => {
    const text = WOUND_PHASES.extension.protocol.join(' ');
    for (const item of ['Wound Clex', 'Hera Gel', 'Woundcare-Honey Gauze', 'Crepe bandage']) expect(text).toContain(item);
  });
  it('indolent keeps the repair steps plus the owner-confirmed extras, dressed on alternate days', () => {
    const p = phaseProtocol('indolent');
    expect(INDOLENT_EXTRAS_CONFIRMED).toBe(true);
    expect(p.steps.slice(0, WOUND_PHASES.repair.protocol.length)).toEqual(WOUND_PHASES.repair.protocol);
    expect(p.everyDays).toBe(2);
    expect(p.draftSteps).toEqual([]);
    const extras = p.steps.slice(WOUND_PHASES.repair.protocol.length);
    expect(extras).toHaveLength(INDOLENT_DRAFT_STEPS.length);
    expect(extras[0]).toBe('── INDOLENT WOUND ──');
    expect(extras.join(' ')).not.toContain('DRAFT');
    expect(extras.join(' ')).toMatch(/edge/i);
    expect(extras.join(' ')).toMatch(/biopsy/i);
  });
});

describe('materials until the next review', () => {
  it('reads the days from the first scheduled follow-up, else 7', () => {
    expect(daysToNextReview([])).toBe(DEFAULT_DAYS_TO_REVIEW);
    expect(daysToNextReview([{ when: 'Weekly', purpose: 'x' }])).toBe(7);
    expect(daysToNextReview([
      { when: '2 weeks', purpose: 'x', schedule: { kind: 'once', startDay: 14, from: 'operation' } },
      { when: '5 days', purpose: 'y', schedule: { kind: 'multi', days: [5, 10], from: 'operation' } },
    ])).toBe(5);
  });
  it('counts dressing changes from the phase frequency', () => {
    expect(changesIn(7, 1)).toBe(7);
    expect(changesIn(7, 2)).toBe(4);
    expect(changesIn(0, 1)).toBe(0);
  });
  it('multiplies the per-change amounts and rounds up to whole items', () => {
    const r = draftRecord('extension', 7, {});
    expect(r.changes).toBe(7);
    const q = Object.fromEntries(r.materials.map(m => [m.id, m.quantity]));
    expect(q).toMatchObject({ honey_gauze: 7, sterile_gauze: 7, crepe_bandage: 7, sterile_gloves: 7, wound_clex: 1, hera_gel: 2, cotton_wool: 2 });
    expect(draftRecord('repair', 7, {}).changes).toBe(4);
    expect(MATERIAL_AMOUNTS_CONFIRMED).toBe(true);
  });
  it('adds Stopain only for pain 4/10 or more', () => {
    expect(materialsFor(4, { 'core.pain_score': 4 }).some(m => m.id === 'stopain')).toBe(true);
    expect(materialsFor(4, { 'core.pain_score': 3 }).some(m => m.id === 'stopain')).toBe(false);
    expect(materialsFor(4, {}).some(m => m.id === 'stopain')).toBe(false);
  });
});

describe('approval before export', () => {
  it('a draft is not approved and gives no exportable protocol', () => {
    const r = draftRecord('transition', 7, {});
    expect(isApproved(r)).toBe(false);
    expect(approvedDressingProtocol({ dressingProtocol: r })).toBeNull();
    expect(approvedDressingProtocol(null)).toBeNull();
  });
  it('approval records who and when; the structured data carries steps and materials', () => {
    const r = approveRecord(draftRecord('indolent', 6, {}), reviewer, '2026-12-27T10:00:00.000Z');
    expect(isApproved(r)).toBe(true);
    const a = approvedDressingProtocol({ dressingProtocol: r })!;
    expect(a).toMatchObject({ phase: 'indolent', phaseLabel: 'Indolent phase', approvedBy: reviewer.name, days: 6, changes: 3 });
    expect(a.draftSteps).toEqual([]);
    expect(a.steps.join(' ')).toMatch(/Refresh the edge/);
    expect(a.materials.length).toBeGreaterThan(0);
  });
  it('any edit drops the approval', () => {
    const r = approveRecord(draftRecord('repair', 7, {}), reviewer, '2026-12-27T10:00:00.000Z');
    const edited = editRecord(r, { materials: r.materials.map(m => ({ ...m, quantity: m.quantity + 1 })) });
    expect(isApproved(edited)).toBe(false);
    expect(edited.approvedBy).toBeUndefined();
  });
  it('refuses an unnamed approver or an empty materials list', () => {
    expect(() => approveRecord(draftRecord('repair', 7, {}), { name: ' ' }, 'x')).toThrow();
    expect(() => approveRecord({ ...draftRecord('repair', 7, {}), materials: [] }, reviewer, 'x')).toThrow();
  });
  it('the PDF document carries the phase, steps (with the confirmed indolent extras, no DRAFT) and the materials table', () => {
    const a = approvedDressingProtocol({ dressingProtocol: approveRecord(draftRecord('indolent', 7, {}), reviewer, '2026-12-27T10:00:00.000Z') })!;
    const d = buildDressingProtocolDocument({ protocol: a, patient: { name: 'Test Patient', hospitalNumber: 'T-0001' }, reviewName: 'Pressure sore review', date: new Date('2026-12-27') });
    expect(d.title).toBe('DRESSING PROTOCOL');
    expect(d.meta.Phase).toBe('Indolent phase');
    expect(d.sections.map(s => s.title).join('|')).not.toContain('Also for an indolent wound (DRAFT)');
    expect(JSON.stringify(d.sections)).toContain('Refresh the edge');
    expect(JSON.stringify(d.sections)).not.toContain('DRAFT');
    const table = d.sections.find(s => s.table)!.table!;
    expect(table.rows.map(r => r[0])).toContain('Hera wound gel');
    expect(d.footer).toContain(reviewer.name);
  });
});

describe('the review form', () => {
  it('shows the panel in every wound review, export disabled until approved', { timeout: 30000 }, () => {
    const src = readFileSync(resolve(__dirname, '../../components/procedureReview/ProcedureReviewForm.tsx'), 'utf8');
    expect(src).toMatch(/module\.phases\.includes\('wound_review'\)[\s\S]{0,120}<DressingProtocolPanel/);
    const panel = readFileSync(resolve(__dirname, '../../components/procedureReview/DressingProtocolPanel.tsx'), 'utf8');
    expect(panel).toMatch(/disabled=\{!approved\}[\s\S]{0,80}data-testid="dressing-export"/);
    expect(PROCEDURE_MODULES.some(m => m.phases.includes('wound_review'))).toBe(true);
  });
});
