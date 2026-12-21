/**
 * "Share with family" from the briefing slideshow: make a PIN-protected link
 * that opens at most twice, see the links already made for this patient
 * (openings used, status) and cancel one. Nothing is sent automatically: the
 * WhatsApp button opens WhatsApp with the link for staff to send, and the PIN
 * is given separately.
 */
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, Share2, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { DEFAULT_EXPIRY, EXPIRY_OPTIONS, type ExpiryChoice } from '../../review-share/shareCrypto';
import { loadBriefingData, type BriefingTarget } from '../load';
import type { BriefingData } from '../buildBriefing';
import {
  createFamilyShare, defaultFamilyDeps, explainFamilyError, familyShareStatus, familyWhatsAppUrl, listFamilyShares, revokeFamilyShare,
  STATUS_LABEL, type CreatedFamilyShare, type FamilyShareRow,
} from './shareService';

const fmt = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export function FamilyShareDialog({ target, onClose }: { target: BriefingTarget; onClose: () => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<BriefingData | null | undefined>(undefined);
  const [familyName, setFamilyName] = useState('');
  const [expiry, setExpiry] = useState<ExpiryChoice>(DEFAULT_EXPIRY);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedFamilyShare | null>(null);
  const [rows, setRows] = useState<FamilyShareRow[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'link' | 'pin' | null>(null);

  useEffect(() => { let live = true; void loadBriefingData(target).then(d => { if (live) setData(d); }); return () => { live = false; }; }, [target]);

  const refresh = useCallback(async (patientId: string) => {
    try { setRows(await listFamilyShares(patientId, await defaultFamilyDeps())); setListError(null); } catch (e) { setListError(explainFamilyError(e).message); }
  }, []);
  useEffect(() => { if (data?.patient.id) void refresh(data.patient.id); }, [data?.patient.id, refresh]);

  const create = async () => {
    if (!data || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await createFamilyShare({
        data, familyName, expiry, consent,
        sharedById: user?.id, sharedByName: [user?.firstName, user?.lastName].filter(Boolean).join(' '),
      }, await defaultFamilyDeps());
      setCreated(r); setConsent(false);
      void refresh(data.patient.id);
    } catch (e) { setError(explainFamilyError(e).message); }
    setBusy(false);
  };

  const copy = async (what: 'link' | 'pin', text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 2000); } catch { /* the text is on screen to copy by hand */ }
  };

  const revoke = async (id: string) => {
    if (!data) return;
    try { await revokeFamilyShare(id, await defaultFamilyDeps()); void refresh(data.patient.id); } catch (e) { setListError(explainFamilyError(e).message); }
  };

  const input = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900';
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="family-share-title" data-testid="family-share-dialog">
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-auto rounded-t-2xl sm:rounded-2xl bg-white text-gray-900 p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h2 id="family-share-title" className="text-lg font-bold">Share the briefing with the family</h2>
          <button type="button" onClick={onClose} className="p-2 -m-2 rounded-full hover:bg-gray-100" aria-label="Close" data-testid="family-share-close"><X size={20} /></button>
        </div>
        <p className="mt-1 text-sm text-gray-600">
          The family opens the link with a 4-digit PIN. It opens <strong>twice</strong> at most, then stops; you can make a new one at any time.
          They see the briefing as it is now, without photographs or HIV information.
        </p>

        {data === undefined && <p className="mt-4 text-sm text-gray-500">Loading…</p>}
        {data === null && <p className="mt-4 text-sm text-red-700">This patient is not on this device.</p>}

        {data && created && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3" data-testid="family-share-created">
            <p className="font-semibold text-emerald-900">Link ready. Send the link, and give the PIN separately (in person or by phone).</p>
            <div>
              <div className="text-xs font-semibold uppercase text-gray-600">Link</div>
              <div className="mt-1 flex gap-2">
                <input readOnly value={created.link} className={`${input} mt-0 min-w-0 flex-1 text-sm`} data-testid="family-share-link" onFocus={e => e.currentTarget.select()} />
                <button type="button" className="btn btn-secondary !w-auto shrink-0" onClick={() => void copy('link', created.link)}>{copied === 'link' ? <Check size={16} /> : <Copy size={16} />} Copy</button>
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-gray-600">PIN</div>
              <div className="mt-1 flex items-center gap-3">
                <span className="text-3xl font-bold tracking-[0.3em]" data-testid="family-share-pin">{created.pin}</span>
                <button type="button" className="btn btn-secondary !w-auto" onClick={() => void copy('pin', created.pin)}>{copied === 'pin' ? <Check size={16} /> : <Copy size={16} />} Copy</button>
              </div>
              <p className="mt-1 text-xs text-gray-600">Shown only now. Opens until {fmt(created.expiresAt.toISOString())}.</p>
            </div>
            <a className="btn btn-primary inline-flex" target="_blank" rel="noopener noreferrer" data-testid="family-share-whatsapp"
              href={familyWhatsAppUrl(created.link, { familyName, patientName: created.patientName, expiresAt: created.expiresAt })}>
              <Share2 size={16} /> Send the link on WhatsApp
            </a>
            <button type="button" className="block text-sm text-sky-700 underline" onClick={() => { setCreated(null); setFamilyName(''); }}>Make another link</button>
          </div>
        )}

        {data && !created && (
          <form className="mt-4 space-y-3" onSubmit={e => { e.preventDefault(); void create(); }}>
            <label className="block text-sm font-medium">Who is it for (optional)
              <input value={familyName} onChange={e => setFamilyName(e.target.value)} maxLength={120} placeholder="e.g. the patient's daughter" className={input} data-testid="family-share-name" />
            </label>
            <label className="block text-sm font-medium">The link stops working after
              <select value={expiry} onChange={e => setExpiry(e.target.value as ExpiryChoice)} className={input} data-testid="family-share-expiry">
                {EXPIRY_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1" data-testid="family-share-consent" />
              <span>The patient (or their guardian) agreed to share their care briefing with this family member.</span>
            </label>
            {error && <p className="text-sm text-red-700" role="alert" data-testid="family-share-error">{error}</p>}
            <button type="submit" disabled={busy || !consent} className="btn btn-primary w-full" data-testid="family-share-create">
              {busy ? <Loader2 size={16} className="animate-spin" /> : null} Make the link
            </button>
          </form>
        )}

        {data && (
          <div className="mt-6">
            <h3 className="text-sm font-semibold text-gray-800">Links made for this patient</h3>
            {listError && <p className="mt-1 text-sm text-red-700" data-testid="family-share-list-error">{listError}</p>}
            {rows && !rows.length && <p className="mt-1 text-sm text-gray-500">None yet.</p>}
            {rows && rows.length > 0 && (
              <ul className="mt-2 divide-y divide-gray-100" data-testid="family-share-list">
                {rows.map(r => {
                  const st = familyShareStatus(r);
                  return (
                    <li key={r.id} className="py-2 flex items-start justify-between gap-3 text-sm" data-testid="family-share-row">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{r.family_name || 'Family'} · made {fmt(r.created_at)}{r.created_by_name ? ` by ${r.created_by_name}` : ''}</div>
                        <div className="text-gray-600">Opened {r.view_count} of {r.max_views} · {STATUS_LABEL[st]}{st === 'active' ? ` · until ${fmt(r.expires_at)}` : ''}</div>
                      </div>
                      {st === 'active' || st === 'locked' ? (
                        <button type="button" className="text-red-700 font-medium shrink-0" onClick={() => void revoke(r.id)} data-testid="family-share-revoke">Cancel</button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
