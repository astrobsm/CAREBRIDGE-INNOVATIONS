/**
 * In the visit links sheet: the caregivers' links. Shows the tasks the plan
 * gives the family, makes a link and PIN for one person (shown once; the
 * WhatsApp message carries the link only, the PIN goes separately), lists the
 * links sent and lets one be withdrawn. Each caregiver or family member has
 * their own link (owner's choice, 19 Dec 2026): a new link replaces only the
 * same person's old one (same phone, or the same name with no phone).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, MessageCircle } from 'lucide-react';
import { AsyncButton } from '../../../components/motion';
import { copyText } from '../../review-share/components/ShareForReviewSheet';
import { whatsappNumber } from '../../patients/patientTimeline';
import { familyLinkTasks, hivHomeMedicines, taskLine } from '../careTasks';
import { patientName, type PatientBasics } from '../documents';
import { explainError } from '../homeCareService';
import type { HomeCareEnrolment, HomeCareSettings } from '../types';
import { pinText, whatsAppUrl } from '../whatsapp';
import { btn, btnPrimary, Text } from '../components/ui';
import { createFamilyLink, familyLinkState, listFamilyLinks, MAX_OPEN_FAMILY_LINKS, revokeFamilyLink, samePerson, type CreatedFamilyLink, type FamilyLinkRow } from './familyService';
import { familyLinkText } from './familyMessages';

const STATE: Record<ReturnType<typeof familyLinkState>, string> = { active: 'Open', locked: 'Locked (wrong PINs)', expired: 'Expired', revoked: 'Withdrawn', replaced: 'Replaced' };

export default function FamilyLinkSection({ e, patient, settings, actor, online }: {
  e: HomeCareEnrolment; patient: PatientBasics; settings: HomeCareSettings; actor: { id: string; name: string }; online: boolean;
}) {
  const contacts = (e.plan?.emergencyContacts ?? []).filter(c => c.name?.trim());
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [links, setLinks] = useState<FamilyLinkRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<(CreatedFamilyLink & { text: string; phone: string | null; forName: string }) | null>(null);
  const tasks = familyLinkTasks(e);
  const hivLeftOff = hivHomeMedicines(e).length;
  const idRef = useRef(e.id);
  idRef.current = e.id;
  const refresh = useCallback(async () => {
    try { setLinks(await listFamilyLinks(idRef.current)); } catch (err) { toast.error(explainError(err).message); }
  }, []);
  useEffect(() => { if (online) void refresh(); }, [online, refresh]);

  const open = links.filter(l => familyLinkState(l) === 'active');
  const live = open.find(l => samePerson({ name: l.family_name, phone: l.family_phone }, { name, phone }));
  const changedAt = e.plan?.careTasksChangedAt ? Date.parse(e.plan.careTasksChangedAt) : null;
  const isStale = (l: FamilyLinkRow) => changedAt != null && Date.parse(l.created_at) < changedAt;
  const stale = open.some(isStale);
  const full = !live && open.length >= MAX_OPEN_FAMILY_LINKS;
  const make = async () => {
    setBusy(true);
    try {
      const c = await createFamilyLink({ enrolment: e, patient, settings, family: { name, phone }, sharedBy: actor });
      const text = familyLinkText(c.link, { familyName: name, patientName: patientName(patient), practiceName: settings.practiceName, coordinatorName: e.coordinatorName, expiresAt: c.expiresAt });
      setMade({ ...c, text, phone: whatsappNumber(phone), forName: name.trim() });
      setName(''); setPhone('');
      void refresh();
    } catch (err) { toast.error(explainError(err).message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2" data-testid="hc-family-link">
      <h3 className="font-semibold">Caregiver links (family and carers)</h3>
      {tasks.length === 0
        ? <p className="text-sm text-gray-600">Nothing is given to the family in the plan yet (Management plan: a care task, medicine or exercise done by the family).</p>
        : (
          <>
            <p className="text-sm text-gray-600">Each caregiver or family member gets their own link and PIN, and ticks off the tasks with the time and their name. Their tasks:</p>
            <ul className="text-sm list-disc pl-5">{tasks.map(t => <li key={t.id}>{taskLine(t)}</li>)}</ul>
            {hivLeftOff > 0 && <p className="text-xs text-amber-800" data-testid="hc-family-hiv-off">{hivLeftOff} HIV medicine{hivLeftOff === 1 ? ' is' : 's are'} left off the family link (HIV privacy).</p>}
            {contacts.length > 0 && (
              <div className="flex flex-wrap gap-2" data-testid="hc-family-contacts">
                <span className="text-xs text-gray-600 self-center">From the plan's contacts:</span>
                {contacts.map(c => (
                  <button key={`${c.name}-${c.phone ?? ''}`} type="button" className={btn} onClick={() => { setName(c.name ?? ''); setPhone(c.phone ?? ''); }}>{c.name}</button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Text label="Caregiver's name" value={name} onChange={setName} />
              <Text label="Their WhatsApp number" value={phone} onChange={setPhone} inputMode="tel" />
            </div>
            {live && <p className="text-xs text-teal-800" data-testid="hc-family-live">{live.family_name || 'This person'} already has a link: opened {live.access_count}× · {live.tick_count} entr{live.tick_count === 1 ? 'y' : 'ies'} · until {new Date(live.expires_at).toLocaleDateString('en-GB')}. A new one replaces it.</p>}
            {stale && <p className="text-xs text-amber-800" data-testid="hc-family-link-stale">The care tasks changed after {open.filter(isStale).length === 1 ? 'one of these links was' : 'some of these links were'} made (marked below): send that person a new link so they see them.</p>}
            {full && <p className="text-xs text-amber-800">{MAX_OPEN_FAMILY_LINKS} caregiver links are open: withdraw one before making another.</p>}
            <AsyncButton type="button" className={live ? btn : btnPrimary} busy={busy} disabled={!online || busy || e.status !== 'active' || !name.trim() || full} onClick={() => void make()} workingLabel="Making…" data-testid="hc-family-make">
              {!name.trim() ? 'Write the caregiver\'s name first' : live ? `Send ${name.trim()} a new link (replaces theirs)` : `Make a link and PIN for ${name.trim()}`}
            </AsyncButton>
          </>
        )}
      {made && (
        <div className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="hc-family-made">
          <p className="font-semibold">Caregiver link{made.forName ? ` for ${made.forName}` : ''} — the PIN is shown only now</p>
          <p className="font-mono text-3xl tracking-[0.4em] text-center">{made.pin}</p>
          <p className="text-xs break-all">{made.link}</p>
          <div className="flex flex-wrap gap-2">
            <a className={btnPrimary + ' inline-flex items-center gap-1'} href={whatsAppUrl(made.text, made.phone)} target="_blank" rel="noreferrer"><MessageCircle size={16} />Send link on WhatsApp</a>
            <button type="button" className={btn} onClick={async () => toast[(await copyText(made.link)) ? 'success' : 'error']('Link copied')}><Copy size={16} className="inline" /> Copy</button>
            <a className={btn + ' inline-flex items-center'} href={whatsAppUrl(pinText(made.pin, 'family care'), made.phone)} target="_blank" rel="noreferrer">Send PIN separately</a>
          </div>
          <button type="button" className={btn} onClick={() => setMade(null)}>Done</button>
        </div>
      )}
      {links.length > 0 && (
        <div className="space-y-1">
          {links.map(l => (
            <div key={l.id} className="flex items-center justify-between gap-2 text-sm text-gray-700">
              <span>{l.family_name || 'Family'}{l.family_phone ? ` (${l.family_phone})` : ''} · {new Date(l.created_at).toLocaleDateString('en-GB')} · {STATE[familyLinkState(l)]} · {l.tick_count} entr{l.tick_count === 1 ? 'y' : 'ies'}{familyLinkState(l) === 'active' && isStale(l) ? ' · tasks changed since: send a new link' : ''}</span>
              {(familyLinkState(l) === 'active' || familyLinkState(l) === 'locked') && (
                <button type="button" className={btn} onClick={async () => { try { await revokeFamilyLink(l.id); toast.success('Link withdrawn'); void refresh(); } catch (err) { toast.error(explainError(err).message); } }}>Withdraw</button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
