/**
 * A transfusion request is saved as a bloodTransfusions row, and each later
 * step (start, vitals, complete, reaction) updates that row with only what was
 * entered or measured. Fictional data only.
 */
import { describe, it, expect } from 'vitest';
import {
  addMonitoringVitals,
  completeTransfusionChanges,
  isSameDay,
  reactionChanges,
  recordProducts,
  requestToRecord,
  startTransfusionChanges,
  vitalsReading,
  type TransfusionRequestInput,
} from '../transfusionRecord';

const NOW = new Date('2026-12-11T09:30:00.000Z');
const LATER = new Date('2026-12-11T10:15:00.000Z');

const input = (over: Partial<TransfusionRequestInput> = {}): TransfusionRequestInput => ({
  id: 'bt-test-1',
  patientId: 'pt-test-1',
  hospitalId: 'hosp-test',
  requestedBy: 'user-test',
  urgency: 'urgent',
  indication: 'Symptomatic anaemia before flap surgery',
  hemoglobinLevel: 6.8,
  products: [{ productType: 'packed_red_cells', units: 2 }, { productType: 'fresh_frozen_plasma', units: 1 }],
  crossmatchType: 'immediate_spin',
  ...over,
});

describe('a request becomes a saved row with nothing invented', () => {
  it('saves the request as status requested with what was entered', () => {
    const row = requestToRecord(input(), NOW);
    expect(row).toMatchObject({
      id: 'bt-test-1',
      patientId: 'pt-test-1',
      hospitalId: 'hosp-test',
      requestedBy: 'user-test',
      urgency: 'urgent',
      indication: 'Symptomatic anaemia before flap surgery',
      hemoglobinLevel: 6.8,
      status: 'requested',
      crossmatchType: 'immediate_spin',
      specialRequirements: [],
    });
    expect(row.products).toEqual([{ productType: 'packed_red_cells', units: 2 }, { productType: 'fresh_frozen_plasma', units: 1 }]);
    // Older readers see the first product on productType.
    expect(row.productType).toBe('packed_red_cells');
    expect(row.requestDate).toEqual(NOW);
    expect(row.createdAt).toEqual(NOW);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('no blood group is recorded when the patient has none (not O+)', () => {
    for (const recorded of [undefined, null, '', 'unknown']) {
      const row = requestToRecord(input({ patientRecordedBloodGroup: recorded }), NOW);
      expect(row.patientBloodGroup).toBeUndefined();
      expect(row.patientRhFactor).toBeUndefined();
    }
  });

  it('the patient\'s recorded blood group is carried over', () => {
    const row = requestToRecord(input({ patientRecordedBloodGroup: 'ab-' }), NOW);
    expect(row.patientBloodGroup).toBe('AB-');
    expect(row.patientRhFactor).toBe('negative');
  });

  it('consent is not recorded on the request (it was never asked)', () => {
    const row = requestToRecord(input(), NOW);
    expect(row.consentObtained).toBeUndefined();
    expect(row.consentDate).toBeUndefined();
    expect(row.consentWitness).toBeUndefined();
  });

  it('the unit, donor, expiry, volume, crossmatch result and reaction stay empty', () => {
    const row = requestToRecord(input(), NOW);
    for (const k of ['unitNumber', 'donorBloodGroup', 'donorRhFactor', 'expiryDate', 'volumeMl', 'crossmatchResult', 'reactionOccurred', 'preVitals', 'transfusionStart'] as const) {
      expect(row[k], k).toBeUndefined();
    }
  });

  it('labs not entered are left out', () => {
    const row = requestToRecord(input({ hemoglobinLevel: undefined, plateletCount: undefined, inr: undefined }), NOW);
    expect('hemoglobinLevel' in row).toBe(false);
    expect('plateletCount' in row).toBe(false);
    expect('inr' in row).toBe(false);
    const withLabs = requestToRecord(input({ plateletCount: 45000, inr: 1.8 }), NOW);
    expect(withLabs).toMatchObject({ plateletCount: 45000, inr: 1.8 });
  });

  it('recordProducts falls back to the single productType of an older row', () => {
    expect(recordProducts({ productType: 'platelets' })).toEqual([{ productType: 'platelets' }]);
    expect(recordProducts({ productType: 'platelets', products: [{ productType: 'platelets', units: 4 }] })).toEqual([{ productType: 'platelets', units: 4 }]);
  });
});

const BASELINE = { temperature: 36.8, pulse: 88, bloodPressure: { systolic: 118, diastolic: 72 }, respiratoryRate: 16, oxygenSaturation: 98 };

describe('starting the transfusion', () => {
  it('sets in_progress, the start time, the measured baseline and the two verifying staff', () => {
    const c = startTransfusionChanges({ baseline: BASELINE, administeredBy: ' Nurse Test A ', witnessedBy: 'Nurse Test B' }, NOW);
    expect(c).toEqual({
      status: 'in_progress',
      transfusionStart: NOW,
      preVitals: {
        time: NOW, temperature: 36.8, pulse: 88, bloodPressureSystolic: 118, bloodPressureDiastolic: 72, respiratoryRate: 16, oxygenSaturation: 98,
      },
      administeredBy: 'Nurse Test A',
      witnessedBy: 'Nurse Test B',
      updatedAt: NOW,
    });
  });

  it('writes a unit number only when one was entered', () => {
    expect(startTransfusionChanges({ baseline: BASELINE, administeredBy: 'A', witnessedBy: 'B', unitNumber: '  ' }, NOW)).not.toHaveProperty('unitNumber');
    expect(startTransfusionChanges({ baseline: BASELINE, administeredBy: 'A', witnessedBy: 'B', unitNumber: 'TEST-UNIT-7' }, NOW).unitNumber).toBe('TEST-UNIT-7');
  });
});

describe('recording vitals during the transfusion', () => {
  it('an empty form records nothing', () => {
    expect(vitalsReading({}, LATER)).toBeNull();
    expect(addMonitoringVitals({ monitoringVitals: [] }, {}, LATER)).toBeNull();
  });

  it('one reading is enough, and the empty boxes stay empty', () => {
    const c = addMonitoringVitals({}, { pulse: 96 }, LATER)!;
    expect(c.monitoringVitals).toEqual([{ time: LATER, pulse: 96 }]);
    expect(c.updatedAt).toEqual(LATER);
  });

  it('appends to the readings already saved', () => {
    const first = { time: NOW, temperature: 37.0 };
    const c = addMonitoringVitals({ monitoringVitals: [first] }, { temperature: 37.4, bloodPressure: { systolic: 110 } }, LATER)!;
    expect(c.monitoringVitals).toEqual([first, { time: LATER, temperature: 37.4, bloodPressureSystolic: 110 }]);
  });
});

describe('completing or stopping the transfusion', () => {
  it('complete sets completed, the end time and the outcome', () => {
    expect(completeTransfusionChanges(LATER)).toEqual({ status: 'completed', transfusionEnd: LATER, outcome: 'completed', updatedAt: LATER });
  });

  it('post-transfusion vitals are added only when measured', () => {
    expect(completeTransfusionChanges(LATER, {})).not.toHaveProperty('postVitals');
    expect(completeTransfusionChanges(LATER, { pulse: 80 }).postVitals).toEqual({ time: LATER, pulse: 80 });
  });

  it('a reaction stops the transfusion and records the type and time, nothing assumed', () => {
    const c = reactionChanges({ type: 'febrile' }, LATER);
    expect(c).toEqual({
      status: 'stopped', transfusionEnd: LATER, reactionOccurred: true, reactionType: 'febrile', reactionTime: LATER, outcome: 'reaction', updatedAt: LATER,
    });
    expect(c).not.toHaveProperty('reactionSeverity');
    expect(c).not.toHaveProperty('reactionManagement');
  });

  it('severity and management are written when entered', () => {
    expect(reactionChanges({ type: 'allergic', severity: 'mild', management: ' Test note ' }, LATER)).toMatchObject({ reactionSeverity: 'mild', reactionManagement: 'Test note' });
  });

  it('isSameDay compares calendar days', () => {
    expect(isSameDay(undefined, NOW)).toBe(false);
    expect(isSameDay(new Date(NOW.getTime() + 60_000), NOW)).toBe(true);
    expect(isSameDay(new Date(NOW.getTime() - 3 * 86_400_000), NOW)).toBe(false);
  });
});
