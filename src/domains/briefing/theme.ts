/** Colours shared by the slideshow and the PowerPoint file. */
import type { BriefingSection } from './types';

/** Band colour per section (so the team can tell where they are at a glance). */
export const SECTION_COLOUR: Record<BriefingSection, string> = {
  title: '#0f3d5e', glance: '#0f3d5e', safety: '#b42318', diagnosis: '#1d4ed8', problems: '#7c3aed', aims: '#047857',
  team: '#0e7490', medicines: '#9333ea', drug_info: '#9333ea', investigations: '#b45309', monitoring: '#0369a1',
  wounds: '#be123c', feeding: '#15803d', tasks: '#0f766e', physio: '#4d7c0f', procedures: '#334155',
  escalation: '#b42318', summary: '#0f3d5e', reviews: '#4338ca', vitals: '#0369a1', wound_monitor: '#be123c',
  photos: '#475467', labs: '#b45309',
  reports: '#a15c07', documents: '#344054', course: '#1e3a8a', record: '#475467',
};

/** Line colours for the graphs (the first series, then the next). */
export const SERIES_COLOURS = ['#0369a1', '#c2410c', '#7c3aed', '#047857'];

export const TONE: Record<string, { bg: string; border: string; text: string }> = {
  danger: { bg: '#fef3f2', border: '#d92d20', text: '#7a271a' },
  warn: { bg: '#fffaeb', border: '#dc6803', text: '#7a2e0e' },
  info: { bg: '#eff8ff', border: '#1570ef', text: '#194185' },
  ok: { bg: '#ecfdf3', border: '#039855', text: '#054f31' },
};
