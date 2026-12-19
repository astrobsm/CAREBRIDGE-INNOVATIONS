/**
 * In the visit links sheet: the lab team's links (owner's choice, 19 Dec
 * 2026). Each lab person has their own link and PIN for this patient: they
 * see the samples due, mark "sample collected" and enter the results, which
 * go straight to the Laboratory page. A team member with the lab role is
 * offered first; anyone else can be typed. A new link for the same person
 * replaces their old one.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, MessageCircle } from 'lucide-react';
import { AsyncButton } from '../../../components/motion';
import { copyText } from '../../review-share/components/ShareForReviewSheet';
import { whatsappNumber } from '../../patients/patientTimeline';
import { activeMembers } from '../fees';
import { explainError } from '../homeCareService';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment, type HomeCareSettings } from '../types';
import { pinText, whatsAppUrl } from '../whatsapp';
import { btn, btnPrimary, Text } from '../components/ui';
import { patientName, type PatientBasics } from '../documents';
import { scheduleOf } from './labSchedule';
import { createLabLink, labLinkState, listLabLinks, revokeLabLink, type CreatedLabLink, type LabLinkRow } from './labLinkService';
import { MAX_OPEN_LAB_LINKS } from './labLinkTypes';
import { labLinkText } from './labLinkMessages';


const STATE: Record<ReturnType<typeof labLinkState>, string> = { active: 'Open', locked: 'Locked (wrong PINs)', expired: 'Expired', revoked: 'Withdrawn', replaced: 'Replaced' };

export default function LabLinksSection({ e, patient, settings, actor, online }: {
  e: HomeCareEnrolment; patient: PatientBasics; settings: HomeCareSettings; actor: { id: string; name: string }; online: boolean;
}) {
  const team = activeMembers(e.team);
  const labTeam = [...team.filter(m => m.role === 'phlebotomist'), ...team.filter(m => m.role !== 'phlebotomist')];
  const [memberKey, setMemberKey] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [links, setLinks] = useState<LabLinkRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<(CreatedLabLink & { text: string; phone: string | null; forName: string }) | null>(null);
  const idRef = useRef(e.id);
  idRef.current = e.id;
  const refresh = useCallback(async () => {
    try { setLinks(await listLabLinks(idRef.current)); } catch (err) { toast.error(explainError(err).message); }
  }, []);
  useEffect(() => { if (online) void refresh(); }, [online, refresh]);

  const pick = (id: string) => {
    setMemberKey(id);
    const m = team.find(x => x.id === id);
    setName(m?.name ?? ''); setPhone(m?.phone ?? '');
  };
  const open = links.filter(l => labLinkState(l) === 'active');
  const live = memberKey ? open.find(l => l.member_key === memberKey) : undefined;
  const scheduled = scheduleOf(e).length;
  const make = async () => {
    setBusy(true);
    try {
      const c = await createLabLink({ enrolment: e, patient, settings, lab: { name, phone, memberKey: memberKey || undefined }, sharedBy: actor });
      const text = labLinkText(c.link, { labName: name, patientName: patientName(patient), practiceName: settings.practiceName, coordinatorName: e.coordinatorName, expiresAt: c.expiresAt });
      setMade({ ...c, text, phone: whatsappNumber(phone), forName: name.trim() });
      setMemberKey(''); setName(''); setPhone('');
      void refresh();
    } catch (err) { toast.error(explainError(err).message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2" data-testid="hc-lab-links">
      <h3 className="font-semibold">Lab links (samples and results)</h3>
      <p className="text-sm text-gray-600">Each lab person gets their own link and PIN: they see this patient's samples due, mark each sample collected (time and place) and enter the results, which go straight to the Laboratory page and the trend charts.</p>
      {scheduled === 0 && <p className="text-xs text-amber-800">No lab tests are scheduled in the plan yet (Management plan → Lab tests and swabs).</p>}
      {labTeam.length > 0 && (
        <label className="block text-sm"><span className="font-medium">Team member</span>
          <select className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" value={memberKey} onChange={ev => pick(ev.target.value)} aria-label="Team member for the lab link" data-testid="hc-lab-member">
            <option value="">Someone else (type the name)</option>
            {labTeam.map(m => <option key={m.id} value={m.id}>{m.name || 'Unnamed'} — {TEAM_ROLE_LABEL[m.role]}</option>)}
          </select>
        </label>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Text label="Lab person's name" value={name} onChange={v => { setName(v); }} />
        <Text label="Their WhatsApp number" value={phone} onChange={setPhone} inputMode="tel" />
      </div>
      {live && <p className="text-xs text-teal-800">{live.lab_name} already has a link: opened {live.access_count}× · {live.entry_count} entr{live.entry_count === 1 ? 'y' : 'ies'}. A new one replaces it.</p>}
      {!live && open.length >= MAX_OPEN_LAB_LINKS && <p className="text-xs text-amber-800">{MAX_OPEN_LAB_LINKS} lab links are open: withdraw one before making another.</p>}
      <AsyncButton type="button" className={live ? btn : btnPrimary} busy={busy} disabled={!online || busy || e.status !== 'active' || !name.trim() || (!live && open.length >= MAX_OPEN_LAB_LINKS)} onClick={() => void make()} workingLabel="Making…" data-testid="hc-lab-make">
        {!name.trim() ? 'Choose or write the lab person first' : live ? `Send ${name.trim()} a new lab link (replaces theirs)` : `Make a lab link and PIN for ${name.trim()}`}
      </AsyncButton>
      {made && (
        <div className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="hc-lab-made">
          <p className="font-semibold">Lab link for {made.forName} — the PIN is shown only now</p>
          <p className="font-mono text-3xl tracking-[0.4em] text-center">{made.pin}</p>
          <p className="text-xs break-all">{made.link}</p>
          <div className="flex flex-wrap gap-2">
            <a className={btnPrimary + ' inline-flex items-center gap-1'} href={whatsAppUrl(made.text, made.phone)} target="_blank" rel="noreferrer"><MessageCircle size={16} />Send link on WhatsApp</a>
            <button type="button" className={btn} onClick={async () => toast[(await copyText(made.link)) ? 'success' : 'error']('Link copied')}><Copy size={16} className="inline" /> Copy</button>
            <a className={btn + ' inline-flex items-center'} href={whatsAppUrl(pinText(made.pin, 'home-care lab'), made.phone)} target="_blank" rel="noreferrer">Send PIN separately</a>
          </div>
          <button type="button" className={btn} onClick={() => setMade(null)}>Done</button>
        </div>
      )}
      {links.length > 0 && (
        <div className="space-y-1">
          {links.map(l => (
            <div key={l.id} className="flex items-center justify-between gap-2 text-sm text-gray-700">
              <span>{l.lab_name}{l.lab_phone ? ` (${l.lab_phone})` : ''} · {new Date(l.created_at).toLocaleDateString('en-GB')} · {STATE[labLinkState(l)]} · {l.entry_count} entr{l.entry_count === 1 ? 'y' : 'ies'}</span>
              {(labLinkState(l) === 'active' || labLinkState(l) === 'locked') && (
                <button type="button" className={btn} onClick={async () => { try { await revokeLabLink(l.id); toast.success('Link withdrawn'); void refresh(); } catch (err) { toast.error(explainError(err).message); } }}>Withdraw</button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
