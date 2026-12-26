/**
 * The live treatment plan beside a condition review: the plan the review
 * builds on every answer, sorted under the owner's headings (diagnosis,
 * investigations, medicines, wound care, meal plan, hydration, DVT
 * prophylaxis, referrals, monitoring, counselling). Wide screens: a sticky
 * side panel. Phones: a bar above the Back / Next bar that opens the plan.
 * It shows the same plan that goes to the consultant on the Plan step.
 */
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ClipboardList, Pill } from 'lucide-react';
import type { ReviewPlanOutput } from '../../procedureReview/types';
import { liveCount, liveSections, type LiveSection } from '../../procedureReview/condition/livePlan';

const Sections: React.FC<{ sections: LiveSection[] }> = ({ sections }) => (
  <div className="space-y-3">
    {sections.map(s => (
      <section key={s.id} data-testid={`live-${s.id}`}>
        <h5 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{s.title}</h5>
        {s.lines.length === 0
          ? <p className="text-xs text-gray-400 mt-0.5">Nothing yet — fills in as you answer.</p>
          : (
            <ul className="mt-1 space-y-1">
              {s.lines.map((l, i) => (
                <li key={i} className={`text-xs leading-snug ${l.urgent ? 'text-red-800 font-medium' : 'text-gray-800'}`} title={l.why}>
                  {l.rx && <Pill className="inline w-3 h-3 mr-1 text-emerald-700 align-[-2px]" aria-label="Prescription" />}
                  {l.text}
                </li>
              ))}
            </ul>
          )}
      </section>
    ))}
  </div>
);

export const ConditionLivePlan: React.FC<{ output: ReviewPlanOutput; followUpOf?: string | null }> = ({ output, followUpOf }) => {
  const sections = useMemo(() => liveSections(output), [output]);
  const count = liveCount(sections);
  const cautions = output.plan.cautions;
  const [open, setOpen] = useState(false);
  const note = (
    <>
      {followUpOf && <p className="text-xs font-medium text-indigo-800 bg-indigo-50 rounded px-2 py-1" data-testid="live-follow-up">{followUpOf}: &quot;Continue&quot; lines carry its prescriptions forward without prescribing them again.</p>}
      <p className="text-[11px] text-gray-500">Draft: it goes to the Plan step for you to edit, then to a consultant. Pill = a prescription that opens filled in after approval.</p>
    </>
  );
  const cautionBox = cautions.length > 0 && (
    <ul className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2 space-y-0.5" data-testid="live-cautions">
      {cautions.map((c, i) => <li key={i}>• {c}</li>)}
    </ul>
  );
  return (
    <>
      {/* Wide screens: beside the form */}
      <aside className="hidden lg:block sticky top-2 max-h-[calc(100vh-1rem)] overflow-y-auto bg-white border rounded-xl p-3 space-y-3" data-testid="live-plan">
        <h4 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><ClipboardList className="w-4 h-4 text-indigo-600" /> Treatment plan so far</h4>
        {note}
        {cautionBox}
        <Sections sections={sections} />
      </aside>
      {/* Phones and tablets: a bar above the Back / Next bar */}
      <div className="lg:hidden fixed inset-x-0 bottom-14 sm:bottom-0 z-20" data-testid="live-plan-bar">
        {open && (
          <div className="bg-white border-t shadow-lg max-h-[65vh] overflow-y-auto p-3 space-y-3" data-testid="live-plan-sheet">
            {note}
            {cautionBox}
            <Sections sections={sections} />
          </div>
        )}
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
          className="w-full bg-indigo-700 text-white text-sm px-3 py-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5"><ClipboardList className="w-4 h-4" /> Treatment plan · {count} item{count === 1 ? '' : 's'}{cautions.length ? ` · ${cautions.length} caution${cautions.length === 1 ? '' : 's'}` : ''}</span>
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
      </div>
    </>
  );
};

export default ConditionLivePlan;
