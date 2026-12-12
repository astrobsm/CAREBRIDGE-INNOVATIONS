/** Events and programmes: the cards, the home-page strip, the list page and an event's own page. */
import { ArrowLeft, ArrowRight, CalendarDays, ExternalLink, MapPin, Share2 } from 'lucide-react';
import type { SiteContent } from '../content/defaults';
import { dateBadge, eventPhase, formatEventDate, splitEvents, type SiteEvent } from '../content/events';
import { SITE_PATH } from '../route';
import { BTN_BLUE, BTN_GREEN, Paragraphs, Reveal, SectionHeading, SiteImage, SiteLink, SiteVideo } from './ui';

const PHASE_LABEL = { upcoming: 'Upcoming', today: 'Today', ongoing: 'On now', past: 'Past' } as const;
const eventHref = (e: SiteEvent) => `${SITE_PATH}/events/${e.slug}`;

export function EventCard({ e, today, i = 0 }: { e: SiteEvent; today: string; i?: number }) {
  const phase = eventPhase(e, today);
  const b = dateBadge(e.startDate);
  return (
    <Reveal as="li" delay={Math.min(i, 5) * 0.06}>
      <SiteLink href={eventHref(e)} data-testid="event-card"
        className="group flex h-full flex-col overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200 shadow-sm transition hover:-translate-y-1 hover:shadow-xl hover:shadow-blue-900/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/40">
        <div className="relative aspect-[16/9] overflow-hidden bg-gradient-to-br from-[#050b1f] via-blue-900 to-blue-700">
          {e.cover
            ? <SiteImage media={e.cover} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" sizes="(min-width: 1024px) 360px, (min-width: 640px) 48vw, 92vw" alt="" />
            : <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center"><CalendarDays className="h-14 w-14 text-white/20" /></div>}
          <div className="absolute left-4 top-4 rounded-2xl bg-white/95 px-3 py-2 text-center shadow-lg">
            <div className="text-xl font-extrabold leading-none text-slate-900">{b.day}</div>
            <div className="mt-0.5 text-[11px] font-bold tracking-wider text-blue-700">{b.month}</div>
          </div>
          <span className={`absolute right-4 top-4 rounded-full px-3 py-1 text-xs font-bold ${phase === 'past' ? 'bg-slate-900/70 text-slate-200' : 'bg-lime-400 text-slate-950'}`}>
            {e.kind === 'programme' ? 'Programme · ' : ''}{PHASE_LABEL[phase]}
          </span>
        </div>
        <div className="flex flex-1 flex-col p-5 sm:p-6">
          <h3 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition">{e.title}</h3>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600"><CalendarDays className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />{formatEventDate(e)}</p>
          {e.location && <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600"><MapPin className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />{e.location}</p>}
          {e.summary && <p className="mt-3 text-slate-600 leading-relaxed line-clamp-3">{e.summary}</p>}
          <span className="mt-auto pt-4 inline-flex items-center gap-1 text-sm font-semibold text-blue-700">Read more<ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden="true" /></span>
        </div>
      </SiteLink>
    </Reveal>
  );
}

/** The home page's strip: up to three upcoming events, and a link to them all. */
export function EventsStrip({ c, events, today }: { c: SiteContent['events']; events: SiteEvent[]; today: string }) {
  if (!c.show) return null;
  const { upcoming, past } = splitEvents(events, today);
  const shown = upcoming.slice(0, 3);
  return (
    <section id="events" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading title={c.heading} intro={c.intro} />
        {shown.length > 0
          ? <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{shown.map((e, i) => <EventCard key={e.slug} e={e} today={today} i={i} />)}</ul>
          : c.emptyText && <Reveal><p className="mx-auto max-w-xl rounded-3xl bg-slate-50 px-6 py-10 text-center text-slate-600 ring-1 ring-slate-200">{c.emptyText}</p></Reveal>}
        {(upcoming.length > 3 || past.length > 0) && (
          <div className="mt-10 text-center">
            <SiteLink href={`${SITE_PATH}/events`} className={BTN_BLUE} data-testid="all-events">See all events<ArrowRight className="h-5 w-5" aria-hidden="true" /></SiteLink>
          </div>
        )}
      </div>
    </section>
  );
}

/** /astrohealth/events: everything upcoming, then the past. */
export function EventsPage({ c, events, today }: { c: SiteContent['events']; events: SiteEvent[]; today: string }) {
  const { upcoming, past } = splitEvents(events, today);
  return (
    <>
      <PageBanner title={c.heading || 'Events'} intro={c.intro} />
      <section className="bg-slate-50 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="text-2xl font-extrabold text-slate-900 mb-6">{c.upcomingHeading || 'Coming up'}</h2>
          {upcoming.length > 0
            ? <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{upcoming.map((e, i) => <EventCard key={e.slug} e={e} today={today} i={i} />)}</ul>
            : <p className="rounded-3xl bg-white px-6 py-10 text-center text-slate-600 ring-1 ring-slate-200">{c.emptyText}</p>}
          {past.length > 0 && (
            <>
              <h2 className="mt-16 text-2xl font-extrabold text-slate-900 mb-6">{c.pastHeading || 'Past events'}</h2>
              <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{past.map((e, i) => <EventCard key={e.slug} e={e} today={today} i={i} />)}</ul>
            </>
          )}
        </div>
      </section>
    </>
  );
}

export function PageBanner({ title, intro, back }: { title: string; intro?: string; back?: { href: string; label: string } }) {
  return (
    <section className="relative overflow-hidden bg-[#02040c] pt-28 pb-14 sm:pt-32 sm:pb-16 text-white">
      <div aria-hidden="true" className="absolute left-1/2 top-[-10rem] h-[26rem] w-[26rem] -translate-x-1/2 rounded-full bg-blue-600/40 blur-[110px]" />
      <div aria-hidden="true" className="absolute right-[-8rem] bottom-[-10rem] h-[20rem] w-[20rem] rounded-full bg-lime-400/15 blur-[100px]" />
      <div className="relative mx-auto max-w-4xl px-4 sm:px-6">
        {back && <SiteLink href={back.href} className="inline-flex items-center gap-1.5 text-sm font-semibold text-lime-300 hover:text-lime-200 mb-5"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{back.label}</SiteLink>}
        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">{title}</h1>
        {intro && <p className="mt-4 max-w-2xl text-lg text-slate-300 whitespace-pre-line">{intro}</p>}
      </div>
    </section>
  );
}

/** /astrohealth/events/<slug> */
export function EventDetail({ e, today, brandName, notFound }: { e: SiteEvent | null; today: string; brandName: string; notFound: boolean }) {
  if (!e) {
    return (
      <>
        <PageBanner title={notFound ? 'Event not found' : 'Loading…'} back={{ href: `${SITE_PATH}/events`, label: 'All events' }} />
        {notFound && <p className="mx-auto max-w-3xl px-4 py-16 text-slate-600">This event is not on the website (it may have been removed). See all events for what is on.</p>}
      </>
    );
  }
  const phase = eventPhase(e, today);
  const url = typeof window !== 'undefined' ? `${window.location.origin}${eventHref(e)}` : eventHref(e);
  const share = `https://wa.me/?text=${encodeURIComponent(`${e.title} — ${brandName}\n${url}`)}`;
  return (
    <article data-testid="event-detail">
      <PageBanner title={e.title} back={{ href: `${SITE_PATH}/events`, label: 'All events' }} />
      <div className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className={`rounded-full px-3 py-1 font-bold ${phase === 'past' ? 'bg-slate-200 text-slate-700' : 'bg-lime-300 text-slate-950'}`}>{e.kind === 'programme' ? 'Programme · ' : ''}{PHASE_LABEL[phase]}</span>
            <span className="inline-flex items-center gap-1.5 text-slate-700"><CalendarDays className="h-4 w-4 text-blue-700" aria-hidden="true" />{formatEventDate(e)}</span>
            {e.location && <span className="inline-flex items-center gap-1.5 text-slate-700"><MapPin className="h-4 w-4 text-blue-700" aria-hidden="true" />{e.location}</span>}
          </div>
          {e.cover && (
            <Reveal className="mt-8 overflow-hidden rounded-3xl ring-1 ring-slate-200 bg-slate-100">
              <SiteImage media={e.cover} className="w-full h-auto" sizes="(min-width: 896px) 860px, 100vw" eager alt="" />
            </Reveal>
          )}
          {e.summary && <p className="mt-8 text-xl text-slate-800 leading-relaxed font-medium whitespace-pre-line">{e.summary}</p>}
          {e.description && <Paragraphs text={e.description} className="mt-6 space-y-4 text-slate-700 leading-relaxed text-base sm:text-lg" />}
          {e.video && <SiteVideo media={e.video} className="mt-8 aspect-video w-full rounded-3xl" title={e.title} />}
          <div className="mt-10 flex flex-col sm:flex-row gap-3">
            {e.registrationUrl && phase !== 'past' && (
              <a href={e.registrationUrl} target={/^https?:/i.test(e.registrationUrl) ? '_blank' : undefined} rel="noopener noreferrer" className={BTN_GREEN} data-testid="event-register">
                {e.registrationLabel || 'Register'}<ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            )}
            <a href={share} target="_blank" rel="noopener noreferrer" className={`${BTN_BLUE}`}><Share2 className="h-4 w-4" aria-hidden="true" />Share on WhatsApp</a>
          </div>
        </div>
      </div>
    </article>
  );
}
