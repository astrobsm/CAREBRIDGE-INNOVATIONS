/**
 * Follow-up tracker (owner request 30 Dec 2026): every follow-up visit due
 * from a condition review or a discharge — missed, due today (or a few days
 * late) and due this week — with a ready WhatsApp message staff send
 * themselves. Nothing is sent automatically. DRAFT rules until the owner
 * confirms them (followUpTracker.ts).
 */
import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { MessageCircle } from 'lucide-react';
import { db } from '../../../database';
import { dueText, FOLLOW_UP_TRACKER_CONFIRMED, followUpItems, followUpMessage, GROUP_LABEL, type FollowUpGroup, type FollowUpItem } from '../followUpTracker';
import { loadFollowUpInputs } from '../followUpTrackerData';
import { rescheduleWhatsAppUrl } from '../reschedule';

export const FollowUpDraftBadge = () => (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="follow-up-tracker-draft">Draft rules</span>
);

const dayText = (due: string) => {
  const [y, m, d] = due.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
};

const GROUPS: FollowUpGroup[] = ['missed', 'today', 'week'];

const FollowUpTrackerPage: React.FC = () => {
  const data = useLiveQuery(async () => {
    const inputs = await loadFollowUpInputs().catch(() => ({ reviews: [], discharges: [], events: [] }));
    const items = followUpItems(inputs);
    const patients = await db.patients.bulkGet([...new Set(items.map(i => i.patientId))]);
    const hospitals = await db.hospitals.toArray().catch(() => []);
    return { items, patients: new Map(patients.filter(Boolean).map(p => [p!.id, p!])), hospitals: new Map(hospitals.map(h => [h.id, h.name])) };
  }, []);

  const byGroup = useMemo(() => {
    const m = new Map<FollowUpGroup, FollowUpItem[]>();
    for (const it of data?.items ?? []) m.set(it.group, [...(m.get(it.group) ?? []), it]);
    return m;
  }, [data]);

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-gray-900">Follow-up tracker{!FOLLOW_UP_TRACKER_CONFIRMED && <FollowUpDraftBadge />}</h1>
        <p className="text-sm text-gray-600">
          Follow-up visits from condition reviews and discharges. A visit counts as attended when the patient is seen again from 3 days before it is due.
          Missed: more than 3 days late. Messages open in WhatsApp for you to send; nothing is sent automatically.
        </p>
      </header>

      {data === undefined && <p className="text-sm text-gray-500">Loading…</p>}
      {data && !data.items.length && <p className="text-sm text-gray-600">No follow-up visits missed or due this week.</p>}

      {GROUPS.map(g => {
        const list = byGroup.get(g) ?? [];
        if (!list.length) return null;
        return (
          <section key={g} aria-label={GROUP_LABEL[g]} className="space-y-2">
            <h2 className={`text-sm font-semibold ${g === 'missed' ? 'text-red-800' : g === 'today' ? 'text-amber-800' : 'text-gray-800'}`}>
              {GROUP_LABEL[g]} · {list.length}
            </h2>
            <ul className="space-y-2">
              {list.map(it => {
                const p = data!.patients.get(it.patientId);
                const name = [p?.firstName, p?.lastName].filter(Boolean).join(' ') || 'Patient';
                const phone = p?.phone || p?.alternatePhone || '';
                const place = p?.registeredHospitalId ? data!.hospitals.get(p.registeredHospitalId) : undefined;
                const text = followUpMessage({ firstName: p?.firstName, item: it, place });
                return (
                  <li key={it.key} data-testid={`follow-up-${it.group}`}
                    className={`rounded-xl border p-3 flex flex-wrap items-start justify-between gap-2 ${it.group === 'missed' ? 'border-red-300 bg-red-50/40' : it.group === 'today' ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200'}`}>
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900">
                        <Link to={`/patients/${encodeURIComponent(it.patientId)}`} className="underline">{name}</Link>
                        {p?.hospitalNumber ? <span className="font-normal text-gray-500"> · {p.hospitalNumber}</span> : null}
                      </p>
                      <p className="text-sm text-gray-800">{it.what}: {it.purpose}</p>
                      <p className="text-xs text-gray-600">
                        Due {dayText(it.due)} · {dueText(it)}{it.booked ? ' · booked in the diary' : ''}{it.toConfirm ? ' · conditional visit: confirm it is still wanted' : ''}
                      </p>
                    </div>
                    {phone ? (
                      <a href={rescheduleWhatsAppUrl(phone, text)} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-green-600 px-3 py-1.5 text-sm font-medium text-green-800 hover:bg-green-50"
                        data-testid="follow-up-whatsapp">
                        <MessageCircle size={16} aria-hidden="true" />WhatsApp {it.group === 'missed' ? 'message' : 'reminder'} (you send it)
                      </a>
                    ) : (
                      <span className="text-xs text-gray-500">No phone number recorded</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

export default FollowUpTrackerPage;
