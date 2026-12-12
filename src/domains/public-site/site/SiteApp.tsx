/**
 * The public website: AstroHealth Services - Home Care (/astrohealth).
 *
 * Content: the published content from app_site_public() over the starter
 * text (content/merge.ts). The last copy read is kept on this device
 * (localStorage, public content only), so a second visit draws at once and
 * still works on a dropped connection; the fresh copy replaces it when it
 * arrives. A first visit waits briefly for the server, then shows the
 * starter text if the server is slow or not set up.
 *
 * Pages: / (home), /events, /events/<slug>. Moving between them does not
 * reload (history.pushState); the browser's back button works.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LazyMotion, MotionConfig, domAnimation } from 'framer-motion';
import { mergeContent } from '../content/merge';
import { lagosToday } from '../content/events';
import { createSiteApi, parsePublicSite, siteEnvConfig, type PublicSiteData, type SiteApi } from '../api';
import { parseSitePath, SITE_PATH, type SiteView } from '../route';
import Header from './Header';
import Hero from './Hero';
import { Faq, Gallery, HowItWorks, Services, Team, WhyUs } from './Sections';
import { EventDetail, EventsPage, EventsStrip, PageBanner } from './Events';
import { Contact } from './Contact';
import { FloatingWhatsApp, Footer } from './Footer';
import { SiteLink, SiteNavContext } from './ui';

export const CACHE_KEY = 'astrohealth.site.public.v1';
const FIRST_VISIT_WAIT_MS = 3500;

function readCache(): unknown {
  try { const s = localStorage.getItem(CACHE_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}
function writeCache(raw: unknown) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(raw)); } catch { /* full or blocked: fine */ }
}

function setMeta(name: string, content: string, attr: 'name' | 'property' = 'name') {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, name); document.head.appendChild(el); }
  el.content = content;
}

export default function SiteApp({ api: apiProp }: { api?: SiteApi } = {}) {
  const env = useMemo(() => siteEnvConfig(), []);
  const api = useMemo(() => apiProp ?? createSiteApi(env), [apiProp, env]);
  const [data, setData] = useState<PublicSiteData | null>(() => { const c = readCache(); return c ? parsePublicSite(c) : null; });
  const [settled, setSettled] = useState(() => data !== null);
  const [view, setView] = useState<SiteView>(() => parseSitePath(window.location.pathname));
  const [today, setToday] = useState(() => lagosToday());

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => { if (alive) setSettled(true); }, FIRST_VISIT_WAIT_MS);
    api.loadRaw()
      .then(raw => { if (!alive) return; writeCache(raw); setData(parsePublicSite(raw)); })
      .catch(() => { /* keep the copy on this device, or the starter text */ })
      .finally(() => { if (alive) { setSettled(true); clearTimeout(t); } });
    const tick = setInterval(() => setToday(lagosToday()), 60_000);
    return () => { alive = false; clearTimeout(t); clearInterval(tick); };
  }, [api]);

  const scrollToHash = useCallback((hash: string, smooth: boolean) => {
    if (!hash) { window.scrollTo({ top: 0, behavior: 'auto' }); return; }
    const el = document.getElementById(decodeURIComponent(hash.replace(/^#/, '')));
    if (el) el.scrollIntoView({ behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto', block: 'start' });
  }, []);

  const go = useCallback((href: string) => {
    const url = new URL(href, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.toLowerCase().startsWith(SITE_PATH)) { window.location.assign(href); return; }
    const samePage = url.pathname === window.location.pathname;
    window.history.pushState({}, '', url.pathname + url.search + url.hash);
    setView(parseSitePath(url.pathname));
    if (samePage) scrollToHash(url.hash, true);
    else requestAnimationFrame(() => requestAnimationFrame(() => scrollToHash(url.hash, false)));
  }, [scrollToHash]);

  useEffect(() => {
    const onPop = () => setView(parseSitePath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // A first visit to /astrohealth#contact: scroll once the content is drawn.
  useEffect(() => {
    if (settled && window.location.hash) requestAnimationFrame(() => scrollToHash(window.location.hash, false));
  }, [settled, scrollToHash]);

  const content = useMemo(() => mergeContent(data?.content ?? {}), [data]);
  const events = data?.events ?? [];
  const event = view.name === 'event' ? events.find(e => e.slug === view.slug) ?? null : null;

  useEffect(() => {
    const base = content.seo.title || content.brand.name;
    const title = view.name === 'event' && event ? `${event.title} — ${content.brand.name}`
      : view.name === 'events' ? `${content.events.heading || 'Events'} — ${content.brand.name}` : base;
    document.title = title;
    const desc = view.name === 'event' && event?.summary ? event.summary : content.seo.description;
    if (desc) { setMeta('description', desc); setMeta('og:description', desc, 'property'); }
    setMeta('og:title', title, 'property');
  }, [content, view, event]);

  const nav = useMemo(() => ({ go, supabaseUrl: env.url }), [go, env.url]);

  return (
    <SiteNavContext.Provider value={nav}>
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="user">
          <a href="#site-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-slate-900">Skip to the content</a>
          <div className="min-h-screen bg-white font-sans antialiased" data-testid="public-site">
            <Header content={content} />
            <main id="site-main" className="!pb-0">
              {view.name === 'home' && (
                <>
                  <Hero content={content} />
                  {settled ? (
                    <>
                      <Services c={content.services} />
                      <HowItWorks c={content.how} />
                      <WhyUs c={content.why} />
                      <EventsStrip c={content.events} events={events} today={today} />
                      <Team c={content.team} />
                      <Gallery c={content.gallery} />
                      <Faq c={content.faq} />
                      <Contact content={content} api={api} />
                    </>
                  ) : (
                    <div className="py-24 flex justify-center" aria-busy="true" aria-label="Loading">
                      <span className="h-10 w-10 rounded-full border-4 border-blue-200 border-t-blue-700 animate-spin" />
                    </div>
                  )}
                </>
              )}
              {view.name === 'events' && <EventsPage c={content.events} events={events} today={today} />}
              {view.name === 'event' && <EventDetail e={event} today={today} brandName={content.brand.name} notFound={settled && !event} />}
              {view.name === 'not_found' && (
                <>
                  <PageBanner title="Page not found" />
                  <div className="mx-auto max-w-3xl px-4 py-16 text-slate-600">
                    <p>This page does not exist.</p>
                    <SiteLink href={SITE_PATH} className="mt-4 inline-block font-semibold text-blue-700">Go to the home page</SiteLink>
                  </div>
                </>
              )}
            </main>
            {view.name !== 'home' && <div className="bg-[#050b1f]"><Contact content={content} api={api} /></div>}
            <Footer content={content} />
            <FloatingWhatsApp content={content} />
          </div>
        </MotionConfig>
      </LazyMotion>
    </SiteNavContext.Provider>
  );
}
