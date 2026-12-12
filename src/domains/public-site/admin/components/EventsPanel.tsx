/** Events and programmes: the list, and the sheet that adds or edits one. */
import { useMemo, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { CalendarPlus, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { Sheet } from '../../../../components/motion';
import { eventPhase, formatEventDate, lagosToday, slugify, uniqueSlug } from '../../content/events';
import { normaliseMedia } from '../../content/merge';
import { SITE_PATH } from '../../route';
import { EMPTY_EVENT, eventRow, validateEventDraft, type EventDraft, type EventErrors } from '../rules';
import { deleteEvent, saveEvent, siteErrorMessage, type Actor, type EventRow } from '../service';
import MediaField, { editBtn } from './MediaField';

const inputCls = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base disabled:bg-gray-50';
const primary = 'inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-50';

function draftOf(r: EventRow): EventDraft {
  return {
    id: r.id, slug: r.slug, kind: r.kind, title: r.title, startDate: r.start_date, startTime: r.start_time ?? '',
    endDate: r.end_date ?? '', endTime: r.end_time ?? '', location: r.location ?? '', summary: r.summary ?? '',
    description: r.description ?? '', cover: normaliseMedia(r.cover, 'image'), video: normaliseMedia(r.video, 'video'),
    registrationUrl: r.registration_url ?? '', registrationLabel: r.registration_label ?? '', published: r.published,
  };
}

function Labelled({ label, error, children, help }: { label: string; error?: string; children: ReactNode; help?: string }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-gray-800">{label}</span>
      {children}
      {help && !error && <span className="block text-xs text-gray-500 mt-0.5">{help}</span>}
      {error && <span className="block text-xs text-red-700 mt-0.5" role="alert">{error}</span>}
    </label>
  );
}

function EventSheet({ initial, others, actor, onClose, onSaved, disabled }: { initial: EventDraft; others: string[]; actor: Actor; onClose: () => void; onSaved: () => void; disabled: boolean }) {
  const [e, setE] = useState<EventDraft>(initial);
  const [slugTouched, setSlugTouched] = useState(!!initial.id);
  const [errors, setErrors] = useState<EventErrors>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => setE(prev => {
    const next = { ...prev, [k]: v };
    if (k === 'title' && !slugTouched) next.slug = uniqueSlug(slugify(String(v)), others);
    return next;
  });

  async function save(close: () => void) {
    const errs = validateEventDraft(e, others);
    setErrors(errs);
    if (Object.keys(errs).length) { toast.error('Check the highlighted fields.'); return; }
    setBusy(true);
    try {
      await saveEvent(eventRow(e, actor), e.id, actor);
      toast.success(e.published ? 'Saved — it is on the website now.' : 'Saved as a draft (not on the website).');
      onSaved();
      close();
    } catch (err) {
      toast.error(siteErrorMessage(err), { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={onClose} label={initial.id ? 'Edit event' : 'New event'} size="2xl" hasUnsavedInput={JSON.stringify(e) !== JSON.stringify(initial)}>
      {close => (
        <div className="p-4 sm:p-6 space-y-4" data-testid="event-sheet">
          <h2 className="text-lg font-semibold">{initial.id ? 'Edit event or programme' : 'New event or programme'}</h2>
          <div className="flex gap-2">
            {(['event', 'programme'] as const).map(k => (
              <button key={k} type="button" onClick={() => set('kind', k)} className={`min-h-[44px] px-4 rounded-full border text-sm font-medium ${e.kind === k ? 'bg-blue-700 text-white border-blue-700' : 'bg-white border-gray-300'}`}>{k === 'event' ? 'Event' : 'Programme'}</button>
            ))}
          </div>
          <Labelled label="Title" error={errors.title}><input className={inputCls} value={e.title} onChange={x => set('title', x.target.value)} maxLength={200} data-testid="event-title" /></Labelled>
          <Labelled label="Web address" error={errors.slug} help={`${SITE_PATH}/events/${e.slug || '…'}`}>
            <input className={inputCls} value={e.slug} onChange={x => { setSlugTouched(true); set('slug', x.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-')); }} maxLength={80} data-testid="event-slug" />
          </Labelled>
          <div className="grid grid-cols-2 gap-3">
            <Labelled label="Date (start)" error={errors.startDate}><input type="date" className={inputCls} value={e.startDate} onChange={x => set('startDate', x.target.value)} data-testid="event-start" /></Labelled>
            <Labelled label="Time (optional)" error={errors.startTime}><input type="time" className={inputCls} value={e.startTime} onChange={x => set('startTime', x.target.value)} /></Labelled>
            <Labelled label="End date (optional)" error={errors.endDate} help={e.kind === 'programme' ? 'Leave empty for an ongoing programme.' : undefined}><input type="date" className={inputCls} value={e.endDate} onChange={x => set('endDate', x.target.value)} /></Labelled>
            <Labelled label="End time (optional)" error={errors.endTime}><input type="time" className={inputCls} value={e.endTime} onChange={x => set('endTime', x.target.value)} /></Labelled>
          </div>
          <p className="text-xs text-gray-500">Dates and times are Nigerian time (WAT).</p>
          <Labelled label="Place" error={errors.location}><input className={inputCls} value={e.location} onChange={x => set('location', x.target.value)} maxLength={220} /></Labelled>
          <Labelled label="Summary (on the event card)" error={errors.summary}><textarea className={inputCls} rows={2} value={e.summary} onChange={x => set('summary', x.target.value)} maxLength={450} /></Labelled>
          <Labelled label="Full description" error={errors.description} help="Leave a blank line between paragraphs."><textarea className={inputCls} rows={8} value={e.description} onChange={x => set('description', x.target.value)} maxLength={10200} data-testid="event-description" /></Labelled>
          <MediaField label="Cover picture" kind="image" value={e.cover} onChange={v => set('cover', v)} testId="event-cover" />
          <MediaField label="Video (optional)" kind="video" value={e.video} onChange={v => set('video', v)} testId="event-video" />
          <div className="grid sm:grid-cols-2 gap-3">
            <Labelled label="Registration or contact link (optional)" error={errors.registrationUrl} help="https://…, mailto:… or tel:…"><input className={inputCls} value={e.registrationUrl} onChange={x => set('registrationUrl', x.target.value)} maxLength={520} /></Labelled>
            <Labelled label="Button text" error={errors.registrationLabel}><input className={inputCls} value={e.registrationLabel} placeholder="Register" onChange={x => set('registrationLabel', x.target.value)} maxLength={70} /></Labelled>
          </div>
          <label className="flex items-center gap-3 min-h-[44px] rounded-lg bg-lime-50 px-3">
            <input type="checkbox" className="h-5 w-5" checked={e.published} onChange={x => set('published', x.target.checked)} data-testid="event-published" />
            <span className="text-sm font-medium">Published — show it on the website (as soon as it is saved)</span>
          </label>
          <div className="flex flex-wrap gap-2 pt-2">
            <button type="button" className={primary} disabled={busy || disabled} onClick={() => void save(close)} data-testid="event-save">{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className={editBtn} onClick={close}>Cancel</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export default function EventsPanel({ rows, actor, disabled, onChanged }: { rows: EventRow[]; actor: Actor; disabled: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState<EventDraft | null>(null);
  const today = lagosToday();
  const slugs = useMemo(() => rows.map(r => r.slug), [rows]);

  async function remove(r: EventRow) {
    if (!window.confirm(`Delete "${r.title}"? It disappears from the website.`)) return;
    try { await deleteEvent(r.id); toast.success('Deleted.'); onChanged(); } catch (err) { toast.error(siteErrorMessage(err)); }
  }

  return (
    <div className="space-y-4" data-testid="events-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-600">Published events appear on the website as soon as they are saved; drafts stay hidden.</p>
        <button type="button" className={primary} disabled={disabled} onClick={() => setEditing({ ...EMPTY_EVENT })} data-testid="event-add"><CalendarPlus className="h-4 w-4" aria-hidden="true" />Add event or programme</button>
      </div>
      {rows.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">No events yet.</p>}
      <ul className="space-y-2">
        {rows.map(r => {
          const phase = eventPhase({ kind: r.kind, startDate: r.start_date, endDate: r.end_date }, today);
          return (
            <li key={r.id} className="rounded-xl border border-gray-200 bg-white p-3 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-gray-900 truncate">{r.title}</p>
                <p className="text-xs text-gray-600">{formatEventDate({ kind: r.kind, startDate: r.start_date, startTime: r.start_time, endDate: r.end_date, endTime: r.end_time })} · {r.kind === 'programme' ? 'Programme' : 'Event'} · {phase === 'past' ? 'Past' : 'Upcoming / on now'}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${r.published ? 'bg-lime-100 text-lime-800' : 'bg-gray-100 text-gray-600'}`}>{r.published ? 'Published' : 'Draft'}</span>
              <div className="flex gap-1.5">
                {r.published && <a className={editBtn} href={`${SITE_PATH}/events/${r.slug}`} target="_blank" rel="noopener noreferrer" aria-label="View on the website"><ExternalLink className="h-4 w-4" /></a>}
                <button type="button" className={editBtn} disabled={disabled} onClick={() => setEditing(draftOf(r))}><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
                <button type="button" className={editBtn} disabled={disabled} onClick={() => void remove(r)} aria-label={`Delete ${r.title}`}><Trash2 className="h-4 w-4" /></button>
              </div>
            </li>
          );
        })}
      </ul>
      {editing && <EventSheet initial={editing} others={slugs.filter(s => s !== editing.slug || !editing.id)} actor={actor} disabled={disabled} onClose={() => setEditing(null)} onSaved={onChanged} />}
    </div>
  );
}
