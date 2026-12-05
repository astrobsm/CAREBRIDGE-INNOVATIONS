/**
 * "Weekly updates" on the patient's plan link: every update the practice has
 * sent, newest first, readable in full, with the photos the clinician
 * included (fetched one update at a time, when opened). An update that
 * includes HIV information never appears here; one neutral line stands in
 * its place.
 */
import { useEffect, useState } from 'react';
import type { LinkApi, LinkReportPhoto } from './api';
import { updateViews, type UpdateView } from './updateViews';

const day = (s?: string | null) => {
  if (!s) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
};
const imgSrc = (p: LinkReportPhoto) => (/^image\/(jpeg|png|webp)$/.test(p.mime) && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data.slice(0, 64)) ? `data:${p.mime};base64,${p.data}` : null);

function Photos({ api, token, pin, id }: { api: LinkApi; token: string; pin: string; id: string }) {
  const [photos, setPhotos] = useState<LinkReportPhoto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.reportPhotos(token, pin, id)
      .then(r => { if (live) { if (r.ok) setPhotos(r.photos); else setError('The photos could not be shown.'); } })
      .catch(() => { if (live) setError('No connection: the photos could not be loaded.'); });
    return () => { live = false; };
  }, [api, token, pin, id]);
  if (error) return <p className="text-xs text-gray-600">{error}</p>;
  if (!photos) return <p className="text-xs text-gray-600" role="status">Loading photos…</p>;
  return (
    <div className="grid grid-cols-2 gap-2">
      {photos.map(p => {
        const src = imgSrc(p);
        return src ? (
          <figure key={p.id}>
            <img src={src} alt={p.caption || 'Photo from a visit'} className="w-full rounded-lg border" />
            {p.caption && <figcaption className="text-xs text-gray-700 mt-0.5">{p.caption}</figcaption>}
          </figure>
        ) : null;
      })}
    </div>
  );
}

function Update({ u, api, token, pin }: { u: UpdateView; api: LinkApi; token: string; pin: string }) {
  const [open, setOpen] = useState(false);
  if (u.kind === 'private') {
    return <li className="rounded-xl border border-gray-200 p-3 text-sm text-gray-700" data-testid="hc-update-private">{u.line} <span className="text-gray-500">{day(u.sentAt)}</span></li>;
  }
  return (
    <li className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="hc-update">
      <button type="button" className="w-full text-left" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="block font-semibold text-gray-900">{u.title}</span>
        <span className="block text-xs text-gray-600">{day(u.periodStart)} – {day(u.periodEnd)} · sent {day(u.sentAt)}{u.photoCount ? ` · ${u.photoCount} photo${u.photoCount === 1 ? '' : 's'}` : ''}</span>
      </button>
      {open && (
        <div className="space-y-2 text-sm text-gray-800">
          {u.greeting && <p>{u.greeting}</p>}
          {u.sections.map((s, i) => (
            <div key={i}>
              {s.title && <p className="font-semibold">{s.title}</p>}
              <ul className="list-disc pl-5 space-y-0.5">{s.lines.map((l, j) => <li key={j}>{l}</li>)}</ul>
            </div>
          ))}
          {u.closing && <p className="whitespace-pre-line">{u.closing}</p>}
          {u.photoCount > 0 && <Photos api={api} token={token} pin={pin} id={u.id} />}
        </div>
      )}
    </li>
  );
}

export default function WeeklyUpdates({ api, token, pin }: { api: LinkApi; token: string; pin: string }) {
  const [updates, setUpdates] = useState<UpdateView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.reports(token, pin)
      .then(r => { if (live) { if (r.ok) setUpdates(updateViews(r.reports)); else setError(r.error === 'not_available' ? null : 'The weekly updates could not be shown.'); } })
      .catch(() => { if (live) setError('No connection: the weekly updates could not be loaded.'); });
    return () => { live = false; };
  }, [api, token, pin]);
  // Nothing sent yet (or a link that is not the patient's): no section at all.
  if ((!updates && !error) || (updates && updates.length === 0)) return null;
  return (
    <section className="rounded-xl border border-teal-200 bg-teal-50/40 p-3 space-y-2" data-testid="hc-weekly-updates">
      <h2 className="text-base font-semibold text-gray-900">Weekly updates</h2>
      {error && <p className="text-sm text-gray-600">{error}</p>}
      {updates && updates.length > 0 && <ul className="space-y-2">{updates.map(u => <Update key={u.id} u={u} api={api} token={token} pin={pin} />)}</ul>}
    </section>
  );
}
