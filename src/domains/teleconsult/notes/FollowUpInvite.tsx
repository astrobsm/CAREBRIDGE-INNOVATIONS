/**
 * After signing: invite the patient back for a follow-up by video
 * (20270118200000_teleconsult_followup.sql).
 *
 * The server makes a pilot invitation from the booking itself (phone, name,
 * patient record, the same doctor), marked as a follow-up with a suggested
 * date. The link is shown once; staff send it themselves (WhatsApp or copy).
 * Nothing is sent automatically. Practice bookings never make one.
 */

import { useState } from 'react';
import toast from 'react-hot-toast';
import { CalendarPlus, Copy, MessageCircle } from 'lucide-react';
import { followUpInviteMessage, waLink } from '../content/messages';
import { teleconsultInviteLink } from '../route';
import { lagosDateTime, lagosDayLong } from '../timezone';
import { explainTeleconsultError, followUpInvite, followUpRefusal, type FollowUpInviteResult } from '../teleconsultService';
import type { TeleconsultBooking } from '../types';
import { weeksWords, type FollowUpWeeks } from './noteModel';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnTeal = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5';

type Made = Extract<FollowUpInviteResult, { ok: true }>;

/** A practice (rehearsal) booking: never a real invitation. */
export const isPracticeBooking = (b: TeleconsultBooking) => (b as { is_rehearsal?: boolean }).is_rehearsal === true;

/** The message staff send, with the link. */
export function followUpText(m: Made, origin: string): { link: string; text: string } {
  const link = teleconsultInviteLink(origin, m.token);
  const text = followUpInviteMessage({
    patientName: m.patient_name, clinicianName: m.clinician_name, link,
    aroundText: lagosDayLong(m.around), untilText: lagosDateTime(m.expires_at),
  });
  return { link, text };
}

export default function FollowUpInvite({ booking, weeks }: { booking: TeleconsultBooking; weeks: FollowUpWeeks }) {
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [message, setMessage] = useState('');

  if (isPracticeBooking(booking)) {
    return <p className="text-sm text-gray-700" data-testid="tc-followup-practice">Practice booking: no follow-up invitation is made.</p>;
  }

  async function make() {
    setBusy(true);
    setMessage('');
    try {
      const r = await followUpInvite(booking.id, weeks);
      if (r.ok) setMade(r);
      else setMessage(followUpRefusal(r));
    } catch (e) {
      setMessage(explainTeleconsultError(e).message);
    } finally {
      setBusy(false);
    }
  }

  if (made) {
    const { link, text } = followUpText(made, window.location.origin);
    const wa = waLink(made.phone, text);
    const copy = async () => {
      try { await navigator.clipboard.writeText(text); toast.success('Copied.'); } catch { toast.error('Could not copy. Select the link and copy it.'); }
    };
    return (
      <section className="rounded-lg border-2 border-teal-500 bg-teal-50 p-2.5 space-y-2" data-testid="tc-followup-made">
        <h3 className="text-sm font-semibold">Follow-up invitation ready for {made.phone}</h3>
        <p className="text-sm text-amber-900 font-medium">This link is shown only now. Send or copy it before you leave this page.</p>
        <p className="break-all rounded-lg bg-white p-2 font-mono text-xs" data-testid="tc-followup-link">{link}</p>
        <p className="text-xs text-gray-700">Suggested: around {lagosDayLong(made.around)}. Works once, for this number, until {lagosDateTime(made.expires_at)}.</p>
        <div className="flex flex-wrap gap-2">
          {wa && (
            <a className={btnTeal} href={wa} target="_blank" rel="noopener noreferrer" data-testid="tc-followup-wa">
              <MessageCircle size={16} aria-hidden="true" /> WhatsApp (you send it)
            </a>
          )}
          <button type="button" className={btn} onClick={() => void copy()} data-testid="tc-followup-copy"><Copy size={16} aria-hidden="true" /> Copy message</button>
        </div>
      </section>
    );
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 space-y-2" data-testid="tc-followup">
      <p className="text-sm">Follow-up by video in about {weeksWords(weeks)}. Make an invitation link for {booking.patient_name} to book it; you send it yourself.</p>
      {message && <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm" role="alert" data-testid="tc-followup-message">{message}</p>}
      <button type="button" className={btnTeal} onClick={() => void make()} disabled={busy} data-testid="tc-followup-invite">
        <CalendarPlus size={16} aria-hidden="true" /> {busy ? 'Making the link…' : 'Invite for follow-up'}
      </button>
    </div>
  );
}
