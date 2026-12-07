/**
 * A slip row named "BUN" (blood urea nitrogen) in mg/dL was read as UREA mg/dL,
 * because "bun" is one of urea's synonyms: 14 mg/dL BUN (urea 5.0 mmol/L) became
 * 2.3 mmol/L. Every place a named row is converted now takes the BUN rule
 * (÷ 2.8014). Fictional values.
 */
import { describe, expect, it } from 'vitest';
import { isBunName, toCanonical, unitRuleFor } from '../../clinician-assistant/services/engine/units';
import { ANALYTE_BY_KEY } from '../../clinician-assistant/services/engine/referenceRanges';
import { parseLabValues } from '../../clinician-assistant/services/parse/labParser';
import { toAnalyte } from '../../clinician-assistant/services/analyteMapping';
import { emptyPatient } from '../../clinician-assistant/services/engine/types';
import { buildResultRows, unitFactor, unitsFor } from '../labPanels';
import { normaliseScan } from '../scanLab';
import { buildSeries } from '../series';
import { BUN_MGDL_PER_MMOL, UREA_MGDL_PER_MMOL } from '../../../utils/units/analytes';
import type { Investigation } from '../../../types';

const urea = ANALYTE_BY_KEY.urea;
const BUN14 = 14 / BUN_MGDL_PER_MMOL; // 4.997 mmol/L urea

describe('BUN names', () => {
  it('recognises BUN and urea-nitrogen names, and not plain urea', () => {
    for (const n of ['BUN', 'bun', 'Blood urea nitrogen', 'Serum urea nitrogen', 'Urea nitrogen', 'Urea-N', 'BUN (serum)']) expect(isBunName(n)).toBe(true);
    for (const n of ['Urea', 'Serum urea', 'E/U/Cr', 'Urea (mmol/L)', 'Bunch', '', undefined]) expect(isBunName(n)).toBe(false);
  });
  it('only urea rows switch rule', () => {
    expect(unitRuleFor(urea, 'BUN')).toBe('bun');
    expect(unitRuleFor(urea, 'Urea')).toBe('urea');
    expect(unitRuleFor(ANALYTE_BY_KEY.creatinine, 'BUN')).toBe('creatinine');
  });
  it('the BUN rule: mg/dL ÷ 2.8014, mmol/L unchanged', () => {
    expect(toCanonical('bun', 14, 'mg/dL').value).toBeCloseTo(BUN14, 3);
    expect(toCanonical('bun', 5, 'mmol/L').value).toBe(5);
  });
});

describe('every slip reader: BUN mg/dL → urea mmol/L', () => {
  it('clinician-assistant text parser', () => {
    const r = parseLabValues('BUN 14 mg/dL\nCreatinine 80 umol/L', emptyPatient(), 's1', 0.9);
    const u = r.analytes.find(a => a.key === 'urea')!;
    expect(u.value).toBeCloseTo(BUN14, 2);
    const plain = parseLabValues('Urea 30 mg/dL', emptyPatient(), 's1', 0.9).analytes.find(a => a.key === 'urea')!;
    expect(plain.value).toBeCloseTo(30 / UREA_MGDL_PER_MMOL, 2); // urea mg/dL unchanged
  });

  it('clinician-assistant stored-row mapping (record extraction)', () => {
    expect(toAnalyte('Blood urea nitrogen', '14', 'mg/dL').analyte!.value).toBeCloseTo(BUN14, 2);
    expect(toAnalyte('Urea', '30', 'mg/dL').analyte!.value).toBeCloseTo(30 / UREA_MGDL_PER_MMOL, 2);
    expect(toAnalyte('Urea', '5.0', 'mmol/L').analyte!.value).toBe(5);
  });

  it('scan-to-results (Claude slip reading → saved rows)', () => {
    const scan = normaliseScan({ components: [{ name: 'BUN', value: '14', unit: 'mg/dL' }] });
    expect(scan.rows[0].key).toBe('urea');
    const built = buildResultRows(scan.rows, { at: new Date('2026-12-01T09:00:00Z') });
    expect(built.problems).toEqual([]);
    expect(Number(built.results[0].value)).toBeCloseTo(BUN14, 2);
    expect(built.results[0].interpretation).toBe('entered as 14 BUN mg/dL');
  });

  it('typed results entry: the urea row offers BUN mg/dL as well as urea mg/dL', () => {
    expect(unitsFor('urea')).toEqual(expect.arrayContaining(['mmol/L', 'BUN mg/dL', 'mg/dL']));
    expect(unitFactor(urea, 'BUN mg/dL', 'Urea')).toBeCloseTo(1 / BUN_MGDL_PER_MMOL, 10);
    expect(unitFactor(urea, 'mg/dL', 'Urea')).toBeCloseTo(1 / UREA_MGDL_PER_MMOL, 10);
    expect(unitFactor(urea, 'mmol/L', 'BUN')).toBe(1);
  });

  it('stored results charted: a row saved as "BUN" in mg/dL is read as BUN', () => {
    const inv = {
      id: 'i1', patientId: 'p1', status: 'completed', requestedAt: new Date('2026-11-01'),
      results: [{ id: 'r1', parameter: 'BUN', value: '14', unit: 'mg/dL', resultDate: new Date('2026-11-01T08:00:00Z') }],
    } as unknown as Investigation;
    const s = buildSeries([inv]).flatMap(p => p.series).find(x => x.key === 'urea')!;
    expect(s.points[0].value).toBeCloseTo(BUN14, 2);
  });
});
