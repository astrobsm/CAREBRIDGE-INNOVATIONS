/**
 * The patient briefing deck: slides built from the patient's records and the
 * owner-approved care text only (no written-up summary). The same slides drive
 * the live slideshow and the PowerPoint download.
 */

export type CalloutTone = 'danger' | 'warn' | 'info' | 'ok';

export type SlideBlock =
  | { kind: 'bullets'; heading?: string; items: string[] }
  | { kind: 'steps'; heading?: string; items: string[] }
  | { kind: 'kv'; heading?: string; rows: [string, string][] }
  | { kind: 'table'; heading?: string; head: string[]; rows: string[][] }
  | { kind: 'callout'; tone: CalloutTone; text: string }
  /** A line graph over time (vital signs, wound area). */
  | { kind: 'chart'; heading?: string; unit: string; series: ChartSeries[]; band?: { low?: number; high?: number }; markers?: ChartMarker[] }
  /** Photographs: staff only, never stored for the team links (stored.ts). */
  | { kind: 'photos'; heading?: string; photos: SlidePhoto[] };

export interface ChartSeries {
  name: string;
  /** t: epoch milliseconds; v: the value. Oldest first. */
  points: { t: number; v: number }[];
}

/** An event on a chart's time axis (a transfusion), drawn as a dotted line and named under the chart. */
export interface ChartMarker {
  t: number;
  label: string;
}

export interface SlidePhoto {
  /** A data URL (or an uploaded copy's URL). */
  src: string;
  caption: string;
}

export type BriefingSection =
  | 'title' | 'glance' | 'safety' | 'diagnosis' | 'problems' | 'aims' | 'team'
  | 'medicines' | 'drug_info' | 'investigations' | 'monitoring' | 'wounds'
  | 'feeding' | 'tasks' | 'physio' | 'procedures' | 'escalation' | 'summary'
  | 'reviews' | 'vitals' | 'wound_monitor' | 'photos' | 'labs'
  | 'reports' | 'documents' | 'course' | 'record';

export interface Slide {
  /** Stable across rebuilds, so the viewer stays on the same slide when the records change. */
  id: string;
  section: BriefingSection;
  title: string;
  subtitle?: string;
  blocks: SlideBlock[];
  /** Points for whoever presents (the coordinator or educator). */
  notes: string[];
  /** Wording still awaiting the owner's clinical sign-off. */
  draft?: boolean;
}

export interface Briefing {
  setting: 'home_care' | 'ward';
  patientName: string;
  /** "Ward 2, bed 4" or "Home care". */
  where: string;
  builtAt: Date;
  slides: Slide[];
  /** Set on the copy shared with the family: the title slide says so. */
  audience?: 'family';
  /** A hospital patient who is not admitted (clinic / outpatient briefing). */
  outpatient?: boolean;
}

/** "Ward team briefing", "Clinic team briefing" or "Home care team briefing". */
export const briefingKind = (b: Pick<Briefing, 'setting' | 'outpatient'>) =>
  b.setting === 'home_care' ? 'Home care team briefing' : b.outpatient ? 'Clinic team briefing' : 'Ward team briefing';

export const SECTION_LABEL: Record<BriefingSection, string> = {
  title: 'Title', glance: 'At a glance', safety: 'Safety alerts', diagnosis: 'Diagnosis', problems: 'Problems',
  aims: 'Aims of treatment', team: 'The team', medicines: 'Medicines', drug_info: 'Drug information',
  investigations: 'Investigations', monitoring: 'Monitoring and review', wounds: 'Wound care', feeding: 'Feeding and nutrition',
  tasks: 'Care tasks', physio: 'Physiotherapy', procedures: 'Planned procedures', escalation: 'When to call for help',
  summary: 'Summary', reviews: "Doctors' reviews", vitals: 'Vital signs', wound_monitor: 'Wound monitoring',
  photos: 'Clinical photographs', labs: 'Laboratory results',
  reports: 'Scan and imaging reports', documents: 'Documents', course: 'Clinical course', record: 'Full record',
};
