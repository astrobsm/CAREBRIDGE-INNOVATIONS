/**
 * PIN-protected surgery links (owner, 6 Dec 2026):
 *
 *   anaesthetist  an outside anaesthetist reviews the patient for ONE
 *                 operation and fills the pre-anaesthetic review;
 *   nurse         the ward nurses enter investigation results, vital signs of
 *                 the last 48 hours and an ECG photo, and see (and tick) the
 *                 consumables to prepare.
 *
 * Nothing a link sends changes the record until the surgeon accepts it.
 * No imports: the public page and the database function share these limits.
 */

export type SurgeryShareKind = 'anaesthetist' | 'nurse';
export const SURGERY_PAYLOAD_VERSION = 1;

export const LIMITS = {
  /** base64 characters of one ECG photo (~450 kB of JPEG). */
  photoChars: 620_000,
  photos: 2,
  vitalsRows: 60,
  submissionsPerLink: 20,
  text: 4000,
  longText: 8000,
  resultValue: 200,
} as const;

/** The investigation results a nurse may enter: the keys of step 2's result boxes. */
export const RESULT_FIELDS: { key: string; label: string; group: string; date?: boolean; options?: string[] }[] = [
  { key: 'haemoglobin', label: 'Haemoglobin (g/dL)', group: 'Full blood count' },
  { key: 'pcv', label: 'PCV (%)', group: 'Full blood count' },
  { key: 'wbc', label: 'WBC (×10⁹/L)', group: 'Full blood count' },
  { key: 'platelets', label: 'Platelets (×10⁹/L)', group: 'Full blood count' },
  { key: 'fbcDate', label: 'Date', group: 'Full blood count', date: true },
  { key: 'bloodGroup', label: 'ABO + Rh group', group: 'Blood group', options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
  { key: 'bloodGroupDate', label: 'Date', group: 'Blood group', date: true },
  { key: 'fastingGlucose', label: 'Fasting glucose', group: 'Blood glucose' },
  { key: 'randomGlucose', label: 'Random glucose', group: 'Blood glucose' },
  { key: 'glucoseUnit', label: 'Unit', group: 'Blood glucose', options: ['mmol/L', 'mg/dL'] },
  { key: 'glucoseDate', label: 'Date', group: 'Blood glucose', date: true },
  { key: 'hba1c', label: 'HbA1c (%)', group: 'HbA1c' },
  { key: 'hba1cDate', label: 'Date', group: 'HbA1c', date: true },
  { key: 'sodium', label: 'Sodium (mmol/L)', group: 'Electrolytes' },
  { key: 'potassium', label: 'Potassium (mmol/L)', group: 'Electrolytes' },
  { key: 'chloride', label: 'Chloride (mmol/L)', group: 'Electrolytes' },
  { key: 'bicarbonate', label: 'Bicarbonate (mmol/L)', group: 'Electrolytes' },
  { key: 'electrolytesDate', label: 'Date', group: 'Electrolytes', date: true },
  { key: 'urea', label: 'Urea', group: 'Renal function' },
  { key: 'creatinine', label: 'Creatinine', group: 'Renal function' },
  { key: 'creatinineUnit', label: 'Creatinine unit', group: 'Renal function', options: ['mg/dL', 'µmol/L'] },
  { key: 'renalDate', label: 'Date', group: 'Renal function', date: true },
  { key: 'pt', label: 'PT (s)', group: 'Clotting' },
  { key: 'inr', label: 'INR', group: 'Clotting' },
  { key: 'aptt', label: 'aPTT (s)', group: 'Clotting' },
  { key: 'coagDate', label: 'Date', group: 'Clotting', date: true },
  { key: 'alt', label: 'ALT (U/L)', group: 'Liver function' },
  { key: 'ast', label: 'AST (U/L)', group: 'Liver function' },
  { key: 'alp', label: 'ALP (U/L)', group: 'Liver function' },
  { key: 'albumin', label: 'Albumin (g/L)', group: 'Liver function' },
  { key: 'tbili', label: 'Total bilirubin', group: 'Liver function' },
  { key: 'lftsDate', label: 'Date', group: 'Liver function', date: true },
  { key: 'hiv', label: 'HIV', group: 'Serology', options: ['Negative', 'Positive', 'Indeterminate'] },
  { key: 'hivDate', label: 'HIV date', group: 'Serology', date: true },
  { key: 'hepatitisB', label: 'Hepatitis B (HBsAg)', group: 'Serology', options: ['Negative', 'Positive', 'Indeterminate'] },
  { key: 'hepatitisBDate', label: 'Hep B date', group: 'Serology', date: true },
  { key: 'hepatitisC', label: 'Hepatitis C', group: 'Serology', options: ['Negative', 'Positive', 'Indeterminate'] },
  { key: 'hepatitisCDate', label: 'Hep C date', group: 'Serology', date: true },
  { key: 'urineProtein', label: 'Protein', group: 'Urinalysis' },
  { key: 'urineGlucose', label: 'Glucose', group: 'Urinalysis' },
  { key: 'urineKetones', label: 'Ketones', group: 'Urinalysis' },
  { key: 'urineBlood', label: 'Blood', group: 'Urinalysis' },
  { key: 'urineLeukocytes', label: 'Leukocytes', group: 'Urinalysis' },
  { key: 'urineNitrites', label: 'Nitrites', group: 'Urinalysis' },
  { key: 'urinalysisDate', label: 'Date', group: 'Urinalysis', date: true },
  { key: 'ecg', label: 'ECG report (as written)', group: 'ECG' },
  { key: 'ecgDate', label: 'Date', group: 'ECG', date: true },
];
export const RESULT_KEYS = RESULT_FIELDS.map(f => f.key);

/** A vital-signs set and its plausible ranges (the database checks the same). */
export const VITAL_BOUNDS: Record<string, [number, number]> = {
  temperature: [25, 45], pulse: [20, 250], systolic: [40, 300], diastolic: [20, 200],
  respiratoryRate: [4, 80], spo2: [50, 100], pain: [0, 10],
};
export const VITAL_LABELS: Record<string, string> = {
  temperature: 'Temp (°C)', pulse: 'Pulse', systolic: 'BP sys', diastolic: 'BP dia', respiratoryRate: 'Resp rate', spo2: 'SpO₂ %', pain: 'Pain 0–10',
};
export type VitalKey = keyof typeof VITAL_BOUNDS;
export const VITAL_KEYS = Object.keys(VITAL_BOUNDS);

export interface LinkVitals {
  /** When the set was taken, ISO 8601. */
  at: string;
  temperature?: number; pulse?: number; systolic?: number; diastolic?: number;
  respiratoryRate?: number; spo2?: number; pain?: number;
  note?: string;
}

export interface LinkPhoto { mime: 'image/jpeg'; data: string; width?: number; height?: number; caption?: string }

export interface Reviewer { name: string; phone: string; device?: string }

export const FITNESS = ['fit', 'optimize', 'defer'] as const;
export const ANAESTHESIA_PLANS = ['general', 'spinal', 'epidural', 'regional_block', 'local', 'sedation', 'combined'] as const;

export interface AnaesthetistPayload {
  v: number;
  kind: 'anaesthetist';
  reviewer: Reviewer;
  review: {
    asaClass: 1 | 2 | 3 | 4 | 5;
    asaEmergency?: boolean;
    mallampati: 1 | 2 | 3 | 4;
    airwayNotes?: string;
    notes?: string;
    fitness: typeof FITNESS[number];
    plannedAnaesthesia?: typeof ANAESTHESIA_PLANS[number];
    planNotes?: string;
    conditions?: string;
  };
}

export interface NursePayload {
  v: number;
  kind: 'nurse';
  reviewer: Reviewer;
  results?: Record<string, string>;
  vitals?: LinkVitals[];
  /** Ids of the consumables the nurse ticked as prepared. */
  prepared?: string[];
  consumablesNote?: string;
  note?: string;
  photos?: LinkPhoto[];
}

export type SurgeryLinkPayload = AnaesthetistPayload | NursePayload;

/** What the link shows: frozen when the link is made, on the surgeon's device. */
export interface SurgeryShareSnapshot {
  v: number;
  kind: SurgeryShareKind;
  patient: { name: string; ageYears: number | null; sex: string | null; weightKg: number | null; hospitalNumber?: string | null };
  surgery: { procedure: string; date: string | null; category?: string | null; anaesthesia?: string | null; surgeon?: string | null };
  conditions: string[];
  allergies: string[];
  /** Results already in the record (non-empty only), keyed as RESULT_FIELDS. */
  results: Record<string, string>;
  /** Tests the surgeon asked for (names), to guide the nurses. */
  requested: string[];
  /** Vital signs of the last 48 hours already recorded. */
  recentVitals: LinkVitals[];
  /** Nurse link: the consumables to prepare. */
  consumables: { id: string; name: string; quantity: number }[];
  /** Anaesthetist link: the review as it stands, to start from. */
  currentReview?: { asaClass: number; mallampati: number; airwayNotes: string; notes: string; fitness: string } | null;
  hospitalName?: string | null;
  sharedBy: string;
}
