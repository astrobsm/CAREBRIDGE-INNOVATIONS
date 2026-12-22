/**
 * On the enrolment page: what the family has ticked off. For each family
 * task, the last time it was done, whether it is overdue, how many in the
 * last 24 hours against how many the plan asks for; the turning chart; red
 * skin reported; the readings (vital signs) with any that are worrying; the
 * intake and output of the last 24 hours (also on the patient's Fluids tab). Read from the server when online (the ticks are not kept on
 * the device).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { familyLinkTasks, frequencyLabel, taskTitle } from '../careTasks';
import { explainError } from '../homeCareService';
import type { HomeCareEnrolment } from '../types';
import { btn } from '../components/ui';
import { dueState, expectedIn, ioChart, medicineChart, redSkin, signedMl, turningChart, vitalRows, vitalsText } from './familyLogic';
import { fetchFamilyTicks } from './familyService';
import { copyCaregiverDoses } from './caregiverDoseSync';
import { useAuth } from '../../../contexts/AuthContext';
import { DIAPER_OUTPUT_LABEL, EVERY_HOURS, FEED_KIND_LABEL, IO_LABEL, MED_OUTCOME_LABEL, TURN_SIDE_LABEL, type FamilyLinkDocument, type FamilyTick } from './familyTypes';
import { feedingChart } from './familyLogic';
import { feedRowText } from './public/FeedingParts';

const time = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });

export default function FamilyTicksPanel({ e, ageGroup = 'unknown' }: { e: HomeCareEnrolment; ageGroup?: FamilyLinkDocument['patient']['ageGroup'] }) {
  const online = useOnline();
  const [ticks, setTicks] = useState<FamilyTick[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
  const tasks = useMemo(() => familyLinkTasks(e).map(t => ({ t, doc: { id: t.id, everyHours: EVERY_HOURS[t.frequency] ?? null } })), [e]);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const got = await fetchFamilyTicks(e.id, new Date(Date.now() - 3 * 86_400_000).toISOString());
      setTicks(got); setError(null);
      // The medicine entries onto the patient's medication chart (once each).
      if (user) void copyCaregiverDoses(e, got, user).catch(err => console.error('Caregiver doses could not be put on the medication chart:', err));
    } catch (err) { setError(explainError(err).message); } finally { setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.id, user?.id]);
  useEffect(() => { if (online && tasks.length) void load(); }, [online, tasks.length, load]);
  if (!tasks.length) return null;
  const now = new Date();
  const list = ticks ?? [];
  const red = redSkin(list, now);
  const turn = tasks.find(x => x.t.kind === 'reposition');
  const chart = turn ? turningChart(turn.doc, list, now) : [];
  const feedTask = tasks.find(x => x.t.kind === 'feeding');
  const feed = feedTask ? feedingChart(feedTask.doc, list, now) : null;
  const vitals = tasks.some(x => x.t.kind === 'vitals') ? vitalRows(list, now, ageGroup) : null;
  const worrying = (vitals ?? []).filter(r => r.concerns.length && Date.parse(r.at) >= now.getTime() - 86_400_000);
  const io = tasks.some(x => x.t.kind === 'fluids') ? ioChart(list, now) : null;
  const meds = tasks.some(x => x.t.kind === 'medicine') ? medicineChart(list, now, id => { const m = tasks.find(x => x.t.id === id); return m ? taskTitle(m.t) : undefined; }) : null;
  const notGiven = (meds ?? []).filter(r => r.outcome !== 'given');
  return (
    <div className="rounded-xl border border-gray-200 p-2 space-y-2" data-testid="hc-family-ticks">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-sm">Family tasks (from the caregiver links)</p>
        <button type="button" className={btn} onClick={() => void load()} aria-label="Refresh family entries" disabled={busy || !online}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} /></button>
      </div>
      {error && <p className="text-xs text-amber-800">{error}</p>}
      {!online && ticks === null && <p className="text-xs text-gray-500">Needs an internet connection.</p>}
      {red.length > 0 && <p className="text-sm text-red-800 font-medium" data-testid="hc-family-red">Red or broken skin reported by the family in the last 24 hours ({red.length}×): check it at the next visit.</p>}
      <ul className="text-sm divide-y">
        {tasks.map(({ t, doc }) => {
          const st = dueState(doc, list, now);
          const day = list.filter(x => x.task_id === t.id && Date.parse(x.done_at) >= now.getTime() - 86_400_000).length;
          const want = expectedIn(doc, 24);
          return (
            <li key={t.id} className="py-1 flex flex-wrap justify-between gap-2">
              <span>{taskTitle(t)} <span className="text-gray-500">· {frequencyLabel(t.frequency)}</span></span>
              <span className={st.overdue || (want && day < want) ? 'text-amber-800 font-medium' : 'text-teal-800 font-medium'}>
                {st.lastAt ? `last ${time(st.lastAt)}` : 'not done yet'}{st.overdue ? ' · overdue' : ''}{want ? ` · ${day} of ${want} in 24 h` : day ? ` · ${day} in 24 h` : ''}
              </span>
            </li>
          );
        })}
      </ul>
      {turn && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Turning chart: last 24 hours ({chart.length} turn{chart.length === 1 ? '' : 's'})</summary>
          <table className="w-full text-sm mt-1" data-testid="hc-family-chart">
            <thead><tr className="text-left text-gray-600"><th>Time</th><th>Side</th><th>Skin</th><th>By</th></tr></thead>
            <tbody>{chart.map(r => (
              <tr key={r.at + r.by} className={r.longGap ? 'bg-red-50' : ''}>
                <td>{time(r.at)}{r.longGap ? <span className="block text-xs text-red-800">{r.gapHours} h gap</span> : null}</td>
                <td>{r.position ? TURN_SIDE_LABEL[r.position] : '—'}</td>
                <td className={r.skin === 'red' ? 'text-red-800 font-medium' : ''}>{r.skin === 'red' ? 'Red' : r.skin === 'ok' ? 'Normal' : '—'}</td>
                <td>{r.by}</td>
              </tr>
            ))}</tbody>
          </table>
        </details>
      )}
      {feed && (
        <details data-testid="hc-family-feeding">
          <summary className="cursor-pointer text-sm font-medium">
            Feeding chart: last 24 hours ({feed.meals} meal{feed.meals === 1 ? '' : 's'}{feed.fluidMl ? `, ${feed.fluidMl} ml fluids` : ''}){feed.poorRun ? <span className="text-amber-800"> · half or less eaten at the last two meals</span> : null}
          </summary>
          {feed.rows.length === 0 ? <p className="text-sm text-gray-500">Nothing recorded in the last 24 hours.</p> : (
            <ul className="text-sm">{feed.rows.map(r => (
              <li key={r.at + r.by + r.feed}>{time(r.at)} · {FEED_KIND_LABEL[r.feed]}: {feedRowText(r)} · {r.by}{r.note ? ` · ${r.note}` : ''}</li>
            ))}</ul>
          )}
          {feed.rows.length > 0 && <p className="text-xs text-gray-600">Meals: {feed.meals}, half or less eaten at {feed.poorMeals}. Tube {feed.tubeMl} ml + flush {feed.flushMl} ml; drinks {feed.drinkMl} ml.</p>}
        </details>
      )}
      {worrying.length > 0 && <p className="text-sm text-red-800 font-medium" data-testid="hc-family-vital-concern">Worrying readings from the family in the last 24 hours ({worrying.length}): {worrying[0].concerns.join(' ')} Call the family back.</p>}
      {vitals && (
        <details data-testid="hc-family-vitals">
          <summary className="cursor-pointer text-sm font-medium">Vital signs from the family: last 3 days ({vitals.length})</summary>
          <p className="text-xs text-gray-500" data-testid="hc-family-vitals-record">Each reading also goes into the patient's vital signs (Vitals page), marked "caregiver link".</p>
          {vitals.length === 0 ? <p className="text-sm text-gray-500">No readings yet.</p> : (
            <ul className="text-sm">{vitals.map(r => (
              <li key={r.at + r.by} className={r.concerns.length ? 'text-red-800' : ''}>{time(r.at)} · {vitalsText(r.values)} · {r.by}{r.note ? ` · ${r.note}` : ''}</li>
            ))}</ul>
          )}
        </details>
      )}
      {io && (
        <details data-testid="hc-family-io">
          <summary className="cursor-pointer text-sm font-medium">Intake and output: last 24 hours (in {io.inMl} ml, out {io.outMl} ml, balance {signedMl(io.balanceMl)})</summary>
          {io.rows.length === 0 ? <p className="text-sm text-gray-500">Nothing recorded in the last 24 hours.</p> : (
            <ul className="text-sm">{io.rows.map((r, i) => (
              <li key={r.at + r.by + i}>{time(r.at)} · {r.io === 'in' ? 'In' : 'Out'}: {IO_LABEL[r.what]}{r.site ? ` (${r.site})` : ''}{r.urineRoute === 'catheter' ? ' (catheter)' : ''} {r.ml} ml{r.estimated ? ' (estimated)' : ''} · {r.by}</li>
            ))}</ul>
          )}
          <p className="text-xs text-gray-600">Urine {io.urineMl} ml. Every entry is also on the patient&apos;s Fluids tab, with the staff entries.</p>
        </details>
      )}
      {meds && meds.length > 0 && (
        <details data-testid="hc-family-meds" open={notGiven.length > 0}>
          <summary className="cursor-pointer text-sm font-medium">Medicines: last 24 hours{notGiven.length ? <span className="text-red-800"> · {notGiven.length} not given</span> : null}</summary>
          <ul className="text-sm">{meds.map(r => (
            <li key={r.at + r.taskId + r.by} className={r.outcome !== 'given' ? 'text-red-800 font-medium' : ''}>{time(r.at)} · {r.title} · {MED_OUTCOME_LABEL[r.outcome]} · {r.by}{r.note ? ` · ${r.note}` : ''}</li>
          ))}</ul>
          <p className="text-xs text-gray-600" data-testid="hc-family-meds-chart-note">Each dose also goes onto the patient&apos;s medication chart, marked &quot;caregiver link&quot;.</p>
        </details>
      )}
      {list.some(x => x.task_kind === 'continence') && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Diaper changes: last 24 hours</summary>
          <ul className="text-sm">{list.filter(x => x.task_kind === 'continence' && Date.parse(x.done_at) >= now.getTime() - 86_400_000).map(x => (
            <li key={x.id}>{time(x.done_at)} · {x.details?.output ? DIAPER_OUTPUT_LABEL[x.details.output] : '—'}{x.details?.skin === 'red' ? ' · red skin' : ''} · {x.done_by_name}{x.note ? ` · ${x.note}` : ''}</li>
          ))}</ul>
        </details>
      )}
    </div>
  );
}
