/**
 * Stage 2 of "Not available" / "Request" (owner, 25 Dec 2026): the clinical
 * calculators (critical care) and the limb salvage assessment (diabetic
 * foot). Each value box maps explicitly to a catalogue test, or offers
 * "Not available" only; a calculator without a patient never offers
 * Request. Fictional data.
 */
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { catalogEntry, isValueField, requestTestsFor, type RequestableField } from '../fieldRequests';
import { collectRequested, readStatus, withStatus } from '../fieldStatus';
import { FieldStatusChips } from '../components/FieldStatusChips';
import { CalcFieldChips, CalcRequestProvider } from '../../calculators/requests/calcRequests';

const num = (id: string, label: string): RequestableField => ({ id, label, kind: 'number' });
const codes = (f: RequestableField) => requestTestsFor(f)?.map(t => t.code) ?? null;

/** Every calculator lab box, as the calculators pass it (id "calc.<calculator>.<field>"), with its test. */
const CALCULATOR_FIELDS: Array<[RequestableField, string[] | null]> = [
  [num('calc.sodium.sodium', 'Sodium'), ['electrolytes']],
  [num('calc.potassium.potassium', 'Potassium'), ['electrolytes']],
  [num('calc.acidbase.ph', 'pH'), null],
  [num('calc.acidbase.pco2', 'PCO2'), null],
  [num('calc.acidbase.hco3', 'HCO3'), null],
  [num('calc.acidbase.sodium', 'Sodium'), ['electrolytes']],
  [num('calc.acidbase.chloride', 'Chloride'), ['electrolytes']],
  [num('calc.acidbase.albumin', 'Albumin'), ['albumin']],
  [num('calc.gfr.creatinine', 'Creatinine'), ['creatinine']],
  [num('calc.bnf.egfr', 'eGFR'), ['egfr']],
  [num('calc.sicklecell.hb', 'Haemoglobin'), ['hb']],
  [num('calc.sicklecell.hbs', 'HbS (%)'), ['hb_genotype']],
  [num('calc.sicklecell.reticulocytes', 'Reticulocytes'), ['reticulocytes']],
  [num('calc.sicklecell.albumin', 'Serum albumin'), ['albumin']],
];

/** Every limb salvage box, as the steps pass it. */
const LIMB_FIELDS: Array<[RequestableField, string[] | null]> = [
  [num('limb_salvage.abi', 'Ankle-Brachial Index (ABI)'), null],
  [num('limb_salvage.tbi', 'Toe-Brachial Index (TBI)'), ['tbi']],
  [num('limb_salvage.wbc', 'WBC'), ['wbc']],
  [num('limb_salvage.crp', 'CRP'), ['crp']],
  [num('limb_salvage.procalcitonin', 'Procalcitonin'), ['procalcitonin']],
  [num('limb_salvage.lactate', 'Lactate'), ['lactate']],
  [{ id: 'limb_salvage.xray', label: 'X-ray of the foot', kind: 'check' }, ['xr_foot_ap', 'xr_foot_lat', 'xr_foot_obl']],
  [{ id: 'limb_salvage.mri', label: 'MRI (osteomyelitis)', kind: 'select', options: ['Not Done', 'Negative', 'Suspicious', 'Positive'] }, ['mri_osteo']],
  [{ id: 'limb_salvage.bone_biopsy', label: 'Bone biopsy', kind: 'select', options: ['Not Done', 'Negative', 'Positive'] }, ['bone_biopsy_culture']],
  [num('limb_salvage.creatinine', 'Creatinine'), ['creatinine']],
  [num('limb_salvage.urea', 'Urea / BUN'), ['urea']],
  [num('limb_salvage.egfr', 'eGFR'), ['egfr']],
  [num('limb_salvage.hba1c', 'HbA1c'), ['hba1c']],
  [num('limb_salvage.fbs', 'Fasting blood glucose'), ['fbg']],
  [num('limb_salvage.albumin', 'Albumin'), ['albumin']],
  [num('limb_salvage.prealbumin', 'Prealbumin'), ['prealbumin']],
];

describe('calculator and limb salvage fields → catalogue tests', () => {
  it.each([...CALCULATOR_FIELDS, ...LIMB_FIELDS])('%o', (field, want) => {
    expect(codes(field)).toEqual(want);
    for (const c of want ?? []) expect(catalogEntry(c), c).toBeDefined();
  });

  it('every box is a value field, so it offers "Not available" at least', () => {
    for (const [f] of [...CALCULATOR_FIELDS, ...LIMB_FIELDS]) {
      if (f.kind === 'check') continue; // the X-ray tick records a finding; it offers Request only
      expect(isValueField(f), f.id).toBe(true);
    }
  });

  it('blood gas values and the ABI never offer Request (not in the catalogue / measured in clinic)', () => {
    expect(codes(num('calc.acidbase.ph', 'pH'))).toBeNull();
    expect(codes(num('calc.acidbase.pco2', 'PCO2'))).toBeNull();
    expect(codes(num('limb_salvage.abi', 'Ankle-Brachial Index (ABI)'))).toBeNull();
    // Lookalikes stay out: a history value and a dose are not tests to order.
    expect(codes(num('limb_salvage.x', 'Usual albumin'))).toBeNull();
    expect(codes(num('limb_salvage.y', 'Zinc dose'))).toBeNull();
    expect(codes(num('limb_salvage.z', 'Pack years'))).toBeNull();
  });
});

describe('a status map kept beside the form (calculators, limb salvage)', () => {
  it('collects the requested tests, once each, and ignores "Not available"', () => {
    let map: Record<string, string> = {};
    map = withStatus(map, 'calc.acidbase.sodium', { kind: 'req', codes: ['electrolytes'] });
    map = withStatus(map, 'calc.acidbase.chloride', { kind: 'req', codes: ['electrolytes'] });
    map = withStatus(map, 'calc.acidbase.albumin', { kind: 'req', codes: ['albumin'] });
    map = withStatus(map, 'calc.acidbase.ph', { kind: 'na' });
    expect(collectRequested(map)).toEqual([
      { code: 'electrolytes', fieldIds: ['calc.acidbase.sodium', 'calc.acidbase.chloride'] },
      { code: 'albumin', fieldIds: ['calc.acidbase.albumin'] },
    ]);
    expect(readStatus(map, 'calc.acidbase.ph')).toEqual({ kind: 'na' });
    // Plain JSON: kept in session storage, or inside the limb salvage comorbidities column.
    expect(collectRequested(JSON.parse(JSON.stringify({ comorbidities: { fieldStatus: map } })))).toHaveLength(2);
  });
});

describe('chips', () => {
  const sodium = num('calc.sodium.sodium', 'Sodium');
  it('without a patient a calculator offers "Not available" only', () => {
    const html = renderToStaticMarkup(<FieldStatusChips field={sodium} status={null} hasValue={false} onStatus={() => {}} allowRequest={false} />);
    expect(html).toContain('Not available');
    expect(html).not.toContain('Request');
  });

  it('with a patient it offers Request for a catalogue test', () => {
    const html = renderToStaticMarkup(<FieldStatusChips field={sodium} status={null} hasValue={false} onStatus={() => {}} />);
    expect(html).toContain('Not available');
    expect(html).toContain('Request');
  });

  it('a calculator box shows nothing outside the calculators page (no panel to collect requests)', () => {
    expect(renderToStaticMarkup(<CalcFieldChips id="sodium" label="Sodium" value="" onClear={() => {}} />)).toBe('');
  });

  it('inside the page it follows the patient: Request only when one is open', () => {
    const state = (patientId: string | null) => ({ patientId, calculator: 'sodium', map: {}, setMap: () => {}, sourceKey: 'calc:sodium:s1' });
    const withPatient = renderToStaticMarkup(
      <CalcRequestProvider value={state('p1')}><CalcFieldChips id="sodium" label="Sodium" value="" onClear={() => {}} /></CalcRequestProvider>);
    const without = renderToStaticMarkup(
      <CalcRequestProvider value={state(null)}><CalcFieldChips id="sodium" label="Sodium" value="" onClear={() => {}} /></CalcRequestProvider>);
    expect(withPatient).toContain('fs-req-calc.sodium.sodium');
    expect(without).not.toContain('fs-req-');
    expect(without).toContain('fs-na-calc.sodium.sodium');
  });

  it('a box holding a value offers no "Not available"', () => {
    const state = { patientId: 'p1', calculator: 'gfr', map: {}, setMap: () => {}, sourceKey: 'calc:gfr:s1' };
    const html = renderToStaticMarkup(
      <CalcRequestProvider value={state}><CalcFieldChips id="creatinine" label="Creatinine" value="1.4" onClear={() => {}} /></CalcRequestProvider>);
    expect(html).not.toContain('Not available');
    expect(html).toContain('Request');
  });
});
