/** The home page's middle sections: services, how it works, why us, team, gallery and FAQs. */
import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { ArrowRight, ChevronDown, Play, X } from 'lucide-react';
import type { GalleryItem, SiteContent } from '../content/defaults';
import { BUILTIN_LOGO } from '../content/schema';
import { JOIN_URL } from './Header';
import { SiteIcon } from './icons';
import { BTN_GREEN, EASE, Reveal, SectionHeading, SiteImage, SiteVideo } from './ui';

export function Services({ c }: { c: SiteContent['services'] }) {
  if (!c.show || (c.items.length === 0 && !c.heading)) return null;
  return (
    <section id="services" className="scroll-mt-20 bg-slate-50 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading title={c.heading} intro={c.intro} />
        <ul className="grid gap-4 sm:gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {c.items.map((s, i) => (
            <Reveal as="li" key={`${s.title}-${i}`} delay={Math.min(i, 5) * 0.06}
              className="group relative overflow-hidden rounded-3xl bg-white p-6 sm:p-7 shadow-sm ring-1 ring-slate-200/80 transition hover:-translate-y-1 hover:shadow-xl hover:shadow-blue-900/10">
              <div aria-hidden="true" className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gradient-to-br from-blue-600/10 to-lime-400/20 transition group-hover:scale-150" />
              <span className="relative inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-700 to-blue-500 text-white shadow-lg shadow-blue-700/30">
                <SiteIcon name={s.icon} className="h-6 w-6" />
              </span>
              {s.title && <h3 className="relative mt-5 text-lg font-bold text-slate-900">{s.title}</h3>}
              {s.text && <p className="relative mt-2 text-slate-600 leading-relaxed whitespace-pre-line">{s.text}</p>}
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function HowItWorks({ c }: { c: SiteContent['how'] }) {
  if (!c.show || c.steps.length === 0) return null;
  return (
    <section id="how" className="scroll-mt-20 relative overflow-hidden bg-[#050b1f] py-20 sm:py-28 text-white">
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-500/60 to-transparent" />
      <div aria-hidden="true" className="absolute -left-40 top-1/3 h-96 w-96 rounded-full bg-blue-700/20 blur-[120px]" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading title={c.heading} intro={c.intro} dark />
        <div className="relative">
        <div aria-hidden="true" className="hidden lg:block absolute left-[12%] right-[12%] top-8 h-0.5 bg-gradient-to-r from-blue-600 via-blue-400 to-lime-400 opacity-50" />
        <ol className="relative grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {c.steps.map((s, i) => (
            <Reveal as="li" key={`${s.title}-${i}`} delay={i * 0.12} className="relative text-center">
              <span className="relative z-10 mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-blue-800 text-2xl font-extrabold ring-4 ring-[#050b1f] shadow-[0_0_30px_-4px_rgba(37,99,235,0.9)]">
                {i + 1}
              </span>
              {s.title && <h3 className="mt-5 text-lg font-bold">{s.title}</h3>}
              {s.text && <p className="mt-2 text-slate-300 leading-relaxed max-w-xs mx-auto whitespace-pre-line">{s.text}</p>}
            </Reveal>
          ))}
        </ol>
        </div>
      </div>
    </section>
  );
}

export function WhyUs({ c }: { c: SiteContent['why'] }) {
  if (!c.show || c.points.length === 0) return null;
  return (
    <section id="why" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading title={c.heading} intro={c.intro} />
        <ul className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {c.points.map((p, i) => (
            <Reveal as="li" key={`${p.title}-${i}`} delay={Math.min(i, 5) * 0.06} className="flex gap-4">
              <span className="mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-lime-100 text-lime-700 ring-1 ring-lime-200">
                <SiteIcon name={p.icon} className="h-5 w-5" />
              </span>
              <div>
                {p.title && <h3 className="font-bold text-slate-900">{p.title}</h3>}
                {p.text && <p className="mt-1 text-slate-600 leading-relaxed whitespace-pre-line">{p.text}</p>}
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Team({ c }: { c: SiteContent['team'] }) {
  if (!c.show) return null;
  return (
    <section id="team" className="scroll-mt-20 relative overflow-hidden bg-gradient-to-br from-blue-800 via-blue-900 to-[#050b1f] py-20 sm:py-28 text-white">
      <div aria-hidden="true" className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-lime-400/20 blur-[100px]" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 grid gap-10 lg:grid-cols-2 items-center">
        <Reveal>
          {c.heading && <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{c.heading}</h2>}
          {c.text && <p className="mt-4 text-lg text-blue-100 leading-relaxed whitespace-pre-line">{c.text}</p>}
          {c.roles.length > 0 && (
            <ul className="mt-6 flex flex-wrap gap-2">
              {c.roles.filter(Boolean).map(r => <li key={r} className="rounded-full bg-white/10 px-3 py-1.5 text-sm ring-1 ring-white/15">{r}</li>)}
            </ul>
          )}
          {c.joinLabel && <a href={JOIN_URL} className={`${BTN_GREEN} mt-8`} data-testid="team-join">{c.joinLabel}<ArrowRight className="h-5 w-5" aria-hidden="true" /></a>}
        </Reveal>
        <Reveal delay={0.1} className="relative">
          <div aria-hidden="true" className="absolute -inset-4 rounded-[2rem] bg-gradient-to-tr from-lime-400/30 to-blue-500/30 blur-2xl" />
          <div className="relative overflow-hidden rounded-[2rem] ring-1 ring-white/15 bg-black">
            <SiteImage media={c.image ?? BUILTIN_LOGO} className="block w-full h-auto" sizes="(min-width: 1024px) 540px, 92vw" alt={c.image?.alt ?? ''} />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export function Gallery({ c }: { c: SiteContent['gallery'] }) {
  const items = c.items.filter(i => i.image || i.video);
  const [open, setOpen] = useState<GalleryItem | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  if (!c.show || items.length === 0) return null;
  return (
    <section id="gallery" className="scroll-mt-20 bg-[#02040c] py-20 sm:py-28 text-white">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading title={c.heading} intro={c.intro} dark />
        <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
          {items.map((it, i) => (
            <Reveal as="li" key={`${it.image?.path ?? it.video?.path}-${i}`} delay={Math.min(i, 6) * 0.05}>
              {it.image ? (
                <button type="button" onClick={() => setOpen(it)} className="group block w-full overflow-hidden rounded-2xl bg-slate-900 ring-1 ring-white/10 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-lime-300">
                  <SiteImage media={it.image} className="aspect-[4/3] w-full object-cover transition duration-500 group-hover:scale-105" sizes="(min-width: 768px) 360px, 48vw" alt={it.caption || it.image.alt || ''} />
                  {it.caption && <span className="block px-3 py-2 text-xs sm:text-sm text-slate-300">{it.caption}</span>}
                </button>
              ) : (
                <figure className="overflow-hidden rounded-2xl bg-slate-900 ring-1 ring-white/10">
                  <SiteVideo media={it.video} className="aspect-[4/3] w-full" title={it.caption} />
                  {it.caption && <figcaption className="flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm text-slate-300"><Play className="h-3.5 w-3.5" aria-hidden="true" />{it.caption}</figcaption>}
                </figure>
              )}
            </Reveal>
          ))}
        </ul>
      </div>
      <AnimatePresence>
        {open?.image && (
          <m.div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
            role="dialog" aria-modal="true" aria-label={open.caption || 'Picture'}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setOpen(null)}
          >
            <button type="button" className="absolute right-4 top-4 h-11 w-11 inline-flex items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Close" onClick={() => setOpen(null)}>
              <X className="h-6 w-6" />
            </button>
            <m.figure initial={{ scale: 0.94 }} animate={{ scale: 1 }} transition={{ duration: 0.3, ease: EASE }} className="max-h-full max-w-4xl" onClick={e => e.stopPropagation()}>
              <SiteImage media={open.image} className="max-h-[80vh] w-auto rounded-xl" sizes="90vw" alt={open.caption || ''} />
              {open.caption && <figcaption className="mt-3 text-center text-sm text-slate-300">{open.caption}</figcaption>}
            </m.figure>
          </m.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export function Faq({ c }: { c: SiteContent['faq'] }) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const items = c.items.filter(i => i.q.trim());
  if (!c.show || items.length === 0) return null;
  return (
    <section id="faq" className="scroll-mt-20 bg-slate-50 py-20 sm:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <SectionHeading title={c.heading} />
        <ul className="space-y-3">
          {items.map((f, i) => {
            const isOpen = openIdx === i;
            return (
              <Reveal as="li" key={`${f.q}-${i}`} delay={Math.min(i, 6) * 0.04} className="rounded-2xl bg-white ring-1 ring-slate-200 shadow-sm">
                <h3>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold text-slate-900 min-h-[56px]"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIdx(isOpen ? null : i)}
                  >
                    {f.q}
                    <ChevronDown className={`h-5 w-5 shrink-0 text-blue-700 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                </h3>
                <AnimatePresence initial={false}>
                  {isOpen && f.a && (
                    <m.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: EASE }} className="overflow-hidden">
                      <p className="px-5 pb-5 text-slate-600 leading-relaxed whitespace-pre-line">{f.a}</p>
                    </m.div>
                  )}
                </AnimatePresence>
              </Reveal>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
