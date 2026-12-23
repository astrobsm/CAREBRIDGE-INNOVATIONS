/**
 * Hospital admin: open or close online booking, the bank account, the rules,
 * and the clinicians who take video consultations (with their fees and
 * MDCN registration, shown to patients). No fee is invented: a clinician
 * with no fee is not offered.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { db } from '../../../database/db';
import { useSharedSettings } from '../../home-care/settingsService';
import { PILOT_MIGRATION_FILE, getSettings, listClinicians, retentionStatus, saveClinician, saveSettings, setInviteOnly, type RetentionStatus, type SettingsInput } from '../teleconsultService';
import { canTeleconsult } from '../permissions';
import { lagosDateTime, nairaAmount } from '../timezone';
import type { TeleconsultClinician, TeleconsultSettings } from '../types';
import type { ReadinessItem } from '../readiness';
import { ReadinessPanel, useReadiness } from './ReadinessPanel';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50';
const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50';
const input = 'w-full min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 text-base';

const RULES: { key: keyof SettingsInput; col: keyof TeleconsultSettings; label: string; unit: string }[] = [
  { key: 'slotMinutes', col: 'slot_minutes', label: 'Consultation length', unit: 'minutes' },
  { key: 'gapMinutes', col: 'gap_minutes', label: 'Gap between consultations', unit: 'minutes' },
  { key: 'minLeadHours', col: 'min_lead_hours', label: 'Earliest booking', unit: 'hours ahead' },
  { key: 'maxDaysAhead', col: 'max_days_ahead', label: 'Latest booking', unit: 'days ahead' },
  { key: 'payWindowMinutes', col: 'pay_window_minutes', label: 'Time to pay and send the receipt', unit: 'minutes' },
  { key: 'reviewTargetMinutes', col: 'review_target_minutes', label: 'Staff target to check a receipt', unit: 'minutes' },
  { key: 'joinBeforeMinutes', col: 'join_before_minutes', label: 'Patient may join', unit: 'minutes before' },
  { key: 'joinAfterMinutes', col: 'join_after_minutes', label: 'Join closes', unit: 'minutes after the end' },
  { key: 'noShowMinutes', col: 'no_show_minutes', label: 'No-show after', unit: 'minutes' },
  { key: 'freeChangeHours', col: 'free_change_hours', label: 'Free cancel or change until', unit: 'hours before' },
  { key: 'maxReschedules', col: 'max_reschedules', label: 'Changes of time allowed', unit: 'per booking' },
];

export default function SettingsPanel({ hospitalId }: { hospitalId: string }) {
  const [settings, setSettings] = useState<TeleconsultSettings | null | undefined>(undefined);
  const [clinicians, setClinicians] = useState<TeleconsultClinician[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([getSettings(hospitalId), listClinicians(hospitalId)]);
      setSettings(s); setClinicians(c);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [hospitalId]);
  useEffect(() => { void load(); }, [load]);
  const readiness = useReadiness(hospitalId, settings ?? null, clinicians);
  if (error) return <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p>;
  if (settings === undefined) return <p className="text-sm text-gray-600" role="status">Loading…</p>;
  return (
    <div className="space-y-4" data-testid="tc-settings">
      <ReadinessPanel items={readiness.items} onRecheck={readiness.recheck} />
      <SettingsForm hospitalId={hospitalId} settings={settings} onSaved={load} notReady={readiness.items?.filter(i => i.ok !== true) ?? null} />
      <InviteOnly hospitalId={hospitalId} settings={settings} onSaved={load} />
      <Clinicians hospitalId={hospitalId} clinicians={clinicians} onSaved={load} />
      <Keeping hospitalId={hospitalId} />
    </div>
  );
}

/** Pilot: booking by invitation only (20270115100000). */
function InviteOnly({ hospitalId, settings, onSaved }: { hospitalId: string; settings: TeleconsultSettings | null; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  // The column is missing until the pilot SQL is run (a saved row without it).
  const installed = settings === null || settings.invite_only !== undefined;
  const on = settings?.invite_only === true;
  async function toggle() {
    setBusy(true);
    try {
      await setInviteOnly(hospitalId, !on);
      toast.success(!on ? 'Booking is now by invitation only.' : 'Booking is open to everyone again.');
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2 text-sm" data-testid="tc-invite-only-setting">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold flex-1">Invitation only (pilot)</h2>
        {installed && (
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${on ? 'bg-teal-100 text-teal-900' : 'bg-gray-100 text-gray-700'}`} data-testid="tc-invite-only-state">{on ? 'On' : 'Off'}</span>
        )}
        {installed && (
          <button type="button" className={on ? btn : btnPrimary} disabled={busy} onClick={() => void toggle()} data-testid="tc-invite-only-toggle">
            {on ? 'Let everyone book' : 'Invitation only'}
          </button>
        )}
      </div>
      {installed
        ? <p className="text-gray-700">When on, only patients you invite (Invitations tab) can book; the booking page tells everyone else to call the clinic. Use it for the pilot with known follow-up patients.</p>
        : <p className="text-gray-700">Not set up on the server yet. An administrator must run {PILOT_MIGRATION_FILE} in Supabase.</p>}
    </section>
  );
}

/** What is deleted automatically, and when it last ran (owner's choice 23 Dec 2026; the lawyer has not confirmed it). */
function Keeping({ hospitalId }: { hospitalId: string }) {
  const [s, setS] = useState<RetentionStatus | null | undefined>(undefined);
  useEffect(() => { retentionStatus(hospitalId).then(setS, () => setS(null)); }, [hospitalId]);
  if (s === undefined) return null;
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2 text-sm" data-testid="tc-keeping">
      <h2 className="text-base font-semibold">What is deleted automatically</h2>
      {s === null ? (
        <p className="text-gray-700">Automatic deletion is not set up on the server yet. An administrator must run supabase/migrations/20270113100000_teleconsult_notify_retention.sql in Supabase.</p>
      ) : (
        <>
          <ul className="list-disc pl-5 space-y-1 text-gray-800">
            <li>Receipt pictures: {s.receipt_picture_days} days after the payment is decided. The payer, amount, date and bank reference are kept.</li>
            <li>Consultation transcripts: {s.transcript_days} days after the note is signed. The signed note stays in the record.</li>
            <li>Bookings that never became a visit (expired, cancelled, no-show, technical failure): {Math.round(s.unfinished_days / 365) === 1 ? 'one year' : `${s.unfinished_days} days`} after the booking time, with their receipts and history. Not while a refund is still owed.</li>
            <li>Patient invitations: one year after they were used, revoked or ran out.</li>
            <li>Completed visits are part of the medical record and are not deleted.</li>
          </ul>
          <p className="text-gray-600" data-testid="tc-keeping-last">
            {s.last_run_at
              ? `Last checked ${lagosDateTime(s.last_run_at)}: ${s.last_run?.receipt_pictures ?? 0} pictures, ${s.last_run?.transcripts ?? 0} transcripts and ${s.last_run?.bookings ?? 0} bookings deleted.`
              : 'Not checked yet.'}
            {' '}{s.nightly ? 'It runs every night.' : 'It runs regularly while a staff device is open, and catches up a little at a time.'}
          </p>
        </>
      )}
    </section>
  );
}

function SettingsForm({ hospitalId, settings, onSaved, notReady }: {
  hospitalId: string; settings: TeleconsultSettings | null; onSaved: () => Promise<void>;
  /** Items not ready (null while still checking). Opening with any of these needs a second tap. */
  notReady: ReadinessItem[] | null;
}) {
  const { settings: homeCare } = useSharedSettings(hospitalId);
  const [bank, setBank] = useState({ bankName: settings?.bank_name ?? '', accountName: settings?.account_name ?? '', accountNumber: settings?.account_number ?? '' });
  const [rules, setRules] = useState<Record<string, string>>(() => Object.fromEntries(RULES.map(r => [r.key, String(settings?.[r.col] ?? '')])));
  const [emergency, setEmergency] = useState(settings?.emergency_number ?? '112');
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const suggestion = homeCare?.accountNumber ? homeCare : null;
  const bankOk = bank.bankName.trim().length >= 2 && bank.accountName.trim().length >= 2 && /^\d{10}$/.test(bank.accountNumber.replace(/\s/g, ''));

  function askOpen() {
    if (notReady === null || notReady.length > 0) { setConfirmOpen(true); return; }
    void save(true);
  }

  async function save(enabled?: boolean) {
    setConfirmOpen(false);
    setBusy(true);
    try {
      const numeric = Object.fromEntries(Object.entries(rules).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
      const r = await saveSettings({ hospitalId, ...bank, ...numeric, emergencyNumber: emergency, ...(enabled === undefined ? {} : { enabled }) });
      toast.success(enabled === true ? (r.ready ? 'Online booking is open.' : 'Saved. Booking opens once a clinician has a fee and available times.') : enabled === false ? 'Online booking is closed.' : 'Saved.');
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold flex-1">Online booking</h2>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${settings?.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`} data-testid="tc-enabled">
          {settings?.enabled ? 'Open' : 'Closed'}
        </span>
        {settings?.enabled
          ? <button type="button" className={btn} disabled={busy} onClick={() => void save(false)} data-testid="tc-close">Close booking</button>
          : <button type="button" className={btnPrimary} disabled={busy || !bankOk} onClick={askOpen} data-testid="tc-open">Open booking</button>}
      </div>
      {confirmOpen && !settings?.enabled && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm" role="alertdialog" aria-labelledby="tc-open-warn-h" data-testid="tc-open-warning">
          <p id="tc-open-warn-h" className="font-semibold text-amber-900">
            {notReady === null ? 'The ready list is still being checked.' : `${notReady.length} ${notReady.length === 1 ? 'item is' : 'items are'} not ready yet.`} Open booking anyway?
          </p>
          {notReady && notReady.length > 0 && (
            <ul className="list-disc pl-5 text-amber-900">
              {notReady.map(i => <li key={i.id}>{i.label}{i.required ? '' : ' (recommended)'}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => setConfirmOpen(false)} data-testid="tc-open-cancel" autoFocus>Not yet</button>
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save(true)} data-testid="tc-open-anyway">Open anyway</button>
          </div>
        </div>
      )}
      <h3 className="text-sm font-semibold">Bank account patients pay into</h3>
      {suggestion && !bank.accountNumber && (
        <button type="button" className={btn} onClick={() => setBank({ bankName: suggestion.bankName ?? '', accountName: suggestion.accountName ?? '', accountNumber: suggestion.accountNumber ?? '' })}>
          Use the home-care account ({suggestion.bankName} {suggestion.accountNumber})
        </button>
      )}
      <div className="grid sm:grid-cols-3 gap-2">
        <label className="block text-sm font-medium">Bank<input className={input} value={bank.bankName} maxLength={80} onChange={e => setBank(b => ({ ...b, bankName: e.target.value }))} data-testid="tc-bank-name" /></label>
        <label className="block text-sm font-medium">Account name<input className={input} value={bank.accountName} maxLength={120} onChange={e => setBank(b => ({ ...b, accountName: e.target.value }))} data-testid="tc-account-name" /></label>
        <label className="block text-sm font-medium">Account number (10 digits)<input className={input} value={bank.accountNumber} inputMode="numeric" maxLength={12} onChange={e => setBank(b => ({ ...b, accountNumber: e.target.value }))} data-testid="tc-account-number" /></label>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Rules (defaults from the plan)</summary>
        <div className="mt-2 grid sm:grid-cols-2 gap-2">
          {RULES.map(r => (
            <label key={r.key} className="block text-sm font-medium">{r.label} <span className="font-normal text-gray-600">({r.unit})</span>
              <input className={input} inputMode="numeric" value={rules[r.key] ?? ''} onChange={e => setRules(x => ({ ...x, [r.key]: e.target.value.replace(/\D/g, '') }))} />
            </label>
          ))}
          <label className="block text-sm font-medium">Emergency number shown<input className={input} value={emergency} maxLength={20} onChange={e => setEmergency(e.target.value)} /></label>
        </div>
      </details>
      <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()} data-testid="tc-settings-save">Save</button>
      {settings?.updated_by_name && <p className="text-xs text-gray-500">Last changed by {settings.updated_by_name}.</p>}
    </section>
  );
}

function Clinicians({ hospitalId, clinicians, onSaved }: { hospitalId: string; clinicians: TeleconsultClinician[]; onSaved: () => Promise<void> }) {
  const users = useLiveQuery(() => db.users.toArray(), []) ?? [];
  const doctors = useMemo(() => users.filter(u => u.isActive && canTeleconsult(u.role, 'book') && u.role !== 'nurse' && u.role !== 'hospital_admin'), [users]);
  const [editing, setEditing] = useState<string>('');
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-clinicians-admin">
      <h2 className="text-base font-semibold">Clinicians</h2>
      {clinicians.length === 0 && <p className="text-sm text-gray-600">No clinician takes video consultations yet.</p>}
      <ul className="space-y-1">
        {clinicians.map(c => (
          <li key={c.user_id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="flex-1"><strong>{c.display_name}</strong>{c.title ? `, ${c.title}` : ''} · New {c.fee_new != null ? nairaAmount(c.fee_new) : 'not offered'} · Follow-up {c.fee_follow_up != null ? nairaAmount(c.fee_follow_up) : 'not offered'}{c.active ? '' : ' · not taking bookings'}</span>
            <button type="button" className={btn} onClick={() => setEditing(c.user_id)}>Edit</button>
          </li>
        ))}
      </ul>
      {editing
        ? <ClinicianForm hospitalId={hospitalId} existing={clinicians.find(c => c.user_id === editing) ?? null} userId={editing} doctors={doctors}
            onDone={async () => { setEditing(''); await onSaved(); }} onCancel={() => setEditing('')} />
        : <button type="button" className={btn} onClick={() => setEditing('new')} data-testid="tc-add-clinician">Add a clinician</button>}
    </section>
  );
}

function ClinicianForm({ hospitalId, existing, userId, doctors, onDone, onCancel }: {
  hospitalId: string; existing: TeleconsultClinician | null; userId: string;
  doctors: { id: string; firstName: string; lastName: string; role: string; licenseNumber?: string; specialization?: string }[];
  onDone: () => Promise<void>; onCancel: () => void;
}) {
  const [f, setF] = useState(() => ({
    userId: existing?.user_id ?? (userId === 'new' ? '' : userId),
    displayName: existing?.display_name ?? '', title: existing?.title ?? '', mdcnNumber: existing?.mdcn_number ?? '',
    feeNew: existing?.fee_new != null ? String(existing.fee_new) : '', feeFollowUp: existing?.fee_follow_up != null ? String(existing.fee_follow_up) : '',
    followsWeeklySessions: existing?.follows_weekly_sessions ?? true, active: existing?.active ?? true,
  }));
  const [busy, setBusy] = useState(false);
  const pick = (id: string) => {
    const u = doctors.find(d => d.id === id);
    setF(x => ({ ...x, userId: id, displayName: x.displayName || (u ? `Dr ${u.firstName} ${u.lastName}`.trim() : ''), mdcnNumber: x.mdcnNumber || u?.licenseNumber || '', title: x.title || u?.specialization || '' }));
  };
  const ok = f.userId && f.displayName.trim().length >= 2 && (f.feeNew !== '' || f.feeFollowUp !== '');
  async function save() {
    setBusy(true);
    try {
      await saveClinician({ hospitalId, ...f });
      toast.success('Clinician saved. Add their available times under Availability.');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 space-y-2" data-testid="tc-clinician-form">
      {!existing && (
        <label className="block text-sm font-medium">Staff account
          <select className={input} value={f.userId} onChange={e => pick(e.target.value)} data-testid="tc-clinician-user">
            <option value="">Choose…</option>
            {doctors.map(d => <option key={d.id} value={d.id}>{d.firstName} {d.lastName} ({d.role.replace(/_/g, ' ')})</option>)}
          </select>
        </label>
      )}
      <div className="grid sm:grid-cols-3 gap-2">
        <label className="block text-sm font-medium">Name shown to patients<input className={input} value={f.displayName} maxLength={120} onChange={e => setF(x => ({ ...x, displayName: e.target.value }))} data-testid="tc-clinician-name" /></label>
        <label className="block text-sm font-medium">Title (optional)<input className={input} value={f.title} maxLength={80} placeholder="Consultant plastic surgeon" onChange={e => setF(x => ({ ...x, title: e.target.value }))} /></label>
        <label className="block text-sm font-medium">MDCN registration number<input className={input} value={f.mdcnNumber} maxLength={40} onChange={e => setF(x => ({ ...x, mdcnNumber: e.target.value }))} data-testid="tc-clinician-mdcn" /></label>
        <label className="block text-sm font-medium">Fee, new consultation (₦; empty = not offered)<input className={input} inputMode="numeric" value={f.feeNew} onChange={e => setF(x => ({ ...x, feeNew: e.target.value.replace(/[^\d.]/g, '') }))} data-testid="tc-clinician-fee-new" /></label>
        <label className="block text-sm font-medium">Fee, follow-up (₦; empty = not offered)<input className={input} inputMode="numeric" value={f.feeFollowUp} onChange={e => setF(x => ({ ...x, feeFollowUp: e.target.value.replace(/[^\d.]/g, '') }))} data-testid="tc-clinician-fee-fu" /></label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.followsWeeklySessions} onChange={e => setF(x => ({ ...x, followsWeeklySessions: e.target.checked }))} /> Keep video times out of the weekly clinics, ward rounds and theatre</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.active} onChange={e => setF(x => ({ ...x, active: e.target.checked }))} /> Taking bookings</label>
      {!f.mdcnNumber && <p className="text-xs text-amber-800">Patients should see the doctor's MDCN registration. Add it before opening booking.</p>}
      <div className="flex gap-2">
        <button type="button" className={btn} onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className={btnPrimary} disabled={busy || !ok} onClick={() => void save()} data-testid="tc-clinician-save">Save clinician</button>
      </div>
    </div>
  );
}
