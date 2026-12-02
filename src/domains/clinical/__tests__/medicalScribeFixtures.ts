/**
 * Synthetic cases for the Medical Scribe tests (no real patient). Times are
 * relative to NOW so the trends land in the windows the rules read.
 */
import type { Admission, Investigation, Patient, Prescription, Surgery, VitalSigns } from '../../../types';
import type { MonitoredWound } from '../../wounds/monitorTypes';
import type { CaseRecord } from '../scribe/report/types';

export const NOW = new Date(2026, 11, 2, 10, 0); // 2 Dec 2026 10:00 local
const H = 3600_000;
export const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * H);

export function patient(over: Partial<Patient> = {}): Patient {
  return {
    id: 'p1', hospitalNumber: 'AH/2026/0147', firstName: 'Chinedu', lastName: 'Okonkwo', middleName: 'Ifeanyi',
    dateOfBirth: new Date(1968, 2, 14), gender: 'male', maritalStatus: 'married',
    phone: '08031234567', alternatePhone: '07069876543', email: 'chinedu.okonkwo@example.com',
    address: '12 Zik Avenue, Uwani', city: 'Enugu', state: 'Enugu',
    nextOfKin: { name: 'Adaeze Okonkwo', relationship: 'wife', phone: '08051112222', address: '12 Zik Avenue, Uwani' },
    allergies: ['Penicillin (rash)'], chronicConditions: ['Type 2 diabetes mellitus'],
    registeredHospitalId: 'h1', isActive: true, createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1),
    ...over,
  } as Patient;
}

let vid = 0;
export function vitals(hoursAgo: number, v: Partial<VitalSigns>): VitalSigns {
  return { id: `v${++vid}`, patientId: 'p1', recordedBy: 'nurse', recordedAt: at(hoursAgo), ...v } as VitalSigns;
}

let iid = 0;
export function inv(hoursAgo: number, results: Array<[string, number | string, string]>): Investigation {
  const t = at(hoursAgo);
  return {
    id: `i${++iid}`, patientId: 'p1', hospitalId: 'h1', type: 'laboratory', category: 'laboratory', priority: 'routine', status: 'completed',
    requestedBy: 'dr', requestedAt: t, completedAt: t,
    results: results.map(([parameterName, value, unit]) => ({ parameterName, value, unit, resultDate: t })),
    createdAt: t, updatedAt: t,
  } as unknown as Investigation;
}

export function rx(names: string[]): Prescription {
  return {
    id: `rx${names.length}`, patientId: 'p1', hospitalId: 'h1', status: 'dispensed', prescribedBy: 'dr', prescribedAt: at(72),
    medications: names.map((n, i) => ({ id: `m${i}`, name: n, dosage: '', frequency: '', route: undefined, duration: '', quantity: 1 })),
  } as unknown as Prescription;
}

export function admission(hoursAgo: number, over: Partial<Admission> = {}): Admission {
  return {
    id: 'a1', patientId: 'p1', hospitalId: 'h1', admissionNumber: 'ADM1', admissionDate: at(hoursAgo), admissionTime: '08:00', admittedFrom: 'outpatient',
    admittedBy: 'dr', wardType: 'general', wardName: 'Male Surgical Ward', bedNumber: '4', admissionDiagnosis: 'Infected left diabetic foot ulcer',
    chiefComplaint: 'Foul-smelling left foot wound', indicationForAdmission: 'Debridement and IV antibiotics', severity: 'severe',
    primaryDoctor: 'dr', status: 'active', createdAt: at(hoursAgo), updatedAt: at(hoursAgo), ...over,
  } as unknown as Admission;
}

export function wound(over: Partial<MonitoredWound> = {}): MonitoredWound {
  return { id: 'w1', patientId: 'p1', label: 'Left forefoot ulcer', woundType: 'Diabetic foot ulcer', woundChronicity: 'chronic', status: 'active', anatomicalLocation: 'forefoot', bodySide: 'left', createdAt: at(400).toISOString(), updatedAt: at(10).toISOString(), ...over };
}

export function record(over: Partial<CaseRecord> & { patient?: Patient } = {}): CaseRecord {
  const p = over.patient ?? patient();
  const sources = { patient: p, ...(over.sources ?? {}), now: NOW };
  return {
    now: NOW, patient: p, vitals: [], investigations: [], labRequests: [], wounds: [], hospital: null,
    ...over,
    sources: { ...sources, investigations: over.investigations ?? [], vitals: [...(over.vitals ?? [])].reverse() },
  };
}

/** Case 1: septic diabetic-foot patient with AKI on gentamicin. */
export function septicDiabeticFoot(): CaseRecord {
  const investigations = [
    inv(72, [['Creatinine', 88, 'µmol/L'], ['WBC', 11.2, 'x10^9/L'], ['CRP', 64, 'mg/L'], ['Potassium', 4.4, 'mmol/L'], ['Haemoglobin', 11.8, 'g/dL'], ['Albumin', 28, 'g/L']]),
    inv(6, [['Creatinine', 172, 'µmol/L'], ['WBC', 19.6, 'x10^9/L'], ['CRP', 212, 'mg/L'], ['Potassium', 5.8, 'mmol/L'], ['Haemoglobin', 11.1, 'g/dL'], ['Albumin', 25, 'g/L'], ['Lactate', 3.1, 'mmol/L'], ['Glucose', 18.9, 'mmol/L']]),
  ];
  const vit = [
    vitals(74, { temperature: 37.2, pulse: 88, respiratoryRate: 16, bloodPressureSystolic: 132, bloodPressureDiastolic: 80, oxygenSaturation: 98, bloodGlucose: 9.1, weight: 78 }),
    vitals(50, { temperature: 38.4, pulse: 102, respiratoryRate: 20, bloodPressureSystolic: 124, bloodPressureDiastolic: 76, oxygenSaturation: 97, bloodGlucose: 14.2 }),
    vitals(26, { temperature: 37.3, pulse: 110, respiratoryRate: 22, bloodPressureSystolic: 112, bloodPressureDiastolic: 70, oxygenSaturation: 96, bloodGlucose: 16.0 }),
    vitals(4, { temperature: 39.1, pulse: 124, respiratoryRate: 26, bloodPressureSystolic: 96, bloodPressureDiastolic: 58, oxygenSaturation: 93, bloodGlucose: 18.5, painScore: 7, weight: 74 }),
  ];
  const p = patient();
  return record({
    patient: p,
    vitals: vit,
    investigations,
    wounds: [wound()],
    sources: {
      patient: p,
      admissions: [admission(76)],
      prescriptions: [rx(['Gentamicin 240 mg IV daily', 'Metronidazole 500 mg IV 8-hourly', 'Metformin 1 g oral twice daily', 'Soluble insulin sliding scale'])],
    },
  });
}

/** Case 2: post-operative patient with a falling haemoglobin and a rising pulse. */
export function postOpBleed(): CaseRecord {
  const p = patient({ id: 'p2', gender: 'female', firstName: 'Ngozi', lastName: 'Eze', hospitalNumber: 'AH/2026/0222', chronicConditions: [], allergies: ['NKDA'] });
  return record({
    patient: p,
    vitals: [
      vitals(40, { temperature: 36.9, pulse: 82, respiratoryRate: 16, bloodPressureSystolic: 122, bloodPressureDiastolic: 78, oxygenSaturation: 98 }),
      vitals(20, { temperature: 37.0, pulse: 96, respiratoryRate: 18, bloodPressureSystolic: 112, bloodPressureDiastolic: 70, oxygenSaturation: 97 }),
      vitals(2, { temperature: 37.1, pulse: 116, respiratoryRate: 20, bloodPressureSystolic: 104, bloodPressureDiastolic: 66, oxygenSaturation: 97 }),
    ],
    investigations: [inv(44, [['Haemoglobin', 12.8, 'g/dL'], ['Platelets', 260, 'x10^9/L']]), inv(3, [['Haemoglobin', 9.6, 'g/dL'], ['Platelets', 210, 'x10^9/L']])],
    sources: {
      patient: p,
      admissions: [admission(50, { wardName: 'Female Surgical Ward', admissionDiagnosis: 'Abdominoplasty' })],
      surgeries: [{ id: 's1', patientId: 'p2', procedureName: 'Abdominoplasty', status: 'completed', scheduledDate: at(46), actualEndTime: at(44) } as unknown as Surgery],
      prescriptions: [rx(['Enoxaparin 40 mg SC daily', 'Paracetamol 1 g oral 6-hourly'])],
    },
  });
}

/** Case 3: a well outpatient. */
export function wellOutpatient(): CaseRecord {
  const p = patient({ id: 'p3', firstName: 'Amaka', lastName: 'Nwosu', gender: 'female', hospitalNumber: 'AH/2026/0300', chronicConditions: [], allergies: ['NKDA'], dateOfBirth: new Date(1990, 5, 1) });
  return record({
    patient: p,
    vitals: [vitals(3, { temperature: 36.7, pulse: 74, respiratoryRate: 14, bloodPressureSystolic: 118, bloodPressureDiastolic: 74, oxygenSaturation: 99, weight: 64 })],
    investigations: [inv(5, [['Haemoglobin', 13.2, 'g/dL'], ['WBC', 6.1, 'x10^9/L'], ['Creatinine', 70, 'µmol/L'], ['Potassium', 4.1, 'mmol/L']])],
    sources: { patient: p, prescriptions: [rx(['Silicone gel topical twice daily'])] },
  });
}
