/**
 * The AI assistant sends a patient's record to Claude. Nothing that identifies
 * the patient may leave the device: no name, hospital number, phone or email,
 * including where a clinician wrote them into a note.
 */
import { describe, it, expect } from 'vitest';
import {
  buildDeidentifiedPrompt, reidentifyDraft, assistantIdentifiers, AI_DRAFT_MODES, type PatientContext,
} from '../services/aiClinicalAssistantService';
import type { Patient } from '../../../types';

const patient = {
  id: 'p1', firstName: 'Maria', middleName: 'Ezinne', lastName: 'Nnadi',
  hospitalNumber: 'AH/2026/0417', phone: '08031234567', email: 'maria.nnadi@example.com',
  gender: 'female', dateOfBirth: '1990-03-14',
  allergies: ['Penicillin'], chronicConditions: ['Sickle cell disease'],
  nextOfKin: { name: 'Chukwuemeka Nnadi', relationship: 'Husband', phone: '+234 803 765 4321', address: '12 Ogui Road, Enugu' },
} as unknown as Patient;

const ctx: PatientContext = {
  patient,
  vitals: [{ recordedAt: '2026-12-01T08:00:00Z', temperature: 38.4, pulse: 112, bloodPressureSystolic: 104, bloodPressureDiastolic: 66, respiratoryRate: 22, oxygenSaturation: 95 } as never],
  encounters: [{
    createdAt: '2026-12-01T07:00:00Z', type: 'follow_up',
    chiefComplaint: 'Maria reports leg ulcer pain; husband Chukwuemeka called on 08031234567',
    diagnosis: [{ description: 'Sickle cell leg ulcer' }],
    treatmentPlan: 'Review Mrs Nnadi (AH/2026/0417) in 3 days; email results to maria.nnadi@example.com',
  } as never],
  prescriptions: [], investigations: [], surgeries: [], admissions: [],
};

describe('AI assistant: de-identified prompt', () => {
  const prompt = buildDeidentifiedPrompt(ctx, AI_DRAFT_MODES[0].instruction);

  it('contains no name, hospital number, phone, email or date of birth', () => {
    for (const leak of ['Maria', 'Ezinne', 'Nnadi', 'Chukwuemeka', 'AH/2026/0417', '08031234567', '803 765 4321', 'maria.nnadi@example.com', '1990-03-14']) {
      expect(prompt).not.toContain(leak);
    }
  });

  it('keeps the clinical content: age, sex, vitals, diagnosis, allergies', () => {
    expect(prompt).toMatch(/PATIENT: \d+y female/);
    expect(prompt).toContain('Sickle cell leg ulcer');
    expect(prompt).toContain('Penicillin');
    expect(prompt).toContain('HR 112');
    expect(prompt).toContain('[PATIENT]');
  });

  it('lists the full name before its parts, so the whole name is replaced at once', () => {
    const ids = assistantIdentifiers(patient);
    expect(ids.indexOf('Chukwuemeka Nnadi')).toBeLessThan(ids.indexOf('Nnadi'));
  });
});

describe('AI assistant: the reply is re-identified on the device', () => {
  it('puts the name and hospital number back', () => {
    const out = reidentifyDraft('[PATIENT] ([HOSPITAL-NO]) is improving.', patient);
    expect(out).toBe('Maria Ezinne Nnadi (AH/2026/0417) is improving.');
  });
});
