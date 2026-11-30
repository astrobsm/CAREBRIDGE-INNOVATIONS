/**
 * Prescribing (prescribe.ts: safety, tracked overrides), the reaction banner
 * and related-drug warnings (reactionAlerts.ts), the pre-dose reaction screen
 * (reactionScreen.ts) and the shared catalogue (data/prescribingCatalogue.ts).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { patientLines } from '../lines';
import { buildPrescription, draftQuantity, emptyDraft, missingReasons, needsOverride, prescribeSafety, PrescribeError, type DraftLine } from '../prescribe';
import { reactionBanner, relatedReactionWarnings, relationTo } from '../reactionAlerts';
import { aeSeverityFor, alternativesFor, classifyScreen, doseOptions, emergencyFor, remediesFor, screenItems } from '../reactionScreen';
import { checkSafety } from '../../mdt/reconcile';
import { calculateQuantity, drugsInCategory, medicationCategories, medicationDatabase } from '../../../data/prescribingCatalogue';
import { ae, daysAgo, DOCTOR, med, NOW, NURSE, rx } from './fixtures';
import type { ConfirmedReaction } from '../../riskScores/records';

const draft = (d: Partial<DraftLine> & { name: string }): DraftLine => ({ ...emptyDraft(d.name.toLowerCase()), dosage: '500mg', frequency: '8 hourly', duration: '5 days', route: 'oral', ...d });
const noBasis = { allergies: [] as string[] };

describe('prescribing', () => {
  it('quantity: doses a day x days, unless typed', () => {
    expect(draftQuantity({ frequency: '8 hourly', duration: '5 days', quantity: 0 })).toBe(15);
    expect(draftQuantity({ frequency: '8 hourly', duration: '5 days', quantity: 4, quantityEdited: true })).toBe(4);
  });

  it('the same medicine already running is a major flag (needs a reason, not refused)', () => {
    const active = patientLines([rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Ceftriaxone', route: 'intravenous' })])], NOW).active;
    const flags = prescribeSafety([draft({ name: 'Ceftriaxone', route: 'intravenous' })], active, noBasis);
    const dup = flags.find(f => f.kind === 'duplicate_drug')!;
    expect(dup.severity).toBe('major');
    expect(needsOverride(dup)).toBe(true);
  });

  it('an allergy is never an outright refusal: it needs a typed reason, stored with the prescriber', () => {
    const drafts = [draft({ name: 'Amoxicillin' })];
    const flags = prescribeSafety(drafts, [], { allergies: ['Penicillin'] });
    const allergy = flags.find(f => f.kind === 'allergy')!;
    expect(allergy).toBeTruthy();
    const base = { drafts, patientId: 'p1', hospitalId: 'h1', prescriber: DOCTOR, flags, now: NOW, newId: () => 'rx1' };
    expect(() => buildPrescription({ ...base, reasons: {} })).toThrow(PrescribeError);
    expect(() => buildPrescription({ ...base, reasons: { [allergy.id]: 'ok' } })).toThrow(/reason/);
    expect(missingReasons(flags, { [allergy.id]: 'ok' })).toHaveLength(1);
    const p = buildPrescription({ ...base, reasons: { [allergy.id]: 'Allergy was nausea only, tolerated before' } });
    expect(p.status).toBe('pending');
    const o = p.medications[0].safetyOverrides![0];
    expect(o).toMatchObject({ flagId: allergy.id, kind: 'allergy', reason: 'Allergy was nausea only, tolerated before', byId: 'dr1', byName: 'Dr Okafor', byRole: 'consultant' });
    expect(p.notes).toMatch(/Prescribed despite safety warnings/);
  });

  it('only a doctor prescribes; every line needs drug, dose, frequency, duration', () => {
    const base = { patientId: 'p1', hospitalId: 'h1', flags: [], reasons: {}, now: NOW, newId: () => 'x' };
    expect(() => buildPrescription({ ...base, drafts: [draft({ name: 'Paracetamol' })], prescriber: NURSE })).toThrow(/doctor/);
    expect(() => buildPrescription({ ...base, drafts: [draft({ name: 'Paracetamol', duration: '' })], prescriber: DOCTOR })).toThrow(/duration/);
    const p = buildPrescription({ ...base, drafts: [draft({ name: 'Paracetamol', category: 'analgesics' })], prescriber: DOCTOR });
    expect(p.medications[0]).toMatchObject({ category: 'analgesics', quantity: 15, isDispensed: false });
  });
});

describe('reaction banner and related-drug warnings', () => {
  const events = [
    ae({ id: 'e1', drug: 'Amoxicillin', effects: ['Urticaria', 'Facial swelling'], severity: 'severe', status: 'confirmed' }),
    ae({ id: 'e2', drug: 'Diclofenac', effects: ['Epigastric pain'], severity: 'mild', status: 'reported' }),
    ae({ id: 'e3', drug: 'Tramadol', status: 'entered_in_error' }),
    ae({ id: 'e4', drug: 'Ceftriaxone', status: 'refuted' }),
  ];
  it('confirmed in red, reported awaiting review, allergies; in-error and refuted left out', () => {
    const b = reactionBanner({ allergies: ['Sulfonamides', 'NKDA'] }, events);
    expect(b.allergies).toBe(1);
    expect(b.confirmed).toBe(1);
    expect(b.reported).toBe(1);
    expect(b.alerts.map(a => a.source)).toEqual(['allergy', 'confirmed', 'reported']);
    expect(b.alerts[1].text).toMatch(/^Reaction: Amoxicillin — Urticaria, Facial swelling \(severe\)/);
    expect(b.alerts[2].text).toMatch(/^Reported, awaiting review: Diclofenac/);
    expect(b.alerts.some(a => /Tramadol|Ceftriaxone/.test(a.text))).toBe(false);
  });
  it('the same drug, the same class, and a cross-reactive class', () => {
    expect(relationTo('Amoxicillin', 'Amoxicillin')).toBe('same');
    expect(relationTo('Flucloxacillin', 'Amoxicillin')).toBe('class');
    expect(relationTo('Ceftriaxone', 'Amoxicillin')).toBe('cross');
    expect(relationTo('Ibuprofen', 'Diclofenac')).toBe('class');
    expect(relationTo('Morphine', 'Tramadol')).toBe('class');
    expect(relationTo('Paracetamol', 'Amoxicillin')).toBeNull();
    expect(relationTo('Co-trimoxazole', 'Sulfonamides')).toBe('class');
    const w = relatedReactionWarnings('Ceftriaxone', { allergies: [], events });
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ relation: 'cross', source: 'confirmed' });
    expect(relatedReactionWarnings('Ibuprofen', { events })[0].source).toBe('reported');
  });
  it('MDT checks: a reported reaction and a class relative are warnings too', () => {
    const basis = { allergies: [], adverseReactions: [
      { eventId: 'e2', agent: 'Diclofenac', effects: ['Epigastric pain'], severity: 'severe', at: '2026-11-20', reported: true },
      { eventId: 'e1', agent: 'Amoxicillin', drugKey: 'amoxicillin', effects: ['Urticaria'], severity: 'severe', at: '2026-11-12' },
    ] };
    const flags = checkSafety([
      { id: 'a', action: 'start', drug: 'Ibuprofen', dose: '400mg', route: 'oral', frequency: 'tds' },
      { id: 'b', action: 'start', drug: 'Flucloxacillin', dose: '500mg', route: 'oral', frequency: 'qds' },
      { id: 'c', action: 'start', drug: 'Amoxicillin', dose: '500mg', route: 'oral', frequency: 'tds' },
    ], basis).filter(f => f.kind === 'adverse_reaction');
    const by = (id: string) => flags.find(f => f.lineIds.includes(id))!;
    expect(by('a').severity).toBe('major');
    expect(by('a').message).toMatch(/^Reported, not yet reviewed/);
    expect(by('b').severity).toBe('major');
    expect(by('c').severity).toBe('contraindicated');
  });
});

describe('pre-dose reaction screen', () => {
  it('asks the drug\'s side effects and the universal red flags, once each', () => {
    const items = screenItems('Amoxicillin');
    const labels = items.map(i => i.label.toLowerCase());
    expect(new Set(labels).size).toBe(labels.length);
    expect(items.some(i => i.label === 'Difficulty breathing or wheeze')).toBe(true);
  });

  it('classifies: none, mild, serious (red flag / listed serious / earlier reaction), anaphylaxis', () => {
    expect(classifyScreen({ drug: 'Paracetamol', positives: [] }).cls).toBe('none');
    expect(classifyScreen({ drug: 'Paracetamol', positives: ['Nausea or vomiting'] }).cls).toBe('mild');
    const s = classifyScreen({ drug: 'Ibuprofen', positives: ['Black stool'] });
    expect(s).toMatchObject({ cls: 'serious', redFlag: true });
    expect(classifyScreen({ drug: 'Amoxicillin', positives: ['Swelling of the face, lips or tongue'] }).cls).toBe('anaphylaxis');
    expect(classifyScreen({ drug: 'Amoxicillin', positives: ['Difficulty breathing or wheeze'] }).cls).toBe('anaphylaxis');
    expect(classifyScreen({ drug: 'Amoxicillin', positives: ['Collapse', 'Rash or hives'] }).cls).toBe('anaphylaxis');
    expect(classifyScreen({ drug: 'Amoxicillin', positives: ['Collapse'] }).cls).toBe('serious');
    const prior: ConfirmedReaction[] = [{ eventId: 'e1', kind: 'medication', agent: 'Amoxicillin', drugKey: 'amoxicillin', effects: ['Rash'], severity: 'mild', at: '2026-11-01' }];
    const p = classifyScreen({ drug: 'Amoxicillin', positives: [], reactions: prior });
    expect(p).toMatchObject({ cls: 'serious', priorReaction: true, redFlag: false });
    // Prescribed despite the reaction (typed reason): nothing new today means the dose can be given.
    expect(classifyScreen({ drug: 'Amoxicillin', positives: [], reactions: prior, overridden: true })).toMatchObject({ cls: 'none', priorReaction: true });
    // ...but anything reported today still counts.
    expect(classifyScreen({ drug: 'Amoxicillin', positives: ['Rash or hives'], reactions: prior, overridden: true }).cls).toBe('serious');
  });

  it('options by class and role', () => {
    const ids = (o: ReturnType<typeof doseOptions>) => o.options.map(x => `${x.id}${x.recommended ? '*' : ''}`);
    expect(ids(doseOptions({ cls: 'none', redFlag: false }, false))).toEqual(['give*', 'withhold_review']);
    expect(ids(doseOptions({ cls: 'mild', redFlag: false }, false))).toEqual(['give_with_remedy*', 'withhold_review', 'stop']);
    expect(ids(doseOptions({ cls: 'serious', redFlag: true }, false))).toEqual(['stop*', 'withhold_review']);
    expect(ids(doseOptions({ cls: 'serious', redFlag: false }, false))).toEqual(['withhold_review*', 'stop']);
    const doc = doseOptions({ cls: 'serious', redFlag: true }, true);
    expect(doc.options.find(o => o.id === 'give')?.needsOverrideReason).toBe(true);
    const ana = doseOptions({ cls: 'anaphylaxis', redFlag: true }, true);
    expect(ana.emergency).toBe(true);
    expect(ids(ana)).toEqual(['stop*']);
    expect([aeSeverityFor('mild'), aeSeverityFor('serious'), aeSeverityFor('anaphylaxis')]).toEqual(['mild', 'severe', 'life_threatening']);
  });

  it('alternatives avoid the class and cross-reactive classes, and drop what the safety checks flag', () => {
    const mild = alternativesFor({ drug: 'Amoxicillin', cls: 'mild', positives: ['Rash or hives'], basis: noBasis, current: [] });
    expect(mild.suggestions.map(s => s.drug)).toContain('Cefuroxime');
    const severe = alternativesFor({ drug: 'Amoxicillin', cls: 'anaphylaxis', positives: ['Difficulty breathing or wheeze'], basis: noBasis, current: [] });
    expect(severe.suggestions.map(s => s.drug)).toEqual(['Clindamycin', 'Clarithromycin']);
    const allergic = alternativesFor({ drug: 'Amoxicillin', cls: 'serious', positives: ['Blistering rash'], basis: { allergies: ['Clarithromycin'] }, current: [] });
    expect(allergic.suggestions.map(s => s.drug)).toEqual(['Clindamycin']);
    expect(alternativesFor({ drug: 'Ibuprofen', cls: 'mild', positives: ['Indigestion'], basis: noBasis, current: [] }).suggestions[0].drug).toBe('Paracetamol');
    expect(alternativesFor({ drug: 'Enoxaparin', cls: 'serious', positives: ['Bleeding'], basis: noBasis, current: [] }).message).toMatch(/HIT/);
    expect(alternativesFor({ drug: 'Lisinopril', cls: 'mild', positives: ['Dry cough'], basis: noBasis, current: [] }).suggestions[0].drug).toBe('Losartan');
    expect(alternativesFor({ drug: 'Metoclopramide', cls: 'serious', positives: ['Acute dystonia'], basis: noBasis, current: [] }).suggestions[0].drug).toBe('Ondansetron');
    expect(alternativesFor({ drug: 'Zinc sulphate', cls: 'mild', positives: ['Nausea'], basis: noBasis, current: [] }).message).toMatch(/No automatic alternative/);
  });

  it('remedies for the reaction, adult dose or "check the BNFc" for a child', () => {
    const adult = remediesFor({ drug: 'Tramadol', cls: 'mild', positives: ['Nausea or vomiting', 'Constipation'], ageYears: 40 });
    expect(adult.map(r => r.id)).toEqual(['nausea', 'constipation']);
    expect(adult[0].drug?.drug).toBe('Ondansetron');
    const child = remediesFor({ drug: 'Tramadol', cls: 'mild', positives: ['Nausea or vomiting'], ageYears: 8 });
    expect(child[0].text).toMatch(/check the BNFc/);
    expect(child[0].drug).toBeUndefined();
    const abx = remediesFor({ drug: 'Clindamycin', cls: 'mild', positives: ['Diarrhoea'], ageYears: 40 });
    expect(abx.map(r => r.id)).toEqual(['diarrhoea_antibiotic']);
    expect(abx[0].text).toMatch(/loperamide/);
  });

  it('anaphylaxis: IM adrenaline by age (RCUK 2021)', () => {
    expect(emergencyFor(30).forPatient).toMatch(/500 micrograms/);
    expect(emergencyFor(12).forPatient).toMatch(/300 micrograms/);
    expect(emergencyFor(6).forPatient).toMatch(/300 micrograms/);
    expect(emergencyFor(4).forPatient).toMatch(/150 micrograms/);
    expect(emergencyFor(null).forPatient).toBeUndefined();
    expect(emergencyFor(30).steps.join(' ')).toMatch(/NOT first-line/);
  });
});

describe('the shared prescribing catalogue', () => {
  it('has all 28 categories, each with drugs', () => {
    expect(medicationCategories).toHaveLength(28);
    for (const c of medicationCategories) expect(drugsInCategory(c.value).length, c.value).toBeGreaterThan(0);
    expect(Object.keys(medicationDatabase).sort()).toEqual(medicationCategories.map(c => c.value).sort());
    expect(calculateQuantity('12 hourly', '7 days')).toBe(14);
  });
  it('the Pharmacy page reads the shared catalogue (no second copy)', () => {
    const src = readFileSync(join(process.cwd(), 'src/domains/pharmacy/pages/PharmacyPage.tsx'), 'utf8');
    expect(src).toMatch(/from '\.\.\/\.\.\/\.\.\/data\/prescribingCatalogue'/);
    expect(src).not.toMatch(/const medicationDatabase\s*=/);
    expect(src).not.toMatch(/const calculateQuantity\s*=/);
  });
});

describe('the bedside screen asks only what a patient can report', () => {
  it('leaves out blood-test findings and diagnosis names', () => {
    const labels = screenItems('Ceftriaxone').map(i => i.label);
    for (const bad of [/eosinophil/i, /anaemia/i, /sludge/i, /^anaphylaxis$/i, /colitis/i]) expect(labels.some(l => bad.test(l))).toBe(false);
    expect(labels).toContain('Diarrhoea');
    expect(labels).toContain('Swelling of the face, lips or tongue');
  });
});
