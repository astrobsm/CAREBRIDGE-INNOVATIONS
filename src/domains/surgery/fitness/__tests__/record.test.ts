import { describe, expect, it } from 'vitest';
import { assessFitness } from '../engine';
import { buildFitnessNote, exportNoteText } from '../note';
import { leaksHiv } from '../assisted';
import { buildFitnessRecord, readFitnessPayload } from '../record';
import { base, has, meds, withLabs } from './fixtures';

const i = withLabs(base({ conditions: has('hiv'), medications: meds('Lopinavir/ritonavir', 'Midazolam'), hiv: { onArt: true } }), { cd4: 500, viralLoad: 20 });
const a = assessFitness(i);

describe('saved assessment', () => {
  it('is a calculatorResults row tied to the surgery, with the verdict as the band', () => {
    const note = buildFitnessNote(a, i, { includeHiv: true });
    const row = buildFitnessRecord({ patientId: 'p1', surgeryId: 's1', inputs: i, overrides: {}, assessment: a, note, by: { id: 'u1', name: 'Dr A' }, now: '2026-12-05T10:00:00Z' }, () => 'id-1');
    expect(row).toMatchObject({ id: 'id-1', calculatorType: 'surgical_fitness', context: 'pre_op', surgeryId: 's1', band: a.verdict, notes: note });
    const back = readFitnessPayload(row)!;
    expect(back.note).toBe(note);
    expect(back.summary.verdict).toBe(a.verdict);
    expect(readFitnessPayload({ ...row, calculatorType: 'caprini' })).toBeNull();
  });
});

describe('HIV in the export', () => {
  it('the clinician-edited note loses every HIV line unless HIV is ticked', () => {
    const note = buildFitnessNote(a, i, { includeHiv: true }) + '\nPatient asked about HIV clinic follow-up.';
    expect(leaksHiv(note)).toBe(true);
    expect(leaksHiv(exportNoteText(note, false))).toBe(false);
    expect(exportNoteText(note, true)).toBe(note);
  });
});
