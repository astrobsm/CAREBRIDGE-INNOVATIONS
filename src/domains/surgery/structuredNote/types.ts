/**
 * The structured post-operative note. One table of fields (FIELDS) drives the
 * parser that checks Claude's reply, the form, and the PDF, so the three
 * cannot drift apart.
 */
import type { VocabName } from './vocab';

export type FieldKind = 'text' | 'longtext' | 'number' | 'bool' | 'datetime' | 'enum' | 'multi';

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  vocab?: VocabName;
  section: SectionId;
}

export type SectionId =
  | 'operation' | 'positioning' | 'hair' | 'incision' | 'haemostasis' | 'detail' | 'closure'
  | 'ward' | 'feeding' | 'mobilisation' | 'oralMeds' | 'vte' | 'antibiotics' | 'analgesia' | 'fluids'
  | 'catheter' | 'wound' | 'observations' | 'escalation' | 'review';

export const SECTIONS: { id: SectionId; title: string; orders?: boolean }[] = [
  { id: 'operation', title: 'Operation' },
  { id: 'positioning', title: 'Positioning' },
  { id: 'hair', title: 'Hair removal' },
  { id: 'incision', title: 'Incision' },
  { id: 'haemostasis', title: 'Haemostasis' },
  { id: 'detail', title: 'Operative detail' },
  { id: 'closure', title: 'Closure and dressing' },
  { id: 'ward', title: 'Ward position', orders: true },
  { id: 'feeding', title: 'Feeding', orders: true },
  { id: 'mobilisation', title: 'Mobilisation', orders: true },
  { id: 'oralMeds', title: 'Oral medication', orders: true },
  { id: 'vte', title: 'VTE prophylaxis', orders: true },
  { id: 'antibiotics', title: 'Antibiotics', orders: true },
  { id: 'analgesia', title: 'Analgesia', orders: true },
  { id: 'fluids', title: 'IV fluids', orders: true },
  { id: 'catheter', title: 'Urinary catheter', orders: true },
  { id: 'wound', title: 'Wound monitoring', orders: true },
  { id: 'observations', title: 'Observations', orders: true },
  { id: 'escalation', title: 'When to call the doctor', orders: true },
  { id: 'review', title: 'Review', orders: true },
];

const f = (section: SectionId, kind: FieldKind, key: string, label: string, vocab?: VocabName): FieldSpec =>
  ({ section, kind, key, label, vocab });

export const FIELDS: FieldSpec[] = [
  f('operation', 'text', 'procedureName', 'Procedure (as booked)'),
  f('operation', 'text', 'procedurePerformed', 'Procedure performed'),
  f('operation', 'text', 'operativeDiagnosis', 'Operative diagnosis'),
  f('operation', 'text', 'postOpDiagnosis', 'Post-operative diagnosis'),
  f('operation', 'text', 'surgeonName', 'Surgeon'),
  f('operation', 'longtext', 'findings', 'Findings (surgeon\'s own words)'),

  f('positioning', 'multi', 'positions', 'Positions', 'positions'),
  f('positioning', 'text', 'positionOther', 'Other position'),
  f('positioning', 'text', 'positionAtInduction', 'Position at induction'),
  f('positioning', 'text', 'positionAtClosure', 'Position at closure'),
  f('positioning', 'text', 'positioningNotes', 'Positioning notes'),

  f('hair', 'enum', 'hairRemoval', 'Hair removal', 'hairRemoval'),
  f('hair', 'enum', 'hairRemovalMethod', 'Method', 'hairRemovalMethod'),
  f('hair', 'text', 'hairRemovalOther', 'Other method'),
  f('hair', 'text', 'hairRemovalArea', 'Area'),
  f('hair', 'text', 'hairRemovalBy', 'Done by'),
  f('hair', 'datetime', 'hairRemovalAt', 'Time of hair removal'),

  f('incision', 'multi', 'incisionTypes', 'Incision', 'incisionTypes'),
  f('incision', 'text', 'incisionOther', 'Other incision'),
  f('incision', 'text', 'incisionSite', 'Site'),
  f('incision', 'number', 'incisionLengthCm', 'Length (cm)'),

  f('haemostasis', 'multi', 'haemostasisMethods', 'Methods', 'haemostasisMethods'),
  f('haemostasis', 'text', 'haemostasisOther', 'Other method'),
  f('haemostasis', 'text', 'bleedingSource', 'Bleeding source'),
  f('haemostasis', 'number', 'estimatedBloodLossMl', 'Estimated blood loss (mL)'),
  f('haemostasis', 'number', 'tourniquetMinutes', 'Tourniquet time (min)'),
  f('haemostasis', 'bool', 'haemostasisSatisfactory', 'Haemostasis satisfactory'),

  f('detail', 'enum', 'woundClass', 'Wound class', 'woundClass'),
  f('detail', 'enum', 'tissueQuality', 'Tissue quality', 'tissueQuality'),
  f('detail', 'enum', 'perfusion', 'Perfusion', 'perfusion'),
  f('detail', 'bool', 'contaminationPresent', 'Contamination'),
  f('detail', 'bool', 'pusPresent', 'Pus'),
  f('detail', 'bool', 'necrosisPresent', 'Necrosis'),
  f('detail', 'bool', 'foreignBodyFound', 'Foreign body found'),
  f('detail', 'bool', 'adhesionsPresent', 'Adhesions'),
  f('detail', 'bool', 'boneExposed', 'Bone exposed'),
  f('detail', 'bool', 'tendonExposed', 'Tendon exposed'),
  f('detail', 'bool', 'implantPlaced', 'Implant placed'),
  f('detail', 'text', 'implantDetails', 'Implant details'),
  f('detail', 'text', 'nerveStatus', 'Nerve status'),
  f('detail', 'text', 'vascularStatus', 'Vascular status'),
  f('detail', 'bool', 'complicationOccurred', 'Complication occurred'),
  f('detail', 'text', 'complicationDetails', 'Complication details'),
  f('detail', 'bool', 'procedureChanged', 'Procedure changed'),
  f('detail', 'text', 'procedureChangeReason', 'Why it changed'),
  f('detail', 'number', 'fluidsGivenMl', 'Fluids given (mL)'),
  f('detail', 'number', 'urineOutputMl', 'Urine output (mL)'),

  f('closure', 'multi', 'closureMethods', 'Closure', 'closureMethods'),
  f('closure', 'text', 'closureOther', 'Other closure'),
  f('closure', 'enum', 'sutureMaterial', 'Suture material', 'sutureMaterial'),
  f('closure', 'text', 'sutureMaterialOther', 'Other suture material'),
  f('closure', 'text', 'sutureSize', 'Suture size'),
  f('closure', 'text', 'closureNotes', 'Closure notes'),
  f('closure', 'multi', 'dressingTypes', 'Dressing', 'dressingTypes'),
  f('closure', 'text', 'dressingOther', 'Other dressing'),
  f('closure', 'number', 'dressingLayers', 'Dressing layers'),
  f('closure', 'text', 'dressingNotes', 'Dressing notes'),

  f('ward', 'enum', 'wardPosition', 'Position on the ward', 'wardPosition'),
  f('ward', 'number', 'headElevationDegrees', 'Head elevation (degrees)'),
  f('ward', 'multi', 'positionRestrictions', 'Restrictions', 'positionRestrictions'),
  f('ward', 'text', 'positionRestrictionOther', 'Other restriction'),

  f('feeding', 'enum', 'feedingTiming', 'Start feeding', 'feedingTiming'),
  f('feeding', 'datetime', 'feedingAt', 'Feeding time'),
  f('feeding', 'enum', 'dietType', 'Diet', 'dietType'),

  f('mobilisation', 'enum', 'mobilisation', 'Mobilisation', 'mobilisation'),
  f('mobilisation', 'multi', 'mobilisationRestrictions', 'Restrictions', 'mobilisationRestrictions'),
  f('mobilisation', 'text', 'mobilisationRestrictionOther', 'Other restriction'),

  f('oralMeds', 'enum', 'oralMedicationTiming', 'Oral medicines', 'oralMedicationTiming'),
  f('oralMeds', 'datetime', 'oralMedicationAt', 'Oral medicines from'),

  f('vte', 'enum', 'vtePlan', 'VTE plan', 'vtePlan'),
  f('vte', 'multi', 'vteMechanical', 'Mechanical', 'vteMechanical'),
  f('vte', 'text', 'vteMechanicalOther', 'Other mechanical'),
  f('vte', 'text', 'vteDrug', 'Drug'),
  f('vte', 'text', 'vteDose', 'Dose'),
  f('vte', 'text', 'vteRoute', 'Route'),
  f('vte', 'text', 'vteFrequency', 'Frequency'),
  f('vte', 'text', 'vteDuration', 'Duration'),
  f('vte', 'datetime', 'vteStartAt', 'Start'),
  f('vte', 'text', 'vteWithheldReason', 'Reason withheld'),

  f('antibiotics', 'enum', 'antibioticPlan', 'Antibiotic plan', 'antibioticPlan'),
  f('antibiotics', 'text', 'antibioticDrug', 'Drug'),
  f('antibiotics', 'text', 'antibioticDose', 'Dose'),
  f('antibiotics', 'text', 'antibioticRoute', 'Route'),
  f('antibiotics', 'text', 'antibioticFrequency', 'Frequency'),
  f('antibiotics', 'text', 'antibioticDuration', 'Duration'),
  f('antibiotics', 'datetime', 'antibioticReviewOn', 'Review on'),

  f('analgesia', 'enum', 'analgesiaPlan', 'Analgesia', 'analgesiaPlan'),
  f('analgesia', 'bool', 'painAssessmentRequired', 'Pain assessment required'),
  f('analgesia', 'text', 'analgesiaOther', 'Other analgesia'),
  f('analgesia', 'text', 'analgesiaNotes', 'Analgesia notes'),

  f('fluids', 'enum', 'fluidPlan', 'Fluid plan', 'fluidPlan'),
  f('fluids', 'text', 'fluidType', 'Fluid'),
  f('fluids', 'text', 'fluidRate', 'Rate'),
  f('fluids', 'text', 'fluidNotes', 'Fluid notes'),

  f('catheter', 'bool', 'catheterPresent', 'Catheter in place'),
  f('catheter', 'enum', 'catheterAction', 'Catheter plan', 'catheterAction'),
  f('catheter', 'datetime', 'catheterRemovalAt', 'Remove at'),
  f('catheter', 'text', 'catheterType', 'Catheter type'),
  f('catheter', 'text', 'catheterIndication', 'Indication'),
  f('catheter', 'text', 'catheterMonitoring', 'Monitoring'),

  f('wound', 'multi', 'woundMonitoring', 'Wound monitoring', 'woundMonitoring'),
  f('wound', 'text', 'woundMonitoringOther', 'Other monitoring'),
  f('wound', 'datetime', 'firstDressingChangeAt', 'First dressing change'),

  f('observations', 'multi', 'observations', 'Observations', 'observations'),
  f('observations', 'text', 'observationsOther', 'Other observation'),
  f('observations', 'text', 'observationFrequency', 'How often'),

  f('escalation', 'multi', 'escalationTriggers', 'Call the doctor if', 'escalationTriggers'),
  f('escalation', 'text', 'escalationOther', 'Other trigger'),
  f('escalation', 'text', 'escalationContact', 'Who to call'),
  f('escalation', 'text', 'escalationNotes', 'Escalation notes'),

  f('review', 'enum', 'reviewTiming', 'Review', 'reviewTiming'),
  f('review', 'datetime', 'reviewAt', 'Review time'),
];

export const FIELD_BY_KEY: Record<string, FieldSpec> = Object.fromEntries(FIELDS.map(x => [x.key, x]));

export type NoteValue = string | number | boolean | string[] | null;
export type NoteFields = Record<string, NoteValue>;

export interface PrepStep {
  sequence: number;
  kind: string | null;
  agent: string | null;
  dryingMethod: string | null;
  agentOther: string | null;
  site: string | null;
  notes: string | null;
}
export interface Drain {
  drainType: string | null;
  drainTypeOther: string | null;
  site: string | null;
  sizeFr: string | null;
  suction: string | null;
  fixation: string | null;
  monitoring: string | null;
  removalCriteria: string | null;
}
export interface Specimen {
  label: string | null;
  description: string | null;
  site: string | null;
  destination: string | null;
  destinationOther: string | null;
}
export interface HeldMedication {
  drugName: string | null;
  previousDose: string | null;
  reasonHeld: string | null;
  restartInstruction: string | null;
  restartAt: string | null;
  restartOther: string | null;
}

export interface NoteProblem {
  field: string;
  severity: 'blocking' | 'advisory';
  message: string;
}

/** Stored on PostOperativeNote.structuredNote (cloud column structured_note). */
export interface StructuredPostOpNote {
  version: 1;
  note: NoteFields;
  prepSteps: PrepStep[];
  drains: Drain[];
  specimens: Specimen[];
  heldMedications: HeldMedication[];
  /** Phrases Claude (or the parser) could not safely map: a human must look. */
  unresolved: string[];
  /** The surgeon's dictated / typed account, kept as the source of the note. */
  dictation?: string;
  /** Set when Claude drafted the fields; the surgeon still reviews them. */
  ai?: { model?: string; at: string } | null;
}

export function emptyStructuredNote(): StructuredPostOpNote {
  return { version: 1, note: { hairRemoval: 'NOT_RECORDED' }, prepSteps: [], drains: [], specimens: [], heldMedications: [], unresolved: [], dictation: '', ai: null };
}

export const emptyPrepStep = (sequence: number): PrepStep => ({ sequence, kind: null, agent: null, dryingMethod: null, agentOther: null, site: null, notes: null });
export const emptyDrain = (): Drain => ({ drainType: null, drainTypeOther: null, site: null, sizeFr: null, suction: null, fixation: null, monitoring: null, removalCriteria: null });
export const emptySpecimen = (): Specimen => ({ label: null, description: null, site: null, destination: null, destinationOther: null });
export const emptyHeldMedication = (): HeldMedication => ({ drugName: null, previousDose: null, reasonHeld: null, restartInstruction: null, restartAt: null, restartOther: null });
