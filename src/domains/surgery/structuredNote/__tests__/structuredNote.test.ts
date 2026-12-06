import { describe, expect, it, vi } from 'vitest';
import { checkStructuredNote, blockingProblems } from '../checks';
import { buildUserPrompt, findingsCopiedVerbatim, parseStructuredReply, STRUCTURED_NOTE_PROMPT, SYSTEM_PROMPT } from '../extract';
import { mergeAiDraft } from '../merge';
import { legacySpecimens, specimensFromLegacy, structuredNoteSections } from '../format';
import { emptyStructuredNote, FIELDS, type StructuredPostOpNote } from '../types';
import { V } from '../vocab';

const DICTATION = 'Under GA, supine then right lateral. Cleaned with cetrimide, then savlon, dried, prepped with povidone iodine. '
  + 'Findings: 6 x 4 cm ulcer over the right lateral malleolus with slough, no exposed bone. Redivac drain to the right thigh. '
  + 'Observations hourly. Enoxaparin 40 mg daily.';

const note = (n: Partial<StructuredPostOpNote['note']>, rest: Partial<StructuredPostOpNote> = {}): StructuredPostOpNote =>
  ({ ...emptyStructuredNote(), ...rest, note: { hairRemoval: 'NOT_RECORDED', findings: 'Ulcer with slough.', ...n } });

const codes = (s: StructuredPostOpNote) => checkStructuredNote(s).map(p => `${p.severity}:${p.field}`);

describe('the owner\'s prompt is used word for word', () => {
  it('is the system prompt, followed only by the transport notes', () => {
    expect(STRUCTURED_NOTE_PROMPT).toContain('**Never invent a clinical fact.**');
    expect(STRUCTURED_NOTE_PROMPT).toContain('Being overruled by a form is how people');
    expect(SYSTEM_PROMPT.startsWith(STRUCTURED_NOTE_PROMPT.trim())).toBe(true);
  });

  it('every vocabulary in the prompt matches the app\'s list exactly', () => {
    const lists: [string, keyof typeof V][] = [['positions[]', 'positions'], ['incisionTypes[]', 'incisionTypes'], ['haemostasisMethods[]', 'haemostasisMethods'],
      ['closureMethods[]', 'closureMethods'], ['dressingTypes[]', 'dressingTypes'], ['woundMonitoring[]', 'woundMonitoring'], ['observations[]', 'observations'],
      ['escalationTriggers[]', 'escalationTriggers'], ['vtePlan', 'vtePlan'], ['reviewTiming', 'reviewTiming'], ['mobilisation', 'mobilisation']];
    for (const [anchor, name] of lists) {
      const at = STRUCTURED_NOTE_PROMPT.indexOf('`' + anchor + '`');
      expect(at, anchor).toBeGreaterThan(-1);
      const line = STRUCTURED_NOTE_PROMPT.slice(at).match(/`([A-Z_0-9]+(?:, [A-Z_0-9]+)+)`/);
      expect(line?.[1].split(', '), anchor).toEqual([...V[name]]);
    }
  });

  it('every field the prompt names in backticks exists in the form', () => {
    const named = new Set([...STRUCTURED_NOTE_PROMPT.matchAll(/`([a-z][A-Za-z,\s]+)`/g)]
      .flatMap(m => m[1].split(/,\s*/)).map(k => k.trim()).filter(k => /^[a-z][A-Za-z]+$/.test(k) && k !== 'null' && k !== 'false'));
    const rowKeys = ['sequence', 'kind', 'agent', 'dryingMethod', 'agentOther', 'site', 'notes', 'drainType', 'suction', 'destination', 'label', 'description',
      'restartInstruction', 'drainTypeOther', 'sizeFr', 'fixation', 'monitoring', 'removalCriteria', 'destinationOther', 'drugName', 'unresolved', 'problems',
      'findings', 'prepSteps', 'note'];
    const known = new Set([...FIELDS.map(f => f.key), ...rowKeys]);
    const missing = [...named].filter(k => !known.has(k));
    expect(missing).toEqual([]);
  });
});

describe('de-identification', () => {
  it('removes the patient\'s identifiers before the text leaves the device', () => {
    const p = buildUserPrompt({ dictation: 'Chinedu Okafor (EN/2026/0091) ulcer, call 08031234567', operationDate: '2026-12-06', identifiers: ['Chinedu', 'Okafor', 'EN/2026/0091'] });
    expect(p).not.toMatch(/Chinedu|Okafor|EN\/2026\/0091|08031234567/);
    expect(p).toContain('Operation date: 2026-12-06');
  });
});

describe('Claude\'s reply is checked in code', () => {
  const reply = {
    note: {
      positions: ['SUPINE', 'LATERAL_RIGHT', 'SIDEWAYS'],
      findings: '6 x 4 cm ulcer over the right lateral malleolus with slough, no exposed bone.',
      woundClass: 'VERY_DIRTY', estimatedBloodLossMl: '150', tourniquetMinutes: 'about twenty',
      boneExposed: false, pusPresent: 'no', feedingAt: 'after 6', reviewAt: '2026-12-07T08:00:00+01:00',
      vtePlan: 'PHARMACOLOGICAL', vteDrug: 'Enoxaparin', vteDose: '40 mg',
      madeUpField: 'x',
    },
    prepSteps: [
      { sequence: 3, kind: 'FINAL_PREP', agent: 'POVIDONE_IODINE' },
      { sequence: 1, kind: 'CLEANSE', agent: 'CETRIMIDE' },
      { sequence: 2, kind: 'CLEANSE', agent: 'SAVLON' },
      { sequence: 4, kind: 'DRY', agent: null, dryingMethod: 'TOWEL' },
    ],
    drains: [{ drainType: 'REDIVAC', site: 'right thigh' }],
    specimens: [], heldMedications: [],
    problems: [{ field: 'x', severity: 'blocking', message: 'model said so' }],
    unresolved: ['"the usual dressing"'],
  };
  const { note: s, dropped } = parseStructuredReply(JSON.stringify(reply), DICTATION);

  it('keeps allowed values and drops the rest, listing each for the surgeon', () => {
    expect(s.note.positions).toEqual(['SUPINE', 'LATERAL_RIGHT']);
    expect(s.note.woundClass).toBeNull();
    expect(s.note.estimatedBloodLossMl).toBe(150);
    expect(s.note.tourniquetMinutes).toBeNull();
    expect(s.note.boneExposed).toBe(false);
    expect(s.note.pusPresent).toBeNull();
    expect(s.note.feedingAt).toBeNull();
    expect(s.note.reviewAt).toBe('2026-12-07T08:00:00+01:00');
    expect(s.note).not.toHaveProperty('madeUpField');
    expect(dropped).toEqual(expect.arrayContaining(['positions: "SIDEWAYS"', 'woundClass: "VERY_DIRTY"', 'tourniquetMinutes: "about twenty"', 'pusPresent: "no"', 'feedingAt: "after 6"']));
    expect(s.unresolved).toContain('"the usual dressing"');
    expect(s.unresolved.some(u => u.includes('VERY_DIRTY'))).toBe(true);
  });

  it('silence stays silence: unmentioned booleans are null, hair removal is NOT_RECORDED', () => {
    expect(s.note.complicationOccurred).toBeNull();
    expect(s.note.hairRemoval).toBe('NOT_RECORDED');
  });

  it('prep steps come back one per row, in the order performed', () => {
    expect(s.prepSteps.map(p => [p.sequence, p.agent ?? p.kind])).toEqual([[1, 'CETRIMIDE'], [2, 'SAVLON'], [3, 'POVIDONE_IODINE'], [4, 'DRY']]);
    expect(s.prepSteps[3].dryingMethod).toBeNull();
  });

  it('flags findings that were reworded rather than copied', () => {
    expect(findingsCopiedVerbatim('6 x 4 cm ulcer over the right lateral malleolus with slough', DICTATION)).toBe(true);
    expect(findingsCopiedVerbatim('Large sloughy lateral malleolar ulcer', DICTATION)).toBe(false);
    const reworded = parseStructuredReply({ note: { findings: 'Large sloughy lateral malleolar ulcer' } }, DICTATION).note;
    expect(reworded.unresolved[0]).toMatch(/not copied word for word/);
  });

  it('refuses a reply that is not a JSON object', () => {
    expect(() => parseStructuredReply('[1,2]', DICTATION)).toThrow();
  });
});

describe('blocking checks (the note cannot be saved)', () => {
  it('1. empty findings', () => {
    expect(codes(note({ findings: null }))).toContain('blocking:findings');
    expect(codes(note({ findings: '   ' }))).toContain('blocking:findings');
  });
  it('2. OTHER without its text', () => {
    expect(codes(note({ positions: ['SUPINE', 'OTHER'] }))).toContain('blocking:positionOther');
    expect(codes(note({ positions: ['OTHER'], positionOther: 'Park bench' }))).not.toContain('blocking:positionOther');
    expect(codes(note({ escalationTriggers: ['OTHER'] }))).toContain('blocking:escalationOther');
  });
  it('3. "at a set time" without a time', () => {
    expect(codes(note({ feedingTiming: 'AT_TIME' }))).toContain('blocking:feedingAt');
    expect(codes(note({ catheterAction: 'REMOVE_AT_TIME' }))).toContain('blocking:catheterRemovalAt');
    expect(codes(note({ reviewTiming: 'AT_TIME', reviewAt: '2026-12-07T08:00:00+01:00' }))).not.toContain('blocking:reviewAt');
  });
  it('4–5. VTE plan without its details', () => {
    expect(codes(note({ vtePlan: 'MECHANICAL' }))).toContain('blocking:vteMechanical');
    expect(codes(note({ vtePlan: 'BOTH', vteMechanical: ['GRADUATED_STOCKINGS'], vteDrug: 'Enoxaparin' }))).toContain('blocking:vteDose');
    expect(codes(note({ vtePlan: 'PHARMACOLOGICAL', vteDrug: 'Enoxaparin', vteDose: '40 mg' })).filter(c => c.startsWith('blocking'))).toEqual([]);
  });
  it('6. antibiotic plan without a drug', () => {
    expect(codes(note({ antibioticPlan: 'THERAPEUTIC' }))).toContain('blocking:antibioticDrug');
    expect(codes(note({ antibioticPlan: 'NONE' }))).not.toContain('blocking:antibioticDrug');
  });
  it('7. held medicine with a restart instruction but no name', () => {
    const s = note({}, { heldMedications: [{ drugName: null, previousDose: null, reasonHeld: null, restartInstruction: 'WHEN_ORAL_ESTABLISHED', restartAt: null, restartOther: null }] });
    expect(codes(s)).toContain('blocking:heldMedications.0.drugName');
  });
  it('8. observations with no frequency (never filled in for the surgeon)', () => {
    expect(codes(note({ observations: ['PULSE'] }))).toContain('blocking:observationFrequency');
  });
  it('9. limb both elevated and dependent', () => {
    expect(codes(note({ positionRestrictions: ['LIMB_ELEVATED', 'LIMB_DEPENDENT'] }))).toContain('blocking:positionRestrictions');
  });
});

describe('advisory checks (shown, saving still allowed)', () => {
  it('1–2. VTE blank and no escalation', () => {
    const c = codes(note({}));
    expect(c).toContain('advisory:vtePlan');
    expect(c).toContain('advisory:escalationTriggers');
    expect(blockingProblems(checkStructuredNote(note({})))).toEqual([]);
  });
  it('3–4. nil by mouth contradictions are reported, not resolved', () => {
    const s = note({ feedingTiming: 'NIL_BY_MOUTH', oralMedicationTiming: 'IMMEDIATELY', dietType: 'SOFT_DIET' });
    expect(codes(s)).toEqual(expect.arrayContaining(['advisory:oralMedicationTiming', 'advisory:dietType']));
    expect(s.note.oralMedicationTiming).toBe('IMMEDIATELY');
  });
  it('5. bed rest with the limb dependent and no elevation', () => {
    expect(codes(note({ mobilisation: 'BED_REST', positionRestrictions: ['LIMB_DEPENDENT'] }))).toContain('advisory:positionRestrictions');
  });
  it('6. drain with no monitoring or removal plan', () => {
    const s = note({}, { drains: [{ drainType: 'REDIVAC', drainTypeOther: null, site: 'thigh', sizeFr: null, suction: null, fixation: null, monitoring: null, removalCriteria: null }] });
    expect(codes(s)).toContain('advisory:drains.0');
  });
});

describe('merging Claude\'s draft into a filled form', () => {
  it('keeps what Claude left blank, and lists every disagreement instead of hiding it', () => {
    const current = note({ estimatedBloodLossMl: 200, findings: 'typed earlier', surgeonName: 'Dr A' });
    const ai = note({ estimatedBloodLossMl: 300, findings: 'typed earlier', surgeonName: null, woundClass: 'CLEAN' });
    const m = mergeAiDraft(current, ai);
    expect(m.note.surgeonName).toBe('Dr A');
    expect(m.note.estimatedBloodLossMl).toBe(300);
    expect(m.note.woundClass).toBe('CLEAN');
    expect(m.unresolved.some(u => u.includes('200') && u.includes('300'))).toBe(true);
  });
  it('a recorded hair-removal answer is not overwritten by the NOT_RECORDED default', () => {
    const m = mergeAiDraft(note({ hairRemoval: 'NOT_PERFORMED' }), note({}));
    expect(m.note.hairRemoval).toBe('NOT_PERFORMED');
  });
});

describe('PDF and older screens', () => {
  it('prints only what was recorded, orders labelled as orders', () => {
    const secs = structuredNoteSections(note({ vtePlan: 'NOT_INDICATED', observations: ['PULSE'], observationFrequency: 'hourly' }));
    expect(secs.find(s => s.heading === 'Orders: VTE prophylaxis')?.rows).toEqual([['VTE plan', 'Not indicated']]);
    expect(secs.find(s => s.heading === 'Incision')).toBeUndefined();
  });
  it('specimens convert both ways for the lab-request code', () => {
    const legacy = legacySpecimens([{ label: 'A', description: 'ulcer edge', site: 'ankle', destination: 'HISTOPATHOLOGY', destinationOther: null },
      { label: 'B', description: 'slough', site: null, destination: 'DISCARDED', destinationOther: null }]);
    expect(legacy).toEqual([{ type: 'histology', site: 'ankle', notes: 'A: ulcer edge' }]);
    expect(specimensFromLegacy([{ type: 'Tissue biopsy', site: 'ankle', notes: '' }])[0].destination).toBe('HISTOPATHOLOGY');
  });
});

describe('requestStructuredNote', () => {
  it('sends the owner\'s prompt at low effort in JSON mode and parses the reply', async () => {
    vi.resetModules();
    const calls: unknown[] = [];
    vi.doMock('../../../../services/aiProxy', () => ({
      proxyChat: async (a: unknown) => { calls.push(a); return JSON.stringify({ note: { findings: 'ulcer over the right lateral malleolus' } }); },
      aiFailureReason: (e: unknown) => String(e),
    }));
    const { requestStructuredNote } = await import('../extract');
    const s = await requestStructuredNote({ dictation: DICTATION, operationDate: '2026-12-06' });
    expect(s.note.findings).toBe('ulcer over the right lateral malleolus');
    expect(s.ai?.at).toBeTruthy();
    expect(calls[0]).toMatchObject({ effort: 'low', responseFormat: { type: 'json_object' } });
    vi.doUnmock('../../../../services/aiProxy');
  });
});

describe('the full post-op note PDF', () => {
  it('prints theatre sections after Operative Details and orders after the orders, without repeating findings or specimens', async () => {
    const { structuredPdfParts } = await import('../../../../utils/postOpNotePdfGenerator');
    const s = note({ positions: ['SUPINE'], findings: 'ulcer', vtePlan: 'NOT_INDICATED', escalationTriggers: ['FEVER'] }, {
      specimens: [{ label: 'A', description: 'edge', site: null, destination: 'HISTOPATHOLOGY', destinationOther: null }],
    });
    const parts = structuredPdfParts({ structuredNote: s } as never);
    expect(parts.operation.map(p => p.heading)).toEqual(['Positioning', 'Hair removal']);
    expect(parts.orders.map(p => p.heading)).toEqual(['VTE prophylaxis', 'When to call the doctor']);
    const text = JSON.stringify(parts);
    expect(text).not.toContain('ulcer');
    expect(text).not.toContain('Specimen 1');
    expect(structuredPdfParts({} as never)).toEqual({ operation: [], orders: [] });
  });
});

describe('the old free-text order fields now follow the structured orders', () => {
  it('are blank when nothing was ordered: no default order text is invented', async () => {
    const { legacyOrdersFrom } = await import('../format');
    const o = legacyOrdersFrom(note({}));
    expect(o).toEqual({ vitalSignsFrequency: '', position: '', dietInstructions: '', monitoringInstructions: [], ivFluids: undefined, drainCare: undefined, catheterCare: undefined });
  });
  it('carry the structured orders as text for older screens and the share summary', async () => {
    const { legacyOrdersFrom } = await import('../format');
    const o = legacyOrdersFrom(note({
      observations: ['PULSE', 'BLOOD_PRESSURE'], observationFrequency: 'hourly for 6 hours',
      wardPosition: 'HEAD_UP', headElevationDegrees: 30, positionRestrictions: ['LIMB_ELEVATED'],
      feedingTiming: 'WHEN_AWAKE', dietType: 'CLEAR_FLUIDS', fluidPlan: 'MAINTENANCE', fluidType: 'Normal saline',
      woundMonitoring: ['MONITOR_BLEEDING'], escalationTriggers: ['FEVER'], catheterPresent: false,
    }, { drains: [{ drainType: 'REDIVAC', drainTypeOther: null, site: 'thigh', sizeFr: null, suction: null, fixation: null, monitoring: 'output 4-hourly', removalCriteria: '<30 mL/24 h' }] }));
    expect(o.vitalSignsFrequency).toBe('Pulse, Blood pressure; hourly for 6 hours');
    expect(o.position).toBe('Head up; head up 30°; Limb elevated');
    expect(o.dietInstructions).toBe('When awake; Clear fluids');
    expect(o.ivFluids).toBe('Maintenance; Normal saline');
    expect(o.drainCare).toBe('Drain 1 (thigh); monitor: output 4-hourly; remove: <30 mL/24 h');
    expect(o.catheterCare).toBeUndefined();
    expect(o.monitoringInstructions).toEqual(['Monitor bleeding', 'Call the doctor: fever']);
  });
  it('the full form no longer has the free-text orders box or its default orders', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/domains/surgery/pages/PostOpNoteFormPage.tsx', 'utf8');
    expect(src).not.toMatch(/Every 4 hours for 24 hours|Head elevated 30-45 degrees|register\('vitalSignsFrequency'\)|label="Drain Care"/);
  });
});
