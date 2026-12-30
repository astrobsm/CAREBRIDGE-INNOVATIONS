/**
 * Pre-op readiness card (owner 30 Dec 2026): results and safety checks per
 * booked operation, flags only. Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import { isUpcoming, preopChecks, PREOP_CHECKS_CONFIRMED, resultWindow, type PreopChecksInput } from '../preopChecks';
import { surgicalReadiness } from '../readiness';
import { FITNESS_CALCULATOR_TYPE, fitnessSignKey } from '../../fitness/record';
import type { BloodTransfusion, CalculatorResult, Investigation, InvestigationRequestBundle, Prescription, Surgery } from '../../../../types';

const D = 86_400_000;
const NOW = new Date('2026-12-30T09:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * D).toISOString();
const PID = 'pt-fictional-preop';

const surgery = (over: Partial<Surgery> = {}): Surgery => ({
  id: 's-preop', patientId: PID, hospitalId: 'h1', procedureName: 'Split skin graft', type: 'elective', category: 'major',
  preOperativeAssessment: { asaScore: 2, npoStatus: false, consentSigned: false, bloodTyped: false, investigations: [], riskFactors: [] },
  scheduledDate: new Date(NOW.getTime() + 3 * D), status: 'scheduled', surgeon: 'Dr Test',
  createdAt: NOW, updatedAt: NOW, ...over,
});

let seq = 0;
const inv = (at: string, rows: Array<[string, string, string?]>): Investigation => ({
  id: `inv-preop-${++seq}`, patientId: PID, name: 'Results', status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, ...(unit ? { unit } : {}), resultDate: at })),
} as unknown as Investigation);

const rx = (name: string, over: Record<string, unknown> = {}): Prescription => ({
  id: `rx-${name}`, patientId: PID, prescribedAt: new Date(NOW.getTime() - 2 * D), status: 'active',
  medications: [{ id: `m-${name}`, name, dosage: '1 tab', frequency: 'daily', route: 'oral', duration: '30 days', ...over }],
} as unknown as Prescription);

const adult = { dateOfBirth: new Date('1970-03-01'), gender: 'male' as const, chronicConditions: [] as string[] };

const goodLabs = () => [inv(ago(2), [
  ['Haemoglobin', '13.2', 'g/dL'], ['Potassium', '4.2', 'mmol/L'], ['Creatinine', '80', 'umol/L'], ['INR', '1.0'],
])];

const base = (over: Partial<PreopChecksInput> = {}): PreopChecksInput => ({
  surgery: surgery(), patient: adult, investigations: goodLabs(), now: NOW, ...over,
});

const check = (c: ReturnType<typeof preopChecks>, id: string) => c.checks.find(x => x.id === id)!;

describe('pre-op checks: results', () => {
  it('is owner-confirmed (30 Dec 2026), no draft badge', () => {
    expect(PREOP_CHECKS_CONFIRMED).toBe(true);
    expect(preopChecks(base()).draft).toBe(false);
  });

  it('reads good recent results as OK, with the value and date', () => {
    const c = preopChecks(base());
    expect(check(c, 'hb')).toMatchObject({ status: 'ok' });
    expect(check(c, 'hb').detail).toMatch(/Hb 13.2 g\/dL on 28 Dec/);
    expect(check(c, 'k').status).toBe('ok');
    expect(check(c, 'egfr').status).toBe('ok');
    expect(check(c, 'egfr').detail).toMatch(/calculated from creatinine/);
    expect(check(c, 'inr').status).toBe('ok');
  });

  it('flags Hb below the surgical transfusion level (8) as not ready', () => {
    const c = preopChecks(base({ investigations: [inv(ago(1), [['Haemoglobin', '7.6', 'g/dL']])] }));
    expect(check(c, 'hb').status).toBe('stop');
    expect(check(c, 'hb').detail).toMatch(/below 8 g\/dL/);
    expect(c.ready).toBe(false);
    // …and blood becomes needed even for a minor operation.
    const minor = preopChecks(base({ surgery: surgery({ category: 'minor' }), investigations: [inv(ago(1), [['Haemoglobin', '7.6', 'g/dL']])] }));
    expect(check(minor, 'blood').status).toBe('not_done');
  });

  it('uses 9 g/dL when active bleeding is recorded', () => {
    const c = preopChecks(base({ activeBleeding: true, investigations: [inv(ago(1), [['Haemoglobin', '8.5', 'g/dL']])] }));
    expect(check(c, 'hb').status).toBe('stop');
    expect(check(c, 'hb').detail).toMatch(/below 9 g\/dL/);
  });

  it('flags potassium outside 3.0–5.5 and INR above 1.5', () => {
    const c = preopChecks(base({ investigations: [inv(ago(1), [['Haemoglobin', '13', 'g/dL'], ['Potassium', '5.9', 'mmol/L'], ['Creatinine', '80', 'umol/L'], ['INR', '1.8']])] }));
    expect(check(c, 'k').status).toBe('stop');
    expect(check(c, 'inr').status).toBe('stop');
  });

  it('never reads a missing or too-old result as normal', () => {
    const c = preopChecks(base({ investigations: [inv(ago(12), [['Haemoglobin', '13', 'g/dL'], ['Potassium', '4', 'mmol/L']])] }));
    expect(check(c, 'hb').status).toBe('not_done');
    expect(check(c, 'hb').detail).toMatch(/12 days ago.*older than 7 days/);
    expect(check(c, 'egfr').status).toBe('not_done');
    expect(check(c, 'egfr').detail).toMatch(/No creatinine on record/);
    expect(c.ready).toBe(false);
  });

  it('allows 30-day results for a minor elective operation in a well patient (ASA 1–2)', () => {
    expect(resultWindow(surgery({ category: 'minor', type: 'elective' })).days).toBe(30);
    expect(resultWindow(surgery({ category: 'minor', type: 'emergency' })).days).toBe(7);
    expect(resultWindow(surgery({ category: 'intermediate' })).days).toBe(7);
    const asa3 = surgery({ category: 'minor', preOperativeAssessment: { ...surgery().preOperativeAssessment, asaScore: 3 } });
    expect(resultWindow(asa3).days).toBe(7);
    const c = preopChecks(base({ surgery: surgery({ category: 'minor' }), investigations: [inv(ago(20), [['Haemoglobin', '13', 'g/dL'], ['Potassium', '4', 'mmol/L'], ['Creatinine', '80', 'umol/L']])] }));
    expect(check(c, 'hb').status).toBe('ok');
    expect(check(c, 'inr').status).toBe('na');
  });

  it('does not work out eGFR without the age, and says so', () => {
    const c = preopChecks(base({ patient: { ...adult, dateOfBirth: undefined as never } }));
    expect(check(c, 'egfr').status).toBe('check');
    expect(check(c, 'egfr').detail).toMatch(/eGFR not worked out \(age/);
  });

  it('asks for glucose and HbA1c only with diabetes, and holds an elective case above 8.5%', () => {
    const plain = preopChecks(base());
    expect(check(plain, 'glucose').status).toBe('na');
    expect(check(plain, 'hba1c').status).toBe('na');
    const dm = { ...adult, chronicConditions: ['Type 2 diabetes mellitus'] };
    const missing = preopChecks(base({ patient: dm }));
    expect(check(missing, 'glucose').status).toBe('not_done');
    expect(check(missing, 'hba1c').status).toBe('not_done');
    const high = preopChecks(base({ patient: dm, investigations: [...goodLabs(), inv(ago(1), [['Glucose', '14', 'mmol/L']]), inv(ago(40), [['HbA1c', '9.4', '%']])] }));
    expect(check(high, 'glucose').status).toBe('check');
    expect(check(high, 'hba1c').status).toBe('stop');
    const emergency = preopChecks(base({ patient: dm, surgery: surgery({ type: 'emergency' }), investigations: [...goodLabs(), inv(ago(1), [['Glucose', '9', 'mmol/L']])] }));
    expect(check(emergency, 'hba1c').status).toBe('na');
  });

  it('counts metformin or insulin as diabetes for the glucose check', () => {
    const c = preopChecks(base({ prescriptions: [rx('Metformin')] }));
    expect(check(c, 'glucose').status).toBe('not_done');
  });
});

describe('pre-op checks: safety records', () => {
  const fitness = (verdict: string, signed: boolean, over: Partial<CalculatorResult> = {}): CalculatorResult => {
    const note = 'Fictional fitness note.';
    return {
      id: `fit-${verdict}`, patientId: PID, calculatorType: FITNESS_CALCULATOR_TYPE, calculatorName: 'Surgical fitness assessment',
      surgeryId: 's-preop', calculatedAt: ago(1), createdAt: ago(1), updatedAt: ago(1),
      inputValues: {
        version: 1, engineVersion: 'x', inputs: {}, overrides: {}, note,
        summary: { verdict, reasons: [], numbers: {}, ageBand: 'adult', mealPlan: null },
        signOff: signed ? { byId: 'u1', byName: 'Dr Fictional', role: 'consultant', at: ago(1), key: fitnessSignKey(verdict as never, note, false) } : null,
      },
      ...over,
    } as unknown as CalculatorResult;
  };

  it('needs a doctor-approved fitness assessment', () => {
    expect(check(preopChecks(base()), 'fitness').status).toBe('not_done');
    expect(check(preopChecks(base({ calculatorResults: [fitness('proceed', false)] })), 'fitness').status).toBe('check');
    const ok = check(preopChecks(base({ calculatorResults: [fitness('proceed', true)] })), 'fitness');
    expect(ok.status).toBe('ok');
    expect(ok.detail).toMatch(/approved by Dr Fictional/);
    expect(check(preopChecks(base({ calculatorResults: [fitness('optimise', true)] })), 'fitness').status).toBe('stop');
  });

  it('reads consent from the readiness model', () => {
    expect(check(preopChecks(base()), 'consent').status).toBe('not_done');
  });

  it('needs fasting instructions given to the patient', () => {
    expect(check(preopChecks(base()), 'fasting').status).toBe('not_done');
    const written = preopChecks(base({ surgery: surgery({ patientPack: { fastingText: 'Nothing to eat after midnight.', log: [] } }) }));
    expect(check(written, 'fasting').status).toBe('check');
    const given = preopChecks(base({ surgery: surgery({ patientPack: { fastingText: 'x', log: [{ id: 'l1', at: new Date(ago(1)), by: 'u1', via: 'whatsapp', contents: ['Fasting'], fileName: 'pack.pdf' }] } }) }));
    expect(check(given, 'fasting').status).toBe('ok');
  });

  it('needs blood for a major operation: requested is amber, cross-matched is OK', () => {
    expect(check(preopChecks(base()), 'blood').status).toBe('not_done');
    const tx = (status: BloodTransfusion['status']): BloodTransfusion => ({ id: `bt-${status}`, patientId: PID, surgeryId: 's-preop', requestDate: new Date(ago(1)), status } as unknown as BloodTransfusion);
    expect(check(preopChecks(base({ bloodTransfusions: [tx('requested')] })), 'blood').status).toBe('check');
    expect(check(preopChecks(base({ bloodTransfusions: [tx('crossmatched')] })), 'blood').status).toBe('ok');
    expect(check(preopChecks(base({ surgery: surgery({ category: 'minor' }) })), 'blood').status).toBe('na');
  });

  it('flags a blood thinner still active close to the operation, and accepts a withheld one', () => {
    const c = preopChecks(base({ prescriptions: [rx('Warfarin')] }));
    expect(check(c, 'medicines').status).toBe('check');
    expect(check(c, 'medicines').detail).toMatch(/Warfarin: still active; stop 5 days before/);
    const held = preopChecks(base({ prescriptions: [rx('Warfarin', { heldAt: new Date(ago(1)) })] }));
    expect(check(held, 'medicines').detail).toMatch(/Warfarin: withheld/);
    expect(check(held, 'medicines').status).toBe('ok');
    // Far from the operation: shown with its stop date, not yet flagged.
    const far = preopChecks(base({ surgery: surgery({ scheduledDate: new Date(NOW.getTime() + 30 * D) }), prescriptions: [rx('Warfarin')] }));
    expect(check(far, 'medicines').status).toBe('ok');
    expect(check(far, 'medicines').detail).toMatch(/by 24 Jan/);
  });

  it('lists repeat tests still waiting', () => {
    const bundle = {
      id: 'b1', patientId: PID, sourceAssessmentId: 'repeat:x', status: 'requested', requestDate: new Date(ago(1)), createdAt: new Date(ago(1)),
      items: [{ code: 'electrolytes', name: 'Electrolytes', ticked: true, modifiers: { _dueAt: ago(-1) } }],
    } as unknown as InvestigationRequestBundle;
    const c = preopChecks(base({ requestBundles: [bundle] }));
    expect(check(c, 'repeats').status).toBe('check');
    expect(check(c, 'repeats').detail).toMatch(/Electrolytes due in 24 h/);
  });

  it('never blocks: the theatre gate (readiness.ts) is not changed by these checks', () => {
    const s = surgery();
    const r = surgicalReadiness({ surgery: s, investigations: [], documents: [], preAnaesthetic: [] });
    expect(r.items.map(i => i.id)).not.toContain('hb');
    expect(preopChecks(base({ surgery: s })).ready).toBe(false);
  });

  it('gives no adult doses for a child, and never names the drafting tool', () => {
    const child = { dateOfBirth: new Date('2019-05-01'), gender: 'female' as const, chronicConditions: [] };
    const c = preopChecks(base({ patient: child, investigations: [inv(ago(1), [['Haemoglobin', '7.2', 'g/dL']])] }));
    const text = JSON.stringify(c);
    expect(text).toMatch(/BNF for Children/);
    expect(text).not.toMatch(/\b\d+\s*(mg|mL\/kg|units)\b/);
    expect(text).not.toMatch(/Claude|\bAI\b/);
  });
});

describe('isUpcoming', () => {
  it('keeps booked operations from yesterday onwards, not done or cancelled ones', () => {
    expect(isUpcoming(surgery(), NOW)).toBe(true);
    expect(isUpcoming(surgery({ status: 'completed' }), NOW)).toBe(false);
    expect(isUpcoming(surgery({ status: 'cancelled' }), NOW)).toBe(false);
    expect(isUpcoming(surgery({ scheduledDate: new Date(NOW.getTime() - 3 * D) }), NOW)).toBe(false);
  });
});
