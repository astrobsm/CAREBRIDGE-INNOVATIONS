/**
 * Pilot invitations (20270115100000_teleconsult_pilot_invites.sql).
 *
 * Staff who may book invite one patient's mobile number. The server returns
 * the link's token once; staff send the link themselves (WhatsApp or copy):
 * the app never sends anything. An invitation works once, for that phone
 * number, for 14 days, and can be revoked. With "Invitation only" on in
 * Settings, nobody can book without one.
 */

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, MailPlus, MessageCircle, X } from 'lucide-react';
import { PatientSelector } from '../../../components/patient';
import type { Patient } from '../../../types';
import { inviteMessage, waLink } from '../content/messages';
import { teleconsultInviteLink } from '../route';
import { lagosDateTime, lagosDayLong } from '../timezone';
import {
  INVITE_DAYS, createInvite, getSettings, invitePhoneOk, listClinicians, listInvites, revokeInvite,
  type InviteStatus, type TeleInvite,
} from '../teleconsultService';
import type { TeleconsultClinician } from '../types';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50';
const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50';
const input = 'w-full min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 text-base';

export const INVITE_STATUS_LABEL: Record<InviteStatus, string> = {
  open: 'Not used yet', used: 'Booked', expired: 'Ran out', revoked: 'Revoked',
};
const STATUS_CLASS: Record<InviteStatus, string> = {
  open: 'bg-sky-100 text-sky-900', used: 'bg-emerald-100 text-emerald-800', expired: 'bg-gray-100 text-gray-700', revoked: 'bg-red-100 text-red-800',
};

interface Made { token: string; phone: string; patientName: string; clinicianName: string | null; expiresAt: string }

export default function InvitesPanel({ hospitalId }: { hospitalId: string }) {
  const [items, setItems] = useState<TeleInvite[] | null>(null);
  const [clinicians, setClinicians] = useState<TeleconsultClinician[]>([]);
  const [inviteOnly, setInviteOnly] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [made, setMade] = useState<Made | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const [list, cl, s] = await Promise.all([listInvites(hospitalId), listClinicians(hospitalId), getSettings(hospitalId)]);
      setItems(list); setClinicians(cl.filter(c => c.active)); setInviteOnly(s?.invite_only === true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [hospitalId]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-invites-error">{error}</p>;
  if (items === null) return <p className="text-sm text-gray-600" role="status">Loading…</p>;

  return (
    <div className="space-y-4" data-testid="tc-invites">
      <p className={`rounded-lg border p-3 text-sm ${inviteOnly ? 'border-teal-300 bg-teal-50' : 'border-gray-200 bg-gray-50'}`} data-testid="tc-invites-mode">
        {inviteOnly
          ? 'Booking is by invitation only: patients can book only from a link you send them.'
          : 'Booking is open to everyone. An invitation still fills in the doctor and the name for the patient. A hospital admin can make booking invitation-only in Settings.'}
      </p>
      {made ? <MadeCard made={made} onDone={() => setMade(null)} /> : (
        <InviteForm hospitalId={hospitalId} clinicians={clinicians}
          onMade={async m => { setMade(m); await load(); }} />
      )}
      <InviteList items={items} onChanged={load} />
    </div>
  );
}

function InviteForm({ hospitalId, clinicians, onMade }: { hospitalId: string; clinicians: TeleconsultClinician[]; onMade: (m: Made) => Promise<void> }) {
  const [patientId, setPatientId] = useState<string | undefined>(undefined);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [clinicianId, setClinicianId] = useState('');
  const [busy, setBusy] = useState(false);
  const phoneOk = invitePhoneOk(phone);

  const pick = (id: string | undefined, p?: Patient) => {
    setPatientId(id);
    if (p) {
      if (!phone && p.phone) setPhone(p.phone);
      if (!name) setName(`${p.firstName ?? ''} ${p.lastName ?? ''}`.trim());
    }
  };

  async function make() {
    setBusy(true);
    try {
      const r = await createInvite({ hospitalId, phone, patientName: name, patientId, clinicianId: clinicianId || undefined });
      const c = clinicians.find(x => x.user_id === clinicianId);
      await onMade({ token: r.token, phone: phone.trim(), patientName: name.trim(), clinicianName: c?.display_name ?? null, expiresAt: r.expires_at });
      setPhone(''); setName(''); setPatientId(undefined); setClinicianId('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-invite-form">
      <h2 className="flex items-center gap-2 text-base font-semibold"><MailPlus size={18} aria-hidden="true" /> Invite a patient</h2>
      <p className="text-sm text-gray-600">The link works once, for this phone number, for {INVITE_DAYS} days. You send it yourself.</p>
      <PatientSelector value={patientId} onChange={pick} label="Patient record (optional: the booking is matched to it)" showAddNew={false} />
      <div className="grid sm:grid-cols-2 gap-2">
        <label className="block text-sm font-medium">Patient's mobile number<span className="text-red-700"> *</span>
          <input className={input} type="tel" inputMode="tel" maxLength={20} value={phone} onChange={e => setPhone(e.target.value)} placeholder="0803 123 4567" data-testid="tc-invite-phone" />
        </label>
        <label className="block text-sm font-medium">Name (optional: filled in for the patient)
          <input className={input} maxLength={120} value={name} onChange={e => setName(e.target.value)} data-testid="tc-invite-name" />
        </label>
        <label className="block text-sm font-medium sm:col-span-2">Doctor (optional: chosen for the patient)
          <select className={input} value={clinicianId} onChange={e => setClinicianId(e.target.value)} data-testid="tc-invite-clinician">
            <option value="">The patient chooses</option>
            {clinicians.map(c => <option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}
          </select>
        </label>
      </div>
      {phone && !phoneOk && <p className="text-xs text-amber-800">Enter a Nigerian mobile number, for example 0803 123 4567.</p>}
      <button type="button" className={btnPrimary} disabled={busy || !phoneOk || (name.trim().length === 1)} onClick={() => void make()} data-testid="tc-invite-create">
        {busy ? 'Making the link…' : 'Make the invitation link'}
      </button>
    </section>
  );
}

function MadeCard({ made, onDone }: { made: Made; onDone: () => void }) {
  const link = teleconsultInviteLink(window.location.origin, made.token);
  const text = inviteMessage({ patientName: made.patientName, clinicianName: made.clinicianName, link, days: INVITE_DAYS });
  const wa = waLink(made.phone, text);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast.success('Copied.'); } catch { toast.error('Could not copy. Select the link and copy it.'); }
  };
  return (
    <section className="rounded-xl border-2 border-teal-500 bg-teal-50 p-3 space-y-2" data-testid="tc-invite-made">
      <h2 className="text-base font-semibold">Invitation ready for {made.phone}</h2>
      <p className="text-sm text-amber-900 font-medium">This link is shown only now. Send or copy it before you close this box.</p>
      <p className="break-all rounded-lg bg-white p-2 font-mono text-xs" data-testid="tc-invite-link">{link}</p>
      <p className="text-xs text-gray-600">Works until {lagosDateTime(made.expiresAt)}.</p>
      <div className="flex flex-wrap gap-2">
        {wa && (
          <a className={`${btnPrimary} inline-flex items-center gap-1.5`} href={wa} target="_blank" rel="noopener noreferrer" data-testid="tc-invite-wa">
            <MessageCircle size={16} aria-hidden="true" /> WhatsApp (you send it)
          </a>
        )}
        <button type="button" className={`${btn} inline-flex items-center gap-1.5`} onClick={() => void copy()} data-testid="tc-invite-copy"><Copy size={16} aria-hidden="true" /> Copy message</button>
        <button type="button" className={btn} onClick={onDone} data-testid="tc-invite-done">Done</button>
      </div>
    </section>
  );
}

function InviteList({ items, onChanged }: { items: TeleInvite[]; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState('');
  async function revoke(i: TeleInvite) {
    if (!window.confirm(`Revoke the invitation for ${i.phone}? The link will stop working.`)) return;
    setBusy(i.id);
    try {
      const r = await revokeInvite(i.id);
      if (r.ok) toast.success('Invitation revoked.');
      else toast.error('It has been used already: the patient has booked.');
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-invite-list">
      <h2 className="text-base font-semibold">Invitations</h2>
      {items.length === 0 && <p className="text-sm text-gray-600">No invitations in the last 90 days.</p>}
      <ul className="divide-y divide-gray-100">
        {items.map(i => (
          <li key={i.id} className="py-2 text-sm space-y-1" data-testid="tc-invite-item">
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[i.status]}`} data-testid="tc-invite-status">{INVITE_STATUS_LABEL[i.status]}</span>
              <span className="flex-1" />
              {i.status === 'open' && (
                <button type="button" className={`${btn} inline-flex items-center gap-1`} disabled={busy === i.id} onClick={() => void revoke(i)} data-testid="tc-invite-revoke">
                  <X size={14} aria-hidden="true" /> Revoke
                </button>
              )}
            </div>
            <div className="min-w-0 break-words">
              <span className="font-medium">{i.patient_name || 'No name'}</span> · {i.phone}
              {i.clinician_name && <> · {i.clinician_name}</>}
              {i.from_booking_id && (
                <span className="block text-xs font-medium text-teal-800" data-testid="tc-invite-followup">
                  Follow-up of {i.from_reference || 'a booking'}{i.around ? `, suggested around ${lagosDayLong(i.around)}` : ''}
                </span>
              )}
              <span className="block text-xs text-gray-600">
                By {i.created_by_name || 'staff'}, {lagosDateTime(i.created_at)}
                {i.status === 'open' && <> · works until {lagosDateTime(i.expires_at)}</>}
                {i.status === 'used' && i.booking_reference && <> · booking {i.booking_reference}</>}
                {i.status === 'revoked' && <> · revoked{i.revoked_by_name ? ` by ${i.revoked_by_name}` : ''}</>}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
