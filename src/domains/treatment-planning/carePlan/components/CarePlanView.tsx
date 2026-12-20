/**
 * A plan's sections on the plan page: what is due today or overdue (with a
 * Done tick), then every section read-only, and "Edit sections" in a sheet.
 * Due items are worked out from each line's frequency and start day; reminders
 * still come only from the plan's sessions.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ClipboardList, Pencil, Undo2 } from 'lucide-react';
import type { Patient, TreatmentPlan } from '../../../../types';
import { useAuth } from '../../../../contexts/AuthContext';
import { Sheet } from '../../../../components/motion';
import { dayOf, dueState, everyLabel, type DueState } from '../frequency';
import { newLineId, saveCarePlan, tickDone, untickDone } from '../service';
import { carePlanProblems } from '../validate';
import { emptyCarePlan, SCHEDULED_SECTIONS, type CarePlan, type ScheduledLine } from '../types';
import { scheduledLines } from '../due';
import CarePlanEditor from './CarePlanEditor';
import { btnCls, primaryBtnCls } from './ui';

const fmtDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function StateChip({ s }: { s: DueState }) {
  const base = 'rounded-full px-2 py-0.5 text-[11px] font-medium';
  switch (s.kind) {
    case 'overdue': return <span className={`${base} bg-red-100 text-red-800`}>Overdue since {fmtDay(s.since)}</span>;
    case 'due_today': return <span className={`${base} bg-amber-100 text-amber-900`}>Due today{s.target > 1 ? ` · ${s.done}/${s.target}` : ''}</span>;
    case 'done_today': return <span className={`${base} bg-emerald-100 text-emerald-800`}>Done today{s.target > 1 ? ` · ${s.done}/${s.target}` : ''}</span>;
    case 'upcoming': return <span className={`${base} bg-gray-100 text-gray-700`}>Next {fmtDay(s.next)}</span>;
    case 'finished': return <span className={`${base} bg-gray-100 text-gray-500`}>Finished</span>;
    default: return <span className={`${base} bg-gray-100 text-gray-600`}>When needed</span>;
  }
}

export default function CarePlanView({ plan, patient }: { plan: TreatmentPlan; patient?: Patient }) {
  const { user } = useAuth();
  const cp = plan.carePlan;
  const [editing, setEditing] = useState<CarePlan | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const today = dayOf(new Date());
  const start = dayOf(new Date(plan.startDate));

  const rows = useMemo(() => {
    if (!cp) return [];
    const count = (line: string) => (day: string) => cp.done.filter(d => d.line === line && d.day === day).length;
    return scheduledLines(cp, start).map(l => ({ ...l, state: dueState(l.every, l.from, today, count(l.id)) }));
  }, [cp, start, today]);
  const needed = rows.filter(r => r.state.kind === 'overdue' || r.state.kind === 'due_today' || r.state.kind === 'done_today');
  const stateOf = new Map(rows.map(r => [r.id, r]));

  const tick = async (line: string, day: string) => {
    setBusy(line);
    try {
      await tickDone(plan.id, line, day, { id: user?.id, name: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || undefined });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(null); }
  };
  const untick = async (line: string) => {
    setBusy(line);
    try { await untickDone(plan.id, line, today); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(null); }
  };
  const save = async () => {
    if (!editing) return;
    const problems = carePlanProblems(editing);
    if (problems.length) { toast.error(problems[0]); return; }
    setSaving(true);
    try { await saveCarePlan(plan.id, editing); toast.success('Plan sections saved'); setEditing(null); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
    finally { setSaving(false); }
  };

  const line = (l: ScheduledLine) => {
    const r = stateOf.get(l.id);
    return (
      <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
        <span><span className="text-gray-900">{l.label}</span> <span className="text-gray-500">· {everyLabel(l.every)}{l.note ? ` · ${l.note}` : ''}</span></span>
        {r && <StateChip s={r.state} />}
      </li>
    );
  };

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-4" data-testid="cp-view">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><ClipboardList className="h-4 w-4" /> Plan sections</h2>
        {patient && (
          <button type="button" className={btnCls} data-testid="cp-edit" onClick={() => setEditing(structuredClone(cp ?? emptyCarePlan()))}>
            <Pencil className="h-3.5 w-3.5" /> {cp ? 'Edit sections' : 'Add sections'}
          </button>
        )}
      </div>

      {!cp ? (
        <p className="text-sm text-gray-500">This plan has no diagnosis, investigation, nursing, nutrition, prescription, wound, physiotherapy or procedure sections yet.</p>
      ) : (
        <>
          {/* Due today / overdue */}
          <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3" data-testid="cp-due">
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-amber-900">Today</h3>
            {!needed.length ? <p className="text-sm text-gray-600">Nothing due today.</p> : (
              <ul className="divide-y divide-amber-100">
                {needed.map(r => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm" data-testid="cp-due-line">
                    <span className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wide text-gray-500">{r.section}</span><br />
                      <span className="text-gray-900">{r.label}</span> <span className="text-gray-500">· {everyLabel(r.every)}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <StateChip s={r.state} />
                      {r.state.kind === 'overdue' && (
                        <button type="button" className={btnCls} disabled={busy === r.id} onClick={() => tick(r.id, (r.state as { since: string }).since)}>Done late</button>
                      )}
                      {(r.state.kind === 'due_today') && (
                        <button type="button" className={primaryBtnCls} disabled={busy === r.id} data-testid="cp-tick" onClick={() => tick(r.id, today)}><Check className="h-3.5 w-3.5" /> Done</button>
                      )}
                      {(r.state.kind === 'due_today' || r.state.kind === 'done_today') && r.state.done > 0 && (
                        <button type="button" className={btnCls} disabled={busy === r.id} aria-label={`Undo ${r.label}`} data-testid="cp-untick" onClick={() => untick(r.id)}><Undo2 className="h-3.5 w-3.5" /></button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {cp.diagnoses.length > 0 && (
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Diagnosis</h3>
              <ul className="space-y-1 text-sm">
                {cp.diagnoses.map(d => (
                  <li key={d.id}>
                    {d.code && <span className="mr-1.5 font-mono text-xs font-semibold text-primary-700">{d.code}</span>}
                    <span className={d.kind === 'primary' ? 'font-semibold text-gray-900' : 'text-gray-900'}>{d.title}</span>
                    {d.kind === 'primary' && <span className="ml-1.5 rounded-full bg-primary-100 px-2 py-0.5 text-[11px] text-primary-800">Primary</span>}
                    {d.comment && <span className="block pl-0.5 text-xs text-gray-600">{d.comment}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {SCHEDULED_SECTIONS.filter(s => cp[s.id].length).map(s => (
            <div key={s.id}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{s.label}</h3>
              <ul className="divide-y divide-gray-100">{cp[s.id].map(line)}</ul>
            </div>
          ))}

          {(cp.nutrition.route || cp.nutrition.diet || cp.nutrition.energyKcal || cp.nutrition.monitoring.length > 0 || cp.nutrition.supplements) && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Nutrition</h3>
              <p className="text-sm text-gray-800">
                {[cp.nutrition.route, cp.nutrition.diet && `${cp.nutrition.diet} diet`,
                  cp.nutrition.energyKcal && `${cp.nutrition.energyKcal} kcal`, cp.nutrition.proteinG && `${cp.nutrition.proteinG} g protein`,
                  cp.nutrition.fluidMl && `${cp.nutrition.fluidMl} ml fluid a day`].filter(Boolean).join(' · ')}
              </p>
              {cp.nutrition.supplements && <p className="text-sm text-gray-700">Supplements: {cp.nutrition.supplements}</p>}
              {cp.nutrition.note && <p className="text-sm text-gray-700">{cp.nutrition.note}</p>}
              <ul className="divide-y divide-gray-100">{cp.nutrition.monitoring.map(line)}</ul>
            </div>
          )}

          {cp.medicines.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Prescriptions</h3>
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-gray-800">{cp.medicines.map(m => <li key={m.key}>{m.text}</li>)}</ul>
            </div>
          )}

          {cp.wounds.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Wound care ({cp.wounds.length})</h3>
              <div className="mt-1 grid grid-cols-1 gap-2 md:grid-cols-2">
                {cp.wounds.map((w, i) => {
                  const r = stateOf.get(w.id);
                  return (
                    <div key={w.id} className="rounded-lg border border-gray-200 p-2.5 text-sm" data-testid="cp-view-wound">
                      <div className="flex flex-wrap items-start justify-between gap-1">
                        <p className="font-semibold text-gray-900">{i + 1}. {w.site || 'Wound'}{w.side ? ` (${w.side.toLowerCase()})` : ''}</p>
                        {r && <StateChip s={r.state} />}
                      </div>
                      {(w.stage || w.phase) && <p className="text-gray-700">{[w.stage, w.phase && `${w.phase} phase`].filter(Boolean).join(' · ')}</p>}
                      <p className="text-gray-700">
                        {[w.cleansing && `Clean: ${w.cleansing}`, w.primary.length && `Primary: ${w.primary.join(', ')}`, w.secondary.length && `Secondary: ${w.secondary.join(', ')}`].filter(Boolean).join(' · ')}
                      </p>
                      <p className="text-gray-600">Change {everyLabel(w.every).toLowerCase()}{w.whoDresses ? ` · ${w.whoDresses}` : ''}</p>
                      {w.debridement.map(d => <p key={d.id} className="text-gray-700">Debridement: {d.method} · {d.when}{d.note ? ` · ${d.note}` : ''}</p>)}
                      {w.note && <p className="text-gray-600">{w.note}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {cp.procedures.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Planned procedures</h3>
              <ul className="divide-y divide-gray-100 text-sm">
                {cp.procedures.map(p => (
                  <li key={p.id} className="py-1.5">
                    <span className="text-gray-900">{p.name}</span>
                    <span className="text-gray-500"> · {p.timing}{p.date ? ` · target ${fmtDay(p.date)}` : ''}{p.note ? ` · ${p.note}` : ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {patient && (
        <Sheet open={!!editing} onClose={() => setEditing(null)} label="Edit plan sections" size="3xl" scroll="content" closeOnBackdrop={false}>
          {() => (editing ? (
            <div className="space-y-4 p-1">
              <CarePlanEditor patient={patient} value={editing} onChange={setEditing} newId={newLineId} />
              <div className="sticky bottom-0 flex justify-end gap-2 border-t border-gray-200 bg-white py-3">
                <button type="button" className={btnCls} onClick={() => setEditing(null)}>Cancel</button>
                <button type="button" className={primaryBtnCls} disabled={saving} onClick={save} data-testid="cp-save">{saving ? 'Saving…' : 'Save sections'}</button>
              </div>
            </div>
          ) : null)}
        </Sheet>
      )}
    </section>
  );
}
