/**
 * Every ID card issued (home-care team and app staff): Staff ID, status,
 * and — tapping a card — print, re-issue or revoke it. The card settings
 * (logo, signature, tagline, footer, validity) open from here.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { RefreshCw, Settings2 } from 'lucide-react';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import HeadshotThumb from '../../headshots/HeadshotThumb';
import { KIND_LABEL, STATUS_TEXT, cardDate, cardStatus, type CardSubject, type StaffCardRow } from '../rules';
import { cardErrorMessage, listCards } from '../service';
import { subjectOfCard } from '../sources';
import StaffCardSheet, { STATUS_TONE, btn } from './StaffCardSheet';
import CardSettingsSheet from './CardSettingsSheet';

type Show = 'current' | 'all';

export default function IdCardsPanel({ canManage, hospitalId, actorName }: { canManage: boolean; hospitalId?: string | null; actorName?: string }) {
  const online = useOnline();
  const [rows, setRows] = useState<StaffCardRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<Show>('current');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<{ subject: CardSubject; photo: string | null } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try { setRows(await listCards()); setError(null); } catch (e) { setError(cardErrorMessage(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (online) void refresh(); }, [online, refresh]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter(r => show === 'all' || !r.revoked_at)
      .filter(r => !needle || r.name.toLowerCase().includes(needle) || r.staff_id.toLowerCase().includes(needle));
  }, [rows, show, q]);

  const openCard = async (r: StaffCardRow) => {
    try { setOpen(await subjectOfCard(r)); } catch (e) { toast.error(cardErrorMessage(e)); }
  };

  return (
    <div className="space-y-2" data-testid="idcards-panel">
      <p className="text-sm text-gray-600">ID cards for the home-care team (Staff IDs AHS-HC-…) and app staff (AHS-ST-…). Issue a card from a person's team profile (Team profiles → Directory) or from User management. Issuing needs the internet.</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(['current', 'all'] as const).map(s => (
          <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}
            className={`px-3 min-h-[36px] rounded-full border ${show === s ? 'bg-blue-800 text-white border-blue-800' : 'bg-white border-gray-300'}`}>{s === 'current' ? 'Current' : 'All (incl. revoked)'}</button>
        ))}
        <input className="flex-1 min-w-[140px] rounded-lg border border-gray-300 px-3 py-1.5" placeholder="Search name or Staff ID" value={q} onChange={e => setQ(e.target.value)} aria-label="Search ID cards" />
        <button type="button" className={btn} onClick={() => void refresh()} disabled={!online || loading} aria-label="Refresh"><RefreshCw size={16} /></button>
        <button type="button" className={btn} onClick={() => setSettingsOpen(true)} data-testid="idcards-settings"><Settings2 size={16} /> Card settings</button>
      </div>
      {!online && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">ID cards are read from the server: connect to the internet to see them.</p>}
      {error && <p className="rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-800">{error}</p>}
      {online && !error && list.length === 0 && <p className="text-sm text-gray-600">{loading ? 'Loading…' : 'No ID cards yet.'}</p>}
      <ul className="space-y-2">
        {list.map(r => {
          const st = cardStatus(r);
          return (
            <li key={r.id}>
              <button type="button" onClick={() => void openCard(r)} className="w-full text-left rounded-xl border border-gray-200 bg-white p-3 hover:border-blue-400 flex gap-3 items-center">
                <HeadshotThumb src={`data:${r.photo_mime};base64,${r.photo_data}`} name={r.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{r.name}</span>
                    <span className={`text-xs rounded-full px-2 py-0.5 flex-none ${STATUS_TONE[st]}`}>{STATUS_TEXT[st]}</span>
                  </span>
                  <span className="block text-xs text-gray-600">{r.staff_id} · {r.role_label} · {KIND_LABEL[r.kind]} · issued {cardDate(r.issued_at)} · until {cardDate(r.expires_at)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {open && <StaffCardSheet subject={open.subject} photo={open.photo} canManage={canManage} hospitalId={hospitalId} onClose={() => setOpen(null)} onChanged={() => void refresh()} />}
      {settingsOpen && <CardSettingsSheet canManage={canManage} hospitalId={hospitalId} actorName={actorName} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
