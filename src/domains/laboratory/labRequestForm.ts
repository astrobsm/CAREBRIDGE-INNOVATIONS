/**
 * One laboratory request form for one request: every test the doctor ticked,
 * on one form, addressed to the laboratory the doctor chooses (the in-house
 * AstroHEALTH Laboratory Services or an outside laboratory). Pure: the text
 * of the form, the container for each specimen, the share text, the file
 * name and the "recent laboratories" list. The PDF is drawn from these in
 * labRequestFormPdf.ts.
 */
import { format } from 'date-fns';

export const IN_HOUSE_LAB = 'AstroHEALTH Laboratory Services';

export type LabPriority = 'routine' | 'urgent' | 'stat';

export interface LabFormTest {
  name: string;
  /** As the app records it, e.g. "EDTA Blood", "Serum", "Wound Swab". */
  specimen?: string;
}

export interface LabRequestFormInput {
  /** The laboratory the form is addressed to. */
  laboratory: string;
  /** The practice sending the request (the header). */
  hospitalName: string;
  patient: {
    name: string;
    hospitalNumber?: string;
    age?: number;
    sex?: string;
    ward?: string;
  };
  priority: LabPriority;
  clinicalInfo?: string;
  fasting?: boolean;
  tests: LabFormTest[];
  requestedBy?: string;
  requestedAt?: Date;
  /** Short request reference, e.g. the first 8 characters of the id. */
  reference?: string;
}

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/**
 * The tube or container for a specimen, by the usual colour convention. Only
 * for specimens the app names exactly; anything else gets no container line
 * rather than a guess.
 */
export function containerFor(specimen: string | undefined, testName = ''): string | undefined {
  const s = norm(specimen);
  if (!s || s === 'n/a') return undefined;
  if (/culture/i.test(testName) && (s === 'blood' || s === 'blood (2 sets)')) return 'Blood culture bottles (aerobic and anaerobic)';
  switch (s) {
    case 'edta blood': return 'EDTA tube (purple top)';
    case 'edta blood (on ice)': return 'EDTA tube (purple top), sent on ice';
    case 'serum':
    case 'fasting serum': return 'Plain or gel tube (red or yellow top)';
    case 'citrated blood': return 'Citrate tube (light blue top), filled to the line';
    case 'fluoride blood': return 'Fluoride oxalate tube (grey top)';
    case 'heparinized blood': return 'Lithium heparin tube (green top)';
    case 'arterial blood': return 'Heparinised blood-gas syringe';
    case 'urine':
    case 'mid-stream urine':
    case 'random urine':
    case 'spot urine':
    case 'first morning urine':
    case 'catheter urine':
    case 'stool':
    case 'sputum':
    case 'csf':
    case 'pus/aspirate': return 'Sterile universal container';
    case '24hr urine': return '24-hour urine container';
    case 'tissue in formalin':
    case 'skin in formalin':
    case 'bone in formalin': return 'Container with 10% formalin';
  }
  if (/\bswab\b/.test(s) || s === 'hvs') return 'Sterile swab in transport medium';
  return undefined;
}

/** "1. Full Blood Count (FBC) — EDTA Blood; EDTA tube (purple top)". */
export function testLines(tests: LabFormTest[]): string[] {
  return tests.map((t, i) => {
    const specimen = norm(t.specimen) && norm(t.specimen) !== 'n/a' ? t.specimen!.trim() : '';
    const container = containerFor(t.specimen, t.name);
    const detail = [specimen, container].filter(Boolean).join('; ');
    return `${i + 1}. ${t.name.trim()}${detail ? ` — ${detail}` : ''}`;
  });
}

export function priorityLabel(p: LabPriority): string {
  return p === 'stat' ? 'STAT' : p === 'urgent' ? 'URGENT' : 'Routine';
}

/** The banner across the form for an urgent or STAT request; none for routine. */
export function priorityBanner(p: LabPriority): string | null {
  if (p === 'stat') return 'STAT: PROCESS IMMEDIATELY';
  if (p === 'urgent') return 'URGENT';
  return null;
}

const sexText = (s: string | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '');

/** Label and value rows for the patient block; rows with no value are left out. */
export function detailRows(i: LabRequestFormInput): [string, string][] {
  const rows: [string, string][] = [
    ['Patient', i.patient.name || 'Unknown patient'],
    ['Hospital No.', i.patient.hospitalNumber ?? ''],
    ['Age', i.patient.age !== undefined && Number.isFinite(i.patient.age) ? `${i.patient.age} years` : ''],
    ['Sex', sexText(i.patient.sex)],
    ['Ward', i.patient.ward ?? ''],
    ['Priority', priorityLabel(i.priority)],
    ['Date / time', format(i.requestedAt ?? new Date(), 'd MMM yyyy, h:mm a')],
    ['Request ref.', i.reference ?? ''],
  ];
  return rows.filter(([, v]) => v.trim() !== '');
}

/** The request as plain text, for WhatsApp / SMS. */
export function labRequestShareText(i: LabRequestFormInput): string {
  const banner = priorityBanner(i.priority);
  return [
    `Laboratory request to ${i.laboratory}`,
    ...(banner ? [banner] : []),
    `Patient: ${i.patient.name}${i.patient.hospitalNumber ? ` (${i.patient.hospitalNumber})` : ''}`,
    ...(i.clinicalInfo?.trim() ? [`Clinical information: ${i.clinicalInfo.trim()}`] : []),
    ...(i.fasting ? ['Fasting sample required'] : []),
    'Tests:',
    ...testLines(i.tests),
    ...(i.requestedBy ? [`Requested by: ${i.requestedBy}`] : []),
  ].join('\n');
}

export function labRequestFileName(i: LabRequestFormInput): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `Lab_request_${safe(i.patient.name) || 'Patient'}_${format(i.requestedAt ?? new Date(), 'yyyy-MM-dd')}.pdf`;
}

/** Put a laboratory at the front of the recent list: no duplicates (case ignored), at most `max`. */
export function rememberLab(list: string[], name: string, max = 5): string[] {
  const n = name.trim();
  if (!n) return list.slice(0, max);
  return [n, ...list.filter(x => x.trim().toLowerCase() !== n.toLowerCase())].slice(0, max);
}

/** Whole years between a date of birth and `now`; undefined when there is no usable date. */
export function ageInYears(dob: Date | string | undefined | null, now = new Date()): number | undefined {
  if (!dob) return undefined;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return undefined;
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 ? age : undefined;
}
