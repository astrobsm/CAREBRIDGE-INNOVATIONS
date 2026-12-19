/**
 * Send each team member their visit-log link (once care has started), see
 * the links sent and withdraw one. The link and the PIN are shown once; the
 * WhatsApp message carries the link only, the PIN goes separately. A new
 * link for the same member replaces the earlier one.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, MessageCircle, RefreshCw } from 'lucide-react';
import { AsyncButton, Sheet } from '../../../../components/motion';
import { copyText, useOnline } from '../../../review-share/components/ShareForReviewSheet';
import { whatsappNumber } from '../../../patients/patientTimeline';
import { activeMembers } from '../../fees';
import { patientName, type PatientBasics } from '../../documents';
import type { Actor } from '../../model';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment, type HomeCareSettings } from '../../types';
import { pinText, whatsAppUrl } from '../../whatsapp';
import { btn, btnPrimary } from '../../components/ui';
import { visitLinkText } from '../dutyMessages';
import { readPattern } from '../schedule';
import { createVisitLink, listVisitLinks, revokeVisitLink, visitLinkState, type CreatedVisitLink, type VisitLinkRow } from '../visitService';
import { explainError } from '../../homeCareService';
import { memberTasks } from '../../careTasks';
import FamilyLinkSection from '../../family/FamilyLinkSection';
import LabLinksSection from '../../labs/LabLinksSection';

const STATE: Record<ReturnType<typeof visitLinkState>, string> = {
  active: 'Open', locked: 'Locked (wrong PINs)', expired: 'Expired', revoked: 'Withdrawn', replaced: 'Replaced',
};

export default function VisitLinksSheet({ open, onClose, e, patient, settings, actor }: {
  open: boolean; onClose: () => void; e: HomeCareEnrolment; patient: PatientBasics; settings: HomeCareSettings; actor: Actor & { name: string };
}) {
  const online = useOnline();
  const [links, setLinks] = useState<VisitLinkRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [made, setMade] = useState<(CreatedVisitLink & { text: string; phone: string | null; name: string }) | null>(null);
  const idRef = useRef(e.id);
  idRef.current = e.id;

  const refresh = useCallback(async () => {
    try { setLinks(await listVisitLinks(idRef.current)); } catch (err) { toast.error(explainError(err).message); }
  }, []);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => { if (open && online) void refreshRef.current(); }, [open, online]);

  const members = activeMembers(e.team);
  const make = async (memberId: string) => {
    const m = e.team.find(x => x.id === memberId);
    if (!m) return;
    setBusy(memberId);
    try {
      const c = await createVisitLink({ enrolment: e, member: m, patient, settings, sharedBy: { id: actor.id, name: actor.name } });
      const text = visitLinkText(c.link, { memberName: m.name, roleLabel: TEAM_ROLE_LABEL[m.role], patientName: patientName(patient), practiceName: settings.practiceName, coordinatorName: e.coordinatorName, expiresAt: c.expiresAt });
      setMade({ ...c, text, phone: whatsappNumber(m.phone), name: m.name || TEAM_ROLE_LABEL[m.role] });
      void refresh();
    } catch (err) { toast.error(explainError(err).message); } finally { setBusy(null); }
  };

  return (
    <Sheet open={open} onClose={() => { setMade(null); onClose(); }} label="Visit links" size="lg">
      <div className="p-4 space-y-4" data-testid="hc-visit-links">
        <h2 className="text-lg font-bold">Visit links for the team</h2>
        <p className="text-sm text-gray-600">Each member records every visit on their own link: arrival and leaving with GPS and time, the services given, vital signs, red flags and the family's confirmation.</p>
        {!online && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">Links need an internet connection.</p>}
        {e.status !== 'active' && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">Visit links are sent once care has started.</p>}
        {!e.address.gps && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">The home's GPS is not recorded (Home and access → Use my location at the house): visits cannot be checked against it.</p>}

        {made && (
          <div className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="hc-visit-made">
            <p className="font-semibold">Visit link for {made.name} — the PIN is shown only now</p>
            <p className="font-mono text-3xl tracking-[0.4em] text-center">{made.pin}</p>
            <p className="text-xs break-all">{made.link}</p>
            <div className="flex flex-wrap gap-2">
              <a className={btnPrimary + ' inline-flex items-center gap-1'} href={whatsAppUrl(made.text, made.phone)} target="_blank" rel="noreferrer"><MessageCircle size={16} />Send link on WhatsApp</a>
              <button type="button" className={btn} onClick={async () => toast[(await copyText(made.link)) ? 'success' : 'error']('Link copied')}><Copy size={16} className="inline" /> Copy</button>
              <a className={btn + ' inline-flex items-center'} href={whatsAppUrl(pinText(made.pin, 'home-care visit'), made.phone)} target="_blank" rel="noreferrer">Send PIN separately</a>
            </div>
            <p className="text-xs">Valid until {made.expiresAt.toLocaleDateString('en-GB')} (the end of care plus a week, at most 120 days).</p>
            <button type="button" className={btn} onClick={() => setMade(null)}>Done</button>
          </div>
        )}

        <ul className="space-y-2">
          {members.map(m => {
            const live = links.find(l => l.member_key === m.id && visitLinkState(l) === 'active');
            return (
              <li key={m.id} className="rounded-lg border border-gray-200 p-3 space-y-1">
                <p className="font-medium">{m.name || 'Unnamed'} — {TEAM_ROLE_LABEL[m.role]}</p>
                <p className="text-xs text-gray-600">Read as: {readPattern(m.visitPattern, m.visitsPerWeek).readAs}</p>
                {live && e.plan?.careTasksChangedAt && memberTasks(e, m).length > 0 && Date.parse(live.created_at) < Date.parse(e.plan.careTasksChangedAt) && (
                  <p className="text-xs text-amber-800" data-testid="hc-visit-link-stale">The care tasks changed after this link was made: send a new link so the checklist and steps show them.</p>
                )}
                {live && <p className="text-xs text-teal-800">Link open · opened {live.access_count}× · {live.visit_count} visit(s) · until {new Date(live.expires_at).toLocaleDateString('en-GB')}</p>}
                <AsyncButton type="button" className={live ? btn : btnPrimary} busy={busy === m.id} disabled={!online || !!busy || e.status !== 'active'} onClick={() => void make(m.id)} workingLabel="Making…">
                  {live ? 'Send a new link (replaces the old one)' : 'Make visit link and PIN'}
                </AsyncButton>
              </li>
            );
          })}
          {members.length === 0 && <li className="text-sm text-gray-600">No team members yet.</li>}
        </ul>

        <div className="border-t pt-3">
          <FamilyLinkSection e={e} patient={patient} settings={settings} actor={{ id: actor.id, name: actor.name }} online={online} />
        </div>

        <div className="border-t pt-3">
          <LabLinksSection e={e} patient={patient} settings={settings} actor={{ id: actor.id, name: actor.name }} online={online} />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between"><p className="font-semibold">Links sent</p>
            <button type="button" className={btn} onClick={() => void refresh()} aria-label="Refresh"><RefreshCw size={16} /></button></div>
          {links.map(l => (
            <div key={l.id} className="flex items-center justify-between gap-2 text-sm text-gray-700">
              <span>{l.member_name || 'Member'} · {new Date(l.created_at).toLocaleDateString('en-GB')} · {STATE[visitLinkState(l)]} · {l.visit_count} visit(s)</span>
              {(visitLinkState(l) === 'active' || visitLinkState(l) === 'locked') && (
                <button type="button" className={btn} onClick={async () => { try { await revokeVisitLink(l.id); toast.success('Link withdrawn'); void refresh(); } catch (err) { toast.error(explainError(err).message); } }}>Withdraw</button>
              )}
            </div>
          ))}
          {links.length === 0 && <p className="text-sm text-gray-600">None yet.</p>}
        </div>
      </div>
    </Sheet>
  );
}
