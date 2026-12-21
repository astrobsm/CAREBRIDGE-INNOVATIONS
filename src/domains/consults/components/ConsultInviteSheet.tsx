/**
 * "Invite specialties": tick the specialties to bring into the patient's care,
 * each with a reason, a target and an urgency; then download or share the
 * consult letters (one PDF, a page per specialty) or make a link with a PIN.
 * The invites are saved to the record (referrals) the first time either is done.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckSquare, Copy, FileDown, Link2, MessageCircle, Share2, Square, Users } from 'lucide-react';
import { AsyncButton, Sheet } from '../../../components/motion';
import { useAuth } from '../../../contexts/AuthContext';
import { referralSpecialties } from '../../clinical/clerkingPlan/manualPlan';
import { copyText } from '../../review-share/components/ShareForReviewSheet';
import { EXPIRY_OPTIONS, type ExpiryChoice } from '../../review-share/shareCrypto';
import type { CreatedShare } from '../../review-share/shareService';
import { URGENCY_LABEL, consultText, inviteProblem, type ConsultData, type ConsultInvite, type ConsultUrgency } from '../consultLetter';
import { createConsultLink, listConsultInvites, loadConsultData, saveConsultInvites, type Requester } from '../consultStore';

type Draft = { reason: string; target: string; urgency: ConsultUrgency };
const EMPTY: Draft = { reason: '', target: '', urgency: 'routine' };
const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';

export default function ConsultInviteSheet({ open, onClose, patientId }: { open: boolean; onClose: () => void; patientId: string }) {
  return (
    <Sheet open={open} onClose={onClose} label="Invite specialties" size="3xl" closeOnBackdrop={false}>
      {close => <Body patientId={patientId} close={close} />}
    </Sheet>
  );
}

function Body({ patientId, close }: { patientId: string; close: () => void }) {
  const { user } = useAuth();
  const by: Requester | null = user ? { id: user.id, name: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || 'Clinician', role: user.role, phone: user.phone, hospitalId: user.hospitalId } : null;
  const groups = useMemo(() => referralSpecialties(), []);
  const [picked, setPicked] = useState<Record<string, Draft>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [data, setData] = useState<ConsultData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<{ key: string; batch: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [consent, setConsent] = useState(false);
  const [withPin, setWithPin] = useState(true);
  const [expiry, setExpiry] = useState<ExpiryChoice>('7d');
  const [invitee, setInvitee] = useState('');
  const [made, setMade] = useState<CreatedShare | null>(null);
  const previous = useLiveQuery(() => listConsultInvites(patientId), [patientId]);

  useEffect(() => {
    if (!by) return;
    let cancelled = false;
    loadConsultData(patientId, by).then(d => { if (!cancelled) { if (d) setData(d); else setLoadError('Patient not found on this device.'); } }, e => { if (!cancelled) setLoadError(e instanceof Error ? e.message : 'The record could not be read.'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, user?.id]);

  const toggle = (name: string) => {
    setMade(null);
    if (picked[name]) { const { [name]: _, ...rest } = picked; setPicked(rest); setOrder(o => o.filter(x => x !== name)); }
    else { setPicked(p => ({ ...p, [name]: { ...EMPTY } })); setOrder(o => [...o, name]); }
  };
  const edit = (name: string, patch: Partial<Draft>) => { setMade(null); setPicked(p => ({ ...p, [name]: { ...p[name], ...patch } })); };
  const addOther = () => { const n = other.trim(); if (!n || picked[n]) return; toggle(n); setOther(''); };

  const invites: ConsultInvite[] = order.filter(n => picked[n]).map(n => ({ specialty: n, ...picked[n] }));
  const problems = invites.map(inviteProblem).filter((x): x is string => !!x);
  const ready = invites.length > 0 && problems.length === 0 && !!data && !!by;
  const key = JSON.stringify(invites);

  /** Save once per set of invites; returns the request number. */
  const ensureSaved = async (): Promise<string | null> => {
    if (!data || !by) return null;
    if (savedKey?.key === key) return savedKey.batch;
    const batch = await saveConsultInvites(patientId, invites, data, by);
    setSavedKey({ key, batch });
    return batch;
  };

  const pdf = async () => {
    const { buildConsultPdf, consultPdfFileName } = await import('../consultPdf');
    return { doc: buildConsultPdf(invites, data!), name: consultPdfFileName(data!.patient.name, invites, data!.now) };
  };

  const download = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      await ensureSaved();
      const { doc, name } = await pdf();
      doc.save(name);
      toast.success(invites.length === 1 ? 'Consult letter saved and downloaded' : `${invites.length} consult letters saved and downloaded`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The PDF could not be made'); } finally { setBusy(false); }
  };

  const sharePdf = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      await ensureSaved();
      const { doc, name } = await pdf();
      const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) await nav.share({ files: [file], title: name });
      else { doc.save(name); toast('PDF downloaded: attach it in WhatsApp or email'); }
    } catch (e) { if ((e as { name?: string })?.name !== 'AbortError') toast.error(e instanceof Error ? e.message : 'Could not share'); } finally { setBusy(false); }
  };

  const copyLetters = async () => {
    if (!ready) return;
    const ok = await copyText(invites.map(i => consultText(i, data!)).join('\n\n------------------------------\n\n'));
    toast[ok ? 'success' : 'error'](ok ? 'Letter text copied' : 'Copy failed');
  };

  const makeLink = async () => {
    if (!ready || !by) return;
    if (!consent) { toast.error('Confirm that the patient agreed to share this with the consulting team'); return; }
    setBusy(true);
    try {
      await ensureSaved();
      setMade(await createConsultLink(patientId, invites, data!, by, { expiry, withPin, consent, inviteeName: invitee }));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The link could not be made'); } finally { setBusy(false); }
  };

  const linkMessage = made && data ? `Consultation request (${invites.map(i => i.specialty).join(', ')}) for ${data.patient.name}, ${data.location.setting.toLowerCase()}. Please open: ${made.link}${made.pin ? '\nThe PIN will come in a separate message.' : ''}` : '';

  return (
    <div className="p-4 space-y-4" data-testid="consult-sheet">
      <div className="flex items-start gap-2">
        <Users className="w-6 h-6 text-indigo-700 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-gray-900">Invite specialties</h2>
          <p className="text-sm text-gray-600">Tick each specialty to bring into this patient's care, with the reason and the target. The letter adds the patient's details, where the patient is, and a clinical summary.</p>
        </div>
        <button type="button" className="px-3 py-2 rounded-lg border text-sm" onClick={close}>Close</button>
      </div>
      {loadError && <p className="text-sm text-red-700">{loadError}</p>}
      {data && (
        <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-sm" data-testid="consult-location">
          <p className="font-semibold">{data.patient.name} · {data.patient.ageSex}</p>
          <p>Location: <strong>{data.location.setting}</strong>{data.location.lines.length ? ` · ${data.location.lines.join(' · ')}` : ''}</p>
        </div>
      )}

      <div className="space-y-3">
        {groups.map(g => (
          <div key={g.group}>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">{g.group}</p>
            <div className="flex flex-wrap gap-1.5">
              {g.items.map(i => {
                const on = !!picked[i.name];
                return (
                  <button key={i.code} type="button" aria-pressed={on} onClick={() => toggle(i.name)} data-testid="consult-specialty"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm ${on ? 'bg-indigo-700 border-indigo-700 text-white' : 'border-gray-300 text-gray-800 hover:bg-gray-50'}`}>
                    {on ? <CheckSquare size={15} aria-hidden="true" /> : <Square size={15} aria-hidden="true" />} {i.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="flex gap-2 items-end">
          <label className="flex-1 block text-xs font-medium text-gray-600">Another specialty
            <input className={field} value={other} onChange={e => setOther(e.target.value)} placeholder="e.g. Ophthalmology" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOther(); } }} />
          </label>
          <button type="button" className="px-3 py-2 rounded-lg border text-sm" onClick={addOther} disabled={!other.trim()}>Add</button>
        </div>
      </div>

      {invites.length > 0 && (
        <div className="space-y-3">
          {invites.map(i => (
            <div key={i.specialty} className="rounded-xl border-2 border-indigo-200 p-3 space-y-2" data-testid="consult-invite">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-indigo-900">{i.specialty}</p>
                <button type="button" className="text-xs underline text-gray-600" onClick={() => toggle(i.specialty)}>Remove</button>
              </div>
              <label className="block text-xs font-medium text-gray-600">Reason for the consultation
                <textarea className={field} rows={2} value={i.reason} onChange={e => edit(i.specialty, { reason: e.target.value })} placeholder="e.g. Poorly controlled blood glucose before wound surgery" />
              </label>
              <label className="block text-xs font-medium text-gray-600">Target (what we would like to achieve)
                <textarea className={field} rows={2} value={i.target} onChange={e => edit(i.specialty, { target: e.target.value })} placeholder="e.g. Glucose 6–10 mmol/L before theatre on Friday" />
              </label>
              <label className="block text-xs font-medium text-gray-600">Urgency
                <select className={field} value={i.urgency} onChange={e => edit(i.specialty, { urgency: e.target.value as ConsultUrgency })}>
                  {(Object.keys(URGENCY_LABEL) as ConsultUrgency[]).map(u => <option key={u} value={u}>{URGENCY_LABEL[u]}</option>)}
                </select>
              </label>
            </div>
          ))}
          {problems.length > 0 && <p className="text-xs text-amber-800" data-testid="consult-problems">{problems[0]}.</p>}

          <div className="flex flex-wrap gap-2">
            <AsyncButton type="button" busy={busy} disabled={!ready || busy} onClick={() => void download()} data-testid="consult-pdf"
              className="px-4 py-2.5 rounded-lg bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2"><FileDown size={16} /> Download consult letter{invites.length > 1 ? 's' : ''} (PDF)</AsyncButton>
            <button type="button" disabled={!ready || busy} onClick={() => void sharePdf()} className="px-4 py-2.5 rounded-lg border text-sm inline-flex items-center gap-2 disabled:opacity-50"><Share2 size={16} /> Share PDF</button>
            <button type="button" disabled={!ready || busy} onClick={() => setShowLink(s => !s)} className="px-4 py-2.5 rounded-lg border text-sm inline-flex items-center gap-2 disabled:opacity-50" data-testid="consult-link-open"><Link2 size={16} /> Send as a link</button>
            <button type="button" disabled={!ready} onClick={() => void copyLetters()} className="px-4 py-2.5 rounded-lg border text-sm inline-flex items-center gap-2 disabled:opacity-50"><Copy size={16} /> Copy letter text</button>
          </div>
          {savedKey?.key === key && <p className="text-xs text-emerald-800" data-testid="consult-saved">Saved to the record as {savedKey.batch}.</p>}

          {showLink && ready && (
            <div className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="consult-link">
              {made ? (
                <div className="space-y-2" data-testid="consult-link-made">
                  <p className="font-semibold">Link ready{made.pin ? ': the PIN is shown only now' : ''}</p>
                  {made.pin && <p className="font-mono text-3xl tracking-[0.4em] text-center">{made.pin}</p>}
                  <p className="text-xs break-all">{made.link}</p>
                  <div className="flex flex-wrap gap-2">
                    <a className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm inline-flex items-center gap-1" href={`https://wa.me/?text=${encodeURIComponent(linkMessage)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Send link on WhatsApp</a>
                    <button type="button" className="px-3 py-2 rounded-lg border text-sm" onClick={async () => toast[(await copyText(made.link)) ? 'success' : 'error']('Link copied')}>Copy link</button>
                    {made.pin && <a className="px-3 py-2 rounded-lg border text-sm" href={`https://wa.me/?text=${encodeURIComponent(`PIN for the consultation request: ${made.pin}`)}`} target="_blank" rel="noreferrer">Send PIN separately</a>}
                  </div>
                  <p className="text-xs text-gray-600">Valid until {made.expiresAt.toLocaleString('en-GB')}. Withdraw it any time under Manage shared links.</p>
                </div>
              ) : (
                <>
                  <label className="block text-xs font-medium text-gray-600">Doctor or team it is for (optional)
                    <input className={field} value={invitee} onChange={e => setInvitee(e.target.value)} />
                  </label>
                  <div className="flex flex-wrap gap-3 text-sm">
                    <label className="inline-flex items-center gap-1.5">Valid for
                      <select className="rounded border border-gray-300 px-2 py-1" value={expiry} onChange={e => setExpiry(e.target.value as ExpiryChoice)}>
                        {EXPIRY_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={withPin} onChange={e => setWithPin(e.target.checked)} /> Protect with a PIN</label>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-gray-700"><input type="checkbox" className="mt-0.5" checked={consent} onChange={e => setConsent(e.target.checked)} data-testid="consult-consent" />
                    <span>The patient (or guardian) agreed to share this summary with the consulting team.</span></label>
                  <AsyncButton type="button" busy={busy} disabled={busy} onClick={() => void makeLink()} data-testid="consult-link-make" className="px-4 py-2.5 rounded-lg bg-indigo-700 text-white text-sm font-semibold">Make the link</AsyncButton>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {(previous?.length ?? 0) > 0 && (
        <div className="space-y-1" data-testid="consult-previous">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Earlier consult requests</p>
          <ul className="text-sm text-gray-700 space-y-0.5">
            {previous!.slice(0, 10).map(r => (
              <li key={r.id}>{new Date(r.createdAt).toLocaleDateString('en-GB')} · <strong>{r.toSpecialty}</strong> · {URGENCY_LABEL[r.priority as ConsultUrgency] ?? r.priority} · {r.status}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
