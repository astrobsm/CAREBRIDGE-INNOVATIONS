/**
 * Enquiries from the website's form: new / contacted / closed, staff notes,
 * and tap-to-call or open WhatsApp. Nothing is ever sent from here: the
 * WhatsApp link only opens a chat with the enquirer for a person to type in.
 */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Mail, MessageCircle, Phone, Trash2 } from 'lucide-react';
import { callLink, mailLink, whatsappLink } from '../../content/contact';
import { deleteEnquiry, siteErrorMessage, updateEnquiry, type Actor, type EnquiryRow, type EnquiryStatus } from '../service';
import { editBtn } from './MediaField';

const STATUS_LABEL: Record<EnquiryStatus, string> = { new: 'New', contacted: 'Contacted', closed: 'Closed' };
const TONE: Record<EnquiryStatus, string> = { new: 'bg-amber-100 text-amber-900', contacted: 'bg-blue-100 text-blue-900', closed: 'bg-gray-100 text-gray-600' };

function EnquiryCard({ r, actor, disabled, onChanged }: { r: EnquiryRow; actor: Actor; disabled: boolean; onChanged: () => void }) {
  const [notes, setNotes] = useState(r.notes ?? '');
  const [busy, setBusy] = useState(false);
  const tel = callLink(r.phone);
  const wa = whatsappLink(r.phone);
  const mail = r.email ? mailLink(r.email) : null;

  async function save(patch: { status?: EnquiryStatus; notes?: string | null }) {
    setBusy(true);
    try { await updateEnquiry(r.id, patch, actor); toast.success('Saved.'); onChanged(); } catch (err) { toast.error(siteErrorMessage(err)); } finally { setBusy(false); }
  }

  return (
    <li className="rounded-xl border border-gray-200 bg-white p-4 space-y-3" data-testid="enquiry-row">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900">{r.name} <span className="font-normal text-gray-500 text-sm">· {r.phone}</span></p>
          <p className="text-xs text-gray-500">{new Date(r.created_at).toLocaleString()} · {r.reference}{r.topic ? ` · ${r.topic}` : ''}{r.area ? ` · ${r.area}` : ''}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
      </div>
      <p className="whitespace-pre-line text-sm text-gray-800 rounded-lg bg-gray-50 p-3">{r.message}</p>
      <div className="flex flex-wrap gap-2">
        {tel && <a className={editBtn} href={tel}><Phone className="h-4 w-4" aria-hidden="true" />Call</a>}
        {wa && <a className={editBtn} href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" aria-hidden="true" />Open WhatsApp</a>}
        {mail && <a className={editBtn} href={mail}><Mail className="h-4 w-4" aria-hidden="true" />Email</a>}
      </div>
      <label className="block">
        <span className="text-sm font-medium text-gray-800">Notes (staff only)</span>
        <textarea className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base" rows={2} value={notes} maxLength={4000} onChange={e => setNotes(e.target.value)} disabled={disabled} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select className="min-h-[44px] rounded-lg border border-gray-300 px-3 text-sm" value={r.status} disabled={disabled || busy} aria-label="Status"
          onChange={e => void save({ status: e.target.value as EnquiryStatus, notes: notes.trim() || null })}>
          {(Object.keys(STATUS_LABEL) as EnquiryStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <button type="button" className={editBtn} disabled={disabled || busy || notes === (r.notes ?? '')} onClick={() => void save({ notes: notes.trim() || null })}>Save notes</button>
        <button type="button" className={editBtn} disabled={disabled || busy} aria-label="Delete this enquiry"
          onClick={async () => {
            if (!window.confirm('Delete this enquiry (for example spam)? This cannot be undone.')) return;
            try { await deleteEnquiry(r.id); toast.success('Deleted.'); onChanged(); } catch (err) { toast.error(siteErrorMessage(err)); }
          }}><Trash2 className="h-4 w-4" />Delete</button>
        {r.handled_by_name && <span className="text-xs text-gray-500">Last updated by {r.handled_by_name}</span>}
      </div>
    </li>
  );
}

export default function EnquiriesPanel({ rows, actor, disabled, onChanged }: { rows: EnquiryRow[]; actor: Actor; disabled: boolean; onChanged: () => void }) {
  const [show, setShow] = useState<EnquiryStatus | 'all'>('new');
  const shown = show === 'all' ? rows : rows.filter(r => r.status === show);
  const count = (s: EnquiryStatus) => rows.filter(r => r.status === s).length;
  return (
    <div className="space-y-4" data-testid="enquiries-panel">
      <p className="text-sm text-gray-600">Messages from the website's form. Call or open WhatsApp to reply — nothing is sent automatically. Spam limits: 3 a day per phone number, 10 tries an hour per connection, 30 an hour in total.</p>
      <div className="flex flex-wrap gap-2" role="tablist">
        {(['new', 'contacted', 'closed', 'all'] as const).map(s => (
          <button key={s} type="button" role="tab" aria-selected={show === s} onClick={() => setShow(s)}
            className={`min-h-[40px] px-3 rounded-full border text-sm font-medium ${show === s ? 'bg-blue-700 text-white border-blue-700' : 'bg-white border-gray-300'}`}>
            {s === 'all' ? `All (${rows.length})` : `${STATUS_LABEL[s]} (${count(s)})`}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">Nothing here.</p>}
      <ul className="space-y-3">{shown.map(r => <EnquiryCard key={`${r.id}-${r.updated_at}`} r={r} actor={actor} disabled={disabled} onChanged={onChanged} />)}</ul>
    </div>
  );
}
