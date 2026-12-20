/**
 * Admissions → "Nurse links": a charting link and PIN for one nurse, for the
 * admitted patients chosen here (owner's choices, 20 Dec 2026). The PIN is
 * shown once; the WhatsApp message carries the link only, the PIN goes
 * separately. Lists the links, the patients on each (add / remove), what was
 * charted on them, and withdraws a link. Online only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, MessageCircle } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import { copyText } from '../../review-share/components/ShareForReviewSheet';
import { whatsappNumber } from '../../patients/patientTimeline';
import { pinText, whatsAppUrl } from '../../home-care/whatsapp';
import { btn, btnPrimary } from '../../home-care/components/ui';
import type { Admission, User } from '../../../types';
import {
  assignPatients, clampDays, createNurseLink, explainNurseError, listAssignments, listNurseEntries, listNurseLinks, nurseLinkMessage, nurseLinkState,
  removeAssignment, revokeNurseLink, type CreatedNurseLink, type NurseAssignmentRow, type NurseEntryRow, type NurseLinkRow,
} from '../wardNurseService';
import { NURSE_LINK_LIMITS } from '../wardNurseTypes';

const STATE: Record<ReturnType<typeof nurseLinkState>, string> = {
  active: 'Open', locked: 'Locked (wrong PINs)', expired: 'Expired', revoked: 'Withdrawn', replaced: 'Replaced', blocked: 'Blocked (too many wrong PINs)',
};
const DAYS = [3, 7, 14, 30];
const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export interface NurseLinksSheetProps {
  open: boolean;
  onClose: () => void;
  /** Admissions with status 'active'. */
  admissions: Admission[];
  patientLabel: (patientId: string) => string;
  nurses: User[];
  actor: { id: string; name: string; hospitalId?: string | null };
  practiceName?: string;
}

function PatientPicker({ admissions, patientLabel, chosen, onChange, exclude }: {
  admissions: Admission[]; patientLabel: (id: string) => string; chosen: string[]; onChange: (ids: string[]) => void; exclude?: Set<string>;
}) {
  const list = admissions.filter(a => !exclude?.has(a.patientId));
  if (!list.length) return <p className="text-sm text-gray-600">No other admitted patient.</p>;
  return (
    <ul className="max-h-64 overflow-y-auto border rounded-lg divide-y" data-testid="wnl-staff-patients">
      {list.map(a => (
        <li key={a.id}>
          <label className="flex items-center gap-2 p-2 min-h-[44px] text-sm">
            <input type="checkbox" className="w-5 h-5" checked={chosen.includes(a.id)}
              onChange={() => onChange(chosen.includes(a.id) ? chosen.filter(x => x !== a.id) : [...chosen, a.id])} />
            <span><b>{patientLabel(a.patientId)}</b> · {[a.wardName, a.bedNumber ? `bed ${a.bedNumber}` : ''].filter(Boolean).join(', ')}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

export default function NurseLinksSheet({ open, onClose, admissions, patientLabel, nurses, actor, practiceName }: NurseLinksSheetProps) {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [nurseId, setNurseId] = useState('');
  const [otherName, setOtherName] = useState('');
  const [phone, setPhone] = useState('');
  const [days, setDays] = useState<number>(NURSE_LINK_LIMITS.defaultDays);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<(CreatedNurseLink & { text: string; phone: string | null; forName: string }) | null>(null);
  const [links, setLinks] = useState<NurseLinkRow[]>([]);
  const [assigned, setAssigned] = useState<NurseAssignmentRow[]>([]);
  const [adding, setAdding] = useState<{ linkId: string; chosen: string[] } | null>(null);
  const [entries, setEntries] = useState<{ linkId: string; rows: NurseEntryRow[] } | null>(null);

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const l = await listNurseLinks();
      setLinks(l);
      setAssigned(await listAssignments(l.filter(x => nurseLinkState(x) === 'active' || nurseLinkState(x) === 'locked').map(x => x.id)));
    } catch (err) { toast.error(explainNurseError(err).message); }
  }, []);
  useEffect(() => { if (open && online) void refresh(); }, [open, online, refresh]);

  const byAdmission = useMemo(() => new Map(admissions.map(a => [a.id, a])), [admissions]);
  const nurse = nurses.find(n => n.id === nurseId);
  const name = nurse ? `${nurse.firstName ?? ''} ${nurse.lastName ?? ''}`.trim() : otherName.trim();
  const openLinks = links.filter(l => nurseLinkState(l) === 'active' || nurseLinkState(l) === 'locked');
  const existing = openLinks.find(l => (nurse && l.nurse_user_id === nurse.id) || (!nurse && !l.nurse_user_id && name && l.nurse_name.trim().toLowerCase() === name.toLowerCase()));
  const refs = (ids: string[]) => ids.map(id => byAdmission.get(id)).filter((a): a is Admission => !!a)
    .map(a => ({ patientId: a.patientId, admissionId: a.id, hospitalId: a.hospitalId ?? null }));

  const make = async () => {
    setBusy(true);
    try {
      const c = await createNurseLink({
        nurse: { userId: nurse?.id ?? null, name, phone: phone || nurse?.phone || null }, days, hospitalId: actor.hospitalId ?? null, patients: refs(chosen), sharedBy: actor,
      });
      setMade({ ...c, text: nurseLinkMessage({ nurseName: name, link: c.link, expiresAt: c.expiresAt, practice: practiceName }), phone: whatsappNumber(phone || nurse?.phone || ''), forName: name });
      setNurseId(''); setOtherName(''); setPhone(''); setChosen([]);
      void refresh();
    } catch (err) { toast.error(explainNurseError(err).message); } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onClose={onClose} label="Nurse links" size="2xl" dragToDismiss>
      {() => (
        <div className="p-4 sm:p-6 space-y-4" data-testid="wnl-staff-sheet">
          <div>
            <h2 className="text-lg font-bold">Nurse links</h2>
            <p className="text-sm text-gray-600">A link and PIN for one nurse to chart vital signs, fluids in and out, medicines given (against today&apos;s chart) and wound dressings with photos for the admitted patients you choose. Entries go straight into each patient&apos;s record, signed with the nurse&apos;s name.</p>
          </div>
          {!online && <p className="rounded-lg bg-amber-50 border border-amber-300 p-2 text-sm">Nurse links need an internet connection.</p>}

          {made && (
            <div className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="wnl-staff-made">
              <p className="font-semibold">Nurse link for {made.forName}: the PIN is shown only now</p>
              <p className="font-mono text-3xl tracking-[0.4em] text-center" data-testid="wnl-staff-pin">{made.pin}</p>
              <p className="text-xs break-all" data-testid="wnl-staff-link">{made.link}</p>
              <div className="flex flex-wrap gap-2">
                <a className={btnPrimary + ' inline-flex items-center gap-1'} href={whatsAppUrl(made.text, made.phone)} target="_blank" rel="noreferrer"><MessageCircle size={16} />Send link on WhatsApp</a>
                <button type="button" className={btn} onClick={async () => toast[(await copyText(made.link)) ? 'success' : 'error']('Link copied')}><Copy size={16} className="inline" /> Copy</button>
                <a className={btn + ' inline-flex items-center'} href={whatsAppUrl(pinText(made.pin, 'nurse charting'), made.phone)} target="_blank" rel="noreferrer">Send PIN separately</a>
              </div>
              <button type="button" className={btn} onClick={() => setMade(null)}>Done</button>
            </div>
          )}

          <section className="space-y-2 rounded-xl border p-3">
            <h3 className="font-semibold">Make a link</h3>
            <label className="block text-sm"><span className="font-medium">Nurse</span>
              <select className="w-full rounded-lg border p-2 min-h-[44px]" value={nurseId} onChange={e => setNurseId(e.target.value)} aria-label="Nurse" data-testid="wnl-staff-nurse">
                <option value="">Someone else (write the name)</option>
                {nurses.map(n => <option key={n.id} value={n.id}>{`${n.firstName ?? ''} ${n.lastName ?? ''}`.trim() || n.email}</option>)}
              </select>
            </label>
            {!nurse && (
              <label className="block text-sm"><span className="font-medium">Nurse&apos;s name</span>
                <input className="w-full rounded-lg border p-2 min-h-[44px]" value={otherName} maxLength={120} onChange={e => setOtherName(e.target.value)} aria-label="Nurse's name" data-testid="wnl-staff-name" />
              </label>
            )}
            <label className="block text-sm"><span className="font-medium">Their WhatsApp number (optional)</span>
              <input className="w-full rounded-lg border p-2 min-h-[44px]" value={phone} inputMode="tel" onChange={e => setPhone(e.target.value)} aria-label="WhatsApp number" placeholder={nurse?.phone ?? ''} />
            </label>
            <fieldset className="text-sm"><legend className="font-medium">Open for</legend>
              <div className="flex flex-wrap gap-2 mt-1">{DAYS.map(d => <button key={d} type="button" className={days === d ? btnPrimary : btn} aria-pressed={days === d} onClick={() => setDays(clampDays(d))}>{d} days</button>)}</div>
            </fieldset>
            <div className="text-sm"><p className="font-medium">Patients ({chosen.length} chosen, at most {NURSE_LINK_LIMITS.maxPatients})</p>
              <PatientPicker admissions={admissions} patientLabel={patientLabel} chosen={chosen} onChange={setChosen} />
            </div>
            {existing && <p className="text-xs text-teal-800">{existing.nurse_name} already has an open link ({existing.entry_count} entries). A new one replaces it; their patients do not move to the new link.</p>}
            <button type="button" className={btnPrimary} disabled={!online || busy || !name || !chosen.length || chosen.length > NURSE_LINK_LIMITS.maxPatients} onClick={() => void make()} data-testid="wnl-staff-make">
              {busy ? 'Making…' : !name ? 'Choose the nurse first' : !chosen.length ? 'Choose the patients' : `Make a link and PIN for ${name}`}
            </button>
          </section>

          <section className="space-y-2">
            <h3 className="font-semibold">Links</h3>
            {links.length === 0 && <p className="text-sm text-gray-600">No nurse link yet.</p>}
            {links.map(l => {
              const st = nurseLinkState(l);
              const live = st === 'active' || st === 'locked';
              const mine = assigned.filter(a => a.link_id === l.id);
              return (
                <div key={l.id} className={`rounded-xl border p-3 space-y-2 ${live ? '' : 'opacity-70'}`} data-testid="wnl-staff-link-row">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span><b>{l.nurse_name}</b> · {STATE[st]} · until {fmt(l.expires_at)} · opened {l.access_count}× · {l.entry_count} entr{l.entry_count === 1 ? 'y' : 'ies'}{l.last_entry_at ? ` (last ${fmt(l.last_entry_at)})` : ''}</span>
                    <span className="flex gap-2">
                      <button type="button" className={btn} onClick={async () => {
                        if (entries?.linkId === l.id) { setEntries(null); return; }
                        try { setEntries({ linkId: l.id, rows: await listNurseEntries(l.id) }); } catch (err) { toast.error(explainNurseError(err).message); }
                      }}>{entries?.linkId === l.id ? 'Hide entries' : 'Entries'}</button>
                      {live && <button type="button" className={btn} data-testid="wnl-staff-revoke" onClick={async () => {
                        try { await revokeNurseLink(l.id); toast.success('Link withdrawn'); void refresh(); } catch (err) { toast.error(explainNurseError(err).message); }
                      }}>Withdraw</button>}
                    </span>
                  </div>
                  {live && (
                    <ul className="text-sm space-y-1">
                      {mine.length === 0 && <li className="text-gray-600">No patient on this link.</li>}
                      {mine.map(a => {
                        const adm = byAdmission.get(a.admission_id);
                        return (
                          <li key={a.id} className="flex items-center justify-between gap-2">
                            <span>{patientLabel(a.patient_id)}{adm ? ` · ${[adm.wardName, adm.bedNumber ? `bed ${adm.bedNumber}` : ''].filter(Boolean).join(', ')}` : ' · discharged'}</span>
                            <button type="button" className={btn} onClick={async () => {
                              try { await removeAssignment(a.id, actor); void refresh(); } catch (err) { toast.error(explainNurseError(err).message); }
                            }}>Remove</button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {live && (adding?.linkId === l.id ? (
                    <div className="space-y-2">
                      <PatientPicker admissions={admissions} patientLabel={patientLabel} chosen={adding.chosen} onChange={c => setAdding({ linkId: l.id, chosen: c })} exclude={new Set(mine.map(a => a.patient_id))} />
                      <div className="flex gap-2">
                        <button type="button" className={btn} onClick={() => setAdding(null)}>Cancel</button>
                        <button type="button" className={btnPrimary} disabled={!adding.chosen.length || mine.length + adding.chosen.length > NURSE_LINK_LIMITS.maxPatients} onClick={async () => {
                          try { await assignPatients(l.id, refs(adding.chosen), actor); setAdding(null); toast.success('Patients added'); void refresh(); } catch (err) { toast.error(explainNurseError(err).message); }
                        }}>Add {adding.chosen.length || ''} patient{adding.chosen.length === 1 ? '' : 's'}</button>
                      </div>
                    </div>
                  ) : <button type="button" className={btn} onClick={() => setAdding({ linkId: l.id, chosen: [] })}>Add patients</button>)}
                  {entries?.linkId === l.id && (
                    <ul className="text-xs space-y-0.5 max-h-60 overflow-y-auto" data-testid="wnl-staff-entries">
                      {entries.rows.length === 0 && <li className="text-gray-600">Nothing charted yet.</li>}
                      {entries.rows.map(r => <li key={r.id}>{fmt(r.done_at)} · {patientLabel(r.patient_id)} · {r.summary ?? r.kind}{r.flags?.includes('late_entry') ? ' · entered late' : ''}</li>)}
                    </ul>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      )}
    </Sheet>
  );
}
