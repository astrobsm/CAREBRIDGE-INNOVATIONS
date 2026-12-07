import { describe, it, expect, beforeEach, vi } from 'vitest';

// A small in-memory localStorage (the tests run in Node).
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
});
import { formFrequency, formRoute, takeHomeFromCurrent } from '../utils/takeHome';
import { dischargeHubState } from '../utils/dischargeHub';
import { clearDischargeDraft, loadDischargeDraft, saveDischargeDraft } from '../utils/dischargeDraft';
import type { CurrentMed } from '../../mdt/currentMeds';
import type { Admission, Appointment, DischargeSummary } from '../../../types';

const med = (drug: string, extra: Partial<CurrentMed> = {}): CurrentMed =>
  ({ key: drug, drug, sources: [], conflicts: [], ...extra } as CurrentMed);

describe('take-home medicines from the current list', () => {
  it('maps each current medicine to a form line, duration left for the doctor', () => {
    const lines = takeHomeFromCurrent([
      med('Amoxicillin-clavulanate', { dose: '625 mg', route: 'PO', frequency: 'bd', indication: 'Wound infection' }),
      med('Enoxaparin', { dose: '40 mg', route: 'sc', frequency: 'od' }),
      med('Paracetamol', { dose: '1 g', route: 'oral', frequency: 'qds' }),
    ], []);
    expect(lines).toEqual([
      { name: 'Amoxicillin-clavulanate', dose: '625 mg', route: 'Oral', frequency: 'Twice daily', duration: '', purpose: 'Wound infection', isNew: false },
      { name: 'Enoxaparin', dose: '40 mg', route: 'SC', frequency: 'Once daily', duration: '', purpose: '', isNew: false },
      { name: 'Paracetamol', dose: '1 g', route: 'Oral', frequency: 'Four times daily', duration: '', purpose: '', isNew: false },
    ]);
  });

  it('skips medicines already on the form and repeats in the record', () => {
    const lines = takeHomeFromCurrent([med('Paracetamol'), med('paracetamol '), med('Metformin'), med('')], ['PARACETAMOL']);
    expect(lines.map(l => l.name)).toEqual(['Metformin']);
  });

  it('keeps an unusual route or frequency as written instead of guessing', () => {
    expect(formRoute('per vaginal')).toBe('per vaginal');
    expect(formRoute(undefined)).toBe('Oral');
    expect(formFrequency('every other day')).toBe('every other day');
    expect(formFrequency('')).toBe('');
    expect(formFrequency('PRN')).toBe('As needed');
    expect(formFrequency('nocte')).toBe('At bedtime');
  });
});

describe('the patient Discharge sheet', () => {
  const NOW = new Date(2026, 11, 7, 10, 0);
  const adm = (id: string, status: string, day: number) =>
    ({ id, status, admissionDate: new Date(2026, 11, day) } as unknown as Admission);
  const appt = (id: string, day: number, status = 'scheduled', time = '09:00', type = 'follow_up') =>
    ({ id, appointmentDate: new Date(2026, 11, day), appointmentTime: time, status, type, reasonForVisit: 'x' } as unknown as Appointment);

  it('finds the active admission, the latest summary and the upcoming visits in order', () => {
    const summary = {
      id: 's1', dischargeDate: new Date(2026, 10, 20),
      followUpAppointments: [
        { id: 'f1', type: 'Wound review', department: 'Plastic surgery', scheduledDate: new Date(2026, 11, 14), status: 'scheduled' },
        { id: 'f2', type: 'Clinic', department: 'Plastic surgery', scheduledDate: new Date(2026, 11, 10), status: 'scheduled' }, // in the diary already
        { id: 'f3', type: 'Old', department: '', scheduledDate: new Date(2026, 10, 25), status: 'scheduled' }, // past
      ],
    } as unknown as DischargeSummary;
    const hub = dischargeHubState({
      admissions: [adm('a0', 'discharged', 1), adm('a1', 'active', 3)],
      dischargeSummaries: [{ id: 's0', dischargeDate: new Date(2026, 9, 1), followUpAppointments: [] } as unknown as DischargeSummary, summary],
      appointments: [appt('p1', 10, 'scheduled', '11:00'), appt('p0', 7, 'confirmed', '08:30', 'dressing_change'), appt('p2', 9, 'cancelled'), appt('p3', 5)],
      now: NOW,
    });
    expect(hub.activeAdmission?.id).toBe('a1');
    expect(hub.latestSummary?.id).toBe('s1');
    expect(hub.upcoming.map(v => [v.id, v.label])).toEqual([
      ['p0', 'Dressing change'],
      ['p1', 'Follow-up visit'],
      ['f1', 'Wound review · Plastic surgery'],
    ]);
  });

  it('nothing to show when never admitted', () => {
    const hub = dischargeHubState({ admissions: [], dischargeSummaries: [], appointments: [], now: NOW });
    expect(hub).toEqual({ activeAdmission: undefined, latestSummary: undefined, upcoming: [] });
  });
});

describe('the discharge form draft', () => {
  beforeEach(() => localStorage.clear());
  const defaults = { finalDiagnosis: 'Burns', dischargeMedications: [] as unknown[], clinicContact: '' };

  it('comes back over the defaults, per admission, and is cleared on discharge', () => {
    saveDischargeDraft('adm-1', { dischargeMedications: [{ name: 'Paracetamol' }], hospitalCourse: 'Grafted day 3' });
    expect(loadDischargeDraft('adm-1', defaults)).toEqual({
      finalDiagnosis: 'Burns', clinicContact: '', dischargeMedications: [{ name: 'Paracetamol' }], hospitalCourse: 'Grafted day 3',
    });
    expect(loadDischargeDraft('adm-2', defaults)).toEqual(defaults);
    clearDischargeDraft('adm-1');
    expect(loadDischargeDraft('adm-1', defaults)).toEqual(defaults);
  });

  it('an old or broken draft is ignored', () => {
    saveDischargeDraft('adm-1', { finalDiagnosis: 'Old' }, Date.now() - 31 * 24 * 60 * 60 * 1000);
    expect(loadDischargeDraft('adm-1', defaults)).toEqual(defaults);
    localStorage.setItem('carebridge:discharge-draft:adm-1', '{not json');
    expect(loadDischargeDraft('adm-1', defaults)).toEqual(defaults);
  });
});
