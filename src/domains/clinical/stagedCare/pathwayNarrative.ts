/**
 * The staged-care part of the follow-up note: each pathway reviewed, its
 * stage, the wound, the gates, and what was PROPOSED (a stage change is only
 * applied when the follow-up is signed). Pure; kept apart from the pathway
 * engine so the clerking engine can use it without the lifecycle rules.
 */
import { templateOf } from './pathways';
import type { PathwayReview } from './pathwayEngine';

/** The pathway part of the follow-up note. */
export function pathwayNarrativeLines(reviews: PathwayReview[] | undefined): string[] {
  const L: string[] = [];
  for (const r of reviews ?? []) {
    const parts: string[] = [];
    const t = r.templateId ? templateOf({ templateId: r.templateId, label: '', customStages: undefined }) : undefined;
    const stage = t?.stages.find(s => s.id === r.stageId);
    if (stage) parts.push(`stage: ${stage.label}`);
    if (r.wound?.healed || r.wound?.sinus) parts.push(`wound ${r.wound.healed ? r.wound.healed.toLowerCase() : ''}${r.wound.sinus ? `${r.wound.healed ? ', ' : ''}sinus ${r.wound.sinus === 'Yes' ? 'present' : 'absent'}` : ''}`);
    if (r.snapshot) parts.push(r.snapshot.ready ? `gates met (${r.snapshot.met.join(', ')})` : `gates open: ${r.snapshot.unmet.join('; ') || 'none recorded'}`);
    const ticked = Object.entries(r.ticks ?? {}).filter(([, v]) => v).map(([k]) => stage?.gates.find(g => g.id === k)?.label ?? k);
    if (ticked.length) parts.push(`confirmed: ${ticked.join('; ')}`);
    const a = r.action;
    if (a?.kind === 'start') { const tt = a.templateId ? templateOf({ templateId: a.templateId, label: a.customLabel ?? '', customStages: a.customStages }) : undefined; parts.push(`PROPOSED: start ${tt?.label ?? 'pathway'}${a.stageId ? ` at ${tt?.stages.find(s => s.id === a.stageId)?.label ?? a.stageId}` : ''}`); }
    if (a?.kind === 'advance') { const i = t?.stages.findIndex(s => s.id === r.stageId) ?? -1; parts.push(`PROPOSED: advance to ${t?.stages[i + 1]?.label ?? 'completion'}`); }
    if (a?.kind === 'setback') parts.push(`PROPOSED: setback — ${t?.setbacks.find(s => s.id === a.setbackId)?.label ?? 'back to an earlier stage'}`);
    if (a?.kind === 'session') parts.push(`procedure in this stage: ${a.note ?? ''}`);
    if (a?.note && a.kind !== 'session') parts.push(`note: ${a.note}`);
    if (parts.length) L.push(`• ${r.label}: ${parts.join(' · ')}`);
  }
  return L.length ? ['', 'STAGED CARE', ...L] : [];
}

