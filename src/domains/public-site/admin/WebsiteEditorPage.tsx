/**
 * Settings -> Website: the editor of the public website (/astrohealth).
 *
 *   Content     every part's words, pictures and videos (schema-driven), as a
 *               DRAFT; "Save draft" keeps it, "Publish" puts every draft on
 *               the website at once.
 *   Events      events and programmes (published ones show as soon as saved).
 *   Uploads     pictures (shrunk on the device) and videos (at most 50 MB).
 *   Enquiries   the website form's messages (new / contacted / closed).
 *
 * Online only: it writes straight to the cloud (no device database). Who may
 * edit: rules.ts canEditWebsite (the server checks the same).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronDown, ExternalLink, Globe, RotateCcw, Save, Send, WifiOff } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { DEFAULT_CONTENT } from '../content/defaults';
import { normaliseSection, sameValue } from '../content/merge';
import { SECTIONS, SECTION_KEYS, type SectionKey } from '../content/schema';
import { SITE_PATH } from '../route';
import { canEditWebsite, sectionProblems } from './rules';
import {
  listEnquiries, listEvents, listMedia, loadContentRows, publishSite, saveDrafts, siteErrorMessage, SiteEditError,
  type ContentRow, type EnquiryRow, type EventRow, type MediaRow,
} from './service';
import FieldsEditor from './components/FieldEditor';
import { MediaLibraryContext, editBtn } from './components/MediaField';
import EventsPanel from './components/EventsPanel';
import EnquiriesPanel from './components/EnquiriesPanel';
import MediaPanel from './components/MediaPanel';

type Obj = Record<string, unknown>;
type Tab = 'content' | 'events' | 'media' | 'enquiries';
const TAB_LABEL: Record<Tab, string> = { content: 'Content', events: 'Events', media: 'Uploads', enquiries: 'Enquiries' };
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const primary = 'inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-50';
const green = 'inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-lime-500 text-slate-950 text-sm font-semibold hover:bg-lime-400 disabled:opacity-50';

function valuesFrom(rows: ContentRow[]): Record<SectionKey, Obj> {
  const byKey = new Map(rows.map(r => [r.key, r]));
  const out = {} as Record<SectionKey, Obj>;
  for (const k of SECTION_KEYS) {
    const r = byKey.get(k);
    out[k] = clone(normaliseSection(k, r ? r.draft : DEFAULT_CONTENT[k]) as unknown as Obj);
  }
  return out;
}

export default function WebsiteEditorPage() {
  const { user } = useAuth();
  const online = useOnline();
  const canEdit = canEditWebsite(user?.role);
  const actor = useMemo(() => ({ id: user?.id ?? null, name: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || null }), [user?.id, user?.firstName, user?.lastName]);
  const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '');

  const [tab, setTab] = useState<Tab>('content');
  const [state, setState] = useState<'loading' | 'ready' | 'not_installed' | 'error'>('loading');
  const [problem, setProblem] = useState('');
  const [rows, setRows] = useState<ContentRow[]>([]);
  const [values, setValues] = useState<Record<SectionKey, Obj> | null>(null);
  const [saved, setSaved] = useState<Record<SectionKey, Obj> | null>(null);
  const [open, setOpen] = useState<SectionKey | null>('hero');
  const [busy, setBusy] = useState<'save' | 'publish' | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryRow[]>([]);

  const loadAll = useCallback(async () => {
    setProblem('');
    try {
      const [c, ev, me, en] = await Promise.all([loadContentRows(), listEvents(), listMedia(), listEnquiries()]);
      setRows(c);
      const v = valuesFrom(c);
      setValues(clone(v));
      setSaved(v);
      setEvents(ev);
      setMedia(me);
      setEnquiries(en);
      setState('ready');
    } catch (e) {
      const code = e instanceof SiteEditError ? e.code : '';
      setProblem(siteErrorMessage(e));
      setState(code === 'not_installed' ? 'not_installed' : 'error');
      if (!values) { const v = valuesFrom([]); setValues(clone(v)); setSaved(v); }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (canEdit) void loadAll(); }, [canEdit, loadAll]);

  const refresh = {
    events: () => listEvents().then(setEvents).catch(e => toast.error(siteErrorMessage(e))),
    media: () => listMedia().then(setMedia).catch(e => toast.error(siteErrorMessage(e))),
    enquiries: () => listEnquiries().then(setEnquiries).catch(e => toast.error(siteErrorMessage(e))),
  };

  const dirtyKeys = useMemo(() => (values && saved ? SECTION_KEYS.filter(k => !sameValue(values[k], saved[k])) : []), [values, saved]);
  const unpublished = useMemo(() => {
    if (dirtyKeys.length) return true;
    return rows.some(r => !r.published || !sameValue(normaliseSection(r.key as SectionKey, r.draft), normaliseSection(r.key as SectionKey, r.published)));
  }, [rows, dirtyKeys]);
  const lastPublished = rows.map(r => r.published_at).filter(Boolean).sort().pop() ?? null;
  const disabled = !online || state !== 'ready' || busy !== null;

  if (!canEdit) {
    return (
      <div className="p-6 max-w-xl">
        <h1 className="text-xl font-bold">Website</h1>
        <p className="mt-2 text-gray-600">Only coordinators and administrators (the members who manage home care) edit the website.</p>
        <a href={SITE_PATH} target="_blank" rel="noopener noreferrer" className={`${editBtn} mt-4`}><ExternalLink className="h-4 w-4" />View the website</a>
      </div>
    );
  }

  async function saveDirty(): Promise<boolean> {
    if (!values) return false;
    const problems = dirtyKeys.flatMap(k => sectionProblems(SECTIONS.find(s => s.key === k)!, values[k]).map(p => `${SECTIONS.find(s => s.key === k)!.title}: ${p}`));
    if (problems.length) {
      toast.error(problems.slice(0, 4).join('\n') + (problems.length > 4 ? `\n…and ${problems.length - 4} more.` : ''), { duration: 10000 });
      setOpen(dirtyKeys.find(k => sectionProblems(SECTIONS.find(s => s.key === k)!, values[k]).length) ?? open);
      return false;
    }
    await saveDrafts(dirtyKeys.map(k => ({ key: k, draft: values[k] })), actor);
    return true;
  }

  async function onSave() {
    setBusy('save');
    try {
      if (await saveDirty()) { toast.success('Draft saved. The website changes when you press Publish.'); await reloadContent(); }
    } catch (e) { toast.error(siteErrorMessage(e), { duration: 8000 }); } finally { setBusy(null); }
  }

  async function reloadContent() {
    const c = await loadContentRows();
    setRows(c);
    const v = valuesFrom(c);
    // The fields are locked while saving, so nothing was typed meanwhile.
    setSaved(v);
    setValues(clone(v));
  }

  async function onPublish() {
    if (!window.confirm('Publish? Everything in the drafts goes on the public website now.')) return;
    setBusy('publish');
    try {
      if (!(await saveDirty())) return;
      const r = await publishSite(actor.name);
      toast.success(r.published ? 'Published. The website now shows your changes.' : 'Published. Nothing had changed.');
      await reloadContent();
    } catch (e) { toast.error(siteErrorMessage(e), { duration: 8000 }); } finally { setBusy(null); }
  }

  const newCount = enquiries.filter(e => e.status === 'new').length;

  return (
    <MediaLibraryContext.Provider value={{ rows: media, supabaseUrl, actor, disabled, onUploaded: row => setMedia(m => [row, ...m]) }}>
      <div className="max-w-5xl mx-auto p-3 sm:p-6 space-y-4" data-testid="website-editor">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><Globe className="h-6 w-6 text-blue-700" aria-hidden="true" />Website</h1>
            <p className="text-sm text-gray-600">AstroHealth Services — Home Care, at <a className="text-blue-700 underline" href={SITE_PATH} target="_blank" rel="noopener noreferrer">{typeof window !== 'undefined' ? window.location.host : ''}{SITE_PATH}</a></p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={SITE_PATH} target="_blank" rel="noopener noreferrer" className={editBtn} data-testid="view-site"><ExternalLink className="h-4 w-4" aria-hidden="true" />View site</a>
            {tab === 'content' && (
              <>
                <button type="button" className={primary} disabled={disabled || dirtyKeys.length === 0} onClick={() => void onSave()} data-testid="site-save"><Save className="h-4 w-4" aria-hidden="true" />{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
                <button type="button" className={green} disabled={disabled || !unpublished} onClick={() => void onPublish()} data-testid="site-publish"><Send className="h-4 w-4" aria-hidden="true" />{busy === 'publish' ? 'Publishing…' : 'Publish'}</button>
              </>
            )}
          </div>
        </div>

        {!online && <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status"><WifiOff className="h-4 w-4" aria-hidden="true" />You are offline. The website editor saves straight to the cloud: connect to the internet to edit, upload or publish.</p>}
        {state === 'not_installed' && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{problem}</p>}
        {state === 'error' && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{problem} <button type="button" className="underline font-semibold" onClick={() => void loadAll()}>Try again</button></p>}
        {state === 'ready' && tab === 'content' && (
          <p className="text-sm text-gray-600" data-testid="publish-status">
            {dirtyKeys.length ? `${dirtyKeys.length} part${dirtyKeys.length > 1 ? 's' : ''} changed — not saved yet. ` : ''}
            {unpublished ? 'The website does not show the latest drafts until you press Publish.' : 'The website shows everything here.'}
            {lastPublished ? ` Last published ${new Date(lastPublished).toLocaleString()}.` : ' Not published yet: the website shows the starter text.'}
          </p>
        )}

        <div className="flex gap-1 overflow-x-auto border-b border-gray-200" role="tablist">
          {(Object.keys(TAB_LABEL) as Tab[]).map(t => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`site-tab-${t}`}
              className={`min-h-[44px] px-4 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap ${tab === t ? 'border-blue-700 text-blue-800' : 'border-transparent text-gray-600'}`}>
              {TAB_LABEL[t]}{t === 'enquiries' && newCount > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-xs text-white">{newCount}</span>}
            </button>
          ))}
        </div>

        {state === 'loading' && <p className="text-sm text-gray-500">Loading…</p>}

        {tab === 'content' && values && state !== 'loading' && (
          <ul className="space-y-2">
            {SECTIONS.map(def => {
              const isOpen = open === def.key;
              const dirty = dirtyKeys.includes(def.key);
              return (
                <li key={def.key} className="rounded-xl border border-gray-200 bg-white" data-testid={`section-${def.key}`}>
                  <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left min-h-[56px]" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : def.key)}>
                    <span>
                      <span className="font-semibold text-gray-900">{def.title}</span>
                      {dirty && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Changed</span>}
                      <span className="block text-xs text-gray-500">{def.description}</span>
                    </span>
                    <ChevronDown className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  {isOpen && (
                    <div className="border-t border-gray-100 p-4 space-y-4">
                      <FieldsEditor fields={def.fields} value={values[def.key]} disabled={disabled} testId={`f-${def.key}`}
                        onChange={v => setValues(prev => (prev ? { ...prev, [def.key]: v } : prev))} />
                      <button type="button" className={editBtn} disabled={disabled}
                        onClick={() => { if (window.confirm(`Put the starter text back in "${def.title}"? (Saved only when you press Save draft.)`)) setValues(prev => (prev ? { ...prev, [def.key]: clone(DEFAULT_CONTENT[def.key]) as unknown as Obj } : prev)); }}>
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />Starter text
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {tab === 'events' && state === 'ready' && <EventsPanel rows={events} actor={actor} disabled={disabled} onChanged={() => void refresh.events()} />}
        {tab === 'media' && state === 'ready' && <MediaPanel rows={media} disabled={disabled} onChanged={() => void refresh.media()} />}
        {tab === 'enquiries' && state === 'ready' && <EnquiriesPanel rows={enquiries} actor={actor} disabled={disabled} onChanged={() => void refresh.enquiries()} />}
      </div>
    </MediaLibraryContext.Provider>
  );
}
