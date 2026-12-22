/**
 * When each clinician takes video consultations: weekly times, one-off
 * openings, and blocked dates (leave, conferences). A hospital admin edits
 * anyone's; a clinician edits their own. The server also keeps slots out of
 * the weekly clinics, ward rounds and theatre (src/data/clinicLocations.ts),
 * out of synced diary appointments, and out of other video consultations.
 */

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Trash2 } from 'lucide-react';
import { canTeleconsult } from '../permissions';
import { lagosDate } from '../timezone';
import type { AvailabilityKind, TeleconsultAvailability, TeleconsultClinician } from '../types';
import { listAvailability, listClinicians, saveAvailability } from '../teleconsultService';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50';
const input = 'w-full min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 text-base';
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export function describeAvailability(a: TeleconsultAvailability): string {
  const times = a.start_time && a.end_time ? `${a.start_time.slice(0, 5)}–${a.end_time.slice(0, 5)}` : 'all day';
  if (a.kind === 'weekly') return `Every ${WEEKDAYS[a.weekday ?? 0]}, ${times}`;
  if (a.kind === 'opening') return `Extra opening on ${lagosDate(`${a.on_date}T12:00:00Z`)}, ${times}`;
  const range = a.until_date && a.until_date !== a.on_date
    ? `${lagosDate(`${a.on_date}T12:00:00Z`)} to ${lagosDate(`${a.until_date}T12:00:00Z`)}`
    : lagosDate(`${a.on_date}T12:00:00Z`);
  return `Blocked: ${range}, ${times}`;
}

export default function AvailabilityPanel({ hospitalId, role, userId }: { hospitalId: string; role: string; userId: string }) {
  const manage = canTeleconsult(role, 'manage');
  const [clinicians, setClinicians] = useState<TeleconsultClinician[] | null>(null);
  const [clinicianId, setClinicianId] = useState('');
  const [rows, setRows] = useState<TeleconsultAvailability[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ kind: AvailabilityKind; weekday: string; onDate: string; untilDate: string; startTime: string; endTime: string; note: string }>(
    { kind: 'weekly', weekday: '1', onDate: '', untilDate: '', startTime: '18:00', endTime: '20:00', note: '' });

  useEffect(() => {
    listClinicians(hospitalId).then(list => {
      const mine = manage ? list : list.filter(c => c.user_id === userId);
      setClinicians(mine);
      setClinicianId(id => id || (mine.find(c => c.user_id === userId)?.user_id ?? mine[0]?.user_id ?? ''));
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [hospitalId, manage, userId]);

  const load = useCallback(async () => {
    if (!clinicianId) return;
    try { setRows(await listAvailability(hospitalId, clinicianId)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [hospitalId, clinicianId]);
  useEffect(() => { void load(); }, [load]);

  async function add() {
    setBusy(true);
    try {
      const whole = form.kind === 'block' && !form.startTime && !form.endTime;
      await saveAvailability({
        hospitalId, clinicianId, kind: form.kind,
        weekday: form.kind === 'weekly' ? Number(form.weekday) : null,
        onDate: form.kind === 'weekly' ? null : form.onDate || null,
        untilDate: form.kind === 'block' ? form.untilDate || null : null,
        startTime: whole ? null : form.startTime || null,
        endTime: whole ? null : form.endTime || null,
        note: form.note,
      });
      toast.success('Saved.');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(a: TeleconsultAvailability) {
    setBusy(true);
    try {
      await saveAvailability({ id: a.id, hospitalId, clinicianId, kind: a.kind, remove: true });
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p>;
  if (!clinicians) return <p className="text-sm text-gray-600" role="status">Loading…</p>;
  if (clinicians.length === 0) {
    return <p className="text-sm text-gray-700" data-testid="tc-no-clinicians">{manage ? 'Add a clinician in Settings first.' : 'You are not set up for video consultations. Ask the hospital admin to add you in Settings.'}</p>;
  }
  const invalid = (form.kind !== 'weekly' && !form.onDate)
    || (form.kind !== 'block' && (!form.startTime || !form.endTime || form.endTime <= form.startTime))
    || (form.kind === 'block' && !!form.startTime !== !!form.endTime);

  return (
    <div className="space-y-3" data-testid="tc-availability">
      <label className="block text-sm font-medium">Clinician
        <select className={input} value={clinicianId} onChange={e => setClinicianId(e.target.value)} data-testid="tc-av-clinician">
          {clinicians.map(c => <option key={c.user_id} value={c.user_id}>{c.display_name}{c.active ? '' : ' (not taking bookings)'}</option>)}
        </select>
      </label>
      <section className="rounded-xl border border-gray-200 p-3 space-y-2">
        <h2 className="text-base font-semibold">Current times</h2>
        {!rows ? <p className="text-sm text-gray-600">Loading…</p> : rows.length === 0 ? <p className="text-sm text-gray-600">No times yet. Patients cannot book this clinician until you add some.</p> : (
          <ul className="space-y-1">
            {rows.map(a => (
              <li key={a.id} className="flex items-center gap-2 text-sm" data-testid="tc-av-row">
                <span className={`flex-1 ${a.kind === 'block' ? 'text-red-800' : ''}`}>{describeAvailability(a)}{a.note ? ` · ${a.note}` : ''}</span>
                <button type="button" className={btn} disabled={busy} onClick={() => void remove(a)} aria-label={`Remove ${describeAvailability(a)}`}><Trash2 size={16} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-gray-600">Slots are never offered during the weekly clinics, ward rounds or theatre (unless the clinician is set not to follow that timetable), during a synced diary appointment, or less than the minimum notice ahead.</p>
      </section>
      <section className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-av-form">
        <h2 className="text-base font-semibold">Add</h2>
        <div className="grid grid-cols-3 gap-2">
          {([['weekly', 'Every week'], ['opening', 'One-off opening'], ['block', 'Block dates']] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={form.kind === k} onClick={() => setForm(f => ({ ...f, kind: k, ...(k === 'block' ? { startTime: '', endTime: '' } : { startTime: f.startTime || '18:00', endTime: f.endTime || '20:00' }) }))}
              className={`min-h-[44px] rounded-lg border text-sm font-medium ${form.kind === k ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-gray-300'}`} data-testid={`tc-av-kind-${k}`}>{label}</button>
          ))}
        </div>
        {form.kind === 'weekly' && (
          <label className="block text-sm font-medium">Day
            <select className={input} value={form.weekday} onChange={e => setForm(f => ({ ...f, weekday: e.target.value }))} data-testid="tc-av-weekday">
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </label>
        )}
        {form.kind !== 'weekly' && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm font-medium">{form.kind === 'block' ? 'From' : 'Date'}
              <input type="date" className={input} value={form.onDate} onChange={e => setForm(f => ({ ...f, onDate: e.target.value }))} data-testid="tc-av-date" />
            </label>
            {form.kind === 'block' && (
              <label className="block text-sm font-medium">To (optional)
                <input type="date" className={input} value={form.untilDate} min={form.onDate} onChange={e => setForm(f => ({ ...f, untilDate: e.target.value }))} />
              </label>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-medium">From{form.kind === 'block' ? ' (empty = all day)' : ''}
            <input type="time" className={input} value={form.startTime} onChange={e => setForm(f => ({ ...f, startTime: e.target.value }))} data-testid="tc-av-start" />
          </label>
          <label className="block text-sm font-medium">To
            <input type="time" className={input} value={form.endTime} onChange={e => setForm(f => ({ ...f, endTime: e.target.value }))} data-testid="tc-av-end" />
          </label>
        </div>
        <label className="block text-sm font-medium">Note (optional)
          <input className={input} value={form.note} maxLength={200} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} />
        </label>
        <button type="button" className={btnPrimary} disabled={busy || invalid || !clinicianId} onClick={() => void add()} data-testid="tc-av-add">Add</button>
      </section>
    </div>
  );
}
